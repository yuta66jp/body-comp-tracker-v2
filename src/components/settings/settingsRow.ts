"use client";

import { createContext, useContext, useEffect } from "react";

export type SettingPage = "season" | "macro" | "profile" | "health" | "security" | "theme" | "data";
export const RowContext = createContext<((id: SettingPage, text?: string) => void) | null>(null);

export function useSettingsRow(id: SettingPage, text?: string) {
  const update = useContext(RowContext);
  useEffect(() => {
    update?.(id, text);
    return () => update?.(id);
  }, [id, text, update]);
}
