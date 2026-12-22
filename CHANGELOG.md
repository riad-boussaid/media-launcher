# Changelog

All notable changes to Media Launcher are documented here. This project
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.4.0] - 2026-12-22

### Added

- Settings → Tools now checks mpv, yt-dlp, FFmpeg, and PotPlayer for updates,
  including system-installed copies. Every row has its own Check update action
  and shows "Up to date" when current; available updates offer Update (or
  "Download portable" / "Download installer" for system copies, leaving the
  system install untouched), "Update all" applies every pending update, and
  "Check updates" reports on all tools at once.
- Tools can pick a release channel from their row: yt-dlp Stable / Nightly /
  Master, mpv Stable (official releases) / Nightly (winbuild), FFmpeg Stable
  (newest stable branch) / Nightly (master), and PotPlayer Stable / Beta.
  Downloads, update checks, and automatic yt-dlp updates follow the selected
  channel, and switching a channel re-checks the tool immediately.
- PotPlayer system installs report their version and update status. Stable
  builds come from the official update history and Beta builds from the dev
  installer, with a Download installer action for the selected channel.
- Portable downloads record their release or build version and channel for
  update checks; official mpv stable builds verify the GitHub asset SHA-256
  digest, and FFmpeg stable builds verify the matching branch archive.
- Desktop playback defaults: volume, speed, and subtitle language are saved in
  Settings → Playback and passed to every mpv launch; explicit extra arguments
  still take priority.
- History retention is configurable. The newest 200 entries are kept by
  default, Settings → Advanced can choose 100, 200, 500, or 1000, and older
  rows are pruned on startup, on new or imported entries, and immediately when
  the setting changes.
- SponsorBlock category selection: Settings → Playback can choose which
  segment types are skipped. The script's own configuration stays the default;
  enabling the override passes the selected categories to mpv, and an empty
  list disables the script.
- "Play next" queue actions in History and Watch Later insert a video right
  after the current track, backed by the new `POST /player/queue/play-next`
  route.
- History can be exported to and imported from JSON in the History page menu,
  using the existing restore route.
- Settings → Advanced adds **Open data folder** next to **Open logs folder**;
  the server rotates `server.log` to `server.log.1` at startup when it exceeds
  5 MB.

### Changed

- The Downloads section in Settings was redesigned with per-tool icons, sharper
  status badges, a Channel picker, clearer metadata, an update banner, visible
  progress for manually started downloads, and inline error messages. Tool
  descriptions were shortened.
- Toasts were redesigned across the app: compact cards centered over the
  content area with variant icons, a dismiss button, an auto-dismiss progress
  line that pauses on hover or focus, safer timers when messages arrive in
  quick succession, and an inline Undo button for reversible actions.
- SponsorBlock category checkboxes stay dimmed with an install hint until the
  Lua script is installed.
- The browser extensions share their popup, options, and sidebar UI from
  `extensions/shared` instead of keeping duplicate copies.

### Fixed

- mpv downloads failed because the current mpv-winbuild release names its asset
  with `-git-` and unpacks `mpv.exe` at the archive root; the resolver now
  matches that layout.

### Security

- The thumbnail proxy validates every redirect hop and resolves hostnames
  before fetching, rejecting loopback, private, link-local, and trailing-dot
  targets, and serves proxied images with `X-Content-Type-Options: nosniff`.
- Remote pairing rate-limit counters and live-refresh timestamps are pruned so
  long-running servers keep those in-memory maps bounded.

## [1.3.0] - 2026-12-02

### Added

- Watch Later can import a whole playlist. Paste a YouTube or Vimeo playlist
  URL and every entry is saved at once in playlist order; videos already saved
  are skipped and reported, and a playlist longer than the resolver's 200-entry
  first page says how many of the total were added.
- Imported playlists can be shown as groups. A "Group by playlist" view lists
  each import under its playlist in source order, with Play all, Queue all, and
  Remove actions; videos saved on their own sit under "Saved individually".
  Re-importing folds videos that were already saved individually into the group,
  and the import toast can undo the whole batch.
- Playlists can be saved straight from the browser. A "Save playlist" chip joins
  the YouTube action row on playlist pages and watch pages opened from one, the
  popup offers the same action for a playlist tab, and the right-click menu adds
  "Save Playlist to Watch Later" on YouTube and Vimeo.
