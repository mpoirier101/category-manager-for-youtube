"use strict";

/**
 * YouTube Category Manager — shared core.
 *
 * Loaded before content.js and player.js (all three share one isolated world),
 * so `YTCM` is available as a global to the other scripts.
 *
 * Responsibilities:
 *   - the persisted data model (categories + channels)
 *   - resolving a channel to its UC... id
 *   - fetching a channel's recent uploads from YouTube's public Atom feed
 *   - the playback queue stored in chrome.storage.local
 */
var YTCM = (function () {
  const STORAGE_KEY = "ytcm_data_v2";
  const LEGACY_KEY = "ytcm_channel_data_v1";
  const QUEUE_KEY = "ytcm_queue_v1";
  const SETTINGS_KEY = "ytcm_settings_v1";

  const CHANNEL_ID_RE = /^UC[\w-]{22}$/;
  const CACHE_TTL_MS = 15 * 60 * 1000;
  const AVATAR_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const DEFAULT_WINDOW_DAYS = 30;
  const MAX_WINDOW_DAYS = 365;
  const CONCURRENCY = 4;

  // How far back a category looks, in days. Editable in the popup and stored
  // with the other local settings.
  let windowDays = DEFAULT_WINDOW_DAYS;

  function clampWindowDays(value) {
    const number = Math.round(Number(value));
    if (!Number.isFinite(number) || number < 1) return DEFAULT_WINDOW_DAYS;
    return Math.min(MAX_WINDOW_DAYS, number);
  }

  function getWindowDays() {
    return windowDays;
  }

  function setWindowDays(value) {
    windowDays = clampWindowDays(value);
    return windowDays;
  }

  async function loadSettings() {
    try {
      const stored = await chrome.storage.local.get(SETTINGS_KEY);
      const days = stored[SETTINGS_KEY] && stored[SETTINGS_KEY].days;
      setWindowDays(days);
    } catch (error) {
      setWindowDays(DEFAULT_WINDOW_DAYS);
    }
    return windowDays;
  }

  const state = { categories: [], channels: {} };
  const changeListeners = new Set();
  const feedCache = new Map(); // "id:UC..." -> { videos, at }
  const idResolvers = new Map(); // channelKey -> Promise<string|null>

  function warn(...args) {
    console.warn("[YTCM]", ...args);
  }

  // -------------------------------------------------------------------------
  // Identity helpers
  // -------------------------------------------------------------------------
  function uid(prefix) {
    return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function isChannelId(value) {
    return typeof value === "string" && CHANNEL_ID_RE.test(value);
  }

  function normalizeName(value) {
    return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  function normalizeHandle(value) {
    if (!value) return null;
    const cleaned = String(value)
      .trim()
      .replace(/^https?:\/\/(www\.)?youtube\.com/i, "")
      .replace(/[?#].*$/, "")
      .replace(/\/+$/, "")
      .replace(/^\/+/, "")
      .replace(/^@/, "");
    if (!cleaned || cleaned.includes("/")) return null;
    return /^[\w.-]+$/.test(cleaned) ? "@" + cleaned : null;
  }

  function channelKey(entry) {
    if (entry && isChannelId(entry.id)) return "id:" + entry.id;
    if (entry && entry.handle) {
      return "handle:" + entry.handle.replace(/^@/, "").toLowerCase();
    }
    return "name:" + normalizeName(entry && entry.name);
  }

  /**
   * Rebuild the channel map under canonical keys.
   *
   * The same channel can be stored twice: once tagged from a handle (no id yet)
   * and once keyed by its resolved UC id. Keys differ, so a key-based merge
   * never sees them together - which made a tagged channel look untagged
   * ("+ Tag") on its own cards. Merge by identity instead: id first, then
   * handle, and by name only when neither has an id or a handle.
   */
  function reindex() {
    const entries = Object.values(state.channels || {}).filter(
      (channel) => channel && (channel.name || channel.id || channel.handle)
    );

    const byId = new Map();
    const byHandle = new Map();
    const byName = new Map();
    const survivors = new Set();

    const handleOf = (channel) =>
      channel.handle ? String(channel.handle).replace(/^@/, "").toLowerCase() : null;
    const nameOf = (channel) => (channel.name ? normalizeName(channel.name) : null);

    const mergeInto = (target, source) => {
      // Newest wins; equal (or missing) timestamps mean pre-sync data, where a
      // union is the safe merge. Without this, a stale duplicate copy could
      // re-add a tag the user had just removed.
      const targetAt = Number(target.updatedAt) || 0;
      const sourceAt = Number(source.updatedAt) || 0;
      if (sourceAt > targetAt) {
        target.categoryIds = (source.categoryIds || []).slice();
      } else if (sourceAt === targetAt) {
        target.categoryIds = Array.from(
          new Set([...(target.categoryIds || []), ...(source.categoryIds || [])])
        );
      }
      if (!target.name && source.name) target.name = source.name;
      if (!target.id && source.id) target.id = source.id;
      if (!target.handle && source.handle) target.handle = source.handle;
      if ((source.fetchedAt || 0) > (target.fetchedAt || 0)) {
        target.fetchedAt = source.fetchedAt;
      }
      if (sourceAt > targetAt) {
        target.updatedAt = sourceAt;
      }
      if (!target.avatar && source.avatar) {
        target.avatar = source.avatar;
        target.avatarAt = source.avatarAt;
      }
    };

    for (const channel of entries) {
      channel.categoryIds = Array.isArray(channel.categoryIds) ? channel.categoryIds : [];

      const id = isChannelId(channel.id) ? channel.id : null;
      const handle = handleOf(channel);
      const name = nameOf(channel);

      let target = (id && byId.get(id)) || (handle && byHandle.get(handle)) || null;
      // Names are only trustworthy when there is nothing better to match on.
      if (!target && !id && !handle && name) target = byName.get(name) || null;

      if (!target) {
        target = channel;
      } else if (target !== channel) {
        mergeInto(target, channel);
      }
      survivors.add(target);

      const targetId = isChannelId(target.id) ? target.id : null;
      const targetHandle = handleOf(target);
      const targetName = nameOf(target);
      if (targetId) byId.set(targetId, target);
      if (targetHandle) byHandle.set(targetHandle, target);
      if (targetName && !byName.has(targetName)) byName.set(targetName, target);
    }

    const next = {};
    for (const channel of survivors) next[channelKey(channel)] = channel;
    state.channels = next;
  }

  function findChannel(selector) {
    if (!selector) return null;
    const wantedId = isChannelId(selector.id) ? selector.id : null;
    const wantedHandle = normalizeHandle(selector.handle);
    const wantedName = normalizeName(selector.name);

    const entries = Object.values(state.channels);
    if (wantedId) {
      const byId = entries.find((channel) => channel.id === wantedId);
      if (byId) return byId;
    }
    if (wantedHandle) {
      const byHandle = entries.find(
        (channel) =>
          channel.handle && channel.handle.toLowerCase() === wantedHandle.toLowerCase()
      );
      if (byHandle) return byHandle;
    }
    if (wantedName) {
      const byName = entries.find(
        (channel) => normalizeName(channel.name) === wantedName
      );
      if (byName) return byName;
    }
    return null;
  }

  /** Find or create the stored channel for a selector and return it. */
  function upsertChannel(selector) {
    let channel = findChannel(selector);
    if (!channel) {
      channel = {
        id: isChannelId(selector.id) ? selector.id : null,
        handle: normalizeHandle(selector.handle),
        name: (selector.name || "").trim(),
        categoryIds: [],
        fetchedAt: 0,
        updatedAt: Date.now(),
      };
      state.channels[channelKey(channel)] = channel;
    } else {
      let touched = false;
      if (!channel.id && isChannelId(selector.id)) {
        channel.id = selector.id;
        touched = true;
      }
      if (!channel.handle && selector.handle) {
        channel.handle = normalizeHandle(selector.handle);
        touched = true;
      }
      if (!channel.name && selector.name) {
        channel.name = selector.name.trim();
        touched = true;
      }
      if (touched) channel.updatedAt = Date.now();
    }
    reindex();
    return channel;
  }

  // -------------------------------------------------------------------------
  // Categories
  // -------------------------------------------------------------------------
  function findCategory(categoryId) {
    return state.categories.find((category) => category.id === categoryId) || null;
  }

  function createCategory(name) {
    const clean = String(name || "").trim();
    if (!clean) return null;
    const duplicate = state.categories.find(
      (category) => category.name.toLowerCase() === clean.toLowerCase()
    );
    if (duplicate) return duplicate;
    const at = Date.now();
    const category = {
      id: uid("cat_"),
      name: clean,
      createdAt: at,
      updatedAt: at,
    };
    state.categories.push(category);
    return category;
  }

  function renameCategory(categoryId, name) {
    const clean = String(name || "").trim();
    if (!clean) return null;
    const category = findCategory(categoryId);
    if (!category) return null;
    const clash = state.categories.find(
      (other) =>
        other.id !== categoryId && other.name.toLowerCase() === clean.toLowerCase()
    );
    if (clash) return null;
    if (category.name === clean) return category;
    category.name = clean;
    category.updatedAt = Date.now();
    return category;
  }

  function deleteCategory(categoryId) {
    state.categories = state.categories.filter(
      (category) => category.id !== categoryId
    );
    Object.values(state.channels).forEach((channel) => {
      channel.categoryIds = (channel.categoryIds || []).filter(
        (id) => id !== categoryId
      );
    });
    reindex();
  }

  function setChannelCategory(channel, categoryId, assigned) {
    if (!channel) return;
    const ids = new Set(channel.categoryIds || []);
    if (assigned) ids.add(categoryId);
    else ids.delete(categoryId);
    channel.categoryIds = Array.from(ids);
    channel.updatedAt = Date.now();
  }

  function categoryChannels(categoryId) {
    return Object.values(state.channels).filter((channel) =>
      (channel.categoryIds || []).includes(categoryId)
    );
  }

  // -------------------------------------------------------------------------
  // Backup: export and non-destructive merge
  // -------------------------------------------------------------------------
  /** The object written to a backup file, and what an import accepts. */
  function buildBackup() {
    return {
      app: "yt-category-manager",
      version: 1,
      exportedAt: new Date().toISOString(),
      categories: JSON.parse(JSON.stringify(state.categories || [])),
      channels: JSON.parse(JSON.stringify(state.channels || {})),
    };
  }

  /**
   * Merge a backup into the current data. Never deletes: categories are matched
   * by id, then by name (case-insensitive), and channel memberships are unioned.
   * Returns what changed so the UI can report it.
   */
  function mergeData(incoming) {
    if (!incoming || !Array.isArray(incoming.categories) || typeof incoming.channels !== "object") {
      throw new Error("Unexpected backup shape");
    }

    const result = {
      addedCategories: 0,
      mergedCategories: 0,
      addedChannels: 0,
      mergedChannels: 0,
      tagged: 0,
    };

    const idMap = new Map();
    const byName = new Map(
      (state.categories || []).map((c) => [String(c.name).toLowerCase(), c])
    );

    for (const category of incoming.categories) {
      if (!category || !category.id) continue;
      const existing = (state.categories || []).find((c) => c.id === category.id);
      if (existing) {
        result.mergedCategories += 1;
        continue;
      }
      const twin = byName.get(String(category.name || "").toLowerCase());
      if (twin) {
        // Same category under a different id on the other machine.
        idMap.set(category.id, twin.id);
        result.mergedCategories += 1;
        continue;
      }
      const created = {
        id: category.id,
        name: category.name || "Category",
        createdAt: category.createdAt || Date.now(),
        updatedAt: category.updatedAt || Date.now(),
      };
      state.categories.push(created);
      byName.set(String(created.name).toLowerCase(), created);
      result.addedCategories += 1;
    }

    for (const channel of Object.values(incoming.channels || {})) {
      if (!channel) continue;
      const ids = (channel.categoryIds || []).map((id) => idMap.get(id) || id);
      const entry = {
        id: channel.id || null,
        handle: channel.handle || null,
        name: channel.name || "",
        categoryIds: ids,
        fetchedAt: 0,
        updatedAt: channel.updatedAt || Date.now(),
      };
      const key = channelKey(entry);
      const existing = state.channels[key];

      if (!existing) {
        state.channels[key] = entry;
        result.addedChannels += 1;
        result.tagged += ids.length;
        continue;
      }

      const before = (existing.categoryIds || []).length;
      existing.categoryIds = Array.from(
        new Set([...(existing.categoryIds || []), ...ids])
      );
      if (existing.categoryIds.length !== before) {
        existing.updatedAt = Date.now();
      }
      result.tagged += existing.categoryIds.length - before;
      if (!existing.id && entry.id) existing.id = entry.id;
      if (!existing.handle && entry.handle) existing.handle = entry.handle;
      if (!existing.name && entry.name) existing.name = entry.name;
      result.mergedChannels += 1;
    }

    reindex();
    return result;
  }

  /**
   * Replace everything with a backup: what the file says is what you get.
   * Used when the NAS file is the source of truth.
   */
  function replaceData(incoming) {
    if (!incoming || !Array.isArray(incoming.categories) || typeof incoming.channels !== "object") {
      throw new Error("Unexpected backup shape");
    }

    const categories = [];
    const seenNames = new Set();
    for (const category of incoming.categories) {
      if (!category || !category.id) continue;
      const name = String(category.name || "").trim();
      const lower = name.toLowerCase();
      if (!name || seenNames.has(lower)) continue;
      seenNames.add(lower);
      categories.push({
        id: category.id,
        name,
        createdAt: category.createdAt || Date.now(),
        updatedAt: category.updatedAt || category.createdAt || Date.now(),
      });
    }

    const validIds = new Set(categories.map((c) => c.id));
    const channels = {};
    for (const channel of Object.values(incoming.channels || {})) {
      if (!channel) continue;
      const entry = {
        id: channel.id || null,
        handle: channel.handle || null,
        name: channel.name || "",
        categoryIds: Array.from(
          new Set((channel.categoryIds || []).filter((id) => validIds.has(id)))
        ),
        fetchedAt: 0,
        updatedAt: channel.updatedAt || Date.now(),
      };
      if (!entry.name && !entry.id && !entry.handle) continue;
      channels[channelKey(entry)] = entry;
    }

    state.categories = categories;
    state.channels = channels;
    reindex();

    return {
      categories: state.categories.length,
      channels: Object.keys(state.channels).length,
      tagged: Object.values(state.channels).filter((c) => (c.categoryIds || []).length > 0).length,
    };
  }

  // -------------------------------------------------------------------------
  // Persistence
  // -------------------------------------------------------------------------
  function migrateLegacy(legacy) {
    state.categories = (legacy.categories || []).map((category) => ({
      id: category.id || uid("cat_"),
      name: category.name || "Category",
      createdAt: category.createdAt || Date.now(),
    }));

    state.channels = {};
    Object.values(legacy.channels || {}).forEach((channel) => {
      const entry = {
        id: null,
        handle: null,
        name: (channel.name || "").trim(),
        categoryIds: (channel.categoryIds || []).slice(),
        fetchedAt: 0,
      };
      if (entry.name || entry.id) state.channels[channelKey(entry)] = entry;
    });
  }

  async function load() {
    const stored = await chrome.storage.local.get([STORAGE_KEY, LEGACY_KEY]);
    let raw = stored[STORAGE_KEY];

    if (!raw && stored[LEGACY_KEY]) {
      migrateLegacy(stored[LEGACY_KEY]);
      reindex();
      await persist();
      return state;
    }

    if (raw) {
      state.categories = raw.categories || [];
      state.channels = raw.channels || {};
    }

    // reindex may merge duplicate copies of one channel (handle key here, UC id
    // there). Write that back, otherwise the duplicates survive in storage and
    // come back on the next load.
    const before = Object.keys(state.channels || {}).sort().join("|");
    reindex();
    const after = Object.keys(state.channels || {}).sort().join("|");
    if (raw && before !== after) {
      await persist();
    }
    return state;
  }

  let persistChain = Promise.resolve();

  function persist() {
    reindex();
    // Serialise the writes: a burst of concurrent channel-id resolutions
    // would otherwise land out of order and drop an id.
    const snapshot = JSON.parse(JSON.stringify(state));
    persistChain = persistChain
      .then(() => chrome.storage.local.set({ [STORAGE_KEY]: snapshot }))
      .catch((error) => {
        warn("persist failed", error);
      });
    return persistChain;
  }

  // -------------------------------------------------------------------------
  // Channel id resolution
  // -------------------------------------------------------------------------
  function extractChannelId(html) {
    const patterns = [
      /"externalId":"(UC[\w-]{22})"/,
      /channel_id=(UC[\w-]{22})/,
      /"browseId":"(UC[\w-]{22})"/,
    ];
    for (const pattern of patterns) {
      const match = html.match(pattern);
      if (match) return match[1];
    }
    return null;
  }

  async function fetchText(path) {
    const response = await fetch(path, { credentials: "include" });
    if (!response.ok) throw new Error("HTTP " + response.status + " for " + path);
    return response.text();
  }

  async function idFromHandle(handle) {
    try {
      // The leading slash matters: a bare "@name" resolves against the
      // current directory, so /feed/subscriptions would request
      // /feed/@name instead of /@name.
      return extractChannelId(await fetchText("/" + handle));
    } catch (error) {
      warn("idFromHandle failed", handle, error);
      return null;
    }
  }

  async function idFromName(name) {
    try {
      const query = encodeURIComponent(name);
      // sp=EgIQAg%3D%3D filters the search to channels only.
      const html = await fetchText(
        "/results?search_query=" + query + "&sp=EgIQAg%3D%3D"
      );
      return extractChannelId(html);
    } catch (error) {
      warn("idFromName failed", name, error);
      return null;
    }
  }

  /** Resolve (and cache) the UC... id for a stored channel. */
  async function resolveChannelId(channel) {
    if (!channel) return null;
    if (isChannelId(channel.id)) return channel.id;

    const key = channelKey(channel);
    if (idResolvers.has(key)) return idResolvers.get(key);

    const task = (async () => {
      let id = null;

      // The watch page exposes its channel id directly — trust it when the
      // names agree, which avoids a network round-trip entirely.
      const meta = document.querySelector('meta[itemprop="channelId"]');
      if (meta && isChannelId(meta.content)) {
        const ownerName = document
          .querySelector("ytd-watch-metadata #owner #channel-name a")
          ?.textContent?.trim();
        if (!ownerName || normalizeName(ownerName) === normalizeName(channel.name)) {
          id = meta.content;
        }
      }

      if (!id && channel.handle) id = await idFromHandle(channel.handle);
      if (!id && channel.name) id = await idFromName(channel.name);

      if (id) {
        channel.id = id;
        // Share the resolved id with the other machine through sync.
        channel.updatedAt = Date.now();
        reindex();
        await persist();
      }
      return id;
    })().catch((error) => {
      warn("resolveChannelId failed", channel.name, error);
      return null;
    });

    idResolvers.set(key, task);
    return task;
  }

  // -------------------------------------------------------------------------
  // Recent uploads from the channel's /videos page
  //
  // YouTube retired the public Atom feed (feeds/videos.xml now answers 404), so
  // the uploads come from the channel page's own data: 30 videos with titles,
  // view counts, relative dates and duration badges.
  // -------------------------------------------------------------------------
  function thumb(videoId) {
    return "https://i.ytimg.com/vi/" + videoId + "/mqdefault.jpg";
  }

  /** "137k", "1.2M views", "137 thousand views" -> a number. */
  function parseViewCount(text) {
    if (!text) return 0;
    const clean = String(text).replace(/,/g, "").toLowerCase();
    const match = clean.match(
      /([\d.]+)\s*(thousand|million|billion|k|m|b)?/
    );
    if (!match) return 0;
    const value = parseFloat(match[1]);
    if (!Number.isFinite(value)) return 0;
    const unit = match[2] || "";
    const factor =
      unit === "k" || unit === "thousand"
        ? 1e3
        : unit === "m" || unit === "million"
          ? 1e6
          : unit === "b" || unit === "billion"
            ? 1e9
            : 1;
    return Math.round(value * factor);
  }

  /**
   * "11 days ago", "3 wk ago", "1 mo ago", "Streamed 2 years ago" -> timestamp.
   * The channel page only offers relative dates, so this is as close as it gets.
   */
  function parseRelativeDate(text) {
    if (!text) return 0;
    const match = String(text)
      .toLowerCase()
      .match(/(\d+)\s*(mo|min|sec|yr|wk|hr|[smhdwy])[a-z]*\b/);
    if (!match) return 0;
    const n = Number(match[1]);
    const unit = match[2];
    const day = 24 * 60 * 60 * 1000;
    const ms =
      unit === "s" || unit === "sec"
        ? 1000
        : unit === "mi" || unit === "min"
          ? 60 * 1000
          : unit === "h" || unit === "hr"
            ? 60 * 60 * 1000
            : unit === "d"
              ? day
              : unit === "w" || unit === "wk"
                ? 7 * day
                : unit === "mo"
                  ? 30 * day
                  : unit === "y" || unit === "yr"
                    ? 365 * day
                    : 0;
    return ms ? Date.now() - n * ms : 0;
  }

  /**
   * "Premieres 25/12/2026, 06:00" (or "Premieres 1/1/27, 9:00 AM") -> timestamp.
   * Day-first by default; swapped when the first field cannot be a month.
   * Premieres carry no "ago" wording and no timestamp in the page data, so the
   * display string is the only source.
   */
  function parsePremiereDate(text) {
    const match = String(text || "").match(
      /(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:,\s*(\d{1,2}):(\d{2})(?:\s*([AP]M))?)?/i
    );
    if (!match) return 0;
    const first = Number(match[1]);
    const second = Number(match[2]);
    let year = Number(match[3]);
    if (year < 100) year += 2000;
    let day;
    let month;
    if (first > 12) {
      day = first;
      month = second;
    } else if (second > 12) {
      month = first;
      day = second;
    } else {
      day = first;
      month = second;
    }
    let hour = Number(match[4] || 0);
    const minute = Number(match[5] || 0);
    const ampm = (match[6] || "").toUpperCase();
    if (ampm === "PM" && hour < 12) hour += 12;
    if (ampm === "AM" && hour === 12) hour = 0;
    const ms = new Date(year, month - 1, day, hour, minute).getTime();
    return Number.isFinite(ms) ? ms : 0;
  }

  /** Pull the videos out of a channel page's ytInitialData. */
  function parseChannelPage(html, channel, channelId) {
    const match = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
    if (!match) throw new Error("Channel page had no data");

    let data;
    try {
      data = JSON.parse(match[1]);
    } catch (error) {
      throw new Error("Channel page data could not be read");
    }

    const entries = [];
    const visit = (node) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        node.forEach(visit);
        return;
      }
      if (
        node.lockupViewModel &&
        node.lockupViewModel.contentType === "LOCKUP_CONTENT_TYPE_VIDEO"
      ) {
        entries.push(node.lockupViewModel);
        return;
      }
      if (node.videoRenderer && node.videoRenderer.videoId) {
        entries.push(node.videoRenderer);
        return;
      }
      for (const key in node) visit(node[key]);
    };
    visit(data);

    const videos = entries
      .map((item) => {
        const meta = item.metadata && item.metadata.lockupMetadataViewModel;
        const id =
          item.contentId ||
          (item.videoId ? item.videoId : null) ||
          "";
        if (!/^[\w-]{6,}$/.test(id)) return null;

        const title =
          (meta && meta.title && meta.title.content) ||
          (item.title &&
            (item.title.simpleText ||
              (item.title.runs && item.title.runs[0] && item.title.runs[0].text))) ||
          "Untitled";

        const sources =
          (item.contentImage &&
            item.contentImage.thumbnailViewModel &&
            item.contentImage.thumbnailViewModel.image &&
            item.contentImage.thumbnailViewModel.image.sources) ||
          [];
        const thumbUrl =
          sources.length > 0 ? sources[sources.length - 1].url : thumb(id);

        // Duration badge, e.g. "1:13"; Shorts show no duration.
        let duration = "";
        const overlays =
          (item.contentImage &&
            item.contentImage.thumbnailViewModel &&
            item.contentImage.thumbnailViewModel.overlays) ||
          [];
        overlays.forEach((overlay) => {
          const badge =
            overlay.thumbnailBottomOverlayViewModel &&
            overlay.thumbnailBottomOverlayViewModel.badges &&
            overlay.thumbnailBottomOverlayViewModel.badges[0];
          const text =
            badge &&
            badge.thumbnailBadgeViewModel &&
            badge.thumbnailBadgeViewModel.text;
          if (text && /^\d+(:\d{2}){1,2}$/.test(text)) duration = text;
        });

        // Watch progress (the red line YouTube draws under a thumbnail). It is
        // not on a fixed path, so scan the whole entry for the progress overlay.
        let watchedPct = 0;
        const scanProgress = (node) => {
          if (!node || typeof node !== "object") return;
          if (Array.isArray(node)) {
            node.forEach(scanProgress);
            return;
          }
          const bar = node.thumbnailOverlayProgressBarViewModel;
          if (bar && typeof bar.startPercent === "number" && bar.startPercent > watchedPct) {
            watchedPct = bar.startPercent;
          }
          for (const key in node) scanProgress(node[key]);
        };
        scanProgress(item);

        // "Members only" videos carry a badge with exactly that text.
        let membersOnly = false;
        const scanMembers = (node) => {
          if (membersOnly) return;
          if (typeof node === "string") {
            if (node.length <= 20 && /^members[\s-]*only$/i.test(node.trim())) membersOnly = true;
            return;
          }
          if (!node || typeof node !== "object") return;
          if (Array.isArray(node)) {
            node.forEach(scanMembers);
            return;
          }
          for (const key in node) scanMembers(node[key]);
        };
        scanMembers(item);

        // The metadata row mixes an abbreviated view count ("137k") with an
        // abbreviated relative date ("3 wk ago"); the full wording lives in
        // accessibilityLabel.
        const parts = [];
        const rows =
          (meta &&
            meta.metadata &&
            meta.metadata.contentMetadataViewModel &&
            meta.metadata.contentMetadataViewModel.metadataRows) ||
          [];
        rows.forEach((row) => {
          (row.metadataParts || []).forEach((part) => parts.push(part));
        });

        const textOf = (part) =>
          (part && part.text && part.text.content) || "";
        const labelOf = (part) => (part && part.accessibilityLabel) || "";

        const viewPart =
          parts.find((part) => /view/i.test(labelOf(part) + " " + textOf(part))) ||
          parts.find((part) => /^[\d.,]+\s*[kmb]?$/i.test(textOf(part).trim()));
        const datePart = parts.find((part) =>
          /ago/i.test(labelOf(part) + " " + textOf(part))
        );
        const premierePart = datePart
          ? null
          : parts.find((part) =>
              /premiere/i.test(labelOf(part) + " " + textOf(part))
            );

        const viewsText = viewPart
          ? labelOf(viewPart) || textOf(viewPart)
          : "";
        const dateText = datePart
          ? labelOf(datePart) || textOf(datePart)
          : "";
        const upcoming = Boolean(premierePart);
        const publishedAt = upcoming
          ? parsePremiereDate(labelOf(premierePart) || textOf(premierePart))
          : parseRelativeDate(dateText);

        return {
          id,
          title: String(title).trim() || "Untitled",
          channel: channel.name || "Unknown channel",
          channelId,
          channelAvatar: channel.avatar || null,
          publishedAt,
          upcoming,
          views: parseViewCount(viewsText),
          duration,
          watchedPct,
          membersOnly,
          thumbnail: thumbUrl,
          isShort: false,
        };
      })
      .filter(Boolean);

    if (entries.length > 0 && videos.length === 0) {
      throw new Error("Channel page gave no readable videos");
    }
    return videos;
  }

  /**
   * The channel avatar is not in the video list, but the channel page exposes it
   * as og:image. One page load per channel, cached for a week.
   */
  async function ensureChannelAvatar(channel) {
    if (!channel) return null;
    const fresh =
      channel.avatar &&
      channel.avatarAt &&
      Date.now() - channel.avatarAt < AVATAR_TTL_MS;
    if (fresh) return channel.avatar;

    const path = isChannelId(channel.id)
      ? "/channel/" + channel.id
      : channel.handle
        ? "/" + channel.handle
        : null;
    if (!path) return null;

    try {
      const html = await fetchText(path);
      const match =
        html.match(/<meta property="og:image" content="([^"]+)"/) ||
        html.match(/"avatar":\{"thumbnails":\[\{"url":"([^"]+)"/);
      if (!match) return null;
      channel.avatar = match[1];
      channel.avatarAt = Date.now();
      reindex();
      await persist();
      return channel.avatar;
    } catch (error) {
      warn("ensureChannelAvatar failed", channel.name, error);
      return null;
    }
  }

  async function fetchChannelFeed(channel, options) {
    const force = Boolean(options && options.force);
    const channelId = await resolveChannelId(channel);
    if (!channelId) {
      throw new Error("Could not resolve a channel id for " + (channel.name || "channel"));
    }

    const key = "id:" + channelId;
    const cached = feedCache.get(key);
    if (!force && cached && Date.now() - cached.at < CACHE_TTL_MS) {
      return cached.videos;
    }

    const response = await fetch("/channel/" + channelId + "/videos", {
      credentials: "include",
    });
    if (!response.ok) throw new Error("Channel page HTTP " + response.status);

    const [html] = await Promise.all([
      response.text(),
      ensureChannelAvatar(channel),
    ]);

    // The same page carries the avatar, so pick it up if it is still missing.
    if (!channel.avatar) {
      const avatar = html.match(/<meta property="og:image" content="([^"]+)"/);
      if (avatar) {
        channel.avatar = avatar[1];
        channel.avatarAt = Date.now();
      }
    }

    const videos = parseChannelPage(html, channel, channelId);
    feedCache.set(key, { videos, at: Date.now() });
    channel.fetchedAt = Date.now();
    await persist();
    return videos;
  }

  /** Every recent upload for a category, newest first, de-duplicated. */
  async function collectCategoryVideos(categoryId, options) {
    const channels = categoryChannels(categoryId);
    const collected = [];
    const errors = [];
    let cursor = 0;

    async function worker() {
      while (cursor < channels.length) {
        const channel = channels[cursor];
        cursor += 1;
        try {
          const videos = await fetchChannelFeed(channel, options);
          collected.push(...videos);
        } catch (error) {
          errors.push({
            channel: channel.name || "(unnamed channel)",
            message: String((error && error.message) || error),
          });
        }
      }
    }

    const workers = Math.min(CONCURRENCY, channels.length);
    await Promise.all(Array.from({ length: workers }, worker));

    collected.sort((a, b) => b.publishedAt - a.publishedAt);

    // Only the last windowDays are shown. The feed hands back at most
    // 15 uploads per channel, so for very prolific channels this window covers
    // fewer uploads than the channel actually published in that period.
    // Shorts are dropped entirely: the user hides them on YouTube itself.
    const cutoff = Date.now() - windowDays * 24 * 60 * 60 * 1000;

    const seen = new Set();
    const videos = [];
    let olderCount = 0;
    let shortsCount = 0;
    for (const video of collected) {
      if (seen.has(video.id)) continue;
      seen.add(video.id);
      if (video.isShort) {
        shortsCount += 1;
        continue;
      }
      if (video.publishedAt && video.publishedAt < cutoff) {
        olderCount += 1;
        continue;
      }
      videos.push(video);
    }

    return {
      videos,
      errors,
      channelCount: channels.length,
      windowDays,
      olderCount,
      shortsCount,
    };
  }

  // -------------------------------------------------------------------------
  // Playback queue
  // -------------------------------------------------------------------------
  async function getQueue() {
    const stored = await chrome.storage.local.get(QUEUE_KEY);
    return stored[QUEUE_KEY] || null;
  }

  async function setQueue(queue) {
    await chrome.storage.local.set({ [QUEUE_KEY]: queue });
  }

  async function startQueue(videos, title, categoryId) {
    const queue = {
      id: uid("q_"),
      title: title || "Category",
      categoryId: categoryId || null,
      items: videos.map((video) => ({
        id: video.id,
        title: video.title,
        channel: video.channel,
        thumbnail: video.thumbnail,
        publishedAt: video.publishedAt,
      })),
      index: 0,
      active: true,
      startedAt: Date.now(),
      autonavDisabled: false,
    };
    await setQueue(queue);
    return queue;
  }

  async function clearQueue() {
    await chrome.storage.local.remove(QUEUE_KEY);
  }

  // -------------------------------------------------------------------------
  // Misc
  // -------------------------------------------------------------------------
  function fmtRelative(timestamp) {
    if (!timestamp) return "";
    const delta = Date.now() - timestamp;
    const minutes = Math.floor(delta / 60000);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    if (minutes < 1) return "just now";
    if (minutes < 60) return minutes + "m ago";
    if (hours < 24) return hours + "h ago";
    if (days < 7) return days + "d ago";
    if (days < 30) return Math.floor(days / 7) + "w ago";
    if (days < 365) return Math.floor(days / 30) + "mo ago";
    return Math.floor(days / 365) + "y ago";
  }

  /** 31434 -> "31K views", 1200000 -> "1.2M views" (YouTube's own wording). */
  function fmtViews(count) {
    const n = Number(count) || 0;
    if (n <= 0) return "";
    if (n === 1) return "1 view";
    if (n < 1000) return n + " views";
    if (n < 1000000) {
      const k = n / 1000;
      return (k < 10 ? k.toFixed(1).replace(/\.0$/, "") : Math.round(k)) + "K views";
    }
    const m = n / 1000000;
    return (m < 10 ? m.toFixed(1).replace(/\.0$/, "") : Math.round(m)) + "M views";
  }

  function onChange(callback) {
    changeListeners.add(callback);
    return () => changeListeners.delete(callback);
  }

  /** Pull the channel identity off the current watch page, if any. */
  function watchPageChannel() {
    if (!location.pathname.startsWith("/watch")) return null;

    const link = document.querySelector(
      "ytd-watch-metadata #owner #channel-name a, ytd-video-owner-renderer #channel-name a, #owner ytd-channel-name a"
    );
    const name = link ? link.textContent.trim() : "";
    const href = (link && link.getAttribute("href")) || "";

    const handleMatch = href.match(/^\/(@[\w.-]+)/);
    const idMatch = href.match(/^\/channel\/(UC[\w-]{22})/);
    const meta = document.querySelector('meta[itemprop="channelId"]');

    return {
      name,
      handle: handleMatch ? handleMatch[1] : null,
      id: (idMatch && idMatch[1]) || (meta && meta.content) || null,
    };
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;

    let kind = null;
    if (changes[STORAGE_KEY]) {
      const next = changes[STORAGE_KEY].newValue || { categories: [], channels: {} };
      state.categories = next.categories || [];
      state.channels = next.channels || {};
      kind = "data";
    }
    if (changes[QUEUE_KEY]) kind = kind ? "both" : "queue";
    if (!kind) return;

    changeListeners.forEach((callback) => {
      try {
        callback(kind);
      } catch (error) {
        warn(error);
      }
    });
  });

  return {
    state,
    DEFAULT_WINDOW_DAYS,
    MAX_WINDOW_DAYS,
    getWindowDays,
    setWindowDays,
    loadSettings,
    load,
    persist,
    reindex,
    uid,
    isChannelId,
    normalizeName,
    normalizeHandle,
    channelKey,
    findChannel,
    upsertChannel,
    findCategory,
    createCategory,
    renameCategory,
    deleteCategory,
    setChannelCategory,
    buildBackup,
    mergeData,
    replaceData,
    categoryChannels,
    resolveChannelId,
    collectCategoryVideos,
    fetchChannelFeed,
    parseChannelPage,
    parsePremiereDate,
    ensureChannelAvatar,
    getQueue,
    setQueue,
    startQueue,
    clearQueue,
    fmtRelative,
    fmtViews,
    thumb,
    onChange,
    watchPageChannel,
  };
})();
