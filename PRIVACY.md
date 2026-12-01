# Privacy Policy — Category Manager for YouTube

_Last updated: 2026-12-01_

## Short version

The extension collects nothing, sends nothing to any server of ours, and has no
analytics, no ads and no remote code. Everything it stores lives in your own
browser.

## What the extension stores

| data | where | why |
| --- | --- | --- |
| Categories and channel assignments | `chrome.storage.local` | the feature itself |
| The same categories, for syncing between your computers | `chrome.storage.sync` | so a category edited on one computer appears on another |
| Cached channel page data (avatars, recent upload titles, 15 minutes) | `chrome.storage.local` | avoids re-fetching pages you just looked at |
| Playback queue and filters | `chrome.storage.local` | remembering what you were playing and which filters are on |
| A few automatic snapshots of your categories | `chrome.storage.local` | recovery if a sync merge ever deletes something |

`chrome.storage.sync` is Chrome's own sync service. If you are signed into Chrome
with sync enabled, Chrome sends that data through Google's servers under your
account — the extension does not run any server, and the data never passes
through us. If Chrome sync is off, that data stays local.

## What the extension reads from the page

The extension runs only on `youtube.com` pages. It reads:

- channel names, handles and channel ids, to know what you are tagging;
- video titles, thumbnails, view counts, ages and watch progress, to build the
  category grid and to hide already-watched videos;
- the state of YouTube's own autoplay toggle, so a queue can play in order.

It never reads your password, payment details, messages, or any other site.

## What the extension does not do

- No data is sent to the author or to any third party.
- No analytics, telemetry or crash reporting.
- No remote code: every line that runs is inside the installed package.
- No advertising, and nothing is sold.

## Permissions and why they exist

| permission | use |
| --- | --- |
| `storage` | save categories locally and sync them through Chrome Sync |
| host access to `*://*.youtube.com/*` | inject the category UI and read the page as described above |

## Removing your data

Deleting the extension from `chrome://extensions` removes its local storage.
Synced data can be cleared at `chrome://settings/syncSetup` or by deleting the
extension and choosing to remove its synced data.

## Contact

Open an issue on the project's GitHub repository.
