/**
 * Cross-machine sync of categories and channels through chrome.storage.sync.
 *
 * Safety rules (a machine must never be able to wipe another one by accident):
 * - Deletions travel only as explicit tombstones written when *you* delete a
 *   category. A record missing on a machine never implies deletion elsewhere.
 * - Tombstones are remembered locally, so an offline machine coming back with
 *   an old copy cannot resurrect what was deleted.
 * - A merge that would remove a large share of the local data is refused and
 *   the previous data is snapshotted first.
 *
 * Layout: one storage item per record ("ytcm1:cat:<id>", "ytcm1:ch:<key>",
 * "ytcm1:del:<type>:<id>"), so items stay far below the 8 KB per-item limit.
 */
(function () {
  if (typeof YTCM === "undefined") return;

  const PREFIX = "ytcm1:";
  const TOMBSTONE_MS = 30 * 24 * 60 * 60 * 1000;
  const TOMBSTONE_KEY = "ytcm_tombstones_v1";
  const BACKUP_KEY = "ytcm_backups_v1";
  const PUSH_DELAY = 1500;
  const MAX_DELETE_SHARE = 0.6; // refuse a merge deleting more than this share

  const listeners = new Set();
  let status = { state: "idle", error: null, at: 0 };
  let lastPushed = new Map();
  let tombstones = new Map(); // "cat:<id>" | "ch:<key>" -> updatedAt
  let pushTimer = null;
  let pushing = false;
  let pullPromise = null;
  let loadedTombstones = false;

  function warn(...args) {
    console.warn("[YTCM sync]", ...args);
  }

  function setStatus(next, error) {
    status = { state: next, error: error ? String(error.message || error) : null, at: Date.now() };
    listeners.forEach((callback) => {
      try {
        callback(status);
      } catch (err) {
        warn(err);
      }
    });
  }

  function onStatus(callback) {
    listeners.add(callback);
    callback(status);
    return () => listeners.delete(callback);
  }

  function area() {
    try {
      return chrome && chrome.storage && chrome.storage.sync ? chrome.storage.sync : null;
    } catch (error) {
      return null;
    }
  }

  function serialise(record) {
    return JSON.stringify(record, Object.keys(record).sort());
  }

  function expired(record) {
    return Date.now() - (Number(record.updatedAt) || 0) > TOMBSTONE_MS;
  }

  /**
   * After the extension is reloaded or updated, content scripts in tabs that
   * were already open lose their chrome.* access: every call throws "Extension
   * context invalidated". That is not a sync failure - the tab needs a refresh.
   */
  function isStaleContext(error) {
    return /context invalidated|Extension context|message port closed|Cannot read properties of undefined \(reading 'storage'\)/i.test(
      String((error && error.message) || error || "")
    );
  }

  function fail(where, error) {
    if (isStaleContext(error)) {
      warn(where + ": extension context is stale, the tab needs a refresh");
      setStatus("stale", new Error("Reload this page to reconnect the extension"));
      return;
    }
    warn(where, error);
    setStatus("error", error);
  }

  function tombKey(type, idOrKey) {
    return type + ":" + idOrKey;
  }

  // -------------------------------------------------------------------------
  // Tombstones (deletions)
  // -------------------------------------------------------------------------
  async function loadTombstones() {
    if (loadedTombstones) return;
    loadedTombstones = true;
    try {
      const stored = await chrome.storage.local.get(TOMBSTONE_KEY);
      const raw = stored[TOMBSTONE_KEY] || {};
      for (const [key, at] of Object.entries(raw)) tombstones.set(key, Number(at) || 0);
    } catch (error) {
      warn("could not read tombstones", error);
    }
  }

  function saveTombstones() {
    const raw = {};
    for (const [key, at] of tombstones) raw[key] = at;
    chrome.storage.local.set({ [TOMBSTONE_KEY]: raw }).catch(() => {});
  }

  /** Called by the UI right after a deletion, so it can travel as a tombstone. */
  function noteDeleted(type, idOrKey) {
    const key = tombKey(type, idOrKey);
    tombstones.set(key, Date.now());
    saveTombstones();
    schedulePush(200);
  }

  /** After a wholesale replace the old deletions no longer mean anything. */
  function resetTombstones() {
    tombstones.clear();
    saveTombstones();
  }

  function tombstoneFor(type, idOrKey) {
    return tombstones.get(tombKey(type, idOrKey)) || 0;
  }

  // -------------------------------------------------------------------------
  // Push
  // -------------------------------------------------------------------------
  function localRecords() {
    const map = new Map();
    for (const category of YTCM.state.categories || []) {
      map.set(PREFIX + "cat:" + category.id, {
        t: "cat",
        id: category.id,
        name: category.name || "",
        createdAt: category.createdAt || 0,
        updatedAt: Number(category.updatedAt) || category.createdAt || 0,
      });
    }
    for (const [key, channel] of Object.entries(YTCM.state.channels || {})) {
      map.set(PREFIX + "ch:" + key, {
        t: "ch",
        key,
        id: channel.id || null,
        handle: channel.handle || null,
        name: channel.name || "",
        categoryIds: (channel.categoryIds || []).slice(),
        updatedAt: Number(channel.updatedAt) || 0,
      });
    }
    return map;
  }

  function schedulePush(delay = PUSH_DELAY) {
    if (!area()) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushTimer = null;
      pushNow();
    }, delay);
  }

  async function pushNow() {
    const store = area();
    if (!store || pushing) return;
    pushing = true;
    setStatus("syncing");

    try {
      const payload = {};
      let changed = 0;

      for (const [key, record] of localRecords()) {
        const serialised = serialise(record);
        if (lastPushed.get(key) === serialised) continue;
        payload[key] = record;
        changed += 1;
      }

      // Only explicit, remembered deletions are published - never inferred from
      // "this record is missing here", which is what wiped a machine before.
      for (const [key, at] of tombstones) {
        const [type, ...rest] = key.split(":");
        const idOrKey = rest.join(":");
        const storageKey = PREFIX + "del:" + type + ":" + idOrKey;
        const record = { t: "del", type, id: idOrKey, updatedAt: at };
        const serialised = serialise(record);
        if (lastPushed.get(storageKey) === serialised) continue;
        payload[storageKey] = record;
        changed += 1;
      }

      if (changed > 0) {
        await store.set(payload);
        for (const [key, record] of Object.entries(payload)) {
          lastPushed.set(key, serialise(record));
        }
      }
      setStatus("synced");
    } catch (error) {
      fail("push failed", error);
    } finally {
      pushing = false;
    }
  }

  // -------------------------------------------------------------------------
  // Merge
  // -------------------------------------------------------------------------
  async function snapshot(reason) {
    try {
      const stored = await chrome.storage.local.get(BACKUP_KEY);
      const list = stored[BACKUP_KEY] || [];
      list.unshift({ at: Date.now(), reason, data: JSON.parse(JSON.stringify(YTCM.state)) });
      await chrome.storage.local.set({ [BACKUP_KEY]: list.slice(0, 3) });
    } catch (error) {
      warn("snapshot failed", error);
    }
  }

  function applyRemote(records) {
    const { state } = YTCM;
    const now = Date.now();
    const idMap = new Map();
    const localCats = new Map((state.categories || []).map((c) => [c.id, c]));
    const byName = new Map((state.categories || []).map((c) => [String(c.name).toLowerCase(), c]));
    const pendingDeletes = [];
    let touched = false;

    // 1. collect tombstones first: they decide what must not come back
    for (const remote of Object.values(records)) {
      if (!remote || remote.t !== "del") continue;
      if (expired(remote)) continue;
      const key = tombKey(remote.type, remote.id);
      if ((tombstones.get(key) || 0) >= Number(remote.updatedAt || 0)) continue;
      tombstones.set(key, Number(remote.updatedAt) || now);
      pendingDeletes.push({ type: remote.type, id: remote.id, at: Number(remote.updatedAt) || now });
    }

    // 2. refuse a merge that would delete a large share of the local data
    const categories = state.categories || [];
    const doomed = pendingDeletes.filter((d) => d.type === "cat" && localCats.has(d.id));
    const share = categories.length ? doomed.length / categories.length : 0;
    let blocked = false;
    if (categories.length > 3 && share > MAX_DELETE_SHARE) {
      blocked = true;
      warn(
        "refusing to apply " + doomed.length + "/" + categories.length +
          " remote deletions - run 'Sync now' again after checking the other computer"
      );
      setStatus("error", new Error("Blocked a large remote deletion (" + doomed.length + " categories)"));
    }

    // 3. apply tombstones (unless blocked)
    for (const deletion of blocked ? [] : pendingDeletes) {
      if (deletion.type === "cat" && localCats.has(deletion.id)) {
        state.categories = state.categories.filter((c) => c.id !== deletion.id);
        Object.values(state.channels || {}).forEach((channel) => {
          channel.categoryIds = (channel.categoryIds || []).filter((id) => id !== deletion.id);
        });
        touched = true;
      }
      if (deletion.type === "ch" && state.channels[deletion.id]) {
        delete state.channels[deletion.id];
        touched = true;
      }
    }

    // 4. apply records
    for (const remote of Object.values(records)) {
      if (!remote || (remote.t !== "cat" && remote.t !== "ch")) continue;
      if (remote.deleted) continue;

      if (remote.t === "cat") {
        if (tombstoneFor("cat", remote.id) >= Number(remote.updatedAt || 0)) continue;
        const localCat = localCats.get(remote.id);

        if (localCat) {
          if (Number(remote.updatedAt || 0) > (Number(localCat.updatedAt) || localCat.createdAt || 0)) {
            localCat.name = remote.name || localCat.name;
            localCat.updatedAt = Number(remote.updatedAt) || 0;
            touched = true;
          }
          continue;
        }

        // Same name created on both machines: adopt the local twin, no duplicate.
        const twin = byName.get(String(remote.name || "").toLowerCase());
        if (twin) {
          idMap.set(remote.id, twin.id);
          continue;
        }

        const created = {
          id: remote.id,
          name: remote.name || "Category",
          createdAt: remote.createdAt || now,
          updatedAt: Number(remote.updatedAt) || now,
        };
        state.categories.push(created);
        localCats.set(created.id, created);
        byName.set(String(created.name).toLowerCase(), created);
        touched = true;
        continue;
      }

      const canonical = YTCM.channelKey({
        id: remote.id,
        handle: remote.handle,
        name: remote.name,
      });
      if (tombstoneFor("ch", canonical) >= Number(remote.updatedAt || 0)) continue;

      // The same channel may be stored under a different key on this machine
      // (id here, handle there). Match by identity, not by key: otherwise a
      // stale record creates a duplicate that re-adds an old tag on every pull.
      let localChannel = state.channels[canonical];
      if (!localChannel) {
        const wantedId = remote.id || null;
        const wantedHandle = remote.handle
          ? String(remote.handle).replace(/^@/, "").toLowerCase()
          : null;
        localChannel =
          Object.values(state.channels || {}).find((channel) => {
            if (!channel) return false;
            if (wantedId && channel.id === wantedId) return true;
            if (
              wantedHandle &&
              channel.handle &&
              String(channel.handle).replace(/^@/, "").toLowerCase() === wantedHandle
            ) {
              return true;
            }
            return false;
          }) || null;
      }

      if (!localChannel) {
        state.channels[canonical] = {
          id: remote.id || null,
          handle: remote.handle || null,
          name: remote.name || "",
          categoryIds: (remote.categoryIds || []).slice(),
          fetchedAt: 0,
          updatedAt: Number(remote.updatedAt) || now,
        };
        touched = true;
        continue;
      }

      const localAt = Number(localChannel.updatedAt) || 0;
      if (Number(remote.updatedAt || 0) > localAt) {
        localChannel.categoryIds = (remote.categoryIds || []).slice();
        localChannel.name = remote.name || localChannel.name;
        localChannel.id = remote.id || localChannel.id;
        localChannel.handle = remote.handle || localChannel.handle;
        localChannel.updatedAt = Number(remote.updatedAt) || 0;
        touched = true;
      } else if (Number(remote.updatedAt || 0) === localAt) {
        // Pre-sync data on both sides: union the memberships.
        const union = new Set([
          ...(localChannel.categoryIds || []),
          ...(remote.categoryIds || []),
        ]);
        if (union.size !== (localChannel.categoryIds || []).length) {
          localChannel.categoryIds = Array.from(union);
          touched = true;
        }
      }
    }

    if (idMap.size > 0) {
      for (const channel of Object.values(state.channels || {})) {
        const ids = channel.categoryIds || [];
        if (!ids.some((id) => idMap.has(id))) continue;
        channel.categoryIds = Array.from(new Set(ids.map((id) => idMap.get(id) || id)));
        touched = true;
      }
    }

    return { touched, deleted: blocked ? 0 : pendingDeletes.length };
  }

  async function pullNow() {
    const store = area();
    if (!store) {
      setStatus("unavailable", new Error("chrome.storage.sync is not available"));
      return false;
    }

    try {
      await loadTombstones();
      const all = await store.get(null);
      const records = {};
      for (const [key, value] of Object.entries(all || {})) {
        if (!key.startsWith(PREFIX) || !value || typeof value !== "object") continue;
        records[key] = value;
        lastPushed.set(key, serialise(value));
      }

      const result = applyRemote(records);
      if (result.deleted > 0) await snapshot("merge " + result.deleted + " deletions");
      if (result.touched) {
        YTCM.reindex();
        await YTCM.persist();
      }
      saveTombstones();
      if (status.state !== "error") setStatus("synced");
      return result.touched;
    } catch (error) {
      fail("pull failed", error);
      return false;
    }
  }

  async function syncNow() {
    if (pullPromise) return pullPromise;
    pullPromise = (async () => {
      await pullNow();
      await pushNow();
    })().finally(() => {
      pullPromise = null;
    });
    return pullPromise;
  }

  function init() {
    const store = area();
    if (!store) {
      setStatus("unavailable", new Error("chrome.storage.sync is not available"));
      return;
    }

    YTCM.onChange((kind) => {
      if (kind === "data" || kind === "both") schedulePush();
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "sync") return;
      const records = {};
      let relevant = false;
      for (const [key, change] of Object.entries(changes)) {
        if (!key.startsWith(PREFIX)) continue;
        relevant = true;
        if (change.newValue) {
          records[key] = change.newValue;
          lastPushed.set(key, serialise(change.newValue));
        } else {
          lastPushed.delete(key);
        }
      }
      if (!relevant) return;
      const result = applyRemote(records);
      if (result.touched) {
        YTCM.reindex();
        YTCM.persist();
        saveTombstones();
      }
    });

    syncNow();
    setTimeout(() => syncNow(), 8000);
  }

  /** What this machine can tell about its own sync setup. */
  async function diagnostics() {
    const store = area();
    const id = (chrome.runtime && chrome.runtime.id) || "unknown";
    let bytes = null;
    let records = null;
    try {
      if (store) {
        bytes = await store.getBytesInUse(null);
        const all = await store.get(null);
        records = Object.keys(all || {}).filter((k) => k.startsWith(PREFIX)).length;
      }
    } catch (error) {
      bytes = null;
    }

    return {
      id,
      bytes,
      records,
      state: status.state,
      error: status.error,
      at: status.at,
    };
  }

  YTCM.sync = {
    init,
    syncNow,
    noteDeleted,
    resetTombstones,
    diagnostics,
    onStatus,
    get status() {
      return status;
    },
  };
})();
