# Microsoft Edge Add-ons listing

Edge uses the same Chromium build as Chrome, so the release ships an Edge-named
copy of the package:

```text
artifacts/media-launcher-edge-<version>.zip
```

Publishing is manual through
[Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/).
Microsoft does not publish an extension submission API, so the release
workflow builds the package but cannot publish it automatically.

## Store fields

| Field | Value |
|---|---|
| Name | Media Launcher |
| Summary | Send videos from YouTube, Vimeo, Twitch and more to mpv on your computer. |
| Category | Entertainment |
| Language | English |
| Website | https://media-launcher.pages.dev/ |
| Support | https://github.com/riad-boussaid/media-launcher/issues |
| Privacy policy | https://riad-boussaid.github.io/media-launcher/privacy-policy.html |
| Logo | `store/assets/icon-512.png` (1:1, 512×512) |
| Small promotional tile | `store/assets/chrome-promo-440x280.png` (440×280) |
| Large promotional tile | `store/assets/chrome-marquee-1400x560.png` (1400×560) |
| Screenshots | `screenshot-popup-1280x800.png`, `screenshot-player-1280x800.png`, `screenshot-options-1280x800.png` (1280×800) |

The manifest supplies the name, short description, and version. Edge requires
the detailed description to be 250–10,000 characters; the copy below is within
that range.

## Detailed description

Media Launcher sends the video you are watching to mpv on your computer — no
copying URLs and no switching tabs.

**One click, from anywhere**

- Play or queue from a video page, a thumbnail, a playlist, the toolbar popup,
  the right-click menu, or a keyboard shortcut.
- Dedicated buttons appear on YouTube (including Shorts), Vimeo, Dailymotion,
  Twitch, Bilibili, SoundCloud, Facebook, X/Twitter, Reddit, TikTok, Instagram,
  Kick, Rumble, and Odysee.
- Shift-click any in-page button to add the video to the queue instead of
  replacing what is playing.

**Your playback, your rules**

- Choose maximum resolution, codec, audio-only mode, subtitle language, volume,
  speed, and loop.
- Add extra mpv arguments for advanced setups.
- Videos resume where you left off, with a local watch history.
- Save videos to Watch Later from the on-page and thumbnail Save buttons, the
  popup, the right-click menu, or Alt+Shift+S; the list is shared with the
  desktop app and phone remote.

**Control from your phone**

- Enable remote control to get a QR code and a one-time pairing code.
- A paired phone can seek, pause, skip, change chapters, adjust volume and
  speed, browse recent history and Watch Later, and play saved videos.
- Remote access works over your LAN or Tailscale; paired devices can be revoked
  at any time.

**Private by design**

- No analytics, telemetry, advertising, or tracking.
- The extension talks to the Media Launcher app running on your own computer.
- The API token stays in local extension storage and is never synced.

**Requirements**

- The free Media Launcher desktop app (Windows, macOS, or Linux).
- mpv on your computer. yt-dlp is strongly recommended.

Media Launcher is open source under the MIT License.

## Search terms

`mpv`, `video player`, `youtube`, `watch later`, `remote control`,
`media launcher`, `queue`

## Single purpose statement

Media Launcher has one purpose: send the video in the current browser page to
the user's own media player (mpv) and control playback. Every permission and UI
surface exists to detect a playable video, send it to the local Media Launcher
server, or show playback state and history for that server.

## Permission justifications

| Permission | Why it is needed |
|---|---|
| `storage` | Save the server URL, API token (local only), playback preferences, and a cache of history and Watch Later returned by the user's server. |
| `activeTab` | Read the current tab's URL and title when the user opens the popup or invokes a shortcut, so the correct video can be sent. |
| `contextMenus` | Add Play, Queue, and Save to Watch Later actions when the user right-clicks a page, link, or video. |
| `notifications` | Show a success or failure notification after a play, queue, or save request, with the video thumbnail when available. |
| `alarms` | Periodically refresh the toolbar badge that indicates whether the local Media Launcher server is reachable. |
| `sidePanel` | Host the extension's side-panel UI on Edge versions that support the Chromium side panel API. The popup remains the primary UI. |
| Content script on `<all_urls>` | Detect supported video pages and inject the play and Save to Watch Later buttons or thumbnail chip. The script reads video elements, video links, thumbnail images, and page metadata, and requests the local Watch Later list to show saved states. Page information is sent to the user's local server only when the user acts. |
| `http://localhost:*/*`, `http://127.0.0.1:*/*` | Reach the Media Launcher API on the user's own machine. Ports 5000–5010 are probed during discovery. |