- Watch Later and History can be filtered by site. The picker lists the hosts
  actually present — youtube.com, vimeo.com, and anything else — with counts,
  remembers the choice between launches, and combines with search and each
  page's All / In progress / Live / Shorts filters. In Watch Later, Play all,
  Queue all, and Select follow the filtered list; History's Continue watching
  shelf steps aside while a site is selected.
- Playback preferences can now be set per site. A rule remembers a resolution
  and codec for a host — `music.youtube.com`, say — so a music site can open
  audio-only while video sites keep the global maximum. Rules apply to the
  host's subdomains, the most specific rule wins, and anything without a rule
  falls back to the global settings. The extension's options page lists the
  rules with inline resolution and codec pickers, plus an add field that
  accepts a pasted URL as readily as a bare hostname.
- The Play and Save buttons now reach sites that have no known action row. Kick's
  buttons sit inline beside its Follow and Subscribe buttons, sharing their
  48px height, corner radius and shorter "Play" label so the row reads as one
  piece while keeping Media Launcher's colours. Kick's live channel cards also
  carry a play badge — top-right, clear of Kick's own chip — so a stream can be
  sent from a browse or category grid without opening it, and the page-level
  button only appears on pages that actually have a player. Instagram's post and
  reel pages get the pair inline in the like/comment/share row, found by
  climbing from the icon it always labels rather than by its generated class
  names; in the full-screen reels viewer, where those actions stack in a narrow
  column, the pair joins the icon stack above the track-artwork link. Because
  Instagram's own controls are bare icons, ours drop the pill there: 40px
  icon-only buttons in Media Launcher's teal, spaced like the site's own icons,
  with the label kept as the tooltip and accessible name. Scrolling the reels
  feed moves the pair to the reel now on screen, and on the home feed each post
  gets its own play icon in its action row so it sends that post rather than the
  timeline URL. On Shorts the pair sits at the top of the right-hand action rail —
  Play and Watch later with a small caption under each glyph, outside the click
  target, on the same 78px rhythm as the site's own buttons — instead of
  crowding the channel bar. TikTok's video pages get the same pair at the top of
  their right-hand column, found through the site's data-e2e hooks rather than
  its classes; on the For You feed the pair takes the free corner above its
  navigation arrows (the site's rail has no room for two more slots) and follows
  the video on screen, taking the id from the player wrapper or the row's
  more-menu and re-checking the Watch later state as the feed moves. Rumble's
  buttons sit beside its vote and chat row, Reddit's beside the Share pill in
  its vote/comment row — reached through the `display: contents` wrapper that
  light-DOM Share button lives in, and sites that only expose a plain player —
  Odysee among them — get a floating pill. Pages showing a feed of previews are
  skipped, since the page URL there is not any one of the videos. X keeps the
  popup and context menu: its timeline needs a signed-in session, so the button
  has no verified place to go yet.
- Watch Later rows now say why a saved video cannot play — private, members-only,
  age-restricted, blocked in your country, removed, or unavailable — instead of
  failing silently when you press play. The full explanation is on hover, and
  the Later tab's menu can remove every flagged video at once. The phone remote
  shows the same label and asks for a second tap before sending a video it knows
  is unavailable.
- "Refresh metadata" now reports the reason a video could not be read instead of
  reporting success when nothing changed.

### Changed

- The YouTube buttons now match YouTube's own action row — 40px pills with a
  20px radius and 14px Roboto medium — instead of sitting a size smaller beside
  Like and Share.
- Metadata lookups read yt-dlp's error output and separate a missing video from a
  networking or tooling failure. Only the first kind is remembered against the
  bookmark, so a dropped connection never marks a video as gone.

### Fixed

- The standalone server no longer exits with an address-in-use error when port
  5000 is taken: it falls forward through 5000–5010, the same range the
  extension probes, and only fails with a clear message if every port is
  occupied. Setting `PORT` still pins an exact port.
- When the local API cannot start at all — every port in 5000–5010 is in use —
  the desktop now says so in a banner with what to do, instead of only writing
  to the log. The extension's **Detect server** failure names the ports it
  checked and points at the manual URL field.
- The desktop verifies the API token before reusing a server it finds on
  5000–5010. An instance from a different install — with a different token —
  is no longer adopted just because its health probe answers; the app starts
  its own server on the next free port instead.
- Thumbnail badges no longer float over the surrounding UI when their card is
  clipped by a scrolling panel — YouTube's playlist sidebar was the visible
  case — and hide until the card is fully on screen again.
- Playlist rows no longer draw a second play chip: when a row wraps its
  thumbnail link in a row-wide link to the same video, only the inner link gets
  a badge.
- Thumbnail badges stayed where they were first drawn when the page scrolled,
  leaving them floating over the wrong card. They now reposition on scroll as
  well as on resize — including on sites that scroll inside their own container —
  and each frame measures every card before writing, so a full grid scrolls
  without stuttering. A badge that expands on hover also grows back inside its
  thumbnail instead of spilling over the next one.

## [1.2.0] - 2026-11-20

### Added

- Watch Later: save the current page from the extension popup or sidebar, the
  right-click menu, or Alt+Shift+S. The server-backed list is shared by the
  desktop Later tab and the phone remote, with play, queue, and remove actions
  for each saved video.
- Video pages can show a Save to Watch Later button beside the play button. It
  reflects the saved state, toggles the bookmark when clicked, and stays in
  sync with saves from the popup or context menu.
- Supported thumbnails show a Save badge beside the play chip. It fills in when
  the video is already saved and toggles without opening the video.
- The desktop Now Playing card can save or remove the current track from Watch
  Later.
- Watch Later recognizes the same video across share, embed, Shorts, and
  tracking-parameter URL forms, and merges duplicate bookmarks on startup.
- History rows now use the same canonical URLs, so share-link variants of the
  same video dedupe there too and resume works across them.
- Watch Later rows show a "Watched" marker or a resume position based on
  playback history.
- The desktop Later tab can play or queue every listed video, or multi-select a
  subset to play, queue, or remove.
- History now stores video duration; History and Watch Later show progress
  bars, and Watch Later can filter to in-progress videos. The remote Watch Later
  card has the same Continue filter.
- The desktop Later tab can sort by newest, oldest, or title, or switch to a
  manual order with drag-and-drop or keyboard reordering.
- Watch Later can be exported to and imported from JSON, individual videos can
  be marked unwatched, and direct media URLs gained a "Save Media to Watch
  Later" context-menu item.
- The popup's Watch Later rows show a compact progress indicator.
- Live and upcoming streams are detected through yt-dlp metadata. They show a
  LIVE badge in History, Watch Later, the popup, and the remote, and are excluded
  from resume positions, progress bars, and watched state. Finished broadcasts
  show "Was live" but keep normal VOD behavior.
- YouTube Shorts, Facebook Reels, and Instagram Reels are detected from their
  URLs or vertical, short metadata. They show a SHORT/REEL badge across History,
  Watch Later, the popup, and the remote, and the desktop Later tab has a
  persisted "Hide Shorts & Reels" filter. Existing Reel rows are flagged on
  startup.
- Watch Later metadata can be refreshed per item, and live statuses are refreshed
  in the background on list reads and picked up by polling.
- Queue rows, remote recent rows, and the remote Watch Later card show live and
  Short/Reel labels. History has a persisted Hide Shorts & Reels filter, and the
  remote Watch Later card has a No Shorts toggle.
- Watch Later JSON backups now include live/Short flags, custom order, and
  playback progress; imports restore them into Watch Later and History.
- Watched videos are grouped into a collapsible section in the desktop Later
  tab, and the Continue filter is remembered on desktop and the remote.

### Changed

- The desktop History tab now has a Continue Watching shelf, date-grouped
  rows, search and filter controls, multi-select, and undoable clear and
  removal actions.
- The desktop Later tab now shows saved and in-progress counts, filters,
  inline progress, a collapsible Watched section, and multi-select play,
  queue, and remove actions.
- Settings now uses grouped sections with a sticky section index, and Play
  centers the URL composer with a live player-status header, saved-queue
  recovery, and a compact recent list.
- Desktop navigation shortcuts now match the rail order (Ctrl 1–4), and focus
  rings, selection bars, and toolbar controls are consistent across tabs.

### Fixed

- Extension context menus are rebuilt on install, update, and browser start, so
  stale entries no longer linger after upgrading.
- Broken remote thumbnails fall back to the placeholder once and are not retried
  for the rest of the session, so an invalid CDN certificate no longer repeats
  TLS errors in the log.

## [1.1.0] - 2026-11-18

### Added

- Show video artwork on the desktop now-playing card and thumbnails in queue
  rows, using the metadata already stored in history.
- Queue management from the desktop now-playing card: jump to a queued video,
  move it up or down, remove it, or clear the queue. The Play page can also
  queue another URL, and History rows can queue videos while a player is
  active.
- YouTube and Vimeo playlists are resolved into individual queue entries with
  titles and thumbnails. Play replaces the queue with the playlist, Queue
  appends it, and Up Next groups tracks by their source playlist.
- Played playlist tracks stay in the queue with a played marker instead of
  disappearing when you jump ahead; clicking one replays it. Played tracks are
  collapsed behind a per-playlist “Show N played” toggle by default.
- Playlist groups in Up Next can be collapsed, removed from the queue as a
  whole, or have their played tracks cleared. Truncated playlists report how
  many tracks are shown.
- Playback errors are surfaced on the desktop and remote now-playing panels
  with the failed track's playlist position and a Dismiss action, instead of
  the player silently skipping to the next track.
- The remote page shows played playlist tracks behind a toggle so they can be
  replayed, and keeps the up-next list visible when only played tracks remain.
- History rows are keyboard-accessible and reveal their actions on focus; the
  Play page's recent chips have a separate queue button.
- Extension notifications report how many videos a queued playlist added
  (“Queued 13 videos”).
- The remote page now shows the entire queue grouped by playlist, with
  tap-to-play and per-item remove buttons plus a playlist-level Remove action.
  Now-playing and recent rows show proxied artwork.
- Truncated playlists have a **Load more** action that resolves and appends the
  next 200 tracks without restarting playback.
- The queue is snapshotted to disk, so after an app or server restart the Play
  page offers **Restore** or **Discard** for the previous queue.
- Partially watched queued and playlist tracks resume from their saved position
  when they load, not just videos launched from a URL.
- Playback errors offer **Retry** when the failed track is still in the queue.
- Playlist resolution now skips private, deleted, and unavailable entries
  instead of queueing tracks that fail later.
- Upcoming queue items can be reordered by drag and drop, with **Shuffle** and
  **Repeat all / Repeat one** controls in the queue header.
- **Load more** inserts the next playlist page next to the existing playlist
  group (rather than after manual queue items), and remains available when the
  playlist’s current track is the only one left in the queue.
- The remote queue now matches desktop controls: move up/down, shuffle,
  repeat off/all/one, clear queue, and Load more for both playlist groups and
  the current-track-only case. The page requests a screen wake lock while
  visible on secure origins.
- Queue shuffle and playlist Load more now operate in place using
  `playlist-move` / `loadfile insert-at` instead of clearing and re-appending
  the upcoming queue, so playback keeps running during the operation.
- Repeat is available from the main playback controls (and the remote’s utility
  row), so repeat-one/all works even for a single video with no queue.
- Queue actions now show visible error feedback on desktop and remote when
  Load more, shuffle, move, clear, or repeat fails — including the case where
  playback ended while a playlist page was resolving.
- Playlist groups report how many tracks are actually available when private or
  deleted entries were skipped.
- The remote page includes a web app manifest and embedded PNG icons, a
  best-effort service worker on secure origins, a connection-lost indicator,
  and a wake-lock status hint.
- Desktop app update awareness: GitHub Releases are checked at startup and
  every 12 hours. Settings → About shows current/latest versions, release notes,
  last-checked time, and a platform-matched download link; the tray adds an
  “Update available” action.
- App update checks and tool downloads now use Electron’s network stack
  (`net.fetch`), so they respect system proxy and certificate configuration
  instead of failing where Node’s global fetch cannot reach GitHub.
- A first-run **Set up playback** card detects missing mpv, yt-dlp, and ffmpeg.
  Windows can install verified portable copies with one click; macOS/Linux get
  copyable package-manager commands. **Recheck** re-probes `PATH` after an
  external install.
- Settings → Downloads is now a grouped tool manager: playback engine, extras,
  and other players, with installed versions, portable/system source, disk
  usage, and an “In use” marker. Downloads can be cancelled, removals require
  confirmation, and platform-unavailable tools show install guidance instead of
  dead rows.
- yt-dlp can update itself automatically at startup and every 12 hours (on by
  default for portable copies), with a toggle and manual check/update controls
  in Downloads.
- Downloads can **import** an existing mpv/yt-dlp/ffmpeg/SponsorBlock file,
  **open the tools folder**, or reveal a specific binary in the file manager.
  Portable downloads are marked **Verified** when their checksum passed, while
  manual imports are marked **Imported** and are excluded from automatic
  updates.

### Fixed

- "Play playlist" now actually loads the whole playlist instead of relying on
  mpv's default `--no-playlist` behavior.
- Playback now exits when the last video ends instead of sitting paused on its
  final frame, so the Now Playing card clears. Queued videos still advance
  normally.
- Queued videos now show their resolved titles before playback instead of
  bare hostnames.
- The remote volume slider now renders its track and fill in Firefox.
- Collapsing a playlist group or expanding its played tracks no longer resets
  when the current track changes or the queue is edited.
- Queueing a video while nothing is playing is rejected with a clear message
  instead of launching a player and playing it.
- The remote page surfaces server errors when sending or queueing fails.
- Portable yt-dlp and ffmpeg copies are now on mpv's `PATH`, and Homebrew bins
  are added on macOS, so downloaded tools take precedence over system installs
  and mpv's ytdl hook can find them.

### Changed

- Redesigned the desktop now-playing panel with a draggable progress bar and
  chapter markers, a prominent play/pause control, and compact volume and
  speed controls.
- Rebuilt the mobile remote-control page around a full playback console:
  draggable seek bar with chapter markers, speed presets, queue overview,
  connection status, and a recent-videos list with separate play and queue actions.

## [1.0.0] - 2026-11-16

First public release.

### Added

- Desktop app for Windows, macOS, and Linux with a tray control surface,
  start-on-boot option, and an embedded API server.
- Chrome, Edge, and Brave extension, plus a Firefox extension with a native
  sidebar.
- One-click playback and queueing from video pages, YouTube Shorts, thumbnail
  cards, playlists, the toolbar popup, the context menu, and keyboard
  shortcuts.
- Per-page playback controls: maximum resolution, codec, audio-only mode,
  subtitles, volume, speed, loop, and extra mpv arguments.
- Watch history with resume positions, locally stored by the API server.
- Remote control from a phone on the LAN or Tailscale: player status,
  seek/pause/skip, chapters, volume, mute, speed, and recent history.
- One-time QR pairing codes with expiry and device revocation.
- SponsorBlock integration through mpv's Lua script, installable from the
  desktop app.
- Chapter navigation controls for videos that expose chapters.
- Download manager for yt-dlp and other portable tools, with update checks.
- Multi-size application and extension icons.

### Changed

- Revamped in-page controls with dedicated page, thumbnail, and playlist
  buttons.
- Remote pairing now batches one-time codes and refreshes codes that are close
  to expiry.
- In-page controls and notifications can be toggled from extension settings.

### Fixed

- Remote pairing codes are refreshed before they expire instead of leaving a
  stale QR code on screen.
- Queue actions preserve the current playback when adding videos.
- Dependency updates across the desktop app, server, and extensions.

### Security

- The API binds to loopback by default and rejects non-loopback `Host` headers
  unless remote control is explicitly enabled.
- Every API route except the health probe and pairing page requires a token;
  remote session tokens are hashed at rest.
- The extension stores the API token in local storage rather than browser
  sync, and settings exports omit the token.
- The remote page uses a nonce-based Content Security Policy.
- QR pairing uses single-use random codes with a five-minute TTL.

[Unreleased]: https://github.com/riad-boussaid/media-launcher/compare/v1.4.0...HEAD
[1.4.0]: https://github.com/riad-boussaid/media-launcher/releases/tag/v1.4.0
[1.3.0]: https://github.com/riad-boussaid/media-launcher/releases/tag/v1.3.0
[1.2.0]: https://github.com/riad-boussaid/media-launcher/releases/tag/v1.2.0
[1.1.0]: https://github.com/riad-boussaid/media-launcher/releases/tag/v1.1.0
[1.0.0]: https://github.com/riad-boussaid/media-launcher/releases/tag/v1.0.0
