/* Copyright © 2026 LiveSuite. All rights reserved.
 * host/js/lyricscreator.js — preserved application behaviour and compatibility support.
 * Original notices and functionality retained below. See FUNCTIONS.txt.
 */
(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const firebaseId = new URLSearchParams(location.search).get("firebaseId");

  let sections = [];
  // Never attach occurrence IDs or review metadata to sections/loadedSong.
  const chordOccurrences = window.LS26Chords.createModel();
  function refreshChordOccurrences() {
    chordOccurrences.update(window.LS26Chords.extractSections(sections, document));
  }
  window.LS26ChordOccurrences = Object.freeze({
    snapshot:()=>chordOccurrences.snapshot(),
    refresh:()=>{syncSectionsFromDOM();return chordOccurrences.snapshot();}
  });
  let loadedSong = null;
  function timingSongSnapshot() {
    // Read a detached snapshot. Entering timing never edits source HTML or
    // participates in the normal editor's dirty/undo/save state.
    const currentSections = JSON.parse(JSON.stringify(sections));
    document.querySelectorAll("[data-title]").forEach(el => {
      if (currentSections[Number(el.dataset.title)]) currentSections[Number(el.dataset.title)].title = String(el.value || "").toUpperCase();
    });
    document.querySelectorAll("[data-note]").forEach(el => {
      if (currentSections[Number(el.dataset.note)]) currentSections[Number(el.dataset.note)].text = el.value;
    });
    document.querySelectorAll("[data-html]").forEach(el => {
      if (currentSections[Number(el.dataset.html)]) currentSections[Number(el.dataset.html)].html = el.classList.contains("is-empty") ? "" : getCleanEditorHtmlForSave(el);
    });
    return {...(loadedSong || {}), sections:currentSections, timeSignature:$("timeSignatureInput").value,userBpm:$("userBpmInput").value,originalBpm:$("originalBpmInput").value};
  }
  let dirty = false;
  let songSaving = false, editVersion = 0;
  function syncSaveButton(){$("saveSongBtn").disabled=songSaving||!dirty;}
  let activeEditor = null;
  let savedRange = null;
  let internalClipboard = null;
  let copiedSection = null;
  let expandedInsertIndex = null;
  let pendingTemplateInsertIndex = null;
  let confirmResolver = null;

  // Setlist membership for the song currently being edited.
  let availableSetlists = [];
  let selectedSetlistIds = new Set();

  const BUILTIN_SECTION_TITLE_DEFAULTS = {
    verse: "#ffffff",
    preChorus: "#ffb45c",
    chorus: "#42f35c",
    postChorus: "#ffffff",
    bridge: "#ffffff",
    intro: "#ffffff",
    outro: "#ffffff",
    instrumental: "#ffffff",
    solo: "#ffffff",
    guitarTab: "#ffffff",
    hostNote: "#ffffff",
    ending: "#ffd400",
    fallback: "#ffffff"
  };
  let sectionTitleDefaults = { ...BUILTIN_SECTION_TITLE_DEFAULTS };

  let undoStack = [];
  let redoStack = [];
  let historyApplying = false;

  let linkSongs = [];
  let eventTypes = ["Live Karaoke", "Roxanna", "Solo", "Texanna", "Other"];
  let legacyMarkerWasRemoved = false;

  const DEFAULT_EVENT_TYPES = ["Live Karaoke", "Roxanna", "Solo", "Texanna", "Other"];
  const FONTS = ["Verdana", "Arial", "Tahoma", "Trebuchet MS", "Georgia", "Times New Roman", "Courier New", "Consolas"];
  const FONT_SIZES = ["12", "14", "16", "18", "20", "24", "28", "32", "40", "48"];

  const DEFAULT_GUITAR_TUNINGS = [
    { name:"Standard Tuning", strings:["E","A","D","G","B","e"] },
    { name:"Drop D", strings:["D","A","D","G","B","e"] },
    { name:"Half Step Down", strings:["Eb","Ab","Db","Gb","Bb","eb"] },
    { name:"D Standard", strings:["D","G","C","F","A","d"] },
    { name:"Drop C", strings:["C","G","C","F","A","d"] },
    { name:"DADGAD", strings:["D","A","D","G","A","d"] },
    { name:"Open G", strings:["D","G","D","G","B","d"] },
    { name:"Open D", strings:["D","A","D","F#","A","d"] },
    { name:"Custom", strings:null }
  ];
  const BUILTIN_GUITAR_TUNING_NAMES = new Set(DEFAULT_GUITAR_TUNINGS.map(item => item.name.toLowerCase()));
  let guitarTunings = DEFAULT_GUITAR_TUNINGS.map(item => ({...item,strings:item.strings ? [...item.strings] : null}));

  const LYRIC_HIGHLIGHT_GREEN = "#42f35c";
  let oneShotGreenArmed = false;
  let oneShotGreenTimer = 0;
  const DISPLAY_COLOUR_DEFAULTS = [
    ["Red", "displayColourRed", "#ff3131"],
    ["Cyan", "displayColourCyan", "#00dfe8"],
    ["Blue", "displayColourBlue", "#1828ff"],
    ["Green", "displayColourGreen", "#42f35c"],
    ["Magenta", "displayColourMagenta", "#f000dc"],
    ["Yellow", "displayColourYellow", "#fff200"],
    ["Black", "displayColourBlack", "#000000"],
    ["White", "displayColourWhite", "#ffffff"],
    ["Orange", "displayColourOrange", "#ff8a24"],
    ["Gray", "displayColourGray", "#777777"],
    ["Light Gray", "displayColourLightGray", "#d7d7d7"],
    ["Bright Purple", "displayColourBrightPurple", "#c14cff"]
  ];
  function displayColours() {
    const settings = window.LS26Settings?.get?.() || {};
    return DISPLAY_COLOUR_DEFAULTS.map(([name, key, fallback]) => [
      name,
      /^#[0-9a-f]{6}$/i.test(String(settings[key] || "")) ? settings[key] : fallback
    ]);
  }

  const TEMPLATES = [
    { label: "Verse", type: "lyrics", title: "VERSE", html: "Enter verse lyrics here..." },
    { label: "Chorus", type: "lyrics", title: "CHORUS", html: "Enter chorus lyrics here...", colour: "#ffd400" },
    { label: "Pre-Chorus", type: "lyrics", title: "PRE-CHORUS", html: "Enter pre-chorus lyrics here..." },
    { label: "Bridge", type: "lyrics", title: "BRIDGE", html: "Enter bridge lyrics here..." },
    { label: "Intro", type: "performanceNote", title: "INTRO", text: "Short instrumental (wait for signal)" },
    { label: "Outro", type: "performanceNote", title: "OUTRO", text: "Ending cue (wait for signal)" },
    { label: "Instrumental", type: "performanceNote", title: "INSTRUMENTAL", text: "Instrumental section (wait for signal)" },
    { label: "Solo", type: "performanceNote", title: "SOLO", text: "Solo section (wait for signal)" },
    { label: "Guitar Tab", type: "tab", title: "GUITAR TAB" },
    { label: "Host Note", type: "hostNote", title: "HOST NOTE", text: "Private reminder for the host..." },
    { label: "Linked Song", type: "lyrics", title: "LINKED SONG", html: "", linkedSongTemplate: true },
    { label: "Ending", type: "lyrics", title: "ENDING", html: "Enter final lyrics here...", colour: "#ff6675" },
    { label: "Separator", type: "separator" }
  ];

  function esc(value) {
    return LyricsCommon.escapeHTML(String(value ?? ""));
  }

  function blankTabHTML() {
    return `<pre class="inserted-blank-tab">e|--------------------------------|\nB|--------------------------------|\nG|--------------------------------|\nD|--------------------------------|\nA|--------------------------------|\nE|--------------------------------|</pre>`;
  }

  function defaultStyle(type = "lyrics") {
    return {
      fontFamily: type === "tab" ? "Consolas" : type === "performanceNote" ? "Arial" : "Verdana",
      fontSize: type === "performanceNote" ? 28 : 23,
      color: type === "tab" ? "#ffd400" : type === "performanceNote" ? "#12d5b9" : "#ffffff",

      // NEW: every "-" character defaults to gray. This is especially useful
      // for guitar tabs so fret numbers stand out clearly.
      dashColor: "#777777",

      // NEW: empty string means use the normal/default section-title colour
      // supplied by Lyric View. Set a hex colour to override it.
      titleColor: "",

      // Whole-section alignment used by Lyrics Creator and Lyric View.
      textAlign: type === "performanceNote" ? "center" : "left"
    };
  }

  function normaliseSectionTitleKey(title) {
    const clean = String(title || "").trim().toUpperCase().replace(/\s+/g, " ");

    if (clean === "VERSE" || /^VERSE \d+$/.test(clean)) return "verse";
    if (clean === "PRE-CHORUS" || clean === "PRE CHORUS") return "preChorus";
    if (clean === "CHORUS" || /^CHORUS \d+$/.test(clean) || clean === "CHORUS REPEAT") return "chorus";
    if (clean === "POST-CHORUS" || clean === "POST CHORUS") return "postChorus";
    if (clean === "BRIDGE" || /^BRIDGE \d+$/.test(clean)) return "bridge";
    if (clean === "INTRO") return "intro";
    if (clean === "OUTRO") return "outro";
    if (clean === "INSTRUMENTAL" || clean === "INSTRUMENTAL BREAK") return "instrumental";
    if (clean === "SOLO" || clean === "GUITAR SOLO") return "solo";
    if (clean === "GUITAR TAB" || clean === "TAB") return "guitarTab";
    if (clean === "HOST NOTE" || clean === "HOST NOTES") return "hostNote";
    if (clean === "ENDING" || clean === "END") return "ending";

    return "fallback";
  }

  function getSystemSectionTitleColour(title) {
    return sectionTitleDefaults[normaliseSectionTitleKey(title)] || sectionTitleDefaults.fallback || "#ffffff";
  }

  function getEffectiveSectionTitleColour(section) {
    return section?.style?.titleColor || getSystemSectionTitleColour(section?.title);
  }

  async function loadSectionTitleDefaults() {
    try {
      const snap = await db.collection("noteSettings").doc("lyricsCreatorSectionTitleDefaults").get();
      if (snap.exists) sectionTitleDefaults = { ...BUILTIN_SECTION_TITLE_DEFAULTS, ...(snap.data() || {}) };
    } catch (error) {
      console.warn("Could not load section title defaults:", error);
    }
    const defaultInputs = {
      defaultVerseColor: "verse",
      defaultPreChorusColor: "preChorus",
      defaultChorusColor: "chorus",
      defaultPostChorusColor: "postChorus",
      defaultBridgeColor: "bridge",
      defaultIntroColor: "intro",
      defaultOutroColor: "outro",
      defaultInstrumentalColor: "instrumental",
      defaultSoloColor: "solo",
      defaultGuitarTabColor: "guitarTab",
      defaultHostNoteColor: "hostNote",
      defaultEndingColor: "ending"
    };

    Object.entries(defaultInputs).forEach(([id, key]) => {
      if ($(id)) $(id).value = sectionTitleDefaults[key] || BUILTIN_SECTION_TITLE_DEFAULTS[key] || "#ffffff";
    });
  }

  async function saveSectionTitleDefaults() {
    sectionTitleDefaults = {
      verse: $("defaultVerseColor")?.value || BUILTIN_SECTION_TITLE_DEFAULTS.verse,
      preChorus: $("defaultPreChorusColor")?.value || BUILTIN_SECTION_TITLE_DEFAULTS.preChorus,
      chorus: $("defaultChorusColor")?.value || BUILTIN_SECTION_TITLE_DEFAULTS.chorus,
      postChorus: $("defaultPostChorusColor")?.value || BUILTIN_SECTION_TITLE_DEFAULTS.postChorus,
      bridge: $("defaultBridgeColor")?.value || BUILTIN_SECTION_TITLE_DEFAULTS.bridge,
      intro: $("defaultIntroColor")?.value || BUILTIN_SECTION_TITLE_DEFAULTS.intro,
      outro: $("defaultOutroColor")?.value || BUILTIN_SECTION_TITLE_DEFAULTS.outro,
      instrumental: $("defaultInstrumentalColor")?.value || BUILTIN_SECTION_TITLE_DEFAULTS.instrumental,
      solo: $("defaultSoloColor")?.value || BUILTIN_SECTION_TITLE_DEFAULTS.solo,
      guitarTab: $("defaultGuitarTabColor")?.value || BUILTIN_SECTION_TITLE_DEFAULTS.guitarTab,
      hostNote: $("defaultHostNoteColor")?.value || BUILTIN_SECTION_TITLE_DEFAULTS.hostNote,
      ending: $("defaultEndingColor")?.value || BUILTIN_SECTION_TITLE_DEFAULTS.ending,
      fallback: "#ffffff"
    };
    await db.collection("noteSettings").doc("lyricsCreatorSectionTitleDefaults").set({
      ...sectionTitleDefaults,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    render();
  }

  async function resetSectionTitleDefaults() {
    const ok = await showConfirm("Reset Section Defaults?", "Reset the system section-title colours to their built-in defaults?");
    if (!ok) return;
    sectionTitleDefaults = { ...BUILTIN_SECTION_TITLE_DEFAULTS };
    await db.collection("noteSettings").doc("lyricsCreatorSectionTitleDefaults").set({
      ...sectionTitleDefaults,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    await loadSectionTitleDefaults();
    render();
  }

  function normaliseTuningStrings(values) {
    const fallback = ["E","A","D","G","B","e"];
    const source = Array.isArray(values) ? values : [];
    return fallback.map((value,index) => String(source[index] ?? value).trim() || value);
  }

  function normaliseGuitarTuningEntry(value) {
    if (!value || typeof value !== "object") return null;
    const name = String(value.name || "").trim();
    if (!name || name.toLowerCase() === "custom") return null;
    return { name, strings:normaliseTuningStrings(value.strings) };
  }

  function tuningStringInputs() {
    return [
      $("guitarString6Input"), $("guitarString5Input"), $("guitarString4Input"),
      $("guitarString3Input"), $("guitarString2Input"), $("guitarString1Input")
    ];
  }

  function getTuningStringsFromInputs() {
    return normaliseTuningStrings(tuningStringInputs().map(input => input?.value || ""));
  }

  function setTuningStrings(values) {
    normaliseTuningStrings(values).forEach((value,index) => {
      const input = tuningStringInputs()[index];
      if (input) input.value = value;
    });
  }

  function renderGuitarTuningOptions(selectedName = "Standard Tuning") {
    const select = $("guitarTuningSelect");
    if (!select) return;
    const selectedKey = String(selectedName || "Standard Tuning").toLowerCase();
    select.innerHTML = guitarTunings.map(item =>
      `<option value="${esc(item.name)}">${esc(item.name)}</option>`
    ).join("");
    const match = guitarTunings.find(item => item.name.toLowerCase() === selectedKey);
    select.value = match?.name || "Custom";
  }

  function applyGuitarTuningState(value) {
    const tuning = value && typeof value === "object" ? value : {};
    const name = String(tuning.name || "Standard Tuning").trim() || "Standard Tuning";
    let preset = guitarTunings.find(item => item.name.toLowerCase() === name.toLowerCase());

    // Preserve a song-specific named tuning even if it was created on another
    // device before the shared preset list has loaded/synced there.
    if (!preset && name.toLowerCase() !== "custom") {
      preset = {name,strings:normaliseTuningStrings(tuning.strings)};
      guitarTunings.splice(Math.max(0,guitarTunings.length - 1),0,preset);
    }

    renderGuitarTuningOptions(preset?.name || "Custom");
    if ($("guitarTuningSelect")) $("guitarTuningSelect").value = preset?.name || "Custom";
    setTuningStrings(Array.isArray(tuning.strings) ? tuning.strings : (preset?.strings || DEFAULT_GUITAR_TUNINGS[0].strings));
  }

  function getCurrentGuitarTuning() {
    const name = $("guitarTuningSelect")?.value || "Standard Tuning";
    return {
      name,
      strings:getTuningStringsFromInputs()
    };
  }

  async function loadGuitarTunings() {
    let customTunings = [];
    try {
      const snap = await db.collection("noteSettings").doc("lyricsCreatorGuitarTunings").get();
      const rows = snap.exists && Array.isArray(snap.data()?.options) ? snap.data().options : [];
      customTunings = rows.map(normaliseGuitarTuningEntry).filter(Boolean);
    } catch (error) {
      console.warn("Could not load custom guitar tunings:", error);
    }

    const byName = new Map();
    DEFAULT_GUITAR_TUNINGS.filter(item => item.name !== "Custom").forEach(item =>
      byName.set(item.name.toLowerCase(), {...item,strings:[...item.strings]})
    );
    customTunings.forEach(item => {
      if (!byName.has(item.name.toLowerCase())) byName.set(item.name.toLowerCase(), item);
    });
    guitarTunings = [...byName.values(), {name:"Custom",strings:null}];
    renderGuitarTuningOptions("Standard Tuning");
    setTuningStrings(DEFAULT_GUITAR_TUNINGS[0].strings);
  }

  async function saveCustomGuitarTunings() {
    const options = guitarTunings
      .filter(item => item.name !== "Custom" && !BUILTIN_GUITAR_TUNING_NAMES.has(item.name.toLowerCase()))
      .map(item => ({name:item.name,strings:normaliseTuningStrings(item.strings)}));

    await db.collection("noteSettings").doc("lyricsCreatorGuitarTunings").set({
      options,
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    }, {merge:true});
  }

  async function addCurrentGuitarTuningPreset() {
    const input = $("newGuitarTuningNameInput");
    const name = String(input?.value || "").trim();
    if (!name) {
      await LS26Dialogs.alert("Enter a name for the tuning first.");
      input?.focus();
      return;
    }
    if (name.toLowerCase() === "custom") {
      await LS26Dialogs.alert("Use a different name. Custom is reserved for one-off tunings.");
      return;
    }
    if (BUILTIN_GUITAR_TUNING_NAMES.has(name.toLowerCase())) {
      await LS26Dialogs.alert("That tuning is already built into the list.");
      return;
    }

    const strings = getTuningStringsFromInputs();
    const existing = guitarTunings.find(item => item.name.toLowerCase() === name.toLowerCase());
    if (existing) existing.strings = strings;
    else guitarTunings.splice(Math.max(0,guitarTunings.length - 1),0,{name,strings});

    await saveCustomGuitarTunings();
    renderGuitarTuningOptions(name);
    $("guitarTuningSelect").value = name;
    setTuningStrings(strings);
    if (input) input.value = "";
    markDirty();
  }

  function getYoutubeLinkRows() {
    return [...document.querySelectorAll(".creator-youtube-link-row")]
      .map(row => ({
        url: String(row.querySelector("[data-youtube-link]")?.value || "").trim(),
        label: String(row.querySelector("[data-youtube-label]")?.value || "").trim()
      }))
      .filter(row => row.url);
  }

  function getYoutubeLinks() {
    return getYoutubeLinkRows().map(row => row.url);
  }

  function getYoutubeLinkLabels() {
    return getYoutubeLinkRows().map(row => row.label);
  }

  function setYoutubeLinks(values, labels = []) {
    const list = $("youtubeLinksList");
    if (!list) return;
    const links = (Array.isArray(values) ? values : [values])
      .map(value => String(value || "").trim());
    const displayLabels = Array.isArray(labels) ? labels : [];
    if (!links.length) links.push("");
    list.innerHTML = links.map((value, index) => `
      <div class="creator-youtube-link-row">
        <input class="creator-youtube-url-input" ${index === 0 ? 'id="youtubeInput"' : ""} data-youtube-link value="${esc(value)}" placeholder="https://www.youtube.com/...">
        <input class="creator-youtube-label-input" data-youtube-label value="${esc(displayLabels[index] || "")}" placeholder="Display label">
        <button type="button" data-remove-youtube aria-label="Remove YouTube link" ${links.length === 1 ? "disabled" : ""}>×</button>
      </div>`).join("");
  }

  function addYoutubeLink(value = "", label = "") {
    const rows = [...document.querySelectorAll(".creator-youtube-link-row")].map(row => ({
      url: String(row.querySelector("[data-youtube-link]")?.value || "").trim(),
      label: String(row.querySelector("[data-youtube-label]")?.value || "").trim()
    }));
    rows.push({ url:value, label });
    setYoutubeLinks(rows.map(row => row.url), rows.map(row => row.label));
    markDirty();
    requestAnimationFrame(() => {
      const urls = document.querySelectorAll("[data-youtube-link]");
      urls[urls.length - 1]?.focus();
    });
  }

  function extractLiveSuiteImportSection(text, name) {
    const raw = String(text || "");
    const open = "[" + String(name) + "]";
    const close = "[/" + String(name) + "]";
    const lower = raw.toLowerCase();
    const start = lower.indexOf(open.toLowerCase());
    if (start < 0) return "";
    const contentStart = start + open.length;
    const finish = lower.indexOf(close.toLowerCase(), contentStart);
    return trimBlankImportLines(raw.slice(contentStart, finish < 0 ? raw.length : finish));
  }

  function extractLiveSuiteTaggedBlocks(text, name) {
    const raw = String(text || "");
    const lower = raw.toLowerCase();
    const open = "[" + String(name).toLowerCase() + "]";
    const close = "[/" + String(name).toLowerCase() + "]";
    const blocks = [];
    let cursor = 0;
    while (cursor < raw.length) {
      const start = lower.indexOf(open, cursor);
      if (start < 0) break;
      const bodyStart = start + open.length;
      const finish = lower.indexOf(close, bodyStart);
      if (finish < 0) break;
      blocks.push(raw.slice(bodyStart, finish));
      cursor = finish + close.length;
    }
    return blocks;
  }

  function parseImportBoolean(value) {
    const clean = String(value ?? "").trim().toLowerCase();
    if (!clean) return null;
    if (["yes","true","1","y","on"].includes(clean)) return true;
    if (["no","false","0","n","off"].includes(clean)) return false;
    return null;
  }

  function splitImportList(value) {
    return String(value || "")
      .split(/[,;|]/)
      .map(item => item.trim())
      .filter(Boolean);
  }

  function trimBlankImportLines(value) {
    const lines = String(value || "").replace(/\r\n?/g, "\n").split("\n");
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    return lines.join("\n");
  }

  function parseImportHeader(text) {
    const aliases = new Map([
      ["title","title"],
      ["artist","artist"],
      ["genres","genre"],
      ["genre","genre"],
      ["energy","energy"],
      ["reliability","reliability"],
      ["vocal difficulty","vocalDifficulty"],
      ["suitable acts","performanceMode"],
      ["performance mode","performanceMode"],
      ["set position","setPosition"],
      ["venue fit","venueFit"],
      ["duration seconds","durationSeconds"],
      ["duration","durationSeconds"],
      ["crowd function","crowdFunction"],
      ["lyrics applicable","lyricsApplicable"],
      ["chords required","chordsRequired"],
      ["timing required","timingRequired"],
      ["user bpm","userBpm"],
      ["bpm","userBpm"],
      ["original bpm","originalBpm"],
      ["key","key"],
      ["capo","capo"],
      ["year","year"],
      ["time signature","timeSignature"],
      ["guitar tuning","guitarTuning"],
      ["guitar strings","guitarStrings"],
      ["loop slot","loopSlot"],
      ["preset slot","presetSlot"],
      ["looping","looping"],
      ["type","type"],
      ["singer screen","singerScreen"],
      ["drum prompter","drumPrompter"],
      ["visible for","visibleFor"],
      ["visible for types","visibleForTypes"]
    ]);
    const result = {};
    String(text || "").split("\n").forEach(line => {
      const match = line.match(/^\s*([^:]+):\s*(.*?)\s*$/);
      if (!match) return;
      const key = aliases.get(match[1].trim().toLowerCase());
      if (key) result[key] = match[2].trim();
    });
    return result;
  }

  function importTextToHtml(value) {
    return esc(trimBlankImportLines(value)).replace(/\n/g, "<br>");
  }

  function normaliseImportedSectionType(value, content) {
    const clean = String(value || "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
    if (clean === "tab" || clean === "guitar tab") return "tab";
    if (clean === "host note" || clean === "hostnote") return "hostNote";
    if (clean === "karaoke note" || clean === "performance note" || clean === "performancenote") return "performanceNote";
    if (clean === "separator") return "separator";
    if (!clean && looksLikeImportedTab(content)) return "tab";
    return "lyrics";
  }

  function looksLikeImportedTab(content) {
    const lines = String(content || "").split("\n").filter(line => line.trim());
    if (!lines.length) return false;
    const tabLines = lines.filter(line =>
      /^\s*(?:[eEBGDA](?:#|b)?|\d+)\s*[|:][\s\d\-~hHpPbBrR\/\\().xX]+$/.test(line)
    );
    return tabLines.length >= 3 && tabLines.length >= Math.ceil(lines.length * 0.45);
  }

  function makeImportedSection(typeValue, titleValue, contentValue, options = {}) {
    const content = trimBlankImportLines(contentValue);
    const inferredType = !String(typeValue || "").trim() && /\bTAB\b/i.test(String(titleValue || "")) ? "tab" : typeValue;
    const type = normaliseImportedSectionType(inferredType, content);
    if (type === "separator") return { type:"separator" };

    const title = String(titleValue || (
      type === "tab" ? "GUITAR TAB" :
      type === "hostNote" ? "HOST NOTE" :
      type === "performanceNote" ? "KARAOKE NOTE" :
      "VERSE"
    )).trim();

    const base = {
      type,
      title,
      visibleForTypes: Array.isArray(options.visibleForTypes) ? options.visibleForTypes : null
    };
    if (typeof options.visibleOnSingerScreen === "boolean") base.visibleOnSingerScreen = options.visibleOnSingerScreen;
    if (typeof options.visibleOnDrumPrompter === "boolean") base.visibleOnDrumPrompter = options.visibleOnDrumPrompter;

    if (type === "performanceNote") return normalizeSection({ ...base, text:content });
    if (type === "hostNote") return normalizeSection({ ...base, text:content, html:importTextToHtml(content) });
    return normalizeSection({ ...base, html:importTextToHtml(content) });
  }

  function parseStructuredImportSections(text) {
    const sectionArea = extractLiveSuiteImportSection(text, "Sections");
    if (!sectionArea) return [];

    return extractLiveSuiteTaggedBlocks(sectionArea, "Section").map(block => {
      const content = extractLiveSuiteImportSection(block, "Content");
      const contentStart = String(block).toLowerCase().indexOf("[content]");
      const header = contentStart >= 0 ? block.slice(0, contentStart) : block;
      const meta = parseImportHeader(header);
      return makeImportedSection(
        meta.type,
        meta.title,
        content,
        {
          visibleForTypes: (meta.visibleFor || meta.visibleForTypes) ? splitImportList(meta.visibleFor || meta.visibleForTypes) : null,
          visibleOnSingerScreen: parseImportBoolean(meta.singerScreen),
          visibleOnDrumPrompter: parseImportBoolean(meta.drumPrompter)
        }
      );
    }).filter(Boolean);
  }

  function normaliseRawSectionHeading(value) {
    return String(value || "")
      .replace(/^\s*\[/, "")
      .replace(/\]\s*$/, "")
      .replace(/:\s*$/, "")
      .trim()
      .toUpperCase();
  }

  function rawSectionHeading(line) {
    const bracket = String(line || "").match(/^\s*\[([^\]]{1,70})\]\s*$/);
    const candidate = bracket ? bracket[1] : String(line || "").replace(/:\s*$/, "").trim();
    if (!/^(?:VERSE|CHORUS|PRE[\s-]?CHORUS|POST[\s-]?CHORUS|BRIDGE|INTRO|OUTRO|SOLO|GUITAR SOLO|INSTRUMENTAL|INTERLUDE|BREAK|REFRAIN|HOOK|ENDING|END|TAB|GUITAR TAB)(?:\s+[\w.-]+)?$/i.test(candidate)) {
      return "";
    }
    return normaliseRawSectionHeading(candidate);
  }

  function parseRawImportSections(text) {
    const raw = String(text || "").replace(/\r\n?/g, "\n");
    if (!raw.trim()) return [];

    const lines = raw.split("\n");
    const result = [];
    let title = "";
    let buffer = [];

    const flush = () => {
      const content = trimBlankImportLines(buffer.join("\n"));
      if (!content) {
        buffer = [];
        return;
      }
      const sectionTitle = title || (looksLikeImportedTab(content) ? "GUITAR TAB" : (result.length ? "SECTION " + (result.length + 1) : "INTRO"));
      result.push(makeImportedSection("", sectionTitle, content));
      buffer = [];
    };

    lines.forEach(line => {
      const heading = rawSectionHeading(line);
      if (heading) {
        flush();
        title = heading;
      } else {
        buffer.push(line);
      }
    });
    flush();

    if (!result.length && raw.trim()) {
      result.push(makeImportedSection("", looksLikeImportedTab(raw) ? "GUITAR TAB" : "LYRICS & CHORDS", raw));
    }
    return result;
  }

  function parseLiveSuiteSongImport(text) {
    const raw = String(text || "").replace(/\r\n?/g, "\n").trim();
    if (!raw) throw new Error("Nothing was pasted.");

    const firstSection = raw.search(/\n\[(?:Song Details|Host Notes|YouTube Links|Sections)\]\s*/i);
    const header = (firstSection >= 0 ? raw.slice(0, firstSection) : raw).trim();
    const result = parseImportHeader(header);

    result.songDetails = extractLiveSuiteImportSection(raw, "Song Details");
    result.hostNotes = extractLiveSuiteImportSection(raw, "Host Notes");

    const youtubeBlock = extractLiveSuiteImportSection(raw, "YouTube Links");
    result.youtubeLinks = youtubeBlock
      ? youtubeBlock.split("\n").map(line => line.trim()).filter(Boolean).map(line => {
          const divider = line.indexOf("|");
          const label = divider >= 0 ? line.slice(0, divider).trim() : "";
          const url = divider >= 0 ? line.slice(divider + 1).trim() : line;
          return { label, url };
        }).filter(item => /^https?:\/\//i.test(item.url))
      : [];

    result.sections = parseStructuredImportSections(raw);

    if (!result.title && !result.artist && !result.userBpm && !result.originalBpm &&
        !result.key && !result.genre && !result.songDetails && !result.hostNotes &&
        !result.youtubeLinks.length && !result.sections.length) {
      throw new Error("This does not look like a LiveSuite Song Import block.");
    }
    return result;
  }

  function applyImportedGuitarTuning(name, stringsText) {
    const wantedName = String(name || "").trim();
    const importedStrings = String(stringsText || "").trim()
      ? String(stringsText).trim().split(/[\s,]+/).filter(Boolean)
      : [];

    const preset = wantedName
      ? guitarTunings.find(item => item.name.toLowerCase() === wantedName.toLowerCase())
      : null;

    if (preset) {
      $("guitarTuningSelect").value = preset.name;
      setTuningStrings(importedStrings.length === 6 ? importedStrings : (preset.strings || getTuningStringsFromInputs()));
      return;
    }
    if (importedStrings.length === 6) {
      $("guitarTuningSelect").value = "Custom";
      setTuningStrings(importedStrings);
    }
  }

  function setImportedSelectValue(id, value) {
    const select = $(id);
    const clean = String(value || "").trim().toLowerCase();
    if (!select || !clean) return;
    const exact = [...select.options].find(option => option.value.toLowerCase() === clean);
    if (exact) {
      select.value = exact.value;
      return;
    }
    if (id === "perfEnergy") {
      if (clean.includes("high")) select.value = "high";
      else if (clean.includes("medium")) select.value = "medium";
      else if (clean.includes("low") || clean.includes("chill")) select.value = "low";
    }
    if (id === "perfReliability") {
      if (clean.includes("high") || clean.includes("confident")) select.value = "high";
      else if (clean.includes("medium")) select.value = "medium";
      else if (clean.includes("low") || clean.includes("practice")) select.value = "low";
    }
  }

  function applyImportedSongMetadata(imported) {
    const setValue = (id, value, transform = v => v) => {
      if (value === undefined || value === null || String(value).trim() === "") return;
      const node = $(id);
      if (node) node.value = transform(String(value).trim());
    };

    setValue("songTitleInput", imported.title);
    setValue("artistInput", imported.artist, value => ArtistNames.display(value));
    setValue("userBpmInput", imported.userBpm);
    setValue("originalBpmInput", imported.originalBpm);
    setValue("keyInput", imported.key);
    setValue("capoInput", imported.capo);
    setValue("yearInput", imported.year);
    setValue("timeSignatureInput", imported.timeSignature);
    setValue("loopSlotInput", imported.loopSlot);
    setValue("presetSlotInput", imported.presetSlot);

    setValue("perfGenre", imported.genre);
    setImportedSelectValue("perfEnergy", imported.energy);
    setImportedSelectValue("perfReliability", imported.reliability);
    setImportedSelectValue("perfVocalDifficulty", imported.vocalDifficulty);
    setValue("perfMode", imported.performanceMode);
    setValue("perfPosition", imported.setPosition);
    if (!$("perfVenueFit")?.disabled) setValue("perfVenueFit", imported.venueFit);
    setValue("perfDuration", imported.durationSeconds);

    const lyricsApplicable = parseImportBoolean(imported.lyricsApplicable);
    if (lyricsApplicable !== null && $("perfLyricsNA")) $("perfLyricsNA").checked = !lyricsApplicable;
    const chordsRequired = parseImportBoolean(imported.chordsRequired);
    if (chordsRequired !== null && $("perfChordsRequired")) $("perfChordsRequired").checked = chordsRequired;
    const timingRequired = parseImportBoolean(imported.timingRequired);
    if (timingRequired !== null && $("perfTimingRequired")) $("perfTimingRequired").checked = timingRequired;

    if (imported.crowdFunction !== undefined) {
      const selected = new Set(splitImportList(imported.crowdFunction).map(value => value.toLowerCase()));
      document.querySelectorAll("[data-crowd-tag]").forEach(box => {
        box.checked = selected.has(String(box.dataset.crowdTag || "").toLowerCase());
      });
    }

    const looping = parseImportBoolean(imported.looping);
    if (looping !== null && $("loopingInput")) $("loopingInput").value = looping ? "true" : "false";

    if (imported.guitarTuning || imported.guitarStrings) {
      applyImportedGuitarTuning(imported.guitarTuning, imported.guitarStrings);
    }
    if (imported.songDetails) $("songDetailsInput").value = imported.songDetails;
    if (imported.hostNotes) $("hostNoteInput").value = imported.hostNotes;

    if (Array.isArray(imported.youtubeLinks) && imported.youtubeLinks.length) {
      setYoutubeLinks(
        imported.youtubeLinks.map(item => item.url),
        imported.youtubeLinks.map(item => item.label)
      );
    }

    if ($("performanceMetadata") && (
      imported.genre || imported.energy || imported.reliability || imported.performanceMode ||
      imported.setPosition || imported.venueFit || imported.durationSeconds || imported.crowdFunction
    )) {
      $("performanceMetadata").open = true;
    }

    updateCapoColour();
    applySongValueColours();
    updateEditingStatus();
  }

  function applyImportedSongSections(importedSections, mode = "replace") {
    const cleanSections = (Array.isArray(importedSections) ? importedSections : []).filter(Boolean);
    if (!cleanSections.length) throw new Error("No lyric, chord or tab sections were detected.");

    syncSectionsFromDOM();
    if (mode === "append") sections = [...sections, ...cleanSections];
    else sections = cleanSections;
    render();
  }

  function setSongImportStatus(message, kind = "") {
    const node = $("songImportStatus");
    if (!node) return;
    node.textContent = String(message || "");
    node.dataset.kind = kind;
  }

  function setSongImportTab(name) {
    document.querySelectorAll("[data-song-import-tab]").forEach(button => {
      const active = button.dataset.songImportTab === name;
      button.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll("[data-song-import-panel]").forEach(panel => {
      panel.classList.toggle("hidden", panel.dataset.songImportPanel !== name);
    });
    if (name === "prompt") refreshSongImportPrompt();
    setSongImportStatus("");
  }

  function openSongImportModal() {
    $("songImportModal")?.classList.remove("hidden");
    setSongImportTab("details");
    refreshSongImportPrompt();
  }

  function closeSongImportModal() {
    $("songImportModal")?.classList.add("hidden");
    setSongImportStatus("");
  }

  async function pasteClipboardToImportField(id) {
    if (!navigator.clipboard?.readText) throw new Error("Clipboard reading is not available in this browser.");
    const value = await navigator.clipboard.readText();
    if (!value) throw new Error("Clipboard is empty.");
    const target = $(id);
    if (target) target.value = value;
  }

  async function copyImportText(value, fallbackElement = null) {
    const text = String(value || "");
    if (!text) throw new Error("There is nothing to copy.");
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    if (fallbackElement) {
      fallbackElement.focus();
      fallbackElement.select();
      if (document.execCommand("copy")) return;
    }
    throw new Error("Clipboard copying is not available in this browser.");
  }

  function buildSongImportPrompt() {
    const crowd = [...document.querySelectorAll("[data-crowd-tag]:checked")]
      .map(node => node.dataset.crowdTag)
      .filter(Boolean)
      .join(", ");
    const tuning = getCurrentGuitarTuning();
    const targetKey = $("songImportPromptTargetKey")?.value.trim() || "";
    const custom = $("songImportPromptCustom")?.value.trim() || "";
    const source = $("songImportPromptSource")?.value || "";
    const includeSections = $("songImportPromptSections")?.checked !== false;
    const includeLinks = $("songImportPromptLinks")?.checked !== false;

    const current = [
      "Title: " + ($("songTitleInput")?.value.trim() || "Unknown"),
      "Artist: " + (ArtistNames.display($("artistInput")?.value) || "Unknown"),
      "Current User BPM: " + ($("userBpmInput")?.value || "Unknown"),
      "Current Original BPM: " + ($("originalBpmInput")?.value || "Unknown"),
      "Current Key: " + ($("keyInput")?.value.trim() || "Unknown"),
      "Current Capo: " + ($("capoInput")?.value.trim() || "0 / none"),
      "Current Year: " + ($("yearInput")?.value || "Unknown"),
      "Current Time Signature: " + ($("timeSignatureInput")?.value.trim() || "4/4"),
      "Current Guitar Tuning: " + (tuning.name || "Standard Tuning"),
      "Current Guitar Strings: " + (Array.isArray(tuning.strings) ? tuning.strings.join(" ") : ""),
      "Current Genre(s): " + ($("perfGenre")?.value.trim() || "Unknown"),
      "Current Energy: " + ($("perfEnergy")?.value || "Unknown"),
      "Current Vocal Difficulty: " + ($("perfVocalDifficulty")?.value || "Unknown"),
      "Current Reliability: " + ($("perfReliability")?.value || "Unknown"),
      "Current Suitable Acts: " + ($("perfMode")?.value.trim() || "Unknown"),
      "Current Set Position: " + ($("perfPosition")?.value.trim() || "Unknown"),
      "Current Crowd Function: " + (crowd || "Unknown"),
      "Current Venue Fit: " + ($("perfVenueFit")?.value.trim() || "Unknown"),
      "Current Duration Seconds: " + ($("perfDuration")?.value || "Unknown"),
      "Current Lyrics Applicable: " + ($("perfLyricsNA")?.checked ? "no" : "yes"),
      "Current Chords Required: " + ($("perfChordsRequired")?.checked ? "yes" : "no"),
      "Current Timing Required: " + ($("perfTimingRequired")?.checked ? "yes" : "no")
    ].join("\n");

    const sectionInstruction = includeSections
      ? "If SOURCE TEXT is supplied below, organise that user-provided text into logical lyric/chord/tab sections. Preserve every lyric, chord symbol, line break and repeated space that affects chord alignment. Do not silently rewrite lyrics. Use a TAB section for tablature. If SOURCE TEXT is blank, omit [Sections] rather than supplying copyrighted lyrics from elsewhere."
      : "Do not include a [Sections] block.";

    const linksInstruction = includeLinks
      ? "Include useful verified YouTube references when available: original/studio, live, rock cover, acoustic cover and live-loop cover. Put each as Label | URL."
      : "Leave [YouTube Links] empty.";

    return [
      "Prepare this song for my LiveSuite LyricsCreator.",
      "",
      "Return ONLY one LIVESUITE SONG IMPORT v2 block with no prose before or after it.",
      "Use the correct official capitalization for the song title and artist.",
      "Research/verify year, original BPM, key, time signature and normal guitar tuning/capo where possible.",
      "Key should be my performance key if a target key is specified; mention the original key in Song Details or Host Notes when different.",
      "User BPM is the BPM I should use live; Original BPM is the recording tempo.",
      "Fill Genre(s), Energy (low/medium/high), Vocal Difficulty (easy/medium/hard), Suitable Acts, Set Position, Venue Fit, Duration Seconds where reasonably useful. Leave Reliability, Loop Slot and Preset Slot blank unless the host supplied them.",
      "Fill Crowd Function only with useful LiveSuite tags such as warm-up, singalong, high energy, medium energy, chill, crowd participation, danceable, big finish, reliable favourite, request favourite.",
      "Do not mark timing as verified. Timing Required can be yes/no, but verification remains manual.",
      "Song Details should be short notable facts/meaning/context I can sometimes say to the audience.",
      "Host Notes should be concise practical performance information: arrangement, feel, dynamics, vocal/guitar reminders, endings and useful cues.",
      linksInstruction,
      sectionInstruction,
      targetKey ? "TARGET / PERFORMANCE KEY REQUEST: " + targetKey : "",
      custom ? "CUSTOM INSTRUCTIONS: " + custom : "",
      "",
      "CURRENT LIVESUITE VALUES:",
      current,
      "",
      "OUTPUT FORMAT:",
      "LIVESUITE SONG IMPORT v2",
      "Title: Correctly Capitalised Title",
      "Artist: Correctly Capitalised Artist",
      "Genres: Rock, Alternative",
      "Energy: medium",
      "Reliability: high",
      "Vocal Difficulty: medium",
      "Suitable Acts: Solo, Roxanna",
      "Set Position: mid-set, closer",
      "Venue Fit: Optional short host note",
      "Duration Seconds: 240",
      "Crowd Function: singalong, medium energy",
      "Lyrics Applicable: yes",
      "Chords Required: yes",
      "Timing Required: no",
      "User BPM: 120",
      "Original BPM: 120",
      "Key: G",
      "Capo: 0",
      "Year: 2000",
      "Time Signature: 4/4",
      "Guitar Tuning: Standard Tuning",
      "Guitar Strings: E A D G B e",
      "Loop Slot:",
      "Preset Slot:",
      "Looping: no",
      "",
      "[Song Details]",
      "Short audience-facing facts and meaning.",
      "[/Song Details]",
      "",
      "[Host Notes]",
      "Short practical performance notes.",
      "[/Host Notes]",
      "",
      "[YouTube Links]",
      "Original | https://www.youtube.com/...",
      "Live | https://www.youtube.com/...",
      "[/YouTube Links]",
      includeSections ? "" : "",
      includeSections ? "[Sections]" : "",
      includeSections ? "[Section]" : "",
      includeSections ? "Type: lyrics" : "",
      includeSections ? "Title: VERSE 1" : "",
      includeSections ? "Singer Screen: yes" : "",
      includeSections ? "Drum Prompter: yes" : "",
      includeSections ? "[Content]" : "",
      includeSections ? "User-provided lyrics/chords go here with spacing preserved." : "",
      includeSections ? "[/Content]" : "",
      includeSections ? "[/Section]" : "",
      includeSections ? "[Section]" : "",
      includeSections ? "Type: tab" : "",
      includeSections ? "Title: GUITAR TAB" : "",
      includeSections ? "Singer Screen: no" : "",
      includeSections ? "Drum Prompter: no" : "",
      includeSections ? "[Content]" : "",
      includeSections ? "User-provided tablature goes here." : "",
      includeSections ? "[/Content]" : "",
      includeSections ? "[/Section]" : "",
      includeSections ? "[/Sections]" : "",
      source.trim() ? "" : "",
      source.trim() ? "SOURCE TEXT PROVIDED BY ME - organise this only; do not replace it from another source:" : "",
      source.trim() ? source : ""
    ].filter(line => line !== "").join("\n");
  }

  function refreshSongImportPrompt() {
    const output = $("songImportPromptOutput");
    if (output) output.value = buildSongImportPrompt();
  }

  async function applySongDetailsImport(text) {
    const imported = parseLiveSuiteSongImport(text);
    pushUndoState();
    applyImportedSongMetadata(imported);
    markDirty();
    pushUndoState();
    setSongImportStatus("Song details and performance data applied. Review them, then save the song.", "success");
  }

  async function applyLyricsImport(text, mode) {
    const structured = parseStructuredImportSections(text);
    if (!structured.length && /\[Sections\]|LIVESUITE SONG IMPORT/i.test(text)) throw new Error("No valid structured sections found. Use ALL-IN-ONE or paste raw lyrics only.");
    const importedSections = structured.length ? structured : parseRawImportSections(text);
    pushUndoState();
    applyImportedSongSections(importedSections, mode);
    markDirty();
    pushUndoState();
    setSongImportStatus(importedSections.length + " section" + (importedSections.length === 1 ? "" : "s") + " created. Review them before saving.", "success");
  }

  async function applyAllSongImport(text, mode) {
    const imported = parseLiveSuiteSongImport(text);
    if (!imported.sections.length) throw new Error("The all-in-one block does not contain a structured [Sections] block.");
    pushUndoState();
    applyImportedSongMetadata(imported);
    applyImportedSongSections(imported.sections, mode);
    markDirty();
    pushUndoState();
    setSongImportStatus("Full import applied: details plus " + imported.sections.length + " sections. Review everything before saving.", "success");
  }

  function snapshotEditorState() {
    syncSectionsFromDOM();
    return JSON.stringify({
      sections,
      title: $("songTitleInput")?.value || "",
      artist: $("artistInput")?.value || "",
      userBpm: $("userBpmInput")?.value || "",
      originalBpm: $("originalBpmInput")?.value || "",
      key: $("keyInput")?.value || "",
      capo: $("capoInput")?.value || "",
      year: $("yearInput")?.value || "",
      timeSignature: $("timeSignatureInput")?.value || "",
      loopSlot: $("loopSlotInput")?.value || "",
      presetSlot: $("presetSlotInput")?.value || "",
      looping: $("loopingInput")?.value || "false",
      songDetails: $("songDetailsInput")?.value || "",
      guitarTuning: getCurrentGuitarTuning(),
      youtubeLinks: getYoutubeLinks(),
      youtubeLinkLabels: getYoutubeLinkLabels(),
      youtube: getYoutubeLinks()[0] || "",
      songNote: $("hostNoteInput")?.value || "",
      performance: {
        genre: $("perfGenre")?.value || "",
        energy: $("perfEnergy")?.value || "",
        reliability: $("perfReliability")?.value || "",
        vocalDifficulty: $("perfVocalDifficulty")?.value || "",
        mode: $("perfMode")?.value || "",
        position: $("perfPosition")?.value || "",
        duration: $("perfDuration")?.value || "",
        venueFit: $("perfVenueFit")?.value || "",
        lyricsNA: !!$("perfLyricsNA")?.checked,
        chordsRequired: !!$("perfChordsRequired")?.checked,
        timingRequired: !!$("perfTimingRequired")?.checked,
        timingVerified: !!$("perfTimingVerified")?.checked,
        crowdFunction: [...document.querySelectorAll("[data-crowd-tag]:checked")].map(node => node.dataset.crowdTag)
      }
    });
  }

  function updateUndoRedoButtons() {
    if ($("undoBtn")) $("undoBtn").disabled = undoStack.length <= 1;
    if ($("redoBtn")) $("redoBtn").disabled = redoStack.length === 0;
  }

  function pushUndoState() {
    if (historyApplying) return;
    const snap = snapshotEditorState();
    if (undoStack[undoStack.length - 1] === snap) return;
    undoStack.push(snap);
    if (undoStack.length > 60) undoStack.shift();
    redoStack = [];
    updateUndoRedoButtons();
  }

  function restoreEditorState(snapshot) {
    if (!snapshot) return;
    const state = JSON.parse(snapshot);
    historyApplying = true;
    sections = JSON.parse(JSON.stringify(state.sections || []));
    if ($("songTitleInput")) $("songTitleInput").value = state.title || "";
    if ($("artistInput")) $("artistInput").value = ArtistNames.display(state.artist);
    if ($("userBpmInput")) $("userBpmInput").value = state.userBpm || "";
    if ($("originalBpmInput")) $("originalBpmInput").value = state.originalBpm || "";
    if ($("keyInput")) $("keyInput").value = state.key || "";
    if ($("capoInput")) $("capoInput").value = state.capo || "";
    if ($("yearInput")) $("yearInput").value = state.year || "";
    if ($("timeSignatureInput")) $("timeSignatureInput").value = state.timeSignature || "";
    if ($("loopSlotInput")) $("loopSlotInput").value = state.loopSlot ?? "";
    if ($("presetSlotInput")) $("presetSlotInput").value = state.presetSlot ?? "";
    if ($("loopingInput")) $("loopingInput").value = String(state.looping ?? "false");
    if ($("songDetailsInput")) $("songDetailsInput").value = state.songDetails || "";
    applyGuitarTuningState(state.guitarTuning || {name:"Standard Tuning",strings:["E","A","D","G","B","e"]});
    setYoutubeLinks(state.youtubeLinks || [state.youtube || ""], state.youtubeLinkLabels || []);
    if ($("hostNoteInput")) $("hostNoteInput").value = state.songNote || "";
    if (state.performance) {
      if ($("perfGenre")) $("perfGenre").value = state.performance.genre || "";
      if ($("perfEnergy")) $("perfEnergy").value = state.performance.energy || "";
      if ($("perfReliability")) $("perfReliability").value = state.performance.reliability || "";
      if ($("perfVocalDifficulty")) $("perfVocalDifficulty").value = state.performance.vocalDifficulty || "";
      if ($("perfMode")) $("perfMode").value = state.performance.mode || "";
      if ($("perfPosition")) $("perfPosition").value = state.performance.position || "";
      if ($("perfDuration")) $("perfDuration").value = state.performance.duration || "";
      if ($("perfVenueFit") && !$("perfVenueFit").disabled) $("perfVenueFit").value = state.performance.venueFit || "";
      if ($("perfLyricsNA")) $("perfLyricsNA").checked = state.performance.lyricsNA === true;
      if ($("perfChordsRequired")) $("perfChordsRequired").checked = state.performance.chordsRequired === true;
      if ($("perfTimingRequired")) $("perfTimingRequired").checked = state.performance.timingRequired === true;
      if ($("perfTimingVerified")) $("perfTimingVerified").checked = state.performance.timingVerified === true;
      const crowd = new Set((state.performance.crowdFunction || []).map(value => String(value).toLowerCase()));
      document.querySelectorAll("[data-crowd-tag]").forEach(node => {
        node.checked = crowd.has(String(node.dataset.crowdTag || "").toLowerCase());
      });
    }
    render();
    updateEditingStatus();
    historyApplying = false;
    updateUndoRedoButtons();
  }

  function performUndo() {
    if (undoStack.length <= 1) return;
    redoStack.push(undoStack.pop());
    restoreEditorState(undoStack[undoStack.length - 1]);
  }

  function performRedo() {
    if (!redoStack.length) return;
    const snap = redoStack.pop();
    undoStack.push(snap);
    restoreEditorState(snap);
  }

  function stripLegacyMarkerFromText(value) {
    const original = String(value || "");
    const cleaned = LS26SectionContent.cleanText(original);
    if (cleaned !== original) legacyMarkerWasRemoved = true;
    return cleaned;
  }

  function stripLegacyMarkerFromHtml(value) {
    const original = String(value || "");
    const holder = document.createElement("div");
    holder.innerHTML = original;

    // Older creator builds could accidentally persist preview-only dash spans.
    // Collapse them back to literal "-" characters before normalising/saving.
    unwrapDashSpans(holder);

    const cleaned = LS26SectionContent.cleanHtml(holder.innerHTML);
    if (cleaned !== original) legacyMarkerWasRemoved = true;
    return cleaned;
  }

  function normaliseVisibleForTypes(section) {
    if (!Object.prototype.hasOwnProperty.call(section || {}, "visibleForTypes")) return null;
    if (section.visibleForTypes == null) return null;
    if (!Array.isArray(section.visibleForTypes)) return null;
    return [...new Set(section.visibleForTypes.map(v => String(v || "").trim()).filter(Boolean))];
  }

  async function loadEventTypes() {
    try {
      const snap = await db.collection("karaokeControl").doc("eventTypes").get();
      const options = snap.exists && Array.isArray(snap.data()?.options)
        ? snap.data().options.map(v => String(v || "").trim()).filter(Boolean)
        : [];
      eventTypes = options.length ? [...new Set(options)] : [...DEFAULT_EVENT_TYPES];
    } catch (error) {
      console.warn("Could not load event/session types for section visibility:", error);
      eventTypes = [...DEFAULT_EVENT_TYPES];
    }
  }

  function sectionVisibleForType(section, type) {
    const allowed = normaliseVisibleForTypes(section);
    if (allowed === null) return true;
    return allowed.some(value => value.toLowerCase() === String(type || "").trim().toLowerCase());
  }

  function defaultSingerScreenVisibility(section) {
    const type = String(section?.type || "lyrics").toLowerCase();
    return !["separator","tab","hostnote","host-note"].includes(type);
  }

  function sectionVisibleOnSingerScreen(section) {
    if (
      section &&
      Object.prototype.hasOwnProperty.call(section, "visibleOnSingerScreen")
    ) {
      return section.visibleOnSingerScreen === true;
    }
    return defaultSingerScreenVisibility(section);
  }

  function sectionVisibleOnDrumPrompter(section) {
    const type = String(section?.type || "lyrics").toLowerCase();
    if (type === "separator") return false;
    if (section && Object.prototype.hasOwnProperty.call(section, "visibleOnDrumPrompter")) {
      return section.visibleOnDrumPrompter === true;
    }
    return !["tab","hostnote","host-note"].includes(type);
  }

  function normalizeSection(section) {
    const type = section?.type || "lyrics";
    if (type === "separator") return { type: "separator" };
    return {
      ...section,
      type,
      // Rename only the generic label; keep custom titles such as INTRO,
      // SOLO and OUTRO and do not change the Firestore section type.
      title: (type === "performanceNote" && /^PERFORMANCE NOTE$/i.test(String(section.title || "").trim())
        ? "KARAOKE NOTE"
        : String(section.title || (type === "performanceNote" ? "KARAOKE NOTE" : type === "hostNote" ? "HOST NOTE" : type === "tab" ? "GUITAR TAB" : "VERSE")).toUpperCase()),
      html: stripLegacyMarkerFromHtml(section.html || ""),
      text: stripLegacyMarkerFromText(section.text || ""),
      visibleForTypes: normaliseVisibleForTypes(section),
      visibleOnSingerScreen: sectionVisibleOnSingerScreen(section),
      visibleOnDrumPrompter: sectionVisibleOnDrumPrompter(section),
      displayAsCard: type === "hostNote" && section.displayAsCard === true,
      pauseMs: Math.max(0, Math.round(Number(section.pauseMs) || 0)),
      scrollSpeedOverride:
        Number.isFinite(Number(section.scrollSpeedOverride)) && Number(section.scrollSpeedOverride) > 0
          ? Math.max(0.1, Math.min(10, Number(section.scrollSpeedOverride)))
          : 0,
      collapsed: section.collapsed === true,
      editorCollapsed: section.editorCollapsed === true,
      style: {
        ...defaultStyle(type),
        ...(section.style || {})
      }
    };
  }

  function makeSection(type, template = null) {
    if (type === "separator") return { type: "separator" };
    if (type === "performanceNote") {
      return normalizeSection({ type, title: template?.title || "KARAOKE NOTE", text: template?.text || "Short instrumental (wait for signal)" });
    }
    if (type === "hostNote") {
      return normalizeSection({
        type,
        title: template?.title || "HOST NOTE",
        text: template?.text || "Private reminder for the host...",
        displayAsCard: template?.displayAsCard === true
      });
    }
    if (type === "tab") {
      return normalizeSection({ type, title: template?.title || "GUITAR TAB", html: blankTabHTML() });
    }
    return normalizeSection({
      type: "lyrics",
      title: template?.title || "VERSE",
      html: template?.html || "",
      style: { ...defaultStyle("lyrics"), color: template?.colour || "#ffffff" }
    });
  }

  function updateEditingStatus() {
    syncSaveButton();
    const title = $("songTitleInput").value.trim() || "New Song";
    const artist = ArtistNames.display($("artistInput").value);
    $("creatorStatus").textContent = `Editing: ${title}${artist ? ` - ${artist}` : ""}`;
  }

  function markDirty() {
    dirty = true;editVersion++;
    updateEditingStatus();
    if (!historyApplying) {
      clearTimeout(markDirty._historyTimer);
      markDirty._historyTimer = setTimeout(pushUndoState, 120);
    }
  }

  function captureSelection(editor) {
    activeEditor = editor;
    const selection = window.getSelection();
    if (selection && selection.rangeCount && editor.contains(selection.anchorNode)) {
      savedRange = selection.getRangeAt(0).cloneRange();
    }
  }

  function restoreSelection() {
    if (!activeEditor) return false;
    activeEditor.focus();
    if (!savedRange) return true;
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(savedRange);
    return true;
  }

  function insertHTMLAtSelection(html) {
    if (!restoreSelection()) return;
    document.execCommand("insertHTML", false, html);
    captureSelection(activeEditor);
    syncSectionsFromDOM();
    markDirty();
  }

  function parseCssRgb(value) {
    const match = String(value || "").match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
  }

  function rgbToHex(rgb) {
    return "#" + rgb.map(value => Math.max(0, Math.min(255, value)).toString(16).padStart(2, "0")).join("");
  }

  function isGreenish(rgb) {
    return !!rgb && rgb[1] >= 150 && rgb[1] - rgb[0] >= 35 && rgb[1] - rgb[2] >= 35;
  }

  function hasUnderlineStyle(element, editor) {
    let node = element;
    while (node && node !== editor) {
      if (node.tagName === "U") return true;
      const inline = String(node.style?.textDecoration || node.style?.textDecorationLine || "");
      if (/underline/i.test(inline)) return true;
      try {
        if (/underline/i.test(getComputedStyle(node).textDecorationLine || "")) return true;
      } catch (_) {}
      node = node.parentElement;
    }
    return false;
  }

  function resolveSectionLyricGreen(editor = activeEditor) {
    if (!editor) return LYRIC_HIGHLIGHT_GREEN;
    const totals = new Map();
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent || hasUnderlineStyle(parent, editor)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    while (walker.nextNode()) {
      const node = walker.currentNode;
      let rgb = null;
      try { rgb = parseCssRgb(getComputedStyle(node.parentElement).color); } catch (_) {}
      if (!isGreenish(rgb)) continue;
      const hex = rgbToHex(rgb);
      const weight = node.nodeValue.replace(/\s+/g, "").length || 1;
      totals.set(hex, (totals.get(hex) || 0) + weight);
    }
    if (totals.size) return [...totals.entries()].sort((a,b) => b[1] - a[1])[0][0];
    try {
      const inherited = parseCssRgb(getComputedStyle(editor).color);
      if (isGreenish(inherited)) return rgbToHex(inherited);
    } catch (_) {}
    return LYRIC_HIGHLIGHT_GREEN;
  }

  function selectionUnderlineElements(editor = activeEditor) {
    if (!editor) return [];
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed) return [];
    const range = selection.getRangeAt(0);
    const found = new Set();
    const addAncestors = node => {
      let element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
      while (element && element !== editor) {
        const inline = String(element.style?.textDecoration || element.style?.textDecorationLine || "");
        if (element.tagName === "U" || /underline/i.test(inline)) found.add(element);
        element = element.parentElement;
      }
    };
    addAncestors(range.startContainer);
    addAncestors(range.endContainer);
    editor.querySelectorAll("u,[style*='text-decoration']").forEach(element => {
      try { if (range.intersectsNode(element)) found.add(element); } catch (_) {}
    });
    return [...found];
  }

  function applyTextColour(colour) {
    if (!restoreSelection()) return false;
    const underlines = selectionUnderlineElements(activeEditor);
    document.execCommand("foreColor", false, colour);
    underlines.forEach(element => {
      element.style.textDecorationColor = colour;
      element.style.webkitTextDecorationColor = colour;
    });
    captureSelection(activeEditor);
    syncSectionsFromDOM();
    markDirty();
    return true;
  }

  function applyCommand(command, value = null) {
    if (command === "foreColor") {
      applyTextColour(value);
      return;
    }
    if (!restoreSelection()) return;
    document.execCommand(command, false, value);
    captureSelection(activeEditor);
    syncSectionsFromDOM();
    markDirty();
  }

  function unwrapElement(element) {
    if (!element?.parentNode) return;
    const parent = element.parentNode;
    while (element.firstChild) parent.insertBefore(element.firstChild, element);
    element.remove();
  }

  function clearUnderlineAncestors(node, editor) {
    let parent = node?.parentElement;
    while (parent && parent !== editor) {
      const next = parent.parentElement;
      if (parent.tagName === "U") {
        unwrapElement(parent);
      } else if (parent.style && /underline/i.test(parent.style.textDecoration || parent.style.textDecorationLine || "")) {
        parent.style.textDecoration = "none";
        parent.style.textDecorationLine = "none";
      }
      parent = next;
    }
  }

  function applyLyricGreenBold(editor = activeEditor) {
    if (!editor) return false;
    captureSelection(editor);
    if (!restoreSelection()) return false;
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed) return false;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return false;

    const fragment = range.extractContents();
    const span = document.createElement("span");
    span.className = "ls26-lyric-green-bold";
    span.style.color = resolveSectionLyricGreen(editor);
    span.style.fontWeight = "900";
    span.style.textDecoration = "none";
    span.appendChild(fragment);
    range.insertNode(span);

    // Remove explicit underline markup from the selected content. If the
    // selection sat inside an older <u> wrapper, unwrap that ancestor too.
    span.querySelectorAll("u").forEach(unwrapElement);
    span.querySelectorAll("[style]").forEach(element => {
      if (/underline/i.test(element.style.textDecoration || element.style.textDecorationLine || "")) {
        element.style.textDecoration = "none";
        element.style.textDecorationLine = "none";
      }
    });
    clearUnderlineAncestors(span, editor);

    const selectedRange = document.createRange();
    selectedRange.selectNodeContents(span);
    selection.removeAllRanges();
    selection.addRange(selectedRange);
    captureSelection(editor);
    syncSectionsFromDOM();
    markDirty();
    return true;
  }

  function applyHeavyBold(editor = activeEditor) {
    if (!editor) return false;
    captureSelection(editor);
    if (!restoreSelection()) return false;
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed) return false;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return false;

    const fragment = range.extractContents();
    const span = document.createElement("span");
    span.className = "ls26-heavy-bold";
    span.style.fontWeight = "900";
    span.appendChild(fragment);
    range.insertNode(span);

    const selectedRange = document.createRange();
    selectedRange.selectNodeContents(span);
    selection.removeAllRanges();
    selection.addRange(selectedRange);
    captureSelection(editor);
    syncSectionsFromDOM();
    markDirty();
    return true;
  }

  function selectionIsHeavyBold(editor = activeEditor) {
    if (!editor || !restoreSelection()) return false;
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed) return false;
    let node = selection.anchorNode;
    if (node?.nodeType === Node.ELEMENT_NODE) {
      node = node.childNodes?.[selection.anchorOffset] || node.firstChild || node;
    }
    const element = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    if (!element || !editor.contains(element)) return false;
    const weight = String(getComputedStyle(element).fontWeight || "");
    return weight === "bold" || Number(weight) >= 700;
  }

  function clearBoldMarkup(root) {
    if (!root?.querySelectorAll) return;
    root.querySelectorAll("b,strong,.ls26-standard-bold,.ls26-heavy-bold,.ls26-normal-weight").forEach(element => unwrapElement(element));
    root.querySelectorAll("[style]").forEach(element => {
      if (element.style?.fontWeight) element.style.fontWeight = "";
    });
  }

  function toggleHeavyBold(editor = activeEditor) {
    if (!editor) return false;
    captureSelection(editor);
    if (!restoreSelection()) return false;
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed) return false;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return false;

    const turningOff = selectionIsHeavyBold(editor);
    if (!restoreSelection()) return false;
    const activeRange = window.getSelection().getRangeAt(0);
    const fragment = activeRange.extractContents();

    if (turningOff) clearBoldMarkup(fragment);

    const span = document.createElement("span");
    span.className = turningOff ? "ls26-normal-bold" : "ls26-heavy-bold";
    span.style.fontWeight = turningOff ? "600" : "900";
    span.appendChild(fragment);
    activeRange.insertNode(span);

    const selectedRange = document.createRange();
    selectedRange.selectNodeContents(span);
    selection.removeAllRanges();
    selection.addRange(selectedRange);
    captureSelection(editor);
    syncSectionsFromDOM();
    markDirty();
    return true;
  }

  function selectionIsBold(editor = activeEditor) {
    if (!editor || !restoreSelection()) return false;
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed) return false;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return false;

    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let foundText = false;
    let allBold = true;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.nodeValue || !node.nodeValue.trim()) continue;
      try { if (!range.intersectsNode(node)) continue; } catch (_) { continue; }
      foundText = true;
      const element = node.parentElement;
      const weight = element ? String(getComputedStyle(element).fontWeight || "") : "";
      const numeric = Number(weight);
      const markupBold = !!element?.closest?.("b,strong,.ls26-standard-bold,.ls26-heavy-bold");
      if (!(markupBold || weight === "bold" || (Number.isFinite(numeric) && numeric >= 600))) {
        allBold = false;
        break;
      }
    }
    return foundText && allBold;
  }

  function toggleSelectedBold(editor = activeEditor, extra = false) {
    if (!editor) return false;
    captureSelection(editor);
    if (!restoreSelection()) return false;
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed) return false;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return false;

    const turningOff = selectionIsBold(editor);
    if (!restoreSelection()) return false;
    const activeSelection = window.getSelection();
    const activeRange = activeSelection.getRangeAt(0);
    const fragment = activeRange.extractContents();
    if (turningOff) clearBoldMarkup(fragment);

    const span = document.createElement("span");
    span.className = turningOff ? "ls26-normal-weight" : (extra ? "ls26-heavy-bold" : "ls26-standard-bold");
    span.style.fontWeight = turningOff ? "400" : (extra ? "900" : "700");
    if (turningOff) span.style.textShadow = "none";
    span.appendChild(fragment);
    activeRange.insertNode(span);

    const selectedRange = document.createRange();
    selectedRange.selectNodeContents(span);
    activeSelection.removeAllRanges();
    activeSelection.addRange(selectedRange);
    captureSelection(editor);
    syncSectionsFromDOM();
    markDirty();
    return true;
  }
  async function copyEditorSelection(editor = activeEditor) {
    if (!editor) return false;
    captureSelection(editor);
    if (!restoreSelection()) return false;

    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed) return false;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return false;

    const fragment = range.cloneContents();
    const holder = document.createElement("div");
    holder.appendChild(fragment);
    unwrapDashSpans(holder);

    internalClipboard = {
      html: holder.innerHTML,
      text: selection.toString()
    };

    try {
      await navigator.clipboard?.writeText?.(internalClipboard.text);
    } catch (_) {}

    window.LS26?.toast?.("Copied");
    return true;
  }

  async function pasteEditorSelection(editor = activeEditor) {
    if (!editor) return false;
    captureSelection(editor);

    let html = internalClipboard?.html || "";
    if (!html) {
      let text = "";
      try {
        text = await navigator.clipboard?.readText?.() || "";
      } catch (_) {}
      if (!text) return false;
      html = esc(text.replace(/\r\n?/g, "\n")).replace(/\n/g, "<br>");
    }

    insertHTMLAtSelection(html);
    const index = Number(editor.dataset.html);
    requestAnimationFrame(() =>
      applyDashColourToEditor(editor, sections[index]?.style?.dashColor || "#777777")
    );
    window.LS26?.toast?.("Pasted");
    return true;
  }

  function applyQuickColour(colour) {
    if (!applyTextColour(colour)) return;
    applyHeavyBold(activeEditor);
  }

  function updateOneShotGreenButtons() {
    document.querySelectorAll("[data-one-shot-green]").forEach(button => {
      button.classList.toggle("is-armed", oneShotGreenArmed);
      button.setAttribute("aria-pressed", String(oneShotGreenArmed));
      button.textContent = oneShotGreenArmed ? "HIGHLIGHT ON" : "HIGHLIGHT";
    });
  }

  function setOneShotGreenArmed(value) {
    oneShotGreenArmed = Boolean(value);
    clearTimeout(oneShotGreenTimer);
    updateOneShotGreenButtons();
  }

  function scheduleOneShotGreen(selectionEditor) {
    if (!oneShotGreenArmed || !selectionEditor) return;
    clearTimeout(oneShotGreenTimer);
    oneShotGreenTimer = setTimeout(() => {
      if (!oneShotGreenArmed) return;
      const selection = window.getSelection();
      if (!selection || !selection.rangeCount || selection.isCollapsed) return;
      const node = selection.anchorNode;
      const editor = node && (node.nodeType === Node.TEXT_NODE ? node.parentElement : node)?.closest?.(".creator-rich-editor");
      if (!editor || editor !== selectionEditor || !editor.contains(selection.focusNode)) return;

      // Turn the mode off before changing the DOM so selectionchange events
      // caused by formatting cannot trigger it a second time.
      setOneShotGreenArmed(false);
      applyLyricGreenBold(editor);
    }, 500);
  }

  function sectionEditorFor(index) {
    return document.querySelector(`[data-index="${index}"] .creator-rich-editor, [data-index="${index}"] textarea[data-note]`);
  }

  function selectAllSection(index) {
    const editor = sectionEditorFor(index);
    if (!editor) return;
    editor.focus();
    if (editor instanceof HTMLTextAreaElement) {
      editor.select();
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(editor);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    captureSelection(editor);
  }

  function sentenceCaseText(text) {
    return String(text || "").toLowerCase().replace(/(^|[.!?]\s+|\n\s*)([a-z])/g, (match, prefix, letter) => prefix + letter.toUpperCase());
  }

  function transformSelectedText(editor, mode) {
    if (!editor) return;
    if (editor instanceof HTMLTextAreaElement) {
      const start=editor.selectionStart,end=editor.selectionEnd;
      if(start===end)return;
      const selected=editor.value.slice(start,end);
      const next=mode==="upper"?selected.toUpperCase():mode==="lower"?selected.toLowerCase():sentenceCaseText(selected);
      editor.setRangeText(next,start,end,"select");
      syncSectionsFromDOM();markDirty();return;
    }
    captureSelection(editor);
    if (!restoreSelection()) return;
    const selection=window.getSelection();
    if(!selection||selection.isCollapsed)return;
    const selected=selection.toString();
    const next=mode==="upper"?selected.toUpperCase():mode==="lower"?selected.toLowerCase():sentenceCaseText(selected);
    document.execCommand("insertText",false,next);
    captureSelection(editor);syncSectionsFromDOM();markDirty();
  }

  function wrapSelectedText(editor) {
    if (!editor) return;
    if (editor instanceof HTMLTextAreaElement) {
      const start=editor.selectionStart,end=editor.selectionEnd;
      if(start===end)return;
      const selected=editor.value.slice(start,end);
      editor.setRangeText(`[ ${selected.trim()} ]`,start,end,"select");
      syncSectionsFromDOM();markDirty();return;
    }
    captureSelection(editor);
    if (!restoreSelection()) return;
    const selection=window.getSelection();
    if(!selection||selection.isCollapsed)return;
    document.execCommand("insertText",false,`[ ${selection.toString().trim()} ]`);
    captureSelection(editor);syncSectionsFromDOM();markDirty();
  }

  function renderFontOptions(selected) {
    return FONTS.map(font => `<option value="${esc(font)}" ${font === selected ? "selected" : ""}>${esc(font)}</option>`).join("");
  }

  function renderSizeOptions() {
    return FONT_SIZES.map(size => `<option value="${size}"></option>`).join("");
  }


  function renderDashColourOptions(selected) {
    const value = selected || "#777777";
    const options = [
      ["Gray (Default)", "#777777"], ["Light Gray", "#b8b8b8"], ["White", "#ffffff"],
      ["Yellow", "#ffe23d"], ["Green", "#42f35c"], ["Bright Teal", "#00ffd5"],
      ["Blue", "#4fa3ff"], ["Red", "#ff4f5e"], ["Bright Orange", "#ff9d2e"],
      ["Dark Orange", "#d96b00"], ["Purple", "#9b5cff"], ["Bright Purple", "#c14cff"]
    ];
    return options.map(([label, colour]) =>
      `<option value="${colour}" ${colour.toLowerCase() === String(value).toLowerCase() ? "selected" : ""}>${label}</option>`
    ).join("");
  }

  function renderTitleColourOptions(selected) {
    const value = selected || "";
    const options = [
      ["Default", ""], ["White", "#ffffff"], ["Gray", "#9aa3ad"], ["Light Gray", "#d4d9de"],
      ["Red", "#ff4f5e"], ["Bright Orange", "#ff9d2e"], ["Dark Orange", "#d96b00"],
      ["Yellow", "#ffe23d"], ["Green", "#42f35c"], ["Bright Teal", "#00ffd5"],
      ["Blue", "#4fa3ff"], ["Purple", "#9b5cff"], ["Bright Purple", "#c14cff"]
    ];
    // A song-specific hex is valid even if it isn't in our preset menu.
    // Include it so rendering a section or saving cannot silently select
    // "Default" and erase that title-colour override.
    if (value && !options.some(([,colour]) => colour.toLowerCase() === String(value).toLowerCase())) {
      options.push([`Custom (${value})`, String(value)]);
    }
    return options.map(([label, colour]) =>
      `<option value="${esc(colour)}" ${label.startsWith("Custom (") ? 'data-custom-title-colour="true"' : ""} ${colour.toLowerCase() === String(value).toLowerCase() ? "selected" : ""}>${esc(label)}</option>`
    ).join("");
  }

  function syncTitleColourPreset(select, colour) {
    if (!select) return;
    const current = String(colour || "").toLowerCase();
    const custom = select.querySelector("option[data-custom-title-colour]");
    const existing = [...select.options].find(opt =>
      !opt.hasAttribute("data-custom-title-colour") && opt.value.toLowerCase() === current
    );
    if (existing) {
      custom?.remove();
      select.value = existing.value;
    } else {
      const option = custom || document.createElement("option");
      option.dataset.customTitleColour = "true";
      option.value = colour;
      option.textContent = `Custom (${colour})`;
      if (!custom) select.append(option);
      select.value = option.value;
    }
  }

  function unwrapDashSpans(root) {
    if (!root) return;
    // These spans exist only to colour dashes in the live editor/viewer.
    // They must never be persisted: a large guitar tab can contain tens of
    // thousands of dashes, turning a small text section into megabytes of HTML.
    root.querySelectorAll("span.creator-dash-char, span.section-dash-char").forEach(span => {
      span.replaceWith(document.createTextNode(span.textContent || "-"));
    });
  }

  function getCleanEditorHtmlForSave(editor) {
    if (!editor) return "";
    const clone = editor.cloneNode(true);
    unwrapDashSpans(clone);
    return clone.innerHTML;
  }

  function applyDashColourToEditor(editor, colour) {
    if (!editor) return;
    const dashColour = colour || "#777777";

    // Unwrap our own generated dash spans first so changing colour never nests.
    unwrapDashSpans(editor);

    const walker = document.createTreeWalker(
      editor,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (!node.nodeValue || !node.nodeValue.includes("-")) return NodeFilter.FILTER_REJECT;
          const parent = node.parentElement;
          if (!parent || parent.closest("script,style,button,select,option")) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    nodes.forEach(node => {
      const parts = node.nodeValue.split("-");
      if (parts.length < 2) return;

      const frag = document.createDocumentFragment();
      parts.forEach((part, index) => {
        if (part) frag.appendChild(document.createTextNode(part));
        if (index < parts.length - 1) {
          const span = document.createElement("span");
          span.className = "creator-dash-char";
          span.style.color = dashColour;
          span.textContent = "-";
          frag.appendChild(span);
        }
      });
      node.replaceWith(frag);
    });
  }

  function refreshAllDashColours() {
    document.querySelectorAll("[data-html]").forEach(editor => {
      const index = Number(editor.dataset.html);
      const section = sections[index];
      if (!section) return;
      applyDashColourToEditor(editor, section.style?.dashColor || "#777777");
    });
  }

  function renderSectionVisibility(index, section) {
    const allowed = normaliseVisibleForTypes(section);
    return `
      <div class="section-visibility-strip" data-visibility-strip="${index}">
        <span class="section-visibility-label">VISIBLE TO</span>
        <div class="section-visibility-types">
          ${eventTypes.map(type => `
            <label title="Show this section during ${esc(type)} sessions">
              <input type="checkbox" data-visible-type="${index}" data-session-type="${esc(type)}" ${allowed === null || sectionVisibleForType(section, type) ? "checked" : ""}>
              <span>${esc(type)}</span>
            </label>`).join("")}
          <label class="section-visibility-singer" title="Show this section on the karaoke singer screen">
            <input type="checkbox" data-visible-singer="${index}" ${sectionVisibleOnSingerScreen(section) ? "checked" : ""}>
            <span>SINGER SCREEN</span>
          </label>
          <label class="section-visibility-drum" title="Show this section on The Dark Stripes drum prompter">
            <input type="checkbox" data-visible-drum="${index}" ${sectionVisibleOnDrumPrompter(section) ? "checked" : ""}>
            <span>DRUM PROMPTER</span>
          </label>
        </div>
        <button type="button" class="section-copy-btn" data-copy-section="${index}" title="Copy this whole section" aria-label="Copy this whole section">⧉</button>
      </div>`;
  }

  function setSectionFontSize(index, rawValue) {
    if (!sections[index]) return;
    const value = Math.max(6, Math.min(120, Math.round(Number(rawValue) || 23)));
    sections[index].style = { ...defaultStyle(sections[index].type), ...(sections[index].style || {}) };
    sections[index].style.fontSize = value;
    const input = document.querySelector(`[data-size="${index}"]`);
    if (input && String(input.value) !== String(value)) input.value = String(value);
    const editor = document.querySelector(`[data-html="${index}"]`);
    if (editor) editor.style.fontSize = `${value}px`;
    markDirty();
  }

  function sectionToolbar(index, section) {
    const style = section.style || defaultStyle(section.type);
    return `
      <div class="rich-toolbar advanced-rich-toolbar">
        <select class="toolbar-select" data-font="${index}" title="Font name">${renderFontOptions(style.fontFamily)}</select>
        <div class="font-size-stepper" title="Section font size">
          <button type="button" data-size-step="${index}" data-step="-1" title="Decrease font size by 1">▼</button>
          <input class="toolbar-select size-select" data-size="${index}" type="number" min="6" max="120" step="1" list="fontSizePresets" value="${Number(style.fontSize) || 23}" aria-label="Font size">
          <button type="button" data-size-step="${index}" data-step="1" title="Increase font size by 1">▲</button>
        </div>
        <button type="button" class="text-colour-control" data-colour="${index}" title="Apply a colour to the selected text" aria-label="Selected text colour">
          <span class="text-colour-icon">T</span>
          <span class="text-colour-swatch" style="background:${esc(style.color || "#ffffff")}"></span>
        </button>
        <button type="button" data-command="bold" title="Bold"><b>B</b></button>
        <button type="button" data-command="italic" title="Italic"><i>I</i></button>
        <button type="button" data-command="underline" title="Underline"><u>U</u></button>
        <button type="button" data-command="insertUnorderedList" title="Bullet list">• LIST</button>
        <button type="button" data-command="insertOrderedList" title="Numbered list">1. LIST</button>
        <button type="button" data-text-case="upper" title="Uppercase selected text">AA</button>
        <button type="button" data-text-case="lower" title="Lowercase selected text">aa</button>
        <button type="button" data-text-case="sentence" title="Sentence case selected text">Aa</button>
        <button type="button" data-wrap-brackets="${index}" title="Wrap selected text in square brackets">[ ]</button>
        <button type="button" class="beat-colour beat-1" data-quick-colour="${LYRIC_HIGHLIGHT_GREEN}" data-match-section-green="1" title="Match this section's existing green + bold">BEAT 1</button>
        <button type="button" class="beat-colour beat-2" data-quick-colour="#00ffd5" title="Bold bright-teal timing marker">BEAT 2</button>
        <button type="button" class="beat-colour beat-3" data-quick-colour="#ffe23d" title="Bold yellow timing marker">BEAT 3</button>
        <button type="button" class="beat-colour beat-4" data-quick-colour="#ff9d2e" title="Bold bright-orange timing marker">BEAT 4</button>
        <button type="button" data-insert-chord="${index}">＋ CHORD</button>
        <button type="button" data-chord-tool="${index}">MARK / EDIT CHORD</button>
        <button type="button" data-insert-tab="${index}">＋ BLANK TAB</button>
        <button type="button" data-insert-link="${index}">＋ LINK</button>
        <label class="dash-colour-control" title="Colour every dash / hyphen character in this section">
          DASHES
          <select data-dash-colour="${index}">${renderDashColourOptions(style.dashColor)}</select>
          <input type="color" data-dash-custom="${index}" value="${esc(style.dashColor || "#777777")}" title="Custom dash colour">
        </label>
        <button type="button" class="one-shot-green ${oneShotGreenArmed ? "is-armed" : ""}" data-one-shot-green="${index}" aria-pressed="${String(oneShotGreenArmed)}" title="Turn on, then select the next text or spaces to apply lyric green + bold once">${oneShotGreenArmed ? "HIGHLIGHT ON" : "HIGHLIGHT"}</button>
        <button type="button" class="extra-bold-btn" data-extra-bold="${index}" title="Extra bold selected text"><b>XB</b></button>
        <button type="button" class="editor-clipboard-btn" data-copy-selection="${index}" title="Copy selected text" aria-label="Copy selected text"><span aria-hidden="true">⧉</span></button>
        <button type="button" class="editor-clipboard-btn" data-paste-selection="${index}" title="Paste" aria-label="Paste"><span aria-hidden="true">▤</span></button>
        <button type="button" class="toolbar-select-all" data-select-section="${index}" title="Select all text in this section">SELECT ALL</button>
      </div>`;
  }

  function noteTextToolbar(index) {
    return `
      <div class="rich-toolbar advanced-rich-toolbar note-text-toolbar">
        <button type="button" data-text-case="upper" title="Uppercase selected text">AA</button>
        <button type="button" data-text-case="lower" title="Lowercase selected text">aa</button>
        <button type="button" data-text-case="sentence" title="Sentence case selected text">Aa</button>
        <button type="button" data-wrap-brackets="${index}" title="Wrap selected text in square brackets">[ ]</button>
        <button type="button" class="toolbar-select-all" data-select-section="${index}" title="Select all text in this section">SELECT ALL</button>
      </div>`;
  }

  function hostNoteToolbar(index, section) {
    const style = section.style || defaultStyle(section.type);
    return `
      <div class="rich-toolbar advanced-rich-toolbar host-note-rich-toolbar">
        <select class="toolbar-select" data-font="${index}" title="Font name">${renderFontOptions(style.fontFamily)}</select>
        <div class="font-size-stepper" title="Section font size">
          <button type="button" data-size-step="${index}" data-step="-1" title="Decrease font size by 1">▼</button>
          <input class="toolbar-select size-select" data-size="${index}" type="number" min="6" max="120" step="1" list="fontSizePresets" value="${Number(style.fontSize) || 23}" aria-label="Font size">
          <button type="button" data-size-step="${index}" data-step="1" title="Increase font size by 1">▲</button>
        </div>
        <button type="button" class="text-colour-control" data-colour="${index}" title="Apply a colour to the selected text" aria-label="Selected text colour">
          <span class="text-colour-icon">T</span>
          <span class="text-colour-swatch" style="background:${esc(style.color || "#ffffff")}"></span>
        </button>
        <button type="button" data-command="bold" title="Bold"><b>B</b></button>
        <button type="button" data-command="italic" title="Italic"><i>I</i></button>
        <button type="button" data-command="underline" title="Underline"><u>U</u></button>
        <button type="button" data-command="insertUnorderedList" title="Bullet list">• LIST</button>
        <button type="button" data-command="insertOrderedList" title="Numbered list">1. LIST</button>
        <button type="button" data-text-case="upper" title="Uppercase selected text">AA</button>
        <button type="button" data-text-case="lower" title="Lowercase selected text">aa</button>
        <button type="button" data-text-case="sentence" title="Sentence case selected text">Aa</button>
        <button type="button" data-wrap-brackets="${index}" title="Wrap selected text in square brackets">[ ]</button>
        <button type="button" data-insert-link="${index}">＋ LINK</button>
        <button type="button" class="extra-bold-btn" data-extra-bold="${index}" title="Extra bold selected text"><b>XB</b></button>
        <button type="button" class="editor-clipboard-btn" data-copy-selection="${index}" title="Copy selected text" aria-label="Copy selected text"><span aria-hidden="true">⧉</span></button>
        <button type="button" class="editor-clipboard-btn" data-paste-selection="${index}" title="Paste" aria-label="Paste"><span aria-hidden="true">▤</span></button>
        <button type="button" class="toolbar-select-all" data-select-section="${index}" title="Select all text in this section">SELECT ALL</button>
      </div>`;
  }

  function cloneSection(value) {
    return value ? JSON.parse(JSON.stringify(value)) : null;
  }

  function insertSectionAt(index, section) {
    syncSectionsFromDOM();
    const safeIndex = Math.max(0, Math.min(sections.length, Number(index)));
    sections.splice(safeIndex, 0, normalizeSection(cloneSection(section)));
    expandedInsertIndex = null;
    markDirty();
    render();
    revealSection(safeIndex);
    return safeIndex;
  }

  function inlineSectionInsertElement(insertIndex) {
    const wrap = document.createElement("div");
    wrap.className = "creator-inline-section-insert";
    wrap.dataset.insertIndex = String(insertIndex);

    if (expandedInsertIndex !== insertIndex) {
      wrap.innerHTML = `
        <button type="button" class="creator-inline-add-strip" data-expand-inline-insert="${insertIndex}" aria-label="Add a section here" title="Add a section here">
          <span class="creator-inline-plus" aria-hidden="true">+</span>
        </button>`;
      return wrap;
    }

    wrap.classList.add("is-expanded");
    wrap.innerHTML = `
      <div class="creator-inline-add-card">
        <div class="creator-inline-add-head">
          <strong>ADD SECTION HERE</strong>
          <div class="creator-inline-add-head-actions">
            <button type="button" class="creator-inline-paste-btn" data-inline-paste="${insertIndex}" ${copiedSection ? "" : "disabled"} title="Paste copied section here" aria-label="Paste copied section here">▤</button>
            <button type="button" class="creator-inline-cancel-btn" data-collapse-inline-insert="${insertIndex}" title="Cancel" aria-label="Collapse add-section controls">×</button>
          </div>
        </div>
        <div class="creator-add-toolbar creator-inline-add-toolbar">
          <button type="button" class="btn ghost" data-inline-add="lyrics" data-insert-index="${insertIndex}">＋ LYRICS / CHORDS</button>
          <button type="button" class="btn ghost" data-inline-add="tab" data-insert-index="${insertIndex}">＋ TAB</button>
          <button type="button" class="btn green" data-inline-add="performanceNote" data-insert-index="${insertIndex}">＋ KARAOKE NOTE</button>
          <button type="button" class="btn teal" data-inline-add="hostNote" data-insert-index="${insertIndex}">＋ HOST NOTE</button>
          <button type="button" class="btn ghost" data-inline-add="separator" data-insert-index="${insertIndex}">＋ SEPARATOR</button>
          <button type="button" class="btn gold" data-inline-template="${insertIndex}">＋ SECTION TEMPLATE</button>
        </div>
      </div>`;
    return wrap;
  }
  function render() {
    const root = $("sectionEditorList");
    root.innerHTML = "";

    sections.forEach((section, index) => {
      const s = normalizeSection(section);
      sections[index] = s;
      const card = document.createElement("article");
      card.className = `creator-section-card type-${s.type} ${s.editorCollapsed ? "editor-collapsed" : ""}`;
      card.dataset.index = index;

      if (s.type === "separator") {
        card.innerHTML = `
          <div class="creator-section-head">
            <strong>SEPARATOR</strong>
            <div class="creator-section-actions">
              <button type="button" data-up="${index}">↑</button>
              <button type="button" data-down="${index}">↓</button>
              <button type="button" data-copy-section="${index}" title="Copy this separator" aria-label="Copy this separator">⧉</button>
              <button type="button" data-remove="${index}">×</button>
            </div>
          </div><hr>`;
      } else {
        const isPerformanceNote = s.type === "performanceNote";
        const isHostNote = s.type === "hostNote";
        card.innerHTML = `
          <div class="creator-section-head">
            <button class="editor-collapse-btn" type="button" data-editor-collapse="${index}" title="Collapse editor section">${s.editorCollapsed ? "▼" : "▲"}</button>
            <input class="section-title-input" data-title="${index}" value="${esc(s.title)}" style="--ls26-section-title-colour:${esc(getEffectiveSectionTitleColour(s))}">
            <div class="creator-section-positioning">
              <label class="load-collapsed-check" title="Checked = load this section closed in Lyric View">
                <input type="checkbox" data-load-collapsed="${index}" ${s.collapsed ? "checked" : ""}>
              </label>
              <div class="section-align-control" title="Align this whole section">
                <button type="button" data-section-align="${index}" data-align="left" class="${(s.style?.textAlign || "left") === "left" ? "active" : ""}" aria-label="Align left">⇤</button>
                <button type="button" data-section-align="${index}" data-align="center" class="${s.style?.textAlign === "center" ? "active" : ""}" aria-label="Align center">↔</button>
                <button type="button" data-section-align="${index}" data-align="right" class="${s.style?.textAlign === "right" ? "active" : ""}" aria-label="Align right">⇥</button>
              </div>
              <span class="section-type-badge ${s.type === "hostNote" ? "host-note-badge" : ""}">${s.type === "tab" ? "TAB" : s.type === "performanceNote" ? "KARAOKE NOTE" : s.type === "hostNote" ? "HOST ONLY" : "LYRICS"}</span>
            </div>
            <div class="creator-section-actions">
              <button type="button" data-up="${index}">↑</button>
              <button type="button" data-down="${index}">↓</button>
              <button type="button" data-duplicate="${index}">⧉</button>
              <button type="button" data-remove="${index}">×</button>
            </div>
            <label class="section-title-colour-control" title="Section title font colour">
              TITLE
              <select data-title-colour="${index}">${renderTitleColourOptions(s.style?.titleColor)}</select>
              <input type="color" data-title-custom="${index}" value="${esc(s.style?.titleColor || getSystemSectionTitleColour(s.title))}" title="Custom title colour">
            </label>
          </div>
          <div class="creator-section-body ${s.editorCollapsed ? "hidden" : ""}">
            ${renderSectionVisibility(index, s)}
            <div class="section-scroll-controls">
              <label class="section-scroll-control section-scroll-pause-control">
                <span class="section-scroll-control-copy">
                  <strong>AUTO-SCROLL PAUSE</strong>
                  <small>Hold at section end before the next section fades in.</small>
                </span>
                <span class="section-scroll-control-value">
                  <input type="text" inputmode="decimal" pattern="[0-9]*[.]?[0-9]*" data-section-pause-seconds="${index}" value="${Number(((s.pauseMs || 0) / 1000).toFixed(3))}" aria-label="Section auto-scroll pause in seconds">
                  <em>s</em>
                </span>
              </label>
              <label class="section-scroll-control section-scroll-speed-control">
                <span class="section-scroll-control-copy">
                  <strong>AUTO-SCROLL SPEED</strong>
                  <small>Override speed for this section. Blank or 0 uses the song speed.</small>
                </span>
                <span class="section-scroll-control-value">
                  <input type="text" inputmode="decimal" pattern="[0-9]*[.]?[0-9]*" data-section-scroll-speed="${index}" value="${s.scrollSpeedOverride ? Number(s.scrollSpeedOverride).toFixed(1) : ""}" aria-label="Section auto-scroll speed override">
                  <em>×</em>
                </span>
              </label>
            </div>
            ${s.type === "hostNote" ? `
              <label class="host-note-display-card-toggle">
                <input type="checkbox" data-host-note-card="${index}" ${s.displayAsCard ? "checked" : ""}>
                <span><strong>Display as card</strong><small>Show this Host Note as a centred 80% width card in LyricView.</small></span>
              </label>` : ""}
            ${isHostNote ? hostNoteToolbar(index, s) : isPerformanceNote ? noteTextToolbar(index) : sectionToolbar(index, s)}
            ${isHostNote
              ? `<div class="creator-rich-editor host-note-rich-editor" data-html="${index}" data-placeholder="Enter host note..." contenteditable="true" style="font-family:${esc(s.style.fontFamily)};font-size:${Number(s.style.fontSize) || 23}px;color:${esc(s.style.color)};text-align:${esc(s.style?.textAlign || "left")}">${s.html || esc(s.text || "").replace(/\\r?\\n/g, "<br>")}</div>`
              : isPerformanceNote
                ? `<textarea class="performance-note-editor" data-note="${index}" style="text-align:${esc(s.style?.textAlign || "left")}">${esc(s.text)}</textarea>`
                : `<div class="creator-rich-editor ${s.type === "tab" ? "tab-editor" : ""}" data-html="${index}" data-placeholder="${s.type === "lyrics" ? "Enter lyrics and chords here..." : ""}" contenteditable="true" style="font-family:${esc(s.style.fontFamily)};font-size:${Number(s.style.fontSize) || 23}px;color:${esc(s.style.color)};text-align:${esc(s.style?.textAlign || "left")}">${s.html || ""}</div>`}
          </div>`;
      }
      root.appendChild(card);
      root.appendChild(inlineSectionInsertElement(index + 1));
    });

    renderSectionNavigator();
    updateCapoColour();
    applySongValueColours();
    root.querySelectorAll("[data-placeholder]").forEach(updateEmptyEditor);
    updateOneShotGreenButtons();
    refreshChordOccurrences();
    // Preview each section's dash colour immediately in the creator.
    requestAnimationFrame(refreshAllDashColours);
  }

  function applySongValueColours() {
    const settings=window.LS26Settings?.get?.() || {};
    const values=[
      ["userBpmInput",settings.userBpmColor || "#00e88a"],
      ["originalBpmInput",settings.originalBpmColor || "#00cafa"],
      ["keyInput",settings.keyColor || "#00cafa"],
      ["capoInput",settings.capoColor || "#ffdb58"]
    ];

    values.forEach(([id,colour]) => {
      const input=$(id);
      if (!input) return;
      input.style.setProperty("color",String(colour),"important");
      input.style.setProperty("font-weight","900","important");
    });
  }

  function updateCapoColour() {
    const input = $("capoInput");
    if (input) input.dataset.zero = String(!Number(input.value));
    applySongValueColours();
  }

  $("capoInput")?.addEventListener("input", updateCapoColour);
  window.addEventListener("ls26:settings-applied", () => {
    updateCapoColour();
    applySongValueColours();
  });

  function renderSectionNavigator() {
    const nav = $("creatorSectionNav");
    if (!nav) return;
    const previousScroll = nav.scrollLeft;
    nav.innerHTML = sections.map((section, index) =>
      `<button type="button" data-jump-section="${index}" aria-label="Go to section ${index + 1}: ${esc(section.title || section.type)}"><span>${esc(section.title || (section.type === "separator" ? "SEPARATOR" : "SECTION"))}</span><i aria-hidden="true"></i></button>`
    ).join("");
    nav.hidden = !sections.length;
    nav.scrollLeft = previousScroll;
    updateNavigatorPosition();
  }

  function updateNavigatorPosition() {
    const cards = [...document.querySelectorAll(".creator-section-card")];
    const top = (document.getElementById("ls26StickyHeader")?.getBoundingClientRect().bottom || 0) + 24;
    let current = 0;
    cards.forEach((card, index) => { if (card.getBoundingClientRect().top <= top) current = index; });
    document.querySelectorAll("[data-jump-section]").forEach(button => {
      const active = Number(button.dataset.jumpSection) === current;
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    });
  }
  let navigatorFrame = 0;
  window.addEventListener("scroll", () => {
    if (navigatorFrame) return;
    navigatorFrame = requestAnimationFrame(() => { navigatorFrame = 0; updateNavigatorPosition(); });
  }, {passive:true});
  document.addEventListener("focusin", event => {
    const scrollInput = event.target.closest?.("[data-section-pause-seconds],[data-section-scroll-speed]");
    if (!scrollInput) return;
    requestAnimationFrame(() => {
      try { scrollInput.select(); } catch (_) {}
    });
  });

  document.addEventListener("click", event => {
    const button = event.target.closest?.("[data-jump-section]");
    if (button) revealSection(Number(button.dataset.jumpSection));
  });

  function updateEmptyEditor(editor) {
    const empty = !editor.textContent.trim() && !editor.querySelector("img,svg,video,audio,iframe,table,.tab-block");
    editor.classList.toggle("is-empty", empty);
  }
  document.addEventListener("change",e=>{if(e.target.closest("#performanceMetadata"))markDirty();});
  document.addEventListener("input", event => {
    const editor = event.target.closest?.(".creator-rich-editor[data-placeholder]");
    if (editor) updateEmptyEditor(editor);
  });

  function syncSectionsFromDOM() {
    document.querySelectorAll("[data-title]").forEach(el => {
      const i = Number(el.dataset.title);
      if (sections[i]) sections[i].title = String(el.value || "").toUpperCase();
    });
    document.querySelectorAll("[data-note]").forEach(el => {
      const i = Number(el.dataset.note);
      if (sections[i]) sections[i].text = el.value;
    });
    document.querySelectorAll("[data-html]").forEach(el => {
      const i = Number(el.dataset.html);
      updateEmptyEditor(el);
      if (sections[i]) {
        // Persist clean semantic HTML, not the thousands of temporary
        // creator-dash-char spans used to colour "-" in the editor.
        sections[i].html = el.classList.contains("is-empty")
          ? ""
          : getCleanEditorHtmlForSave(el);
        if (sections[i].type === "hostNote") {
          sections[i].text = el.classList.contains("is-empty")
            ? ""
            : String(el.innerText || el.textContent || "").replace(/\u00a0/g, " ");
        }
      }
    });
    document.querySelectorAll("[data-load-collapsed]").forEach(el => {
      const i = Number(el.dataset.loadCollapsed);
      if (sections[i]) sections[i].collapsed = el.checked;
    });

    document.querySelectorAll("[data-host-note-card]").forEach(el => {
      const i = Number(el.dataset.hostNoteCard);
      if (sections[i]?.type === "hostNote") sections[i].displayAsCard = el.checked;
    });

    document.querySelectorAll("[data-section-pause-seconds]").forEach(el => {
      const i = Number(el.dataset.sectionPauseSeconds);
      if (!sections[i]) return;
      const seconds = Number(el.value);
      sections[i].pauseMs = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0;
    });

    document.querySelectorAll("[data-section-scroll-speed]").forEach(el => {
      const i = Number(el.dataset.sectionScrollSpeed);
      if (!sections[i]) return;
      const speed = Number(el.value);
      sections[i].scrollSpeedOverride =
        Number.isFinite(speed) && speed > 0
          ? Math.max(0.1, Math.min(10, Number(speed.toFixed(2))))
          : 0;
    });

    document.querySelectorAll("[data-visibility-strip]").forEach(strip => {
      const i = Number(strip.dataset.visibilityStrip);
      if (!sections[i]) return;
      const boxes = [...strip.querySelectorAll(`[data-visible-type="${i}"]`)];
      const selected = boxes.filter(box => box.checked).map(box => box.dataset.sessionType).filter(Boolean);
      sections[i].visibleForTypes = selected.length === eventTypes.length ? null : selected;

      const singerBox = strip.querySelector(`[data-visible-singer="${i}"]`);
      if (singerBox) sections[i].visibleOnSingerScreen = singerBox.checked;
      const drumBox = strip.querySelector(`[data-visible-drum="${i}"]`);
      if (drumBox) sections[i].visibleOnDrumPrompter = drumBox.checked;
    });

    document.querySelectorAll("[data-dash-colour]").forEach(el => {
      const i = Number(el.dataset.dashColour);
      if (sections[i]) {
        sections[i].style = { ...defaultStyle(sections[i].type), ...(sections[i].style || {}) };
        sections[i].style.dashColor = el.value || "#777777";
      }
    });

    document.querySelectorAll("[data-title-colour]").forEach(el => {
      const i = Number(el.dataset.titleColour);
      if (sections[i]) {
        sections[i].style = { ...defaultStyle(sections[i].type), ...(sections[i].style || {}) };
        // The picker may contain a custom hex absent from standard presets.
        // Never turn an unselected dropdown into an accidental "Default".
        const custom = document.querySelector(`[data-title-custom="${i}"]`);
        sections[i].style.titleColor = el.selectedIndex >= 0
          ? el.value
          : (custom?.value || sections[i].style.titleColor || "");
      }
    });
    refreshChordOccurrences();
  }

  function showConfirm(title, message) {
    $("confirmTitle").textContent = title;
    $("confirmMessage").textContent = message;
    $("confirmModal").classList.remove("hidden");
    return new Promise(resolve => {
      confirmResolver = resolve;
    });
  }

  function closeConfirm(value) {
    $("confirmModal").classList.add("hidden");
    if (confirmResolver) confirmResolver(value);
    confirmResolver = null;
  }

  async function leaveWithoutSaving() {
    const timing=window.LS26CreatorTiming?.snapshot();
    if (dirty||timing?.manualDirty||timing?.sourceChanged) {
      const text=dirty&&timing?.manualDirty?'Unsaved song and timing edits will be lost. Leave this page?':timing?.manualDirty?'Unsaved timing edits will be lost. Leave this page?':dirty?'Unsaved song changes will be lost. Leave this page?':'Timing needs update because the song changed. Saved timing remains available for review when you return. Leave this page?';
      if(!await window.LS26Dialogs.confirm(text,{title:dirty||timing?.manualDirty?'Unsaved changes':'Timing needs update',confirmText:'LEAVE PAGE'})){syncSaveButton();return false;}
    }
    dirty=false;syncSaveButton();window.LS26CreatorTiming?.permitNavigation();history.back();return true;
  }


  function renderSetlistMembership() {
    const list = $("setlistMembershipList");
    const summary = $("setlistMembershipSummary");
    if (!list || !summary) return;

    if (!availableSetlists.length) {
      list.innerHTML = `<span class="setlist-membership-empty">No setlists found.</span>`;
      summary.textContent = "Not in any setlist";
      return;
    }

    const selectedCount = availableSetlists.filter(item => selectedSetlistIds.has(item.id)).length;
    summary.textContent = selectedCount
      ? `${selectedCount} setlist${selectedCount === 1 ? "" : "s"} selected`
      : "Not in any setlist";

    list.innerHTML = availableSetlists.map(setlist => {
      const checked = selectedSetlistIds.has(setlist.id);
      const songCount = Array.isArray(setlist.songIds) ? setlist.songIds.length : 0;
      return `
        <label class="creator-setlist-chip ${checked ? "selected" : ""}">
          <input type="checkbox" data-setlist-membership="${esc(setlist.id)}" ${checked ? "checked" : ""}>
          <span>
            <strong>${esc(setlist.name || "Untitled Setlist")}</strong>
            <small>${songCount} song${songCount === 1 ? "" : "s"}</small>
          </span>
        </label>
      `;
    }).join("");
  }

  async function loadSetlistMembership(songId = firebaseId) {
    const list = $("setlistMembershipList");
    const summary = $("setlistMembershipSummary");
    if (list) list.innerHTML = `<span class="setlist-membership-empty">Loading...</span>`;
    if (summary) summary.textContent = "Loading setlists...";

    try {
      const snap = await db.collection("lyricsSetlists").get();
      availableSetlists = snap.docs.map(doc => {
        const data = doc.data() || {};
        return {
          id: doc.id,
          name: data.name || "Untitled Setlist",
          songIds: Array.isArray(data.songIds) ? data.songIds : []
        };
      }).sort((a, b) =>
        String(a.name).localeCompare(String(b.name), undefined, { sensitivity: "base" })
      );

      selectedSetlistIds = new Set(
        songId
          ? availableSetlists.filter(item => item.songIds.includes(songId)).map(item => item.id)
          : []
      );

      renderSetlistMembership();
    } catch (error) {
      console.error("Could not load setlists:", error);
      availableSetlists = [];
      selectedSetlistIds = new Set();
      if (list) list.innerHTML =
        `<span class="setlist-membership-empty error">Could not load setlists.</span>`;
      if (summary) summary.textContent = "Setlists unavailable";
    }
  }

  async function saveSetlistMembership(songId) {
    if (!availableSetlists.length) return;

    // lyricsSetlists writes use the existing Firebase Admin authentication
    // session. No second login is shown on this page.
    if (window.auth && !auth.currentUser) {
      console.warn("Song saved, but setlist membership was not changed because no Firebase Admin session is active.");
      return;
    }

    const operations = [];

    availableSetlists.forEach(setlist => {
      const currentlyContains = setlist.songIds.includes(songId);
      const shouldContain = selectedSetlistIds.has(setlist.id);

      if (currentlyContains === shouldContain) return;

      const ref = db.collection("lyricsSetlists").doc(setlist.id);
      operations.push(
        ref.set({
          songIds: shouldContain
            ? firebase.firestore.FieldValue.arrayUnion(songId)
            : firebase.firestore.FieldValue.arrayRemove(songId),
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true })
      );
    });

    await Promise.all(operations);
  }

  async function load() {
    await Promise.all([loadSectionTitleDefaults(), loadEventTypes(), loadGuitarTunings()]);
    if (!firebaseId) {
      sections = [makeSection("lyrics")];
      const inbox=new URLSearchParams(location.search);if(inbox.has("inboxId")){$("songTitleInput").value=inbox.get("inboxTitle")||"";$("artistInput").value=inbox.get("inboxArtist")||"";}
      updateEditingStatus();
      render();
      dirty = false;
      syncSaveButton();
      return;
    }

    const doc = await db.collection("lyrics").doc(firebaseId).get();
    if (!doc.exists) {
      await LS26Dialogs.alert("Song not found");
      return;
    }

    loadedSong = doc.data() || {};
    for(const [field,id]of Object.entries({genre:'perfGenre',energy:'perfEnergy',reliability:'perfReliability',vocalDifficulty:'perfVocalDifficulty',performanceMode:'perfMode',setPosition:'perfPosition',durationSeconds:'perfDuration',venueFit:'perfVenueFit'}))if($(id))$(id).value=Array.isArray(loadedSong[field])?loadedSong[field].join(', '):loadedSong[field]||'';
    for(const [field,id]of [['energy','perfEnergy'],['reliability','perfReliability'],['vocalDifficulty','perfVocalDifficulty']]){const node=$(id),value=loadedSong[field];if(node&&value&&![...node.options].some(o=>o.value===value)){const option=document.createElement('option');option.value=value;option.textContent=value+' (existing tag)';node.append(option);node.value=value;}}
    if($('perfVenueFit')&&loadedSong.venueFit&&typeof loadedSong.venueFit==='object'){$('perfVenueFit').disabled=true;$('perfVenueFit').value='Structured venue fit retained';}
    for(const [field,id]of Object.entries({chordsRequired:'perfChordsRequired',timingRequired:'perfTimingRequired',timingVerified:'perfTimingVerified'}))if($(id))$(id).checked=loadedSong[field]===true;
    if($('perfLyricsNA'))$('perfLyricsNA').checked=loadedSong.lyricsApplicable===false;
    document.querySelectorAll('[data-crowd-tag]').forEach(node=>node.checked=LS26Intelligence.values(loadedSong.crowdFunction).includes(node.dataset.crowdTag));
    if(new URLSearchParams(location.search).has('missing')){$('performanceMetadata').open=true;}

    let migrationNeedsManualSave = false;
    legacyMarkerWasRemoved = false;
    sections = Array.isArray(loadedSong.sections)
      ? loadedSong.sections.map(normalizeSection)
      : [];

    // One-time migration for songs created by the old Lyrics Creator that
    // prefixed sections with **●** / ● or stored the prompt as lyrics. The editor opens clean,
    // and the cleaned sections are persisted silently when permissions allow.
    if (legacyMarkerWasRemoved) {
      try {
        await db.collection("lyrics").doc(firebaseId).set({
          // JSON round-trip ensures the section array contains plain Firestore-
      // serializable values only; no DOM/helper objects can leak into the write.
      sections: sections.map(normalizeSection).map(section => JSON.parse(JSON.stringify(section))),
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge:true });
        loadedSong.sections = JSON.parse(JSON.stringify(sections));
        legacyMarkerWasRemoved = false;
      } catch (migrationError) {
        console.warn("Legacy section marker was removed in the editor but could not be auto-saved:", migrationError);
        migrationNeedsManualSave = true;
      }
    }

    $("creatorHeading").textContent = "✎ EDIT SONG";
    $("songTitleInput").value = loadedSong.title || "";
    $("artistInput").value = ArtistNames.display(loadedSong.artist);
    $("userBpmInput").value = loadedSong.userBpm || "";
    $("originalBpmInput").value = loadedSong.originalBpm || "";
    $("keyInput").value = loadedSong.key || "";
    $("capoInput").value = loadedSong.capo || "";
    $("yearInput").value = loadedSong.year || "";
    $("timeSignatureInput").value = loadedSong.timeSignature || "4/4";
    $("loopSlotInput").value = loadedSong.loopSlot ?? "";
    $("presetSlotInput").value = loadedSong.presetSlot ?? "";
    $("loopingInput").value = String(loadedSong.looping === true || ["true","yes"].includes(String(loadedSong.looping).toLowerCase()));
    $("songDetailsInput").value = loadedSong.songDetails || "";
    applyGuitarTuningState(loadedSong.guitarTuning || {
      name:"Standard Tuning",
      strings:["E","A","D","G","B","e"]
    });
    setYoutubeLinks(
      Array.isArray(loadedSong.youtubeLinks) && loadedSong.youtubeLinks.length ? loadedSong.youtubeLinks : [loadedSong.youtubeLink || ""],
      Array.isArray(loadedSong.youtubeLinkLabels) ? loadedSong.youtubeLinkLabels : []
    );
    $("hostNoteInput").value = loadedSong.note || "";
    await loadSetlistMembership(firebaseId);

    updateEditingStatus();
    render();
    dirty = migrationNeedsManualSave;
    syncSaveButton();
  }

  async function save() {
    if(songSaving)return false;
    songSaving=true;syncSaveButton();
    try{
      const timing=window.LS26CreatorTiming?.snapshot();let saveBoth=false;
      if(dirty&&timing?.manualDirty){
        const decision=await window.LS26Dialogs.choose('Save both the song and timing, or save only the song and keep your timing draft here? Unresolved timing stays flagged for review.',{title:'Unsaved song and timing',choices:[{value:'both',label:'SAVE BOTH'},{value:'song',label:'SAVE SONG ONLY'}]});
        if(!decision)return false;saveBoth=decision==='both';
      }
      return await saveSongRecord(saveBoth);
    }finally{songSaving=false;syncSaveButton();}
  }

  async function saveSongRecord(saveBoth=false) {
    syncSectionsFromDOM();
    const savedEditVersion=editVersion;
    const title = $("songTitleInput").value.trim();
    const artist = ArtistNames.display($("artistInput").value);
    if (!title || !artist) {
      await LS26Dialogs.alert("Title and artist are required.");
      return;
    }

    const id = firebaseId || `${title}${artist}`.toLowerCase().replace(/[^a-z0-9]/g, "");
    const data = {
      // Preserve metadata not owned by this editor, including legacy tag formats.
      ...Object.fromEntries(['vibe','genres','reliabilityScore','energyPeak','setFrequency','metadataManager'].filter(k=>loadedSong?.[k]!==undefined).map(k=>[k,loadedSong[k]])),
      genre:$('perfGenre')?.value||'',energy:$('perfEnergy')?.value||'',reliability:$('perfReliability')?.value||'',vocalDifficulty:$('perfVocalDifficulty')?.value||'',
      performanceMode:LS26Intelligence.values($('perfMode')?.value),setPosition:LS26Intelligence.values($('perfPosition')?.value),venueFit:$('perfVenueFit')?.disabled?loadedSong.venueFit:$('perfVenueFit')?.value||'',durationSeconds:Number($('perfDuration')?.value)||null,
      lyricsApplicable:!$('perfLyricsNA')?.checked,chordsRequired:!!$('perfChordsRequired')?.checked,timingRequired:!!$('perfTimingRequired')?.checked,timingVerified:!!$('perfTimingVerified')?.checked,
      crowdFunction:[...new Set([...LS26Intelligence.values(loadedSong?.crowdFunction).filter(t=>![...document.querySelectorAll('[data-crowd-tag]')].some(n=>n.dataset.crowdTag===t)),...[...document.querySelectorAll('[data-crowd-tag]:checked')].map(n=>n.dataset.crowdTag)])],
      title,
      artist,
      userBpm: $("userBpmInput").value,
      originalBpm: $("originalBpmInput").value,
      key: $("keyInput").value.trim(),
      capo: $("capoInput").value.trim(),
      year: $("yearInput").value,
      timeSignature: $("timeSignatureInput").value.trim() || "4/4",
      loopSlot: $("loopSlotInput").value === "" ? null : Number($("loopSlotInput").value),
      presetSlot: $("presetSlotInput").value.trim() || null,
      looping: $("loopingInput").value === "true",

      // Preserve LyricView's saved song-level autoscroll speed when editing.
      // LyricsCreator replaces the whole song document on save, so this field
      // must be explicitly carried forward or it would reset to 1.0×.
      hostScrollSpeed:
        firebaseId && Number.isFinite(Number(loadedSong?.hostScrollSpeed))
          ? Math.max(0.1, Math.min(10, Number(loadedSong.hostScrollSpeed)))
          : 1,

      songDetails: $("songDetailsInput").value.trim(),
      guitarTuning: getCurrentGuitarTuning(),
      youtubeLink: getYoutubeLinks()[0] || "",
      youtubeLinks: getYoutubeLinks(),
      youtubeLinkLabels: getYoutubeLinkLabels(),
      note: $("hostNoteInput").value,
      sections: sections.map(normalizeSection),
      // Public Song List visibility is managed elsewhere.
      // Preserve existing value; new songs stay hidden by default.
      publicSongListVisible: firebaseId ? loadedSong?.publicSongListVisible === true : false,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };
    if (!firebaseId) data.createdAt = firebase.firestore.FieldValue.serverTimestamp();

    // Firestore documents are limited to 1 MiB. Check the serializable payload
    // (timestamps replaced with null only for this estimate) before attempting
    // the write so any genuinely oversized song gets a useful message.
    const sizeProbe = { ...data, updatedAt: null };
    if (Object.prototype.hasOwnProperty.call(sizeProbe, "createdAt")) sizeProbe.createdAt = null;
    const estimatedBytes = new TextEncoder().encode(JSON.stringify(sizeProbe)).length;
    if (estimatedBytes > 950 * 1024) {
      await LS26Dialogs.alert(
        `Could not save song: the cleaned song data is about ${Math.ceil(estimatedBytes / 1024)} KB, which is too close to Firestore's 1 MiB document limit.`
      );
      return;
    }

    $("saveSongBtn").disabled = true;
    try {
      await db.collection("lyrics").doc(id).set(data, { merge: false });
      window.LS26Data?.invalidate?.("lyrics");
      const inboxId=new URLSearchParams(location.search).get("inboxId");
      if(inboxId){try{const ref=db.collection("songInbox").doc(inboxId),normal=s=>String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();await db.runTransaction(async tx=>{const snap=await tx.get(ref);if(snap.exists){const row=snap.data();if(normal(row.title)===normal(title)&&(!row.artist||normal(row.artist)===normal(artist)))tx.update(ref,{status:'Added',inboxStatusId:null,linkedSongId:id,preparationProgress:'Needs practice',updatedAt:firebase.firestore.FieldValue.serverTimestamp()});}});}catch(e){window.LS26?.toast('Song saved; Inbox status could not be updated: '+e.message);}}

      try {
        await saveSetlistMembership(id);
      } catch (setlistError) {
        console.error("Song saved but setlist membership update failed:", setlistError);
        await showConfirm(
          "Song Saved",
          "The song was saved, but one or more setlist changes could not be saved. Check your Firebase Admin login and lyricsSetlists permissions."
        );
      }

      dirty = editVersion!==savedEditVersion;loadedSong=data;syncSaveButton();
      if(dirty){window.LS26?.toast('Song saved. New edits made during saving are still unsaved; save again before saving timing.');return true;}
      const timing=window.LS26CreatorTiming;
      if(timing?.snapshot().loaded){
        await timing.refreshSource();
        if(saveBoth&&!await timing.save()){
          await window.LS26Dialogs.alert('The song was saved. Timing was not saved; your timing draft is still here. Open Chord Timing to review the conflict or error.');return false;
        }
        const state=timing.snapshot();
        if(state.dirty||state.needsReview||saveBoth){
          window.LS26?.toast(saveBoth?'Song and timing saved.':state.manualDirty?'Song saved. Your unsaved timing draft is kept here.':'Song saved. Timing needs update; review or save it in Chord Timing.');return true;
        }
      }
      location.href = `lyricview.html?id=${encodeURIComponent(id)}`;return true;
    } catch (error) {
      console.error(error);
      await LS26Dialogs.alert(`Could not save song: ${error.message}`);
      syncSaveButton();return false;
    }
  }

  function moveSection(index, delta) {
    syncSectionsFromDOM();
    const target = index + delta;
    if (target < 0 || target >= sections.length) return;
    [sections[index], sections[target]] = [sections[target], sections[index]];
    markDirty();
    render();
  }

  async function loadLinkSongs() {
    if (linkSongs.length) return linkSongs;

    const snap = await db.collection("lyrics").get();
    linkSongs = snap.docs
      .map(doc => {
        const data = doc.data() || {};
        return {
          id: doc.id,
          title: data.title || "Untitled",
          artist: ArtistNames.display(data.artist)
        };
      })
      .sort((a, b) =>
        String(a.title).localeCompare(String(b.title), undefined, { sensitivity: "base" })
      );

    return linkSongs;
  }

  async function openLinkModal(editor) {
    captureSelection(editor);

    const select = $("linkSongSelect");
    const label = $("linkLabelInput");

    select.innerHTML = `<option value="">Loading songs...</option>`;
    label.value = "";
    $("linkModal").classList.remove("hidden");

    try {
      const songs = await loadLinkSongs();

      select.innerHTML =
        `<option value="">Choose a song...</option>` +
        songs.map(song =>
          `<option value="${esc(song.id)}">${esc(song.title)}${song.artist ? ` — ${esc(ArtistNames.display(song.artist))}` : ""}</option>`
        ).join("");

      // Do not default to the current song; user deliberately chooses target.
      select.value = "";
    } catch (error) {
      console.error("Could not load songs for link:", error);
      select.innerHTML = `<option value="">Could not load songs</option>`;
    }
  }

  function insertSelectedSongLink() {
    const songId = $("linkSongSelect").value;
    if (!songId) return;

    const song = linkSongs.find(item => item.id === songId);
    if (!song) return;

    const customLabel = $("linkLabelInput").value.trim();
    const linkLabel = customLabel || `${song.title}${song.artist ? ` - ${song.artist}` : ""}`;

    const html =
      `<a class="lyrics-song-link" href="lyricview.html?id=${encodeURIComponent(song.id)}" ` +
      `data-song-link="${esc(song.id)}">${esc(linkLabel)}</a>`;

    $("linkModal").classList.add("hidden");
    insertHTMLAtSelection(html);
  }

  function openChordModal(editor, correction=false) {
    if(!editor)return;
    captureSelection(editor);
    if(correction&&(!savedRange||!editor.contains(savedRange.commonAncestorContainer))){LS26Dialogs.alert('Select text in this section first.');return;}
    if(correction&&savedRange&&editor.contains(savedRange.commonAncestorContainer)){
      const node=savedRange.startContainer;
      const marked=(node.nodeType===3?node.parentElement:node).closest?.('[data-ls26-chord],.inserted-chord,[data-chord],.chord-token');
      if(marked&&editor.contains(marked)){savedRange.selectNode(marked);}
      else if(savedRange.collapsed&&node.nodeType===3){
        const text=node.nodeValue,at=savedRange.startOffset;
        for(const token of text.matchAll(/\S+/g))if(token.index<=at&&token.index+token[0].length>=at){savedRange.setStart(node,token.index);savedRange.setEnd(node,token.index+token[0].length);break;}
      }
    }
    const selected=correction?savedRange?.toString().trim()||'':'';
    if(correction&&!selected){LS26Dialogs.alert('Select the text to mark, or tap inside an existing chord, then open the chord tool.');return;}
    $('chordInput').value=selected||'G';$('chordPreview').textContent=selected||'G';
    $('chordModal').querySelector('h3').textContent=correction?'MARK / EDIT CHORD':'INSERT CHORD';
    $('insertChordConfirmBtn').textContent=correction?'MARK / UPDATE':'INSERT';
    $('unmarkChordBtn').hidden=!correction;$('chordError').textContent='';
    $('chordModal').classList.remove('hidden');
    setTimeout(()=>$('chordInput').select(),30);
  }
  function applyChordCorrection(exclude=false){
    const value=$('chordInput').value.trim();
    if(!exclude&&!window.LS26Chords.isChord(value)){$('chordError').textContent='Enter one chord, such as (G), Am7 or Bbmaj7/D.';return;}
    const displayed=exclude?savedRange?.toString():value;
    if(!displayed)return;
    $('chordModal').classList.add('hidden');
    // execCommand strips data-only span attributes in Chromium. Use a Range
    // and the editor's snapshot undo history so exclusion metadata survives.
    if(!restoreSelection())return;
    pushUndoState();
    const selection=window.getSelection(),range=selection.getRangeAt(0);
    const marker=document.createElement(exclude?'span':'strong');
    marker.dataset.ls26Chord=exclude?'exclude':'include';if(!exclude)marker.className='inserted-chord';
    marker.textContent=displayed;range.deleteContents();range.insertNode(marker);
    range.setStartAfter(marker);range.collapse(true);selection.removeAllRanges();selection.addRange(range);
    captureSelection(activeEditor);syncSectionsFromDOM();markDirty();pushUndoState();
  }

  function openColourModal(editor) {
    captureSelection(editor);

    // Re-render on open so the palette always reflects the current
    // Default Displayable Colours from App Settings.
    renderModals();

    // Keep the selected range internally, but dismiss Android/Chrome's native
    // selection toolbar and handles so they do not overlap the LiveSuite modal.
    const selection = window.getSelection();
    if (selection?.rangeCount) selection.removeAllRanges();
    try { editor?.blur?.(); } catch (_) {}

    $("colourModal").classList.remove("hidden");
  }

  function renderModals() {
    if ($("fontSizePresets")) $("fontSizePresets").innerHTML = renderSizeOptions();
    $("chordQuickGrid").innerHTML = ["C", "D", "E", "F", "G", "A", "B", "Am", "Em", "Dm", "G7", "Cmaj7", "F#m", "Bb"].map(chord => `<button type="button" data-chord-quick="${esc(chord)}">${esc(chord)}</button>`).join("");
    $("colourPalette").innerHTML = displayColours().map(([name, colour]) => `<button type="button" data-palette-name="${esc(name)}" data-palette-colour="${colour}" title="${esc(name)}"><span style="background:${colour}"></span>${esc(name)}</button>`).join("");
    $("templateGrid").innerHTML = TEMPLATES.map((template, index) => `<button type="button" data-template="${index}"><strong>${esc(template.label)}</strong><span>${esc(template.type)}</span></button>`).join("");
  }

  window.addEventListener("ls26:settings-applied", () => {
    if ($("colourPalette")) renderModals();
  });

  document.addEventListener("focusin", event => {
    if (!event.target.matches?.("[data-title]")) return;
    // Section-title editing is intentionally replacement-friendly.
    requestAnimationFrame(() => event.target.select());
  });

  document.addEventListener("paste", event => {
    const editor = event.target.closest?.(".creator-rich-editor[contenteditable='true']");
    if (!editor) return;

    // Always paste as plain text. This strips external fonts, line heights,
    // margins, spans, classes and all other copied formatting while keeping
    // the Lyrics Creator's own section formatting authoritative.
    event.preventDefault();
    const text = (event.clipboardData || window.clipboardData)?.getData("text/plain") || "";
    captureSelection(editor);
    const safeHtml = esc(text.replace(/\r\n?/g, "\n")).replace(/\n/g, "<br>");
    insertHTMLAtSelection(safeHtml);
    const index = Number(editor.dataset.html);
    requestAnimationFrame(() => applyDashColourToEditor(editor, sections[index]?.style?.dashColor || "#777777"));
  });

  document.addEventListener("selectionchange", () => {
    const selection = window.getSelection();
    const node = selection?.anchorNode;
    const editor = node && (node.nodeType === Node.TEXT_NODE ? node.parentElement : node)?.closest?.(".creator-rich-editor");
    if (editor) {
      captureSelection(editor);
      if (oneShotGreenArmed && selection && !selection.isCollapsed) scheduleOneShotGreen(editor);
    }
  });

  document.addEventListener("input", event => {
    if (event.target.closest?.("[data-timing-workspace]")) return;
    if (event.target.matches("input, textarea, [contenteditable='true']")) markDirty();
    if (event.target.id === "songTitleInput" || event.target.id === "artistInput") updateEditingStatus();
    if (event.target.id === "capoInput") updateCapoColour();
    if (event.target.id === "chordInput") $("chordPreview").textContent = event.target.value || "—";

    if (event.target.matches("[data-title]")) {
      const start = event.target.selectionStart;
      const end = event.target.selectionEnd;
      const upper = String(event.target.value || "").toUpperCase();
      if (event.target.value !== upper) {
        event.target.value = upper;
        try { event.target.setSelectionRange(start, end); } catch (_) {}
      }
      syncSectionsFromDOM();
      renderSectionNavigator();
      const index = Number(event.target.dataset.title);
      if (sections[index] && !sections[index].style?.titleColor) {
        event.target.style.setProperty("--ls26-section-title-colour", getSystemSectionTitleColour(event.target.value));
        const custom = document.querySelector(`[data-title-custom="${index}"]`);
        if (custom) custom.value = getSystemSectionTitleColour(event.target.value);
      }
    } else if (event.target.matches("[data-note],[data-html],[data-load-collapsed],[data-visible-type],[data-visible-singer],[data-visible-drum],[data-host-note-card],[data-section-pause-seconds],[data-section-scroll-speed]")) {
      syncSectionsFromDOM();
    }

    // Colour strips update LIVE while the native colour picker is dragged.
    if (event.target.matches("[data-dash-custom]")) {
      event.target.dispatchEvent(new Event("change", { bubbles: true }));
    }

    if (event.target.matches("[data-title-custom]")) {
      const colourInput = event.target;
      const index = Number(colourInput.dataset.titleCustom);

      if (sections[index]) {
        sections[index].style = {
          ...defaultStyle(sections[index].type),
          ...(sections[index].style || {})
        };

        sections[index].style.titleColor = colourInput.value;

        const titleInput = document.querySelector(`[data-title="${index}"]`);
        if (titleInput) titleInput.style.setProperty("--ls26-section-title-colour", colourInput.value);

        // Keep a real selected custom option, not selectedIndex=-1: a later
        // syncSectionsFromDOM() must preserve this override during Save.
        syncTitleColourPreset(document.querySelector(`[data-title-colour="${index}"]`), colourInput.value);

        markDirty();
      }
    }
  });

  document.addEventListener("change", event => {
    if (event.target.id === "loopingInput") {
      markDirty();
      return;
    }

    const font = event.target.closest("[data-font]");
    if (font) {
      const index = Number(font.dataset.font);
      const editor = document.querySelector(`[data-html="${index}"]`);
      sections[index].style.fontFamily = font.value;
      editor.style.fontFamily = font.value;
      captureSelection(editor);
      applyCommand("fontName", font.value);
      markDirty();
      return;
    }

    const size = event.target.closest("[data-size]");
    if (size) {
      setSectionFontSize(Number(size.dataset.size), size.value);
      return;
    }

    const textColour = event.target.closest("[data-text-colour]");
    if (textColour) {
      const index = Number(textColour.dataset.textColour);
      const editor = textColour.closest(".creator-section-body")?.querySelector(".creator-rich-editor");
      if (editor) {
        captureSelection(editor);
        applyCommand("foreColor", textColour.value);
        sections[index].style = { ...defaultStyle(sections[index].type), ...(sections[index].style || {}) };
        sections[index].style.color = textColour.value;
      }
      markDirty();
      return;
    }

    const dashColour = event.target.closest("[data-dash-colour]");
    if (dashColour) {
      const index = Number(dashColour.dataset.dashColour);
      sections[index].style = { ...defaultStyle(sections[index].type), ...(sections[index].style || {}) };
      sections[index].style.dashColor = dashColour.value || "#777777";

      const custom = document.querySelector(`[data-dash-custom="${index}"]`);
      if (custom) custom.value = sections[index].style.dashColor;

      const editor = document.querySelector(`[data-html="${index}"]`);
      applyDashColourToEditor(editor, sections[index].style.dashColor);
      markDirty();
      return;
    }

    const dashCustom = event.target.closest("[data-dash-custom]");
    if (dashCustom) {
      const index = Number(dashCustom.dataset.dashCustom);
      sections[index].style = { ...defaultStyle(sections[index].type), ...(sections[index].style || {}) };
      sections[index].style.dashColor = dashCustom.value || "#777777";

      const select = document.querySelector(`[data-dash-colour="${index}"]`);
      if (select) {
        const matching = [...select.options].some(opt => opt.value.toLowerCase() === dashCustom.value.toLowerCase());
        if (matching) select.value = dashCustom.value;
      }

      const editor = document.querySelector(`[data-html="${index}"]`);
      applyDashColourToEditor(editor, sections[index].style.dashColor);
      markDirty();
      return;
    }

    const titleColour = event.target.closest("[data-title-colour]");
    if (titleColour) {
      const index = Number(titleColour.dataset.titleColour);
      sections[index].style = { ...defaultStyle(sections[index].type), ...(sections[index].style || {}) };
      sections[index].style.titleColor = titleColour.value || "";

      const custom = document.querySelector(`[data-title-custom="${index}"]`);
      if (custom) {
        custom.value =
          sections[index].style.titleColor ||
          getSystemSectionTitleColour(sections[index].title);
      }

      const titleInput = document.querySelector(`[data-title="${index}"]`);
      if (titleInput) {
        titleInput.style.setProperty("--ls26-section-title-colour",
          sections[index].style.titleColor ||
          getSystemSectionTitleColour(sections[index].title));
      }

      markDirty();
      return;
    }

    const titleCustom = event.target.closest("[data-title-custom]");
    if (titleCustom) {
      const index = Number(titleCustom.dataset.titleCustom);

      sections[index].style = {
        ...defaultStyle(sections[index].type),
        ...(sections[index].style || {})
      };
      sections[index].style.titleColor = titleCustom.value;

      syncTitleColourPreset(document.querySelector(`[data-title-colour="${index}"]`), titleCustom.value);

      const titleInput = document.querySelector(`[data-title="${index}"]`);
      if (titleInput) titleInput.style.setProperty("--ls26-section-title-colour", titleCustom.value);

      markDirty();
      return;
    }

    const setlistMembership = event.target.closest("[data-setlist-membership]");
    if (setlistMembership) {
      const id = setlistMembership.dataset.setlistMembership;
      if (setlistMembership.checked) selectedSetlistIds.add(id);
      else selectedSetlistIds.delete(id);
      renderSetlistMembership();
      markDirty();
      return;
    }

    if (event.target.matches("[data-visible-type],[data-visible-singer],[data-visible-drum]")) {
      syncSectionsFromDOM();
      markDirty();
      return;
    }

    if (event.target.matches("[data-load-collapsed]")) {
      syncSectionsFromDOM();
      markDirty();
    }
  });

  document.addEventListener("click", async event => {
    const expandInline = event.target.closest("[data-expand-inline-insert]");
    if (expandInline) {
      syncSectionsFromDOM();
      expandedInsertIndex = Number(expandInline.dataset.expandInlineInsert);
      render();
      return;
    }

    const collapseInline = event.target.closest("[data-collapse-inline-insert]");
    if (collapseInline) {
      expandedInsertIndex = null;
      render();
      return;
    }

    const copyWholeSection = event.target.closest("[data-copy-section]");
    if (copyWholeSection) {
      syncSectionsFromDOM();
      const index = Number(copyWholeSection.dataset.copySection);
      if (!sections[index]) return;
      copiedSection = cloneSection(sections[index]);
      document.querySelectorAll("[data-inline-paste]").forEach(button => button.disabled = false);
      window.LS26?.toast?.(`Copied section: ${sections[index].title || sections[index].type || "Section"}`);
      return;
    }

    const pasteWholeSection = event.target.closest("[data-inline-paste]");
    if (pasteWholeSection) {
      if (!copiedSection) return;
      insertSectionAt(Number(pasteWholeSection.dataset.inlinePaste), copiedSection);
      return;
    }

    const inlineAdd = event.target.closest("[data-inline-add]");
    if (inlineAdd) {
      const type = inlineAdd.dataset.inlineAdd || "lyrics";
      insertSectionAt(Number(inlineAdd.dataset.insertIndex), makeSection(type));
      return;
    }

    const inlineTemplate = event.target.closest("[data-inline-template]");
    if (inlineTemplate) {
      syncSectionsFromDOM();
      pendingTemplateInsertIndex = Number(inlineTemplate.dataset.inlineTemplate);
      $("templatesModal").classList.remove("hidden");
      return;
    }

    const remove = event.target.closest("[data-remove]");
    if (remove) {
      const index = Number(remove.dataset.remove);
      const section = sections[index];
      const title = section?.type === "separator"
        ? "separator"
        : `"${section?.title || "this section"}"`;

      const ok = await showConfirm(
        "Delete Section?",
        `Are you sure you want to permanently remove ${title} from this song?`
      );

      if (!ok) return;

      syncSectionsFromDOM();
      sections.splice(index, 1);
      markDirty();
      render();
      return;
    }

    const duplicate = event.target.closest("[data-duplicate]");
    if (duplicate) {
      syncSectionsFromDOM();
      const index = Number(duplicate.dataset.duplicate);
      sections.splice(index + 1, 0, JSON.parse(JSON.stringify(sections[index])));
      revealSection(index + 1);
      markDirty();
      render();
      return;
    }

    const up = event.target.closest("[data-up]");
    if (up) return moveSection(Number(up.dataset.up), -1);
    const down = event.target.closest("[data-down]");
    if (down) return moveSection(Number(down.dataset.down), 1);

    const collapse = event.target.closest("[data-editor-collapse]");
    if (collapse) {
      syncSectionsFromDOM();
      const index = Number(collapse.dataset.editorCollapse);
      sections[index].editorCollapsed = !sections[index].editorCollapsed;
      render();
      return;
    }

    const sizeStep = event.target.closest("[data-size-step]");
    if (sizeStep) {
      syncSectionsFromDOM();
      const index = Number(sizeStep.dataset.sizeStep);
      const current = Number(sections[index]?.style?.fontSize) || 23;
      setSectionFontSize(index, current + Number(sizeStep.dataset.step || 0));
      return;
    }

    const align = event.target.closest("[data-section-align]");
    if (align) {
      syncSectionsFromDOM();
      const index = Number(align.dataset.sectionAlign);
      const value = ["left","center","right"].includes(align.dataset.align) ? align.dataset.align : "left";
      if (!sections[index]) return;
      sections[index].style = { ...defaultStyle(sections[index].type), ...(sections[index].style || {}), textAlign:value };
      const body = document.querySelector(`[data-index="${index}"] .creator-rich-editor, [data-index="${index}"] textarea[data-note]`);
      if (body) body.style.textAlign = value;
      document.querySelectorAll(`[data-section-align="${index}"]`).forEach(button => button.classList.toggle("active", button.dataset.align === value));
      markDirty();
      return;
    }

    const selectSection = event.target.closest("[data-select-section]");
    if (selectSection) {
      selectAllSection(Number(selectSection.dataset.selectSection));
      return;
    }

    const textCase = event.target.closest("[data-text-case]");
    if (textCase) {
      const editor = textCase.closest(".creator-section-body")?.querySelector(".creator-rich-editor, textarea[data-note]");
      transformSelectedText(editor, textCase.dataset.textCase);
      return;
    }

    const bracket = event.target.closest("[data-wrap-brackets]");
    if (bracket) {
      const editor = bracket.closest(".creator-section-body")?.querySelector(".creator-rich-editor, textarea[data-note]");
      wrapSelectedText(editor);
      return;
    }

    const oneShotGreen = event.target.closest("[data-one-shot-green]");
    if (oneShotGreen) {
      setOneShotGreenArmed(!oneShotGreenArmed);
      return;
    }

    const lyricGreen = event.target.closest("[data-lyric-green]");
    if (lyricGreen) {
      const editor = lyricGreen.closest(".creator-section-body")?.querySelector(".creator-rich-editor");
      if (editor) applyLyricGreenBold(editor);
      return;
    }

    const extraBold = event.target.closest("[data-extra-bold]");
    if (extraBold) {
      const editor = extraBold.closest(".creator-section-body")?.querySelector(".creator-rich-editor");
      if (editor) toggleSelectedBold(editor, true);
      return;
    }

    const copySelection = event.target.closest("[data-copy-selection]");
    if (copySelection) {
      const editor = copySelection.closest(".creator-section-body")?.querySelector(".creator-rich-editor");
      if (editor) await copyEditorSelection(editor);
      return;
    }

    const pasteSelection = event.target.closest("[data-paste-selection]");
    if (pasteSelection) {
      const editor = pasteSelection.closest(".creator-section-body")?.querySelector(".creator-rich-editor");
      if (editor) await pasteEditorSelection(editor);
      return;
    }

    const command = event.target.closest("[data-command]");
    if (command) {
      const editor = command.closest(".creator-section-body")?.querySelector(".creator-rich-editor");
      if (command.dataset.command === "bold") {
        if (editor) toggleSelectedBold(editor, false);
      } else {
        captureSelection(editor);
        applyCommand(command.dataset.command);
      }
      return;
    }

    const quickColour = event.target.closest("[data-quick-colour]");
    if (quickColour) {
      const editor = quickColour.closest(".creator-section-body")?.querySelector(".creator-rich-editor");
      captureSelection(editor);
      const colour = quickColour.hasAttribute("data-match-section-green")
        ? resolveSectionLyricGreen(editor)
        : quickColour.dataset.quickColour;
      applyQuickColour(colour);
      return;
    }

    const colour = event.target.closest("[data-colour]");
    if (colour) {
      const editor = colour.closest(".creator-section-body")?.querySelector(".creator-rich-editor");
      openColourModal(editor);
      return;
    }

    const chordToolButton=event.target.closest('[data-chord-tool]');
    if(chordToolButton){openChordModal(chordToolButton.closest('.creator-section-body')?.querySelector('.creator-rich-editor'),true);return;}
    const chord = event.target.closest("[data-insert-chord]");
    if (chord) {
      const editor = chord.closest(".creator-section-body")?.querySelector(".creator-rich-editor");
      openChordModal(editor);
      return;
    }

    const tab = event.target.closest("[data-insert-tab]");
    if (tab) {
      const editor = tab.closest(".creator-section-body")?.querySelector(".creator-rich-editor");
      captureSelection(editor);
      insertHTMLAtSelection(blankTabHTML());
      return;
    }

    const link = event.target.closest("[data-insert-link]");
    if (link) {
      const editor = link.closest(".creator-section-body")?.querySelector(".creator-rich-editor");
      await openLinkModal(editor);
      return;
    }

    const quickChord = event.target.closest("[data-chord-quick]");
    if (quickChord) {
      $("chordInput").value = quickChord.dataset.chordQuick;
      $("chordPreview").textContent = quickChord.dataset.chordQuick;
      return;
    }

    const palette = event.target.closest("[data-palette-colour]");
    if (palette) {
      $("colourModal").classList.add("hidden");
      applyCommand("foreColor", palette.dataset.paletteColour);
      return;
    }

    const template = event.target.closest("[data-template]");
    if (template) {
      syncSectionsFromDOM();
      const item = TEMPLATES[Number(template.dataset.template)];
      const requestedIndex = pendingTemplateInsertIndex !== null && Number.isFinite(Number(pendingTemplateInsertIndex))
        ? Math.max(0, Math.min(sections.length, Number(pendingTemplateInsertIndex)))
        : sections.length;
      sections.splice(requestedIndex, 0, makeSection(item.type, item));
      const newIndex = requestedIndex;
      pendingTemplateInsertIndex = null;
      expandedInsertIndex = null;
      $("templatesModal").classList.add("hidden");
      markDirty();
      render();

      revealSection(newIndex);
      if (item.linkedSongTemplate) {
        requestAnimationFrame(async () => {
          const editor = document.querySelector(`[data-html="${newIndex}"]`);
          if (!editor) return;
          editor.focus();
          const range = document.createRange();
          range.selectNodeContents(editor);
          range.collapse(false);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
          await openLinkModal(editor);
        });
      }
    }
  });

  function revealSection(index=sections.length-1){requestAnimationFrame(()=>{const card=document.querySelector(`.creator-section-card[data-index="${index}"]`);if(!card)return;const offset=document.getElementById('ls26StickyHeader')?.getBoundingClientRect().height||0;window.scrollTo({top:Math.max(0,card.getBoundingClientRect().top+window.scrollY-offset-12),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});});}
  $("addLyricsSectionBtn").onclick = () => insertSectionAt(0, makeSection("lyrics"));
  $("addTabSectionBtn").onclick = () => insertSectionAt(0, makeSection("tab"));
  $("addPerformanceNoteBtn").onclick = () => insertSectionAt(0, makeSection("performanceNote"));
  $("addHostNoteBtn").onclick = () => insertSectionAt(0, makeSection("hostNote"));
  $("addSeparatorBtn").onclick = () => insertSectionAt(0, makeSection("separator"));
  $("openTemplatesBtn").onclick = () => {
    pendingTemplateInsertIndex = 0;
    $("templatesModal").classList.remove("hidden");
  };
  $("refreshSetlistsBtn").onclick = () => loadSetlistMembership(firebaseId);
  $("pasteSongDetailsBtn").onclick = openSongImportModal;
  $("songImportCloseBtn").onclick = closeSongImportModal;
  document.querySelectorAll("[data-song-import-tab]").forEach(button => {
    button.addEventListener("click", () => setSongImportTab(button.dataset.songImportTab));
  });
  $("songImportDetailsClipboardBtn").onclick = async () => {
    try {
      await pasteClipboardToImportField("songImportDetailsText");
      setSongImportStatus("Clipboard pasted. Tap APPLY SONG DETAILS when ready.");
    } catch (error) {
      await LS26Dialogs.alert(error.message || String(error));
    }
  };
  $("songImportLyricsClipboardBtn").onclick = async () => {
    try {
      await pasteClipboardToImportField("songImportLyricsText");
      setSongImportStatus("Clipboard pasted. Tap CREATE SECTIONS when ready.");
    } catch (error) {
      await LS26Dialogs.alert(error.message || String(error));
    }
  };
  $("songImportAllClipboardBtn").onclick = async () => {
    try {
      await pasteClipboardToImportField("songImportAllText");
      setSongImportStatus("Clipboard pasted. Tap APPLY EVERYTHING when ready.");
    } catch (error) {
      await LS26Dialogs.alert(error.message || String(error));
    }
  };
  $("songImportDetailsApplyBtn").onclick = async () => {
    try {
      await applySongDetailsImport($("songImportDetailsText").value);
    } catch (error) {
      console.error(error);
      setSongImportStatus(error.message || String(error), "error");
    }
  };
  $("songImportLyricsApplyBtn").onclick = async () => {
    try {
      await applyLyricsImport($("songImportLyricsText").value, $("songImportSectionMode").value);
    } catch (error) {
      console.error(error);
      setSongImportStatus(error.message || String(error), "error");
    }
  };
  $("songImportAllApplyBtn").onclick = async () => {
    try {
      await applyAllSongImport($("songImportAllText").value, $("songImportAllSectionMode").value);
    } catch (error) {
      console.error(error);
      setSongImportStatus(error.message || String(error), "error");
    }
  };
  ["songImportPromptTargetKey","songImportPromptCustom","songImportPromptSource"].forEach(id => {
    $(id)?.addEventListener("input", refreshSongImportPrompt);
  });
  ["songImportPromptSections","songImportPromptLinks"].forEach(id => {
    $(id)?.addEventListener("change", refreshSongImportPrompt);
  });
  $("songImportPromptRefreshBtn").onclick = refreshSongImportPrompt;
  $("songImportPromptCopyBtn").onclick = async () => {
    try {
      refreshSongImportPrompt();
      await copyImportText($("songImportPromptOutput").value, $("songImportPromptOutput"));
      setSongImportStatus("Prompt copied. Paste it into ChatGPT.", "success");
    } catch (error) {
      await LS26Dialogs.alert(error.message || String(error));
    }
  };
  $("addYoutubeLinkBtn").onclick = () => addYoutubeLink();
  $("guitarTuningSelect").addEventListener("change", () => {
    const preset = guitarTunings.find(item => item.name === $("guitarTuningSelect").value);
    if (preset?.strings) setTuningStrings(preset.strings);
    markDirty();
  });
  tuningStringInputs().forEach(input => input?.addEventListener("input", () => {
    if ($("guitarTuningSelect")?.value !== "Custom") $("guitarTuningSelect").value = "Custom";
    markDirty();
  }));
  $("addGuitarTuningBtn").onclick = () => addCurrentGuitarTuningPreset().catch(async error => {
    console.error(error);
    await LS26Dialogs.alert(`Could not save tuning: ${error.message || error}`);
  });
  $("saveSectionDefaultsBtn").onclick = saveSectionTitleDefaults;
  $("resetSectionDefaultsBtn").onclick = resetSectionTitleDefaults;

  $("sectionDefaultsToggleBtn").onclick = () => {
    const body = $("sectionDefaultsBody");
    const button = $("sectionDefaultsToggleBtn");
    const icon = $("sectionDefaultsToggleIcon");

    const opening = body.classList.contains("hidden");
    body.classList.toggle("hidden", !opening);
    button.setAttribute("aria-expanded", opening ? "true" : "false");
    icon.textContent = opening ? "▲" : "▼";
    $("sectionDefaultsToggleBtn").closest(".section-defaults-panel")
      ?.classList.toggle("defaults-collapsed", !opening);
  };
  if ($("lyricsCreatorScrollTop")) {
    const scrollTopButton = $("lyricsCreatorScrollTop");
    scrollTopButton.onclick = () => {
      window.scrollTo({
        top:0,
        behavior:matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
      });
    };
  }

  $("undoBtn").onclick = performUndo;
  $("redoBtn").onclick = performRedo;

  $("saveSongBtn").onclick = save;
  $("saveMenuBtn").onclick = () => {
    const menu = $("saveDropdown");
    menu.classList.toggle("hidden");
    $("saveMenuBtn").setAttribute("aria-expanded", menu.classList.contains("hidden") ? "false" : "true");
  };
  $("cancelChangesBtn").onclick = leaveWithoutSaving;
  if ($("backToViewerBtn")) $("backToViewerBtn").onclick = leaveWithoutSaving;

  $("confirmOkBtn").onclick = () => closeConfirm(true);
  $("confirmCancelBtn").onclick = () => closeConfirm(false);
  $("insertChordCancelBtn").onclick = () => $("chordModal").classList.add("hidden");
  $("insertLinkCancelBtn").onclick = () => $("linkModal").classList.add("hidden");
  $("insertLinkConfirmBtn").onclick = insertSelectedSongLink;
  $("linkSongSelect").addEventListener("change", () => {
    const song = linkSongs.find(item => item.id === $("linkSongSelect").value);
    if (song && !$("linkLabelInput").value.trim()) {
      $("linkLabelInput").placeholder = `${song.title}${song.artist ? ` - ${song.artist}` : ""}`;
    }
  });
  $('insertChordConfirmBtn').onclick=()=>applyChordCorrection(false);
  $('unmarkChordBtn').onclick=()=>applyChordCorrection(true);
  $("colourCancelBtn").onclick = () => $("colourModal").classList.add("hidden");
  $("templatesCancelBtn").onclick = () => {
    pendingTemplateInsertIndex = null;
    $("templatesModal").classList.add("hidden");
  };

  document.addEventListener("click", event => {
    const removeYoutube = event.target.closest?.("[data-remove-youtube]");
    if (removeYoutube) {
      const row = removeYoutube.closest(".creator-youtube-link-row");
      const remaining = [...document.querySelectorAll(".creator-youtube-link-row")]
        .filter(item => item !== row)
        .map(item => ({
          url:item.querySelector("[data-youtube-link]")?.value || "",
          label:item.querySelector("[data-youtube-label]")?.value || ""
        }));
      setYoutubeLinks(remaining.map(item => item.url), remaining.map(item => item.label));
      markDirty();
      return;
    }
    if (!event.target.closest(".save-split-wrap")) $("saveDropdown").classList.add("hidden");
  });

  window.addEventListener("beforeunload", event => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = "";
  });

  renderModals();
  load().then(() => {
    undoStack = [snapshotEditorState()];
    redoStack = [];
    updateUndoRedoButtons();
    window.LS26CreatorTiming = window.LS26TimingWorkspace.mount({
      document, window, root:$("chordTimingWorkspace"), songId:firebaseId,
      getSong:timingSongSnapshot,
      store:window.LS26TimingStore.create({db,document}), dialogs:window.LS26Dialogs,
      // Owner-only timing rules have been published. Verify the existing Admin
      // session's token email before enabling an explicit timing transaction.
      reloadSong:()=>{dirty=false;syncSaveButton();window.LS26CreatorTiming?.permitNavigation();location.reload();},
      allowSave:true, auth:window.auth, ownerEmail:"leeborg23@gmail.com"
    });
  }).catch(async error => {
    console.error(error);
    await LS26Dialogs.alert(`Could not load song: ${error.message}`);
  });
})();
