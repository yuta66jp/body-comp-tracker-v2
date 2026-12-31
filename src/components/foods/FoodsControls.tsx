"use client";

import { createContext, type MutableRefObject } from "react";
import { Plus } from "lucide-react";

type CreateIngredient = (name: string, select: (saved: string) => void) => void;
export const RegisterIngredient = createContext<CreateIngredient | null>(null);

export type CloseDraft = (afterClose: () => void) => void;
export const DraftContext = createContext<MutableRefObject<CloseDraft | null> | null>(null);

export function RegisterButton({ name, disabled, onClick }: {
  name: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" aria-label={name + "を登録"} onClick={onClick} disabled={disabled}
      className="absolute right-0 top-0 flex min-h-11 items-center gap-1.5 rounded-xl bg-blue-700 px-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-800 disabled:opacity-50 md:px-4 dark:bg-blue-600">
      <Plus size={16} aria-hidden="true" />
      <span className="hidden md:inline">{name}を登録</span><span className="md:hidden">登録</span>
    </button>
  );
}
