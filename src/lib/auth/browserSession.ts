import type { Session } from "@supabase/supabase-js";

export const LOGOUT_EVENT_KEY = "bc-logout";

async function requestSessionChange(options: RequestInit): Promise<Response> {
  const send = () => fetch("/api/auth/session", options);
  // Tabs share the same rotating cookies, including on the next login.
  return navigator.locks ? navigator.locks.request("bc-auth-session", send) : send();
}

function clearSupabaseBrowserStorage(): void {
  for (const name of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = window[name];
      for (let i = storage.length - 1; i >= 0; i -= 1) {
        const key = storage.key(i);
        if (key && /^sb-.+-auth-token$/.test(key)) {
          storage.removeItem(key);
        }
      }
    } catch {
      // Storage restrictions must not prevent server-side logout.
    }
  }
}

export async function submitLogin(session: Session) {
  try {
    clearSupabaseBrowserStorage();
    const response = await requestSessionChange({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accessToken: session.access_token,
        expiresAt: session.expires_at,
        refreshToken: session.refresh_token,
      }),
    });
    if (response.ok) return "ready";
    if (response.status === 403) {
      const { step } = await response.json();
      if (step === "verify" || step === "recovery" || step === "blocked") return step as "verify" | "recovery" | "blocked";
    }
  } catch {
    // Never include the request, token or provider response in diagnostics.
  }
  return "failed";
}

export async function syncAuthCookie(session: Session | null): Promise<boolean> {
  if (typeof window === "undefined") return true;
  if (session) return await submitLogin(session) === "ready";

  try {
    clearSupabaseBrowserStorage();
    const response = await requestSessionChange({ method: "DELETE" });
    if (!response.ok || !(await response.json()).ok) return false;
    try {
      window.localStorage.setItem(LOGOUT_EVENT_KEY, String(Date.now()));
    } catch {
      // Other tabs will re-evaluate the server cookies on their next refresh.
    }
    return true;
  } catch {
    return false;
  }
}

export async function refreshAuthCookie(): Promise<boolean> {
  if (typeof window === "undefined") return true;

  try {
    clearSupabaseBrowserStorage();
    const response = await requestSessionChange({ method: "PATCH" });
    return response.ok;
  } catch {
    return false;
  }
}
