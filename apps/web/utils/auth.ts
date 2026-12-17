import { mcpOAuthPlugins } from "@/utils/mcp/oauth-provider";
import { adminSso } from "@/utils/auth/sso";
import { scim } from "@better-auth/scim";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import type { GenericOAuthConfig } from "better-auth/plugins/generic-oauth";
import { oAuthProxy } from "better-auth/plugins";
import type { Account } from "better-auth";
import { APIError, betterAuth } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { headers } from "next/headers";
import { after } from "next/server";
import { env } from "@/env";
import {
  assertAllowedAuthSignupEmail,
  isAllowedAuthSignupEmail,
} from "@/utils/auth-signup-policy";
import { captureException } from "@/utils/error";
import { MAILBOX_AUTH_SCOPES as GMAIL_SCOPES } from "@/utils/gmail/scopes";
import {
  getGoogleOauthDiscoveryUrl,
  isGoogleOauthEmulationEnabled,
} from "@/utils/gmail/oauth";
import { createScopedLogger } from "@/utils/logger";
import {
  getMicrosoftOauthDiscoveryUrl,
  isMicrosoftEmulationEnabled,
} from "@/utils/outlook/oauth";
import { MAILBOX_AUTH_SCOPES as OUTLOOK_SCOPES } from "@/utils/outlook/scopes";
import { mobileAuthProviderCompletion } from "@/utils/mobile-auth/provider-completion";
import { safeExpo } from "@/utils/mobile-auth/expo";
import { getEnabledLoginProviders } from "@/utils/oauth/login-providers";
import { getAppleClientSecret } from "@/utils/auth/apple-client-secret";
import { reconcileMicrosoftAccountSubject } from "@/utils/auth/microsoft-account-subject";
import { getScimOptions, assertScimUserActive } from "@/utils/auth/scim";
import prisma from "@/utils/prisma";
import {
  getAuthProviderFromContext,
  isNewUserAuthContext,
  markAuthContextAsNewUser,
  trackAuthenticationCompleted,
} from "@/utils/analytics/auth-funnel.server";

import {
  emailOtpPlugin,
  emailOtpBeforeHook,
  emailOtpAfterHook,
  emailOtpSessionCreationHook,
} from "@/utils/auth/email-otp";

// Session reads do not need mail providers, calendar sync or signup services.
const loadMailboxLink = () => import("@/utils/auth/link-mailbox");
const loadSignup = () => import("@/utils/auth/signup");

const logger = createScopedLogger("auth");
const renamedAuthUsers = new WeakMap<
  object,
  { userId: string; email: string }
>();
const useGoogleOauthEmulator = isGoogleOauthEmulationEnabled();
const useMicrosoftOauthEmulator = isMicrosoftEmulationEnabled();

// Register only configured OAuth providers so clients can't start disabled
// providers by posting directly to `/api/auth/sign-in/social`.
const enabledLoginProviders = getEnabledLoginProviders();
const googleLoginEnabled = enabledLoginProviders.has("google");
const microsoftLoginEnabled = enabledLoginProviders.has("microsoft");
const appleLoginEnabled = enabledLoginProviders.has("apple");

type AppleProfile = {
  email?: string;
  sub: string;
};

type MicrosoftProfile = {
  oid?: unknown;
  sub?: unknown;
};

const mobileAuthOrigins = env.MOBILE_AUTH_ORIGIN
  ? [env.MOBILE_AUTH_ORIGIN]
  : [];
const desktopAuthOrigins = env.DESKTOP_AUTH_ORIGIN
  ? [env.DESKTOP_AUTH_ORIGIN]
  : [];
const googleSocialProvider =
  googleLoginEnabled && !useGoogleOauthEmulator
    ? {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        scope: [...GMAIL_SCOPES],
        accessType: "offline" as const,
        prompt: "select_account consent" as const,
        disableIdTokenSignIn: true,
        // For preview deployments, redirect through staging (which proxies back to preview URL)
        ...(env.OAUTH_PROXY_URL && {
          redirectURI: `${env.OAUTH_PROXY_URL}/api/auth/callback/google`,
        }),
      }
    : null;
