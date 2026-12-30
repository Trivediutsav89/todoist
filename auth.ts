import NextAuth from "next-auth";
import { authConfig } from "./auth.config";
import Credentials from "next-auth/providers/credentials";
import { headers } from "next/headers";
import { verifyCredentials } from "@/lib/auth-credentials";
import { getClientIp } from "@/lib/rate-limit";

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null;
        }
        let requestHeaders: Headers;
        try {
          requestHeaders = new Headers(await headers());
        } catch {
          // Only occurs outside a request context (e.g., direct test harness).
          requestHeaders = new Headers();
        }
        const ip = getClientIp(requestHeaders);
        const result = await verifyCredentials(
          credentials.email as string,
          credentials.password as string,
          ip,
        );
        if (result.status !== "ok") return null;
        return result.user;
      },
    }),
  ],
});
