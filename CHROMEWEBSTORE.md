# Chrome Web Store — Category Manager for YouTube

Single source of truth for the dashboard. Everything here is copy-paste ready.

**Last updated**: 2026-12-05
**Visibility**: Unlisted
**Store ID**: mpaoaicfpiebinjlekkmoanngpkioofa (assigned at upload; the unpacked install keeps dppgelikeampmdimhaoennccoijkncio)
**Status**: Published, unlisted (approved 2026-12-06)
**Store URL**: (pending approval)

## Item

| field | value |
| --- | --- |
| Name | Category Manager for YouTube |
| Short description | Group YouTube channels into categories, browse recent uploads, and play a category as a queue. Desktop Chrome. |
| Category | Functionality & UI (Make Chrome Yours) - the dashboard does not offer Productivity |
| Language | English (United States) |
| Publisher | Michel Poirier |
| Homepage URL | https://github.com/mpoirier101/category-manager-for-youtube |
| Support URL | https://github.com/mpoirier101/category-manager-for-youtube/issues |
| Privacy policy | https://github.com/mpoirier101/category-manager-for-youtube/blob/main/PRIVACY.md |

`manifest.description` is 100 characters (the limit is 132).
The package deliberately contains **no `key`** — the store rejects it.

## Publisher declarations

- **Trader status**: non-trader. Re-saving the declaration (even though the radio already showed it) is what removed the postal address from the public listing � a declaration that has never been "committed" still publishes the address.
- **Address**: not published while the account stays non-trader. If the item ever becomes commercial (paid, ads, a business), the declaration must change and the address becomes public again.
- **Payments profile**: separate from the listing; keeps a verified address but never publishes it.

## Detailed description

Group the channels you follow into categories, then open a category to see its
recent uploads in one grid - newest first.

DESKTOP CHROME ONLY

This is a browser extension for Chrome on a computer. It does not work in the
YouTube mobile app, and mobile browsers cannot install extensions.

WHAT IT DOES

- Categories in the sidebar: create, rename (inline), delete. A channel can
  belong to several categories, and the list is always A-Z.
- Tag from anywhere: a + Tag chip beside the channel name on any card, a + Tag button on a video page, and one beside Subscribe on every channel page - including channels with no Home tab.
- Play all: a category becomes a queue in the watch page's right-hand column.
  Videos advance in place, without reloading the page, with previous - next -
  Stop controls and YouTube's own Shift+P / Shift+N shortcuts.
- Recent uploads only: 30 days by default, editable (1-365) in the popup.
- Sort the category grid newest first or oldest first; Play all follows the
  order shown.
- Channel Videos tab: a Play all button beside Latest / Popular / Oldest plays
  what the tab is showing.
- Filters, from the toolbar popup: hide upcoming "Notify me" premieres, hide videos you have watched more than 10% of,
  hide members-only videos, hide Shorts, hide the "Latest" / "Most relevant"
  sections of the Subscriptions feed, and hide live chat - in fullscreen the
  video then fills the screen instead of leaving a gap for the chat.
- Sync between computers through Chrome Sync, so the same categories appear
  everywhere you sign in. A JSON backup is one click away in the popup.

PRIVACY

No analytics, no ads, no remote code. Categories and settings are stored in your
browser; if you enable Chrome Sync they travel through your own Google account.
Nothing is sent to the developer.

SUPPORT

Bug reports and feature requests:
https://github.com/mpoirier101/category-manager-for-youtube/issues

The same link is at the bottom of the toolbar popup.

ABOUT THIS BUILD

Developed with the help of AI (DeepSeek Harness).
Open source at https://github.com/mpoirier101/category-manager-for-youtube

NOT AFFILIATED

This extension is not affiliated with, endorsed by, or sponsored by YouTube or
Google.

## Test instructions (Reviewer access tab)

Max 500 characters. Current: 426.

```
No account or setup needed. Open https://www.youtube.com on desktop.
1. Expand the left sidebar: a "Categories" section appears above Home.
2. Click + to create a category.
3. On a video card, click the "+ Tag" chip by the channel name and tick it.
4. Click that category in the sidebar to list its uploads from the last 30 days.
5. Press "Play all" for a queue on the watch page. The popup has the filters, Backup and Import.
```

## Graphics

| asset | file | notes |
| --- | --- | --- |
| Store icon | `icon-128.png` | 128×128 |
| Screenshot 1 | `01-category-grid.png` | 1280×800, a category grid |
| Screenshot 2 | `03-queue.png` | 1280×800, the queue in the watch page |
| Screenshot 3 | `04-filters.png` | 1280×800, the toolbar popup |
| Screenshot 4 | `02-channel-tag.png` | 1280×800, tagging from a channel page |
| Small promo tile | `promo-440x280.png` | 440×280, optional |

Files live in `.ytcm-test/screens/store/` (git-ignored).

## Permissions justification

`manifest.json` requests `storage` and host access to `*://*.youtube.com/*`.

| permission | justification |
| --- | --- |
| `storage` | Save the categories, filters and queue locally, and sync the categories between the user's own computers through Chrome Sync. |
| Host `*://*.youtube.com/*` | Run only on YouTube: add the category sidebar and tag chips to the page, read the page to list a channel's recent uploads, and show the queue beside the video. |

**Single purpose**: Organise YouTube channels into categories, browse each
category's recent uploads, and play a category as a queue.

**Remote code**: no.

**Data collection**: none. Everything stays in the browser; only Chrome Sync
moves categories, under the user's own account.

## Store listing text — why it passes review

- Leads with function, not feeling.
- No implementation details (no mention of MutationObserver, storage APIs).
- Every permission has a specific, plain-English reason.
- The privacy policy matches the data-use disclosure: no collection, no
  transmission, sync only.

## Version history

| version | date | note |
| --- | --- | --- |
| 2.7.1 | 2026-12-23 | Upcoming premieres: dates parsed and shown, sorted last, optional Hide "Notify me" filter. |
| 2.7.0 | 2026-12-23 | Rename a category inline; sort the category grid; Play all on a channel Videos tab; editable day window; Changelog link in the popup. |
| 2.6.8 | 2026-12-19 | Filter hiding moved from inline style to CSS on the data attribute; YouTube inline display untouched. |
| 2.6.7 | 2026-12-19 | Performance: coalesced passes, cached per-card lookups, skipped unchanged cards. |
| 2.6.6 | 2026-12-14 | New Hide live chat filter; fullscreen chat column is collapsed so the player fills the screen. |
| 2.6.5 | 2026-12-14 | Search now closes the category view (no more squeezed results); the masthead glass is clipped so the grid header is visible when arriving from search. |
| 2.6.4 | 2026-12-09 | Layering: the category view no longer covers the notification dropdown or search suggestions; the queue is hidden in fullscreen. |
| 2.6.3 | 2026-12-05 | Import button in the popup; manifest description trimmed to 100 chars; `key` removed for store upload. |
| 2.6.2 | 2026-12-05 | Bug-report and source links in the popup; desktop-only note. |
| 2.6.1 | 2026-12-05 | Repository and license set up; `identity` permissions dropped. |

## Pre-publish checklist

- [x] `manifest_version: 3`
- [x] `manifest.description` ≤ 132 characters (100)
- [x] No `key` in the store package
- [x] Icons 16/32/48/128 exist at the right sizes
- [x] At least one screenshot at 1280×800 (four)
- [x] Privacy policy URL live and matching the disclosure
- [x] Support and homepage URLs set
- [x] Package excludes `.git/`, `.ytcm-test/`, zips and `categories.json`
- [x] Import path tested end to end before switching installs
