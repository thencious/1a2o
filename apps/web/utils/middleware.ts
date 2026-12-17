import { ZodError } from "zod";
import { type NextRequest, NextResponse, after } from "next/server";
import { randomUUID } from "node:crypto";
import { identifyMonitoredAccount } from "@/utils/monitoring";
import { captureException, checkCommonErrors, SafeError } from "@/utils/error";
import {
  isPublicApiPath,
  publicApiErrorFromUnknown,
  publicApiErrorResponse,
} from "@/utils/public-api-error";
import { env } from "@/env";
import { logErrorToPosthog } from "@/utils/error.server";
import { createScopedLogger, type Logger } from "@/utils/logger";
import { flushLoggerSafely } from "@/utils/logger-flush";
import { auth } from "@/utils/auth";
import { createEmailProvider } from "@/utils/email/provider";
import { getProviderMailbox } from "@/utils/email-account-client";
import { getEmailAccount } from "@/utils/redis/account-validation";
import { getCallerEmailAccount } from "@/utils/organizations/access";
import { recordRateLimitFromApiError } from "@/utils/email/rate-limit";
import { isProviderRateLimitModeError } from "@/utils/email/rate-limit-mode-error";
import {
  EMAIL_ACCOUNT_HEADER,
  EMAIL_ACCOUNT_ID_REQUIRED_ERROR,
  MICROSOFT_AUTH_EXPIRED_ERROR_CODE,
  NO_REFRESH_TOKEN_ERROR_CODE,
} from "@/utils/config";
import { isAdmin } from "@/utils/admin";
import prisma from "@/utils/prisma";
import type { EmailProvider } from "@/utils/email/types";
import { startRequestTimer } from "@/utils/request-timing";
import {
  type AuditActorType,
  runWithAuditContext,
  setAuditContext,
} from "@/utils/audit/context";

