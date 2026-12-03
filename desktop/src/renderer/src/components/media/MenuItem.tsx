import type { JSX, ReactNode } from "react";

import { CheckIcon } from "./icons";

export function MenuItem({
  icon,
  label,
  onClick,
  disabled,
  danger,
  hint,
  checked,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  hint?: string;
  checked?: boolean;
}): JSX.Element {
  return (
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
      {...(checked === undefined ? {} : { "aria-checked": checked })}
      disabled={disabled}
      title={hint}
      onClick={onClick}
      className={`flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-xs transition-colors disabled:cursor-default disabled:opacity-40 ${
        danger
          ? "text-danger hover:bg-danger/10"
          : "text-text-dim hover:bg-elevated hover:text-text"
      }`}
    >
      <span
        className={`flex h-4 w-4 flex-none items-center justify-center ${
          danger ? "text-danger" : "text-muted"
        }`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {checked && (
        <span className="flex h-4 w-4 flex-none items-center justify-center text-accent">
          <CheckIcon className="h-3.5 w-3.5" />
        </span>
      )}
    </button>
  );
}
