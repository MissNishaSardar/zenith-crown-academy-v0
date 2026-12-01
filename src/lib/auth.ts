import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { admin, username } from "better-auth/plugins";
import { nextCookies } from "better-auth/next-js";

import prisma from "./dbClient/prisma";
import { ac, defaultRole, roles } from "./auth/permissions";
import { serverEnv } from "./env/serverEnv";

export const auth = betterAuth({
  baseURL: serverEnv.BETTER_AUTH_URL,
  trustedOrigins: (() => {
    const extra =
      serverEnv.BETTER_AUTH_TRUSTED_ORIGINS?.split(",")
        .map((origin) => origin.trim())
        .filter(Boolean) ?? [];
    return extra.length > 0 ? extra : [serverEnv.BETTER_AUTH_URL];
  })(),
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 3 },
    },
  },
  advanced: {
    ipAddress: {
      // Prefer the proxy header when present, fall back to the standard
      // header for direct connections. Order matters: a client can spoof
      // later entries, so the proxy-controlled header stays first.
      ipAddressHeaders: ["x-real-ip", "x-forwarded-for"],
    },
  },
  database: prismaAdapter(prisma, {
    provider: "sqlite",
  }),
  user: {
    additionalFields: {
      activeRole: { type: "string", required: false },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: 60 * 30,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async () => {
      // No mail service is configured yet. Fail loudly in production
      // so password recovery is not silently broken. Admins can use
      // the administrator set password action until mail is added.
      if (process.env.NODE_ENV === "production") {
        throw new Error("Password reset email is not configured.");
      }
    },
  },
  plugins: [
    admin({
      ac,
      roles,
      defaultRole,
    }),
    username({ displayUsername: false }),
    nextCookies(),
  ],
  secret: serverEnv.BETTER_AUTH_SECRET,
});

export type Session = typeof auth.$Infer.Session;
