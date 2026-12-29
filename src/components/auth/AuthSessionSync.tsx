"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { LOGOUT_EVENT_KEY, refreshAuthCookie } from "@/lib/auth/browserSession";

export function AuthSessionSync() {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;

    const refreshAndResync = async () => {
      await refreshAuthCookie();
      if (!cancelled) router.refresh();
    };

    void refreshAndResync();

    const onStorage = (event: StorageEvent) => {
      if (event.key === LOGOUT_EVENT_KEY) router.refresh();
    };
    window.addEventListener("storage", onStorage);

    const intervalId = window.setInterval(() => {
      void refreshAndResync();
    }, 10 * 60 * 1000);

    return () => {
      cancelled = true;
      window.removeEventListener("storage", onStorage);
      window.clearInterval(intervalId);
    };
  }, [router]);

  return null;
}
