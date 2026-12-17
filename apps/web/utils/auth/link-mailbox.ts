import "server-only";
import { APIError, type Account } from "better-auth";
import { after } from "next/server";
import { env } from "@/env";
import { renameGoogleEmail } from "@/utils/auth/rename-email";
import { connectCalendarFromMailboxGrant } from "@/utils/calendar/mailbox-grant";
import {
  isGoogleProvider,
  isMicrosoftProvider,
} from "@/utils/email/provider-types";
import { ensureEmailAccountsWatched } from "@/utils/email/watch-manager";
import { captureException } from "@/utils/error";
import { clearAccountDisconnectedErrorIfResolved } from "@/utils/error-messages";
import { fetchGoogleOpenIdProfile } from "@/utils/gmail/oauth";
import { createScopedLogger } from "@/utils/logger";
import { createOutlookClient } from "@/utils/outlook/client";
import { updateAccountSeats } from "@/utils/premium/seats";
import prisma from "@/utils/prisma";
import { INITIAL_MAIL_SPLITS } from "@/utils/split-inbox/initial-splits";

const logger = createScopedLogger("auth");
const EMAIL_ALREADY_LINKED_ERROR = "email_already_linked";

async function getProfileData(providerId: string, accessToken: string) {
  if (isGoogleProvider(providerId)) {
    const profile = await fetchGoogleOpenIdProfile(accessToken);
    return {
      email: profile.email.toLowerCase(),
      name: profile.name,
      image: profile.picture ?? null,
      sub: profile.sub,
      emailVerified: profile.email_verified,
      hostedDomain: profile.hd,
    };
  }

  if (isMicrosoftProvider(providerId)) {
    const client = createOutlookClient(accessToken, logger);
    try {
      const profileResponse = await client.getUserProfile();

      // Get photo separately as it requires a different endpoint
      let photoUrl = null;
      try {
        const photo = await client.getUserPhoto();
        if (photo) {
          photoUrl = photo;
        }
      } catch (error) {
        logger.info("User has no profile photo", { error });
      }

      return {
        email:
          profileResponse.mail?.toLowerCase() ||
          profileResponse.userPrincipalName?.toLowerCase(),
        name: profileResponse.displayName,
        image: photoUrl,
      };
    } catch (error) {
      logger.error("Error fetching Microsoft profile data", { error });
      throw error;
    }
  }
}

function shouldLinkEmailAccount(providerId: string) {
  return isGoogleProvider(providerId) || isMicrosoftProvider(providerId);
}

