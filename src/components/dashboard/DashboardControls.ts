"use client";

import { createContext, type RefObject } from "react";

export type CalendarHandle = { openFrom: (trigger: HTMLButtonElement) => void };
export const CalendarLauncher = createContext<RefObject<CalendarHandle | null> | null>(null);
