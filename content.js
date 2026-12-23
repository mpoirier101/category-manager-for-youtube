"use strict";

/**
 * YouTube Category Manager — page UI.
 *
 * Sidebar category list, card badges, the channel picker popover, and the
 * category view whose "Play All" button seeds the playback queue.
 */
(() => {
  const VIEW_ID = "ytcm-main-view";
  const SIDEBAR_ID = "ytcm-sidebar-section";
  const POPOVER_ID = "ytcm-popover";
  const WATCH_BTN_ID = "ytcm-watch-tag";
  const CHANNEL_BTN_ID = "ytcm-channel-tag";

  const CARD_SELECTOR =
    "ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, ytd-compact-video-renderer, ytd-rich-grid-media, yt-lockup-view-model, div.yt-lockup-view-model";
  const THUMB_SELECTOR =
    "a#thumbnail, a.yt-lockup-view-model__content-image, a.ytd-thumbnail, yt-image a, a[href*='/watch?v='], a[href*='/shorts/']";
  const CHANNEL_SELECTOR =
    "#channel-name a, ytd-channel-name a, yt-content-metadata-view-model a[href^='/@'], a.yt-lockup-metadata-view-model__author, a[href^='/@'], a[href^='/channel/']";

  let activeCategoryId = null;
  let categoryVideos = [];
  let viewToken = 0;
  let popoverSelector = null;
  let tickScheduled = false;
  let lastPaint = null;
  let lastPagePass = 0;
  // Category grid order: "newest" (YouTube's default) or "oldest".
  let categorySort = "newest";

  // Per-card caches. YouTube recycles its renderers, so every cached element is
  // validated with isConnected before use; a recycled card simply re-queries.
  const cardRefs = new WeakMap();
  function cardRef(card) {
    let refs = cardRefs.get(card);
    if (!refs) {
      refs = {};
      cardRefs.set(card, refs);
    }
    return refs;
  }

  // Above this percentage of a video watched, it counts as "seen".
  const WATCHED_THRESHOLD = 10;

  // Feed filters, toggled from the toolbar popup.
  const FILTERS_KEY = "ytcm_filters_v1";
  const SETTINGS_KEY = "ytcm_settings_v1";
  const LEGACY_WATCHED_KEY = "ytcm_hide_watched";
  const FILTER_DEFAULTS = {
    hideWatched: true,
    hideMembersOnly: false,
    hideShorts: true,
    hideSections: false,
    hideLiveChat: true,
    hideUpcoming: false,
  };
  let filters = { ...FILTER_DEFAULTS };

  // Live chat is hidden with a root attribute so the CSS can also collapse the
  // fullscreen panel column that just held the chat - hiding only the chat frame
  // leaves the player the same width and a black column beside it.
  function applyLiveChatFilter() {
    const root = document.documentElement;
    const wanted = Boolean(filters.hideLiveChat);
    // Only touch the DOM when it actually changes; a pass runs several times a
    // second and an attribute write wakes YouTube's own observers.
    if (root.hasAttribute("data-ytcm-hide-chat") !== wanted) {
      root.toggleAttribute("data-ytcm-hide-chat", wanted);
    }
  }

  async function loadFilters() {
    try {
      const stored = await chrome.storage.local.get([FILTERS_KEY, LEGACY_WATCHED_KEY]);
      filters = { ...FILTER_DEFAULTS, ...(stored[FILTERS_KEY] || {}) };
      if (!stored[FILTERS_KEY] && typeof stored[LEGACY_WATCHED_KEY] === "boolean") {
        filters.hideWatched = stored[LEGACY_WATCHED_KEY];
      }
    } catch (error) {
      // keep the defaults
    }
  }

  function saveFilters() {
    chrome.storage.local.set({ [FILTERS_KEY]: filters }).catch(() => {});
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // -------------------------------------------------------------------------
  // Small helpers
  // -------------------------------------------------------------------------
  function extractVideoId(href) {
    if (!href) return null;
    try {
      const url = new URL(href, location.origin);
      if (url.pathname === "/watch") return url.searchParams.get("v");
      const short = url.pathname.match(/^\/shorts\/([\w-]{6,})/);
      if (short) return short[1];
    } catch (error) {
      return null;
    }
    return null;
  }

  function selectorFromLink(linkEl) {
    if (!linkEl) return { name: "", handle: null, id: null };
    const href = linkEl.getAttribute("href") || "";
    const handleMatch = href.match(/^\/(@[\w.-]+)/);
    const idMatch = href.match(/^\/channel\/(UC[\w-]{22})/);
    return {
      name: (linkEl.textContent || "").trim(),
      handle: handleMatch ? handleMatch[1] : null,
      id: idMatch ? idMatch[1] : null,
    };
  }

  function selectorFromBadge(badge) {
    return {
      name: badge.dataset.ytcmName || "",
      handle: badge.dataset.ytcmHandle || null,
      id: badge.dataset.ytcmId || null,
    };
  }

  function categoryIdsFor(selector) {
    const entry = YTCM.findChannel(selector);
    return (entry && entry.categoryIds) || [];
  }

  /** Categories A→Z, case-insensitive, ties broken by creation time. */
  function sortedCategories() {
    return YTCM.state.categories.slice().sort((a, b) => {
      const byName = String(a.name).localeCompare(String(b.name), undefined, {
        sensitivity: "base",
      });
      if (byName !== 0) return byName;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
  }

  /**
   * True when a feed page is actually on screen. YouTube keeps `ytd-browse`
   * mounted but hidden after an in-app navigation to a video, so presence alone
   * is not enough — that leftover used to make "All channels (feed)" a no-op on
   * video pages.
   */
  function isBrowsePage() {
    if (location.pathname === "/watch") return false;
    if (/^\/(shorts|live)\//.test(location.pathname)) return false;

    const browse = document.querySelector("ytd-browse");
    if (!browse) return false;
    if (getComputedStyle(browse).display === "none") {
      // We hide it ourselves while the category view is open; that still counts.
      return Boolean(document.getElementById(VIEW_ID));
    }
    return true;
  }

  function stripUrlParam(name) {
    const url = new URL(location.href);
    if (!url.searchParams.has(name)) return;
    url.searchParams.delete(name);
    history.replaceState(history.state, "", url.toString());
  }

  // -------------------------------------------------------------------------
  // Sidebar
  // -------------------------------------------------------------------------
  /**
   * Where the Categories section lives: inside YouTube's guide, never anywhere
   * else. A bare `#sections` also exists in the page flow (the watch page's own
   * sections), and injecting there dropped the whole list into the page body,
   * below the video - the panel that "slipped below".
   */
  function sidebarHost() {
    const host =
      document.querySelector("#guide-inner-content #sections") ||
      document.querySelector("ytd-guide-renderer #sections") ||
      document.querySelector("tp-yt-app-drawer #sections");

    if (!host || !host.isConnected) return null;
    // Refuse anything that is not part of the guide.
    const guide = host.closest("ytd-guide-renderer, tp-yt-app-drawer, #guide");
    return guide ? host : null;
  }

  function ensureSidebar() {
    const host = sidebarHost();
    const existing = document.getElementById(SIDEBAR_ID);

    if (!host) {
      // No guide on this page (it is collapsed on video pages). Never leave the
      // list floating in the page body - it used to end up below the video.
      if (existing && !existing.closest("ytd-guide-renderer, tp-yt-app-drawer, #guide")) {
        existing.remove();
      }
      return;
    }

    if (existing) {
      // YouTube rebuilds the guide when it navigates; keep our section in the
      // guide that is on screen now instead of a detached or stale one.
      if (existing.parentElement !== host) host.prepend(existing);
      return;
    }

    const section = document.createElement("div");
    section.id = SIDEBAR_ID;
    section.innerHTML = `
      <div class="ytcm-header">
        <span>Categories</span>
        <div class="ytcm-header-actions">
          <span class="ytcm-sync-dot" id="ytcm-sync-dot" data-state="idle" title="Sync"></span>
          <button class="ytcm-icon-btn" id="ytcm-add-toggle" title="New category">+</button>
        </div>
      </div>
      <div class="ytcm-new-form" id="ytcm-new-form">
        <input type="text" class="ytcm-new-input" id="ytcm-new-input" placeholder="Category name..." maxlength="32" />
        <button class="ytcm-save-btn" id="ytcm-new-save">Add</button>
      </div>
      <ul class="ytcm-cat-list" id="ytcm-cat-list"></ul>
    `;

    host.prepend(section);
    bindSidebar(section);
    renderSidebar();
  }

  function bindSidebar(section) {
    const form = section.querySelector("#ytcm-new-form");
    const input = section.querySelector("#ytcm-new-input");

    section.querySelector("#ytcm-add-toggle").addEventListener("click", () => {
      form.classList.toggle("active");
      if (form.classList.contains("active")) input.focus();
    });

    const submit = () => {
      const name = input.value.trim();
      if (!name) return;
      const category = YTCM.createCategory(name);
      input.value = "";
      form.classList.remove("active");
      if (!category) return;
      YTCM.persist().then(() => renderSidebar());
    };

    section.querySelector("#ytcm-new-save").addEventListener("click", submit);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") submit();
      if (event.key === "Escape") form.classList.remove("active");
    });

    // Sync state next to the header buttons: silent when all is well, explicit
    // when Chrome Sync is unavailable or a write failed.
    if (YTCM.sync) {
      YTCM.sync.onStatus((status) => {
        const dot = section.querySelector("#ytcm-sync-dot");
        if (!dot || !status) return;
        dot.dataset.state = status.state;
        dot.title =
          status.state === "error"
            ? "Sync failed: " + (status.error || "unknown error")
            : status.state === "unavailable"
              ? "Chrome Sync is unavailable - categories stay on this computer"
              : status.state === "syncing"
                ? "Syncing with your other computers..."
                : "Categories sync through Chrome Sync";
      });
    }
  }

  function renderSidebar() {
    const list = document.getElementById("ytcm-cat-list");
    if (!list) return;

    const counts = new Map();
    Object.values(YTCM.state.channels).forEach((channel) => {
      (channel.categoryIds || []).forEach((categoryId) => {
        counts.set(categoryId, (counts.get(categoryId) || 0) + 1);
      });
    });

    list.textContent = "";

    const allItem = document.createElement("li");
    allItem.className = "ytcm-cat-item" + (activeCategoryId ? "" : " active");
    const allName = document.createElement("span");
    allName.className = "ytcm-cat-name";
    allName.textContent = "All channels (feed)";
    allItem.append(allName);
    allItem.addEventListener("click", () => clearCategoryFilter());
    list.append(allItem);

    sortedCategories().forEach((category) => {
      const item = document.createElement("li");
      item.className =
        "ytcm-cat-item" + (activeCategoryId === category.id ? " active" : "");
      item.title = category.name;

      const name = document.createElement("span");
      name.className = "ytcm-cat-name";
      name.textContent = category.name;

      const meta = document.createElement("div");
      meta.className = "ytcm-cat-meta";

      const count = document.createElement("span");
      count.className = "ytcm-cat-count";
      count.textContent = String(counts.get(category.id) || 0);

      const remove = document.createElement("button");
      remove.className = "ytcm-del-btn";
      remove.type = "button";
      remove.title = "Delete category";
      remove.textContent = "\u2715";
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        if (!confirm(`Delete category "${category.name}"?`)) return;
        YTCM.deleteCategory(category.id);
        // Tell sync this was a deliberate deletion, so it travels as a tombstone
        // and cannot come back from the other computer.
        if (YTCM.sync) YTCM.sync.noteDeleted("cat", category.id);
        if (activeCategoryId === category.id) clearCategoryFilter();
        YTCM.persist().then(() => {
          renderSidebar();
          updateAllBadges();
        });
      });

      const rename = document.createElement("button");
      rename.className = "ytcm-edit-btn";
      rename.type = "button";
      rename.title = "Rename category";
      rename.textContent = "\u270E";
      rename.addEventListener("click", (event) => {
        event.stopPropagation();
        beginRenameCategory(item, name, category);
      });

      meta.append(count, rename, remove);
      item.append(name, meta);
      item.addEventListener("click", () => activateCategory(category.id));
      list.append(item);
    });
  }

  /**
   * Inline rename: the name span becomes an input. Enter (or leaving the
   * field) saves; Escape cancels. The name is the category's only label, so it
   * is the same text the sidebar, the view header and the picker show.
   */
  function beginRenameCategory(item, nameSpan, category) {
    if (item.querySelector(".ytcm-cat-name-input")) return;

    const input = document.createElement("input");
    input.className = "ytcm-cat-name-input";
    input.value = category.name;
    input.maxLength = 32;
    input.setAttribute("aria-label", "Category name");
    nameSpan.replaceWith(input);
    input.focus();
    input.select();

    let finished = false;
    const finish = (save) => {
      if (finished) return;
      finished = true;
      const value = input.value.trim();
      const renamed =
        save && value && value !== category.name
          ? YTCM.renameCategory(category.id, value)
          : null;
      if (renamed) {
        YTCM.persist().then(() => {
          renderSidebar();
          updateAllBadges();
          if (activeCategoryId === category.id) showCategoryView(category.id);
        });
      } else {
        renderSidebar();
      }
    };

    input.addEventListener("click", (event) => event.stopPropagation());
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        finish(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));
  }

  

  // -------------------------------------------------------------------------
  // Card badges
  // -------------------------------------------------------------------------
  function updateBadge(badge) {
    const entry = YTCM.findChannel(selectorFromBadge(badge));
    const count = entry ? (entry.categoryIds || []).length : 0;
    if (count > 0) {
      badge.classList.add("has-cats");
      badge.textContent = "\u2605 " + count;
      badge.title = `Channel: ${badge.dataset.ytcmName || "unknown"} (categorised)`;
    } else {
      badge.classList.remove("has-cats");
      badge.textContent = "+ Tag";
      badge.title = `Channel: ${badge.dataset.ytcmName || "unknown"} (uncategorised)`;
    }
  }

  function updateAllBadges() {
    document.querySelectorAll(".ytcm-tag-trigger").forEach(updateBadge);
  }

  function applyChannelToBadge(badge, channel) {
    badge.dataset.ytcmName = channel.name;
    badge.dataset.ytcmHandle = channel.handle || "";
    badge.dataset.ytcmId = channel.id || "";
    updateBadge(badge);
  }

  /**
   * The channel-name link that is actually on screen.
   *
   * A card carries the same byline more than once: the list layout hides the
   * one inside ytd-video-meta-block at 0×0 and the visible copy lives in
   * #channel-info. The avatar (a#channel-thumbnail) also matches the channel
   * selector but has no text, so it is skipped here.
   */
  function visibleChannelLink(card) {
    const links = card.querySelectorAll(CHANNEL_SELECTOR);
    let fallback = null;
    for (const link of links) {
      if (!(link.textContent || "").trim()) continue;
      if (!fallback) fallback = link;
      const rect = link.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return link;
    }
    return fallback;
  }

  /**
   * Where the tag chip goes: immediately after the channel-name block, so it
   * sits beside the name and is never covered by YouTube's hover preview.
   */
  function channelChipHost(link) {
    let node = link;
    for (let depth = 0; node && depth < 6; depth += 1) {
      const tag = node.tagName ? node.tagName.toLowerCase() : "";
      if (
        tag === "ytd-channel-name" ||
        tag === "yt-content-metadata-view-model" ||
        tag === "yt-lockup-metadata-view-model" ||
        node.id === "channel-name"
      ) {
        if (node.parentElement) return node.parentElement;
        break;
      }
      node = node.parentElement;
    }
    return link.parentElement;
  }

  /**
   * Shorts: the shelf that YouTube injects into feeds (portrait cards), plus any
   * stray Shorts item that appears outside such a shelf.
   */
  function applyShortsFilter() {
    const shelves = document.querySelectorAll(
      "ytd-reel-shelf-renderer, ytd-rich-section-renderer, ytd-shelf-renderer"
    );

    for (const shelf of shelves) {
      const looksLikeShorts =
        shelf.tagName.toLowerCase() === "ytd-reel-shelf-renderer" ||
        Boolean(shelf.querySelector('ytd-reel-item-renderer, a[href*="/shorts/"]'));
      if (!looksLikeShorts) continue;

      if (filters.hideShorts) {
        if (shelf.dataset.ytcmShorts !== "1") shelf.dataset.ytcmShorts = "1";
      } else if (shelf.dataset.ytcmShorts === "1") {
        delete shelf.dataset.ytcmShorts;
      }
    }

    // Shorts that render on their own (search results, channel grids).
    for (const item of document.querySelectorAll("ytd-reel-item-renderer")) {
      if (filters.hideShorts) {
        if (item.dataset.ytcmShorts !== "1") item.dataset.ytcmShorts = "1";
      } else if (item.dataset.ytcmShorts === "1") {
        delete item.dataset.ytcmShorts;
      }
    }
  }

  /** True when the card's thumbnail carries YouTube's "Members only" badge. */
  function isMembersOnly(card) {
    const scope =
      card.querySelector("yt-thumbnail-view-model, yt-lockup-view-model__content-image, #thumbnail") ||
      card;
    for (const badge of scope.querySelectorAll(
      "yt-thumbnail-badge-view-model, ytd-badge-supported-renderer, badge-shape, yt-thumbnail-bottom-overlay-view-model span"
    )) {
      const text = (badge.textContent || "").trim();
      if (text.length <= 20 && /^members[\s-]*only$/i.test(text)) return true;
    }
    return false;
  }

  /**
   * Upcoming premieres carry an "Upcoming" badge on the thumbnail and a
   * "Notify me" button. Matched by their exact text so a video merely titled
   * "Notify me" is not caught.
   */
  function isUpcomingCard(card) {
    const targets = card.querySelectorAll(
      "yt-thumbnail-badge-view-model, ytd-badge-supported-renderer, badge-shape, yt-flexible-actions-view-model button"
    );
    for (const el of targets) {
      const text = (el.textContent || "").trim();
      if (/^(upcoming|notify me)$/i.test(text)) return true;
    }
    return false;
  }

  /**
   * Hide cards according to the popup filters: watched past the threshold, and
   * membership-only videos. Restores anything this function hid earlier when its
   * filter is switched off.
   */
  function applyCardFilters(card) {
    // Nested renderers (rich item > lockup) would otherwise leave an empty cell.
    const refs = cardRef(card);
    if (refs.nested === undefined) {
      refs.nested = Boolean(card.parentElement && card.parentElement.closest(CARD_SELECTOR));
    }
    if (refs.nested) return;

    let hide = false;

    if (filters.hideWatched) {
      // The segment is cached: only its inline width matters, and re-querying
      // it for every card on every pass was a large part of the old cost.
      let segment = refs.segment;
      if (!segment || !segment.isConnected) {
        segment = card.querySelector(
          ".ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment"
        );
        refs.segment = segment || null;
      }
      const pct = segment ? parseFloat(segment.style.width || "0") : 0;
      hide = Number.isFinite(pct) && pct > WATCHED_THRESHOLD;
    }

    if (!hide && filters.hideMembersOnly) {
      hide = isMembersOnly(card);
    }

    if (!hide && filters.hideUpcoming) {
      hide = isUpcomingCard(card);
    }

    if (hide) {
      if (card.dataset.ytcmHidden !== "1") card.dataset.ytcmHidden = "1";
      return;
    }
    if (card.dataset.ytcmHidden === "1") {
      delete card.dataset.ytcmHidden;
    }
  }

  /**
   * "Latest" and "Most relevant" section headers in the Subscriptions feed. The
   * heading is the reliable hook; the container above it differs by layout, so
   * hide the shelf when it wraps the heading, otherwise just the header block.
   */
  const SECTION_HEADINGS = /^(latest|most relevant)$/i;

  function applySectionFilters() {
    const headings = document.querySelectorAll(
      "ytd-shelf-renderer #title-container h2, ytd-shelf-renderer h2#title, .grid-subheader h2, ytd-rich-section-renderer h2"
    );

    for (const heading of headings) {
      const text = (heading.textContent || "").trim();
      const matches = SECTION_HEADINGS.test(text);
      const header = heading.closest(".grid-subheader, #title-container, #dismissible");
      const shelf = heading.closest("ytd-shelf-renderer, ytd-rich-section-renderer");
      // Hide the whole shelf when there is one: hiding only the header would
      // leave its empty box behind, and on richer layouts the shelf wraps the
      // videos too.
      const target = shelf || header;
      if (!target) continue;

      if (matches && filters.hideSections) {
        if (target.dataset.ytcmSection !== "1") target.dataset.ytcmSection = "1";
      } else if (target.dataset.ytcmSection === "1") {
        // Switch off (or the heading changed): put it back exactly as found.
        delete target.dataset.ytcmSection;
      }
    }
  }

  /**
   * Compact lockups (the watch page's right column) print the channel as plain
   * text, so there is no link to hang the chip on. Read the name from the
   * avatar's aria-label and hang the chip beside the name itself.
   */
  function metadataChannel(card) {
    const avatar = card.querySelector('[aria-label^="Go to channel "]');
    if (!avatar) return null;

    const name = avatar
      .getAttribute("aria-label")
      .replace(/^Go to channel\s+/i, "")
      .trim();
    if (!name) return null;

    const block = avatar.closest("yt-lockup-metadata-view-model");
    const nameSpan = block
      ? block.querySelector("yt-content-metadata-view-model span.ytAttributedStringHost")
      : null;

    return {
      channel: { name, handle: null, id: null },
      host: nameSpan ? nameSpan.parentElement : null,
    };
  }

  function scanVideoCards() {
    document.querySelectorAll(CARD_SELECTOR).forEach((card) => {
      applyCardFilters(card);

      const refs = cardRef(card);
      let thumbLink = refs.thumb;
      if (!thumbLink || !thumbLink.isConnected) {
        thumbLink = card.querySelector(THUMB_SELECTOR);
        refs.thumb = thumbLink || null;
      }
      if (!thumbLink) return;

      const videoId = extractVideoId(thumbLink.getAttribute("href"));
      if (!videoId) return;

      // Fast path: the chip is there and this card still shows the same video.
      // The old code walked the channel link and called getBoundingClientRect
      // for every card on every pass, even when nothing had changed.
      let existing = refs.chip;
      if (!existing || !existing.isConnected) {
        existing = card.querySelector(".ytcm-tag-trigger");
        refs.chip = existing || null;
      }
      if (existing && card.dataset.ytcmVideo === videoId) return;

      // The chip lives next to the channel name. YouTube's inline preview
      // covers the thumbnail within a few hundred ms of hovering, so a
      // badge over the thumbnail can never be seen or clicked.
      let channel;
      let host;

      const channelLink = visibleChannelLink(card);
      if (channelLink) {
        channel = selectorFromLink(channelLink);
        host = channelChipHost(channelLink);
      } else {
        const compact = metadataChannel(card);
        if (!compact) return;
        channel = compact.channel;
        host = compact.host;
      }
      if (!host) return;

      // YouTube recycles these renderers. When a card starts showing a
      // different video, refresh it instead of skipping it forever — and
      // re-run once the channel name has actually rendered.
      if (existing) {
        if (channel.name) applyChannelToBadge(existing, channel);
        if (existing.parentElement !== host) {
          const parentRect = existing.parentElement
            ? existing.parentElement.getBoundingClientRect()
            : null;
          const hidden =
            !parentRect || (parentRect.width === 0 && parentRect.height === 0);
          if (hidden) host.appendChild(existing);
        }
        card.dataset.ytcmVideo = videoId;
        return;
      }

      const badge = document.createElement("button");
      badge.type = "button";
      badge.className = "ytcm-tag-trigger";
      applyChannelToBadge(badge, channel);

      badge.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        openCategoryPopover(badge, selectorFromBadge(badge));
      });

      host.appendChild(badge);
      refs.chip = badge;
      card.dataset.ytcmVideo = videoId;
    });
  }

  // -------------------------------------------------------------------------
  // Channel picker popover
  // -------------------------------------------------------------------------
  function ensurePopover() {
    let popover = document.getElementById(POPOVER_ID);
    if (popover) return popover;

    popover = document.createElement("div");
    popover.id = POPOVER_ID;
    popover.innerHTML = `
      <div class="ytcm-pop-title" id="ytcm-pop-title">Channel</div>
      <div class="ytcm-pop-list" id="ytcm-pop-list"></div>
      <div class="ytcm-pop-quick-add">
        <input type="text" class="ytcm-new-input" id="ytcm-pop-input" placeholder="New category..." maxlength="32" />
        <button class="ytcm-save-btn" id="ytcm-pop-add" type="button">+</button>
      </div>
    `;
    document.body.appendChild(popover);

    const input = popover.querySelector("#ytcm-pop-input");

    const quickCreate = () => {
      const name = input.value.trim();
      if (!name || !popoverSelector) return;
      const category = YTCM.createCategory(name);
      input.value = "";
      if (!category) return;
      assignCategory(category.id, true);
    };

    popover.querySelector("#ytcm-pop-add").addEventListener("click", quickCreate);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") quickCreate();
    });

    document.addEventListener(
      "click",
      (event) => {
        if (!popover.classList.contains("open")) return;
        if (popover.contains(event.target)) return;
        if (event.target.closest(".ytcm-tag-trigger, #ytcm-watch-tag")) return;
        popover.classList.remove("open");
      },
      true
    );

    return popover;
  }

  function closePopover() {
    const popover = document.getElementById(POPOVER_ID);
    if (popover) popover.classList.remove("open");
  }

  function assignCategory(categoryId, assigned) {
    if (!popoverSelector) return;
    const entry = YTCM.upsertChannel(popoverSelector);
    YTCM.setChannelCategory(entry, categoryId, assigned);
    updateBadgeLabels();
    // One choice is enough: close the picker instead of leaving it open.
    closePopover();
    YTCM.persist().then(() => {
      renderSidebar();
      updateAllBadges();
      // Membership changed: an open category view must follow it.
      if (activeCategoryId) showCategoryView(activeCategoryId);
    });

    // A card usually knows only the @handle. Upgrade the entry to its permanent
    // UC id in the background, so one channel is never stored under two keys -
    // without making the click wait for a channel-page fetch.
    upgradeChannelId(entry);
  }

  const upgrading = new Set();

  function upgradeChannelId(entry) {
    if (!entry || YTCM.isChannelId(entry.id)) return;
    const selector = { id: entry.id || null, handle: entry.handle || null, name: entry.name || "" };
    const key = selector.handle || selector.name;
    if (!key || upgrading.has(key)) return;
    upgrading.add(key);

    Promise.resolve(YTCM.resolveChannelId(entry))
      .then((id) => {
        if (!id) return;
        // The entry object is replaced whenever storage echoes back, so look the
        // channel up again and make sure the id landed on the live copy.
        const live = YTCM.findChannel({ id }) || YTCM.findChannel(selector);
        if (live && live.id !== id) {
          live.id = id;
          live.updatedAt = Date.now();
          YTCM.reindex();
        }
        return YTCM.persist();
      })
      .then(() => {
        renderSidebar();
        updateAllBadges();
        if (activeCategoryId) showCategoryView(activeCategoryId);
      })
      .catch(() => {})
      .finally(() => upgrading.delete(key));
  }

  function updateBadgeLabels() {
    const watchButton = document.getElementById(WATCH_BTN_ID);
    if (watchButton) {
      const channel = YTCM.watchPageChannel();
      if (channel) {
        const entry = YTCM.findChannel(channel);
        const count = entry ? (entry.categoryIds || []).length : 0;
        watchButton.textContent = count > 0 ? "\u2605 " + count : "+ Tag";
        watchButton.classList.toggle("has-cats", count > 0);
        watchButton.title = count > 0
          ? "Channel is in " + count + " categor" + (count === 1 ? "y" : "ies")
          : "Add this channel to a category";
      }
    }

    const channelButton = document.getElementById(CHANNEL_BTN_ID);
    if (channelButton) {
      const identity = channelPageIdentity();
      if (identity) {
        const entry = YTCM.findChannel(identity);
        const count = entry ? (entry.categoryIds || []).length : 0;
        channelButton.textContent = count > 0 ? "\u2605 " + count : "+ Tag";
        channelButton.classList.toggle("has-cats", count > 0);
        channelButton.title = count > 0
          ? "Channel is in " + count + " categor" + (count === 1 ? "y" : "ies")
          : "Add this channel to a category";
      }
    }
  }

  /**
   * The channel a channel page belongs to. The Videos / Shorts / Playlists tabs
   * show only this channel's videos, so there is no per-card channel name to
   * hang a chip on - and some channels have no Home tab at all. The canonical
   * link carries the UC id and the path carries the handle, so no fetch is
   * needed to identify it.
   */
  function channelPageIdentity() {
    if (!/^\/(@|channel\/|c\/|user\/)/.test(location.pathname)) return null;

    const canonical = document.querySelector('link[rel="canonical"]');
    const byId = canonical && canonical.href.match(/\/channel\/(UC[\w-]{22})/);
    const byHandle = location.pathname.match(/^\/(@[\w.-]+)/);
    const name = (document.title || "").replace(/\s*-\s*YouTube\s*$/i, "").trim();

    const identity = {
      id: byId ? byId[1] : null,
      handle: byHandle ? byHandle[1] : null,
      name: name || null,
    };
    if (!identity.id && !identity.handle && !identity.name) return null;
    return identity;
  }

  function ensureChannelPageButton() {
    const identity = channelPageIdentity();
    if (!identity) return;

    const existing = document.getElementById(CHANNEL_BTN_ID);
    if (existing) {
      // YouTube rebuilds the header on tab changes; keep the button inside it.
      const actions = document.querySelector(
        "yt-page-header-view-model yt-flexible-actions-view-model, #page-header yt-flexible-actions-view-model"
      );
      if (actions && !actions.contains(existing)) actions.append(existing);
      updateBadgeLabels();
      return;
    }

    const subscribe = document.querySelector(
      "yt-page-header-view-model yt-subscribe-button-view-model, #page-header yt-subscribe-button-view-model, #subscribe-button"
    );
    const action = subscribe && subscribe.closest(".ytFlexibleActionsViewModelAction");
    const actions =
      action && action.parentElement
        ? action.parentElement
        : document.querySelector("yt-page-header-view-model yt-flexible-actions-view-model");
    if (!actions) return;

    const button = document.createElement("button");
    button.id = CHANNEL_BTN_ID;
    button.type = "button";
    button.className = "ytcm-watch-btn ytcm-channel-btn";
    button.textContent = "+ Tag";

    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openCategoryPopover(button, channelPageIdentity() || identity);
    });

    if (action && action.parentElement) {
      const wrapper = document.createElement("div");
      wrapper.className = action.className;
      wrapper.append(button);
      action.after(wrapper);
    } else {
      actions.append(button);
    }
    updateBadgeLabels();
  }

  // -------------------------------------------------------------------------
  // Channel "Videos" tab: Play all
  // -------------------------------------------------------------------------
  const CHANNEL_PLAYALL_ID = "ytcm-channel-playall";

  function onChannelVideosTab() {
    return /^\/(@[\w.-]+|channel\/UC[\w-]{22})\/videos\/?$/.test(location.pathname);
  }

  /** The cards actually on screen, in YouTube's current order. */
  function channelTabVideos() {
    const identity = channelPageIdentity();
    const channelName = (identity && identity.name) || "Channel";
    const out = [];
    const seen = new Set();
    for (const card of document.querySelectorAll(
      "ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer"
    )) {
      if (card.dataset.ytcmHidden === "1") continue;
      const link = card.querySelector('a[href*="/watch?v="]');
      if (!link) continue;
      const id = extractVideoId(link.getAttribute("href"));
      if (!id || seen.has(id)) continue;
      if (card.querySelector('a[href*="/shorts/"]')) continue;
      seen.add(id);
      const titleEl = card.querySelector("#video-title, a#video-title, h3");
      const title = ((titleEl && titleEl.textContent) || "").trim() || "Untitled";
      out.push({ id, title, channel: channelName, thumbnail: YTCM.thumb(id) });
    }
    return out;
  }

  async function startChannelPlayAll(button) {
    const videos = channelTabVideos();
    if (videos.length === 0) {
      alert("No videos to play on this tab.");
      return;
    }
    const identity = channelPageIdentity();
    const original = button.textContent;
    button.disabled = true;
    button.textContent = "Preparing\u2026";
    try {
      await YTCM.startQueue(videos, (identity && identity.name) || "Channel", null);
      location.assign("/watch?v=" + videos[0].id);
    } catch (error) {
      console.error("[YTCM] channel Play all failed", error);
      alert("Could not start the queue. See the console for details.");
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  }

  function ensureChannelPlayAll() {
    const existing = document.getElementById(CHANNEL_PLAYALL_ID);
    if (!onChannelVideosTab()) {
      if (existing) existing.remove();
      return;
    }
    const holder = document.querySelector(
      "chip-bar-view-model .ytChipBarViewModelChipBarScrollContainer, chip-bar-view-model"
    );
    if (!holder) {
      if (existing) existing.remove();
      return;
    }
    if (existing) {
      if (!holder.contains(existing)) holder.append(existing);
      return;
    }
    const button = document.createElement("button");
    button.id = CHANNEL_PLAYALL_ID;
    button.type = "button";
    button.className = "ytcm-back-btn ytcm-primary ytcm-channel-playall";
    button.textContent = "\u25B6 Play all";
    button.title = "Play the videos shown on this tab";
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      startChannelPlayAll(button);
    });
    holder.append(button);
  }

  function openCategoryPopover(anchorEl, selector) {
    if (!selector || (!selector.name && !selector.id && !selector.handle)) return;

    const popover = ensurePopover();
    popoverSelector = selector;
    popover.querySelector("#ytcm-pop-title").textContent =
      selector.name || "Unknown channel";
    renderPopoverList();
    popover.classList.add("open");

    const rect = anchorEl.getBoundingClientRect();
    const width = 240;
    const left = Math.max(
      10,
      Math.min(rect.left, window.innerWidth - width - 10)
    );
    const top = Math.max(
      10,
      Math.min(rect.bottom + 6, window.innerHeight - 340)
    );
    popover.style.left = left + "px";
    popover.style.top = top + "px";
  }

  function renderPopoverList() {
    const list = document.getElementById("ytcm-pop-list");
    if (!list || !popoverSelector) return;

    list.textContent = "";

    if (YTCM.state.categories.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ytcm-pop-empty";
      empty.textContent = "No categories yet — create one below.";
      list.append(empty);
      return;
    }

    const assigned = new Set(categoryIdsFor(popoverSelector));

    sortedCategories().forEach((category) => {
      const row = document.createElement("label");
      row.className = "ytcm-pop-row";

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = assigned.has(category.id);
      checkbox.addEventListener("change", () => {
        assignCategory(category.id, checkbox.checked);
      });

      const label = document.createElement("span");
      label.textContent = category.name;

      row.append(checkbox, label);
      list.append(row);
    });
  }

  // -------------------------------------------------------------------------
  // Watch page button
  // -------------------------------------------------------------------------
  function ensureWatchPageButton() {
    if (!location.pathname.startsWith("/watch")) return;

    const existing = document.getElementById(WATCH_BTN_ID);
    if (existing) {
      // Keep it beside the Subscribe button if YouTube re-rendered that area.
      const subscribe = document.querySelector("ytd-watch-metadata #subscribe-button");
      if (subscribe && subscribe.parentElement && existing.parentElement !== subscribe.parentElement) {
        subscribe.after(existing);
      }
      updateBadgeLabels();
      return;
    }

    const channel = YTCM.watchPageChannel();
    if (!channel || !channel.name) return;

    const button = document.createElement("button");
    button.id = WATCH_BTN_ID;
    button.type = "button";
    button.className = "ytcm-watch-btn";
    button.textContent = "+ Tag";

    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openCategoryPopover(button, YTCM.watchPageChannel() || channel);
    });

    // Right of Subscribe, like the chip on a card.
    const subscribe = document.querySelector("ytd-watch-metadata #subscribe-button");
    if (subscribe && subscribe.parentElement) {
      subscribe.after(button);
    } else {
      const topRow = document.querySelector("ytd-watch-metadata #top-row");
      if (!topRow) return;
      topRow.append(button);
    }

    updateBadgeLabels();
  }

  // -------------------------------------------------------------------------
  // Category view
  // -------------------------------------------------------------------------
  // While the category view is up it replaces the page in #page-manager, which
  // is a flex row: a sibling left visible (ytd-search after a search, for
  // instance) is squeezed to a sliver beside us. Hide every other child and put
  // back exactly what was there.
  function hideOtherPages(view) {
    const pageManager = document.getElementById("page-manager");
    if (!pageManager) return;
    for (const child of pageManager.children) {
      if (child === view) continue;
      if (child.dataset.ytcmPrevDisplay === undefined) {
        child.dataset.ytcmPrevDisplay = child.style.display || "";
      }
      child.style.display = "none";
    }
  }

  function restoreOtherPages() {
    const pageManager = document.getElementById("page-manager");
    if (!pageManager) return;
    for (const child of pageManager.children) {
      if (child.id === VIEW_ID) continue;
      if (child.dataset.ytcmPrevDisplay === undefined) continue;
      child.style.display = child.dataset.ytcmPrevDisplay;
      delete child.dataset.ytcmPrevDisplay;
    }
  }

  async function ensureViewContainer() {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const pageManager = document.getElementById("page-manager");
      if (pageManager) {
        let container = document.getElementById(VIEW_ID);
        if (!container) {
          container = document.createElement("div");
          container.id = VIEW_ID;
          pageManager.prepend(container);
        }
        hideOtherPages(container);
        return container;
      }
      await sleep(150);
    }
    return null;
  }

  function buildHeader(container, category, subtitle) {
    container.textContent = "";

    const header = document.createElement("div");
    header.className = "ytcm-view-header";

    const titles = document.createElement("div");
    const title = document.createElement("h1");
    title.className = "ytcm-view-title";
    title.textContent = category.name;

    const sub = document.createElement("div");
    sub.className = "ytcm-view-subtitle";
    sub.textContent = subtitle;

    titles.append(title, sub);

    const actions = document.createElement("div");
    actions.className = "ytcm-view-actions";

    header.append(titles, actions);
    container.append(header);
    return actions;
  }

  function makeButton(label, className, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className || "ytcm-back-btn";
    button.textContent = label;
    button.addEventListener("click", onClick);
    return button;
  }

  async function activateCategory(categoryId, options) {
    if (!YTCM.findCategory(categoryId)) return;
    // `inPlace` is used when we are already on the page we navigated to: without
    // it, the load-time activation would navigate to the same URL again and
    // Chrome would reload in a loop.
    const inPlace = Boolean(options && options.inPlace);

    activeCategoryId = categoryId;
    renderSidebar();

    if (!inPlace && !isBrowsePage()) {
      const target = "/?ytcm_cat=" + encodeURIComponent(categoryId);
      const here = location.pathname + location.search;
      if (here !== target) {
        location.assign(target);
        return;
      }
    }
    await showCategoryView(categoryId);
  }

  async function showCategoryView(categoryId, options) {
    const force = Boolean(options && options.force);
    const category = YTCM.findCategory(categoryId);
    if (!category) return;

    const token = ++viewToken;
    const container = await ensureViewContainer();
    if (!container) return;

    const channels = YTCM.categoryChannels(categoryId);

    if (channels.length === 0) {
      buildHeader(container, category, "No channels in this category yet.");
      const empty = document.createElement("div");
      empty.className = "ytcm-empty-state";
      empty.textContent =
        'Hover any video thumbnail and click "+ Tag" to add its channel to this category.';
      container.append(empty);
      return;
    }

    const loading = buildHeader(
      container,
      category,
      `Loading recent videos from ${channels.length} channel${
        channels.length === 1 ? "" : "s"
      }\u2026`
    );
    loading.append(
      makeButton("\u2190 Back to feed", "ytcm-back-btn", clearCategoryFilter)
    );

    const result = await YTCM.collectCategoryVideos(categoryId, { force });
    if (token !== viewToken || activeCategoryId !== categoryId) return;

    categoryVideos = result.videos;
    paintCategoryResults(container, category, result);
  }

  function paintCategoryResults(container, category, result) {
    const days = result.windowDays || YTCM.getWindowDays();
    const channels = result.channelCount;

    // Videos with meaningful watch progress carry YouTube's red resume line.
    // Anything past WATCHED_THRESHOLD percent counts as watched.
    const watched = result.videos.filter((video) => video.watchedPct > WATCHED_THRESHOLD);
    const members = result.videos.filter((video) => video.membersOnly);
    let videos = result.videos;
    if (filters.hideWatched) {
      videos = videos.filter((video) => !(video.watchedPct > WATCHED_THRESHOLD));
    }
    if (filters.hideMembersOnly) {
      videos = videos.filter((video) => !video.membersOnly);
    }
    if (filters.hideUpcoming) {
      videos = videos.filter((video) => !video.upcoming);
    }
    // The sort button acts on this list only - no refetch.
    videos = videos
      .slice()
      .sort((a, b) => {
        // Scheduled premieres go last whichever direction is chosen.
        const au = Boolean(a.upcoming);
        const bu = Boolean(b.upcoming);
        if (au !== bu) return au ? 1 : -1;
        const av = a.publishedAt || 0;
        const bv = b.publishedAt || 0;
        // Videos whose date could not be scraped stay last in both directions.
        if (!av && !bv) return 0;
        if (!av) return 1;
        if (!bv) return -1;
        return categorySort === "oldest" ? av - bv : bv - av;
      });
    categoryVideos = videos;
    lastPaint = { container, category, result };

    const count = videos.length;
    const subtitle =
      count + " video" + (count === 1 ? "" : "s") +
      " in the last " + days + " days from " +
      channels + " channel" + (channels === 1 ? "" : "s") +
      (filters.hideWatched && watched.length > 0
        ? " \u00B7 " + watched.length + " watched hidden"
        : "");
    const actions = buildHeader(container, category, subtitle);

    const playAll = makeButton(
      "\u25B6 Play all",
      "ytcm-back-btn ytcm-primary",
      () => handlePlayAll(playAll)
    );
    playAll.disabled = videos.length === 0;

    const sortButton = makeButton(
      categorySort === "oldest" ? "\u2191 Oldest first" : "\u2193 Newest first",
      "ytcm-back-btn ytcm-sort-btn",
      () => {
        categorySort = categorySort === "oldest" ? "newest" : "oldest";
        if (lastPaint) {
          paintCategoryResults(lastPaint.container, lastPaint.category, lastPaint.result);
        }
      }
    );
    sortButton.title = "Sort the current list";

    actions.append(
      playAll,
      sortButton,
      makeButton("Refresh", "ytcm-back-btn", () =>
        showCategoryView(category.id, { force: true })
      )
    );

    if (result.errors.length > 0) {
      const note = document.createElement("div");
      note.className = "ytcm-error-note";
      note.textContent =
        "Could not load " +
        result.errors.length +
        " channel" +
        (result.errors.length === 1 ? "" : "s") +
        ": " +
        result.errors
          .map((error) => {
            const reason = String(error.message || "").slice(0, 70);
            return reason ? error.channel + " (" + reason + ")" : error.channel;
          })
          .join(", ");
      container.append(note);
      // Full reasons in the console, for when the note is too long to read.
      console.warn("[YTCM] channel load errors", result.errors);
      if (
        result.errors.some((error) =>
          /context invalidated|Extension context/i.test(String(error.message))
        )
      ) {
        console.warn(
          "[YTCM] the extension was reloaded while this tab was open - refresh the YouTube tab"
        );
      }
    }

    if (videos.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ytcm-empty-state";

      if (filters.hideWatched && watched.length > 0 && result.videos.length > 0) {
        empty.textContent =
          "All " +
          watched.length +
          " video" +
          (watched.length === 1 ? " is" : "s are") +
          " already watched - turn off \"Hide watched videos\" in the extension popup to see them.";
        container.append(empty);
        return;
      }

      const hidden = [];
      if (result.olderCount > 0) {
        hidden.push(
          result.olderCount +
            " older video" +
            (result.olderCount === 1 ? "" : "s")
        );
      }
      if (result.shortsCount > 0) {
        hidden.push(
          result.shortsCount + " Short" + (result.shortsCount === 1 ? "" : "s")
        );
      }

      empty.textContent =
        "No uploads from these channels in the last " +
        days +
        " days." +
        (hidden.length
          ? " " + hidden.join(" and ") + " " +
            (hidden.length === 1 && result.olderCount > 0 && !result.shortsCount
              ? "is"
              : "are") +
            " hidden."
          : "");
      container.append(empty);
      return;
    }

    const grid = document.createElement("div");
    grid.className = "ytcm-grid";

    const fragment = document.createDocumentFragment();
    videos.forEach((video) => {
      fragment.append(makeVideoCard(video));
    });
    grid.append(fragment);
    container.append(grid);
  }

  /** Stable colour for the letter placeholder when no avatar is known. */
  function avatarColour(name) {
    let hash = 0;
    for (let i = 0; i < name.length; i += 1) {
      hash = (hash * 31 + name.charCodeAt(i)) % 360;
    }
    return "hsl(" + hash + ", 45%, 32%)";
  }

  /** "Premieres 25 Dec 2026" - a scheduled date reads better than "in 3 days". */
  function fmtPremiere(timestamp) {
    if (!timestamp) return "";
    try {
      return new Date(timestamp).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    } catch (error) {
      return "";
    }
  }

  function makeAvatar(video) {
    const name = (video.channel || "?").trim();
    const letter = document.createElement("span");
    letter.className = "ytcm-card-avatar ytcm-card-avatar-letter";
    letter.textContent = name.charAt(0).toUpperCase() || "?";
    letter.style.background = avatarColour(name);

    if (!video.channelAvatar) return letter;

    const image = document.createElement("img");
    image.className = "ytcm-card-avatar";
    image.loading = "lazy";
    image.alt = "";
    image.src = video.channelAvatar;
    image.addEventListener(
      "error",
      () => {
        image.replaceWith(letter);
      },
      { once: true }
    );
    return image;
  }

  /**
   * One card, laid out like YouTube's own: thumbnail, two-line title, then
   * avatar + "Channel · 31K views · 19h ago".
   */
  function makeVideoCard(video) {
    const card = document.createElement("div");
    card.className = "ytcm-card";

    const link = document.createElement("a");
    link.className = "ytcm-card-thumb-wrap";
    link.href = "/watch?v=" + video.id;

    const image = document.createElement("img");
    image.className = "ytcm-card-thumb";
    image.loading = "lazy";
    image.alt = "";
    image.src = video.thumbnail || YTCM.thumb(video.id);
    image.addEventListener(
      "error",
      () => {
        image.src = YTCM.thumb(video.id);
      },
      { once: true }
    );
    link.append(image);

    if (video.duration) {
      const duration = document.createElement("span");
      duration.className = "ytcm-card-duration";
      duration.textContent = video.duration;
      link.append(duration);
    }

    // YouTube's red resume line, drawn from the watch progress we scraped.
    if (video.watchedPct > 0) {
      const progress = document.createElement("div");
      progress.className = "ytcm-card-progress";
      const fill = document.createElement("span");
      fill.style.width = Math.min(100, Math.round(video.watchedPct)) + "%";
      progress.append(fill);
      link.append(progress);
    }

    const info = document.createElement("div");
    info.className = "ytcm-card-info";

    const title = document.createElement("a");
    title.className = "ytcm-card-title";
    title.href = "/watch?v=" + video.id;
    title.textContent = video.title;
    title.title = video.title;

    const meta = document.createElement("div");
    meta.className = "ytcm-card-meta";
    meta.append(makeAvatar(video));

    const metaText = document.createElement("div");
    metaText.className = "ytcm-card-meta-text";

    const channel = document.createElement("a");
    channel.className = "ytcm-card-channel";
    channel.href = video.channelId
      ? "/channel/" + video.channelId
      : "/results?search_query=" + encodeURIComponent(video.channel || "");
    channel.textContent = video.channel || "";
    channel.title = video.channel || "";
    channel.addEventListener("click", (event) => event.stopPropagation());

    const facts = [];
    if (video.upcoming) {
      const when = fmtPremiere(video.publishedAt);
      facts.push(when ? "Premieres " + when : "Premieres");
    } else {
      const views = YTCM.fmtViews(video.views);
      if (views) facts.push(views);
      if (video.publishedAt) facts.push(YTCM.fmtRelative(video.publishedAt));
    }
    if (video.isShort) facts.push("Short");

    const sub = document.createElement("span");
    sub.className = "ytcm-card-sub";
    sub.textContent = facts.length ? facts.join(" \u00B7 ") : "";

    // Same chip as on YouTube's own cards, so the channel can be untagged from
    // the category you are looking at.
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "ytcm-tag-trigger ytcm-card-chip";
    applyChannelToBadge(chip, {
      name: video.channel || "",
      id: video.channelId || null,
      handle: video.channelHandle || null,
    });
    chip.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openCategoryPopover(chip, selectorFromBadge(chip));
    });

    const nameRow = document.createElement("div");
    nameRow.className = "ytcm-card-name-row";
    nameRow.append(channel, chip);

    metaText.append(nameRow, sub);
    meta.append(metaText);

    info.append(title, meta);
    card.append(link, info);
    return card;
  }

  async function handlePlayAll(button) {
    const category = YTCM.findCategory(activeCategoryId);
    if (!category) return;

    const original = button.textContent;
    button.disabled = true;
    button.textContent = "Preparing\u2026";

    try {
      let videos = categoryVideos;
      if (videos.length === 0) {
        const result = await YTCM.collectCategoryVideos(category.id, {
          force: true,
        });
        videos = result.videos;
      }
      if (videos.length === 0) {
        alert(
          "No videos from this category in the last " +
            YTCM.getWindowDays() +
            " days."
        );
        return;
      }
      await YTCM.startQueue(videos, category.name, category.id);
      location.assign("/watch?v=" + videos[0].id);
    } catch (error) {
      console.error("[YTCM] Play all failed", error);
      alert("Could not start the queue. See the console for details.");
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  }

  /** Navigate YouTube to a feed without a page reload. */
  function navigateToFeed(url, browseId) {
    const app = document.querySelector("ytd-app");
    if (!app) {
      location.assign(url);
      return;
    }

    const startedAt = location.pathname;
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
      location.assign(url);
      return;
    }

    // Some layouts ignore the event, or render the feed empty; make sure we
    // actually end up on a working feed.
    setTimeout(() => {
      if (location.pathname !== url) {
        if (location.pathname === startedAt) location.assign(url);
        return;
      }
      const browse = document.querySelector("ytd-browse");
      const rendered =
        browse &&
        browse.querySelectorAll(
          "ytd-rich-item-renderer, ytd-video-renderer, yt-lockup-view-model, ytd-rich-section-renderer"
        ).length > 0;
      if (!rendered) location.assign(url);
    }, 2500);
  }

  function clearCategoryFilter() {
    const wasShowingCategory = Boolean(activeCategoryId);
    const onSubscriptionsFeed = location.pathname === "/feed/subscriptions";

    activeCategoryId = null;
    viewToken += 1;
    categoryVideos = [];
    lastPaint = null;

    const view = document.getElementById(VIEW_ID);
    if (view) view.remove();

    restoreOtherPages();

    renderSidebar();
    scheduleTick();

    // "All channels (feed)" always means the Subscriptions feed - the home feed
    // is usually hidden/redirected (Unhook and similar), and it is where Stop
    // goes too.
    if (onSubscriptionsFeed) {
      // Already there: with a category open, closing it is enough; otherwise the
      // click means "refresh this feed".
      if (!wasShowingCategory) location.reload();
      return;
    }

    navigateToFeed("/feed/subscriptions", "FEsubscriptions");
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------
  function runTick() {
    ensureSidebar();
    ensureWatchPageButton();
    ensureChannelPageButton();
    ensureChannelPlayAll();

    // The section and Shorts passes each query the whole page. They change
    // rarely, so run them on the first pass after navigation and then at most
    // once a second.
    const now = performance.now();
    if (now - lastPagePass > 1000) {
      lastPagePass = now;
      if (filters.hideSections) applySectionFilters();
      if (filters.hideShorts) applyShortsFilter();
    }
    applyLiveChatFilter();

    if (activeCategoryId) {
      // YouTube may swap out ytd-browse after we hid it.
      const browse = document.querySelector("ytd-browse");
      if (browse) browse.style.display = "none";
      updateAllBadges();
      return;
    }
    scanVideoCards();
  }

  function scheduleTick() {
    if (tickScheduled) return;
    tickScheduled = true;

    // YouTube mutates the page constantly (chat, comments, timers), and every
    // mutation used to schedule a full pass - hundreds per minute on a watch
    // page. One trailing pass per 250ms is enough: it coalesces bursts.
    setTimeout(() => {
      tickScheduled = false;
      // Nothing in a hidden tab needs scanning; visibilitychange re-schedules.
      if (document.hidden) return;
      runTick();
    }, 250);
  }

  function handleNavigation() {
    lastPagePass = 0;
    if (activeCategoryId) {
      // A search or a video is not a page this view can host. YouTube navigates
      // there in place, so without this the view stayed mounted and the search
      // results were squeezed into a narrow strip beside it.
      const host = !(
        location.pathname === "/watch" ||
        location.pathname.startsWith("/results") ||
        /^\/(shorts|live)\//.test(location.pathname)
      );

      if (!host) {
        activeCategoryId = null;
        viewToken += 1;
        categoryVideos = [];
        lastPaint = null;
        const stale = document.getElementById(VIEW_ID);
        if (stale) stale.remove();
        restoreOtherPages();
        renderSidebar();
      } else if (!document.getElementById(VIEW_ID)) {
        activeCategoryId = null;
        // Leaving a category view must always put the feed back on screen.
        restoreOtherPages();
        renderSidebar();
      }
    }
    scheduleTick();
  }

  async function init() {
    await YTCM.load();
    await YTCM.loadSettings();
    if (YTCM.sync) YTCM.sync.init();
    await loadFilters();

    YTCM.onChange((kind) => {
      if (kind === "data" || kind === "both") {
        renderSidebar();
        updateAllBadges();
      }
    });

    scheduleTick();

    const requested = new URL(location.href).searchParams.get("ytcm_cat");
    if (requested && YTCM.findCategory(requested)) {
      stripUrlParam("ytcm_cat");
      activateCategory(requested, { inPlace: true });
    }

    window.addEventListener("yt-navigate-finish", handleNavigation);
    window.addEventListener("yt-page-data-updated", scheduleTick);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) return;
      lastPagePass = 0;
      scheduleTick();
    });

    // The popup writes the filter flags and the day window; this tab follows
    // immediately.
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") return;

      if (changes[SETTINGS_KEY]) {
        YTCM.setWindowDays(changes[SETTINGS_KEY].newValue?.days);
        if (activeCategoryId) showCategoryView(activeCategoryId);
      }

      if (!changes[FILTERS_KEY]) return;
      filters = { ...FILTER_DEFAULTS, ...(changes[FILTERS_KEY].newValue || {}) };
      applyLiveChatFilter();
      scanVideoCards();
      applySectionFilters();
      applyShortsFilter();
      if (activeCategoryId && lastPaint) {
        paintCategoryResults(lastPaint.container, lastPaint.category, lastPaint.result);
      }
    });

    // "Sync now" from the popup.
    if (chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (!message || message.type !== "ytcm-sync-now") return false;
        if (!YTCM.sync) {
          sendResponse({ ok: false, reason: "sync unavailable" });
          return false;
        }
        YTCM.sync.syncNow().then(
          () => {
            renderSidebar();
            updateAllBadges();
            if (activeCategoryId) showCategoryView(activeCategoryId, { force: true });
            sendResponse({ ok: true });
          },
          (error) => sendResponse({ ok: false, reason: String(error) })
        );
        return true; // keep the message channel open for the async reply
      });
    }

    const observer = new MutationObserver(() => scheduleTick());
    observer.observe(document.body, { childList: true, subtree: true });

    // YouTube rebuilds the guide during in-place navigation (Stop lands on
    // /feed/subscriptions) and drops our section; nothing guarantees a mutation
    // we act on, so re-check cheaply. ensureSidebar is a no-op when all is well.
    setInterval(() => {
      ensureSidebar();
      ensureWatchPageButton();
    ensureChannelPageButton();
    ensureChannelPlayAll();
    }, 1500);
  }

  init();
})();
