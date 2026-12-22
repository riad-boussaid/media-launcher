import { useCallback, useEffect, useRef, useState } from "react";

export type ToastVariant =
  | "toast-success"
  | "toast-error"
  | "toast-warning"
  | "toast-info";

export interface ToastState {
  /** Increments for every toast so its entry animation restarts. */
  id: number;
  msg: string;
  variant: string;
  undo?: () => void;
  duration: number;
}

const TOAST_UNDO_MS = 5200;
const TOAST_MS = 3000;

/** Shared toast state with hover/focus pause and an undo window. */
export function useToast(defaultVariant: ToastVariant = "toast-success") {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deadlineRef = useRef<number | null>(null);
  const remainingRef = useRef(0);
  const nextIdRef = useRef(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    deadlineRef.current = null;
  }, []);

  const schedule = useCallback((duration: number) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    const ms = Math.max(0, duration);
    remainingRef.current = ms;
    deadlineRef.current = Date.now() + ms;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      deadlineRef.current = null;
      remainingRef.current = 0;
      setToast(null);
    }, ms);
  }, []);

  const hideToast = useCallback(() => {
    clearTimer();
    remainingRef.current = 0;
    setToast(null);
  }, [clearTimer]);

  const showToast = useCallback(
    (msg: string, variant: string = defaultVariant, undo?: () => void) => {
      nextIdRef.current += 1;
      const duration = undo ? TOAST_UNDO_MS : TOAST_MS;
      setToast({
        id: nextIdRef.current,
        msg,
        variant,
        undo,
        duration,
      });
      schedule(duration);
    },
    [defaultVariant, schedule],
  );

  const pauseToast = useCallback(() => {
    if (!timerRef.current) return;
    clearTimeout(timerRef.current);
    timerRef.current = null;
    if (deadlineRef.current !== null) {
      remainingRef.current = Math.max(0, deadlineRef.current - Date.now());
      deadlineRef.current = null;
    }
  }, []);

  const resumeToast = useCallback(() => {
    if (timerRef.current || remainingRef.current <= 0) return;
    schedule(remainingRef.current);
  }, [schedule]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  return { toast, showToast, hideToast, pauseToast, resumeToast };
}
