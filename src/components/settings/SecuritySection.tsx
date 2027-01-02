"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { AuthenticatorFlow, field, primary, secondary, type Device } from "@/components/auth/AuthenticatorFlow";

export function SecuritySection({ email, devices }: { email: string; devices: Device[] }) {
  const [change, setChange] = useState<"add" | Device | null>(null);
  const [client, setClient] = useState<ReturnType<typeof createClient> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  function cancel() {
    setClient(null);
    setChange(null);
    setError(false);
  }

  async function reauthenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const password = String(new FormData(form).get("password"));
    form.reset();
    setBusy(true);
    setError(false);
    try {
      const fresh = createClient();
      const { data, error } = await fresh.auth.signInWithPassword({ email, password });
      if (error || !data.session) throw new Error();
      const factors = await fresh.auth.mfa.listFactors();
      if (!factors.data || factors.data.totp.length !== devices.length ||
        !devices.every(d => factors.data.totp.some(f => f.id === d.id))) throw new Error();
      setClient(fresh);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-sm leading-6 dark:border-slate-800 dark:bg-slate-900">
      <h3 className="font-semibold">二段階認証</h3>
      {!change ? (
        <>
          <p>{devices.length ? `登録済みの認証端末は${devices.length}件です。ログインにはいずれか1つのコードを使います。`
            : "未設定です。認証アプリでログイン時の本人確認を追加できます。"}</p>
          <ul className="divide-y divide-slate-200 dark:divide-slate-700">
            {devices.map(device => (
              <li key={device.id} className="flex items-center justify-between gap-3 py-2">
                <span className="break-all">{device.name}</span>
                {devices.length > 1 && <button type="button" onClick={() => setChange(device)}
                  aria-label={device.name + "を解除"} className="shrink-0 px-2 py-2 font-medium text-rose-700 dark:text-rose-300">解除</button>}
              </li>
            ))}
          </ul>
          {devices.length < 2 && <p className="rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
            紛失に備え、普段使う端末と独立した予備の2件を別々に登録してください。
          </p>}
          <button className={primary} type="button" onClick={() => setChange("add")}>
            {devices.length ? "認証端末を追加" : "二段階認証を設定する"}
          </button>
          <p>機種変更は新しい端末を登録し、ログインを確認してから旧端末を解除してください。最後の1件は解除できません。</p>
        </>
      ) : client ? (
        <AuthenticatorFlow client={client} devices={devices} action={change === "add" ? "add" : "remove"}
          removeId={change === "add" ? undefined : change.id} onCancel={cancel} />
      ) : (
        <form onSubmit={reauthenticate} className="space-y-4">
          <p>{change === "add" ? "認証端末を追加します。" : `「${change.name}」を解除します。`}本人確認のためパスワードを入力してください。</p>
          <label className="block">現在のパスワード
            <input className={field} name="password" type="password" autoComplete="current-password" required />
          </label>
          {error && <p role="alert" className="text-rose-700 dark:text-rose-300">確認できませんでした。パスワードを確認し、画面を更新して再度お試しください。</p>}
          <button className={primary} disabled={busy}>本人確認を進める</button>
          <button className={secondary} disabled={busy} type="button" onClick={cancel}>キャンセル</button>
        </form>
      )}
    </section>
  );
}
