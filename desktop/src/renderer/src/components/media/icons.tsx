import type { JSX, ReactNode } from "react";

export function Icon({
  className = "h-3.5 w-3.5",
  children,
}: {
  className?: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function SearchIcon({ className }: { className?: string }): JSX.Element {
  return (
    <Icon className={className}>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.35-4.35" />
    </Icon>
  );
}

export function XIcon({ className }: { className?: string }): JSX.Element {
  return (
    <Icon className={className}>
      <path d="M18 6 6 18M6 6l12 12" />
    </Icon>
  );
}

export function SelectIcon({ className }: { className?: string }): JSX.Element {
  return (
    <Icon className={className}>
      <path d="m3 5 1.5 1.5L7 4" />
      <path d="m3 11 1.5 1.5L7 10" />
      <path d="m3 17 1.5 1.5L7 16" />
      <path d="M11 5h10M11 11h10M11 17h10" />
    </Icon>
  );
}

export function MoreIcon({ className }: { className?: string }): JSX.Element {
  return (
    <Icon className={className}>
      <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="2.5" />
    </Icon>
  );
}

export function PlayIcon({ className }: { className?: string }): JSX.Element {
  return (
    <Icon className={className}>
      <polygon points="6 3 20 12 6 21 6 3" />
    </Icon>
  );
}

export function PlayFillIcon({
  className,
}: {
  className?: string;
}): JSX.Element {
  return (
    <Icon className={className}>
      <polygon points="8 5 19 12 8 19 8 5" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function PlayNextIcon({
  className,
}: {
  className?: string;
}): JSX.Element {
  return (
    <Icon className={className}>
      <polygon points="5 4 15 12 5 20 5 4" />
      <path d="M19 5v14" />
    </Icon>
  );
}

export function BookmarkIcon({
  className,
  filled = false,
}: {
  className?: string;
  filled?: boolean;
}): JSX.Element {
  return (
    <Icon className={className}>
      <path
        d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"
        fill={filled ? "currentColor" : "none"}
      />
    </Icon>
  );
}

export function QueueIcon({ className }: { className?: string }): JSX.Element {
  return (
    <Icon className={className}>
      <path d="M3 6h12M3 12h9M3 18h9" />
      <path d="M18 12v8M14 16h8" />
    </Icon>
  );
}

export function CopyIcon({ className }: { className?: string }): JSX.Element {
  return (
    <Icon className={className}>
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </Icon>
  );
}

export function ExternalIcon({
  className,
}: {
  className?: string;
}): JSX.Element {
  return (
    <Icon className={className}>
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </Icon>
  );
}

export function TrashIcon({ className }: { className?: string }): JSX.Element {
  return (
    <Icon className={className}>
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </Icon>
  );
}

export function CheckIcon({ className }: { className?: string }): JSX.Element {
  return (
    <Icon className={className}>
      <path d="M20 6 9 17l-5-5" />
    </Icon>
  );
}

export function ChevronRightIcon({
  className,
}: {
  className?: string;
}): JSX.Element {
  return (
    <Icon className={className}>
      <path d="m9 18 6-6-6-6" />
    </Icon>
  );
}

export function ShortsIcon({ className }: { className?: string }): JSX.Element {
  return (
    <Icon className={className}>
      <rect x="7" y="2" width="10" height="20" rx="2" />
      <path d="m10.5 8 4.5 3-4.5 3z" />
    </Icon>
  );
}

export function HistoryIcon({
  className,
}: {
  className?: string;
}): JSX.Element {
  return (
    <Icon className={className}>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l4 2" />
    </Icon>
  );
}

export function ClipboardIcon({
  className,
}: {
  className?: string;
}): JSX.Element {
  return (
    <Icon className={className}>
      <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
    </Icon>
  );
}

export function AlertIcon({ className }: { className?: string }): JSX.Element {
  return (
    <Icon className={className}>
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </Icon>
  );
}

export function ChevronDownIcon({
  className,
}: {
  className?: string;
}): JSX.Element {
  return (
    <Icon className={className}>
      <path d="m6 9 6 6 6-6" />
    </Icon>
  );
}

export function RefreshIcon({
  className,
}: {
  className?: string;
}): JSX.Element {
  return (
    <Icon className={className}>
      <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" />
      <path d="M21 3v5h-5" />
    </Icon>
  );
}

export function RotateIcon({ className }: { className?: string }): JSX.Element {
  return (
    <Icon className={className}>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </Icon>
  );
}

export function ArrowUpIcon({
  className,
}: {
  className?: string;
}): JSX.Element {
  return (
    <Icon className={className}>
      <path d="m18 15-6-6-6 6" />
    </Icon>
  );
}

export function ArrowDownIcon({
  className,
}: {
  className?: string;
}): JSX.Element {
  return (
    <Icon className={className}>
      <path d="m6 9 6 6 6-6" />
    </Icon>
  );
}

export function GripIcon({ className }: { className?: string }): JSX.Element {
  return (
    <Icon className={className}>
      <g fill="currentColor" stroke="none">
        <circle cx="9" cy="6" r="1.4" />
        <circle cx="15" cy="6" r="1.4" />
        <circle cx="9" cy="12" r="1.4" />
        <circle cx="15" cy="12" r="1.4" />
        <circle cx="9" cy="18" r="1.4" />
        <circle cx="15" cy="18" r="1.4" />
      </g>
    </Icon>
  );
}

export function DownloadIcon({
  className,
}: {
  className?: string;
}): JSX.Element {
  return (
    <Icon className={className}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </Icon>
  );
}

export function UploadIcon({ className }: { className?: string }): JSX.Element {
  return (
    <Icon className={className}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </Icon>
  );
}
