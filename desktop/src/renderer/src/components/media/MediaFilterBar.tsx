interface FilterChip<T extends string> {
  value: T;
  label: string;
  count: number;
}

interface SiteOption {
  host: string;
  count: number;
}

/** Filter pills plus the site select shared by History and Watch Later. */
export function MediaFilterBar<T extends string>({
  legend,
  chips,
  filter,
  onFilterChange,
  site,
  siteOptions,
  onSiteChange,
  totalCount,
}: {
  legend: string;
  chips: FilterChip<T>[];
  filter: T;
  onFilterChange: (value: T) => void;
  site: string;
  siteOptions: SiteOption[];
  onSiteChange: (value: string) => void;
  totalCount: number;
}) {
  return (
    <>
      <fieldset className="order-3 m-0 flex w-full min-w-0 flex-none gap-0.5 rounded-[9px] border border-border bg-surface p-0.5 max-[420px]:gap-0 min-[620px]:order-none min-[620px]:w-auto">
        <legend className="sr-only">{legend}</legend>
        {chips.map((chip) => (
          <button
            key={chip.value}
            type="button"
            aria-pressed={filter === chip.value}
            className={`inline-flex h-[26px] flex-1 items-center justify-center gap-1 rounded-md px-2.5 text-[11.5px] font-medium transition-colors max-[420px]:px-1 max-[420px]:text-[10.5px] min-[620px]:flex-none ${
              filter === chip.value
                ? "bg-elevated text-text"
                : "text-muted hover:text-text"
            }`}
            onClick={() => onFilterChange(chip.value)}
          >
            {chip.label}
            <span
              className={`text-[11px] tabular-nums max-[420px]:hidden ${
                filter === chip.value ? "text-text-dim" : "text-muted"
              }`}
            >
              {chip.count}
            </span>
          </button>
        ))}
      </fieldset>

      {siteOptions.length > 1 && (
        <select
          className="select h-9 w-auto max-w-[160px] flex-none cursor-pointer rounded-lg border border-border bg-surface pl-2.5 pr-8 text-[12px] text-text outline-none transition-colors focus:border-accent/50 focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-accent)_10%,transparent)]"
          value={site}
          onChange={(event) => onSiteChange(event.target.value)}
          aria-label="Filter by site"
          title="Filter by site"
        >
          <option value="all">All sites ({totalCount})</option>
          {siteOptions.map((option) => (
            <option key={option.host} value={option.host}>
              {option.host} ({option.count})
            </option>
          ))}
        </select>
      )}
    </>
  );
}
