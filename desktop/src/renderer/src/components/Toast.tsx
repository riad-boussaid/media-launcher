import type { CSSProperties, FocusEvent, JSX } from "react";
import type { ToastState } from "../lib/useToast";

function ToastIcon({ variant }: { variant: string }): JSX.Element {
  if (variant === "toast-error") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9.5" />
        <line x1="12" y1="7.5" x2="12" y2="12.5" />
        <line x1="12" y1="16.5" x2="12.01" y2="16.5" />
      </svg>
    );
  }
  if (variant === "toast-warning") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    );
  }
  if (variant === "toast-info") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9.5" />
        <line x1="12" y1="11" x2="12" y2="16.5" />
        <line x1="12" y1="7.5" x2="12.01" y2="7.5" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6.5 9.5 17 4 11.5" />
    </svg>
  );
}

export function Toast({
  toast,
  onDismiss,
  onPause,
  onResume,
}: {
  toast: ToastState | null;
  onDismiss: () => void;
  onPause?: () => void;
  onResume?: () => void;
}): JSX.Element | null {
  if (!toast) return null;
  const isError = toast.variant === "toast-error";
  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      onResume?.();
    }
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: pauses the dismiss timer on hover/focus
    <div
      key={toast.id}
      className={`toast ${toast.variant}`}
      style={{ "--toast-duration": `${toast.duration}ms` } as CSSProperties}
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      aria-atomic="true"
      onMouseEnter={onPause}
      onMouseLeave={onResume}
      onFocus={onPause}
      onBlur={handleBlur}
    >
      <span className="toast-icon">
        <ToastIcon variant={toast.variant} />
      </span>
      <span className="toast-msg">{toast.msg}</span>
      {toast.undo && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            const undo = toast.undo;
            onDismiss();
            undo?.();
          }}
        >
          Undo
        </button>
      )}
      <button
        type="button"
        className="toast-close"
        aria-label="Dismiss notification"
        onClick={onDismiss}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
      <span className="toast-progress" aria-hidden="true" />
    </div>
  );
}
