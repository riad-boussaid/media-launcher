import type { ButtonTheme } from "./button-theme";
import { isPlaylistUrl } from "./url";

/** Cached row added below YouTube's pageHeaderRenderer actions. */
let youtubePlaylistActionsRow: HTMLElement | null = null;

function isVisibleElement(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/** A post in a list, with the row its button belongs in and the URL it sends. */
export interface FeedItem {
  container: HTMLElement;
  url: string;
}

/**
 * Climbs from a site's "like" icon to the row (or column) that holds its
 * actions. Shared by the single-post button and the per-post feed buttons.
 */
export function climbToActionRow(start: Element): HTMLElement | null {
  let element: Element | null =
    start.closest('[role="button"]') ?? start.parentElement;
  let verticalColumn: HTMLElement | null = null;
  for (let depth = 0; depth < 12 && element; depth += 1) {
    const style = getComputedStyle(element);
    const hasShare = Boolean(element.querySelector('svg[aria-label*="Share"]'));
    if (
      style.display.includes("flex") &&
      style.flexDirection === "row" &&
      hasShare &&
      // The reels viewer wraps the player and the action column in one row; an
      // action row never contains the video itself.
      !element.querySelector("video")
    ) {
      return element as HTMLElement;
    }
    // When the actions are a vertical column (the full-screen reels viewer),
    // the column is the only stable anchor: the author row above the caption
    // moves with the reel and disappears on your own posts.
    if (
      !verticalColumn &&
      style.display.includes("flex") &&
      style.flexDirection === "column" &&
      hasShare &&
      element.children.length > 1
    ) {
      verticalColumn = element as HTMLElement;
    }
    element = element.parentElement;
  }
  return verticalColumn;
}

/**
 * TikTok's action column: climb from the like icon to the flex column that also
 * holds the share icon. Used for both video pages and the feed.
 */
function tiktokActionColumn(start: Element): HTMLElement | null {
  let element: Element | null = start.parentElement;
  for (let depth = 0; depth < 10 && element; depth += 1) {
    const style = getComputedStyle(element);
    if (
      style.display.includes("flex") &&
      style.flexDirection === "column" &&
      element.querySelector('[data-e2e="share-icon"]')
    ) {
      return element as HTMLElement;
    }
    element = element.parentElement;
  }
  return null;
}

export interface Site {
  id: string;
  name: string;
  matches: (hostname: string) => boolean;
  isVideoLink: (anchor: HTMLAnchorElement) => boolean;
  resolveUrl: (anchor: HTMLAnchorElement) => string | null;
  buttonContainerSelector?: string;
  /**
   * Resolves the action row when a selector cannot: sites that render a hidden
   * copy of the row first (so `querySelector` picks the invisible one).
   */
  resolveButtonContainer?: (doc: Document) => HTMLElement | null;
  /** Site colours and metrics for the injected buttons. */
  buttonTheme?: ButtonTheme;
  /**
   * Pages that list many posts (a feed, a grid) return one item per post so
   * each gets its own button; a page-level button cannot know which post the
   * user means there.
   */
  resolveFeedItems?: (doc: Document) => FeedItem[];
  /**
   * Whether thumbnail play badges make sense here. Feeds that already get a
   * button per post return false, so a post never carries two play controls.
   */
  showThumbnailPlayBadges?: (doc: Document) => boolean;
  /** Where thumbnail badges sit. Defaults to bottom-left. */
  badgeCorner?: "bottom-left" | "top-right";
  /** Rail overrides for sites whose columns are shorter or denser. */
  railTheme?: ButtonTheme;
  /** Height of one rail slot; defaults to the 78px used by YouTube and IG. */
  railItemHeight?: number;
  /** Cheap CSS prefilter used before scanning all anchors for badges. */
  linkSelector?: string;
  videoIdFromUrl?: (url: string) => string | null;
}

const host = (h: string) => (hostname: string) =>
  hostname === h || hostname.endsWith(`.${h}`);

const abs = (anchor: HTMLAnchorElement): string => {
  try {
    return new URL(anchor.href, location.href).href;
  } catch {
    return anchor.getAttribute("href") ?? "";
  }
};

/** Kick's own pages, which are single-segment paths but are not channels. */
const KICK_APP_PAGES = new Set([
  "about",
  "browse",
  "categories",
  "category",
  "clips",
  "community",
  "create",
  "dashboard",
  "drops",
  "events",
  "following",
  "guidelines",
  "help",
  "leaderboard",
  "login",
  "messages",
  "notifications",
  "partners",
  "privacy",
  "register",
  "schedule",
  "search",
  "settings",
  "signup",
  "subscriptions",
  "terms",
  "video",
  "wallet",
]);

export const SITES: Site[] = [
  {
    id: "youtube",
    name: "YouTube",
    matches: (hostname) =>
      host("youtube.com")(hostname) || hostname === "youtu.be",
    isVideoLink: (a) => {
      const u = abs(a);
      if (
        !/(youtube\.com\/(watch|shorts|embed|v)\/|youtube\.com\/watch\?v=|youtu\.be\/)/.test(
          u,
        )
      ) {
        return false;
      }
      try {
        // Comment timestamps link back to the same watch page with an `lc`
        // parameter; they are not video thumbnails.
        return !new URL(u).searchParams.has("lc");
      } catch {
        return true;
      }
    },
    resolveUrl: (a) => abs(a),
    // #actions-inner is a vertical stack (menu + menu-during-ads); appending
    // there drops the button onto a full-width second line. The horizontal
    // action row is #top-level-buttons-computed (older builds used the
    // misspelled "complemented", kept as a fallback).
    // Keep this scoped to watch/playlist surfaces: other pages (home shelves)
    // also ship a #top-level-buttons-computed inside their own menus.
    //
    // The playlist page moved to pageHeaderRenderer. It keeps a hidden legacy
    // ytd-playlist-header-renderer around, so a plain querySelector matches a
    // zero-size container; pick the first *visible* candidate instead. The new
    // header's action row is too narrow for extra pills, so our controls get
    // their own row directly below it.
    resolveButtonContainer: (doc) => {
      const direct = [
        ...doc.querySelectorAll<HTMLElement>(
          "ytd-watch-metadata #top-level-buttons-computed, ytd-watch-metadata #top-level-buttons-complemented, ytd-playlist-header-renderer #top-level-buttons-computed, ytd-playlist-header-renderer #top-level-buttons-complemented, #secondary ytd-video-primary-info-renderer .ytd-video-primary-info-renderer",
        ),
      ].find(isVisibleElement);
      if (direct) return direct;
      if (!isPlaylistUrl(doc.location.href)) return null;
      // Only the playlist page uses the pageHeaderRenderer layout; a watch page
      // with a list still has the watch-metadata row handled above.
      if (doc.location.pathname !== "/playlist") return null;

      const actions = [
        ...doc.querySelectorAll<HTMLElement>(
          "yt-page-header-renderer yt-flexible-actions-view-model",
        ),
      ].find(isVisibleElement);
      if (!actions) return null;

      if (youtubePlaylistActionsRow?.isConnected) {
        return youtubePlaylistActionsRow;
      }
      const row = doc.createElement("div");
      row.className = "ml-playlist-actions";
      Object.assign(row.style, {
        display: "flex",
        alignItems: "center",
        gap: "8px",
        marginTop: "12px",
      });
      actions.insertAdjacentElement("afterend", row);
      youtubePlaylistActionsRow = row;
      return row;
    },
    linkSelector:
      "a[href*='/watch'], a[href*='/shorts/'], a[href*='youtu.be/']",
    // YouTube's action row uses 40px pills with a 20px radius, 14px Roboto
    // medium. Matching it keeps the pair from looking a size too small beside
    // Like and Share.
    buttonTheme: {
      height: "40px",
      radius: "20px",
      fontSize: "14px",
      fontWeight: "500",
      fontFamily: "Roboto, Arial, sans-serif",
    },
    videoIdFromUrl: (u) => {
      const m = u.match(
        /(?:youtube\.com\/(?:watch\?v=|embed\/|v\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/,
      );
      return m?.[1] ?? null;
    },
  },
  {
    id: "vimeo",
    name: "Vimeo",
    matches: host("vimeo.com"),
    isVideoLink: (a) => /vimeo\.com\/(\d{6,})/.test(abs(a)),
    resolveUrl: (a) => abs(a),
    buttonContainerSelector: "button[data-testid='video-tools-button']",
  },
  {
    id: "dailymotion",
    name: "Dailymotion",
    matches: host("dailymotion.com"),
    isVideoLink: (a) => /dailymotion\.com\/video\//.test(abs(a)),
    resolveUrl: (a) => abs(a),
    buttonContainerSelector:
      ".PlayerHeader__titleActions__playerHeaderTitleActions",
    linkSelector: "a[href*='/video/']",
  },
  {
    id: "twitch",
    name: "Twitch",
    matches: host("twitch.tv"),
    isVideoLink: (a) => /twitch\.tv\/\w+\/(videos|clips)\//.test(abs(a)),
    resolveUrl: (a) => abs(a),
    buttonContainerSelector: ".video-player__container",
    linkSelector: "a[href*='/videos/'], a[href*='/clip']",
  },
  {
    id: "bilibili",
    name: "Bilibili",
    matches: host("bilibili.com"),
    isVideoLink: (a) => /bilibili\.com\/video\//.test(abs(a)),
    resolveUrl: (a) => abs(a),
    buttonContainerSelector: "#video-title",
    linkSelector: "a[href*='/video/']",
  },
  {
    id: "soundcloud",
    name: "SoundCloud",
    matches: host("soundcloud.com"),
    isVideoLink: (a) => {
      const u = abs(a);
      if (!/soundcloud\.com/.test(u)) return false;
      const p = new URL(u).pathname.split("/").filter(Boolean);
      return (
        p.length >= 2 &&
        !p.some((s) =>
          ["discover", "upload", "search", "explore", "settings"].includes(s),
        )
      );
    },
    resolveUrl: (a) => abs(a),
    buttonContainerSelector: ".playControls__inner",
  },
  {
    id: "facebook",
    name: "Facebook",
    matches: host("facebook.com"),
    isVideoLink: (a) => /facebook\.com\/(watch|reel|videos)/.test(abs(a)),
    resolveUrl: (a) => abs(a),
    buttonContainerSelector: "[data-testid='video-player']",
    linkSelector: "a[href*='/watch'], a[href*='/reel'], a[href*='/videos/']",
  },
  {
    id: "twitter",
    name: "X / Twitter",
    matches: (hostname) =>
      hostname === "twitter.com" ||
      hostname === "x.com" ||
      host("twitter.com")(hostname) ||
      host("x.com")(hostname),
    isVideoLink: (a) =>
      /\/(twitter\.com|x\.com)\/\w+\/status\/\d+/.test(abs(a)),
    resolveUrl: (a) => abs(a),
    linkSelector: "a[href*='/status/']",
  },
  {
    id: "reddit",
    name: "Reddit",
    matches: host("reddit.com"),
    isVideoLink: (a) => /reddit\.com\/r\/[^/]+\/comments\//.test(abs(a)),
    resolveUrl: (a) => abs(a),
    // The vote/comment/share row is laid out by shreddit-post's shadow root, but
    // the Share button itself is light DOM inside an `rpl-dropdown` that is
    // `display: contents` — its children lay out as items of that row, so our
    // buttons go beside it.
    resolveButtonContainer: (doc) => {
      if (
        !/\/(r\/[^/]+|user\/[^/]+)\/comments\/[a-z0-9]+/i.test(
          doc.location.pathname,
        )
      ) {
        return null;
      }
      const media = doc.querySelector<HTMLElement>(
        '[slot="post-media-container"]',
      );
      const player = media?.querySelector(
        "video, iframe, shreddit-embed, shreddit-player-2, [data-isvideoplayer]",
      );
      if (!player) return null;
      const share = doc.querySelector<HTMLElement>(
        'button[aria-label="Share"]',
      );
      return share?.parentElement ?? null;
    },
    // Reddit's own controls are 32px pills with a full radius.
    buttonTheme: { height: "32px", radius: "9999px", label: "Play" },
    linkSelector: "a[href*='/comments/']",
  },
  {
    id: "tiktok",
    name: "TikTok",
    matches: host("tiktok.com"),
    isVideoLink: (a) => /tiktok\.com\/@[\w.]+\/(video|live)/.test(abs(a)),
    resolveUrl: (a) => abs(a),
    // The right-hand action column. TikTok labels its controls with data-e2e
    // hooks rather than aria labels, so find the like icon and climb to the
    // column that also holds the share icon.
    resolveButtonContainer: (doc) => {
      if (!/\/@[^/]+\/video\/\d+/.test(doc.location.pathname)) return null;
      if (!doc.querySelector("video")) return null;
      const like = [
        ...doc.querySelectorAll<HTMLElement>('[data-e2e="like-icon"]'),
      ].find((icon) => icon.getBoundingClientRect().width > 0);
      return like ? tiktokActionColumn(like) : null;
    },
    // The For You feed keeps one shared action column for the video on screen,
    // so the button follows the item rather than the page URL.
    resolveFeedItems: (doc) => {
      if (!/^\/(foryou)?\/?$/.test(doc.location.pathname)) return [];
      const height = doc.defaultView?.innerHeight ?? 0;
      const inView = (element: Element): boolean => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.bottom > 0 && rect.top < height;
      };
      // The site's rail starts right under its prev/next arrows, leaving no room
      // for two more slots; a column of our own in the empty band above them
      // stays clear of TikTok's controls and of the video.
      let cluster = doc.getElementById("ml-tiktok-feed-buttons");
      if (!cluster) {
        cluster = doc.createElement("div");
        cluster.id = "ml-tiktok-feed-buttons";
        cluster.style.cssText =
          "position:fixed;right:20px;top:20px;display:flex;flex-direction:column;align-items:center;gap:8px;z-index:20;";
        doc.body.appendChild(cluster);
      }
      // The id moves around between TikTok's player builds: sometimes it is the
      // wrapper, sometimes the per-video "more" menu, sometimes absent entirely
      // (canvas players). Take the first source that yields one.
      const wrapperId = [
        ...doc.querySelectorAll<HTMLElement>('[id^="xgwrapper-"]'),
      ]
        .find(inView)
        ?.id.match(/(\d{10,})$/)?.[1];
      const menuId = [
        ...doc.querySelectorAll<HTMLElement>("[data-more-menu-item-id]"),
      ]
        .find(inView)
        ?.getAttribute("data-more-menu-item-id");
      const id = wrapperId ?? menuId;
      if (!id) return [];
      // yt-dlp only needs the id, but the author wrapper gives the real handle
      // instead of whichever commenter's profile link comes first.
      const author = doc.querySelector<HTMLAnchorElement>(
        '[data-e2e="cinema-creator-identity"] a[href^="/@"], [data-e2e="video-author-avatar"] a[href^="/@"]',
      );
      const handle = author?.getAttribute("href") ?? null;
      const url = new URL(
        `${handle ?? "/@_"}/video/${id}`,
        "https://www.tiktok.com",
      ).href;
      return [{ container: cluster as HTMLElement, url }];
    },
    // TikTok's own tap targets are ~40px with a 24px glyph; match that and
    // leave room for the caption under each.
    railTheme: { height: "40px" },
    railItemHeight: 66,
    linkSelector: "a[href*='/video/']",
  },
  {
    id: "instagram",
    name: "Instagram",
    matches: host("instagram.com"),
    isVideoLink: (a) => /instagram\.com\/(reel|p|tv)\//.test(abs(a)),
    resolveUrl: (a) => abs(a),
    // Instagram's classes are generated per build, so the like/comment/share
    // row is found by climbing from the one icon it always labels.
    resolveButtonContainer: (doc) => {
      // Links keep the poster's name (/instagram/reel/<code>/), so match the
      // marker anywhere in the path rather than at the start.
      if (!/\/(p|reel|reels|tv)\//.test(doc.location.pathname)) return null;
      if (!doc.querySelector("video")) return null;
      const inView = (element: Element): boolean => {
        const rect = element.getBoundingClientRect();
        const height = doc.defaultView?.innerHeight ?? rect.height;
        return rect.width > 0 && rect.bottom > 0 && rect.top < height;
      };
      // The reels feed keeps the previous reels mounted, so the first match is
      // often the one you already scrolled past; take the one on screen.
      const like = [
        ...doc.querySelectorAll<SVGElement>(
          'svg[aria-label="Like"], svg[aria-label="Unlike"]',
        ),
      ].find(inView);
      return like ? climbToActionRow(like) : null;
    },
    // Home and explore list many posts, so each one gets its own button that
    // sends that post's permalink rather than the page URL.
    resolveFeedItems: (doc) => {
      if (!/^\/(explore\/?)?$/.test(doc.location.pathname)) return [];
      const origin =
        doc.defaultView?.location.origin ?? "https://www.instagram.com";
      const items: FeedItem[] = [];
      for (const article of doc.querySelectorAll("article")) {
        // A photo post has nothing to play, and the video element of a carousel
        // appears late; the injector re-runs, so it lands on a later pass.
        if (!article.querySelector("video")) continue;
        const link = [
          ...article.querySelectorAll<HTMLAnchorElement>(
            'a[href*="/p/"], a[href*="/reel/"], a[href*="/tv/"]',
          ),
        ].find((anchor) => {
          const href = anchor.getAttribute("href") ?? "";
          return !/\/(liked_by|comments?|embed)\//.test(href);
        });
        if (!link) continue;
        const row = article.querySelector<SVGElement>(
          'svg[aria-label="Like"], svg[aria-label="Unlike"]',
        );
        const container = row ? climbToActionRow(row) : null;
        if (!container) continue;
        items.push({
          container,
          url: new URL(link.getAttribute("href") ?? "", origin).href,
        });
      }
      return items;
    },
    // The home feed gets one icon per post's action row, so the badge over the
    // media would be a second play control for the same post. Explore's grid
    // has no action rows, so it keeps the badges.
    showThumbnailPlayBadges: (doc) => doc.location.pathname !== "/",
    // Instagram's own controls are bare icons, so ours drop the pill and the
    // label and become a square icon in Media Launcher's teal. The label still
    // serves as the tooltip and accessible name.
    buttonTheme: {
      radius: "8px",
      height: "40px",
      fontSize: "14px",
      label: "Play",
      iconOnly: true,
    },
    linkSelector: "a[href*='/reel/'], a[href*='/p/'], a[href*='/tv/']",
  },
  {
    id: "kick",
    name: "Kick",
    matches: host("kick.com"),
    // Live channel cards link to /<channel>, so those count too — that is what
    // the browse grids and category pages are made of. App pages (following,
    // events, search…) are not channels and must not get a badge.
    isVideoLink: (a) => {
      const url = abs(a);
      if (/kick\.com\/(video|clip)\//.test(url)) return true;
      try {
        const parsed = new URL(url);
        const segment = parsed.pathname.replace(/^\/+|\/+$/g, "");
        return (
          segment.length > 0 &&
          !segment.includes("/") &&
          !KICK_APP_PAGES.has(segment.toLowerCase())
        );
      } catch {
        return false;
      }
    },
    resolveUrl: (a) => abs(a),
    // Kick paints its own play chip on the bottom-left of every card, and its
    // preview player turns into a "Retry" chip in that same spot, so the badge
    // goes top-right instead of stacking on top of it.
    badgeCorner: "top-right",
    // The Follow/Subscribe row under the player. Kick renders a hidden mobile
    // copy of the row first, so a selector would land on the invisible one and
    // the button would never show; pick the copy that actually has a size. The
    // text fallback skips the sidebar, whose "Following" link is also a button.
    resolveButtonContainer: (doc) => {
      // Only channel pages carry a player. Without this guard the sidebar's
      // "Following" button (data-testid="sidebar-following") is a valid text
      // match on browse and home pages, and the button lands in the nav.
      if (!doc.querySelector("video")) return null;
      const sized = (element: Element) =>
        element.getBoundingClientRect().width > 0;
      const inSidebar = (element: Element) =>
        Boolean(
          element.closest("[data-testid^='sidebar'], nav, aside, ul, ol"),
        );
      const labelled = [
        ...doc.querySelectorAll<HTMLElement>(
          "[data-testid='follow-button'], [data-testid='unfollow-button']",
        ),
      ].find((button) => sized(button) && !inSidebar(button));
      if (labelled) return labelled.parentElement;
      const textMatch = [...doc.querySelectorAll<HTMLElement>("button")].find(
        (button) => {
          const text = (button.textContent ?? "").trim().toLowerCase();
          return (
            (text === "follow" ||
              text === "following" ||
              text === "unfollow") &&
            sized(button) &&
            !inSidebar(button)
          );
        },
      );
      return textMatch?.parentElement ?? null;
    },
    linkSelector: "a[href*='/video/'], a[href*='/clip/'], a[href^='/']",
    // Only the row's metrics are borrowed — Kick's buttons are 48px tall with
    // an 8px radius, so ours would look bolted on at 36px in a pill. The colours
    // stay Media Launcher's.
    buttonTheme: {
      radius: "8px",
      height: "48px",
      fontSize: "16px",
      fontFamily: "Inter, system-ui, -apple-system, sans-serif",
      // The Follow + Subscribe row has no room for the full label.
      label: "Play",
    },
  },
  {
    id: "rumble",
    name: "Rumble",
    matches: host("rumble.com"),
    isVideoLink: (a) => /rumble\.com\/v/.test(abs(a)),
    resolveUrl: (a) => abs(a),
    // The vote/chat row under the player. Verified unique and flex on
    // rumble.com/v…/*.html; the rest of the sites below have no stable action
    // row in the light DOM, so they fall back to the floating pill.
    buttonContainerSelector: ".media-by-actions-container",
  },
  {
    id: "odysee",
    name: "Odysee",
    matches: host("odysee.com"),
    isVideoLink: (a) => /odysee\.com\/@[\w.-]+\/[\w.-]+/.test(abs(a)),
    resolveUrl: (a) => abs(a),
  },
];

export function siteForHost(hostname: string): Site | null {
  return SITES.find((s) => s.matches(hostname)) ?? null;
}

export function isVideoLink(anchor: HTMLAnchorElement): boolean {
  const site = siteForHost(location.hostname);
  if (site) return site.isVideoLink(anchor);
  return false;
}

export function resolveVideoUrl(anchor: HTMLAnchorElement): string | null {
  const site = siteForHost(location.hostname);
  if (site && site.isVideoLink(anchor)) return site.resolveUrl(anchor);
  return null;
}

export function getPageThumbnail(doc: Document): string | null {
  const meta = doc.querySelector<HTMLMetaElement>(
    'meta[property="og:image"], meta[name="twitter:image"], meta[property="og:image:secure_url"]',
  );
  if (meta?.content) return meta.content;
  const link = doc.querySelector<HTMLLinkElement>('link[rel="image_src"]');
  return link?.href ?? null;
}
