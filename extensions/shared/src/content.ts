import {
  type ActionButton,
  type ActionButtonVariant,
  createActionButton,
} from "@shared/action-button";
import { applyButtonTheme, type ButtonTheme } from "@shared/button-theme";
import { ext } from "@shared/ext";
import {
  createSaveButton,
  type SaveButton,
  type SaveToggleResult,
} from "@shared/save-button";
import { getSettings } from "@shared/settings";
import {
  getPageThumbnail,
  resolveVideoUrl,
  type Site,
  siteForHost,
} from "@shared/sites";
import { WATCH_LATER_CACHE_KEY } from "@shared/storage-keys";
import { canonicalizeUrl, isPlaylistUrl } from "@shared/url";

// The hostname is fixed for the lifetime of a content script, so resolve the
// site definition once instead of per mutation / per anchor.
const PAGE_SITE = siteForHost(location.hostname);

/**
 * YouTube's 2025 playlist page (pageHeaderRenderer) puts its actions in a
 * narrow left column instead of a full-width row. Pills overflow there, so the
 * injected controls borrow the site's circular icon-button shape.
 */
function isNarrowPlaylistHeader(): boolean {
  if (location.pathname !== "/playlist") return false;
  // The new header keeps a hidden legacy ytd-playlist-header-renderer in the
  // DOM, so detect the visible pageHeaderRenderer actions instead.
  return [
    ...document.querySelectorAll<HTMLElement>(
      "yt-page-header-renderer yt-flexible-actions-view-model",
    ),
  ].some((el) => {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

function pageButtonTheme(site: Site | null): ButtonTheme | undefined {
  if (!isNarrowPlaylistHeader()) return site?.buttonTheme;
  // Media Launcher's teal, not YouTube's neutral icon chips: the pair should
  // read as ours at a glance beside Play all / Save / Share.
  return {
    ...site?.buttonTheme,
    iconOnly: true,
    iconSurface: "#0f766e",
    iconSurfaceHover: "#115e59",
    iconColor: "#ffffff",
  };
}

interface SendResult {
  success: boolean;
  error?: string;
  queuedCount?: number;
  playlistTitle?: string;
}

interface PlaylistImportResult {
  success: boolean;
  imported?: number;
  tagged?: number;
  skipped?: number;
  total?: number;
  truncated?: boolean;
  playlistTitle?: string;
  error?: string;
}

// MV3 content scripts inherit the page's CORS, so a direct fetch to the
// localhost server would fail preflight on every site. Route sends through
// the background worker instead, which holds the host permissions.
async function relaySendUrl(url: string, queue = false): Promise<SendResult> {
  try {
    const response: unknown = await ext.runtime.sendMessage({
      type: "send-url",
      url,
      queue,
    });
    if (
      response &&
      typeof response === "object" &&
      "success" in response &&
      typeof (response as { success: unknown }).success === "boolean"
    ) {
      return response as SendResult;
    }
    return { success: false, error: "No response from background worker" };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function relayImportPlaylist(url: string): Promise<PlaylistImportResult> {
  try {
    const response: unknown = await ext.runtime.sendMessage({
      type: "import-playlist",
      url,
    });
    if (
      response &&
      typeof response === "object" &&
      "success" in response &&
      typeof (response as { success: unknown }).success === "boolean"
    ) {
      return response as PlaylistImportResult;
    }
    return { success: false, error: "No response from background worker" };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function relayToggleWatchLater(
  url: string,
  title: string,
  thumbnail: string | null,
  saved?: boolean,
): Promise<SaveToggleResult> {
  try {
    const message: Record<string, unknown> = {
      type: "toggle-watch-later",
      url,
      title,
      thumbnail: thumbnail ?? "",
    };
    if (typeof saved === "boolean") message.saved = saved;
    const response: unknown = await ext.runtime.sendMessage(message);
    if (
      response &&
      typeof response === "object" &&
      "success" in response &&
      typeof (response as { success: unknown }).success === "boolean"
    ) {
      return response as SaveToggleResult;
    }
    return { success: false };
  } catch {
    return { success: false };
  }
}

async function relayWatchLaterStatus(url: string): Promise<boolean | null> {
  try {
    const response: unknown = await ext.runtime.sendMessage({
      type: "watch-later-status",
      url,
    });
    if (
      response &&
      typeof response === "object" &&
      "saved" in response &&
      typeof (response as { saved: unknown }).saved === "boolean"
    ) {
      return (response as { saved: boolean }).saved;
    }
    return null;
  } catch {
    return null;
  }
}

async function relayWatchLaterUrls(): Promise<string[] | null> {
  try {
    const response: unknown = await ext.runtime.sendMessage({
      type: "watch-later-urls",
    });
    if (
      response &&
      typeof response === "object" &&
      "urls" in response &&
      Array.isArray((response as { urls: unknown }).urls)
    ) {
      return (response as { urls: unknown[] }).urls.filter(
        (url): url is string => typeof url === "string",
      );
    }
    return null;
  } catch {
    return null;
  }
}

let btn: ActionButton | null = null;
let saveBtn: SaveButton | null = null;
let playlistSaveBtn: ActionButton | null = null;

let uiReady = false;
let showPageButton = true;
let showSaveButton = true;
let showThumbButtons = true;
let pageSaved = false;
let saveStatusUrl: string | null = null;
let saveStatusSeq = 0;

// Canonical URLs known to be in Watch Later, for thumbnail badge state.
let savedUrls = new Set<string>();
let savedUrlsLoaded = false;
let savedUrlsLoading = false;
let savedUrlsVersion = 0;
let lastSavedUrlsAttempt = 0;
const SAVED_URLS_RETRY_MS = 30_000;

async function loadUiSettings(): Promise<void> {
  try {
    const settings = await getSettings();
    showPageButton = settings.showPageButton;
    showSaveButton = settings.showSaveButton;
    showThumbButtons = settings.showThumbButtons;
  } catch {
    // Storage may be unavailable in a stale content script; keep defaults.
    showPageButton = true;
    showSaveButton = true;
    showThumbButtons = true;
  }
  uiReady = true;
}

function removeMainButton(): void {
  btn?.destroy();
  btn = null;
}

function removeSaveButton(): void {
  saveBtn?.destroy();
  saveBtn = null;
}

function removePlaylistSaveButton(): void {
  playlistSaveBtn?.destroy();
  playlistSaveBtn = null;
}

function removePlaylistBadge(): void {
  document.querySelector<HTMLElement>(".ml-playlist-badge")?.remove();
}

function clearThumbnailBadges(): void {
  for (const anchor of [...badgePlacements.keys()]) {
    detachThumbnailButton(anchor);
  }
  for (const anchor of observedAnchors) {
    badgeObserver.unobserve(anchor);
  }
  observedAnchors.clear();
  pendingAnchorRoots.clear();
  lastFullBadgeScan = 0;
}

// Shorts stack their like/comment/share buttons in a column on the right; our
// buttons join the top of that rail rather than the channel bar, where they
// crowded the subscribe button.
const SHORTS_ACTION_RAIL = "reel-action-bar-view-model";
// Each rail item is a 48px glyph slot with a caption band under it, so items
// sit about 78px apart. Ours keeps the slot and uses the band for its caption.
const RAIL_ITEM_HEIGHT = 78;
// Rails stack their controls as icon + caption. Same surfaces as the watch
// page's pills: solid teal for Play, the dark outlined chip for Watch later.
const RAIL_BUTTON_THEME = {
  height: "48px",
  label: "Play",
  iconOnly: true,
  caption: true,
  iconSurface: "#0f766e",
  iconSurfaceHover: "#115e59",
  iconColor: "#ffffff",
};
const RAIL_SAVE_THEME = {
  ...RAIL_BUTTON_THEME,
  label: "Watch later",
  iconSurface: "rgba(15, 23, 42, 0.9)",
  iconSurfaceHover: "rgba(15, 23, 42, 0.98)",
  iconColor: "#f0fdfa",
  iconBorder: "rgba(94, 234, 212, 0.38)",
};

/** Puts a button at the top of a vertical rail, Play before Save. */
function placeInRail(host: HTMLElement, rail: HTMLElement): void {
  Object.assign(host.style, {
    marginBlock: "0",
    marginLeft: "0",
    height: `${PAGE_SITE?.railItemHeight ?? RAIL_ITEM_HEIGHT}px`,
  });
  if (host.classList.contains("ml-action-button")) {
    if (rail.firstElementChild !== host) {
      rail.insertBefore(host, rail.firstElementChild);
    }
    return;
  }
  // Save follows Play, so the pair reads top to bottom in rail order.
  const play = rail.querySelector<HTMLElement>(".ml-action-button");
  if (play) {
    if (host.previousElementSibling !== play) {
      rail.insertBefore(host, play.nextElementSibling);
    }
    return;
  }
  rail.insertBefore(host, rail.firstElementChild);
}

function isShortsPlayerPage(): boolean {
  return (
    PAGE_SITE?.id === "youtube" && location.pathname.startsWith("/shorts/")
  );
}

function buttonLabel(): string {
  if (isShortsPlayerPage()) return "Play";
  if (isPlaylistUrl(window.location.href)) {
    return "Play playlist with Media Launcher";
  }
  // Rows that already hold several buttons (Kick's Follow/Subscribe) cannot
  // fit the full label, so the site can shorten the visible text; the
  // accessible name still says what happens.
  return PAGE_SITE?.buttonTheme?.label ?? "Play with Media Launcher";
}

// Rails show a one-word label under the glyph; rows keep the full one.
let railLayout = false;

function refreshButtonLabel(): void {
  btn?.setLabel(railLayout ? "Play" : buttonLabel());
}

// Many pages ship off-screen / zero-sized <video> elements for widgets and
// previews (e.g. Bing's search-by-image camera). Only fall back to the floating
// button when a real video is actually rendered on the page.
const MIN_GENERIC_VIDEO_WIDTH = 320;
const MIN_GENERIC_VIDEO_HEIGHT = 180;

function countVisibleVideos(): number {
  let count = 0;
  for (const video of document.querySelectorAll<HTMLVideoElement>("video")) {
    if (
      !video.currentSrc &&
      !video.src &&
      !video.querySelector("source[src]")
    ) {
      continue;
    }
    const rect = video.getBoundingClientRect();
    if (
      rect.width < MIN_GENERIC_VIDEO_WIDTH ||
      rect.height < MIN_GENERIC_VIDEO_HEIGHT
    ) {
      continue;
    }
    const style = getComputedStyle(video);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.opacity === "0"
    ) {
      continue;
    }
    count += 1;
  }
  return count;
}

/**
 * Whether the floating button can send `location.href` and mean it. On a known
 * site that means the page shows one obvious player; a feed of previews fails
 * the check because the page URL is not any one of the videos. Unknown sites
 * keep the old rule — any real video is the best guess available there.
 */
function canUseFloatingButton(site: Site | null): boolean {
  const videos = countVisibleVideos();
  return site ? videos === 1 : videos > 0;
}

/** The action row the buttons append to, when the site has one. */
function findButtonContainer(site: Site | null): HTMLElement | null {
  if (!site) return null;
  if (site.resolveButtonContainer) {
    try {
      return site.resolveButtonContainer(document);
    } catch {
      // A site whose DOM changed must not break the rest of the injection pass.
      return null;
    }
  }
  if (!site.buttonContainerSelector) return null;
  return document.querySelector<HTMLElement>(site.buttonContainerSelector);
}

/**
 * Adds the button to its row. Vertical action columns can end with the track
 * artwork (Instagram's reels viewer does), which is not an action control; the
 * button goes before it so it stays with the icons instead of trailing them.
 */
function placeInContainer(host: HTMLElement, container: HTMLElement): void {
  const stacked = getComputedStyle(container).flexDirection === "column";
  // A column spaces its icons out; without the same breathing room the injected
  // buttons look glued together. A row already has its own rhythm, so borrow the
  // gap it uses between its last two items instead of adding our own on top.
  host.style.marginBlock = stacked ? "10px" : "";
  host.style.marginLeft = stacked ? "0" : `${rowMargin(container)}px`;
  if (host.parentElement === container) return;
  const last = container.lastElementChild;
  if (
    last !== null &&
    last !== host &&
    stacked &&
    !last.matches('button, [role="button"]')
  ) {
    container.insertBefore(host, last);
    return;
  }
  container.appendChild(host);
}

/**
 * Left margin for our button in a row. Rows that space their items with a CSS
 * gap already give us the same gap, so adding a margin would double it. Rows
 * that space items with their own margins or padding give us nothing, so we
 * supply the margin ourselves. Measuring sibling rects cannot tell the two
 * apart — padded items touch while still looking spaced.
 */
function rowMargin(container: HTMLElement): number {
  const style = getComputedStyle(container);
  const gap = Number.parseFloat(style.columnGap || style.gap || "0");
  return Number.isFinite(gap) && gap > 0 ? 0 : 8;
}

// Feed pages (a home timeline, a grid) get one button per post instead of a
// page-level one, keyed by the row it was placed in.
const feedButtons = new Map<HTMLElement, ActionButton>();
// The URL each feed button currently sends; feeds can repoint a container.
const feedUrls = new Map<HTMLElement, string>();
const feedSaveButtons = new Map<HTMLElement, SaveButton>();
// Saved state per item, refreshed whenever a shared rail points at a new video.
const feedSaveState = new Map<HTMLElement, { url: string; saved: boolean }>();

function clearFeedButtons(): void {
  for (const button of feedButtons.values()) button.destroy();
  for (const button of feedSaveButtons.values()) button.destroy();
  feedButtons.clear();
  feedUrls.clear();
  feedSaveButtons.clear();
  feedSaveState.clear();
}

function syncFeedButtons(): void {
  const site = PAGE_SITE;
  if (!site?.resolveFeedItems) {
    if (feedButtons.size > 0) clearFeedButtons();
    return;
  }

  const items = site.resolveFeedItems(document);
  const live = new Set<HTMLElement>();
  for (const item of items) {
    live.add(item.container);
    // Feeds that reuse one column for the item on screen (TikTok) hand us a new
    // URL for the same container, so remember it for the click to read.
    feedUrls.set(item.container, item.url);
    const existing = feedButtons.get(item.container);
    if (existing) {
      const rail = getComputedStyle(item.container).flexDirection === "column";
      applyButtonTheme(
        existing.element,
        rail ? { ...RAIL_BUTTON_THEME, ...site.railTheme } : site.buttonTheme,
      );
      continue;
    }
    const rail = getComputedStyle(item.container).flexDirection === "column";
    const button = createActionButton({
      variant: "inline",
      label: rail ? "Play" : (site.buttonTheme?.label ?? "Play"),
      ariaLabel: "Play with Media Launcher",
      onActivate: async ({ queue }) => {
        const url = feedUrls.get(item.container) ?? item.url;
        const result = await relaySendUrl(url, queue);
        button.setHint(
          result.success || !result.error
            ? null
            : `Could not send: ${result.error}`,
        );
        ext.runtime
          .sendMessage({
            type: "notify",
            success: result.success,
            error: result.error,
            queued: queue,
            queuedCount: result.queuedCount,
            thumbnailUrl: getPageThumbnail(document) ?? undefined,
          })
          .catch(() => {});
        return result.success;
      },
    });
    applyButtonTheme(
      button.element,
      rail ? { ...RAIL_BUTTON_THEME, ...site.railTheme } : site.buttonTheme,
    );
    if (rail) {
      placeInRail(button.element, item.container);
    } else {
      placeInContainer(button.element, item.container);
    }
    feedButtons.set(item.container, button);
  }

  // Watch later for each item, following the same URL the play button sends.
  for (const item of items) {
    if (!feedButtons.has(item.container)) continue;
    const rail = getComputedStyle(item.container).flexDirection === "column";
    let save = feedSaveButtons.get(item.container);
    if (!save) {
      const created = createSaveButton({
        variant: "inline",
        saved: false,
        caption: "Watch later",
        onToggle: async ({ saved: currentlySaved }) => {
          const url = feedUrls.get(item.container) ?? item.url;
          const target = !currentlySaved;
          const result = await relayToggleWatchLater(
            url,
            document.title,
            getPageThumbnail(document),
            target,
          );
          if (result.success) {
            const current = feedSaveState.get(item.container);
            if (current && current.url === url) {
              current.saved = result.saved ?? target;
            }
            created.setSaved(result.saved ?? target);
            rememberSavedUrl(url, result.saved ?? target);
          }
          return result;
        },
      });
      applyButtonTheme(
        created.element,
        rail ? { ...RAIL_SAVE_THEME, ...site.railTheme } : site.buttonTheme,
      );
      if (rail) {
        placeInRail(created.element, item.container);
      } else {
        placeInContainer(created.element, item.container);
      }
      feedSaveButtons.set(item.container, created);
      save = created;
    }

    // A shared rail hands us a new video: ask the server about this one.
    const known = feedSaveState.get(item.container);
    if (!known || known.url !== item.url) {
      feedSaveState.set(item.container, { url: item.url, saved: false });
      save.setSaved(false);
      void relayWatchLaterStatus(item.url).then((saved) => {
        const current = feedSaveState.get(item.container);
        if (saved === null || !current || current.url !== item.url) return;
        current.saved = saved;
        feedSaveButtons.get(item.container)?.setSaved(saved);
      });
    }
  }

  // Posts the feed tore down (virtualised lists do this on every scroll) take
  // their buttons with them.
  for (const [container, button] of feedButtons) {
    if (!container.isConnected || !live.has(container)) {
      button.destroy();
      feedButtons.delete(container);
      feedUrls.delete(container);
      feedSaveButtons.get(container)?.destroy();
      feedSaveButtons.delete(container);
      feedSaveState.delete(container);
    }
  }
}

function injectButton(): void {
  const site = PAGE_SITE;
  const onShorts = isShortsPlayerPage();
  const expectsContainer = Boolean(
    onShorts || site?.buttonContainerSelector || site?.resolveButtonContainer,
  );
  const container = onShorts
    ? document.querySelector<HTMLElement>(SHORTS_ACTION_RAIL)
    : findButtonContainer(site);

  if (expectsContainer && !container) {
    // Container not rendered yet — retry on next mutation.
    return;
  }

  // A vertical rail gets the icon + caption treatment; a horizontal row keeps
  // the site's own pill or icon look.
  const rail =
    onShorts ||
    (container
      ? getComputedStyle(container).flexDirection === "column"
      : false);
  railLayout = rail;

  // Sites that name an action row keep waiting for it. The rest get the
  // floating pill instead of nothing, as long as the page shows a single
  // player so the URL we send is the video and not a feed around it.
  const floating =
    !expectsContainer && canUseFloatingButton(site) ? "floating" : null;
  if (!container && !floating) {
    btn?.destroy();
    btn = null;
    return;
  }

  const targetVariant: ActionButtonVariant = onShorts
    ? "compact"
    : (floating ?? "inline");

  if (btn && btn.variant !== targetVariant) {
    btn.destroy();
    btn = null;
  }

  if (!btn) {
    btn = createActionButton({
      variant: targetVariant,
      label: buttonLabel(),
      ariaLabel:
        onShorts || site?.buttonTheme?.label
          ? "Play with Media Launcher"
          : buttonLabel(),
      onActivate: async ({ queue }) => {
        const url = window.location.href;
        const result = await relaySendUrl(url, queue);
        btn?.setHint(
          result.success || !result.error
            ? null
            : `Could not send: ${result.error}`,
        );
        const videoId = site?.videoIdFromUrl?.(url) ?? null;
        const thumb = site ? getPageThumbnail(document) : null;
        ext.runtime
          .sendMessage({
            type: "notify",
            success: result.success,
            error: result.error,
            queued: queue,
            queuedCount: result.queuedCount,
            videoId: videoId ?? undefined,
            thumbnailUrl: thumb ?? undefined,
          })
          .catch(() => {});
        return result.success;
      },
    });
  }
  // Re-applied every pass: a page can switch between row and rail layouts.
  applyButtonTheme(
    btn.element,
    rail ? { ...RAIL_BUTTON_THEME, ...site?.railTheme } : pageButtonTheme(site),
  );

  if (rail && container) {
    placeInRail(btn.element, container);
  } else if (container && btn.element.parentElement !== container) {
    placeInContainer(btn.element, container);
  } else if (targetVariant === "floating" && !btn.element.isConnected) {
    document.body.appendChild(btn.element);
  }
  refreshButtonLabel();
}

function getVideoIdFromHref(href: string): string | null {
  return PAGE_SITE?.videoIdFromUrl?.(href) ?? null;
}

async function refreshSaveStatus(url: string): Promise<void> {
  const seq = ++saveStatusSeq;
  const saved = await relayWatchLaterStatus(url);
  // A new video may have loaded, or a toggle may have finished while the
  // request was in flight.
  if (seq !== saveStatusSeq || saved === null || location.href !== url) return;
  pageSaved = saved;
  saveBtn?.setSaved(saved);
}

/**
 * Refreshes the saved state once per URL. YouTube swaps videos without a page
 * load, so a previously saved video must not leave the next one looking saved.
 */
function ensureSaveStatus(): void {
  if (!showSaveButton) return;
  if (saveStatusUrl === location.href) return;
  saveStatusUrl = location.href;
  // Use the list already fetched for thumbnail badges for an immediate state,
  // then confirm with the server.
  pageSaved = savedUrlsLoaded
    ? savedUrls.has(canonicalizeUrl(location.href))
    : false;
  saveBtn?.setSaved(pageSaved);
  void refreshSaveStatus(location.href);
}

function injectSaveButton(): void {
  const site = PAGE_SITE;
  const onShorts = isShortsPlayerPage();
  const expectsContainer = Boolean(
    onShorts || site?.buttonContainerSelector || site?.resolveButtonContainer,
  );
  const container = onShorts
    ? document.querySelector<HTMLElement>(SHORTS_ACTION_RAIL)
    : findButtonContainer(site);

  if (expectsContainer && !container) {
    // Container not rendered yet — retry on next mutation.
    return;
  }

  const rail =
    onShorts ||
    (container
      ? getComputedStyle(container).flexDirection === "column"
      : false);

  const floating =
    !expectsContainer && canUseFloatingButton(site) ? "floating" : null;
  if (!container && !floating) {
    removeSaveButton();
    return;
  }

  const targetVariant: SaveButton["variant"] = onShorts
    ? "compact"
    : (floating ?? "inline");

  if (saveBtn && saveBtn.variant !== targetVariant) {
    saveBtn.destroy();
    saveBtn = null;
  }

  if (!saveBtn) {
    saveBtn = createSaveButton({
      variant: targetVariant,
      saved: pageSaved,
      caption: onShorts ? "Watch later" : undefined,
      onToggle: async ({ saved: currentlySaved }) => {
        const url = location.href;
        const target = !currentlySaved;
        const result = await relayToggleWatchLater(
          url,
          document.title,
          site ? getPageThumbnail(document) : null,
          target,
        );
        if (result.success && location.href === url) {
          // The toggle's response supersedes any status check already in flight.
          saveStatusSeq += 1;
          pageSaved = result.saved ?? target;
          saveStatusUrl = url;
          rememberSavedUrl(url, pageSaved);
          syncThumbnailSaveBadges();
        }
        return result;
      },
    });
  }
  applyButtonTheme(
    saveBtn.element,
    rail ? { ...RAIL_SAVE_THEME, ...site?.railTheme } : pageButtonTheme(site),
  );

  if (targetVariant === "floating") {
    saveBtn.element.style.bottom = showPageButton ? "62px" : "16px";
  }

  if (rail && container) {
    placeInRail(saveBtn.element, container);
  } else if (container && saveBtn.element.parentElement !== container) {
    placeInContainer(saveBtn.element, container);
  } else if (targetVariant === "floating" && !saveBtn.element.isConnected) {
    document.body.appendChild(saveBtn.element);
  }
}

/**
 * Playlist pages (and watch pages opened from one) get a "Save playlist" chip
 * beside the video's own Save button, so the whole list can be imported without
 * opening the desktop app's Watch Later page.
 */
function injectPlaylistSaveButton(): void {
  const site = PAGE_SITE;
  if (!site || !isPlaylistUrl(window.location.href)) {
    removePlaylistSaveButton();
    return;
  }
  const container = findButtonContainer(site);
  if (!container) {
    // The action row is rendered late; retry on the next mutation.
    return;
  }
  if (!playlistSaveBtn) {
    playlistSaveBtn = createActionButton({
      variant: "inline",
      label: "Save playlist",
      ariaLabel: "Save playlist to Watch Later",
      icon: "save",
      shiftHint: false,
      stateLabels: {
        sending: "Saving…",
        sent: "Playlist saved",
        error: "Couldn't save — retry",
      },
      onActivate: async () => {
        const result = await relayImportPlaylist(window.location.href);
        playlistSaveBtn?.setHint(
          result.success || !result.error
            ? null
            : `Could not save: ${result.error}`,
        );
        return result.success;
      },
    });
  }
  const baseTheme = pageButtonTheme(site);
  // The playlist import is the secondary action of the pair: dark chip with a
  // teal glyph and outline, matching the Save pill's treatment elsewhere.
  const playlistTheme: ButtonTheme | undefined = isNarrowPlaylistHeader()
    ? {
        ...baseTheme,
        iconSurface: "rgba(15,118,110,0.18)",
        iconSurfaceHover: "rgba(15,118,110,0.3)",
        iconColor: "#5eead4",
        iconBorder: "1px solid rgba(94,234,212,0.45)",
      }
    : baseTheme;
  applyButtonTheme(playlistSaveBtn.element, playlistTheme);
  if (playlistSaveBtn.element.parentElement !== container) {
    placeInContainer(playlistSaveBtn.element, container);
  }
}

function isInWatchLater(list: unknown, url: string): boolean {
  if (!Array.isArray(list)) return false;
  const canonical = canonicalizeUrl(url);
  return list.some((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const entryUrl = (entry as { url?: unknown }).url;
    return (
      typeof entryUrl === "string" && canonicalizeUrl(entryUrl) === canonical
    );
  });
}

function rememberSavedUrl(url: string, saved: boolean): void {
  const canonical = canonicalizeUrl(url);
  const known = savedUrls.has(canonical);
  if (known === saved) return;
  if (saved) savedUrls.add(canonical);
  else savedUrls.delete(canonical);
  // Invalidate a list fetch that started before this local change.
  savedUrlsVersion += 1;
}

function syncPageSaveState(canonical: string, saved: boolean): void {
  if (canonical !== canonicalizeUrl(location.href)) return;
  saveStatusSeq += 1;
  saveStatusUrl = location.href;
  pageSaved = saved;
  saveBtn?.setSaved(saved);
}

function syncThumbnailSaveBadges(): void {
  for (const [anchor, placement] of badgePlacements) {
    if (!placement.saveButton) continue;
    const url = resolveVideoUrl(anchor);
    if (!url) continue;
    placement.saveButton.setSaved(savedUrls.has(canonicalizeUrl(url)));
  }
}

async function refreshSavedUrls(): Promise<void> {
  savedUrlsLoading = true;
  lastSavedUrlsAttempt = Date.now();
  const version = savedUrlsVersion;
  try {
    const urls = await relayWatchLaterUrls();
    // A toggle or cache update may have landed while the request was in flight.
    if (!urls || version !== savedUrlsVersion) return;
    savedUrls = new Set(urls.map(canonicalizeUrl));
    savedUrlsLoaded = true;
    syncThumbnailSaveBadges();
  } finally {
    savedUrlsLoading = false;
  }
}

function ensureSavedUrls(): void {
  if (savedUrlsLoaded || savedUrlsLoading) return;
  if (Date.now() - lastSavedUrlsAttempt < SAVED_URLS_RETRY_MS) return;
  void refreshSavedUrls();
}

// Thumbnail overlays are pointless on text links (and previously landed on
// comment timestamps, which also link to the video with an `lc` parameter).
// Only anchors that actually render a thumbnail get a button.
const MIN_THUMB_WIDTH = 96;
const MIN_THUMB_HEIGHT = 54;

function thumbnailImage(a: HTMLAnchorElement): HTMLImageElement | null {
  for (const img of a.querySelectorAll<HTMLImageElement>("img")) {
    const rect = img.getBoundingClientRect();
    if (rect.width >= MIN_THUMB_WIDTH && rect.height >= MIN_THUMB_HEIGHT) {
      return img;
    }
  }
  return null;
}

function hasThumbnailImage(a: HTMLAnchorElement): boolean {
  return thumbnailImage(a) !== null;
}

/**
 * A card can wrap its thumbnail link in a row-wide link to the same video —
 * YouTube's playlist rows do. Both anchors contain the thumbnail image, so
 * both would get a chip; the inner link hugs the thumbnail, so defer to it.
 */
function hasInnerVideoAnchor(
  anchor: HTMLAnchorElement,
  image: HTMLImageElement,
): boolean {
  const selector = PAGE_SITE?.linkSelector ?? "a[href]";
  const outer = anchor.getBoundingClientRect();
  for (const inner of anchor.querySelectorAll<HTMLAnchorElement>(selector)) {
    if (!inner.contains(image)) continue;
    if (!PAGE_SITE?.isVideoLink(inner)) continue;
    const rect = inner.getBoundingClientRect();
    if (rect.width * rect.height <= outer.width * outer.height) return true;
  }
  return false;
}

const BADGE_INSET = 8;
const BADGE_HEIGHT = 28;
// The save chip sits above the play chip; short thumbnails don't have room for
// both without overlap.
const MIN_SAVE_BADGE_THUMB_HEIGHT = 96;

// YouTube (and other sites) render hover previews in a separate overlay that
// paints above the card itself, hiding anything positioned inside the card.
// Keeping all badges in one body-level layer above that overlay keeps them
// visible and clickable while a preview plays.
let badgeOverlay: HTMLDivElement | null = null;

function getBadgeOverlay(): HTMLDivElement {
  if (badgeOverlay?.isConnected) return badgeOverlay;

  const overlay = document.createElement("div");
  Object.assign(overlay.style, {
    position: "absolute",
    top: "0",
    left: "0",
    width: "0",
    height: "0",
    zIndex: "1",
    pointerEvents: "none",
  });
  document.body.appendChild(overlay);
  badgeOverlay = overlay;
  return overlay;
}

/**
 * Ancestors that clip their content. Badges live in a body-level layer, so a
 * card scrolled under a panel's edge would otherwise keep its chip drawn over
 * the surrounding UI — YouTube's playlist sidebar does exactly that.
 */
function clippingAncestors(element: HTMLElement): HTMLElement[] {
  const ancestors: HTMLElement[] = [];
  for (
    let el = element.parentElement;
    el && el !== document.body;
    el = el.parentElement
  ) {
    const style = getComputedStyle(el);
    if (style.overflowX !== "visible" || style.overflowY !== "visible") {
      ancestors.push(el);
    }
  }
  return ancestors;
}

/** The part of a card's rect that its clipping ancestors actually show. */
function clipRectFor(rect: DOMRect, ancestors: HTMLElement[]): DOMRect {
  let left = rect.left;
  let top = rect.top;
  let right = rect.right;
  let bottom = rect.bottom;
  for (const ancestor of ancestors) {
    const clip = ancestor.getBoundingClientRect();
    left = Math.max(left, clip.left);
    top = Math.max(top, clip.top);
    right = Math.min(right, clip.right);
    bottom = Math.min(bottom, clip.bottom);
  }
  return new DOMRect(
    left,
    top,
    Math.max(0, right - left),
    Math.max(0, bottom - top),
  );
}

interface BadgePlacement {
  button: ActionButton;
  saveButton: SaveButton | null;
  host: HTMLElement;
  anchor: HTMLAnchorElement;
  /** Ancestors whose overflow clips the card, e.g. a scrolling panel. */
  clipAncestors: HTMLElement[];
  /** Writes the chip positions from rects already measured for this frame. */
  place: (anchorRect: DOMRect, overlayRect: DOMRect, clipRect: DOMRect) => void;
  /** Measures and places this one badge. */
  reposition: () => void;
}

const badgePlacements = new Map<HTMLAnchorElement, BadgePlacement>();
const observedAnchors = new Set<HTMLAnchorElement>();
const pendingAnchorRoots = new Set<Element>();
let lastFullBadgeScan = 0;
const FULL_BADGE_SCAN_INTERVAL_MS = 3000;
let badgeRepositionQueued = false;

function repositionAllBadges(): void {
  const overlayRect = getBadgeOverlay().getBoundingClientRect();
  const frame: {
    placement: BadgePlacement;
    anchorRect: DOMRect;
    clipRect: DOMRect;
  }[] = [];
  // Measure every card before writing a single style: interleaving a rect read
  // with a style write forces a synchronous layout per badge, which is what
  // makes scrolling hitch once a grid has a few dozen cards.
  for (const placement of badgePlacements.values()) {
    const { anchor, host } = placement;
    if (!anchor.isConnected || !host.isConnected) continue;
    const anchorRect = anchor.getBoundingClientRect();
    frame.push({
      placement,
      anchorRect,
      clipRect: clipRectFor(anchorRect, placement.clipAncestors),
    });
  }
  for (const { placement, anchorRect, clipRect } of frame) {
    placement.place(anchorRect, overlayRect, clipRect);
  }
}

function scheduleBadgeReposition(): void {
  if (badgeRepositionQueued) return;
  badgeRepositionQueued = true;
  requestAnimationFrame(() => {
    badgeRepositionQueued = false;
    repositionAllBadges();
  });
}

// Card sizes change when the viewport resizes or when lazy content shifts the
// page, so keep the badges glued to their thumbnails.
const badgeResizeObserver = new ResizeObserver(scheduleBadgeReposition);
badgeResizeObserver.observe(document.documentElement);
window.addEventListener("resize", scheduleBadgeReposition);
let relocationQueued = false;

function scheduleButtonRelocation(): void {
  if (relocationQueued) return;
  relocationQueued = true;
  requestAnimationFrame(() => {
    relocationQueued = false;
    if (!uiReady) return;
    if (showPageButton) {
      injectButton();
      syncFeedButtons();
    }
    if (showSaveButton) {
      if (isNarrowPlaylistHeader()) {
        // The narrow header has no room for a second bookmark; the playlist
        // import is the useful save action there.
        removeSaveButton();
      } else {
        injectSaveButton();
      }
      injectPlaylistSaveButton();
    }
  });
}

// Scroll does not bubble, but it does capture, so listening on the document in
// the capture phase also catches pages that scroll inside their own container
// (Kick among them). Scroll events already fire once per frame, so placing the
// badges here — rather than waiting for the next animation frame — keeps them
// pinned to their cards while the page moves.
document.addEventListener(
  "scroll",
  () => {
    repositionAllBadges();
    // Feeds that swap content without a mutation under our feet (the reels
    // viewer) still need the page button to follow the item now on screen.
    scheduleButtonRelocation();
  },
  { capture: true, passive: true },
);

// Attach badges only while their thumbnails are near the viewport. Long feeds
// (YouTube home, search, sidebars) otherwise accumulate thousands of shadow
// roots and listeners.
const badgeObserver = new IntersectionObserver(
  (entries) => {
    if (!showThumbButtons) return;
    for (const entry of entries) {
      const anchor = entry.target as HTMLAnchorElement;
      if (!anchor.isConnected) continue;
      if (entry.isIntersecting) {
        attachThumbnailButton(anchor);
      } else {
        detachThumbnailButton(anchor);
      }
    }
  },
  { rootMargin: "300px 0px" },
);

function attachThumbnailButton(a: HTMLAnchorElement): void {
  if (!showThumbButtons) return;
  // A page that injects a button per post already has a play control on the
  // card; a second one over the media just duplicates it.
  if (PAGE_SITE?.showThumbnailPlayBadges?.(document) === false) return;
  if (badgePlacements.has(a)) return;
  const image = thumbnailImage(a);
  if (!image) return;
  if (hasInnerVideoAnchor(a, image)) return;

  const button = createActionButton({
    variant: "badge",
    label: "Play",
    ariaLabel: "Play with Media Launcher",
    onActivate: async ({ queue }) => {
      const url = resolveVideoUrl(a);
      if (!url) return false;
      const result = await relaySendUrl(url, queue);
      // A bare "Retry" says nothing about what went wrong; the hint carries the
      // server's message so the failure can be read without opening DevTools.
      button.setHint(
        result.success || !result.error
          ? null
          : `Could not send: ${result.error}`,
      );
      const videoId = getVideoIdFromHref(url);
      ext.runtime
        .sendMessage({
          type: "notify",
          success: result.success,
          error: result.error,
          queued: queue,
          queuedCount: result.queuedCount,
          videoId: videoId ?? undefined,
        })
        .catch(() => {});
      return result.success;
    },
  });

  const host = button.element;
  host.classList.add("ml-thumb-button");

  // Stop the click from reaching card-level handlers on the link's container.
  const stopNavigation = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
  };
  host.addEventListener("click", stopNavigation);
  host.addEventListener("auxclick", stopNavigation);

  const overlay = getBadgeOverlay();
  const topRight = PAGE_SITE?.badgeCorner === "top-right";
  const clipAncestors = clippingAncestors(a);
  // Positions are written as transforms: they only touch the compositor, while
  // left/top would force the overlay to lay out again on every scroll frame.
  // The right-anchored case pins the chip's right edge with CSS `right` instead,
  // because the badge widens on hover and a left-pinned box would grow out of
  // the thumbnail; `right` keeps it inside while it expands leftwards.
  const place = (
    anchorRect: DOMRect,
    overlayRect: DOMRect,
    clipRect: DOMRect,
  ): void => {
    const badgeLeft = topRight
      ? anchorRect.right - BADGE_INSET - BADGE_HEIGHT
      : anchorRect.left + BADGE_INSET;
    const badgeTop = topRight
      ? anchorRect.top + BADGE_INSET
      : anchorRect.bottom - BADGE_INSET - BADGE_HEIGHT;
    const badgeVisible =
      badgeLeft >= clipRect.left &&
      badgeLeft + BADGE_HEIGHT <= clipRect.right &&
      badgeTop >= clipRect.top &&
      badgeTop + BADGE_HEIGHT <= clipRect.bottom;

    host.style.display = badgeVisible ? "" : "none";
    if (!badgeVisible) {
      const hidden = badgePlacements.get(a)?.saveButton;
      if (hidden) hidden.element.style.display = "none";
      return;
    }

    if (topRight) {
      host.style.left = "auto";
      host.style.right = `${
        Math.round(overlayRect.right - anchorRect.right) + BADGE_INSET
      }px`;
      host.style.transform = `translate3d(0, ${Math.round(
        anchorRect.top - overlayRect.top + BADGE_INSET,
      )}px, 0)`;
    } else {
      host.style.right = "auto";
      host.style.transform = `translate3d(${Math.round(
        anchorRect.left - overlayRect.left + BADGE_INSET,
      )}px, ${Math.round(
        anchorRect.top -
          overlayRect.top +
          anchorRect.height -
          BADGE_INSET -
          BADGE_HEIGHT,
      )}px, 0)`;
    }

    const save = badgePlacements.get(a)?.saveButton;
    if (save) {
      // Layout shifts can shrink a card below the room needed for both chips,
      // and a card can be clipped by its scroll container.
      const saveTop = anchorRect.top + BADGE_INSET;
      const visible =
        anchorRect.height >= MIN_SAVE_BADGE_THUMB_HEIGHT &&
        anchorRect.left + BADGE_INSET >= clipRect.left &&
        anchorRect.left + BADGE_INSET + BADGE_HEIGHT <= clipRect.right &&
        saveTop >= clipRect.top &&
        saveTop + BADGE_HEIGHT <= clipRect.bottom;
      save.element.style.display = visible ? "inline-flex" : "none";
      if (visible) {
        const x = anchorRect.left - overlayRect.left + BADGE_INSET;
        const y = anchorRect.top - overlayRect.top + BADGE_INSET;
        save.element.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
      }
    }
  };
  const reposition = (): void => {
    const anchorRect = a.getBoundingClientRect();
    place(
      anchorRect,
      overlay.getBoundingClientRect(),
      clipRectFor(anchorRect, clipAncestors),
    );
  };

  overlay.appendChild(host);
  reposition();

  const placement: BadgePlacement = {
    button,
    saveButton: null,
    host,
    anchor: a,
    clipAncestors,
    place,
    reposition,
  };
  badgePlacements.set(a, placement);
  attachThumbnailSaveButton(a, placement);
  badgeResizeObserver.observe(a);
}

function attachThumbnailSaveButton(
  a: HTMLAnchorElement,
  placement: BadgePlacement,
): void {
  if (!showSaveButton || placement.saveButton) return;
  if (a.getBoundingClientRect().height < MIN_SAVE_BADGE_THUMB_HEIGHT) return;

  const url = resolveVideoUrl(a);
  if (!url) return;

  const saveButton = createSaveButton({
    variant: "badge",
    saved: savedUrls.has(canonicalizeUrl(url)),
    onToggle: async ({ saved: currentlySaved }) => {
      const currentUrl = resolveVideoUrl(a);
      if (!currentUrl) return { success: false };
      const target = !currentlySaved;
      const img = a.querySelector<HTMLImageElement>("img");
      const rawThumb = img?.currentSrc || img?.src || "";
      const thumbnail = /^https?:\/\//i.test(rawThumb) ? rawThumb : "";
      const result = await relayToggleWatchLater(
        currentUrl,
        img?.alt?.trim() ?? "",
        thumbnail || null,
        target,
      );
      if (result.success) {
        const canonical = canonicalizeUrl(currentUrl);
        const resulting = result.saved ?? target;
        rememberSavedUrl(currentUrl, resulting);
        syncThumbnailSaveBadges();
        syncPageSaveState(canonical, resulting);
      }
      return result;
    },
  });

  const host = saveButton.element;
  host.classList.add("ml-thumb-save-button");
  const stopNavigation = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
  };
  host.addEventListener("click", stopNavigation);
  host.addEventListener("auxclick", stopNavigation);

  getBadgeOverlay().appendChild(host);
  placement.saveButton = saveButton;
  placement.reposition();
}

function ensureThumbnailSaveButtons(): void {
  for (const [anchor, placement] of badgePlacements) {
    attachThumbnailSaveButton(anchor, placement);
  }
}

function removeThumbnailSaveButtons(): void {
  for (const placement of badgePlacements.values()) {
    placement.saveButton?.destroy();
    placement.saveButton = null;
  }
}

function detachThumbnailButton(anchor: HTMLAnchorElement): void {
  const placement = badgePlacements.get(anchor);
  if (!placement) return;
  placement.button.destroy();
  placement.saveButton?.destroy();
  badgePlacements.delete(anchor);
  badgeResizeObserver.unobserve(anchor);
}

function pruneBadgePlacements(): void {
  for (const [anchor, placement] of badgePlacements) {
    if (anchor.isConnected && placement.host.isConnected) continue;
    placement.button.destroy();
    placement.saveButton?.destroy();
    badgePlacements.delete(anchor);
    badgeResizeObserver.unobserve(anchor);
  }
  for (const anchor of observedAnchors) {
    if (anchor.isConnected) continue;
    badgeObserver.unobserve(anchor);
    observedAnchors.delete(anchor);
  }
}

function observeBadgeAnchor(a: HTMLAnchorElement): void {
  if (observedAnchors.has(a)) return;
  if (!a.isConnected) return;
  if (!PAGE_SITE?.isVideoLink(a)) return;
  // Text links and comment timestamps do not render a thumbnail.
  if (!a.querySelector("img")) return;
  observedAnchors.add(a);
  badgeObserver.observe(a);
}

function isNearBadgeViewport(a: HTMLAnchorElement): boolean {
  const rect = a.getBoundingClientRect();
  return rect.bottom > -300 && rect.top < window.innerHeight + 300;
}

function attachIfVisible(a: HTMLAnchorElement): void {
  if (badgePlacements.has(a)) return;
  if (!hasThumbnailImage(a)) return;
  if (!isNearBadgeViewport(a)) return;
  attachThumbnailButton(a);
}

function scanBadgeRoots(roots: Iterable<Element>): void {
  if (!PAGE_SITE) return;
  const selector = PAGE_SITE.linkSelector ?? "a[href]";
  for (const root of roots) {
    if (!root.isConnected) continue;

    if (root instanceof HTMLAnchorElement && root.matches(selector)) {
      observeBadgeAnchor(root);
      attachIfVisible(root);
    }

    for (const a of root.querySelectorAll<HTMLAnchorElement>(selector)) {
      observeBadgeAnchor(a);
      attachIfVisible(a);
    }

    // An image may be added inside an existing thumbnail anchor.
    const owner = root.closest("a[href]");
    if (owner instanceof HTMLAnchorElement) {
      observeBadgeAnchor(owner);
      attachIfVisible(owner);
    }
  }
}

function injectThumbnailBadges(): void {
  // Badges only ever appear on supported sites — skip the full-page anchor
  // scan otherwise.
  if (!PAGE_SITE) return;
  pruneBadgePlacements();
  lastFullBadgeScan = Date.now();
  const anchors = document.querySelectorAll<HTMLAnchorElement>(
    PAGE_SITE.linkSelector ?? "a[href]",
  );
  for (const a of anchors) {
    observeBadgeAnchor(a);
  }
}

/**
 * New anchors are discovered from mutation records; a periodic full scan is
 * only a safety net for SPA re-renders that do not produce child mutations.
 */
function refreshThumbnailBadges(): void {
  if (pendingAnchorRoots.size > 0) {
    const roots = [...pendingAnchorRoots];
    pendingAnchorRoots.clear();
    scanBadgeRoots(roots);
  }
  if (Date.now() - lastFullBadgeScan > FULL_BADGE_SCAN_INTERVAL_MS) {
    injectThumbnailBadges();
  }
}

function injectPlaylistBadge(): void {
  const isPlaylist = isPlaylistUrl(window.location.href);
  const existing = document.querySelector<HTMLElement>(".ml-playlist-badge");
  if (!isPlaylist) {
    existing?.remove();
    return;
  }
  if (existing) return;

  const container = document.querySelector<HTMLElement>(
    "ytd-playlist-header-renderer #avatar, ytd-playlist-header-renderer ytd-thumbnail, ytd-playlist-header-renderer .image",
  );
  if (!container) return;

  const badge = document.createElement("img");
  badge.className = "ml-playlist-badge";
  badge.src = ext.runtime.getURL("play-logo.png");
  badge.alt = "Play playlist with Media Launcher";
  badge.title = "Play playlist with Media Launcher";
  Object.assign(badge.style, {
    position: "absolute",
    bottom: "8px",
    right: "8px",
    width: "32px",
    height: "32px",
    cursor: "pointer",
    zIndex: "10",
    opacity: "0.9",
    transition: "opacity 0.15s",
    borderRadius: "6px",
    background: "#000",
    border: "1px solid rgba(255,255,255,0.3)",
    boxShadow: "0 1px 4px rgba(0,0,0,0.5)",
  });

  badge.addEventListener("mouseenter", () => {
    badge.style.opacity = "1";
  });
  badge.addEventListener("mouseleave", () => {
    badge.style.opacity = "0.9";
  });

  badge.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const queue = e.shiftKey;
    badge.style.opacity = "0.5";
    badge.style.pointerEvents = "none";
    const result = await relaySendUrl(window.location.href, queue);
    badge.style.opacity = "0.9";
    badge.style.pointerEvents = "auto";
    ext.runtime
      .sendMessage({
        type: "notify",
        success: result.success,
        error: result.error,
        queued: queue,
        queuedCount: result.queuedCount,
      })
      .catch(() => {});
  });

  if (getComputedStyle(container).position === "static") {
    container.style.position = "relative";
  }
  container.appendChild(badge);
}

// Busy pages (YouTube live chat, infinite scroll) mutate far faster than we
// can rescan, and our own badge/button injections re-trigger this observer —
// without throttling, the renderer starves and the page becomes unresponsive.
// Run at most once per interval, leading edge so the first mutation responds
// immediately and trailing so continuous mutation streams still get served.
const RUN_INTERVAL_MS = 200;
let runQueued = false;
let lastRun = 0;

function runInjectors(): void {
  if (!uiReady) return;

  if (showPageButton) {
    injectButton();
    syncFeedButtons();
  } else {
    removeMainButton();
    clearFeedButtons();
  }

  if (showSaveButton) {
    if (isNarrowPlaylistHeader()) {
      removeSaveButton();
    } else {
      ensureSaveStatus();
      injectSaveButton();
    }
    injectPlaylistSaveButton();
  } else {
    removeSaveButton();
    removeThumbnailSaveButtons();
    removePlaylistSaveButton();
  }

  if (showThumbButtons) {
    refreshThumbnailBadges();
    if (showSaveButton) {
      ensureSavedUrls();
      ensureThumbnailSaveButtons();
    }
    injectPlaylistBadge();
  } else {
    clearThumbnailBadges();
    removePlaylistBadge();
  }

  // The new playlist layout's wrapper stays behind when both of its buttons
  // are turned off; don't leave an empty gap in the header.
  const playlistActions = document.querySelector<HTMLElement>(
    ".ml-playlist-actions",
  );
  if (playlistActions && playlistActions.childElementCount === 0) {
    playlistActions.remove();
  }

  refreshButtonLabel();
}

function scheduleRun(): void {
  if (runQueued) return;
  runQueued = true;
  const wait = Math.max(0, RUN_INTERVAL_MS - (Date.now() - lastRun));
  setTimeout(() => {
    runQueued = false;
    lastRun = Date.now();
    runInjectors();
  }, wait);
}

const observer = new MutationObserver((records) => {
  for (const record of records) {
    if (record.type === "attributes") {
      if (record.target instanceof HTMLAnchorElement) {
        pendingAnchorRoots.add(record.target);
      }
      continue;
    }
    for (const node of record.addedNodes) {
      if (!(node instanceof Element)) continue;
      pendingAnchorRoots.add(node);
      const owner = node.closest("a[href]");
      if (owner instanceof HTMLAnchorElement) {
        pendingAnchorRoots.add(owner);
      }
    }
  }
  scheduleRun();
});
observer.observe(document.body, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ["href"],
});

// Images that finish loading inside a thumbnail can turn a previously text
// link into a badge target; load events do not bubble, so capture them.
window.addEventListener(
  "load",
  (event) => {
    const target = event.target;
    if (!(target instanceof HTMLImageElement)) return;
    const owner = target.closest("a[href]");
    if (owner instanceof HTMLAnchorElement) {
      pendingAnchorRoots.add(owner);
      scheduleRun();
    }
  },
  true,
);

ext.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[WATCH_LATER_CACHE_KEY]) {
    const list = changes[WATCH_LATER_CACHE_KEY].newValue;
    if (Array.isArray(list)) {
      savedUrls = new Set(
        list.flatMap((entry) => {
          if (!entry || typeof entry !== "object") return [];
          const url = (entry as { url?: unknown }).url;
          return typeof url === "string" ? [canonicalizeUrl(url)] : [];
        }),
      );
      savedUrlsVersion += 1;
      savedUrlsLoaded = true;
      syncThumbnailSaveBadges();
    }
    saveStatusSeq += 1;
    saveStatusUrl = location.href;
    const saved = isInWatchLater(list, location.href);
    pageSaved = saved;
    saveBtn?.setSaved(saved);
    return;
  }
  if (area !== "sync") return;
  if (
    !changes.showPageButton &&
    !changes.showSaveButton &&
    !changes.showThumbButtons
  ) {
    return;
  }
  void loadUiSettings().then(runInjectors);
});

void loadUiSettings().then(runInjectors);
