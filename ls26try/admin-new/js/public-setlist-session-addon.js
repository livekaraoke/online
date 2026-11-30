/* Copyright © 2026 LiveSuite. All rights reserved.
 * admin-new/js/public-setlist-session-addon.js — preserved application behaviour and compatibility support.
 * Original notices and functionality retained below. See FUNCTIONS.txt.
 */
(() => {
  "use strict";

  const $ = id => document.getElementById(id);

  // Use the already-loaded Firebase compat SDK directly instead of assuming
  // that another script created a global variable named `db`.
  const db =
    window.db ||
    window.LK?.db ||
    (window.firebase?.firestore ? firebase.firestore() : null);

  if (!db) {
    console.error(
      "public-setlist-session-addon.js: Firestore is not available. " +
      "Make sure firebase-firestore-compat.js and js/firebase.js load before this addon."
    );
    return;
  }

  const PUBLIC_LIST_DOC = db.collection("karaokeControl").doc("publicSongList");
  let publicSetlists = [];
  let currentPublicSetlistId = "";
  let currentSessionIdFromControl = "";
  let sessionKnown = false;
  let pendingSetlistId = "";
  let currentPublicList = {};
  // Idle selections are local drafts. Never publish until the session-start transaction.
  const norm = value => String(value || "").trim().toLowerCase();
  const defaultSettings = {
    "live karaoke": {doc:"liveKaraokeWebsiteSettings"},
    "roxanna": {doc:"roxannaWebsiteSettings",name:"Roxanna"},
    "solo": {doc:"billyLeeWebsiteSettings",name:"Billy Lee Solo"},
    "billy lee": {doc:"billyLeeWebsiteSettings",name:"Billy Lee Solo"}
  };
  let draftEventKey = "", draftConfig = null, draftSettings = null;
  let draftRequest = 0, manualOverride = false, defaultError = "", setlistsReady = false;

  function chooseWebsiteDefault(config, settings, lists) {
    const id = String(settings.defaultBrowseSetlistId || settings.repertoireSetlistId || "").trim();
    if (id) return lists.find(item => item.id === id) || null;
    const named = config?.name ? lists.filter(item => norm(item.name) === norm(config.name)) : [];
    return named.length === 1 ? named[0] : null;
  }

  function renderDraftStatus() {
    if (!sessionKnown || currentSessionIdFromControl) return;
    const list = publicSetlists.find(item => item.id === pendingSetlistId);
    if (list) {
      setPublicListStatus((manualOverride ? "Selected for next session: " : "Website default: ") + list.name);
    } else if (draftConfig && !manualOverride && !defaultError && (!draftSettings || !setlistsReady)) {
      setPublicListStatus("Loading website default…");
    } else {
      setPublicListStatus(defaultError || (draftConfig && !manualOverride
        ? "No valid website default. Choose a public song list or update Website Settings."
        : "Choose a public song list before starting a session."), true);
    }
  }

  function applyWebsiteDefault() {
    if (!sessionKnown || currentSessionIdFromControl || manualOverride || !draftConfig || !draftSettings || !setlistsReady) return;
    pendingSetlistId = chooseWebsiteDefault(draftConfig, draftSettings, publicSetlists)?.id || "";
    populatePublicSetlistSelect();
    renderDraftStatus();
  }

  function selectEventDefault(event) {
    if (!sessionKnown || currentSessionIdFromControl) return;
    const key = event?.id ? event.id + "|" + norm(event.type) : "";
    if (key === draftEventKey) return;
    draftEventKey = key;
    const request = ++draftRequest;
    pendingSetlistId = "";
    manualOverride = false;
    draftSettings = null;
    defaultError = "";
    draftConfig = event?.id ? defaultSettings[norm(event.type)] || null : null;
    populatePublicSetlistSelect();
    renderDraftStatus();
    if (!draftConfig) return;
    db.collection("karaokeControl").doc(draftConfig.doc).get({source:"server"}).then(snap => {
      if (request !== draftRequest || currentSessionIdFromControl) return;
      draftSettings = snap.exists ? snap.data() || {} : {};
      applyWebsiteDefault();
    }).catch(error => {
      if (request !== draftRequest || currentSessionIdFromControl) return;
      defaultError = "Could not load website default. Choose a public song list manually.";
      console.warn("Website default setlist unavailable:", error);
      renderDraftStatus();
    });
  }

  window.LS26PublicList = {
    selectEventDefault,
    selectionForStart: () => {
      selectEventDefault(window.getSelectedSessionEvent?.());
      return sessionKnown && !currentSessionIdFromControl
        ? publicSetlists.find(item => item.id === pendingSetlistId) || null : null;
    }
  };


  function esc(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function setPublicListStatus(text, error = false) {
    const el = $("publicSetlistSaveStatus");
    if (!el) return;
    el.textContent = text || "";
    el.classList.toggle("is-error", !!error);
    el.style.color = error ? "#ff6d72" : "#6fbd79";
  }

  function isPermissionDenied(error) {
    const code = String(error?.code || "").toLowerCase();
    const message = String(error?.message || "").toLowerCase();
    return code.includes("permission-denied") || message.includes("missing or insufficient permissions");
  }

  function markSetlistsUnavailable(message = "Unavailable on this database") {
    const select = $("publicSetlistSelect");
    if (select) {
      select.innerHTML = `<option value="">${esc(message)}</option>`;
      select.disabled = true;
    }
    setPublicListStatus(message, true);
  }

  function populatePublicSetlistSelect() {
    const select = $("publicSetlistSelect");
    if (!select) return;

    select.innerHTML =
      `<option value="">Choose a public song list…</option>` +
      publicSetlists.map(setlist =>
        `<option value="${esc(setlist.id)}">${esc(setlist.name || "Untitled Setlist")} (${setlist.songIds.length})</option>`
      ).join("");

    const selectedId = currentSessionIdFromControl ? currentPublicSetlistId : pendingSetlistId;
    if (
      selectedId &&
      [...select.options].some(option => option.value === selectedId)
    ) {
      select.value = selectedId;
    } else {
      select.value = "";
    }
  }

  function listenForSetlists() {
    db.collection("lyricsSetlists").onSnapshot(snapshot => {
      publicSetlists = snapshot.docs
        .map(doc => {
          const data = doc.data() || {};
          return {
            id: doc.id,
            name: data.name || "Untitled Setlist",
            songIds: Array.isArray(data.songIds) ? data.songIds : []
          };
        })
        .sort((a, b) =>
          String(a.name).localeCompare(String(b.name), undefined, { sensitivity: "base" })
        );

      setlistsReady = true;
      populatePublicSetlistSelect();
      applyWebsiteDefault();
      renderDraftStatus();
    }, error => {
      if (isPermissionDenied(error)) {
        markSetlistsUnavailable("Setlists unavailable on this database");
        console.info("Public setlists are not permitted by this Firebase ruleset.");
        return;
      }

      console.error("Could not load Lyrics Suite setlists:", error);
      markSetlistsUnavailable("Could not load setlists");
    });
  }

  function listenForCurrentPublicList() {
    PUBLIC_LIST_DOC.onSnapshot(doc => {
      const data = doc.exists ? (doc.data() || {}) : {};
      currentPublicList = data;
      currentPublicSetlistId = data.setlistId || "";

      populatePublicSetlistSelect();

      if (!currentSessionIdFromControl) {
        renderDraftStatus();
      } else if (data.setlistName) {
        setPublicListStatus(`Current: ${data.setlistName}`);
      } else if (!currentPublicSetlistId) {
        setPublicListStatus("No setlist selected");
      }
    }, error => {
      if (isPermissionDenied(error)) {
        markSetlistsUnavailable("Setlists unavailable on this database");
        console.info("Selected public setlist is not permitted by this Firebase ruleset.");
        return;
      }
      console.error("Could not read selected public setlist:", error);
    });
  }

  async function savePublicSetlistSelection() {
    const select = $("publicSetlistSelect");
    if (!select) return;

    const id = select.value || "";
    const setlist = publicSetlists.find(item => item.id === id) || null;

    if (!currentSessionIdFromControl) {
      // Record the manual choice against the selected event even if settings are still loading.
      selectEventDefault(window.getSelectedSessionEvent?.());
      manualOverride = true;
      pendingSetlistId = setlist?.id || "";
      populatePublicSetlistSelect();
      renderDraftStatus();
      return;
    }
    select.disabled = true;
    setPublicListStatus("Saving...");

    try {
      await PUBLIC_LIST_DOC.set({
        setlistId: setlist?.id || "",
        setlistName: setlist?.name || "",
        songCount: setlist?.songIds?.length || 0,
        source: "lyricsSetlists",
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });

      // Mirror the selected name/id into karaoke/state so any older dashboards
      // already listening to this state can also see it.
      await db.collection("karaoke").doc("state").set({
        publicSongListSetlistId: setlist?.id || "",
        publicSongListSetlistName: setlist?.name || "",
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });

      setPublicListStatus(setlist ? `Current: ${setlist.name}` : "No setlist selected");
      if (typeof window.logAdmin === "function") {
        window.logAdmin(
          setlist
            ? `Public Song List changed to setlist: ${setlist.name}`
            : "Public Song List setlist cleared"
        );
      }
    } catch (error) {
      console.error("Could not save public setlist:", error);
      setPublicListStatus(error.message || "Could not save", true);
    } finally {
      select.disabled = false;
    }
  }

  function listenCurrentSessionType() {
    db.collection("karaokeControl").doc("currentSession").onSnapshot(doc => {
      const data = doc.exists ? (doc.data() || {}) : {};
      const previousSessionId = currentSessionIdFromControl;
      currentSessionIdFromControl = data.active === false ? "" : (data.sessionId || data.activeSessionId || "");
      if (!sessionKnown || previousSessionId !== currentSessionIdFromControl) {
        pendingSetlistId = "";
        draftEventKey = "";
        draftConfig = null;
        draftSettings = null;
        defaultError = "";
        manualOverride = false;
        ++draftRequest;
      }
      sessionKnown = true;
      if (!currentSessionIdFromControl) selectEventDefault(window.getSelectedSessionEvent?.());
      populatePublicSetlistSelect();
      if (currentSessionIdFromControl) setPublicListStatus(currentPublicList.setlistName ? `Current: ${currentPublicList.setlistName}` : "No setlist selected");
      else renderDraftStatus();

      const type = data.sessionType || data.type || "Live Karaoke";

      if ($("sessionTypeLabel")) $("sessionTypeLabel").textContent = type;
      if ($("sessionTypeInput") && !data.active && !data.activeSessionId) {
        $("sessionTypeInput").value = type || "Live Karaoke";
      }

      // When the existing session code reveals setup fields for editing,
      // keep the Type dropdown synchronized with the active session.
      if ($("sessionTypeInput") && currentSessionIdFromControl) {
        $("sessionTypeInput").value = type;
      }
    });
  }

  async function saveActiveSessionType() {
    const type = $("sessionTypeInput")?.value || "Live Karaoke";
    if (!currentSessionIdFromControl) return;

    try {
      await db.collection("performanceSessions").doc(currentSessionIdFromControl).set({
        type,
        sessionType: type,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });

      await db.collection("karaokeControl").doc("currentSession").set({
        type,
        sessionType: type,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });

      if ($("sessionTypeLabel")) $("sessionTypeLabel").textContent = type;
    } catch (error) {
      console.error("Could not update active session type:", error);
    }
  }

  function wrapStartPerformance() {
    if (typeof window.startPerformance !== "function") return;
    if (window.startPerformance.__sessionTypeWrapped) return;

    const originalStart = window.startPerformance;

    const wrapped = async function (...args) {
      const type = $("sessionTypeInput")?.value || "Live Karaoke";

      const result = await originalStart.apply(this, args);

      try {
        const snap = await db.collection("karaokeControl").doc("currentSession").get();
        const data = snap.exists ? (snap.data() || {}) : {};
        const sessionId = data.sessionId || data.activeSessionId || "";

        await db.collection("karaokeControl").doc("currentSession").set({
          type,
          sessionType: type,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        if (sessionId) {
          await db.collection("performanceSessions").doc(sessionId).set({
            type,
            sessionType: type,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          }, { merge: true });
        }

        if ($("sessionTypeLabel")) $("sessionTypeLabel").textContent = type;
      } catch (error) {
        console.error("Session started, but TYPE could not be stored:", error);
      }

      return result;
    };

    wrapped.__sessionTypeWrapped = true;
    window.startPerformance = wrapped;
  }

  function init() {
    const publicSetlistSelect = $("publicSetlistSelect");
    publicSetlistSelect?.addEventListener("change", savePublicSetlistSelection);
    $("sessionTypeInput")?.addEventListener("change", saveActiveSessionType);

    // Avoid opening Firestore listeners for this optional feature on pages
    // that do not actually contain the Public Song List controls.
    if (publicSetlistSelect || $("publicSetlistSaveStatus")) {
      listenForSetlists();
      listenForCurrentPublicList();
    }

    listenCurrentSessionType();

    // Existing admin JS files are loaded before this addon.
    wrapStartPerformance();
    setTimeout(wrapStartPerformance, 500);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