const microsoftSocialProvider =
  microsoftLoginEnabled && !useMicrosoftOauthEmulator
    ? {
        clientId: env.MICROSOFT_CLIENT_ID!,
        clientSecret: env.MICROSOFT_CLIENT_SECRET!,
        scope: [...OUTLOOK_SCOPES],
        tenantId: env.MICROSOFT_TENANT_ID,
        disableIdTokenSignIn: true,
        // Inlined as a data URI on the user row; handleLinkAccount already has it.
        disableProfilePhoto: true,
        // The only hook that sees the decoded id_token before better-auth looks
        // the account up, so the only place both account keys are known.
        mapProfileToUser: async (profile: MicrosoftProfile) => {
          await reconcileMicrosoftAccountSubject({
            oid: typeof profile.oid === "string" ? profile.oid : null,
            sub: typeof profile.sub === "string" ? profile.sub : null,
          });
          return {};
        },
        ...(env.OAUTH_PROXY_URL && {
          redirectURI: `${env.OAUTH_PROXY_URL}/api/auth/callback/microsoft`,
        }),
      }
    : null;
const appleSocialProvider = appleLoginEnabled
  ? {
      clientId: env.APPLE_CLIENT_ID!,
      get clientSecret() {
        const clientSecret = getAppleClientSecret();
        if (!clientSecret) throw new Error("Apple OAuth is not configured");
        return clientSecret;
      },
      appBundleIdentifier: env.APPLE_APP_BUNDLE_IDENTIFIER,
      mapProfileToUser: async (profile: AppleProfile) => {
        if (profile.email) return {};

        const existingAppleAccount = await prisma.account.findUnique({
          where: {
            provider_providerAccountId: {
              provider: "apple",
              providerAccountId: profile.sub,
            },
          },
          select: {
            user: {
              select: {
                email: true,
              },
            },
          },
        });

        return existingAppleAccount?.user.email
          ? { email: existingAppleAccount.user.email }
          : {};
      },
      ...(env.OAUTH_PROXY_URL && {
        redirectURI: `${env.OAUTH_PROXY_URL}/api/auth/callback/apple`,
      }),
    }
  : null;
const genericOauthConfig: GenericOAuthConfig[] = [
  ...(googleLoginEnabled && useGoogleOauthEmulator
    ? [
        {
          providerId: "google",
          discoveryUrl: getGoogleOauthDiscoveryUrl(),
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
          scopes: [...GMAIL_SCOPES],
          pkce: true,
          accessType: "offline" as const,
          prompt: "select_account consent" as const,
          ...(env.OAUTH_PROXY_URL && {
            redirectURI: `${env.OAUTH_PROXY_URL}/api/auth/callback/google`,
          }),
        },
      ]
    : []),
  ...(microsoftLoginEnabled && useMicrosoftOauthEmulator
    ? [
        {
          providerId: "microsoft",
          discoveryUrl: getMicrosoftOauthDiscoveryUrl(),
          clientId: env.MICROSOFT_CLIENT_ID!,
          clientSecret: env.MICROSOFT_CLIENT_SECRET!,
          scopes: [...OUTLOOK_SCOPES],
          pkce: true,
          prompt: "consent" as const,
          ...(env.OAUTH_PROXY_URL && {
            redirectURI: `${env.OAUTH_PROXY_URL}/api/auth/callback/microsoft`,
          }),
        },
      ]
    : []),
];
const genericOauthPlugin =
  genericOauthConfig.length > 0
    ? genericOAuth({
        config: genericOauthConfig,
      })
    : null;

