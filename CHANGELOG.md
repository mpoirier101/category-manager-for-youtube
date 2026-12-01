# Changelog

Notable changes, newest first. Versions follow the extension's manifest version.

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
