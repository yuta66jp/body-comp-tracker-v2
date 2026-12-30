"use client";

import { createContext, type RefObject } from "react";

export type CalendarHandle = { openFrom: (trigger: HTMLButtonElement) => void };
export type LogEditorHandle = { openDate: (date: string, trigger: HTMLButtonElement) => void };
export const LogEditorLauncher = createContext<RefObject<LogEditorHandle | null> | null>(null);

export const CalendarLauncher = createContext<RefObject<CalendarHandle | null> | null>(null);
