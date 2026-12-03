import { useEffect, useRef, useState } from "react";

interface SelectionOptions {
  /** Item ids in the order the rows are rendered; used for Shift ranges. */
  rangeIds: string[];
  /** Item ids select-all applies to. */
  allIds: string[];
  /** Reference that changes when the list is rebuilt; resets the anchor. */
  identity: unknown;
}

/**
 * Multi-select state shared by the History and Watch Later lists: shift-click
 * ranges, select-all, Escape/cancel, and the Shift+wheel workaround.
 */
export function useListSelection({
  rangeIds,
  allIds,
  identity,
}: SelectionOptions) {
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const selectAllRef = useRef<HTMLInputElement>(null);
  // Anchor for shift-click range selection: the last row picked without Shift.
  const lastSelectedIdRef = useRef<string | null>(null);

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
  // biome-ignore lint/correctness/useExhaustiveDependencies: identity is the trigger, not a value read here
  useEffect(() => {
    lastSelectedIdRef.current = null;
  }, [identity]);

  const selectedIds = allIds.filter((id) => selected.has(id));
  const allSelected = allIds.length > 0 && selectedIds.length === allIds.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate =
        selectedIds.length > 0 && !allSelected;
    }
  }, [selectedIds.length, allSelected]);

  const enterSelectMode = () => {
    setSelected(new Set());
    lastSelectedIdRef.current = null;
    setSelectMode(true);
  };

  const exitSelectMode = () => {
    setSelected(new Set());
    lastSelectedIdRef.current = null;
    setSelectMode(false);
  };

  const clearSelection = () => {
    setSelected(new Set());
    lastSelectedIdRef.current = null;
  };

  const toggleSelect = (id: string, shiftKey = false) => {
    // Shift-click extends the selection from the last picked row to this one
    // and applies the clicked row's new state to the whole range, like Explorer.
    const anchorId = lastSelectedIdRef.current;
    const anchorIndex = anchorId ? rangeIds.indexOf(anchorId) : -1;
    const targetIndex = rangeIds.indexOf(id);
    setSelected((prev) => {
      const next = new Set(prev);
      const select = !prev.has(id);
      if (shiftKey && anchorIndex !== -1 && targetIndex !== -1) {
        const start = Math.min(anchorIndex, targetIndex);
        const end = Math.max(anchorIndex, targetIndex);
        for (let i = start; i <= end; i += 1) {
          if (select) next.add(rangeIds[i]);
          else next.delete(rangeIds[i]);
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
    setSelected(allSelected ? new Set() : new Set(allIds));
  };

  return {
    selectMode,
    selected,
    setSelected,
    selectedIds,
    selectedCount: selectedIds.length,
    allSelected,
    selectAllRef,
    enterSelectMode,
    exitSelectMode,
    clearSelection,
    toggleSelect,
    toggleSelectAll,
  };
}
