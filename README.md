# Category Manager for YouTube

[![Available on the Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install-blue?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/category-manager-for-youtube/mpaoaicfpiebinjlekkmoanngpkioofa)

A Manifest V3 Chrome extension that groups YouTube channels into categories,
lists their recent uploads, and plays a whole category as a queue inside
YouTube's own watch page - plus filters for watched videos, members-only videos,
Shorts and the "Latest" / "Most relevant" sections.

Not affiliated with, endorsed by, or sponsored by YouTube or Google.

## Install

**Desktop Chrome only** - this is a browser extension. It does not work in the
YouTube mobile app, and mobile Chrome cannot install extensions at all.

**From the Chrome Web Store:** [install the extension](https://chromewebstore.google.com/detail/category-manager-for-youtube/mpaoaicfpiebinjlekkmoanngpkioofa) and click
*Add to Chrome*.

**From source:**

1. Open `chrome://extensions/` and enable **Developer mode** (top right).
2. Click **Load unpacked** and select this folder.
3. Open `https://www.youtube.com` and refresh the page once.

After editing any file, press the reload icon on the extension card and refresh
the YouTube tab.

## What it does

### Categories
- **Create:** click **+** next to *Categories* in the left sidebar. The sidebar
  must be expanded (the menu button) for the section to be visible.
- **On a channel page:** the **+ Tag** button sits beside Subscribe on every tab
  (Home, Videos, Shorts, Playlists) - so a channel can be tagged without playing
  one of its videos, and without needing a Home tab to exist.
- **Add a channel:** click the **+ Tag** chip next to the channel name on any
  video card (feed, channel page, search, or the watch page's right column), or
  the **+ Tag** button that sits right of Subscribe on a video page. Both turn
  into a star with the count once tagged. A channel can belong to several
  categories.
- The picker closes as soon as you tick or untick a category, so the feed is
  never left covered. Tagging a channel into two categories means opening it
  twice - one click per choice.
- **Remove from a category:** open a category and click the **★ n** chip on any
  of its cards, then untick that category - the grid updates immediately.
- **Remove:** untick the category in that same popover.
- **Rename a category:** hover it in the sidebar and click the pencil (**?**), type
  the new name, then Enter (Escape cancels). A name already in use is refused.
- **Delete a category:** hover it in the sidebar and click ---.
- **Order:** the sidebar and the picker always list categories A->Z
  (case-insensitive); *All channels (feed)* stays pinned at the top.

### Browsing a category
**All channels (feed)** always means the Subscriptions feed: from a category view
it clears the filter, from a channel page or a video it navigates there, and when
you are already on it, clicking it refreshes the feed. (The home feed is often
hidden or redirected by other extensions, so Subscriptions is the destination.)

Clicking a category shows a grid of recent uploads from every channel in it,
sorted newest first. Cards follow YouTube's own layout: thumbnail, two-line
title, then the channel's avatar, its name, the view count and the publish time.

**Only the last 30 days are shown** by default. The number is editable in the
popup (**Days of uploads**, 1-365). If nothing in a category was published in
that window, the view says so and Play all is disabled - it queues the same
list you are looking at.

**Premieres:** a scheduled premiere shows **Premieres 25 Dec 2026** instead of a
view count and age; its date is read from YouTube's "Premieres DD/MM/YYYY, HH:MM"
text. They sort last in both directions while the filter is off.

**Sort:** the category header has a sort button between **Play all** and
**Refresh**. It sorts the current list between newest first (?) and oldest
first (?) without refetching; **Play all** queues that same order.

Four big thumbnails across, filling the window - the same density as YouTube's
own subscription grid on a 1080p or 4K screen. Narrower windows drop to three
columns (below ~1240 px of panel width) and then two (below ~900 px) rather than
shrinking the thumbnails.

**Hide watched.** Videos you have watched more than 10% of are hidden by
default, and the ones you have not are drawn with YouTube's red resume line so
the progress is visible. Switch the filter in the toolbar popup; the category
header reports how many were hidden. The same rule applies to YouTube's own feeds: cards watched past 10% are
hidden there too, using the red line YouTube draws.

### Channel Videos tab
On a channel's **Videos** tab a **? Play all** button sits right of the
*Latest / Popular / Oldest* chips. It queues the videos currently shown, in the
order the selected chip puts them - what you see is what plays.

### Filters (toolbar popup)

Clicking the extension icon opens a small popup with six feed filters. They
apply everywhere YouTube renders video cards - the Subscriptions feed, Home,
channel pages, search results - and to the category grids:

- **Hide watched videos** - hides anything watched past 10% (the red resume
  line) in every feed and in the category grids.
- **Hide "Members only"** - hides videos behind a channel membership, detected
  from YouTube's own badge.
- **Hide Shorts** - removes the Shorts shelf from feeds and any standalone Shorts
  card. On by default. Category grids never include Shorts either way.
- **Hide live chat** - on a live stream, hides the chat panel; in fullscreen the
  column it used is collapsed so the video fills the screen instead of leaving a
  black gap on the right. On by default.
- **Hide "Notify me" videos** - hides scheduled premieres, both on YouTube's own
  cards (the "Upcoming" badge / "Notify me" button) and in category grids. Off by
  default.
- **Hide "Latest" / "Most relevant"** - removes those section headers from the
  Subscriptions feed entirely.

Toggling one takes effect in the open tab immediately; no reload. The same popup
holds **Days of uploads** (how far back a category looks, default 30), shows how
many records are synced, and has **Sync now**, **Backup**, **Import**, and links
to *Report a bug*, the *Changelog* and the source.

### Backup

Sync is the normal way data moves between computers. The popup's **Backup**
button downloads a self-describing JSON file with every category and channel
assignment - a snapshot worth keeping on a NAS or anywhere else. **Import** reads
one back and merges it in, which is how data moves onto an install with a
different extension ID (a store install has one).

The merge/replace import UI was removed once sync proved reliable; the merge
helpers stay in the code as a safety net. If restoring from a file ever becomes
necessary, ask and the import UI can be rebuilt in the popup in a few minutes.

### Syncing between computers (opt-in)

Sync uses `chrome.storage.sync`, but Chrome ties that storage to the
extension's **ID**, and an unpacked extension takes its ID from its folder path -
so two machines loading this folder are two different extensions and share
nothing. That is why sync cannot work out of the box.

The key is in `manifest.json`, so every copy of this folder has the same ID
(recorded in `sync-key.txt`). Note that Chrome derives the ID from the key by
hashing it - the ID never equals the key string. Verify the ID on each computer
at `chrome://extensions`; if the two match, they share one sync bucket.

Changing the key changes the ID, and a new ID starts with empty local storage,
so after switching keys import your backup once.

The toolbar popup shows the sync state and has a **Sync now** button, which
pulls the other computer's changes immediately instead of waiting.

After updating the extension, a YouTube tab that was already open keeps the old
copy of the extension running: every sync call then fails with "Extension context
invalidated". The panel says **"reload this page to reconnect"** and the button
turns into **Reload page**. Refreshing the tab fixes it - reloading the extension
alone does not, because the page keeps its old script.

Categories and channel assignments travel through **Chrome Sync**
(`chrome.storage.sync`), so every computer signed into the same Chrome profile
shows the same categories.

- One storage item per category and per channel; records are **merged**, never
  blindly replaced. Newer edits win, and data created before sync existed is
  merged by unioning memberships so nothing is lost on the first sync.
- A category with the same name created on both computers is merged into one
  instead of appearing twice.
- Deleting a category or untagging a channel propagates, and is not undone by the
  other computer (deletions are remembered for 30 days).
- The dot in the Categories header shows the state: green synced, blue syncing,
  amber Chrome Sync unavailable, red on error. Hover it for details.
- Both computers must show the **same extension ID** (chrome://extensions) and be
  signed into the **same Chrome profile** with sync enabled. A green dot alone
  does not prove otherwise - `chrome.storage.sync` keeps working locally with
  sync switched off, so check that Chrome itself syncs.
- Needs Chrome Sync enabled (Settings > You and Google > Sync), with
  **Extensions** included in the synced items. Chromium builds without Google's
  API keys have no sync; the dot stays amber and everything works locally.
- Deletions are only ever published when you delete a category yourself, and a
  merge that would remove a large share of the local data is refused (the dot
  turns red, nothing is deleted, and a snapshot is kept).
- Limits: 100 KB total and 512 items in Chrome Sync. Roughly 150 bytes per
  channel, so some 400 channels fit before the item limit matters.

Cached upload lists, avatars and the "fetched 15 minutes ago" timestamps stay
local - they are re-fetched on each computer instead of travelling.

### Queue placement

The queue sits at the top of YouTube's right column. When the window is too
narrow for that column (roughly below 1000 px), it floats over the top-right of
the player so the controls stay reachable instead of scrolling away below the
video.

### Play all
The **--- Play all** button builds a queue from those videos, opens the first one,
and shows the queue in the watch page's right-hand column - above "Up next".
Playback advances automatically when a video ends.

- **It behaves like a YouTube playlist.** The next video loads inside the player
  without reloading the page, so playback, the page around it and the queue
  panel all stay put.
- **--- / ---** in the panel move to the previous / next queued video, and so do
  YouTube's own playlist shortcuts **Shift+P** and **Shift+N** while the queue is
  up. Both are disabled at the ends of the queue.
- **Stop** ends the queue, restores your normal YouTube autoplay setting, and takes you back to the Subscriptions feed. When a queue simply runs out, you stay on the last video.
- Clicking any row jumps to that video; the queue continues from there.
- Opening a video that is *not* in the queue leaves it untouched, so the
  extension never hijacks your browsing.
- YouTube's own autoplay is switched off while a queue is active so it cannot
  compete for the transition, then switched back on when you stop.
- If YouTube's autoplay still manages to start a different video right after a
  transition, the queue pulls playback back to the queued video instead of
  dropping the queue.

## Tests

`.ytcm-test` holds the harness: a small CDP driver that runs a real Chrome with
the unpacked extension. Each suite seeds the data it needs, so nothing depends on
which videos YouTube shows that day.

The feed-dependent suites need a **signed-in** Chrome profile: the harness opens
its own scratch profile at `.ytcm-test/profile`, and you sign in there once.
`profile/` is git-ignored, along with test screenshots, so nothing personal is
ever committed.

```
node .ytcm-test/launch.mjs      # starts the scratch browser + extension
node .ytcm-test/run-all.mjs     # every suite, with a summary
node .ytcm-test/run-all.mjs queue    # only suites whose name matches
```

Set `YTCM_CHROME` if Chrome is not in its default location.

## How it works

| File | Role |
|---|---|
| `manifest.json` | Manifest V3; loads the scripts into every YouTube page |
| `shared.js` | Data model, channel-id resolution, channel-page fetching, queue storage |
| `sync.js` | Category/channel sync between computers through Chrome Sync |
| `content.js` | Sidebar, card badges, category picker, category grid |
| `player.js` | Right-column queue and automatic advance |
| `popup.html`, `popup.js` | Toolbar popup: the five filters, sync status, backup, import |
| `styles.css` | All styling, using YouTube's own theme variables |

**Where the videos come from.** Each channel's videos tab
(`/channel/UC.../videos`) is read and its embedded data parsed, giving the 30
newest regular uploads with title, view count, age and duration. No API key, no
OAuth, no quota; the content script runs on `youtube.com`, so the request is
same-origin.

This replaced YouTube's public Atom feed (`feeds/videos.xml`), which the site
retired in November 2026 and now answers with 404.

**Channel identity.** The feed requires the `UC...` channel id, so the extension
resolves and caches one per channel: from the `channelId` meta tag on video
pages, otherwise by reading the channel page, otherwise by a channel-filtered
search. Ids are stored, so this happens once.

**Why not a YouTube playlist?** `watch_videos?video_ids=...` creates a genuine
temporary playlist, but it is hard-capped at 50 videos, cannot be edited, and
disappears on reload. A locally stored queue has no cap, survives navigation,
and lets the panel live in the sidebar you asked for.

**Storage.** Everything lives in `chrome.storage.local`:

- `ytcm_data_v2` - categories and channels (migrated automatically from the old
  `ytcm_channel_data_v1` key)
- `ytcm_queue_v1` - the active playback queue

## Known limits

- **30 videos per channel.** That is what the channel's videos tab returns. This
  also bounds the 30-day window: a channel posting more than ~30 videos a month
  cannot be fully covered.
- **Channel id resolution needs one extra page fetch** the first time a channel
  is used; later runs read the cached id.
- **Dates are relative.** The channel page gives "3 wk ago" rather than a
  timestamp, so the 30-day cut-off is computed from that wording, and the cards
  show the same relative age.
- **Avatars** come from the same channel page and are cached for a week. If it
  cannot be read, the card shows the channel's initial in a coloured circle.
- **Four columns is the maximum.** On very wide displays the thumbnails get
  larger instead of more numerous; at a true 3840 px window they are ~870 px
  wide. Lower the `repeat(4, ...)` to 3, or cap the panel with a `max-width`, if
  that is too large.
- **Shorts are hidden.** They are dropped from category grids and from Play all
  queues, matching how you hide them on YouTube itself. When a category has
  nothing else, the empty state says how many Shorts were hidden.
- **The + Tag chip lives next to the channel name, not on the thumbnail.**
  YouTube starts its inline hover preview about a quarter second after the
  pointer reaches a thumbnail, and that preview is drawn above the page - a chip
  on the thumbnail would be hidden and unclickable almost immediately.
- **Cards that show no channel name get no chip** - a channel's own `/videos`
  page, and the related-video list on the watch page, which renders the channel
  as plain text rather than a link.
- Selectors track YouTube's current markup. A YouTube redesign can break the
  right-column panel or the card chip; the fix is normally a selector update
  in `content.js`.

## Bugs and ideas

Bugs, questions and feature requests:
https://github.com/mpoirier101/category-manager-for-youtube/issues

The same link is at the bottom of the toolbar popup.

## Privacy

See [PRIVACY.md](PRIVACY.md). Short version: no data leaves your browser except
through Chrome's own sync, when you have it enabled. No analytics, no remote
code, no ads.

## Credits

Built with the help of an AI coding assistant (DeepSeek Harness).

## License

[MIT](LICENSE) (c) 2026 Michel Poirier.

## Troubleshooting

- **No Categories section in the sidebar** - the guide is collapsed, or YouTube
  re-rendered it during an in-app navigation (Stop returning you to
  Subscriptions, for example); expand the guide and the section re-appears within
  a second. Watch pages start with the guide collapsed, so click the menu button
  once there. The section is only ever placed inside the guide - if the guide is
  not on screen, the section is not created rather than being dropped into the
  page.
- **Untagging a channel comes back after "Sync now"** - the other computer still
  advertised the old tag under a different key (handle instead of UC id). From
  2.5.4 channels are matched by identity when merging, and the newest change
  wins instead of unioning tags, so an untag sticks.
- **A channel shows "+ Tag" in a category it is obviously in** - the channel
  was stored twice, once tagged by handle and once keyed by its resolved id. From
  2.5.2 the two are merged on load (id first, then handle, then name), keeping the
  tag. Nothing to do: opening the page heals it.
- **Do I keep my data if I install from the store?** The store assigns its own
  extension ID, so the store build starts empty. Back up from the unpacked
  install, install the store version, then **Import** the file - categories and
  channels merge in and sync onward from the new identity.
- **Which identity is stored for a channel?** The permanent `UC...` channel id,
  whenever it can be obtained. Tagging uses the `@handle` (or the name) only
  because that is all a feed card exposes; the id is resolved in the background
  right after tagging and the entry is re-keyed to it, so one channel is never
  stored twice.
- **The extension disappears after every Chrome restart** (“Load unpacked”
  needed again each morning) - the profile holds a stale record for this
  extension, typically after its ID changed (a `key` was added or replaced).
  Close Chrome, back up `Default\Preferences` and `Default\Secure Preferences`,
  delete **Secure Preferences**, start Chrome and load the folder once more. It
  then persists. Bookmarks, history and passwords are kept; a few protected
  preferences may reset.
- **No + Tag chip on a collaboration video** - when a video lists two or more
  source channels, a chip could only guess which one to tag, so none is shown.
  Tag those channels from their channel page (the button beside Subscribe).
- **No + Tag chip on a card** - that card has no channel link to sit next to
  (see *Known limits*). Tag the channel from its video page instead.
- **A channel shows "could not load"** - its id could not be resolved, usually a
  handle change. Re-tag the channel from a video page, which captures the id
  directly.
- **Queue panel missing on the watch page** - reload the extension card, then
  refresh the YouTube tab. The queue normally sits above "Up next" in the right
  column; if that column is hidden or unusable (another extension, a collapsed
  layout), the queue takes its place as a fixed-width column beside the player,
  so the layout stays two-column: video on the left, list on the right.
- **Queue does not advance** - check `chrome://extensions` for errors, and make
  sure the video page was loaded after the queue was created. The queue is
  ignored on videos that are not part of it.
