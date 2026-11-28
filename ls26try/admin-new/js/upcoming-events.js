/* Copyright © 2026 LiveSuite. All rights reserved.
 * admin-new/js/upcoming-events.js — preserved application behaviour and compatibility support.
 * Original notices and functionality retained below. See FUNCTIONS.txt.
 */
(() => {
  "use strict";

  const COLLECTION = "upcomingEvents";
  const VENUES_COLLECTION = "venues";
  const DEFAULT_TYPE_OPTIONS = [
    "Live Karaoke",
    "Roxanna",
    "Solo",
    "Texanna",
    "Other"
  ];

  const DEFAULT_TYPE_COLORS = {
    "Live Karaoke": "#36a9e1",
    "Roxanna": "#d96ce0",
    "Solo": "#53c985",
    "Texanna": "#f08a45",
    "Other": "#a5adb3"
  };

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
  let eventTypeColourTarget = null;

  function displayColourPalette() {
    const settings = window.LS26Settings?.get?.() || {};
    return DISPLAY_COLOUR_DEFAULTS.map(([name,key,fallback]) => [
      name,
      /^#[0-9a-f]{6}$/i.test(String(settings[key] || "")) ? settings[key] : fallback
    ]);
  }

  function renderEventTypeColourPalette() {
    const root = $("eventTypeColourPalette");
    if (!root) return;
    root.innerHTML = displayColourPalette().map(([name,colour]) =>
      `<button type="button" data-event-palette-colour="${escapeHTML(colour)}" title="${escapeHTML(name)}" aria-label="${escapeHTML(name)} ${escapeHTML(colour)}"><span style="background:${escapeHTML(colour)}"></span><small>${escapeHTML(name)}</small></button>`
    ).join("");
  }

  let typeOptions = [...DEFAULT_TYPE_OPTIONS];
  let typeColors = { ...DEFAULT_TYPE_COLORS };
  const STATUS_OPTIONS = ["Confirmed", "Tentative", "Cancelled"];

  const $ = id => document.getElementById(id);

  const db =
    window.db ||
    window.LK?.db ||
    (window.firebase?.firestore ? firebase.firestore() : null);

  const EVENT_TYPES_DOC = db ? db.collection("karaokeControl").doc("eventTypes") : null;

  let events = [];
  let venues = [];
  let unsubscribeEvents = null;
  let eventNameManuallyEdited = false;
  let lastAutoEventName = "";
  let unsubscribeVenues = null;
  let pendingDeleteId = "";
  let currentActiveEventId = "";
  let currentActiveSessionId = "";
  let unsubscribeCurrentSession = null;
  let calendarMonthCursor = new Date();
  let selectedCalendarDate = "";
  let nextGigHeroStartMs = 0;
  let nextGigHeroKey = "";
  let nextGigCountdownTimer = null;
  calendarMonthCursor = new Date(calendarMonthCursor.getFullYear(), calendarMonthCursor.getMonth(), 1);

  function escapeHTML(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function slugClass(value) {
    return String(value || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  }

  function localDateKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function eventSortValue(event) {
    return `${event.date || "9999-12-31"}T${event.startTime || "23:59"}`;
  }

  function isPast(event) {
    if (!event.date) return false;
    const now = new Date();
    const endTime = event.endTime || event.startTime || "23:59";
    const end = new Date(`${event.date}T${endTime}:00`);
    return end.getTime() < now.getTime();
  }


  function eventStillUpcoming(event) {
    // Scheduled time passing does NOT remove an event from Upcoming.
    // Once an associated Performance Session becomes active, it is no longer Upcoming.
    if (!event) return false;
    if (event.status === "Cancelled") return false;
    if (currentActiveEventId && event.id === currentActiveEventId) return false;
    if (currentActiveSessionId && event.linkedSessionId === currentActiveSessionId) return false;
    const sessionStatus = String(event.sessionStatus || "").toLowerCase();
    if (sessionStatus === "active" || sessionStatus === "ended") return false;
    if (event.completedAt) return false;
    return true;
  }

  function eventIsCompleted(event) {
    return !!event && (
      event.sessionStatus === "ended" ||
      !!event.completedAt
    );
  }

  function formatDate(dateString) {
    if (!dateString) {
      return { day:"—", month:"NO DATE", year:"", weekday:"", full:"No date" };
    }

    const date = new Date(`${dateString}T12:00:00`);
    if (Number.isNaN(date.getTime())) {
      return { day:"—", month:String(dateString).toUpperCase(), year:"", weekday:"", full:dateString };
    }

    return {
      day: String(date.getDate()).padStart(2, "0"),
      month: date.toLocaleDateString("en-GB", { month:"short" }).toUpperCase().replace(/^SEPT$/,"SEP"),
      year: String(date.getFullYear()),
      weekday: date.toLocaleDateString("en-GB", { weekday:"short" }).toUpperCase(),
      full: date.toLocaleDateString(undefined, {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric"
      })
    };
  }

  function nextGigStartDate(event) {
    if (!event?.date || !event?.startTime) return null;
    const time = /^\d{2}:\d{2}$/.test(event.startTime) ? `${event.startTime}:00` : event.startTime;
    const date = new Date(`${event.date}T${time}`);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function formatGigCountdown(ms) {
    if (!Number.isFinite(ms)) return "—";
    if (ms <= 0) return "START TIME PASSED";

    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);

    if (days > 0) return `${days}d ${hours}h ${minutes}m`;
    if (hours > 0) return `${hours}h ${minutes}m`;
    if (minutes > 0) return `${minutes}m`;
    return "STARTING SOON";
  }

  function tickNextGigCountdown() {
    // Work from the existing snapshot: ticking never causes a Firebase read.
    const next = findNextGig();
    const key = next ? `${next.id}|${next.date}|${next.startTime}` : "";
    if (key !== nextGigHeroKey) {
      renderNextGigHero(next);
      return;
    }
    const output = $("eventsNextGigCountdown");
    if (!output) return;
    output.textContent = nextGigHeroStartMs
      ? formatGigCountdown(nextGigHeroStartMs - Date.now())
      : next ? "TIME TBC" : "—";
  }

  function findNextGig(now = new Date()) {
    const today = localDateKey(now);
    return events.filter(eventStillUpcoming)
      .filter(event => {
        const start = nextGigStartDate(event);
        return start ? start.getTime() >= now.getTime() : event.date >= today;
      })
      .sort((a, b) => eventSortValue(a).localeCompare(eventSortValue(b)))[0] || null;
  }

  function renderNextGigHero(event) {
    const title = $("eventsNextGigHeroTitle");
    const meta = $("eventsNextGigHeroMeta");
    const dateLine = $("eventsNextGigCountdownDate");
    if (!title || !meta || !dateLine) return;
    nextGigHeroKey = event ? `${event.id}|${event.date}|${event.startTime}` : "";

    if (!event) {
      nextGigHeroStartMs = 0;
      title.textContent = "Nothing scheduled";
      meta.textContent = "No upcoming gigs or events.";
      dateLine.textContent = "—";
      tickNextGigCountdown();
      return;
    }

    const date = formatDate(event.date);
    const start = nextGigStartDate(event);
    nextGigHeroStartMs = start ? start.getTime() : 0;
    title.textContent = event.name || event.type || "Untitled Event";
    meta.textContent = [
      event.venue || "Venue TBC",
      event.startTime || "Time TBC",
      event.type || "Other"
    ].join(" • ");
    dateLine.textContent = [date.weekday, date.day, date.month, date.year]
      .filter(Boolean)
      .join(" ");
    tickNextGigCountdown();
  }

  function formatTimeRange(event) {
    const start = event.startTime || "";
    const end = event.endTime || "";
    if (!start && !end) return "Time TBC";
    if (start && end) return `${start} – ${end}`;
    return start || end;
  }


  function formatEventLength(event) {
    if (!event.startTime || !event.endTime) return "Length TBC";

    const [sh, sm] = event.startTime.split(":").map(Number);
    const [eh, em] = event.endTime.split(":").map(Number);
    if (![sh,sm,eh,em].every(Number.isFinite)) return "Length TBC";

    let minutes = (eh * 60 + em) - (sh * 60 + sm);
    if (minutes < 0) minutes += 24 * 60;

    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;

    if (hours && mins) return `${hours}h ${mins}m`;
    if (hours) return `${hours}h`;
    return `${mins}m`;
  }

  function getFilteredEvents() {
    const search = String($("eventsSearch")?.value || "").trim().toLowerCase();
    const type = $("eventsTypeFilter")?.value || "";
    const status = $("eventsStatusFilter")?.value || "";
    const range = $("eventsRangeFilter")?.value || "upcoming";

    return events
      .filter(event => {
        if (type && event.type !== type) return false;
        if (status && event.status !== status) return false;

        const upcoming = eventStillUpcoming(event);
        const completed = eventIsCompleted(event);

        if (range === "upcoming" && !upcoming) return false;
        if (range === "past" && !completed) return false;

        if (search) {
          const haystack = [
            event.name,
            event.venue,
            event.address,
            event.type,
            event.status,
            event.contactName,
            event.contact,
            event.notes
          ].join(" ").toLowerCase();

          if (!haystack.includes(search)) return false;
        }

        return true;
      })
      .sort((a, b) => {
        const av = eventSortValue(a);
        const bv = eventSortValue(b);

        return range === "past"
          ? bv.localeCompare(av)
          : av.localeCompare(bv);
      });
  }

  function typeColor(type) {
    return typeColors[type] || DEFAULT_TYPE_COLORS[type] || "#8ea3ad";
  }

  function hexToRgba(hex, alpha = 0.14) {
    const clean = String(hex || "").replace("#","");
    if (!/^[0-9a-f]{6}$/i.test(clean)) return `rgba(142,163,173,${alpha})`;
    const r = parseInt(clean.slice(0,2),16);
    const g = parseInt(clean.slice(2,4),16);
    const b = parseInt(clean.slice(4,6),16);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function renderTypeSummaryCards(upcomingEvents) {
    const container = $("eventTypeSummaryCards");
    if (!container) return;

    const configuredTypes = Array.isArray(typeOptions) && typeOptions.length
      ? typeOptions
      : DEFAULT_TYPE_OPTIONS;

    container.innerHTML = configuredTypes.map(type => {
      const count = upcomingEvents.filter(event => event.type === type).length;
      const cssType = slugClass(type);

      return `
        <article
          class="events-summary-card event-type-summary-card type-card-${escapeHTML(cssType)}"
          data-summary-type="${escapeHTML(type)}"
          style="--event-type-color:${escapeHTML(typeColor(type))};--event-type-bg:${escapeHTML(hexToRgba(typeColor(type), .12))}"
          title="Show ${escapeHTML(type)} events">
          <span>${escapeHTML(String(type).toUpperCase())}</span>
          <strong>${count}</strong>
          <small>Upcoming booking${count === 1 ? "" : "s"}</small>
        </article>
      `;
    }).join("");
  }

  function renderSummary() {
    const now = new Date();
    const today = localDateKey(now);
    const monthPrefix = today.slice(0, 7);

    const upcoming = events
      .filter(eventStillUpcoming)
      .sort((a, b) => eventSortValue(a).localeCompare(eventSortValue(b)));

    const next = findNextGig(now);

    $("upcomingCount").textContent = String(upcoming.length);
    $("thisMonthCount").textContent = String(
      events.filter(event => String(event.date || "").startsWith(monthPrefix)).length
    );
    // Build one card for every configured event/session type.
    // This automatically includes Live Karaoke, Roxanna, Solo, Texanna,
    // Other, and any future types added through the ⚙ TYPES manager.
    renderTypeSummaryCards(upcoming);

    if (next) {
      const date = formatDate(next.date);
      $("nextGigDate").textContent = `${date.day} ${date.month}`;
      $("nextGigName").textContent = `${next.name || "Untitled Event"}${next.venue ? " • " + next.venue : ""}`;
    } else {
      $("nextGigDate").textContent = "—";
      $("nextGigName").textContent = "Nothing scheduled";
    }

    renderNextGigHero(findNextGig(now));
  }

  function renderSelectedCalendarDay() {
    const card = $("eventsSelectedDayCard");
    const title = $("eventsSelectedDayTitle");
    const list = $("eventsSelectedDayList");
    if (!card || !title || !list) return;

    if (!selectedCalendarDate) {
      card.classList.add("hidden");
      list.innerHTML = "";
      return;
    }

    const date = formatDate(selectedCalendarDate);
    const dayEvents = events
      .filter(event => event.date === selectedCalendarDate)
      .sort((a,b) => eventSortValue(a).localeCompare(eventSortValue(b)));

    title.textContent = date.full;

    if (!dayEvents.length) {
      list.innerHTML = `
        <div class="events-selected-day-empty">
          No gigs or events are scheduled for this date.
        </div>
      `;
    } else {
      list.innerHTML = dayEvents.map(event => {
        const type = event.type || "Other";
        const status = event.status || "Confirmed";
        return `
          <button type="button" class="events-selected-day-event" data-edit-event="${escapeHTML(event.id)}">
            <span class="events-selected-day-time">${escapeHTML(formatTimeRange(event))}</span>
            <span class="events-selected-day-main">
              <strong>${escapeHTML(event.name || type || "Untitled Event")}</strong>
              <small>${escapeHTML(event.venue || "Venue TBC")}</small>
            </span>
            <span class="events-selected-day-type" style="--selected-type:${escapeHTML(typeColor(type))}">${escapeHTML(type)}</span>
            <span class="events-selected-day-status status-${slugClass(status)}">${escapeHTML(status)}</span>
          </button>
        `;
      }).join("");
    }

    card.classList.remove("hidden");
  }

  function renderCalendar() {
    const grid = $("eventsCalendarGrid");
    const label = $("eventsCalendarMonthLabel");
    if (!grid || !label) return;

    const year = calendarMonthCursor.getFullYear();
    const month = calendarMonthCursor.getMonth();
    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const leading = (firstDay.getDay() + 6) % 7;
    const cellCount = Math.ceil((leading + daysInMonth) / 7) * 7;
    const today = localDateKey();

    label.textContent = firstDay.toLocaleDateString(undefined, { month:"long", year:"numeric" });

    const cells = [];
    for (let cell = 0; cell < cellCount; cell += 1) {
      const day = cell - leading + 1;
      if (day < 1 || day > daysInMonth) {
        cells.push('<div class="events-calendar-day is-empty" aria-hidden="true"></div>');
        continue;
      }

      const key = `${year}-${String(month + 1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
      const dayEvents = events
        .filter(event => event.date === key && String(event.status || "").toLowerCase() !== "cancelled")
        .sort((a,b) => eventSortValue(a).localeCompare(eventSortValue(b)));
      const marks = dayEvents.slice(0,4).map(event =>
        `<i class="events-calendar-mark" style="--calendar-mark:${escapeHTML(typeColor(event.type || "Other"))}" title="${escapeHTML(event.name || event.type || "Gig")}"></i>`
      ).join("");
      const more = dayEvents.length > 4 ? `<small>+${dayEvents.length - 4}</small>` : "";
      const title = dayEvents.map(event => event.name || event.type || "Gig").join(" • ");

      cells.push(`
        <button type="button" class="events-calendar-day${key === today ? " is-today" : ""}${key === selectedCalendarDate ? " is-selected" : ""}${dayEvents.length ? " has-events" : ""}" data-calendar-date="${key}" aria-pressed="${key === selectedCalendarDate ? "true" : "false"}" title="${escapeHTML(title)}">
          <span>${day}</span>
          <div class="events-calendar-marks">${marks}${more}</div>
        </button>`);
    }

    grid.innerHTML = cells.join("");
  }

  function renderEvents() {
    const list = $("eventsList");
    if (!list) return;

    const filtered = getFilteredEvents();
    $("eventsResultCount").textContent = `${filtered.length} event${filtered.length === 1 ? "" : "s"}`;

    if (!filtered.length) {
      list.innerHTML = `
        <div class="events-empty">
          No events match the current filters.
        </div>
      `;
      renderSummary();
      renderCalendar();
      renderSelectedCalendarDay();
      return;
    }

    list.innerHTML = filtered.map(event => {
      const date = formatDate(event.date);
      const typeClass = `type-${slugClass(event.type)}`;
      const statusClass = `status-${slugClass(event.status)}`;
      const notesPreview = event.notes
        ? escapeHTML(event.notes)
        : "No notes";

      return `
        <article class="event-row" data-event-id="${escapeHTML(event.id)}">
          <div class="event-date-block" title="${escapeHTML(date.full)}">
            <small class="event-date-weekday">${escapeHTML(date.weekday)}</small>
            <strong>${escapeHTML(date.day)}</strong>
            <span class="event-date-month">${escapeHTML(date.month)}</span>
            <small class="event-date-year">${escapeHTML(date.year)}</small>
          </div>

          <strong class="event-row-title">${escapeHTML(event.name || "Untitled Event")}</strong>

          <div class="event-main">
            <div class="event-schedule-meta">
              <span><b>Venue:</b> <em>${escapeHTML(event.venue || "TBC")}</em></span>
              <span><b>Start:</b> <em>${escapeHTML(event.startTime || "TBC")}</em></span>
              <span><b>Length:</b> <em>${escapeHTML(formatEventLength(event))}</em></span>
            </div>
            <div class="event-extra-meta">
              <span><b>Arrival / Setup:</b> <em>${escapeHTML(event.arrivalTime || "—")}</em></span>
              <span><b>Contact:</b> <em>${escapeHTML([event.contactName, event.contact].filter(Boolean).join(" • ") || "—")}</em></span>
            </div>
            <span class="event-notes-preview"><b>Notes:</b> <em>${notesPreview}</em></span>
          </div>

          <div class="event-badges">
            <span
              class="event-type-badge ${typeClass}"
              style="--event-type-color:${escapeHTML(typeColor(event.type || "Live Karaoke"))};--event-type-bg:${escapeHTML(hexToRgba(typeColor(event.type || "Live Karaoke"), .13))}"
            >${escapeHTML(event.type || "Live Karaoke")}</span>
            <span class="event-status-badge ${statusClass}">${escapeHTML(event.status || "Confirmed")}</span>
          </div>

          <div class="event-actions">
            <button class="event-action-btn" type="button" data-edit-event="${escapeHTML(event.id)}" title="Edit event">✎</button>
            <button class="event-action-btn delete" type="button" data-delete-event="${escapeHTML(event.id)}" title="Delete event">🗑</button>
          </div>
        </article>
      `;
    }).join("");

    renderSummary();
    renderCalendar();
    renderSelectedCalendarDay();
  }

  function venueCombinedContact(venue) {
    const phone = String(venue?.contactPhone || "").trim();
    const email = String(venue?.contactEmail || "").trim();
    return [phone, email].filter(Boolean).join(" • ");
  }

  function populateVenueSelect(preferredVenueId = "") {
    const select = $("eventVenueInput");
    if (!select) return;

    const current = preferredVenueId || select.value || "";

    select.innerHTML =
      `<option value="">Choose a saved venue...</option>` +
      venues
        .slice()
        .sort((a,b) =>
          String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" })
        )
        .map(venue =>
          `<option value="${escapeHTML(venue.id)}">${escapeHTML(venue.name || "Untitled Venue")}</option>`
        )
        .join("");

    if (current && venues.some(venue => venue.id === current)) {
      select.value = current;
    } else {
      select.value = "";
    }
  }

  function getSelectedVenue() {
    const id = $("eventVenueInput")?.value || "";
    return venues.find(venue => venue.id === id) || null;
  }

  function applyVenueToEventForm(venue, { fillArrival = true } = {}) {
    const address = $("eventAddressInput");
    const contactName = $("eventContactNameInput");
    const contact = $("eventContactInput");

    address.value = venue?.address || "";
    contactName.value = venue?.contactName || "";
    contact.value = venueCombinedContact(venue);

    [address, contactName, contact].forEach(input => {
      input.classList.toggle("venue-autofilled", !!input.value);
    });

    if (
      fillArrival &&
      venue?.defaultArrivalTime &&
      !$("eventArrivalTimeInput").value
    ) {
      $("eventArrivalTimeInput").value = venue.defaultArrivalTime;
    }
  }

  function handleVenueSelection() {
    applyVenueToEventForm(getSelectedVenue());
    updateAutomaticEventName();
  }

  function startVenueListener() {
    if (!db) return;
    if (unsubscribeVenues) unsubscribeVenues();

    unsubscribeVenues = db.collection(VENUES_COLLECTION).onSnapshot(snapshot => {
      const selected = $("eventVenueInput")?.value || "";

      venues = snapshot.docs.map(doc => ({
        id: doc.id,
        ...(doc.data() || {})
      }));

      populateVenueSelect(selected);

      if ($("eventVenueInput")?.value) {
        applyVenueToEventForm(getSelectedVenue(), { fillArrival: false });
        updateAutomaticEventName();
      }
    }, error => {
      console.error("Could not load saved venues:", error);
      const select = $("eventVenueInput");
      if (select) {
        select.innerHTML = `<option value="">Could not load venues</option>`;
      }
    });
  }

  function populateTypeControls(preferredType = "") {
    const eventSelect = $("eventTypeInput");
    const filterSelect = $("eventsTypeFilter");

    if (eventSelect) {
      const current = preferredType || eventSelect.value || typeOptions[0] || "";
      eventSelect.innerHTML = typeOptions
        .map(type => `<option value="${escapeHTML(type)}">${escapeHTML(type)}</option>`)
        .join("");

      eventSelect.value = typeOptions.includes(current)
        ? current
        : (typeOptions[0] || "");
    }

    if (filterSelect) {
      const current = filterSelect.value || "";
      filterSelect.innerHTML =
        `<option value="">All Types</option>` +
        typeOptions.map(type =>
          `<option value="${escapeHTML(type)}">${escapeHTML(type)}</option>`
        ).join("");

      filterSelect.value = typeOptions.includes(current) ? current : "";
    }
  }

  function renderEventTypeManager() {
    const list = $("eventTypesList");
    if (!list) return;

    list.innerHTML = typeOptions.map(type => `
      <div class="event-type-manager-row">
        <span
          class="event-type-manager-swatch"
          style="background:${escapeHTML(typeColor(type))}"
          aria-hidden="true"></span>
        <strong>${escapeHTML(type)}</strong>
        <label class="event-type-color-control">
          <span>Colour</span>
          <input
            type="color"
            value="${escapeHTML(typeColor(type))}"
            data-event-type-color="${escapeHTML(type)}"
            aria-label="Colour for ${escapeHTML(type)}">
        </label>
        <button type="button" data-remove-event-type="${escapeHTML(type)}" title="Remove ${escapeHTML(type)}">×</button>
      </div>
    `).join("");
  }

  async function saveEventTypes(nextOptions, nextColors = typeColors) {
    if (!EVENT_TYPES_DOC) return;

    const clean = [...new Set(
      nextOptions
        .map(value => String(value || "").trim())
        .filter(Boolean)
    )];

    if (!clean.length) {
      $("eventTypesMessage").textContent = "Keep at least one type.";
      return;
    }

    const cleanColors = {};
    clean.forEach(type => {
      cleanColors[type] =
        nextColors[type] ||
        typeColors[type] ||
        DEFAULT_TYPE_COLORS[type] ||
        "#8ea3ad";
    });

    try {
      await EVENT_TYPES_DOC.set({
        options: clean,
        colors: cleanColors,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge:true });

      $("eventTypesMessage").textContent = "";
    } catch (error) {
      console.error("Could not save event types:", error);
      $("eventTypesMessage").textContent = error.message || "Could not save types.";
    }
  }

  async function addEventType() {
    const input = $("newEventTypeInput");
    const value = String(input?.value || "").trim();

    if (!value) return;
    if (typeOptions.some(type => type.toLowerCase() === value.toLowerCase())) {
      $("eventTypesMessage").textContent = "That type already exists.";
      return;
    }

    const selectedColor = $("newEventTypeColorInput")?.value || "#8ea3ad";
    await saveEventTypes(
      [...typeOptions, value],
      { ...typeColors, [value]: selectedColor }
    );
    input.value = "";
    if ($("newEventTypeColorInput")) $("newEventTypeColorInput").value = "#8ea3ad";
  }

  async function removeEventType(value) {
    if (typeOptions.length <= 1) {
      $("eventTypesMessage").textContent = "Keep at least one type.";
      return;
    }

    const nextColors = { ...typeColors };
    delete nextColors[value];
    await saveEventTypes(
      typeOptions.filter(type => type !== value),
      nextColors
    );
  }

  function openEventTypesModal() {
    renderEventTypeManager();
    renderEventTypeColourPalette();
    eventTypeColourTarget = $("newEventTypeColorInput");
    $("eventTypesMessage").textContent = "";
    $("newEventTypeInput").value = "";
    $("eventTypesModal").classList.remove("hidden");
  }

  function closeEventTypesModal() {
    $("eventTypesModal").classList.add("hidden");
  }

  async function startEventTypesListener() {
    if (!EVENT_TYPES_DOC) return;

    try {
      const initial = await EVENT_TYPES_DOC.get();
      const initialOptions = initial.exists && Array.isArray(initial.data()?.options)
        ? initial.data().options.map(v => String(v || "").trim()).filter(Boolean)
        : [];

      if (!initialOptions.length) {
        await EVENT_TYPES_DOC.set({
          options: DEFAULT_TYPE_OPTIONS,
          colors: DEFAULT_TYPE_COLORS,
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge:true });
      }
    } catch (error) {
      console.warn("Could not initialise event types:", error);
    }

    EVENT_TYPES_DOC.onSnapshot(doc => {
      const options = doc.exists && Array.isArray(doc.data()?.options)
        ? doc.data().options.map(v => String(v || "").trim()).filter(Boolean)
        : [];

      typeOptions = options.length
        ? [...new Set(options)]
        : [...DEFAULT_TYPE_OPTIONS];

      const colors =
        doc.exists &&
        doc.data()?.colors &&
        typeof doc.data().colors === "object"
          ? doc.data().colors
          : {};

      typeColors = {
        ...DEFAULT_TYPE_COLORS,
        ...colors
      };

      window.dispatchEvent(new CustomEvent('ls26:event-types',{detail:{colors:typeColors}}));
      populateTypeControls();
      renderEventTypeManager();
      renderEvents();
    }, error => {
      console.warn("Event types listener unavailable:", error);
      typeOptions = [...DEFAULT_TYPE_OPTIONS];
      populateTypeControls();
    });
  }

  function formatEventNameDate(dateString) {
    if (!dateString) return "";
    const parts = String(dateString).split("-");
    if (parts.length !== 3) return "";
    return `${parts[2]}/${parts[1]}`;
  }

  function buildAutomaticEventName() {
    const type = $("eventTypeInput")?.value || "";
    const venue = getSelectedVenue();
    const date = formatEventNameDate($("eventDateInput")?.value || "");

    if (!type || !venue?.name || !date) return "";
    return `${type} @ ${venue.name} ${date}`;
  }

  function updateAutomaticEventName(force = false) {
    const input = $("eventNameInput");
    if (!input) return;

    const next = buildAutomaticEventName();
    if (!next) return;

    if (
      force ||
      !eventNameManuallyEdited ||
      !input.value.trim() ||
      input.value === lastAutoEventName
    ) {
      input.value = next;
      lastAutoEventName = next;
      eventNameManuallyEdited = false;
    }
  }


  /* Each occurrence stays a normal upcomingEvents record; finance is separate
     because upcomingEvents itself is publicly readable. */
  const gigOps=window.LS26GigOps;
  const FINANCES_COLLECTION="gigFinances";
  const FINANCE_FIELDS=["eventFeeInput","eventReceivedInput","eventShareInput","eventOrganiserInput","eventExpensesInput","eventDepositInput","eventPaymentMethodInput","eventPaymentDateInput","eventFinanceNotesInput"];
  let financeLoadToken=0,financeLoadFailed=false,financeExisted=false;
  function financeValues(){
    const val=id=>$(id)?.value.trim()||"";
    const number=id=>val(id)===""?0:gigOps.money(val(id));
    return {
      agreedFee:number("eventFeeInput"),amountReceived:number("eventReceivedInput"),
      personalShare:val("eventShareInput")===""?null:number("eventShareInput"),
      organiserFee:number("eventOrganiserInput"),expenses:number("eventExpensesInput"),
      deposit:number("eventDepositInput"),paymentMethod:val("eventPaymentMethodInput"),paymentDate:val("eventPaymentDateInput"),financeNotes:val("eventFinanceNotesInput")
    };
  }
  function financeEntered(){
    return FINANCE_FIELDS.some(id=>String($(id)?.value||"").trim()!=="");
  }
  function renderFinanceSummary(){
    const f=financeValues(),v=gigOps.financeSummary(f);
    const status=v.fee>0?(v.outstanding===0?"PAID":v.received>0?"PART PAID":"UNPAID"):"FEE NOT SET";
    $("eventFinanceSummary").textContent="Payment "+status+" · Agreed €"+v.fee.toFixed(2)+" · Received €"+v.received.toFixed(2)+" · Outstanding €"+v.outstanding.toFixed(2)+" · My net €"+v.personalNet.toFixed(2);
  }
  function resetFinance(){
    ++financeLoadToken;financeLoadFailed=false;financeExisted=false;
    FINANCE_FIELDS.forEach(id=>{if($(id)){$(id).value="";$(id).disabled=false;}});
    $("eventFinanceMessage").textContent="Private finance records are linked by gig ID.";
    renderFinanceSummary();
  }
  async function loadPrivateFinance(eventId){
    const token=++financeLoadToken;
    $("eventFinanceMessage").textContent="Loading private finance…";
    FINANCE_FIELDS.forEach(id=>{if($(id))$(id).disabled=true;});
    try{
      const snapshot=await db.collection(FINANCES_COLLECTION).doc(eventId).get();
      if(token!==financeLoadToken)return;
      financeExisted=snapshot.exists;
      const f=snapshot.exists?(snapshot.data()||{}):{};
      const set=(id,value)=>{if($(id))$(id).value=value??"";};
      set("eventFeeInput",f.agreedFee);set("eventReceivedInput",f.amountReceived);
      set("eventShareInput",f.personalShare);set("eventOrganiserInput",f.organiserFee);
      set("eventExpensesInput",f.expenses);set("eventDepositInput",f.deposit);set("eventPaymentMethodInput",f.paymentMethod);set("eventPaymentDateInput",f.paymentDate);
      set("eventFinanceNotesInput",f.financeNotes);
      $("eventFinanceMessage").textContent=snapshot.exists?"Finance loaded. Editing this gig does not change other occurrences.":"No finance entered yet.";
      financeLoadFailed=false;
    }catch(error){
      if(token!==financeLoadToken)return;
      financeLoadFailed=true;
      $("eventFinanceMessage").textContent="Private finance unavailable ("+(error.message||"permissions")+"). Gig details can still be edited, but finances are locked.";
    }finally{
      if(token===financeLoadToken){
        FINANCE_FIELDS.forEach(id=>{if($(id))$(id).disabled=financeLoadFailed;});
        renderFinanceSummary();
      }
    }
  }
  function refreshRecurrenceControls(){
    const hasSeries=!!events.find(e=>e.id===$("eventIdInput").value)?.recurrenceSeriesId;
    $("eventRepeatInput").disabled=hasSeries;
    $("eventRepeatCountField").hidden=hasSeries||$("eventRepeatInput").value==="none";
    $("eventSeriesMessage").hidden=!hasSeries;
    if(hasSeries)$("eventSeriesMessage").textContent="This gig belongs to a repeating series. Edit this occurrence independently; other dates will remain unchanged.";
  }
  function privateFinancePayload(eventId,venueId,type,values){
    const v=gigOps.financeSummary(values);
    return {...values,eventId,venueId,act:type,amountOutstanding:v.outstanding,personalNet:v.personalNet,
      paymentStatus:values.agreedFee>0?(v.outstanding===0?"Paid":values.amountReceived>0?"Part paid":"Unpaid"):"Not set",
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
  }

  function hasEventSessionMarkers(event) {
    return !!event && (["active","live","started","ended","completed","done"].includes(String(event.sessionStatus || "").toLowerCase()) ||
      !!(event.completedAt || event.activeSessionId || event.startedSessionId || event.linkedSessionId || event.completedSessionId || event.sessionId));
  }

  function showRestoreEventControl(event) {
    const button = $("restoreUpcomingEventBtn");
    button.hidden = !event || !hasEventSessionMarkers(event) || String(event.status || "").toLowerCase() !== "confirmed";
    button.disabled = false;
  }

  async function restoreUpcomingEvent() {
    const id = $("eventIdInput").value.trim();
    if (!id) return;
    if (!window.confirm("Restore this confirmed gig as upcoming? Only continue if this performance has not taken place. Existing session history and booking details will be preserved.")) return;
    const button = $("restoreUpcomingEventBtn");
    button.disabled = true;
    try {
      const ref = db.collection(COLLECTION).doc(id);
      const currentRef = db.collection("karaokeControl").doc("currentSession");
      await db.runTransaction(async tx => {
        const [eventSnap, currentSnap] = await Promise.all([tx.get(ref), tx.get(currentRef)]);
        const event = eventSnap.data() || {}, current = currentSnap.data() || {};
        if (!eventSnap.exists || String(event.status || "").toLowerCase() !== "confirmed") throw Error("Only confirmed gigs can be restored.");
        if (!hasEventSessionMarkers(event)) return;
        const currentId = current.sessionId || current.activeSessionId;
        const linkedIds = [event.sessionId,event.linkedSessionId,event.activeSessionId,event.startedSessionId,event.completedSessionId].filter(Boolean);
        if (current.active === true && (current.eventId === id || (currentId && linkedIds.includes(currentId)))) throw Error("End the active linked session before restoring this gig.");
        const remove = firebase.firestore.FieldValue.delete();
        tx.update(ref, {
          sessionStatus:remove, sessionId:remove, linkedSessionId:remove,
          activeSessionId:remove, startedSessionId:remove, completedSessionId:remove,
          completedAt:remove, actualStartedAt:remove, actualEndedAt:remove,
          updatedAt:firebase.firestore.FieldValue.serverTimestamp()
        });
      });
      button.hidden = true;
      $("eventFormMessage").textContent = "Gig restored as upcoming. Public visibility is unchanged.";
    } catch (error) {
      $("eventFormMessage").textContent = error.message || "Could not restore this gig.";
    } finally { button.disabled = false; }
  }

  $("restoreUpcomingEventBtn").addEventListener("click", restoreUpcomingEvent);

  function resetForm() {
    showRestoreEventControl(null);
    eventNameManuallyEdited = false;
    lastAutoEventName = "";
    $("eventIdInput").value = "";
    $("eventNameInput").value = "";
    populateVenueSelect("");
    $("eventVenueInput").value = "";
    populateTypeControls("Live Karaoke");
    $("eventStatusInput").value = "Confirmed";
    $("eventPublicVisibilityInput").value = "public";
    $("eventDateInput").value = "";
    $("eventStartTimeInput").value = "";
    $("eventEndTimeInput").value = "";
    $("eventArrivalTimeInput").value = "";
    $("eventAddressInput").value = "";
    $("eventContactNameInput").value = "";
    $("eventContactInput").value = "";
    $("eventNotesInput").value = "";
    $("eventRepeatInput").value="none";$("eventRepeatInput").disabled=false;
    $("eventRepeatCountInput").value="4";
    $("eventRepeatCountField").hidden=true;
    $("eventSeriesMessage").hidden=true;
    resetFinance();
    $("eventFormMessage").textContent = "";
  }

  function openCreateModal() {
    resetForm();
    $("eventModalMode").textContent = "NEW EVENT";
    $("eventModalTitle").textContent = "Create Event";
    $("eventSaveBtn").textContent = "SAVE EVENT";
    $("eventModal").classList.remove("hidden");

    setTimeout(() => $("eventNameInput").focus(), 30);
  }

  function openEditModal(id) {
    eventNameManuallyEdited = true;
    lastAutoEventName = "";
    const event = events.find(item => item.id === id);
    if (!event) return;

    resetForm();

    $("eventIdInput").value = event.id;
    $("eventNameInput").value = event.name || "";
    populateVenueSelect(event.venueId || "");
    $("eventVenueInput").value = event.venueId || "";

    if (event.venueId && venues.some(venue => venue.id === event.venueId)) {
      applyVenueToEventForm(getSelectedVenue(), { fillArrival: false });
    } else {
      // Backward compatibility for events created before the Venues page.
      $("eventAddressInput").value = event.address || "";
      $("eventContactNameInput").value = event.contactName || "";
      $("eventContactInput").value = event.contact || "";
      [$("eventAddressInput"), $("eventContactNameInput"), $("eventContactInput")]
        .forEach(input => input.classList.toggle("venue-autofilled", !!input.value));
    }
    populateTypeControls(typeOptions.includes(event.type) ? event.type : (typeOptions[0] || ""));
    $("eventStatusInput").value = STATUS_OPTIONS.includes(event.status) ? event.status : "Confirmed";
    $("eventPublicVisibilityInput").value = event.publicVisibility || (event.isTest?"test":event.isPrivate||event.publicVisible===false?"private":"public");
    $("eventDateInput").value = event.date || "";
    $("eventStartTimeInput").value = event.startTime || "";
    $("eventEndTimeInput").value = event.endTime || "";
    $("eventArrivalTimeInput").value = event.arrivalTime || "";
    $("eventNotesInput").value = event.notes || "";
    $("eventRepeatInput").value=event.recurrenceSeriesId?(event.recurrenceFrequency||"none"):"none";
    $("eventRepeatCountInput").value=event.recurrenceCount||4;
    refreshRecurrenceControls();
    loadPrivateFinance(event.id);
    
    $("eventModalMode").textContent = "EDIT EVENT";
    $("eventModalTitle").textContent = event.name || "Edit Event";
    $("eventSaveBtn").textContent = "SAVE CHANGES";
    showRestoreEventControl(event);
    $("eventModal").classList.remove("hidden");
  }

  function closeEventModal() {
    $("eventModal").classList.add("hidden");
  }

  function validateForm() {
    if (!$("eventNameInput").value.trim()) return "Enter an event / gig name.";
    if (!$("eventVenueInput").value) return "Choose a saved venue.";
    if (!$("eventDateInput").value) return "Choose the event date.";
    if (!$("eventStartTimeInput").value) return "Choose the scheduled start time.";
    if (!$("eventEndTimeInput").value) return "Choose the scheduled end time.";
    if (!typeOptions.includes($("eventTypeInput").value)) return "Choose a valid event type.";
    return "";
  }

  function buildScheduledTimes(dateString,startTime,endTime){
    const range=gigOps.schedule(dateString,startTime,endTime);
    return {scheduledStartAt:firebase.firestore.Timestamp.fromDate(range.start),
      scheduledEndAt:firebase.firestore.Timestamp.fromDate(range.end),scheduledDurationMs:range.durationMs};
  }
  async function saveEvent(){
    const validation=validateForm();
    if(validation){$("eventFormMessage").textContent=validation;return;}
    if(financeLoadFailed && financeEntered()){$("eventFormMessage").textContent="Private finance is unavailable. Clear financial details before saving.";return;}
    const id=$("eventIdInput").value.trim(),existing=events.find(x=>x.id===id),venue=getSelectedVenue();
    const frequency=existing?.recurrenceSeriesId?"none":$("eventRepeatInput").value;
    let dates;
    try{dates=gigOps.recurrenceDates($("eventDateInput").value,frequency,$("eventRepeatCountInput").value);}catch(error){$("eventFormMessage").textContent=error.message;return;}
    const button=$("eventSaveBtn");button.disabled=true;$("eventFormMessage").textContent="Checking gig dates…";
    try{
      const firstId=id||db.collection(COLLECTION).doc().id;
      const fresh=await db.collection(COLLECTION).where("venueId","==",venue.id).get();
      const candidates=[...events,...fresh.docs.map(doc=>({id:doc.id,...doc.data()}))];
      const startTime=$("eventStartTimeInput").value,type=$("eventTypeInput").value;
      for(const date of dates){
        const collision=candidates.find(g=>g.id!==id&&g.venueId===venue.id&&g.date===date&&g.startTime===startTime&&g.type===type&&String(g.status).toLowerCase()!=="cancelled");
        if(collision)throw Error("An existing "+type+" gig at this venue is already scheduled for "+date+" "+startTime+". Nothing was saved.");
      }
      const base={
        name:$("eventNameInput").value.trim(),venueId:venue.id,venue:venue.name||"",type,
        status:$("eventStatusInput").value,publicVisibility:$("eventPublicVisibilityInput").value,
        startTime,endTime:$("eventEndTimeInput").value,arrivalTime:$("eventArrivalTimeInput").value,
        address:venue.address||"",contactName:venue.contactName||"",contact:venueCombinedContact(venue),
        venueLocality:venue.locality||"",venueWebsite:venue.website||"",venueMapUrl:venue.mapUrl||"",
        venueContactPhone:venue.contactPhone||"",venueContactEmail:venue.contactEmail||"",
        notes:$("eventNotesInput").value.trim(),updatedAt:firebase.firestore.FieldValue.serverTimestamp(),
        updatedBy:firebase.auth().currentUser?.email||""
      };
      const finance=financeValues();
      if(finance.deposit>finance.amountReceived)throw Error("Deposit cannot exceed the total amount received.");
      if(type==="Roxanna"&&financeEntered()&&finance.personalShare===null)throw Error("Enter your own Roxanna share separately from the band's total fee.");
      const writeFinance=!financeLoadFailed&&(financeEntered()||financeExisted);
      const batch=db.batch();
      dates.forEach((date,index)=>{
        const eventId=index===0?firstId:firstId+"_occ_"+index;
        const schedule=buildScheduledTimes(date,base.startTime,base.endTime);
        const generatedTitle=/^.+ @ .+ \d{2}\/\d{2}$/.test(base.name)
          ?base.name.replace(/\d{2}\/\d{2}$/,date.slice(8,10)+"/"+date.slice(5,7)):base.name;
        const patch={...base,date,name:generatedTitle,
          scheduledStartAt:schedule.scheduledStartAt,scheduledEndAt:schedule.scheduledEndAt,
          scheduledDurationMs:schedule.scheduledDurationMs};
        if(dates.length>1)Object.assign(patch,{recurrenceSeriesId:firstId,recurrenceFrequency:frequency,recurrenceCount:dates.length,recurrenceIndex:index});
        if(index===0&&existing?.recurrenceSeriesId)Object.assign(patch,{recurrenceSeriesId:existing.recurrenceSeriesId,
          recurrenceFrequency:existing.recurrenceFrequency,recurrenceCount:existing.recurrenceCount,recurrenceIndex:existing.recurrenceIndex});
        if(index===0&&!id||index>0){patch.createdAt=firebase.firestore.FieldValue.serverTimestamp();patch.createdBy=firebase.auth().currentUser?.email||"";}
        batch.set(db.collection(COLLECTION).doc(eventId),patch,{merge:true});
        if(writeFinance){
          batch.set(db.collection(FINANCES_COLLECTION).doc(eventId),
            privateFinancePayload(eventId,venue.id,type,finance),{merge:true});
        }
      });
      $("eventFormMessage").textContent="Saving "+dates.length+" gig"+(dates.length===1?"":"s")+"…";
      await batch.commit();
      closeEventModal();
    }catch(error){
      console.error("Could not save event:",error);
      $("eventFormMessage").textContent=(error.code==="permission-denied"?
        "Private finance security rules have not been enabled. No gigs were saved. ": "")+(error.message||"Could not save gig.");
    }finally{button.disabled=false;}
  }

  function askDelete(id) {
    const event = events.find(item => item.id === id);
    if (!event) return;

    pendingDeleteId = id;
    $("deleteEventMessage").textContent =
      `Remove "${event.name || "this event"}"${event.date ? ` on ${formatDate(event.date).full}` : ""}? This cannot be undone.`;

    $("deleteEventModal").classList.remove("hidden");
  }

  function closeDeleteModal() {
    pendingDeleteId = "";
    $("deleteEventModal").classList.add("hidden");
  }

  async function eventLinkedSession(eventId){
    const event=events.find(item=>item.id===eventId)||{};
    if(event.linkedSessionId||["active","ended","completed"].includes(String(event.sessionStatus||"").toLowerCase()))return true;
    const [snap,active,snapshotMatch]=await Promise.all([
      db.collection("performanceSessions").where("eventId","==",eventId).limit(1).get(),
      db.collection("karaokeControl").doc("currentSession").get(),
      db.collection("performanceSessions").where("eventSnapshot.id","==",eventId).limit(1).get()
    ]);
    const control=active.data()||{};
    return !snap.empty||!snapshotMatch.empty||(control.active===true&&control.eventId===eventId);
  }
  async function confirmDelete(){
    if(!pendingDeleteId)return;
    const id=pendingDeleteId,button=$("deleteEventConfirmBtn");
    button.disabled=true;
    try{
      if(await eventLinkedSession(id)){
        $("deleteEventMessage").textContent="Deletion blocked: a performance session refers to this gig. Set its status to Cancelled instead; session history must be preserved.";
        return;
      }
      const ref=db.collection(COLLECTION).doc(id);
      const latest=await ref.get();
      if(!latest.exists){closeDeleteModal();return;}
      const snapshot=latest.data()||{};
      if(snapshot.linkedSessionId||["active","ended","completed"].includes(String(snapshot.sessionStatus||"").toLowerCase())){
        $("deleteEventMessage").textContent="Deletion blocked: this gig has a linked session.";return;
      }
      const batch=db.batch();batch.delete(ref);
      // Finance deletion is private and explicitly tied to this gig; it must
      // succeed together with event deletion, avoiding orphaned amounts.
      batch.delete(db.collection(FINANCES_COLLECTION).doc(id));
      await batch.commit();closeDeleteModal();
    }catch(error){console.error("Could not delete event:",error);
      $("deleteEventMessage").textContent="Deletion blocked until linked records and permissions can be checked: "+(error.message||"Unknown error");
    }finally{button.disabled=false;}
  }

  function startEventListener() {
    if (unsubscribeEvents) unsubscribeEvents();

    unsubscribeEvents = db.collection(COLLECTION)
      .onSnapshot(snapshot => {
        events = snapshot.docs.map(doc => ({
          id: doc.id,
          ...(doc.data() || {})
        }));

        renderEvents();
      }, error => {
        console.error("Could not load upcoming events:", error);
        $("eventsList").innerHTML = `
          <div class="events-empty">
            Could not load events.<br>
            <small>${escapeHTML(error.message || "Firestore error")}</small>
          </div>
        `;
      });
  }


  function startCurrentSessionListener() {
    if (unsubscribeCurrentSession) unsubscribeCurrentSession();
    unsubscribeCurrentSession = db.collection("karaokeControl").doc("currentSession")
      .onSnapshot(doc => {
        const data = doc.exists ? (doc.data() || {}) : {};
        const active = data.active === true;
        currentActiveSessionId = active ? String(data.sessionId || data.activeSessionId || "") : "";
        currentActiveEventId = active ? String(data.eventId || data.eventSnapshot?.id || "") : "";
        renderEvents();
      }, error => {
        console.warn("Could not watch current session for Upcoming Events:", error);
      });
  }

  async function loadSidebarFallback() {
    const container = $("sidebarContainer");
    if (!container || container.children.length) return;

    try {
      const response = await fetch("includes/sidebar.html", { cache: "no-store" });
      if (!response.ok) throw new Error(`Sidebar request failed ${response.status}`);
      container.innerHTML = await response.text();

      const eventsLink = container.querySelector('[data-page="events"]');
      eventsLink?.classList.add("active");
    } catch (error) {
      console.warn("Could not load Admin sidebar:", error);
    }
  }

  function markEventsSidebarLink() {
    setTimeout(() => {
      document.querySelector('[data-page="events"]')?.classList.add("active");
    }, 150);
  }

  function bindUI() {
    $("newEventBtn").onclick = openCreateModal;
    $("eventsBackBtn").onclick = () => { window.location.href = "admin.html"; };
    $("refreshEventsBtn").onclick = renderEvents;
    $("toggleEventsCalendarBtn").onclick = () => {
      const panel = $("eventsCalendarPanel");
      const button = $("toggleEventsCalendarBtn");
      const opening = panel.classList.contains("hidden");
      panel.classList.toggle("hidden", !opening);
      button.textContent = opening ? "HIDE CALENDAR" : "SHOW CALENDAR";
      button.setAttribute("aria-expanded", opening ? "true" : "false");
      if (opening) renderCalendar();
    };
    $("eventsCalendarPrevBtn").onclick = () => {
      calendarMonthCursor = new Date(calendarMonthCursor.getFullYear(), calendarMonthCursor.getMonth() - 1, 1);
      selectedCalendarDate = "";
      renderCalendar();
      renderSelectedCalendarDay();
    };
    $("eventsCalendarNextBtn").onclick = () => {
      calendarMonthCursor = new Date(calendarMonthCursor.getFullYear(), calendarMonthCursor.getMonth() + 1, 1);
      selectedCalendarDate = "";
      renderCalendar();
      renderSelectedCalendarDay();
    };
    $("clearSelectedCalendarDayBtn")?.addEventListener("click", () => {
      selectedCalendarDate = "";
      renderCalendar();
      renderSelectedCalendarDay();
    });

    $("manageEventTypesBtn").onclick = openEventTypesModal;
    $("eventTypesCloseBtn").onclick = closeEventTypesModal;
    $("eventTypesDoneBtn").onclick = closeEventTypesModal;
    $("addEventTypeBtn").onclick = addEventType;
    $("newEventTypeInput").addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        addEventType();
      }
    });

    $("eventModalCloseBtn").onclick = closeEventModal;
    $("eventCancelBtn").onclick = closeEventModal;
    $("eventSaveBtn").onclick = saveEvent;
    $("eventRepeatInput").addEventListener("change",refreshRecurrenceControls);
    FINANCE_FIELDS.forEach(id=>$(id)?.addEventListener("input",renderFinanceSummary));
    $("eventVenueInput").addEventListener("change", handleVenueSelection);
    $("eventTypeInput").addEventListener("change", () => updateAutomaticEventName());
    $("eventDateInput").addEventListener("change", () => updateAutomaticEventName());

    $("eventNameInput").addEventListener("input", () => {
      const value = $("eventNameInput").value;
      eventNameManuallyEdited = value !== lastAutoEventName;
    });

    $("deleteEventCancelBtn").onclick = closeDeleteModal;
    $("deleteEventConfirmBtn").onclick = confirmDelete;

    ["eventsSearch", "eventsTypeFilter", "eventsStatusFilter", "eventsRangeFilter"]
      .forEach(id => {
        const el = $(id);
        if (!el) return;
        el.addEventListener(el.tagName === "INPUT" ? "input" : "change", renderEvents);
      });

    $("eventTypesModal")?.addEventListener("focusin", event => {
      const input = event.target.closest('input[type="color"]');
      if (input) eventTypeColourTarget = input;
    });

    document.addEventListener("click", event => {
      const paletteColour = event.target.closest("[data-event-palette-colour]");
      if (paletteColour) {
        const target = eventTypeColourTarget || $("newEventTypeColorInput");
        if (target) {
          target.value = paletteColour.dataset.eventPaletteColour || target.value;
          target.dispatchEvent(new Event("change", { bubbles:true }));
          const row = target.closest(".event-type-manager-row");
          const swatch = row?.querySelector(".event-type-manager-swatch");
          if (swatch) swatch.style.background = target.value;
        }
        return;
      }

      const calendarDay = event.target.closest("[data-calendar-date]");
      if (calendarDay) {
        selectedCalendarDate = calendarDay.dataset.calendarDate || "";
        renderCalendar();
        renderSelectedCalendarDay();
        return;
      }

      const edit = event.target.closest("[data-edit-event]");
      if (edit) {
        openEditModal(edit.dataset.editEvent);
        return;
      }

      const summaryType = event.target.closest("[data-summary-type]");
      if (summaryType) {
        const type = summaryType.dataset.summaryType || "";
        if ($("eventsTypeFilter")) {
          $("eventsTypeFilter").value = type;
          renderEvents();
          $("eventsList")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        return;
      }

      const remove = event.target.closest("[data-delete-event]");
      if (remove) {
        askDelete(remove.dataset.deleteEvent);
        return;
      }

      const removeType = event.target.closest("[data-remove-event-type]");
      if (removeType) {
        removeEventType(removeType.dataset.removeEventType);
      }
    });

    $("eventTypesList")?.addEventListener("change", event => {
      const input = event.target.closest("[data-event-type-color]");
      if (!input) return;

      const type = input.dataset.eventTypeColor || "";
      const color = input.value || "#8ea3ad";
      if (!type) return;

      saveEventTypes(
        typeOptions,
        { ...typeColors, [type]: color }
      );
    });

    $("eventModal").addEventListener("click", event => {
      if (event.target === $("eventModal")) closeEventModal();
    });

    $("deleteEventModal").addEventListener("click", event => {
      if (event.target === $("deleteEventModal")) closeDeleteModal();
    });

    $("eventTypesModal").addEventListener("click", event => {
      if (event.target === $("eventTypesModal")) closeEventTypesModal();
    });

    document.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        closeEventModal();
        closeDeleteModal();
        closeEventTypesModal();
      }
    });
  }

  function showApp() {
    $("eventsAuthGate").classList.add("hidden");
    $("eventsApp").hidden = false;

    if (window.LK?.sidebar?.loadSidebar) {
      LK.sidebar.loadSidebar();
    } else {
      loadSidebarFallback();
    }
    markEventsSidebarLink();
    startEventTypesListener();
    startVenueListener();
    startEventListener();
    startCurrentSessionListener();
  }

  function init() {
    bindUI();
    window.addEventListener("ls26:settings-applied", renderEventTypeColourPalette);
    if (!nextGigCountdownTimer) {
      nextGigCountdownTimer = setInterval(tickNextGigCountdown, 1000);
    }

    // Reuse the existing Firebase Admin auth session. No second login page.
    firebase.auth().onAuthStateChanged(user => {
      if (!user) {
        // The Admin dashboard owns authentication. Send the user there if the
        // previous session has actually expired.
        window.location.replace("admin.html");
        return;
      }

      showApp();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