const socialProviders = {
  ...(googleSocialProvider ? { google: googleSocialProvider } : {}),
  ...(microsoftSocialProvider ? { microsoft: microsoftSocialProvider } : {}),
  ...(appleSocialProvider ? { apple: appleSocialProvider } : {}),
};

const OAUTH_RESOURCE_SEED_RETRY_MESSAGE =
  "oauth-provider: could not seed `resources` at startup";

export const betterAuthConfig = betterAuth({
  advanced: {
    database: {
      generateId: false,
    },
  },
  logger: {
    level: "info",
    log: (level, message, ...args) => {
      switch (level) {
        case "info":
          logger.info(message, { args });
          break;
        case "warn":
          logger.warn(message, { args });
          break;
        case "error":
          // The OAuth provider retries resource seeding on first use, so a
          // failed startup seed (usually a cold-start DB timeout) is not fatal.
          if (message.startsWith(OAUTH_RESOURCE_SEED_RETRY_MESSAGE)) {
            logger.warn(message, { args });
            break;
          }
          logger.error(message, { args });
          break;
      }
    },
  },
  baseURL: env.NEXT_PUBLIC_BASE_URL,
  disabledPaths: ["/token"],
  trustedOrigins: [
    env.NEXT_PUBLIC_BASE_URL,
    "https://appleid.apple.com",
    ...(env.OAUTH_PROXY_URL ? [env.OAUTH_PROXY_URL] : []),
    ...(env.ADDITIONAL_TRUSTED_ORIGINS ?? []),
    ...mobileAuthOrigins,
    ...desktopAuthOrigins,
  ],
  secret: env.AUTH_SECRET || env.NEXTAUTH_SECRET,
  emailAndPassword: {
    enabled: false,
  },
  database: prismaAdapter(prisma, {
    provider: "postgresql",
    transaction: true,
  }),
  plugins: [
    emailOtpPlugin,
    adminSso({
      disableImplicitSignUp: false,
      organizationProvisioning: { disabled: true },
    }),
    ...(env.SCIM_CREDENTIAL_HASH_SECRET ? [scim(getScimOptions())] : []),
    ...(genericOauthPlugin ? [genericOauthPlugin] : []),
    ...(mobileAuthOrigins.length > 0 ? [safeExpo()] : []),
    // OAuth proxy for preview deployments (Google doesn't allow wildcard redirect URIs)
    ...(env.OAUTH_PROXY_URL || env.IS_OAUTH_PROXY_SERVER
      ? [
          oAuthProxy({
            productionURL: env.OAUTH_PROXY_URL || env.NEXT_PUBLIC_BASE_URL,
          }),
        ]
      : []),
    ...mcpOAuthPlugins(),
    nextCookies(), // Must be last
  ],
  session: {
    additionalFields: {
      emailOtp: { type: "boolean", defaultValue: false, input: false },
      emailOtpVersion: { type: "number", defaultValue: 0, input: false },
    },
    modelName: "session",
    fields: {
      token: "sessionToken",
      expiresAt: "expires",
    },
    cookieCache: {
      enabled: true,
      maxAge: 60 * 5, // 5 minutes — normal sign-out clears the cache cookie immediately;
      // this TTL only limits exposure for stolen-token scenarios
    },
    expiresIn: 60 * 60 * 24 * 30, // 30 days
    updateAge: 60 * 60 * 24 * 3, // 1 day (every 1 day the session expiration is updated)
  },
  account: {
    modelName: "account",
    fields: {
      accountId: "providerAccountId",
      providerId: "provider",
      refreshToken: "refresh_token",
      refreshTokenExpiresAt: "refreshTokenExpiresAt",
      accessToken: "access_token",
      accessTokenExpiresAt: "expires_at",
      idToken: "id_token",
    },
    storeStateStrategy: "cookie", // Required for oAuthProxy to encrypt state
    accountLinking: {
      enabled: true,
      // Microsoft Entra email claims can be mutable/unverified, so Microsoft
      // must not implicitly link users by email during social sign-in.
      trustedProviders: ["google", "apple"],
    },
  },
  verification: {
    modelName: "verificationToken",
    fields: {
      value: "token",
      expiresAt: "expires",
    },
  },
  user: {
    additionalFields: {
      scimAccessDisabled: {
        type: "boolean",
        defaultValue: false,
        input: false,
      },
    },
  },
  socialProviders,
  databaseHooks: {
    session: {
      create: {
        before: async (session, context) => {
          await assertScimUserActive(session.userId);
          return emailOtpSessionCreationHook(session, context);
        },
      },
    },
    user: {
      create: {
        before: async (user) => {
          if (!isAllowedAuthSignupEmail(user.email)) {
            logger.warn("Blocked auth sign-up outside configured allowlist", {
              emailDomain: user.email.split("@")[1]?.toLowerCase(),
            });
            assertAllowedAuthSignupEmail(user.email);
          }

          return dropInlineImage(user);
        },
        after: async (user, context) => {
          markAuthContextAsNewUser(context?.context);
          const { postSignUp } = await loadSignup();
          await postSignUp({
            id: user.id,
            email: user.email,
            name: user.name,
            image: user.image,
          }).catch((error) => {
            logger.error("Error posting sign up", { error, user });
            captureException(error, { extra: { user } });
          });
        },
      },
      update: {
        before: async (user) => dropInlineImage(user),
      },
    },
    account: {
      create: {
        after: async (account: Account) => {
          const { handleLinkAccount } = await loadMailboxLink();
          await handleLinkAccount(account);
        },
      },
      update: {
        after: async (account: Account, context) => {
          const isGoogleCallback =
            !!(
              context?.path?.startsWith("/callback/") ||
              context?.path?.startsWith("/oauth2/callback/")
            ) && getAuthProviderFromContext(context) === "google";
          const { handleLinkAccount } = await loadMailboxLink();
          const renamedUser = await handleLinkAccount(
            account,
            isGoogleCallback,
          );
          if (renamedUser && context?.context)
            renamedAuthUsers.set(context.context, renamedUser);
        },
      },
    },
  },
  hooks: {
    before: emailOtpBeforeHook,
    after: createAuthMiddleware(async (context) => {
      const renamedUser = renamedAuthUsers.get(context.context);
      const newSession = context.context.newSession;
      if (renamedUser && newSession?.user.id === renamedUser.userId) {
        newSession.user.email = renamedUser.email;
        newSession.user.emailVerified = true;
        await setSessionCookie(context, newSession);
      }
      await emailOtpAfterHook(context);
      await mobileAuthProviderCompletion(context);
      try {
        const authenticatedSession = context.context.newSession;
        if (!authenticatedSession) return;

        const provider = getAuthProviderFromContext(context);
        if (provider === "unknown") return;

        const email = authenticatedSession.user.email;
        const isNewUser = isNewUserAuthContext(context.context);

        after(() =>
          trackAuthenticationCompleted({ email, provider, isNewUser }),
        );
      } catch (error) {
        logger.error("Failed to schedule authentication analytics", { error });
      }
    }),
  },
  onAPIError: {
    throw: true,
    onError: (error: unknown) => {
      logger.error("Auth API encountered an error", { error });
    },
    errorURL: "/login/error",
  },
});

export const auth = async (
  requestHeaders?: Headers | Awaited<ReturnType<typeof headers>>,
) => {
  try {
    return await betterAuthConfig.api.getSession({
      headers: requestHeaders ?? (await headers()),
    });
  } catch (error) {
    if (error instanceof APIError && error.statusCode === 401) return null;
    throw error;
  }
};

// Better Auth replays the user row inside the session cookie, so an inline photo
// pushes request headers past the edge limit and locks the account out.
function dropInlineImage(user: { image?: string | null }) {
  if (typeof user.image !== "string" || !/^data:/i.test(user.image)) return;
  return { data: { image: null } };
}