export async function handleLinkAccount(
  account: Account,
  allowEmailRename = false,
) {
  let primaryEmail: string | null | undefined;
  let primaryName: string | null | undefined;
  let primaryPhotoUrl: string | null | undefined;

  try {
    if (!shouldLinkEmailAccount(account.providerId)) {
      logger.info("[linkAccount] Skipping email account linking", {
        userId: account.userId,
        accountId: account.id,
      });
      return;
    }

    if (!account.accessToken) {
      logger.error(
        "[linkAccount] No access_token found in data, cannot fetch profile.",
      );
      throw new Error("Missing access token during account linking.");
    }
    const profileData = await getProfileData(
      account.providerId,
      account.accessToken,
    );

    if (!profileData?.email) {
      logger.error("[handleLinkAccount] No email found in profile data");
    }

    primaryEmail = profileData?.email;
    primaryName = profileData?.name;
    primaryPhotoUrl = profileData?.image;

    if (!primaryEmail) {
      logger.error(
        "[linkAccount] Primary email could not be determined from profile.",
      );
      throw new Error("Primary email not found for linked account.");
    }

    const normalizedEmail = primaryEmail.trim().toLowerCase();

    // Profile emails can change while the provider account remains the same.
    const linkedEmailAccount = await prisma.emailAccount.findUnique({
      where: { accountId: account.id },
      select: {
        id: true,
        email: true,
        userId: true,
        accountId: true,
        account: { select: { provider: true } },
      },
    });
    const existingEmailAccount =
      linkedEmailAccount ??
      (await prisma.emailAccount.findUnique({
        where: { email: normalizedEmail },
        select: {
          id: true,
          userId: true,
          accountId: true,
          account: { select: { provider: true } },
        },
      }));

    if (
      existingEmailAccount &&
      existingEmailAccount.userId !== account.userId
    ) {
      logger.error("[linkAccount] Email already linked to a different user", {
        email: primaryEmail,
        existingUserId: existingEmailAccount.userId,
        newUserId: account.userId,
      });
      throw APIError.from("BAD_REQUEST", {
        message: EMAIL_ALREADY_LINKED_ERROR,
        code: EMAIL_ALREADY_LINKED_ERROR,
      });
    }

    const crossProviderRelink =
      existingEmailAccount &&
      existingEmailAccount.userId === account.userId &&
      existingEmailAccount.accountId !== account.id &&
      existingEmailAccount.account.provider !== account.providerId;

    if (crossProviderRelink) {
      logger.warn(
        "[linkAccount] Skipping cross-provider EmailAccount reassignment",
        {
          userId: account.userId,
          accountId: account.id,
          currentProvider: existingEmailAccount.account.provider,
          attemptedProvider: account.providerId,
        },
      );

      await prisma.$transaction([
        prisma.emailAccount.update({
          where: { id: existingEmailAccount.id },
          data: {
            name: primaryName,
            image: primaryPhotoUrl,
          },
        }),
        prisma.account.update({
          where: { id: account.id },
          data: { disconnectedAt: null },
        }),
      ]);

      await clearAccountDisconnectedErrorIfResolved({
        userId: account.userId,
        logger,
      });

      scheduleEmailWatchesAfterLink(account.userId);
      return;
    }
    const user = await prisma.user.findUnique({
      where: { id: account.userId },
      select: { email: true, name: true, image: true },
    });

    if (!user?.email) {
      logger.error("[linkAccount] No user email found", {
        userId: account.userId,
      });
      return;
    }

    const renamedMailbox =
      allowEmailRename && linkedEmailAccount && profileData
        ? await renameGoogleEmail({
            account,
            mailbox: linkedEmailAccount,
            userEmail: user.email,
            profile: { ...profileData, email: normalizedEmail },
          })
        : undefined;

    const data = {
      userId: account.userId,
      accountId: account.id,
      name: primaryName,
      image: primaryPhotoUrl,
    };

    const upsertedEmailAccount =
      renamedMailbox ??
      (
        await prisma.$transaction([
          linkedEmailAccount
            ? prisma.emailAccount.update({
                where: {
                  id: linkedEmailAccount.id,
                  userId: account.userId,
                  accountId: account.id,
                  account: {
                    userId: account.userId,
                    provider: account.providerId,
                    providerAccountId: account.accountId,
                  },
                },
                data: { name: primaryName, image: primaryPhotoUrl },
                select: { id: true },
              })
            : prisma.emailAccount.upsert({
                where: { email: normalizedEmail },
                update: data,
                create: {
                  ...data,
                  email: normalizedEmail,
                  mailSplits: {
                    create: INITIAL_MAIL_SPLITS.map((split, order) => ({
                      ...split,
                      order,
                    })),
                  },
                },
                select: { id: true },
              }),
          prisma.account.update({
            where: {
              id: account.id,
              userId: account.userId,
              providerAccountId: account.accountId,
            },
            data: { disconnectedAt: null },
          }),
        ])
      )[0];

    await connectCalendarFromMailboxGrant({
      accountId: account.id,
      provider: account.providerId,
      grantedScope: account.scope,
      logger,
    });

    await clearAccountDisconnectedErrorIfResolved({
      userId: account.userId,
      logger,
    });

    if (env.AUTO_JOIN_ORGANIZATION_ENABLED) {
      await autoJoinOrganization(upsertedEmailAccount.id).catch((error) => {
        logger.error("[linkAccount] Error auto-joining organization", {
          error,
        });
        captureException(error, { extra: { userId: account.userId } });
      });
    }

    // Handle premium account seats
    await updateAccountSeats({ userId: account.userId }).catch((error) => {
      logger.error("[linkAccount] Error updating premium account seats:", {
        userId: account.userId,
        error,
      });
      captureException(error, { extra: { userId: account.userId } });
    });

    scheduleEmailWatchesAfterLink(account.userId);

    logger.info("[linkAccount] Successfully linked account", {
      email: user.email,
      userId: account.userId,
      accountId: account.id,
    });
    return renamedMailbox?.renamedUser;
  } catch (error) {
    logger.error("[linkAccount] Error during linking process:", {
      userId: account.userId,
      error,
    });
    captureException(error, {
      extra: { userId: account.userId, location: "linkAccount" },
    });
    throw error;
  }
}

async function autoJoinOrganization(emailAccountId: string) {
  const orgs = await prisma.organization.findMany({
    select: { id: true },
    take: 2,
  });

  if (orgs.length !== 1) {
    if (orgs.length === 0) {
      logger.warn("[autoJoinOrganization] No organization found to auto-join");
    } else {
      logger.warn(
        "[autoJoinOrganization] Multiple organizations found, skipping auto-join",
      );
    }
    return;
  }

  const organizationId = orgs[0].id;

  const member = await prisma.member.upsert({
    where: { emailAccountId },
    update: {},
    create: {
      organizationId,
      emailAccountId,
      role: "member",
      allowOrgAdminAnalytics: env.AUTO_ENABLE_ORG_ANALYTICS,
    },
    select: { id: true, createdAt: true },
  });

  logger.info("[autoJoinOrganization] Auto-joined user to organization", {
    emailAccountId,
    organizationId,
    memberId: member.id,
  });
}

function scheduleEmailWatchesAfterLink(userId: string) {
  after(() =>
    ensureEmailAccountsWatched({
      userIds: [userId],
      logger,
    }).catch((error) => {
      logger.error("[linkAccount] Error re-registering email watches", {
        userId,
        error,
      });
      captureException(error, {
        extra: { userId, location: "linkAccountWatch" },
      });
    }),
  );
}
