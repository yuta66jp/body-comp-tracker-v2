import { fetchClientData } from "./fetchJson";

afterEach(() => jest.restoreAllMocks());

it.each([
  [400, "日付を確認"],
  [401, "ログインし直してください"],
  [409, "再読み込み"],
  [500, "再試行"],
] as const)("エラー本文を使わずステータス %s に応じて案内する", async (status, message) => {
  jest.spyOn(global, "fetch").mockResolvedValue(Response.json({ error: "internal-detail" }, { status }));
  await expect(fetchClientData("/api/client-data")).rejects.toThrow(message);
});

it("通信・形式の異常は再試行に統一し、正常な空データは保持する", async () => {
  jest.spyOn(global, "fetch")
    .mockRejectedValueOnce(new Error("internal-detail"))
    .mockResolvedValueOnce(new Response("internal-detail"))
    .mockResolvedValueOnce(Response.json({ error: "internal-detail" }))
    .mockResolvedValueOnce(Response.json({ data: null }));
  for (let i = 0; i < 3; i++) {
    await expect(fetchClientData("/api/client-data")).rejects.toThrow("再試行");
  }
  await expect(fetchClientData("/api/client-data")).resolves.toBeNull();
});
