import { createClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { revalidateAfterImport } from "@/app/actions/importDailyLogs";
import { revalidateForecastAccuracy } from "@/app/forecast-accuracy/actions";
import { revalidateTdee } from "@/app/tdee/actions";
import { AUTH_REQUIRED_MESSAGE } from "@/lib/auth/actionErrors";

jest.mock("@supabase/supabase-js", () => ({ createClient: jest.fn() }));
jest.mock("next/headers", () => ({ cookies: jest.fn() }));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

const getUser = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  jest.replaceProperty(process, "env", { ...process.env, ALLOWED_AUTH_EMAIL: "owner@example.invalid" });
  (cookies as jest.Mock).mockResolvedValue(new Map());
  (createClient as jest.Mock).mockReturnValue({ auth: { getUser } });
});

afterEach(() => jest.restoreAllMocks());

describe.each([
  { action: revalidateAfterImport, paths: ["/", "/history", "/macro", "/tdee", "/settings"] },
  { action: revalidateTdee, paths: ["/tdee"] },
  { action: revalidateForecastAccuracy, paths: ["/forecast-accuracy"] },
])("表示更新 $paths", ({ action, paths }) => {
  it.each([null, { email: "other@example.invalid" }])("未ログイン・許可対象外なら更新しない %#", async (user) => {
    getUser.mockResolvedValueOnce({ data: { user } });
    await expect(action()).resolves.toEqual({
      ok: false, message: AUTH_REQUIRED_MESSAGE, reason: "auth_required",
    });
    expect(getUser).toHaveBeenCalledTimes(1);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("許可された本人の操作では既存の対象だけを各1回更新する", async () => {
    getUser.mockResolvedValueOnce({ data: { user: { email: "owner@example.invalid" } } });
    await expect(action()).resolves.toEqual({ ok: true });
    expect(getUser).toHaveBeenCalledTimes(1);
    expect((revalidatePath as jest.Mock).mock.calls).toEqual(paths.map((path) => [path]));
  });
});
