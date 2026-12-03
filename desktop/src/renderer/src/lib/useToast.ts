import { useEffect, useRef, useState } from "react";

export type ToastState = { msg: string; variant: string; undo?: () => void };

const TOAST_UNDO_MS = 4800;

/** Shared toast state for list pages, including the undo window. */
export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hideToast = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  };

  const showToast = (
    msg: string,
    variant = "toast-success",
    undo?: () => void,
  ) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setToast({ msg, variant, undo });
    timerRef.current = setTimeout(
      () => {
        timerRef.current = null;
        setToast(null);
      },
      undo ? TOAST_UNDO_MS : 2200,
    );
  };

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  return { toast, showToast, hideToast };
}
