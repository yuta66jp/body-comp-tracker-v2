"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { syncAuthCookie } from "@/lib/auth/browserSession";

export function SignOutButton() {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut() {
    setSigningOut(true);
    setFailed(false);
    if (!await syncAuthCookie(null)) {
      setFailed(true);
      setSigningOut(false);
      return;
    }
    router.refresh();
  }

  return (
    <>
      {failed && (
        <span role="alert" className="text-xs text-rose-600 dark:text-rose-300">
          ログアウトを確認できません。もう一度お試しください。
        </span>
      )}
      <button
        type="button"
        onClick={signOut}
        disabled={signingOut}
        aria-label="ログアウト"
        title="ログアウト"
        className="ml-auto flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-60 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
      >
        <LogOut size={16} />
      </button>
    </>
  );
}
