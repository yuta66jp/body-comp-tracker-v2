import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { isAllowedUser } from "./session";

// Never infer the authentication level from unverified browser data.
// Use the same bearer token for Auth, the policy decision and all subsequent queries.
export function requestClient(accessToken?: string) {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      global: accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : undefined,
    },
  );
}

export async function checkAccess(token: string) {
  const client = requestClient(token);
  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !isAllowedUser(user)) return null;
  const { data: state, error: policyError } = await client.rpc("app_auth_state");
  if (policyError) return null;
  if (state === "ready" || state === "prepare") return { state, user, client } as const;
  if (state === "verify" || state === "recovery" || state === "blocked") return { state } as const;
  return null;
}