### Host permissions for thumbnails and site metadata

| Host | Purpose |
|---|---|
| `https://img.youtube.com/*` | YouTube video thumbnails in the popup, notifications, history, and Watch Later. |
| `https://*.youtube.com/*` | Detect videos, Shorts, and playlists on YouTube pages. |
| `https://i.vimeocdn.com/*` | Vimeo thumbnails. |
| `https://*.dailymotion.com/*` | Dailymotion page metadata. |
| `https://images.dmcdn.net/*` | Dailymotion thumbnails. |
| `https://static-cdn.jtvnw.net/*` | Twitch thumbnails. |
| `https://i0.hdslb.com/*` | Bilibili thumbnails. |
| `https://i1.sndcdn.com/*` | SoundCloud artwork. |
| `https://pbs.twimg.com/*` | X/Twitter thumbnails. |
| `https://i.redd.it/*`, `https://preview.redd.it/*` | Reddit thumbnails. |
| `https://raven.rumble.com/*` | Rumble thumbnails. |
| `https://thumbnail.odycdn.com/*` | Odysee thumbnails. |

Thumbnail hosts are used only to display artwork for videos the user explicitly
sends or views in history. Requests go directly from the browser to the image
host.

## Data usage

The developer does not collect or receive any user data. Video URLs, titles,
playback options, and the API token are sent only to the Media Launcher server
the user configures, which runs on the user's own computer or network by
default. There are no analytics, ads, tracking pixels, or remote code.

Answer **No** to "Are you using remote code?" All JavaScript ships inside the
extension package. The optional SponsorBlock integration is an mpv Lua script
downloaded by the desktop app, not by the extension.

Use the privacy-policy URL above and the answers in
`store/chrome/privacy-practices.md` for the Partner Center Privacy page.

## Notes for certification

Media Launcher is a client for a companion desktop app that runs on the user's
own machine. The extension does not contact a developer-operated service.

The extension UI and local API work without mpv; playback itself returns an
error until mpv is installed.

1. Clone <https://github.com/riad-boussaid/media-launcher>.
2. Install Node.js 20+ and pnpm.
3. Run `pnpm -C server install` and `pnpm -C server dev`. This starts the API
   on `http://127.0.0.1:5000` (or the next free port in 5000–5010) and writes
   a generated token to `<repo>/server/data/auth-token`. Set `PORT` to pin a
   specific port.
4. Load `extensions/chrome/dist/manifest.json` from `edge://extensions`
   (Developer mode → **Load unpacked**), or install the submitted ZIP.
5. Open the extension options, paste the token, and click **Detect server**.
   The status should read **Server found**.
6. Open a YouTube video page. The in-page play button appears in the action
   row; the toolbar popup also shows the current tab and a **Play** button.
7. Clicking Play sends the URL to the local server. Without mpv the request
   returns a readable error in the popup/notification; with mpv installed the
   video opens in mpv.
8. Use **Save to Watch Later** from the page, thumbnail, popup, or right-click
   menu; the saved list is available in the popup and shared with the desktop
   app.

All extension requests go to the server URL configured in options. The API
token is stored in `storage.local`, not `storage.sync`. The content script runs
on all pages to detect video elements, but transmits nothing until the user
plays, queues, or saves a video.

## Status

The listing went live on 20 Nov 2026 with version 1.2.0:

```text
https://microsoftedge.microsoft.com/addons/detail/media-launcher/hadpmbecbdknfpinklhflbmhijanbnib
```

Store ID `0RDCKGXPZLR6`, CRX ID `hadpmbecbdknfpinklhflbmhijanbnib`. For a later
release, click **Update** in Partner Center, upload the new
`artifacts/media-launcher-edge-<version>.zip`, and resubmit.

## Submission checklist

The checklist below records what the first submission needed; it still applies
to every update.

- [ ] Upload `artifacts/media-launcher-edge-<version>.zip` in Partner Center.
- [ ] Visibility: Public; markets: all.
- [ ] Properties: Entertainment, marketing site as Website, GitHub issue
      tracker as Support.
- [ ] Privacy: use the single-purpose, permission, data-usage, and remote-code
      answers above.
- [ ] Store listing: description, 512×512 logo, tiles, three screenshots,
      search terms.
- [ ] Notes for certification: use the test steps above.
- [ ] Publish and wait for certification.

Edge Add-ons does not charge a registration fee. Store publishing is manual;
the release workflow only produces the package.
