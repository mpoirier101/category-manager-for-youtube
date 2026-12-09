"use strict";

/**
 * YouTube Category Manager -" watch page queue.
 *
 * Renders the active category queue into the watch page's right column and
 * advances to the next item when a video ends.
 */
(() => {
  if (window.top !== window.self) return;

  const PANEL_ID = "ytcm-queue-panel";
  const FLOAT_ID = "ytcm-queue-float";
  const AUTONAV_SELECTOR = ".ytp-autonav-toggle-button";

  let lastVideoId = null;
  let syncScheduled = false;
  let syncing = false;
  let syncAgain = false;
  let queueKnownInactive = false;
  let suppressEndedUntil = 0;
  let lastAdvanceAt = 0;
  let lastNaturalSeenAt = 0;
  let expectedVideoId = null;
  let expectedUntil = 0;
  let correctedFor = null;

  function currentVideoId() {
    const url = new URL(location.href);
    if (url.pathname === "/watch") return url.searchParams.get("v");
    const short = url.pathname.match(/^\/shorts\/([\w-]{6,})/);
    return short ? short[1] : null;
  }

  function panelHost() {
    const watch = document.querySelector("ytd-watch-flexy");
    const wasColumnMode = watch ? watch.classList.contains("ytcm-column-mode") : false;
    // Our own column mode hides #secondary; drop the class for the measurement
    // so the real column can be recognised again once it becomes usable.
    if (wasColumnMode) watch.classList.remove("ytcm-column-mode");

    const candidates = [
      document.querySelector("ytd-watch-flexy #secondary #secondary-inner"),
      document.querySelector("#secondary #secondary-inner"),
      document.querySelector("ytd-watch-flexy #secondary"),
      document.querySelector("#secondary"),
    ];

    let host = null;
    for (const el of candidates) {
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      // Another extension (or a collapsed layout) can hide the column while it
      // is still in the DOM; a hidden host would swallow the queue panel.
      if (rect.width > 0 && rect.height > 0 && style.visibility !== "hidden") {
        host = el;
        break;
      }
    }

    if (wasColumnMode) watch.classList.add("ytcm-column-mode");
    return host;
  }

  /**
   * Is the panel actually on screen? A hidden ancestor (another extension can
   * set visibility/opacity while keeping the box) leaves it in the DOM at full
   * size, which is why a size check alone is not enough.
   */
  function panelVisible(panel) {
    if (!panel || !panel.isConnected) return false;
    const rect = panel.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;

    const style = getComputedStyle(panel);
    if (style.visibility === "hidden" || style.display === "none") return false;
    if (Number(style.opacity) === 0) return false;

    const hit = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + Math.min(20, rect.height / 2)
    );
    return Boolean(hit && (hit === panel || panel.contains(hit)));
  }

  /**
   * YouTube's own two-column container on the watch page. When its right column
   * is unusable we put the queue in here as a flex item of fixed width, so the
   * player shrinks and the layout stays two-column (main grows, side is fixed).
   */
  function columnHost() {
    // Below this width YouTube's own watch layout is single-column, so there is
    // no second column to join; the floating panel is the better fallback.
    if (window.innerWidth < 1200) return null;
    return document.querySelector("ytd-watch-flexy #columns");
  }

  function setColumnMode(on) {
    const watch = document.querySelector("ytd-watch-flexy");
    if (watch) watch.classList.toggle("ytcm-column-mode", Boolean(on));
  }

  function clearReserve() {
    setColumnMode(false);
  }

  /**
   * Fallback when the right column is unusable: a fixed panel of our own, so the
   * queue stays visible even when another extension hides the sidebar.
   */
  function floatingHost() {
    let host = document.getElementById(FLOAT_ID);
    if (!host) {
      host = document.createElement("div");
      host.id = FLOAT_ID;
      document.body.appendChild(host);
    }
    return host;
  }

  /**
   * Sit beside the video when the layout leaves room there (a wide window, a
   * theatre layout, or a column hidden while the player keeps its width), and
   * only overlay the video when there is genuinely no space.
   */
  function positionFloat(host) {
    if (!host) return;
    const watch = document.querySelector("ytd-watch-flexy");
    const player =
      document.querySelector("ytd-watch-flexy #movie_player") ||
      document.querySelector("#movie_player") ||
      document.querySelector("ytd-watch-flexy #player-container") ||
      document.querySelector("ytd-player");
    const rect = player ? player.getBoundingClientRect() : null;
    const gap = rect ? Math.round(window.innerWidth - rect.right) : 0;

    // A real column needs ~360px. When the gutter is narrower, reserve it so the
    // player shrinks instead of the panel covering the video.
    if (gap >= 360) {
      if (watch) watch.classList.remove("ytcm-reserve-right");
      host.style.width = "340px";
      host.style.right = "10px";
    } else if (watch) {
      watch.classList.add("ytcm-reserve-right");
      host.style.width = "340px";
      host.style.right = "10px";
    } else {
      host.style.width = "340px";
      host.style.right = "16px";
    }
  }

  /**
   * Ask YouTube to switch video in place instead of reloading the page.
   *
   * ytd-app routes navigation from a `yt-navigate` event carrying an endpoint.
   * The event crosses the isolated-world boundary, so the content script can
   * dispatch it directly - no page-world injection needed. It is what makes the
   * queue behave like a playlist: same document, same player, no reload.
   */
  function navigateInPlace(videoId) {
    const app = document.querySelector("ytd-app");
    if (!app || typeof CustomEvent !== "function") return false;

    const url = "/watch?v=" + videoId;
    const detail = {
      endpoint: {
        commandMetadata: {
          webCommandMetadata: {
            url,
            webPageType: "WEB_PAGE_TYPE_WATCH",
            rootVe: 3832,
          },
        },
        watchEndpoint: { videoId },
      },
    };

    try {
      app.dispatchEvent(
        new CustomEvent("yt-navigate", { detail, bubbles: true, composed: true })
      );
      return true;
    } catch (error) {
      console.warn("[YTCM] in-place navigation failed, falling back", error);
      return false;
    }
  }

  function goToVideo(videoId) {
    if (!videoId) return;
    // The outgoing <video> can fire `ended` while YouTube swaps it out; without
    // this the queue would advance a second time on its own.
    suppressEndedUntil = Date.now() + 2500;
    // Where we expect playback to land, so sync() can tell YouTube's autoplay
    // racing us apart from the viewer deliberately opening another video. The
    // expectation stays armed until it expires: the hijack can arrive seconds
    // after the video we asked for has already loaded.
    if (expectedVideoId !== videoId) correctedFor = null;
    expectedVideoId = videoId;
    expectedUntil = Date.now() + 8000;
    if (!navigateInPlace(videoId)) location.assign("/watch?v=" + videoId);
  }

  function autonavChecked() {
    const button = document.querySelector(AUTONAV_SELECTOR);
    return button ? button.getAttribute("aria-checked") : null;
  }

  /** Turn YouTube's own autoplay off so it cannot steal the transition. */
  function disableAutonav() {
    const button = document.querySelector(AUTONAV_SELECTOR);
    if (!button) return false;
    if (button.getAttribute("aria-checked") !== "true") return false;
    button.click();
    return true;
  }

  function restoreAutonav() {
    const button = document.querySelector(AUTONAV_SELECTOR);
    if (!button) return;
    if (button.getAttribute("aria-checked") === "false") button.click();
  }

  async function ensureAutonavOff(queue) {
    if (queue.autonavDisabled) return;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (disableAutonav()) {
        queue.autonavDisabled = true;
        await YTCM.setQueue(queue);
        return;
      }
      if (autonavChecked() === "false") return;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------
  function makeRow(item, position, isCurrent) {
    const row = document.createElement("a");
    row.className = "ytcm-qp-row" + (isCurrent ? " current" : "");
    row.href = "/watch?v=" + item.id;
    row.title = item.title;

    const index = document.createElement("span");
    index.className = "ytcm-qp-index";
    index.textContent = isCurrent ? "\u25B6" : String(position + 1);

    const image = document.createElement("img");
    image.className = "ytcm-qp-thumb";
    image.loading = "lazy";
    image.alt = "";
    image.src = item.thumbnail || YTCM.thumb(item.id);

    const meta = document.createElement("div");
    meta.className = "ytcm-qp-meta";

    const title = document.createElement("div");
    title.className = "ytcm-qp-name";
    title.textContent = item.title;

    const channel = document.createElement("div");
    channel.className = "ytcm-qp-sub";
    channel.textContent = item.channel;

    meta.append(title, channel);
    row.append(index, image, meta);

    row.addEventListener("click", (event) => {
      event.preventDefault();
      goToVideo(item.id);
    });

    return row;
  }

  function render(queue, index, host) {
    let panel = document.getElementById(PANEL_ID);
    if (!panel) {
      panel = document.createElement("div");
      panel.id = PANEL_ID;
    }
    panel.textContent = "";

    const header = document.createElement("div");
    header.className = "ytcm-qp-head";

    const heading = document.createElement("div");
    heading.className = "ytcm-qp-heading";

    const title = document.createElement("div");
    title.className = "ytcm-qp-title";
    title.textContent = queue.title || "Category";

    const count = document.createElement("div");
    count.className = "ytcm-qp-count";
    count.textContent = `${index + 1} / ${queue.items.length}`;

    heading.append(title, count);

    const stop = document.createElement("button");
    stop.type = "button";
    stop.className = "ytcm-qp-btn";
    stop.textContent = "Stop";
    stop.title = "End the queue, restore YouTube autoplay and go back to Subscriptions";
    stop.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      stopQueue({ navigate: true });
    });

    // Playlist-style step controls, next to the position readout.
    const prev = document.createElement("button");
    prev.type = "button";
    prev.className = "ytcm-qp-btn ytcm-qp-step";
    prev.textContent = "\u23EE";
    prev.title = "Previous video in the queue (Shift+P)";
    prev.disabled = index === 0;
    prev.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      step(-1);
    });

    const next = document.createElement("button");
    next.type = "button";
    next.className = "ytcm-qp-btn ytcm-qp-step";
    next.textContent = "\u23ED";
    next.title = "Next video in the queue (Shift+N)";
    next.disabled = index >= queue.items.length - 1;
    next.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      step(1);
    });

    const controls = document.createElement("div");
    controls.className = "ytcm-qp-controls";
    controls.append(prev, next, stop);

    header.append(heading, controls);
    panel.append(header);

    const list = document.createElement("div");
    list.className = "ytcm-qp-list";

    const fragment = document.createDocumentFragment();
    queue.items.forEach((item, position) => {
      fragment.append(makeRow(item, position, position === index));
    });
    list.append(fragment);
    panel.append(list);

    // In the real right column we go above "Up next"; as a flex column of the
    // watch layout we must be the last child, beside #primary.
    if (host.id === "columns") host.appendChild(panel);
    else host.insertBefore(panel, host.firstChild);

    const currentRow = panel.querySelector(".ytcm-qp-row.current");
    if (currentRow) {
      currentRow.scrollIntoView({ block: "nearest" });
    }
  }

  // -------------------------------------------------------------------------
  // Queue control
  // -------------------------------------------------------------------------
  /**
   * Navigate a feed inside YouTube (no page reload). Falls back to a plain
   * location change if the app does not route the endpoint.
   */
  function goToFeed(url, browseId) {
    const app = document.querySelector("ytd-app");
    if (!app) {
      location.assign(url);
      return;
    }
    const detail = {
      endpoint: {
        commandMetadata: {
          webCommandMetadata: {
            url,
            webPageType: "WEB_PAGE_TYPE_BROWSE",
            rootVe: 83769,
          },
        },
        browseEndpoint: { browseId },
      },
    };
    try {
      app.dispatchEvent(
        new CustomEvent("yt-navigate", { detail, bubbles: true, composed: true })
      );
    } catch (error) {
      console.warn("[YTCM] feed navigation failed, falling back", error);
      location.assign(url);
    }
  }

  /**
   * End the queue. `navigate` is only set by the Stop button: when the queue
   * simply runs out, the viewer stays on the last video.
   */
  async function stopQueue(options) {
    const navigate = Boolean(options && options.navigate);
    try {
      const queue = await YTCM.getQueue();
      if (queue && queue.autonavDisabled) restoreAutonav();
      await YTCM.clearQueue();
    } finally {
      const panel = document.getElementById(PANEL_ID);
      if (panel) panel.remove();
      clearReserve();
      if (navigate) goToFeed("/feed/subscriptions", "FEsubscriptions");
    }
  }

  /**
   * Move the queue by `delta` from the video that is actually playing.
   * Used by the panel's arrows and by Shift+N / Shift+P.
   */
  let stepping = false;

  async function step(delta) {
    if (stepping) return;
    stepping = true;

    try {
      const queue = await YTCM.getQueue();
      if (!queue || !queue.active) return;

      const playing = queue.items.findIndex(
        (item) => item.id === currentVideoId()
      );
      const from = playing === -1 ? queue.index : playing;
      const target = from + delta;

      if (target < 0 || target >= queue.items.length) return;
      if (target === from) return;

      queue.index = target;
      await YTCM.setQueue(queue);
      goToVideo(queue.items[target].id);
    } finally {
      // let YouTube settle before another step can fire
      setTimeout(() => {
        stepping = false;
      }, 600);
    }
  }

  async function advance() {
    // YouTube can fire a second `ended` (its own end-screen path) seconds after
    // the first; without this the queue would skip an item. No real video ends
    // twice inside six seconds.
    if (Date.now() - lastAdvanceAt < 6000) return;

    const queue = await YTCM.getQueue();
    if (!queue || !queue.active) return;

    const index = queue.items.findIndex(
      (item) => item.id === currentVideoId()
    );
    if (index === -1) return;

    const next = index + 1;
    if (next >= queue.items.length) {
      await stopQueue();
      return;
    }

    lastAdvanceAt = Date.now();
    queue.index = next;
    await YTCM.setQueue(queue);
    goToVideo(queue.items[next].id);
  }

  async function sync() {
    if (syncing) {
      // A refresh arrived while one was running; run it again afterwards so the
      // panel never stays a step behind the queue.
      syncAgain = true;
      return;
    }
    syncing = true;

    try {
      const videoId = currentVideoId();
      lastVideoId = videoId;

      const panel = document.getElementById(PANEL_ID);
      const queue = await YTCM.getQueue();

      if (!queue || !queue.active || !videoId) {
        queueKnownInactive = !queue || !queue.active;
        if (panel) panel.remove();
        clearReserve();
        return;
      }

      queueKnownInactive = false;

      const index = queue.items.findIndex((item) => item.id === videoId);
      if (index === -1) {
        // Right after we advance, YouTube's own autoplay can land on a related
        // video before our navigation settles. If so, pull playback back to the
        // queued item once instead of giving up on the queue.
        const racing =
          expectedVideoId &&
          videoId !== expectedVideoId &&
          Date.now() < expectedUntil &&
          correctedFor !== expectedVideoId;

        if (racing) {
          correctedFor = expectedVideoId;
          goToVideo(expectedVideoId);
          return;
        }

        // Otherwise the viewer chose another video; stay out of the way.
        if (panel) panel.remove();
        return;
      }

      if (queue.index !== index) {
        queue.index = index;
        await YTCM.setQueue(queue);
      }

      // Prefer YouTube's right column; if that column is unusable, become a
      // fixed-width flex item in YouTube's own two-column container; only float
      // over the page when there is no such container.
      const natural = panelHost();
      if (natural) lastNaturalSeenAt = Date.now();
      const columns = natural ? null : columnHost();

      // YouTube builds the watch page progressively, so a just-loaded page looks
      // column-less for a moment. Give it a beat before switching layout.
      if (!natural && !columns && Date.now() - lastNaturalSeenAt < 1500) {
        return;
      }

      const host = natural || columns || floatingHost();
      setColumnMode(Boolean(columns));
      if (!natural && !columns) positionFloat(host);

      const signature = `${queue.id}|${index}|${queue.items.length}`;
      const existing = document.getElementById(PANEL_ID);
      if (
        !existing ||
        existing.parentElement !== host ||
        existing.dataset.signature !== signature
      ) {
        render(queue, index, host);
        const rendered = document.getElementById(PANEL_ID);
        if (rendered) rendered.dataset.signature = signature;
      }

      const shown = document.getElementById(PANEL_ID);
      if (shown) {
        shown.classList.toggle("ytcm-qp-floating", !natural && !columns);
        shown.classList.toggle("ytcm-qp-column", Boolean(columns));
      }

      // Drop the floating wrapper once the real column is back.
      if (natural) {
        const floatEl = document.getElementById(FLOAT_ID);
        const rendered = document.getElementById(PANEL_ID);
        if (floatEl && (!rendered || !floatEl.contains(rendered))) floatEl.remove();
      }

      ensureAutonavOff(queue);
    } catch (error) {
      console.warn("[YTCM] queue sync failed", error);
    } finally {
      syncing = false;
      if (syncAgain) {
        syncAgain = false;
        scheduleSync();
      }
    }
  }

  function scheduleSync() {
    if (syncScheduled) return;
    syncScheduled = true;
    setTimeout(() => {
      syncScheduled = false;
      sync();
    }, 250);
  }

  // -------------------------------------------------------------------------
  // Wiring
  // -------------------------------------------------------------------------
  document.addEventListener(
    "ended",
    (event) => {
      const target = event.target;
      if (!target || target.tagName !== "VIDEO") return;
      if (document.querySelector(".ad-showing")) return;

      // YouTube keeps other <video> elements around (inline previews, ad
      // leftovers). Only the main player's own video may advance the queue -
      // otherwise a 5-second preview finishing skips a queue item.
      const player = document.getElementById("movie_player");
      if (player && !player.contains(target)) return;
      const main = player && player.querySelector("video.html5-main-video");
      if (main && target !== main) return;

      if (Date.now() < suppressEndedUntil) return;
      advance();
    },
    true
  );

  window.addEventListener("yt-navigate-finish", () => {
    lastVideoId = null;
    queueKnownInactive = false;
    scheduleSync();
  });
  window.addEventListener("yt-page-data-updated", scheduleSync);

  // In fullscreen the watch page's right column is gone, but our panel would
  // keep painting over the video (and flash on every queue transition).
  // YouTube requests fullscreen on <html>, so nothing is clipped for us.
  const syncFullscreen = () => {
    document.documentElement.toggleAttribute("data-ytcm-fullscreen", Boolean(document.fullscreenElement));
  };
  document.addEventListener("fullscreenchange", syncFullscreen);
  syncFullscreen();

  // Any click means the viewer is driving: stop expecting playback to land
  // where we sent it. Our own controls re-arm the expectation afterwards.
  document.addEventListener("click", () => {
    expectedVideoId = null;
  }, true);

  // YouTube's own playlist shortcuts, re-pointed at our queue while it is up.
  // Shift+N / Shift+P are what the player's Next/Previous tooltips advertise.
  document.addEventListener(
    "keydown",
    (event) => {
      if (!event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }
      const key = (event.key || "").toLowerCase();
      if (key !== "n" && key !== "p") return;

      const target = event.target;
      if (
        target &&
        (target.isContentEditable ||
          /^(input|textarea|select)$/i.test(target.tagName || ""))
      ) {
        return;
      }
      if (!document.getElementById(PANEL_ID)) return;

      event.preventDefault();
      event.stopPropagation();
      step(key === "n" ? 1 : -1);
    },
    true
  );

  YTCM.onChange((kind) => {
    if (kind === "queue" || kind === "both") {
      queueKnownInactive = false;
      scheduleSync();
    }
  });

  const observer = new MutationObserver(() => {
    if (queueKnownInactive) return;
    const videoId = currentVideoId();
    if (!document.getElementById(PANEL_ID) || videoId !== lastVideoId) {
      scheduleSync();
    }
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  // Theatre mode and window resizes move the queue between a side column and a
  // bar under the player, and neither of them fires a navigation.
  window.addEventListener("resize", scheduleSync);

  let watchedWatch = null;
  function watchTheatreChanges() {
    const el = document.querySelector("ytd-watch-flexy");
    if (!el || el === watchedWatch) return;
    watchedWatch = el;
    new MutationObserver(scheduleSync).observe(el, {
      attributes: true,
      attributeFilter: ["theater", "fullbleed"],
    });
  }
  watchTheatreChanges();

  // Watchdog: if a queue is active but the panel never appeared (the first sync
  // can run before YouTube has built the right column, and mutations then stop),
  // keep retrying. Costs nothing while the panel is on screen.
  let warnedNoHost = false;
  setInterval(() => {
    if (!currentVideoId()) return;

    // Treat an invisible panel the same as a missing one: another extension can
    // hide the whole column after we rendered into it.
    const panel = document.getElementById(PANEL_ID);
    if (panel && panelVisible(panel)) {
      // On screen. A panel we host ourselves (floating, or a column of our own)
      // is re-checked so it can return to YouTube's column once that works.
      const selfHosted =
        panel.classList.contains("ytcm-qp-floating") ||
        panel.classList.contains("ytcm-qp-column");
      if (!selfHosted) return;

      if (!panelHost()) {
        if (panel.classList.contains("ytcm-qp-floating")) {
          positionFloat(document.getElementById(FLOAT_ID));
        }
        return;
      }
      // fall through: the real column is usable again
    }

    // A queue may have started since the last pass; re-open the observer path.
    queueKnownInactive = false;
    scheduleSync();

    if (!warnedNoHost && !panel && !panelHost()) {
      warnedNoHost = true;
      console.info("[YTCM] right column unavailable; showing the queue as a floating panel");
    }
  }, 2000);

  setTimeout(sync, 800);
})();
