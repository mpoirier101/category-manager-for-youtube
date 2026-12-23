/**
 * Toolbar popup: the three feed filters plus the two things that need to be
 * reachable without opening the sidebar (sync, backup).
 *
 * Kept deliberately small - it opens on every icon click, so nothing here
 * touches the page; the content script reacts to the stored flags itself.
 */

const FILTERS_KEY = "ytcm_filters_v1";
const SETTINGS_KEY = "ytcm_settings_v1";
const DEFAULT_DAYS = 30;
const MAX_DAYS = 365;
const LEGACY_WATCHED_KEY = "ytcm_hide_watched";
const DATA_KEY = "ytcm_data_v2";
const PREFIX = "ytcm1:";

  const DEFAULTS = {
    hideWatched: true,
    hideMembersOnly: false,
    hideShorts: true,
    hideSections: false,
    hideLiveChat: true,
    hideUpcoming: false,
  };

const dot = document.getElementById("dot");
const status = document.getElementById("status");
  const boxes = {
    hideWatched: document.getElementById("f-watched"),
    hideMembersOnly: document.getElementById("f-members"),
    hideShorts: document.getElementById("f-shorts"),
    hideSections: document.getElementById("f-sections"),
    hideLiveChat: document.getElementById("f-chat"),
    hideUpcoming: document.getElementById("f-upcoming"),
  };

function say(text) {
  status.textContent = text;
}

async function readFilters() {
  const stored = await chrome.storage.local.get([FILTERS_KEY, LEGACY_WATCHED_KEY]);
  const filters = { ...DEFAULTS, ...(stored[FILTERS_KEY] || {}) };
  // carry over the old single flag
  if (!stored[FILTERS_KEY] && typeof stored[LEGACY_WATCHED_KEY] === "boolean") {
    filters.hideWatched = stored[LEGACY_WATCHED_KEY];
  }
  return filters;
}

async function writeFilters(filters) {
  await chrome.storage.local.set({ [FILTERS_KEY]: filters });
}

function paint(filters) {
  Object.entries(boxes).forEach(([key, box]) => {
    if (box) box.checked = Boolean(filters[key]);
  });
}

async function refreshSync() {
  try {
    const all = await chrome.storage.sync.get(null);
    const records = Object.keys(all || {}).filter((k) => k.startsWith(PREFIX)).length;
    let bytes = 0;
    try {
      bytes = await chrome.storage.sync.getBytesInUse(null);
    } catch (error) {
      bytes = 0;
    }

    const kb = bytes ? Math.max(1, Math.round(bytes / 1024)) : 0;
    dot.dataset.state = records > 0 ? "synced" : "idle";
    dot.title = "Categories sync through Chrome Sync";
    say(records + " synced records" + (kb ? " · " + kb + " KB" : ""));
  } catch (error) {
    dot.dataset.state = "error";
    say("Sync unavailable: " + (error.message || error));
  }
}

async function init() {
  paint(await readFilters());

  const daysInput = document.getElementById("days");
  if (daysInput) {
    const stored = await chrome.storage.local.get(SETTINGS_KEY);
    const days = (stored[SETTINGS_KEY] && stored[SETTINGS_KEY].days) || DEFAULT_DAYS;
    daysInput.value = String(days);
    daysInput.addEventListener("change", async () => {
      const wanted = Math.min(MAX_DAYS, Math.max(1, Math.round(Number(daysInput.value) || DEFAULT_DAYS)));
      daysInput.value = String(wanted);
      const current = await chrome.storage.local.get(SETTINGS_KEY);
      await chrome.storage.local.set({
        [SETTINGS_KEY]: { ...(current[SETTINGS_KEY] || {}), days: wanted },
      });
      say("Saved. Categories will look back " + wanted + " days.");
    });
  }

  Object.entries(boxes).forEach(([key, box]) => {
    if (!box) return;
    box.addEventListener("change", async () => {
      const filters = await readFilters();
      filters[key] = box.checked;
      await writeFilters(filters);
      say("Saved. The change applies to open YouTube tabs.");
    });
  });

  document.getElementById("sync").addEventListener("click", async () => {
    say("Syncing…");
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id) throw new Error("no active tab");
      await chrome.tabs.sendMessage(tab.id, { type: "ytcm-sync-now" });
      await refreshSync();
      say("Sync requested from this tab.");
    } catch (error) {
      say("Open a YouTube tab to sync.");
    }
  });

  document.getElementById("backup").addEventListener("click", async () => {
    try {
      const stored = await chrome.storage.local.get(DATA_KEY);
      const data = stored[DATA_KEY] || { categories: [], channels: {} };
      const payload = {
        app: "yt-category-manager",
        version: 1,
        exportedAt: new Date().toISOString(),
        categories: data.categories || [],
        channels: data.channels || {},
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download =
        "ytcm-categories-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      say("Backup downloaded.");
    } catch (error) {
      say("Could not write the backup: " + (error.message || error));
    }
  });

  // Import exists for the one-time move to a store install, which gets its own
  // extension ID and therefore its own storage.
  const importFile = document.getElementById("import-file");
  document.getElementById("import").addEventListener("click", () => importFile.click());

  importFile.addEventListener("change", async () => {
    const file = importFile.files && importFile.files[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      await YTCM.load();
      const result = YTCM.mergeData(parsed);
      await YTCM.persist();
      await refreshSync();
      say(
        "Imported " +
          result.addedCategories +
          " new categories, " +
          result.addedChannels +
          " new channels."
      );
    } catch (error) {
      say("Could not import: " + (error.message || error));
    } finally {
      importFile.value = "";
    }
  });

  refreshSync();
}

init();
