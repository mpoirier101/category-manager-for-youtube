# Changelog

Notable changes, newest first. Versions follow the extension's manifest version.

## 2.7.1

- Upcoming premieres: YouTube lists them with "Premieres DD/MM/YYYY, HH:MM" and
  no view count, which the scraper read as publishedAt 0. The date is now parsed
  (day-first, month-first when the first field cannot be a month), the video is
  flagged upcoming, and its card shows "Premieres 25 Dec 2026".
- Upcoming premieres sort last in both directions while visible.
- New filter, **Hide "Notify me" videos** (off by default): hides upcoming
  premieres on YouTube's own cards ("Upcoming" badge / "Notify me" button) and in
  category grids, via the scraped flag.

## 2.7.0

- Rename a category: an inline pencil on hover in the sidebar; Enter saves,
  Escape cancels, names already in use are refused. The store listing already
  claimed this existed.
- Sort button in the category header, between Play all and Refresh: reorders the
  current list newest-first / oldest-first without refetching; Play all queues
  that order.
- Play all on a channel's Videos tab, right of the Latest / Popular / Oldest
  chips: queues the videos currently shown, in the order the chip puts them.
- Editable upload window: "Days of uploads" in the popup (1-365, default 30).
- Changelog link in the popup footer beside Report a bug and Source.

## 2.6.8

- Filtered cards, Shorts and sections are now hidden by a CSS rule keyed on their
  data attribute instead of an inline display:none. The attribute is the single
  source of truth, and YouTube's own inline display on recycled renderers is
  never touched, so restoring a filter puts back exactly what YouTube had.
  The observer only watches childList, so these attribute writes never fed back
  into it; hiding only in CSS removes the inline style writes entirely.

## 2.6.7

- Performance: every page mutation used to start a full pass - hundreds per
  minute on a watch page - and each pass read layout for every card. Passes are
  now coalesced (at most one every 250ms), per-card lookups are cached, cards
  whose video and chip are unchanged are skipped, and the whole-page section and
  Shorts passes run at most once a second. On the subscriptions feed a 15s idle
  window went from 137 passes (~30s of work) to 4 (~0.2s).

## 2.6.6

- **Hide live chat**: new filter in the popup. On a live stream it hides the chat
  panel, and in fullscreen it collapses the column the chat used - the video
  then fills the screen instead of leaving a black gap on the right. On by
  default.

## 2.6.5

- Searching while a category view is open closes the view: the search results
  now take the full width instead of being squeezed into a narrow strip beside
  the grid. The view also gets out of the way on watch and Shorts pages.
- Arriving at a category from a search page leaves the masthead in chip-bar
  mode: the frosted background now stops at the masthead, so the top of the
  grid (title, Play all, Refresh) is no longer hidden behind a translucent band.

## 2.6.4

- The category view no longer covers YouTube's own overlays: the notification
  dropdown and the search suggestions now open above the grid.
- The queue stays out of the picture in fullscreen. YouTube fullscreens the whole
  document, so the panel painted over the video on every transition; it is hidden
  while fullscreen is active and returns on exit.

## 2.6.3

- **Import** in the popup: reads a backup file and merges it in, which is how
  data moves onto an install with a different extension ID.
- Published unlisted on the Chrome Web Store. The store rejects a manifest
  `key`, so the store build carries none and has its own ID; migration is
  Backup then Import.
- Manifest description trimmed to 100 characters (the store limit is 132).

## 2.6.2

- Bug-report and source links at the bottom of the popup.
- Documented that the extension is desktop Chrome only.

## 2.6.1

- Renamed to **Category Manager for YouTube** (trademark-safe store form).
- Dropped the `identity` / `identity.email` permissions: the popup now reports
  the number of synced records instead of the Chrome account, so the extension
  asks for less at install time.
- Repository scaffolding: `.gitignore`, MIT license, privacy policy, changelog.

## 2.6.0

- Fixed a reload loop when a category was opened from a page where the feed was
  not ready: a category activated at page load now renders in place, and the
  activation never navigates to the URL it is already on.

## 2.5.9

- "All channels (feed)" always means the Subscriptions feed: from a channel page
  or a video it navigates there, and on the feed itself it refreshes the feed.

## 2.5.8

- **+ Tag / ★ n button on every channel page**, beside Subscribe, on all tabs
  (Home, Videos, Shorts, Playlists) - channels without a Home tab can be tagged
  without playing a video.

## 2.5.7

- The category picker closes as soon as a category is ticked or unticked.

## 2.5.6

- A channel tagged by `@handle` is upgraded to its permanent `UC…` id in the
  background, so one channel is never stored under two keys.
- Duplicate channel entries are merged on load **and written back**, instead of
  reappearing on every visit.

## 2.5.5

- The resolved channel id was being written to a detached object; it now lands on
  the live entry.

## 2.5.4

- Sync matches channels by identity (id, then handle) and the newest change wins,
  so untagging a channel is no longer undone by a stale record from the other
  computer.

## 2.5.3

- **Hide Shorts** filter, on by default.

## 2.5.2

- Channels stored twice (handle-keyed and id-keyed) are collapsed into one, which
  fixed cards showing "+ Tag" inside a category they belonged to.

## 2.5.0

- Toolbar popup with the feed filters (watched, members-only, sections), sync
  status, "Sync now" and a backup download.
- Sidebar backup panel and its merge/replace UI removed; sync became the primary
  way to move data.

## 2.4.0

- Cross-computer sync through `chrome.storage.sync`, with record-level merge,
  tombstones for deletions and a guard against mass deletions.

## 2.3.x

- Stale extension record after an ID change documented (`Secure Preferences`).
- Sidebar section only ever injected into YouTube's guide.
- "All channels (feed)" navigates from a video page.
- Watched videos (>10%) hidden in feeds and grids; "Members only" badges.

## 2.2.0

- YouTube retired the Atom feed (`feeds/videos.xml` returned 404); uploads are
  read from the channel's `/videos` page instead, which also brought duration
  badges.

## 2.1.0

- In-place category navigation, `+ Tag` chips beside channel names, category
  grid with avatars and relative dates.

## 2.0.0

- Categories, tagging, and the local playback queue.
