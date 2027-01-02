import { cache } from "react";
import { cookies } from "next/headers";
import { AUTH_ACCESS_TOKEN_COOKIE, AUTH_LOGOUT_COOKIE } from "@/lib/auth/session";
import { checkAccess, requestClient } from "@/lib/auth/access";

// React only shares this decision within a render. Do not persist it across requests.
const currentAccess = cache(async () => {
  const jar = await cookies();
  const token = !jar.has(AUTH_LOGOUT_COOKIE) && jar.get(AUTH_ACCESS_TOKEN_COOKIE)?.value;
  if (!token) return null;
  const access = await checkAccess(token);
  return access?.user ? access : null;
});

/** Server-side client with the user's RLS permissions. Never a service role. */
export async function createClient() {
  return (await currentAccess())?.client ?? requestClient();
}

export async function getCurrentUser() {
  return (await currentAccess())?.user ?? null;
}

export async function requireCurrentUser() {
  const user = await getCurrentUser();
  if (!user) {
    throw new Error("auth_required");
  }
  return user;
}