const logger = createScopedLogger("middleware");
const SLOW_MIDDLEWARE_STEP_MS = 2000;
const SLOW_MIDDLEWARE_TOTAL_MS = 4000;
const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type NextHandler<T extends NextRequest = NextRequest> = (
  req: T,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;

export interface RequestWithLogger extends NextRequest {
  logger: Logger;
}

// Extended request type with validated account info
export interface RequestWithAuth extends RequestWithLogger {
  auth: { userId: string; emailOtp?: boolean };
}

export interface RequestWithEmailAccount extends RequestWithLogger {
  auth: {
    userId: string;
    emailAccountId: string;
    email: string;
  };
}
export interface RequestWithEmailProvider extends RequestWithEmailAccount {
  emailProvider: EmailProvider;
}

export interface MiddlewareOptions {
  allowOrgAdmins?: boolean;
  requestTiming?: {
    runningWarnAfterMs?: number;
    slowWarnAfterMs?: number;
  };
}

// Higher-order middleware factory that handles common error logic
function withMiddleware<T extends NextRequest>(
  handler: NextHandler<T>,
  middleware?: RequestMiddleware<T>,
  options?: MiddlewareOptions,
  scope?: string,
): NextHandler {
  return async (req, context) => {
    const requestId = getRequestId(req.headers.get("x-request-id"));
    const baseLogger = createScopedLogger(scope || "api").with({
      requestId,
      url: getRequestPath(req),
    });
    const requestTimer =
      options?.requestTiming !== undefined
        ? startRequestTimer({
            logger: baseLogger,
            requestName: `${scope || "api"} request`,
            runningWarnAfterMs: options.requestTiming.runningWarnAfterMs,
            slowWarnAfterMs: options.requestTiming.slowWarnAfterMs,
          })
        : undefined;

    const reqWithLogger = req as NextRequest & { logger?: Logger };
    reqWithLogger.logger = baseLogger;
    let requestForError = reqWithLogger as NextRequest;

    return runWithAuditContext(
      {
        actorType: getDefaultAuditActorType(scope),
        requestId,
        source: scope || new URL(req.url).pathname,
      },
      async () => {
        try {
          // Apply middleware if provided
          let enhancedReq = reqWithLogger;
          if (middleware) {
            const middlewareResult = await middleware(reqWithLogger, options);

            // If middleware returned a Response, return it directly
            if (middlewareResult instanceof Response) {
              flushLogger(reqWithLogger);
              return middlewareResult;
            }

            // Otherwise, continue with the enhanced request
            enhancedReq = middlewareResult;
          }
          requestForError = enhancedReq;

          // Execute the handler with the (potentially) enhanced request
          const response = await handler(enhancedReq as T, context);

          flushLogger(enhancedReq);

          return response;
        } catch (error) {
          flushLogger(requestForError);

          // redirects work by throwing an error. allow these
          if (error instanceof Error && error.message === "NEXT_REDIRECT") {
            throw error;
          }

          const requestPath = getRequestPath(requestForError);
          const publicApiRequest = isPublicApiPath(
            new URL(requestForError.url).pathname,
          );

          if (error instanceof SafeError) {
            if (error.message === "No refresh token") {
              if (publicApiRequest) {
                return publicApiErrorResponse({
                  status: 401,
                  code: "UNAUTHORIZED",
                  message: "Authorization required. Please grant permissions.",
                });
              }

              return NextResponse.json(
                {
                  error: "Authorization required. Please grant permissions.",
                  errorCode: NO_REFRESH_TOKEN_ERROR_CODE,
                  isKnownError: true,
                },
                { status: 401 },
              );
            }

            if (error.message.includes("Microsoft authorization has expired")) {
              if (publicApiRequest) {
                return publicApiErrorResponse({
                  status: 401,
                  code: "UNAUTHORIZED",
                  message:
                    error.safeMessage ||
                    "Microsoft authorization has expired. Please reconnect.",
                });
              }

              return NextResponse.json(
                {
                  error: error.safeMessage,
                  errorCode: MICROSOFT_AUTH_EXPIRED_ERROR_CODE,
                  isKnownError: true,
                },
                { status: 401 },
              );
            }
          }

          const reqLogger = getLogger(requestForError);

          if (error instanceof ZodError) {
            if (!env.DISABLE_LOG_ZOD_ERRORS) {
              reqLogger.error("Zod validation error", { error });
            }
            if (publicApiRequest) {
              return publicApiErrorFromUnknown(error);
            }
            return NextResponse.json(
              { error: { issues: error.issues }, isKnownError: true },
              { status: 400 },
            );
          }

          const apiError = checkCommonErrors(error, requestPath, reqLogger);
          if (apiError) {
            await recordRateLimitFromApiError({
              apiErrorType: apiError.type,
              error,
              emailAccountId: getEmailAccountId(requestForError),
              logger: reqLogger,
              source: scope || new URL(requestForError.url).pathname,
            });

            await logErrorToPosthog(
              "api",
              requestPath,
              apiError.type,
              "unknown",
              reqLogger,
            ); // TODO: add emailAccountId

            if (publicApiRequest) {
              return publicApiErrorResponse({
                status: apiError.code,
                message: apiError.message || "Request failed",
              });
            }

            return NextResponse.json(
              { error: apiError.message, isKnownError: true },
              { status: apiError.code },
            );
          }

          if (isErrorWithConfigAndHeaders(error)) {
            error.config.headers = undefined;
          }

          if (error instanceof SafeError) {
            if (publicApiRequest) {
              return publicApiErrorFromUnknown(error);
            }

            return NextResponse.json(
              { error: error.safeMessage, isKnownError: true },
              { status: getSafeErrorStatusCode(error.statusCode) },
            );
          }

          // Quick fix: log full error in development. TODO: handle properly
          if (env.NODE_ENV === "development") {
            // biome-ignore lint/suspicious/noConsole: helpful for debugging
            console.error(error);
          }

          reqLogger.error("Unhandled error", {
            error: error instanceof Error ? error.message : error,
            cause:
              error instanceof Error && error.cause
                ? error.cause instanceof Error
                  ? error.cause.message
                  : error.cause
                : undefined,
            stack: error instanceof Error ? error.stack : undefined,
          });
          captureException(error, {
            extra: { url: requestPath },
          });

          if (publicApiRequest) {
            return publicApiErrorResponse({
              status: 500,
              code: "INTERNAL_ERROR",
              message: "An unexpected error occurred",
            });
          }

          return NextResponse.json(
            { error: "An unexpected error occurred" },
            { status: 500 },
          );
        } finally {
          requestTimer?.logSlowCompletion();
          requestTimer?.stop();
        }
      },
    );
  };
}

async function authMiddleware(
  req: NextRequest,
): Promise<RequestWithAuth | Response> {
  const baseLogger = getLogger(req);
  const authLogContext = {
    path: new URL(req.url).pathname,
    method: req.method,
    hasCookie: req.headers.has("cookie"),
    cookieNames: parseCookieNames(req.headers.get("cookie")),
    hasAuthorization: req.headers.has("authorization"),
    expoOrigin: req.headers.get("expo-origin") ?? null,
    userAgent: req.headers.get("user-agent") ?? null,
  };

  let session: Awaited<ReturnType<typeof auth>>;
  try {
    session = await auth(req.headers);
  } catch (error) {
    baseLogger.warn("Auth middleware failed", {
      ...authLogContext,
      authError:
        error instanceof Error
          ? { name: error.name, message: error.message }
          : error,
    });
    throw error;
  }

  if (!session?.user?.id) {
    baseLogger.warn("Auth middleware returning 401", {
      ...authLogContext,
      reason:
        session === null || session === undefined
          ? "no_session"
          : "session_without_user",
    });

    return NextResponse.json(
      { error: "Unauthorized", isKnownError: true },
      { status: 401 },
    );
  }

  const authReq = req as RequestWithAuth;
  authReq.auth = {
    userId: session.user.id,
    ...(session.session?.emailOtp ? { emailOtp: true } : {}),
  };

  authReq.logger = baseLogger.with({ userId: session.user.id });
  setAuditContext({ actorType: "user", userId: session.user.id });

  return authReq;
}

function parseCookieNames(cookieHeader: string | null): string[] {
  if (!cookieHeader) return [];
  return cookieHeader
    .split(";")
    .map((part) => part.split("=")[0]?.trim())
    .filter((name): name is string => Boolean(name));
}

type MailboxIdentity = {
  authReq: RequestWithAuth;
  userId: string;
  emailAccountId: string;
  middlewareLogger: Logger;
};

async function mailboxIdentity(
  req: NextRequest,
): Promise<MailboxIdentity | Response> {
  const authReq = await authMiddleware(req);
  if (authReq instanceof Response) return authReq;

  const userId = authReq.auth.userId;

  const emailAccountId = req.headers.get(EMAIL_ACCOUNT_HEADER);

  if (!emailAccountId) {
    return NextResponse.json(
      { error: EMAIL_ACCOUNT_ID_REQUIRED_ERROR, isKnownError: true },
      { status: 403 },
    );
  }

  return {
    authReq,
    userId,
    emailAccountId,
    middlewareLogger: authReq.logger.with({ emailAccountId }),
  };
}

function authorizeOwner(identity: MailboxIdentity, email: string) {
  const { authReq, userId, emailAccountId, middlewareLogger } = identity;
  identifyMonitoredAccount({ id: emailAccountId, userId, email });
  setAuditContext({ actorType: "email_account", emailAccountId, userId });
  const request = authReq as RequestWithEmailAccount;
  request.auth = { userId, emailAccountId, email };
  request.logger = middlewareLogger.with({ email });
  return request;
}

function invalidAccount(logger: Logger) {
  logger.error("Invalid email account ID");
  return NextResponse.json(
    { error: "Invalid account ID", isKnownError: true },
    { status: 403 },
  );
}

async function emailAccountMiddleware(
  req: NextRequest,
  options?: MiddlewareOptions,
): Promise<RequestWithEmailAccount | Response> {
  const identity = await mailboxIdentity(req);
  if (identity instanceof Response) return identity;
  const { userId, emailAccountId, authReq, middlewareLogger } = identity;
  const middlewareStartTime = Date.now();

  try {
    // If account ID is provided, validate and get the email account ID
    const email = await runTimedMiddlewareStep({
      logger: middlewareLogger,
      step: "validate-email-account",
      operation: () => getEmailAccount({ userId, emailAccountId }),
    });

    if (email) return authorizeOwner(identity, email);
    if (options?.allowOrgAdmins) {
      // Check if user is admin or owner and is in the same org as the target email account
      const callerEmailAccount = await runTimedMiddlewareStep({
        logger: middlewareLogger,
        step: "resolve-org-admin-caller-account",
        operation: () => getCallerEmailAccount(userId, emailAccountId),
      });

      if (!callerEmailAccount) {
        middlewareLogger.error("Org admin access denied");
        return NextResponse.json(
          { error: "Insufficient permissions", isKnownError: true },
          { status: 403 },
        );
      }

      // Check if target member has consented to org admin analytics access
      const targetMember = await runTimedMiddlewareStep({
        logger: middlewareLogger,
        step: "check-org-admin-consent",
        operation: () =>
          prisma.member.findFirst({
            where: {
              emailAccountId,
              organization: {
                members: {
                  some: {
                    emailAccountId: callerEmailAccount.id,
                  },
                },
              },
            },
            select: { allowOrgAdminAnalytics: true },
          }),
      });

      if (!targetMember?.allowOrgAdminAnalytics) {
        middlewareLogger.error(
          "Member has not enabled org admin analytics access",
        );
        return NextResponse.json(
          {
            error: "Analytics access not permitted by this member",
            isKnownError: true,
          },
          { status: 403 },
        );
      }

      const targetEmailAccount = await runTimedMiddlewareStep({
        logger: middlewareLogger,
        step: "resolve-org-admin-target-account",
        operation: () =>
          prisma.emailAccount.findUnique({
            where: { id: emailAccountId },
            select: { email: true },
          }),
      });

      if (targetEmailAccount) {
        setAuditContext({
          actorType: "admin",
          emailAccountId,
          userId,
        });

        const emailAccountReq = authReq as RequestWithEmailAccount;
        emailAccountReq.auth = {
          userId,
          emailAccountId,
          email: targetEmailAccount.email,
        };
        emailAccountReq.logger = middlewareLogger.with({
          isOrgAdmin: true,
          email: targetEmailAccount.email,
        });
        return emailAccountReq;
      }
    }

    return invalidAccount(middlewareLogger);
  } finally {
    logSlowMiddlewareTotal({
      logger: middlewareLogger,
      middleware: "email-account",
      startedAt: middlewareStartTime,
    });
  }
}

async function emailProviderMiddleware(
  req: NextRequest,
): Promise<RequestWithEmailProvider | Response> {
  const identity = await mailboxIdentity(req);
  if (identity instanceof Response) return identity;
  const { userId, emailAccountId, middlewareLogger } = identity;
  const middlewareStartTime = Date.now();
  let logger = middlewareLogger;
  try {
    const mailbox = await runTimedMiddlewareStep({
      logger,
      step: "load-email-account-provider",
      operation: () => getProviderMailbox(userId, emailAccountId),
    });
    if (!mailbox) return invalidAccount(logger);

    const request = authorizeOwner(
      identity,
      mailbox.email,
    ) as RequestWithEmailProvider;
    logger = request.logger;
    request.emailProvider = await runTimedMiddlewareStep({
      logger,
      step: "create-email-provider",
      operation: () =>
        createEmailProvider({ connection: mailbox.connection, logger }),
    });
    return request;
  } catch (error) {
    // Known errors (revoked access, rate-limit mode) are logged where they're
    // raised, and withMiddleware applies shared error handling.
    if (error instanceof SafeError || isProviderRateLimitModeError(error)) {
      throw error;
    }

    logger.error("Failed to create email provider", {
      error,
      emailAccountId,
      userId,
    });

    return NextResponse.json(
      { error: "Failed to initialize email provider" },
      { status: 500 },
    );
  } finally {
    logSlowMiddlewareTotal({
      logger,
      middleware: "email-provider",
      startedAt: middlewareStartTime,
    });
  }
}

async function adminMiddleware(
  req: NextRequest,
): Promise<RequestWithAuth | Response> {
  const authReq = await authMiddleware(req);
  if (authReq instanceof Response) return authReq;

  const user = await prisma.user.findUnique({
    where: { id: authReq.auth.userId },
    select: { email: true },
  });

  if (!isAdmin({ email: user?.email })) {
    return NextResponse.json(
      { error: "Unauthorized", isKnownError: true },
      { status: 403 },
    );
  }

  setAuditContext({ actorType: "admin", userId: authReq.auth.userId });

  return authReq;
}

// Forward route parameters exactly when the wrapped handler requires them.
// A route without path parameters can also be called with a request alone.
type WrappedRoute<Handler extends (...args: never[]) => Promise<Response>> =
  Parameters<Handler> extends [unknown, unknown, ...unknown[]]
    ? NextHandler
    : (
        request: NextRequest,
        context?: Parameters<NextHandler>[1],
      ) => Promise<Response>;

type RequestMiddleware<Request extends NextRequest> = (
  req: NextRequest,
  options?: MiddlewareOptions,
) => Promise<Request | Response>;

function routeWrapper<
  Request extends NextRequest,
  Options extends MiddlewareOptions = MiddlewareOptions,
>(middleware?: RequestMiddleware<Request>) {
  function wrap<H extends NextHandler<Request>>(
    scope: string,
    handler: H,
    options?: Options,
  ): WrappedRoute<H>;
  function wrap<H extends NextHandler<Request>>(
    handler: H,
    options?: Options,
  ): WrappedRoute<H>;
  function wrap(
    scopeOrHandler: string | NextHandler<Request>,
    handlerOrOptions?: NextHandler<Request> | Options,
    options?: Options,
  ): NextHandler {
    if (typeof scopeOrHandler === "string") {
      if (typeof handlerOrOptions !== "function")
        throw new TypeError("Expected a route handler");
      return withMiddleware(
        handlerOrOptions,
        middleware,
        options,
        scopeOrHandler,
      );
    }
    if (typeof handlerOrOptions === "function")
      throw new TypeError("Expected middleware options");
    return withMiddleware(scopeOrHandler, middleware, handlerOrOptions);
  }
  return wrap;
}

export const withError = routeWrapper<RequestWithLogger>();
export const withAuth = routeWrapper<RequestWithAuth, never>(authMiddleware);
export const withEmailAccount = routeWrapper(emailAccountMiddleware);
export const withEmailProvider = routeWrapper(emailProviderMiddleware);

// Admin routes always supply an explicit audit scope.
const adminRoute = routeWrapper<RequestWithAuth, never>(adminMiddleware);
export function withAdmin<H extends NextHandler<RequestWithAuth>>(
  scope: string,
  handler: H,
) {
  return adminRoute(scope, handler);
}

function isErrorWithConfigAndHeaders(
  error: unknown,
): error is { config: { headers: unknown } } {
  return (
    typeof error === "object" &&
    error !== null &&
    "config" in error &&
    "headers" in (error as { config: Record<string, unknown> }).config
  );
}

function getLogger(req: NextRequest): Logger {
  const reqWithLogger = req as RequestWithLogger;
  return reqWithLogger.logger || logger;
}

function getEmailAccountId(req: NextRequest): string | undefined {
  const authReq = req as Partial<RequestWithEmailAccount>;
  return authReq.auth?.emailAccountId;
}

function getDefaultAuditActorType(scope?: string): AuditActorType {
  return scope?.startsWith("cron/") ? "system" : "anonymous";
}

function getRequestId(rawRequestId: string | null) {
  if (rawRequestId && UUID_V4_REGEX.test(rawRequestId)) return rawRequestId;
  return randomUUID();
}

function getRequestPath(req: NextRequest) {
  return req.nextUrl.pathname;
}

function flushLogger(req: NextRequest) {
  const reqWithLogger = req as RequestWithLogger;
  if (reqWithLogger.logger) {
    const loggerToFlush = reqWithLogger.logger;
    after(async () => {
      await flushLoggerSafely(loggerToFlush, { url: getRequestPath(req) });
    });
  }
}

async function runTimedMiddlewareStep<T>({
  logger,
  step,
  operation,
}: {
  logger: Logger;
  step: string;
  operation: () => Promise<T>;
}): Promise<T> {
  const startedAt = Date.now();
  const slowStepLogTimeout = setTimeout(() => {
    logger.warn("Middleware step still running", {
      step,
      elapsedMs: Date.now() - startedAt,
    });
  }, SLOW_MIDDLEWARE_STEP_MS);

  try {
    return await operation();
  } finally {
    clearTimeout(slowStepLogTimeout);
    const durationMs = Date.now() - startedAt;
    if (durationMs > SLOW_MIDDLEWARE_STEP_MS) {
      logger.warn("Middleware step completed slowly", {
        step,
        durationMs,
      });
    }
  }
}

function logSlowMiddlewareTotal({
  logger,
  middleware,
  startedAt,
}: {
  logger: Logger;
  middleware: string;
  startedAt: number;
}) {
  const durationMs = Date.now() - startedAt;
  if (durationMs > SLOW_MIDDLEWARE_TOTAL_MS) {
    logger.warn("Middleware completed slowly", {
      middleware,
      durationMs,
    });
  }
}

function getSafeErrorStatusCode(statusCode?: number) {
  return typeof statusCode === "number" &&
    Number.isInteger(statusCode) &&
    statusCode >= 400 &&
    statusCode <= 599
    ? statusCode
    : 400;
}
