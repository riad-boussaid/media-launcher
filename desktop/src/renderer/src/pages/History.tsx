import {
  type JSX,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { LiveBadge } from "../components/LiveBadge";
import {
  BookmarkIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  ExternalIcon,
  HistoryIcon,
  MoreIcon,
  PlayFillIcon,
  PlayIcon,
  QueueIcon,
  SearchIcon,
  SelectIcon,
  ShortsIcon,
  TrashIcon,
  XIcon,
} from "../components/media/icons";
import { MenuItem } from "../components/media/MenuItem";
import { ShortBadge } from "../components/ShortBadge";
import { Thumbnail } from "../components/Thumbnail";
import type { HistoryEntry } from "../lib/api";
import {
  clearHistory,
  deleteHistory,
  getHistory,
  getPlayerStatus,
  getWatchLater,
  openExternal,
  queueUrl,
  replayUrl,
  restoreHistory,
  toggleWatchLater,
} from "../lib/api";
import { formatTime, hostOf } from "../lib/format";
import {
  groupLabel,
  isInProgress as isProgressEntry,
  progressPercent,
  remainingSeconds,
  rowTime,
  stateLabel,
  timeLabel,
} from "../lib/media";

type Filter = "all" | "progress" | "live" | "short";
type RowAction = "play" | "queue" | "save" | "copy" | "open" | "remove";
type ToastState = { msg: string; variant: string; undo?: () => void };

const HIDE_SHORTS_KEY = "ml-history-hide-shorts";
const SITE_KEY = "ml-history-site";

const GROUP_ORDER = [
  "Today",
  "Yesterday",
  "Earlier this week",
  "This month",
  "Older",
];

const SHELF_LIMIT = 3;
const DELETE_UNDO_MS = 5000;
const TOAST_UNDO_MS = 4800;

function isLiveNow(item: HistoryEntry): boolean {
  return item.liveStatus === "live" || item.liveStatus === "upcoming";
}

export default function History({ focusSignal = 0 }: { focusSignal?: number }) {
  const [items, setItems] = useState<HistoryEntry[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [site, setSite] = useState<string>(
    () => localStorage.getItem(SITE_KEY) || "all",
  );
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [canQueue, setCanQueue] = useState(false);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [menuUp, setMenuUp] = useState(false);
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [savedUrls, setSavedUrls] = useState<Set<string>>(new Set());
  const [hideShorts, setHideShorts] = useState(
    () => localStorage.getItem(HIDE_SHORTS_KEY) === "1",
  );
  const [toast, setToast] = useState<ToastState | null>(null);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Row and bulk removals commit after a short undo window; pending ids stay
  // hidden from refreshes until the delayed delete finishes. Clear-all uses
  // the server's bulk clear plus a snapshot for its undo instead.
  const pendingRef = useRef<{
    ids: string[];
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const pendingIdsRef = useRef<Set<string>>(new Set());
  const searchRef = useRef<HTMLInputElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  // Anchor for shift-click range selection: the last row picked without Shift.
  const lastSelectedIdRef = useRef<string | null>(null);
  const lastFocusRef = useRef(0);
  const mountedRef = useRef(true);

  const showToast = (
    msg: string,
    variant = "toast-success",
    undo?: () => void,
  ) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ msg, variant, undo });
    toastTimerRef.current = setTimeout(
      () => {
        toastTimerRef.current = null;
        setToast(null);
      },
      undo ? TOAST_UNDO_MS : 2200,
    );
  };

  const hideToast = () => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  };

  const load = useCallback(async () => {
    try {
      const list = await getHistory();
      if (!mountedRef.current) return;
      setItems(list.filter((entry) => !pendingIdsRef.current.has(entry.id)));
      setLoadError(false);
    } catch {
      if (mountedRef.current) setLoadError(true);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  const commitDelete = async (ids: string[]) => {
    const results = await Promise.allSettled(
      ids.map((id) => deleteHistory(id)),
    );
    const failed = results.some((result) => result.status === "rejected");
    ids.forEach((id) => {
      pendingIdsRef.current.delete(id);
    });
    if (!mountedRef.current) return;
    if (failed) showToast("Could not remove some entries", "toast-error");
    void load();
  };

  const flushPending = () => {
    const pending = pendingRef.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingRef.current = null;
    void commitDelete(pending.ids);
  };

  const scheduleDelete = (ids: string[], message: string) => {
    if (ids.length === 0) return;
    flushPending();
    const unique = [...new Set(ids)];
    unique.forEach((id) => {
      pendingIdsRef.current.add(id);
    });
    const timer = setTimeout(() => {
      pendingRef.current = null;
      void commitDelete(unique);
    }, DELETE_UNDO_MS);
    pendingRef.current = { ids: unique, timer };
    showToast(message, "toast-success", () => {
      if (pendingRef.current?.timer === timer) {
        clearTimeout(timer);
        pendingRef.current = null;
      }
      unique.forEach((id) => {
        pendingIdsRef.current.delete(id);
      });
      void load();
    });
  };

  const baseItems = useMemo(
    () => (hideShorts ? items.filter((item) => !item.isShort) : items),
    [items, hideShorts],
  );
  const progressCount = useMemo(
    () => baseItems.filter(isProgressEntry).length,
    [baseItems],
  );
  const liveCount = useMemo(
    () => baseItems.filter(isLiveNow).length,
    [baseItems],
  );
  const shortCount = useMemo(
    () => items.filter((item) => item.isShort).length,
    [items],
  );
  const shelfItems = useMemo(
    () => baseItems.filter(isProgressEntry).slice(0, SHELF_LIMIT),
    [baseItems],
  );
  // Hosts shown on each row double as site facets. Saving canonicalizes URLs,
  // so YouTube share links and Shorts all count under youtube.com.
  const siteOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of baseItems) {
      const host = hostOf(item.url);
      counts.set(host, (counts.get(host) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([host, count]) => ({ host, count }));
  }, [baseItems]);
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === "short") {
        if (!item.isShort) return false;
      } else {
        if (hideShorts && item.isShort) return false;
        if (filter === "progress" && !isProgressEntry(item)) return false;
        if (filter === "live" && !isLiveNow(item)) return false;
      }
      if (site !== "all" && hostOf(item.url) !== site) return false;
      if (!query) return true;
      return (
        item.title.toLowerCase().includes(query) ||
        item.url.toLowerCase().includes(query)
      );
    });
  }, [items, filter, search, hideShorts, site]);
  const grouped = useMemo(() => {
    const buckets = new Map<string, HistoryEntry[]>();
    for (const item of filtered) {
      const label = groupLabel(item.timestamp);
      const bucket = buckets.get(label);
      if (bucket) bucket.push(item);
      else buckets.set(label, [item]);
    }
    return GROUP_ORDER.filter((label) => buckets.has(label)).map((label) => ({
      label,
      entries: buckets.get(label) ?? [],
    }));
  }, [filtered]);

  const visibleProgressCount = filtered.filter(isProgressEntry).length;
  const visibleSelectedCount = filtered.filter((item) =>
    selected.has(item.id),
  ).length;
  const allSelected =
    filtered.length > 0 && visibleSelectedCount === filtered.length;
  const searchReady = items.length > 0;
  const showShelf =
    shelfItems.length > 0 &&
    filter === "all" &&
    site === "all" &&
    search.trim().length === 0 &&
    !selectMode;
  const emptyActive =
    search.trim().length > 0 || filter !== "all" || site !== "all";
  const hiddenByShorts =
    hideShorts &&
    filter === "all" &&
    site === "all" &&
    search.trim().length === 0 &&
    filtered.length === 0 &&
    items.length > 0;
  const headerSub =
    loading && items.length === 0
      ? "Loading…"
      : loadError && items.length === 0
        ? "Can't reach the server"
        : `${filtered.length} ${
            filtered.length === 1 ? "entry" : "entries"
          } · ${visibleProgressCount} in progress`;
  const filterChips: { value: Filter; label: string; count: number }[] = [
    { value: "all", label: "All", count: baseItems.length },
    { value: "progress", label: "In progress", count: progressCount },
    { value: "live", label: "Live", count: liveCount },
    { value: "short", label: "Shorts", count: shortCount },
  ];

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      const pending = pendingRef.current;
      if (pending) {
        clearTimeout(pending.timer);
        pendingRef.current = null;
        void Promise.allSettled(pending.ids.map((id) => deleteHistory(id)));
      }
    };
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // A remembered site filter should not outlive the videos it matches (for
  // example after clearing history); fall back so the list is never blank.
  useEffect(() => {
    if (site === "all" || items.length === 0) return;
    if (siteOptions.some((option) => option.host === site)) return;
    setSite("all");
    localStorage.setItem(SITE_KEY, "all");
  }, [site, siteOptions, items.length]);

  useEffect(() => {
    if (focusSignal <= lastFocusRef.current || !searchReady) return;
    const input = searchRef.current;
    if (!input) return;
    lastFocusRef.current = focusSignal;
    input.focus();
  }, [focusSignal, searchReady]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (menuId || pageMenuOpen) {
        setMenuId(null);
        setPageMenuOpen(false);
        return;
      }
      if (confirmingClear) {
        setConfirmingClear(false);
        return;
      }
      if (selectMode) {
        setSelected(new Set());
        setSelectMode(false);
        return;
      }
      if (search) {
        setSearch("");
        setSelected(new Set());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuId, pageMenuOpen, confirmingClear, selectMode, search]);

  useEffect(() => {
    if (!menuId && !pageMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (menuId && !target.closest(`[data-row-menu="${menuId}"]`)) {
        setMenuId(null);
      }
      if (pageMenuOpen && !target.closest("[data-page-menu]")) {
        setPageMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [menuId, pageMenuOpen]);

  useEffect(() => {
    if (!selectMode) lastSelectedIdRef.current = null;
  }, [selectMode]);

  // Chromium turns Shift+wheel into horizontal scrolling, which leaves the
  // list stuck while Shift is held to extend a selection. Scroll it vertically.
  useEffect(() => {
    if (!selectMode) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.shiftKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      const scroller =
        target instanceof Element ? target.closest<HTMLElement>("main") : null;
      const delta = event.deltaY || event.deltaX;
      if (!scroller || delta === 0) return;
      event.preventDefault();
      scroller.scrollTop += delta;
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, [selectMode]);

  // A rebuilt list makes the old anchor ambiguous; the next Shift-click starts
  // a fresh range instead of guessing.
  // biome-ignore lint/correctness/useExhaustiveDependencies: filtered is the identity trigger, not a value read here
  useEffect(() => {
    lastSelectedIdRef.current = null;
  }, [filtered]);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate =
        visibleSelectedCount > 0 && !allSelected;
    }
  }, [visibleSelectedCount, allSelected]);

  useEffect(() => {
    let cancelled = false;
    void getWatchLater()
      .then((entries) => {
        if (!cancelled) {
          setSavedUrls(new Set(entries.map((entry) => entry.url)));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void getPlayerStatus()
        .then((status) => {
          if (!cancelled) setCanQueue(Boolean(status.alive && status.ipcReady));
        })
        .catch(() => {
          if (!cancelled) setCanQueue(false);
        });
    };
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const hasPending = items.some(
      (entry) =>
        (!entry.title && !entry.thumbnail) ||
        (!entry.liveStatus && Date.now() - entry.timestamp < 60_000),
    );
    if (hasPending && !pollRef.current) {
      pollRef.current = setInterval(() => void load(), 3000);
    }
    if (!hasPending && pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [items, load]);

  const retry = () => {
    setLoading(true);
    setLoadError(false);
    void load();
  };

  const changeFilter = (next: Filter) => {
    if (next === "short" && hideShorts) {
      setHideShorts(false);
      localStorage.setItem(HIDE_SHORTS_KEY, "0");
    }
    setFilter(next);
    setSelected(new Set());
    setMenuId(null);
    setPageMenuOpen(false);
  };

  const changeSite = (next: string) => {
    setSite(next);
    localStorage.setItem(SITE_KEY, next);
    setSelected(new Set());
    setMenuId(null);
    setPageMenuOpen(false);
  };

  const changeHideShorts = (value: boolean) => {
    setHideShorts(value);
    localStorage.setItem(HIDE_SHORTS_KEY, value ? "1" : "0");
    if (value && filter === "short") setFilter("all");
    setSelected(new Set());
    setPageMenuOpen(false);
  };

  const changeSearch = (value: string) => {
    setSearch(value);
    setSelected(new Set());
  };

  const resetFilters = () => {
    setSearch("");
    setFilter("all");
    setSite("all");
    localStorage.setItem(SITE_KEY, "all");
    setSelected(new Set());
  };

  const enterSelectMode = () => {
    setConfirmingClear(false);
    setMenuId(null);
    setPageMenuOpen(false);
    setSelected(new Set());
    lastSelectedIdRef.current = null;
    setSelectMode(true);
  };

  const exitSelectMode = () => {
    setSelected(new Set());
    lastSelectedIdRef.current = null;
    setSelectMode(false);
  };

  const toggleSelect = (id: string, shiftKey = false) => {
    // Shift-click extends the selection from the last picked row to this one
    // and applies the clicked row's new state to the whole range, like Explorer.
    const ids = grouped.flatMap((group) =>
      group.entries.map((entry) => entry.id),
    );
    const anchorId = lastSelectedIdRef.current;
    const anchorIndex = anchorId ? ids.indexOf(anchorId) : -1;
    const targetIndex = ids.indexOf(id);
    setSelected((prev) => {
      const next = new Set(prev);
      const select = !prev.has(id);
      if (shiftKey && anchorIndex !== -1 && targetIndex !== -1) {
        const start = Math.min(anchorIndex, targetIndex);
        const end = Math.max(anchorIndex, targetIndex);
        for (let i = start; i <= end; i += 1) {
          if (select) next.add(ids[i]);
          else next.delete(ids[i]);
        }
        return next;
      }
      if (select) next.add(id);
      else next.delete(id);
      return next;
    });
    lastSelectedIdRef.current = id;
  };

  const toggleSelectAll = () => {
    lastSelectedIdRef.current = null;
    setSelected(
      allSelected ? new Set() : new Set(filtered.map((item) => item.id)),
    );
  };

  const handlePlay = async (item: HistoryEntry) => {
    const res = await replayUrl(item.url);
    if (!res.success) {
      showToast(`Error: ${res.error ?? "Could not play URL"}`, "toast-error");
      return;
    }
    showToast("Playing…");
    void load();
  };

  const handleQueue = async (item: HistoryEntry) => {
    if (!canQueue) {
      showToast("Start a video before queueing", "toast-error");
      return;
    }
    const res = await queueUrl(item.url);
    if (!res.success) {
      showToast(`Error: ${res.error ?? "Could not queue URL"}`, "toast-error");
      return;
    }
    showToast("Added to queue");
    void load();
  };

  const handleToggleSave = async (item: HistoryEntry) => {
    try {
      const result = await toggleWatchLater(
        item.url,
        item.title,
        item.thumbnail,
      );
      setSavedUrls((prev) => {
        const next = new Set(prev);
        if (result.saved) next.add(item.url);
        else next.delete(item.url);
        return next;
      });
      showToast(
        result.saved ? "Saved to Watch Later" : "Removed from Watch Later",
      );
    } catch {
      showToast("Could not update Watch Later", "toast-error");
    }
  };

  const handleCopy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      showToast("Copied");
    } catch {
      showToast("Could not copy URL", "toast-error");
    }
  };

  const handleOpen = (url: string) => {
    void openExternal(url).catch(() => {
      showToast("Could not open browser", "toast-error");
    });
  };

  const handleRemove = (item: HistoryEntry) => {
    setItems((prev) => prev.filter((entry) => entry.id !== item.id));
    setSelected((prev) => {
      const next = new Set(prev);
      next.delete(item.id);
      return next;
    });
    scheduleDelete([item.id], "Removed from history");
  };

  const handleDeleteSelected = () => {
    const ids = filtered
      .filter((item) => selected.has(item.id))
      .map((item) => item.id);
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    setItems((prev) => prev.filter((entry) => !idSet.has(entry.id)));
    setSelected(new Set());
    setSelectMode(false);
    scheduleDelete(
      ids,
      ids.length === 1 ? "1 entry removed" : `${ids.length} entries removed`,
    );
  };

  const handleClear = async () => {
    const snapshot = items;
    setConfirmingClear(false);
    try {
      await clearHistory();
    } catch {
      showToast("Could not clear history", "toast-error");
      return;
    }
    setItems([]);
    setSelected(new Set());
    setSelectMode(false);
    setSearch("");
    setFilter("all");
    setSite("all");
    localStorage.setItem(SITE_KEY, "all");
    showToast("History cleared", "toast-success", () => {
      void restoreHistory(snapshot)
        .then(() => load())
        .catch(() => showToast("Could not restore history", "toast-error"));
    });
  };

  const openClearConfirm = () => {
    setPageMenuOpen(false);
    setMenuId(null);
    setSelectMode(false);
    setSelected(new Set());
    setConfirmingClear(true);
  };

  const toggleRowMenu = (
    item: HistoryEntry,
    event: MouseEvent<HTMLButtonElement>,
  ) => {
    if (menuId === item.id) {
      setMenuId(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setMenuUp(window.innerHeight - rect.bottom < 260);
    setPageMenuOpen(false);
    setMenuId(item.id);
  };

  const runRowAction = (action: RowAction, item: HistoryEntry) => {
    setMenuId(null);
    if (action === "play") {
      void handlePlay(item);
      return;
    }
    if (action === "queue") {
      void handleQueue(item);
      return;
    }
    if (action === "save") {
      void handleToggleSave(item);
      return;
    }
    if (action === "copy") {
      void handleCopy(item.url);
      return;
    }
    if (action === "open") {
      handleOpen(item.url);
      return;
    }
    handleRemove(item);
  };

  const handleUndo = () => {
    const undo = toast?.undo;
    hideToast();
    undo?.();
  };

  return (
    <div className="pb-4">
      <div className="mb-3">
        <h1 className="text-[20px] font-semibold leading-tight tracking-[-0.01em] text-text">
          History
        </h1>
        <p className="mt-0.5 text-xs tabular-nums text-muted">{headerSub}</p>
      </div>

      {items.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[172px] flex-1 basis-[250px]">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted">
              <SearchIcon className="h-[15px] w-[15px]" />
            </span>
            <input
              ref={searchRef}
              type="text"
              value={search}
              onChange={(event) => changeSearch(event.target.value)}
              placeholder="Search history"
              aria-label="Search history"
              className="h-9 w-full rounded-lg border border-border bg-surface pl-8 pr-16 text-[13px] text-text outline-none transition-colors placeholder:text-muted focus:border-accent/50 focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-accent)_10%,transparent)]"
            />
            {search ? (
              <button
                type="button"
                className="absolute right-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-text"
                aria-label="Clear search"
                onClick={() => changeSearch("")}
              >
                <XIcon className="h-3.5 w-3.5" />
              </button>
            ) : (
              <span className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-elevated px-1.5 py-0.5 text-[10.5px] font-medium text-muted min-[480px]:inline-flex">
                Ctrl F
              </span>
            )}
          </div>

          <fieldset className="order-3 m-0 flex w-full min-w-0 flex-none gap-0.5 rounded-[9px] border border-border bg-surface p-0.5 max-[420px]:gap-0 min-[620px]:order-none min-[620px]:w-auto">
            <legend className="sr-only">Filter history</legend>
            {filterChips.map((chip) => (
              <button
                key={chip.value}
                type="button"
                aria-pressed={filter === chip.value}
                className={`inline-flex h-[26px] flex-1 items-center justify-center gap-1 rounded-md px-2.5 text-[11.5px] font-medium transition-colors max-[420px]:px-1 max-[420px]:text-[10.5px] min-[620px]:flex-none ${
                  filter === chip.value
                    ? "bg-elevated text-text"
                    : "text-muted hover:text-text"
                }`}
                onClick={() => changeFilter(chip.value)}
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
              onChange={(event) => changeSite(event.target.value)}
              aria-label="Filter by site"
              title="Filter by site"
            >
              <option value="all">All sites ({baseItems.length})</option>
              {siteOptions.map((option) => (
                <option key={option.host} value={option.host}>
                  {option.host} ({option.count})
                </option>
              ))}
            </select>
          )}

          {!selectMode && (
            <button
              type="button"
              className="btn-ghost h-9 flex-shrink-0"
              onClick={enterSelectMode}
            >
              <SelectIcon />
              Select
            </button>
          )}

          <div className="relative flex-none" data-page-menu>
            <button
              type="button"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-elevated hover:text-text"
              aria-label="More options"
              aria-haspopup="menu"
              aria-expanded={pageMenuOpen}
              onClick={() => {
                setPageMenuOpen((open) => !open);
                setMenuId(null);
              }}
            >
              <MoreIcon className="h-4 w-4" />
            </button>
            {pageMenuOpen && (
              <div
                role="menu"
                aria-label="History actions"
                className="absolute right-0 z-40 mt-1 w-[190px] rounded-[10px] border border-border-strong bg-card p-1 shadow-xl"
              >
                <MenuItem
                  icon={<ShortsIcon />}
                  label="Hide Shorts & Reels"
                  checked={hideShorts}
                  onClick={() => changeHideShorts(!hideShorts)}
                />
                <div className="my-1 h-px bg-border" />
                <MenuItem
                  icon={<TrashIcon />}
                  label="Clear history"
                  danger
                  disabled={items.length === 0}
                  onClick={openClearConfirm}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {confirmingClear && (
        <div
          className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2"
          role="alert"
        >
          <span className="flex-1 text-xs leading-snug text-text-dim">
            Clear all {items.length} {items.length === 1 ? "entry" : "entries"}?
            You can undo this right after.
          </span>
          <button
            type="button"
            className="btn-ghost btn-sm flex-shrink-0"
            onClick={() => setConfirmingClear(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-danger btn-sm flex-shrink-0"
            onClick={() => void handleClear()}
          >
            Clear all
          </button>
        </div>
      )}

      {selectMode && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2">
          <span className="text-xs font-medium text-text" aria-live="polite">
            <span className="tabular-nums">{visibleSelectedCount}</span>{" "}
            selected
          </span>
          <span className="flex-1" />
          <label
            className="flex cursor-pointer items-center gap-1.5 text-[11.5px] text-text-dim"
            title="Shift-click a row to select a range"
          >
            <input
              ref={selectAllRef}
              type="checkbox"
              checked={allSelected}
              onChange={toggleSelectAll}
            />
            Select all
          </label>
          <button
            type="button"
            className="btn-danger btn-sm disabled:opacity-40"
            disabled={visibleSelectedCount === 0}
            onClick={handleDeleteSelected}
          >
            Remove
          </button>
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={exitSelectMode}
          >
            Cancel
          </button>
        </div>
      )}

      {loading && items.length === 0 ? (
        <HistorySkeleton />
      ) : loadError && items.length === 0 ? (
        <HistoryOffline onRetry={retry} />
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-5 py-12 text-center">
          <span className="mb-2.5 grid h-10 w-10 place-items-center rounded-full border border-border bg-surface text-muted">
            <HistoryIcon className="h-[18px] w-[18px]" />
          </span>
          <p className="text-[13px] font-medium text-text">
            {hiddenByShorts
              ? "Shorts and Reels are hidden"
              : emptyActive
                ? site !== "all" && filter === "all" && !search.trim()
                  ? `No entries from ${site}`
                  : "No matches"
                : "No history yet"}
          </p>
          <p className="mt-1 max-w-[300px] text-[11.5px] leading-relaxed text-muted">
            {hiddenByShorts
              ? "Show short-form videos to see them in your history."
              : emptyActive
                ? "Try a different search or filter."
                : "Play a video from your browser and it will show up here."}
          </p>
          {hiddenByShorts ? (
            <button
              type="button"
              className="btn-ghost btn-sm mt-3"
              onClick={() => changeHideShorts(false)}
            >
              Show Shorts & Reels
            </button>
          ) : emptyActive ? (
            <button
              type="button"
              className="btn-ghost btn-sm mt-3"
              onClick={resetFilters}
            >
              Reset filters
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {showShelf && (
            <section className="mb-1 mt-1">
              <div className="mb-2 flex items-center gap-2">
                <h2 className="text-[13px] font-semibold text-text">
                  Continue watching
                </h2>
                <span className="text-[11px] tabular-nums text-muted">
                  {progressCount} unfinished
                </span>
                <button
                  type="button"
                  className="ml-auto flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-accent/10"
                  onClick={() => changeFilter("progress")}
                >
                  See all
                  <ChevronRightIcon className="h-3 w-3" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-1.5 min-[621px]:grid-cols-3 min-[621px]:gap-2.5">
                {shelfItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="group block overflow-hidden rounded-[11px] border border-border bg-card text-left transition-colors hover:border-border-strong max-[620px]:grid max-[620px]:grid-cols-[96px_minmax(0,1fr)] max-[620px]:items-stretch"
                    aria-label={`Resume ${item.title || item.url}`}
                    title={item.title || item.url}
                    onClick={() => void handlePlay(item)}
                  >
                    <span className="relative block aspect-video w-full overflow-hidden bg-black max-[620px]:aspect-auto max-[620px]:h-full max-[620px]:w-24">
                      <Thumbnail
                        src={item.thumbnail}
                        className="absolute inset-0 h-full w-full object-cover"
                        fallback={
                          <span className="grid h-full w-full place-items-center text-white/15">
                            <PlayIcon className="h-5 w-5" />
                          </span>
                        }
                      />
                      <span className="absolute inset-0 grid place-items-center bg-black/25 opacity-0 transition-opacity group-hover:opacity-100">
                        <span className="grid h-8 w-8 place-items-center rounded-full bg-white/90 text-black shadow-lg">
                          <PlayFillIcon className="ml-0.5 h-3.5 w-3.5" />
                        </span>
                      </span>
                      {(item.duration ?? 0) > 0 && (
                        <span className="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1 py-0.5 text-[11px] tabular-nums text-white">
                          {formatTime(item.duration ?? 0)}
                        </span>
                      )}
                      <span
                        className="absolute bottom-0 left-0 right-0 h-[3px] bg-white/25"
                        aria-hidden="true"
                      >
                        <span
                          className="block h-full bg-accent"
                          style={{ width: `${progressPercent(item)}%` }}
                        />
                      </span>
                    </span>
                    <span className="flex flex-col justify-center p-2.5 max-[620px]:py-1.5">
                      <span className="line-clamp-2 min-h-[34px] text-[12.5px] font-medium leading-[1.35] text-text max-[620px]:line-clamp-1 max-[620px]:min-h-0">
                        {item.title || item.url}
                      </span>
                      <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-muted">
                        <span className="truncate text-accent">
                          {hostOf(item.url)}
                        </span>
                        <span className="text-muted/50">·</span>
                        <span className="truncate">
                          {formatTime(remainingSeconds(item))} left
                        </span>
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {grouped.map((group) => (
            <div key={group.label}>
              <div className="mb-1 mt-3 flex items-center gap-2 px-1">
                <span className="text-xs font-semibold text-text-dim">
                  {group.label}
                </span>
                <span className="h-px flex-1 bg-border" />
                <span className="text-[11px] tabular-nums text-muted">
                  {group.entries.length}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                {group.entries.map((item) => {
                  const progress = progressPercent(item);
                  const inProgress = isProgressEntry(item);
                  const saved = savedUrls.has(item.url);
                  const liveLabel =
                    item.liveStatus === "live"
                      ? "LIVE"
                      : item.liveStatus === "upcoming"
                        ? "SOON"
                        : "";
                  return (
                    <div
                      key={item.id}
                      className="group flex min-h-[72px] items-center gap-2.5 rounded-[10px] px-2 py-1.5 transition-colors hover:bg-card min-[560px]:gap-3"
                    >
                      {selectMode && (
                        <label className="flex flex-none cursor-pointer items-center pl-0.5">
                          <input
                            type="checkbox"
                            checked={selected.has(item.id)}
                            onClick={(event) =>
                              toggleSelect(item.id, event.shiftKey)
                            }
                            readOnly
                            aria-label={`Select ${item.title || item.url}`}
                          />
                        </label>
                      )}

                      <button
                        type="button"
                        className="relative aspect-video w-[88px] flex-none overflow-hidden rounded-lg bg-black min-[560px]:w-[104px]"
                        aria-label={
                          selectMode
                            ? `Select ${item.title || item.url}`
                            : `${inProgress ? "Resume" : "Play"} ${
                                item.title || item.url
                              }`
                        }
                        onClick={(event) =>
                          selectMode
                            ? toggleSelect(item.id, event.shiftKey)
                            : void handlePlay(item)
                        }
                      >
                        <Thumbnail
                          src={item.thumbnail}
                          className={`absolute inset-0 h-full w-full object-cover ${
                            item.completed ? "opacity-60 saturate-50" : ""
                          }`}
                          fallback={
                            <span className="grid h-full w-full place-items-center text-white/15">
                              <PlayIcon className="h-5 w-5" />
                            </span>
                          }
                        />
                        {item.completed && (
                          <span className="absolute left-1.5 top-1.5 z-[2] grid h-5 w-5 place-items-center rounded-full bg-black/60 text-accent">
                            <CheckIcon className="h-3 w-3" />
                          </span>
                        )}
                        <span className="absolute inset-0 grid place-items-center bg-black/25 opacity-0 transition-opacity group-hover:opacity-100">
                          <span className="grid h-8 w-8 place-items-center rounded-full bg-white/90 text-black shadow-lg">
                            <PlayFillIcon className="ml-0.5 h-3.5 w-3.5" />
                          </span>
                        </span>
                        {liveLabel ? (
                          <span
                            className={`absolute bottom-1.5 right-1.5 z-[2] rounded px-1 py-0.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-white ${
                              item.liveStatus === "live"
                                ? "bg-red-500"
                                : "bg-amber-500"
                            }`}
                          >
                            {liveLabel}
                          </span>
                        ) : (item.duration ?? 0) > 0 ? (
                          <span className="absolute bottom-1.5 right-1.5 z-[2] rounded bg-black/70 px-1 py-0.5 text-[11px] tabular-nums text-white">
                            {formatTime(item.duration ?? 0)}
                          </span>
                        ) : null}
                        {inProgress && (
                          <span
                            className="absolute bottom-0 left-0 right-0 z-[2] h-[3px] bg-white/25"
                            aria-hidden="true"
                          >
                            <span
                              className="block h-full bg-accent"
                              style={{ width: `${progress}%` }}
                            />
                          </span>
                        )}
                      </button>

                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <button
                          type="button"
                          className={`block max-w-full truncate text-left text-[13.5px] font-medium leading-[1.3] ${
                            item.completed ? "text-text-dim" : "text-text"
                          } hover:text-accent`}
                          title={item.title || item.url}
                          onClick={(event) =>
                            selectMode
                              ? toggleSelect(item.id, event.shiftKey)
                              : void handlePlay(item)
                          }
                        >
                          {item.title || item.url}
                        </button>
                        <div className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap text-[11.5px] text-muted">
                          {item.isShort && (
                            <ShortBadge isShort url={item.url} />
                          )}
                          {item.liveStatus && item.liveStatus !== "none" && (
                            <LiveBadge status={item.liveStatus} />
                          )}
                          {item.completed && <WatchedBadge />}
                          <span className="truncate text-accent">
                            {hostOf(item.url)}
                          </span>
                          <span className="flex-none text-muted/50">·</span>
                          <span className="truncate">{stateLabel(item)}</span>
                        </div>
                      </div>

                      <div className="flex flex-none items-center gap-0.5">
                        <span
                          className="hidden w-[52px] text-right text-[11px] tabular-nums text-muted min-[780px]:block"
                          title={timeLabel(item.timestamp)}
                        >
                          {rowTime(item.timestamp)}
                        </span>
                        {!selectMode && (
                          <>
                            <button
                              type="button"
                              className={`flex h-[30px] w-[30px] items-center justify-center rounded-md transition-colors hover:bg-elevated ${
                                saved
                                  ? "text-accent"
                                  : "text-muted opacity-50 group-hover:opacity-100 hover:text-accent"
                              }`}
                              aria-label={
                                saved
                                  ? "Remove from Watch Later"
                                  : "Save to Watch Later"
                              }
                              aria-pressed={saved}
                              title={
                                saved
                                  ? "Remove from Watch Later"
                                  : "Save to Watch Later"
                              }
                              onClick={() => void handleToggleSave(item)}
                            >
                              <BookmarkIcon
                                filled={saved}
                                className="h-[15px] w-[15px]"
                              />
                            </button>
                            <div
                              className="relative flex-none"
                              data-row-menu={item.id}
                            >
                              <button
                                type="button"
                                className="flex h-[30px] w-[30px] items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-text"
                                aria-label="More options"
                                aria-haspopup="menu"
                                aria-expanded={menuId === item.id}
                                onClick={(event) => toggleRowMenu(item, event)}
                              >
                                <MoreIcon className="h-[15px] w-[15px]" />
                              </button>
                              {menuId === item.id && (
                                <RowMenu
                                  saved={saved}
                                  canQueue={canQueue}
                                  up={menuUp}
                                  onAction={(action) =>
                                    runRowAction(action, item)
                                  }
                                />
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </>
      )}

      {toast && (
        <div
          className={`toast ${toast.variant} flex items-center gap-3`}
          role="status"
          aria-live="polite"
        >
          <span>{toast.msg}</span>
          {toast.undo && (
            <button
              type="button"
              className="flex-none font-semibold text-accent hover:underline"
              onClick={handleUndo}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function WatchedBadge() {
  return (
    <span className="inline-flex h-4 flex-none items-center rounded bg-muted/15 px-1.5 text-[9px] font-bold uppercase tracking-[0.05em] text-muted">
      Watched
    </span>
  );
}

function RowMenu({
  saved,
  canQueue,
  up,
  onAction,
}: {
  saved: boolean;
  canQueue: boolean;
  up: boolean;
  onAction: (action: RowAction) => void;
}): JSX.Element {
  return (
    <div
      role="menu"
      aria-label="History entry actions"
      className={`absolute right-0 z-40 w-[190px] rounded-[10px] border border-border-strong bg-card p-1 shadow-xl ${
        up ? "bottom-full mb-1" : "top-full mt-1"
      }`}
    >
      <MenuItem
        icon={<PlayIcon />}
        label="Play now"
        onClick={() => onAction("play")}
      />
      <MenuItem
        icon={<QueueIcon />}
        label="Add to queue"
        disabled={!canQueue}
        hint={canQueue ? undefined : "Start a video before queueing"}
        onClick={() => onAction("queue")}
      />
      <MenuItem
        icon={<BookmarkIcon filled={saved} />}
        label={saved ? "Remove from Watch Later" : "Save to Watch Later"}
        onClick={() => onAction("save")}
      />
      <MenuItem
        icon={<CopyIcon />}
        label="Copy URL"
        onClick={() => onAction("copy")}
      />
      <MenuItem
        icon={<ExternalIcon />}
        label="Open in browser"
        onClick={() => onAction("open")}
      />
      <div className="my-1 h-px bg-border" />
      <MenuItem
        icon={<TrashIcon />}
        label="Remove from history"
        danger
        onClick={() => onAction("remove")}
      />
    </div>
  );
}

function HistorySkeleton() {
  const widths = ["w-4/5", "w-3/5", "w-2/3", "w-1/2", "w-3/4"];
  return (
    <div
      className="flex flex-col gap-2 pt-2"
      role="status"
      aria-label="Loading history"
    >
      {widths.map((width) => (
        <div key={width} className="flex items-stretch gap-2.5 px-2">
          <div className="aspect-video w-[88px] flex-none animate-pulse rounded-lg bg-elevated min-[560px]:w-[104px]" />
          <div className="flex flex-1 flex-col justify-center gap-2 py-2">
            <div className={`h-3 rounded bg-elevated ${width}`} />
            <div className="h-2.5 w-1/3 rounded bg-elevated/70" />
          </div>
        </div>
      ))}
    </div>
  );
}

function HistoryOffline({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="px-5 py-10 text-center">
      <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-danger/10 text-danger">
        <svg
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </svg>
      </div>
      <p className="m-0 text-sm font-medium text-text">
        Can't reach the server
      </p>
      <p className="mx-auto mb-0 mt-1.5 max-w-xs text-xs text-muted">
        The local server may still be starting. Your history is stored on this
        machine.
      </p>
      <button type="button" className="btn-primary mt-4" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}
