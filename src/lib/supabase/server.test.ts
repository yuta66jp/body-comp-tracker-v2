import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { AUTH_ACCESS_TOKEN_COOKIE, AUTH_LOGOUT_COOKIE } from "@/lib/auth/session";
import { createClient, getCurrentUser } from "./server";

jest.mock("@supabase/supabase-js", () => ({ createClient: jest.fn() }));
jest.mock("next/headers", () => ({ cookies: jest.fn() }));

it("ignores late access cookies on reload until a new login removes the logout marker", async () => {
  const jar = new Map([
    [AUTH_LOGOUT_COOKIE, { value: "done" }],
    [AUTH_ACCESS_TOKEN_COOKIE, { value: "late-access" }],
  ]);
  (cookies as jest.Mock).mockResolvedValue(jar);
  await createClient();
  expect((createSupabaseClient as jest.Mock).mock.calls[0][2].global).toBeUndefined();

  jar.delete(AUTH_LOGOUT_COOKIE);
  jar.set(AUTH_ACCESS_TOKEN_COOKIE, { value: "new-access" });
  (createSupabaseClient as jest.Mock).mockReturnValue({
    auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) },
    rpc: async () => ({ data: "ready" }),
  });
  await createClient();
  expect((createSupabaseClient as jest.Mock).mock.calls[1][2].global.headers.Authorization)
    .toBe("Bearer new-access");
});

it("does not expose a partial session to server code or data requests", async () => {
  (cookies as jest.Mock).mockResolvedValue(new Map([[AUTH_ACCESS_TOKEN_COOKIE, { value: "partial" }]]));
  (createSupabaseClient as jest.Mock).mockReturnValue({
    auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) },
    rpc: async () => ({ data: "verify" }),
  });
  expect(await getCurrentUser()).toBeNull();
  await createClient();
  expect((createSupabaseClient as jest.Mock).mock.calls.at(-1)[2].global).toBeUndefined();
});
