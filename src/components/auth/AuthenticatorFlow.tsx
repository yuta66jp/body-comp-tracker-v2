"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { createClient } from "@/lib/supabase/client";
import { submitLogin } from "@/lib/auth/browserSession";

type Client = ReturnType<typeof createClient>;
export type Device = { id: string; name: string };
type Pending = { id: string; qr: string; key: string };
type Props = {
  client: Client;
  devices: Device[];
  action: "login" | "add" | "remove" | "recovery";
  removeId?: string;
  onCancel: () => void;
};

export const field = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base dark:border-slate-600 dark:bg-slate-950";
export const primary = "w-full rounded-lg bg-blue-600 px-4 py-3 font-semibold text-white hover:bg-blue-700 disabled:opacity-60";
export const secondary = "w-full rounded-lg border border-slate-300 px-4 py-3 font-semibold dark:border-slate-600 disabled:opacity-60";

export function AuthenticatorFlow({ client, devices, action, removeId, onCancel }: Props) {
  const router = useRouter();
  const options = devices.filter(d => d.id !== removeId);
  const [selected, setSelected] = useState(options[0]?.id ?? "");
  const [mode, setMode] = useState<"verify" | "register" | "done">(
    action === "recovery" || (action === "add" && !devices.length) ? "register" : "verify",
  );
  const [count, setCount] = useState(devices.length);
  const [deviceName, setDeviceName] = useState(devices.length === 0 ? "メイン" : devices.length === 1 ? "予備" : "新しい端末");
  const [pending, setPending] = useState<Pending | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    const timer = setTimeout(() => {
      active.current = false;
      setExpired(true);
      setPending(null);
      setCode("");
      setError("");
    }, 5 * 60_000);
    return () => {
      active.current = false;
      clearTimeout(timer);
    };
  }, []);

  async function cancel() {
    setBusy(true);
    setPending(null);
    setCode("");
    try {
      if (pending) {
        const { data } = await client.auth.mfa.listFactors();
        if (data?.all.some(f => f.id === pending.id && f.status === "unverified")) {
          await client.auth.mfa.unenroll({ factorId: pending.id });
        }
      }
    } catch {
      // Never retry removal of a factor whose verification state is uncertain.
    } finally {
      await client.auth.signOut({ scope: "local" }).catch(() => undefined);
      onCancel();
    }
  }

  async function register() {
    setBusy(true);
    setError("");
    setShowKey(false);
    try {
      const { data, error } = await client.auth.mfa.enroll({
        factorType: "totp",
        issuer: "Body Composition Tracker",
        friendlyName: `${deviceName.trim()} · ${crypto.randomUUID().slice(0, 4)}`,
      });
      if (!active.current) return;
      if (error || !data) throw new Error();
      // Keep the QR and key only in this form. Do not embed provider SVG as HTML.
      const raw = data.totp.qr_code;
      const qr = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(raw.slice(raw.indexOf(",") + 1));
      setPending({ id: data.id, qr, key: data.totp.secret });
    } catch {
      setError("登録を開始できませんでした。時間をおいてやり直してください。");
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    const factorId = pending?.id ?? selected;
    if (!factorId || !/^\d{6}$/.test(code) || busy) return;
    setBusy(true);
    setError("");
    setCode("");
    try {
      const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code });
      if (!active.current) return;
      if (error) {
        setError(error.status === 429 ? "試行回数が多いため、時間をおいてください。"
          : "確認できませんでした。選んだ端末の新しい6桁のコードでお試しください。");
        return;
      }
      if (action === "add" && !pending) {
        setMode("register");
        return;
      }
      if (action === "remove") {
        const { data } = await client.auth.mfa.listFactors();
        if (!active.current || !removeId || !data?.totp.some(f => f.id === selected) ||
            !data.totp.some(f => f.id === removeId)) throw new Error();
        const result = await client.auth.mfa.unenroll({ factorId: removeId });
        if (result.error) throw new Error();
      }
      setPending(null);
      const { data: { session } } = await client.auth.getSession();
      if (!active.current) return;
      if (!session) throw new Error();
      const result = await submitLogin(session);
      if (result === "recovery") {
        const next = count + (pending ? 1 : 0);
        setCount(next);
        setDeviceName("予備");
        setMode(next < 2 ? "register" : "done");
        return;
      }
      if (result !== "ready") throw new Error();
      // Discard the transient client and any cached server data from the old session.
      window.location.reload();
    } catch {
      setError("認証状態を確認できません。ログインからやり直してください。");
      setExpired(true);
      setPending(null);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (mode === "done" || expired) return (
    <div className="space-y-4 text-sm">
      <p role="status">{expired ? error || "時間切れです。本人確認からやり直してください。"
        : "再登録を確認しました。管理者による復旧確認後に、再度ログインしてください。"}</p>
      <button className={secondary} type="button" disabled={busy} onClick={cancel}>戻る</button>
    </div>
  );

  return (
    <form className="space-y-4 text-sm leading-6" onSubmit={confirm}>
      {mode === "verify" ? (
        <>
          <h2 className="text-lg font-semibold">二段階認証</h2>
          <p>{action === "remove" ? "残す端末のコードで、選んだ端末の解除を確定します。"
            : "認証アプリに表示されるコードを入力してください。"}</p>
          <label className="block font-medium">認証端末
            <select className={field} value={selected} onChange={e => { setSelected(e.target.value); setCode(""); }}>
              {options.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
          <p className="text-xs text-slate-500 dark:text-slate-400">端末を紛失した場合は予備を選択してください。すべて使えない場合は管理者による復旧が必要です。</p>
        </>
      ) : (
        <>
          <h2 className="text-lg font-semibold">{count ? "別の認証端末を追加" : "最初の認証端末を登録"}</h2>
          <p>登録を確定すると他の端末では再ログインが必要になります。登録情報は共有しないでください。</p>
          {!pending ? (
            <>
              <label className="block font-medium">端末の名前
                <input className={field} value={deviceName} maxLength={20} autoComplete="off"
                  onChange={e => setDeviceName(e.target.value)} />
              </label>
              <button type="button" disabled={busy || !deviceName.trim()} className={primary} onClick={register}>QRコードを表示</button>
            </>
          ) : (
            <>
              <p>認証アプリで次のQRコードを読み取ってください。</p>
              {/* A local data URL must never go through the image optimization service. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pending.qr} width="216" height="216" alt="認証アプリ登録用QRコード" className="mx-auto bg-white p-2" />
              <button type="button" onClick={() => setShowKey(!showKey)} aria-expanded={showKey}
                className="font-medium text-blue-700 dark:text-blue-300">{showKey ? "手動入力用キーを隠す" : "手動入力用キーを表示"}</button>
              {showKey && <code className="block select-all break-all rounded-lg bg-slate-100 p-3 dark:bg-slate-800">{pending.key}</code>}
            </>
          )}
        </>
      )}
      {(mode === "verify" || pending) && (
        <>
          <label className="block font-medium">6桁の認証コード
            <input className={field + " text-center font-mono text-xl tracking-[.3em]"} type="text" inputMode="numeric"
              pattern="[0-9]{6}" autoComplete="one-time-code" required maxLength={6} value={code}
              onChange={e => setCode(e.target.value.replace(/\D/g, ""))} />
          </label>
          <button disabled={busy || code.length !== 6} className={primary}>
            {pending ? "登録を確定" : action === "remove" ? "解除を確定" : "認証する"}
          </button>
        </>
      )}
      {error && <p role="alert" className="text-rose-700 dark:text-rose-300">{error}</p>}
      <button type="button" disabled={busy} className={secondary} onClick={cancel}>キャンセル</button>
    </form>
  );
}
