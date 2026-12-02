(function () {
  "use strict";

  var AUDIT_STORAGE_KEY = "bib_canuckos_audit_v1";
  var AUDIT_MAX_EVENTS = 200;
  var SUB_DISMISS_KEY = "bib_canuckos_sub_dismissed";
  var PLR_DISMISS_KEY = "bib_canuckos_plr_dismissed";
  var DEFAULT_VERIFIED_ICON = (function () {
    try {
      var cur = document.currentScript;
      if (cur && cur.src) {
        return new URL("verified.png", cur.src).href;
      }
    } catch (e) {
      // Fallback to relative path
    }
    return "verified.png";
  })();
  var MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  var WEEKDAY_SHORT = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

  // Always-on event ring buffer (sessionStorage + shared BibelotagesAnalytics / GA4 bridge)
  function initAuditBuffer() {
    var buf = [];
    try {
      var raw = window.sessionStorage.getItem(AUDIT_STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          buf = parsed.slice(-AUDIT_MAX_EVENTS);
        }
      }
    } catch (e) {
      buf = [];
    }

    function persist() {
      try {
        window.sessionStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(buf));
      } catch (e) {
        // Ignore storage quota or private mode errors
      }
    }

    function forwardAnalytics(cleanType, detail) {
      try {
        var ba = window.BibelotagesAnalytics || window.__BIB_AUDIT__;
        if (ba && typeof ba.track === "function") {
          ba.track(cleanType, detail || null, "canuckos");
          return;
        }
        if (typeof window.gtag === "function") {
          var gaAction = cleanType.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 36) || "event";
          var params = { bib_category: "canuckos" };
          if (detail && typeof detail === "object" && !Array.isArray(detail)) {
            var ks = Object.keys(detail);
            for (var i = 0; i < ks.length; i++) {
              var pk = String(ks[i]).toLowerCase().replace(/[^a-z0-9_]+/g, "_").slice(0, 40);
              var v = detail[ks[i]];
              if (!pk || /^(?:e?_?mail|phone|user_?name|token|secret)$/i.test(pk)) continue;
              if (typeof v === "boolean" || (typeof v === "number" && isFinite(v))) {
                params[pk] = v;
              } else if (typeof v === "string") {
                params[pk] = v.slice(0, 100);
              }
            }
          }
          window.gtag("event", "bib_" + gaAction, params);
        }
      } catch (e) {
        // Fail-silent if offline or blocked
      }
    }

    var api = {
      push: function (type, detail) {
        var cleanType = String(type || "event");
        var entry = {
          ts: new Date().toISOString(),
          type: cleanType,
          detail: detail || null
        };
        buf.push(entry);
        if (buf.length > AUDIT_MAX_EVENTS) {
          buf = buf.slice(buf.length - AUDIT_MAX_EVENTS);
        }
        persist();
        forwardAnalytics(cleanType, detail || null);
        return entry;
      },
      getAll: function () {
        return buf.slice();
      },
      size: function () {
        return buf.length;
      },
      clear: function () {
        buf = [];
        try {
          window.sessionStorage.removeItem(AUDIT_STORAGE_KEY);
        } catch (e) {
          persist();
        }
      }
    };
    window.__CANUCKOS_AUDIT__ = api;
    return api;
  }

  var audit = initAuditBuffer();

  // Feed loader
  var pendingJsonp = Object.create(null);

  window.__CANUCKOS_FEED_LOAD__ = function (key, payload) {
    var entry = pendingJsonp[key];
    if (entry) {
      delete pendingJsonp[key];
      entry.resolve(payload);
    }
  };

  function joinBase(base, file) {
    var clean = String(base || "data").replace(/\/+$/, "");
    return clean ? (clean + "/" + file) : file;
  }

  function loadViaJsonp(base, key) {
    return new Promise(function (resolve, reject) {
      if (pendingJsonp[key]) {
        pendingJsonp[key].callbacks.push(resolve);
        return;
      }
      var timer = window.setTimeout(function () {
        if (pendingJsonp[key]) {
          delete pendingJsonp[key];
          reject(new Error("Timed out loading " + key + ".js"));
        }
      }, 20000);

      pendingJsonp[key] = {
        callbacks: [resolve],
        resolve: function (payload) {
          window.clearTimeout(timer);
          var cbs = this.callbacks;
          for (var i = 0; i < cbs.length; i++) {
            cbs[i](payload);
          }
        }
      };

      var script = document.createElement("script");
      script.src = joinBase(base, key + ".js");
      script.async = true;
      script.onerror = function () {
        window.clearTimeout(timer);
        delete pendingJsonp[key];
        reject(new Error("Failed to load " + script.src));
      };
      document.head.appendChild(script);
    });
  }

  function loadFeedPayload(base, key) {
    if (window.location.protocol === "file:") {
      return loadViaJsonp(base, key);
    }
    return fetch(joinBase(base, key + ".json"), { cache: "no-store" })
      .then(function (resp) {
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        return resp.json();
      })
      .catch(function () {
        return loadViaJsonp(base, key);
      });
  }

  // Formatting and DOM helpers
  function foldText(str) {
    if (!str) return "";
    return String(str)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function createCalendarIconSvg() {
    var NS = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "ck-ics-icon");
    svg.setAttribute("width", "15");
    svg.setAttribute("height", "15");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.8");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");

    var frame = document.createElementNS(NS, "rect");
    frame.setAttribute("x", "4");
    frame.setAttribute("y", "5");
    frame.setAttribute("width", "16");
    frame.setAttribute("height", "16");
    frame.setAttribute("rx", "2");
    svg.appendChild(frame);

    var pinR = document.createElementNS(NS, "line");
    pinR.setAttribute("x1", "16");
    pinR.setAttribute("y1", "3");
    pinR.setAttribute("x2", "16");
    pinR.setAttribute("y2", "7");
    svg.appendChild(pinR);

    var pinL = document.createElementNS(NS, "line");
    pinL.setAttribute("x1", "8");
    pinL.setAttribute("y1", "3");
    pinL.setAttribute("x2", "8");
    pinL.setAttribute("y2", "7");
    svg.appendChild(pinL);

    var bar = document.createElementNS(NS, "line");
    bar.setAttribute("x1", "4");
    bar.setAttribute("y1", "11");
    bar.setAttribute("x2", "20");
    bar.setAttribute("y2", "11");
    svg.appendChild(bar);

    var dayBox = document.createElementNS(NS, "rect");
    dayBox.setAttribute("x", "8");
    dayBox.setAttribute("y", "15");
    dayBox.setAttribute("width", "2");
    dayBox.setAttribute("height", "2");
    svg.appendChild(dayBox);

    return svg;
  }

  function parseIsoDate(isoStr) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoStr || "").trim());
    if (!m) return null;
    var y = Number(m[1]);
    var mo = Number(m[2]) - 1;
    var d = Number(m[3]);
    var dt = new Date(Date.UTC(y, mo, d));
    if (isNaN(dt.getTime()) || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo || dt.getUTCDate() !== d) {
      return null;
    }
    return { year: y, month: mo, day: d, utcMs: dt.getTime() };
  }

  function formatIsoDate(y, m0, d) {
    return String(y) + "-" + String(m0 + 1).padStart(2, "0") + "-" + String(d).padStart(2, "0");
  }

  function formatHumanDate(isoStr) {
    var p = parseIsoDate(isoStr);
    if (!p) return String(isoStr || "");
    return MONTH_NAMES[p.month] + " " + p.day + ", " + p.year;
  }

  function expandItemDates(item, mode) {
    var s = parseIsoDate(item.start_date);
    var e = parseIsoDate(item.end_date);
    if (!s && !e) return [];
    if (!s) s = e;
    if (!e) e = s;
    if (e.utcMs < s.utcMs) {
      var tmp = s;
      s = e;
      e = tmp;
    }
    var spanDays = Math.round((e.utcMs - s.utcMs) / 86400000);
    var out = [];
    if (mode === "submissions" && spanDays > 7) {
      out.push(formatIsoDate(e.year, e.month, e.day));
      return out;
    }
    if (spanDays <= 14) {
      var cur = new Date(s.utcMs);
      for (var i = 0; i <= spanDays; i++) {
        out.push(formatIsoDate(cur.getUTCFullYear(), cur.getUTCMonth(), cur.getUTCDate()));
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
      return out;
    }
    var sIso = formatIsoDate(s.year, s.month, s.day);
    var eIso = formatIsoDate(e.year, e.month, e.day);
    out.push(sIso);
    if (eIso !== sIso) out.push(eIso);
    return out;
  }

  function formatTorontoTimestamp(isoStr, fallbackDate) {
    if (isoStr) {
      var dt = new Date(isoStr);
      if (!isNaN(dt.getTime())) {
        try {
          var fmt = new Intl.DateTimeFormat("en-CA", {
            timeZone: "America/Toronto",
            year: "numeric",
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
            timeZoneName: "short"
          });
          var formatted = fmt.format(dt)
            .replace(/\ba\.m\./gi, "AM")
            .replace(/\bp\.m\./gi, "PM")
            .replace(/\b([A-Z][a-z]{2})\./g, "$1");
          return "Updated " + formatted;
        } catch (e) {
          // Fall back to ISO date string below
        }
      }
    }
    return fallbackDate ? ("Updated " + fallbackDate) : "";
  }

  function sanitizeFilename(name) {
    var s = foldText(name || "listing").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    return (s || "bibelotages-listing").slice(0, 60);
  }

  function triggerBlobDownload(content, mimeType, filename) {
    var blob = new Blob([content], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  // Defensive URL guard: never route human clicks to raw JSON/API/iCal endpoints or X/Twitter
  function isHumanHtmlUrl(url) {
    var s = String(url || "").trim();
    if (!s || !/^https?:\/\//i.test(s)) return false;
    var low = s.toLowerCase();
    if (low.indexOf("/wp-json/") !== -1) return false;
    if (/[?&]ical=1(?:&|$)/i.test(low)) return false;
    if (/\.json(?:[?#]|$)/i.test(low)) return false;
    if (low.indexOf("x.com/") !== -1 || low.indexOf("twitter.com/") !== -1) return false;
    return true;
  }

  function resolvePrimaryHref(item) {
    if (!item) return "";
    if (isHumanHtmlUrl(item.call_url)) return item.call_url;
    if (isHumanHtmlUrl(item.main_url)) return item.main_url;
    if (isHumanHtmlUrl(item.masthead_url)) return item.masthead_url;
    return "";
  }

  // RFC 4180 CSV export
  function csvCell(val) {
    var s = String(val === undefined || val === null ? "" : val);
    if (/[",\r\n]/.test(s)) {
      return "\"" + s.replace(/"/g, "\"\"") + "\"";
    }
    return s;
  }

  function buildCsvExport(items) {
    var headers = [
      "Name",
      "Location",
      "Province",
      "Status",
      "Dates or Deadline",
      "Fee or Cost",
      "Pay or Volunteer",
      "Format",
      "Verified",
      "Primary URL",
      "Main URL",
      "Notes"
    ];
    var lines = [headers.map(csvCell).join(",")];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var primaryUrl = resolvePrimaryHref(it);
      var mainUrl = isHumanHtmlUrl(it.main_url) ? it.main_url : "";
      var row = [
        it.name || "",
        it.location || "",
        it.province || "",
        it.status_badge || "",
        it.dates || "",
        it.category === "jobs" ? "" : (it.fee || ""),
        it.pay || "",
        it.format || "",
        it.verified_note || "",
        primaryUrl,
        mainUrl,
        it.notes || ""
      ];
      lines.push(row.map(csvCell).join(","));
    }
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }

  function buildMarkdownExport(modeTitle, updatedLabel, items) {
    var lines = ["# Bibelotages " + modeTitle];
    if (updatedLabel) {
      lines.push("", updatedLabel);
    }
    lines.push("", "Exported listings: " + items.length, "");
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var href = resolvePrimaryHref(it);
      var titlePart = href ? ("[" + (it.name || "Listing") + "](" + href + ")") : (it.name || "Listing");
      var metaParts = [];
      if (it.location) metaParts.push(it.location);
      if (it.dates) metaParts.push(it.dates);
      if (it.juried) metaParts.push("Juried");
      if (it.status_badge) metaParts.push(String(it.status_badge).replace(/\s*\(\s*juried\s*\)/ig, "").trim());
      if (it.verified_tier === "http_200") metaParts.push("Verified");
      var line = "- **" + titlePart + "**";
      if (metaParts.length > 0) {
        line += " - " + metaParts.join(", ");
      }
      lines.push(line);
      if (it.notes) {
        lines.push("  " + it.notes);
      }
    }
    return lines.join("\n") + "\n";
  }

  // ICS calendar export
  function addDaysIso(isoDate, days) {
    var parts = String(isoDate || "").split("-");
    if (parts.length !== 3) return "";
    var dt = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
    if (isNaN(dt.getTime())) return "";
    dt.setUTCDate(dt.getUTCDate() + days);
    var y = dt.getUTCFullYear();
    var m = String(dt.getUTCMonth() + 1).padStart(2, "0");
    var d = String(dt.getUTCDate()).padStart(2, "0");
    return String(y) + m + d;
  }

  function icsEscape(str) {
    return String(str || "")
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\r?\n/g, "\\n");
  }

  function buildIcsText(item) {
    var startIso = item.start_date || item.end_date || "";
    var endIso = item.end_date || startIso;
    if (!startIso) return "";
    var dtStart = startIso.replace(/-/g, "");
    var dtEnd = addDaysIso(endIso, 1) || dtStart;
    var stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    var uid = sanitizeFilename(item.id || item.name) + "@bibelotages.com";
    var url = resolvePrimaryHref(item) || "https://bibelotages.com/";
    var descParts = [];
    if (item.dates) descParts.push("Dates: " + item.dates);
    if (item.fee && item.category !== "jobs") descParts.push("Cost: " + item.fee);
    if (item.notes) descParts.push(item.notes);
    descParts.push("Source: " + url);

    var lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Bibelotages//Canuckos Directory//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      "UID:" + icsEscape(uid),
      "DTSTAMP:" + stamp,
      "DTSTART;VALUE=DATE:" + dtStart,
      "DTEND;VALUE=DATE:" + dtEnd,
      "SUMMARY:" + icsEscape(item.name || "Literary Event"),
      "LOCATION:" + icsEscape(item.location || "Canada"),
      "URL:" + icsEscape(url),
      "DESCRIPTION:" + icsEscape(descParts.join("\n")),
      "END:VEVENT",
      "END:VCALENDAR"
    ];
    return lines.join("\r\n") + "\r\n";
  }

  function downloadIcs(item) {
    var text = buildIcsText(item);
    if (!text) return false;
    triggerBlobDownload(text, "text/calendar;charset=utf-8", sanitizeFilename(item.name) + ".ics");
    return true;
  }

  function buildGoogleCalendarUrl(item) {
    var startIso = item.start_date || item.end_date || "";
    var endIso = item.end_date || startIso;
    if (!startIso) return "";
    var dtStart = startIso.replace(/-/g, "");
    var dtEnd = addDaysIso(endIso, 1) || dtStart;
    var url = resolvePrimaryHref(item) || "https://bibelotages.com/";
    var descParts = [];
    if (item.dates) descParts.push("Dates: " + item.dates);
    if (item.fee && item.category !== "jobs") descParts.push("Cost: " + item.fee);
    if (item.notes) descParts.push(item.notes);
    descParts.push("Source: " + url);
    var params = [
      "action=TEMPLATE",
      "text=" + encodeURIComponent(item.name || "Literary Event"),
      "dates=" + encodeURIComponent(dtStart + "/" + dtEnd),
      "details=" + encodeURIComponent(descParts.join("\n")),
      "location=" + encodeURIComponent(item.location || "Canada")
    ];
    return "https://calendar.google.com/calendar/render?" + params.join("&");
  }

  // Ghost member email auto-fill helper (shared across mounted cards)
  var ghostMemberState = {
    checked: false,
    isMember: false,
    email: "",
    promise: null
  };

  function detectGhostMember() {
    if (ghostMemberState.checked) {
      return Promise.resolve(ghostMemberState);
    }
    if (ghostMemberState.promise) {
      return ghostMemberState.promise;
    }
    try {
      var saved = window.localStorage.getItem("bib_canuckos_reader_email") || "";
      if (saved) ghostMemberState.email = saved;
    } catch (e) {
      // Ignore storage error
    }
    if (window.location.protocol !== "http:" && window.location.protocol !== "https:") {
      ghostMemberState.checked = true;
      return Promise.resolve(ghostMemberState);
    }
    ghostMemberState.promise = fetch("/members/api/member/", { credentials: "same-origin" })
      .then(function (r) {
        if (!r.ok || r.status === 204) return null;
        return r.json();
      })
      .then(function (data) {
        if (data && data.email) {
          ghostMemberState.isMember = true;
          ghostMemberState.email = String(data.email).trim();
        }
        ghostMemberState.checked = true;
        return ghostMemberState;
      })
      .catch(function () {
        ghostMemberState.checked = true;
        return ghostMemberState;
      });
    return ghostMemberState.promise;
  }

  var MODE_CONFIG = {
    submissions: {
      feedKey: "submissions",
      title: "Submissions",
      nounPlural: "calls",
      chunked: false,
      openLabel: "Open Now",
      ongoingLabel: "Rolling or Seasonal",
      pastLabel: "Past and Closed",
      searchPlaceholder: "Search magazines, presses, genres, or cities",
      showPaysWriters: true,
      showSubmittable: true,
      showFormat: false,
      showRecurring: false,
      showIcs: true,
      showLineage: false
    },
    events: {
      feedKey: "events_manifest",
      title: "Events",
      nounPlural: "events",
      chunked: true,
      openLabel: "Upcoming",
      ongoingLabel: "Annual or Ongoing",
      pastLabel: "Past and Closed",
      searchPlaceholder: "Search launches, festivals, readings, or cities",
      showPaysWriters: false,
      showSubmittable: false,
      showFormat: true,
      showRecurring: true,
      showIcs: true,
      showLineage: false
    },
    workshops: {
      feedKey: "workshops",
      title: "Workshops and Courses",
      nounPlural: "workshops",
      chunked: false,
      openLabel: "Registration Open",
      ongoingLabel: "Seasonal or Check Site",
      pastLabel: "Past and Closed",
      searchPlaceholder: "Search workshops, courses, hosts, or cities",
      showPaysWriters: false,
      showSubmittable: false,
      showFormat: true,
      showRecurring: true,
      showIcs: true,
      showLineage: false
    },
    "book-fairs": {
      feedKey: "book_fairs",
      title: "Bookfairs",
      nounPlural: "bookfairs",
      chunked: false,
      openLabel: "Upcoming",
      ongoingLabel: "Annual or Ongoing",
      pastLabel: "Past and Closed",
      searchPlaceholder: "Search bookfairs, zine expos, cities, or archive years",
      showPaysWriters: false,
      showSubmittable: false,
      showFormat: true,
      showRecurring: true,
      showIcs: true,
      showLineage: true
    },
    grants: {
      feedKey: "grants",
      title: "Grants and Residencies",
      nounPlural: "portals",
      chunked: false,
      activeLabel: "All Portals",
      openLabel: "Deadlines Posted",
      ongoingLabel: "Check Site",
      pastLabel: "Past and Closed",
      searchPlaceholder: "Search arts councils, residencies, provinces, or cities",
      showPaysWriters: false,
      showSubmittable: false,
      showFormat: false,
      showRecurring: false,
      showIcs: true,
      showLineage: false,
      showGrantFilters: true,
      showCalendar: false
    },
    money: {
      feedKey: "money",
      title: "Money",
      nounPlural: "opportunities",
      chunked: false,
      activeLabel: "All",
      openLabel: "Live and Dated",
      ongoingLabel: "Ongoing / Portals",
      pastLabel: "Past and Closed",
      searchPlaceholder: "Search grants, residencies, jobs, prizes, Indigenous funds, or provinces",
      showPaysWriters: false,
      showSubmittable: false,
      showFormat: false,
      showRecurring: false,
      showIcs: true,
      showLineage: false,
      showMoneyFilters: true,
      showPlrCard: true,
      showJobsRss: true,
      showCalendar: false
    },
    aggregate: {
      feedKey: "aggregate",
      title: "Canuckos",
      nounPlural: "listings",
      chunked: false,
      isAggregate: true,
      activeLabel: "Open and Ongoing",
      openLabel: "Dated and Open",
      ongoingLabel: "Ongoing or Check Site",
      pastLabel: "Past and Closed",
      searchPlaceholder: "Search open calls, readings, bookfairs, workshops, or cities",
      showPaysWriters: true,
      showSubmittable: false,
      showFormat: false,
      showRecurring: false,
      showIcs: true,
      showLineage: false,
      showCalendar: true
    }
  };

  function mountCanuckosCard(root) {
    var modeRaw = String(root.getAttribute("data-canuckos-mode") || "submissions").toLowerCase().trim();
    var mode = MODE_CONFIG[modeRaw] ? modeRaw : "submissions";
    var cfg = MODE_CONFIG[mode];
    var feedBase = root.getAttribute("data-feed-base") || "data";

    var state = {
      mode: mode,
      feedBase: feedBase,
      items: [],
      facets: null,
      generatedUtc: "",
      today: "",
      totalExpected: 0,
      chunksLoaded: 0,
      chunksTotal: 0,
      loadingMoreChunks: false,
      viewMode: "list",
      query: "",
      statusFilter: "active",
      feeFreeOnly: false,
      paysWritersOnly: false,
      submittableOnly: false,
      recurringOnly: false,
      lineageOnly: false,
      grantCategory: "",
      grantScopeGroup: "",
      moneyCategory: "",
      moneyPlrFocus: false,
      indigenousOnly: false,
      liveJobsOnly: false,
      plrMeta: null,
      jobsRssUrl: "",
      mobileFiltersOpen: false,
      activeStreams: {
        submissions: true,
        events: true,
        workshops: true,
        "book-fairs": true
      },
      formatFilter: "",
      locationFilter: "",
      sortBy: "default",
      drawerMode: "",
      pastItemsCache: [],
      pastRendered: false,
      userToggledPast: false,
      visibleExportItems: [],
      calYear: null,
      calMonth: null,
      calDay: null,
      userPickedCalYear: false,
      undatedItemsCache: [],
      undatedRendered: false
    };

    root.classList.add("ck-root");
    root.innerHTML = "";

    // Conditional Back-to-Canuckos breadcrumb shown ONLY when navigating from Canuckos
    if (!cfg.isAggregate) {
      var cameFromCanuckos = false;
      try {
        var qs = window.location.search || "";
        if (/(?:^\?|&)from=canuckos(?:&|$)/i.test(qs)) {
          cameFromCanuckos = true;
        } else if (document.referrer && /\/canuckos(?:\.html|\/)?(?:\?|$)/i.test(document.referrer)) {
          cameFromCanuckos = true;
        }
      } catch (e) {
        cameFromCanuckos = false;
      }
      if (cameFromCanuckos && !document.querySelector(".ck-breadcrumb")) {
        var hubUrl = root.getAttribute("data-hub-url") ||
          (window.location.protocol === "file:" ? "canuckos.html" : (window.location.pathname.indexOf(".html") !== -1 ? "canuckos.html" : "/canuckos/"));
        var crumb = el("nav", "ck-breadcrumb");
        crumb.setAttribute("aria-label", "Breadcrumb");
        var backLink = el("a", "ck-breadcrumb__back", "\u2190 Back to Canuckos");
        backLink.href = hubUrl;
        crumb.appendChild(backLink);
        crumb.appendChild(el("span", "ck-breadcrumb__sep", "/"));
        crumb.appendChild(el("span", "ck-breadcrumb__cur", cfg.title));
        var postHdr = document.querySelector(".c-post-header");
        if (postHdr && postHdr.parentNode) {
          postHdr.parentNode.insertBefore(crumb, postHdr);
        } else {
          root.appendChild(crumb);
        }
      }
    }

    // 1. Prominent Exitable Email Newsletter Strip (top of widget)
    var subDismissed = false;
    try {
      subDismissed = window.sessionStorage.getItem(SUB_DISMISS_KEY) === "1";
    } catch (e) {
      subDismissed = false;
    }

    var newsletterStrip = el("div", "ck-newsletter-strip");
    if (subDismissed) {
      newsletterStrip.hidden = true;
    }
    var newsletterText = el("p", "ck-newsletter-strip__text");
    newsletterText.appendChild(document.createTextNode("Sign up for my weekly submissions and events digest, "));
    newsletterText.appendChild(el("em", "", "Canuckos"));
    newsletterStrip.appendChild(newsletterText);

    var newsletterActions = el("div", "ck-newsletter-strip__actions");
    var newsletterCta = el("a", "ck-btn ck-btn--primary ck-btn--compact ck-newsletter-strip__cta", "Subscribe by email");
    newsletterCta.href = "#/portal/signup";
    var newsletterClose = el("button", "ck-newsletter-strip__close", "\u00d7");
    newsletterClose.type = "button";
    newsletterClose.setAttribute("aria-label", "Dismiss newsletter banner");
    newsletterClose.title = "Dismiss";
    newsletterClose.addEventListener("click", function () {
      newsletterStrip.hidden = true;
      try {
        window.sessionStorage.setItem(SUB_DISMISS_KEY, "1");
      } catch (e) { }
      audit.push("newsletter_dismiss", { mode: mode });
    });
    newsletterActions.appendChild(newsletterCta);
    newsletterActions.appendChild(newsletterClose);
    newsletterStrip.appendChild(newsletterActions);
    root.appendChild(newsletterStrip);

    // 1b. Compact Public Lending Right (PLR) Strip directly above List | Cards (/money mode)
    var plrWrap = null;
    if (cfg.showPlrCard) {
      plrWrap = el("section", "ck-plr-wrap");
      plrWrap.hidden = true;
      plrWrap.setAttribute("aria-label", "Public Lending Right (PLR) program guide");
      root.appendChild(plrWrap);
    }

    // 2. Compact Top Utility Row (List | Cards | Calendar, + Add, Report a problem, Exports)
    var utilityRow = el("div", "ck-utility-row");
    var utilityLeft = el("div", "ck-utility-group");
    var utilityRight = el("div", "ck-utility-group");

    // Segmented List | Cards | Calendar view switcher (List active by default)
    var viewSwitch = el("div", "ck-view-switch");
    viewSwitch.setAttribute("role", "group");
    viewSwitch.setAttribute("aria-label", "View layout");
    var btnViewList = el("button", "ck-view-btn", "List");
    btnViewList.type = "button";
    btnViewList.setAttribute("aria-pressed", "true");
    var btnViewCards = el("button", "ck-view-btn", "Cards");
    btnViewCards.type = "button";
    btnViewCards.setAttribute("aria-pressed", "false");
    var btnViewCalendar = el("button", "ck-view-btn", "Calendar");
    btnViewCalendar.type = "button";
    btnViewCalendar.setAttribute("aria-pressed", "false");
    viewSwitch.appendChild(btnViewList);
    viewSwitch.appendChild(btnViewCards);
    if (cfg.showCalendar !== false) {
      viewSwitch.appendChild(btnViewCalendar);
    }
    utilityLeft.appendChild(viewSwitch);

    var btnAdd = el("button", "ck-btn ck-btn--compact", "+ Add a listing");
    btnAdd.type = "button";
    btnAdd.setAttribute("aria-expanded", "false");
    var btnReport = el("button", "ck-btn ck-btn--compact", "Report a problem");
    btnReport.type = "button";
    btnReport.setAttribute("aria-expanded", "false");
    utilityLeft.appendChild(btnAdd);
    utilityLeft.appendChild(btnReport);

    var btnExportCsv = el("button", "ck-btn ck-btn--compact", "Export to Excel");
    btnExportCsv.type = "button";
    var btnExportMd = el("button", "ck-btn ck-btn--compact", "Export Markdown");
    btnExportMd.type = "button";
    var btnPrint = el("button", "ck-btn ck-btn--compact", "Print / Export PDF");
    btnPrint.type = "button";
    var btnJobsRss = null;
    if (cfg.showJobsRss) {
      btnJobsRss = el("a", "ck-btn ck-btn--compact ck-rss-btn", "Subscribe to Jobs RSS");
      btnJobsRss.href = joinBase(feedBase, "money_jobs.xml");
      btnJobsRss.target = "_blank";
      btnJobsRss.rel = "noopener noreferrer";
      btnJobsRss.title = "Subscribe to Canadian Literary and Publishing Jobs RSS 2.0 feed";
      utilityRight.appendChild(btnJobsRss);
    }
    utilityRight.appendChild(btnExportCsv);
    utilityRight.appendChild(btnExportMd);
    utilityRight.appendChild(btnPrint);

    utilityRow.appendChild(utilityLeft);
    utilityRow.appendChild(utilityRight);
    root.appendChild(utilityRow);

    // 3. Collapsible Top Add / Report Drawer (directly beneath top utility bar)
    var drawerEl = el("section", "ck-drawer");
    drawerEl.hidden = true;
    drawerEl.setAttribute("aria-live", "polite");

    var drawerHead = el("div", "ck-drawer__head");
    var drawerTitleWrap = el("div");
    var drawerTitle = el("h2", "ck-drawer__title", "Add a listing");
    drawerTitle.tabIndex = -1;
    var drawerSub = el("p", "ck-drawer__sub", "Suggest a Canadian literary listing or flag an outdated link.");
    drawerTitleWrap.appendChild(drawerTitle);
    drawerTitleWrap.appendChild(drawerSub);
    var drawerCloseBtn = el("button", "ck-btn ck-btn--compact", "Close");
    drawerCloseBtn.type = "button";
    drawerHead.appendChild(drawerTitleWrap);
    drawerHead.appendChild(drawerCloseBtn);
    drawerEl.appendChild(drawerHead);

    var drawerForm = el("form");
    drawerForm.noValidate = true;
    var drawerGrid = el("div", "ck-drawer__grid");

    function makeDrawerField(labelTxt, type, name, placeholder, fullWidth) {
      var wrap = el("div", fullWidth ? "ck-field ck-drawer__full" : "ck-field");
      var fid = "ck-dr-" + mode + "-" + name + "-" + Math.floor(Math.random() * 100000);
      var lbl = el("label", "ck-label", labelTxt);
      lbl.setAttribute("for", fid);
      var inp = type === "textarea" ? el("textarea", "ck-textarea") : el("input", "ck-input");
      if (type !== "textarea") inp.type = type;
      inp.id = fid;
      inp.name = name;
      inp.placeholder = placeholder || "";
      wrap.appendChild(lbl);
      wrap.appendChild(inp);
      drawerGrid.appendChild(wrap);
      return inp;
    }

    var drName = makeDrawerField("Listing name (required)", "text", "name", "Magazine, reading, workshop, or bookfair name", false);
    var drUrl = makeDrawerField("URL or social link (required)", "url", "url", "https://...", false);
    var drLoc = makeDrawerField("City or province", "text", "location", "e.g. Montreal, QC or Online", false);
    var drDate = makeDrawerField("Date and time (if applicable)", "text", "date", "e.g. 2026-12-11, 6:00 PM - 9:00 PM EST", false);
    var drFormatWrap = el("div", "ck-field");
    var drFormatId = "ck-dr-" + mode + "-format-" + Math.floor(Math.random() * 100000);
    var drFormatLbl = el("label", "ck-label", "Format");
    drFormatLbl.setAttribute("for", drFormatId);
    var drFormat = el("select", "ck-select");
    drFormat.id = drFormatId;
    drFormat.name = "format";
    var fmtOpts = [
      ["", "Unspecified"],
      ["in-person", "In-person"],
      ["online", "Online"],
      ["hybrid", "Hybrid"]
    ];
    for (var fi = 0; fi < fmtOpts.length; fi++) {
      var fOpt = document.createElement("option");
      fOpt.value = fmtOpts[fi][0];
      fOpt.textContent = fmtOpts[fi][1];
      drFormat.appendChild(fOpt);
    }
    drFormatWrap.appendChild(drFormatLbl);
    drFormatWrap.appendChild(drFormat);
    drawerGrid.appendChild(drFormatWrap);
    var drFee = makeDrawerField("Fee or admission", "text", "fee", "e.g. Free, PWYC, $5", false);
    var drSocial = makeDrawerField("Instagram or social handle", "text", "social", "e.g. @argobookshop or https://...", false);
    var drEmail = makeDrawerField("Your email (optional)", "email", "email", "For follow-up if needed", false);
    var drNotes = makeDrawerField("Venue, readers, access details, or notes", "textarea", "notes", "Share street address, readers, mask/door notes, deadlines, or what needs correction", true);

    drawerForm.appendChild(drawerGrid);

    var drawerBtns = el("div", "ck-drawer__actions");
    var drSubmitBtn = el("button", "ck-btn ck-btn--primary ck-btn--compact", "Prepare submission");
    drSubmitBtn.type = "submit";
    var drMailBtn = el("a", "ck-btn ck-btn--primary ck-btn--compact", "Email to editor");
    drMailBtn.hidden = true;
    var drCopyBtn = el("button", "ck-btn ck-btn--compact", "Copy note for email");
    drCopyBtn.type = "button";
    drCopyBtn.hidden = true;
    drawerBtns.appendChild(drSubmitBtn);
    drawerBtns.appendChild(drMailBtn);
    drawerBtns.appendChild(drCopyBtn);
    drawerForm.appendChild(drawerBtns);

    var drStatus = el("p", "ck-drawer__status", "");
    var drPreview = el("pre", "ck-drawer__preview", "");
    drPreview.hidden = true;
    drawerForm.appendChild(drStatus);
    drawerForm.appendChild(drPreview);
    drawerEl.appendChild(drawerForm);
    root.appendChild(drawerEl);

    var lastPreparedText = "";

    function syncDrawerButtons() {
      var open = !drawerEl.hidden;
      btnAdd.setAttribute("aria-expanded", open && state.drawerMode === "add" ? "true" : "false");
      btnReport.setAttribute("aria-expanded", open && state.drawerMode === "report" ? "true" : "false");
    }

    function closeDrawer() {
      drawerEl.hidden = true;
      state.drawerMode = "";
      syncDrawerButtons();
    }

    function toggleDrawer(kind) {
      if (!drawerEl.hidden && state.drawerMode === kind) {
        closeDrawer();
        return;
      }
      state.drawerMode = kind;
      drawerEl.hidden = false;
      drStatus.textContent = "";
      drCopyBtn.hidden = true;
      drMailBtn.hidden = true;
      drPreview.hidden = true;
      drPreview.textContent = "";
      lastPreparedText = "";

      if (kind === "report") {
        drawerTitle.textContent = "Report a problem";
        drawerSub.textContent = "Flag a broken link, closed reading window, or date correction.";
        drSubmitBtn.textContent = "Prepare correction";
      } else {
        drawerTitle.textContent = "Add a listing";
        drawerSub.textContent = "Suggest a Canadian literary magazine, reading, workshop, bookfair, or funding opportunity.";
        drSubmitBtn.textContent = "Prepare submission";
      }

      detectGhostMember().then(function (m) {
        if (m.email && !drEmail.value) {
          drEmail.value = m.email;
        }
      });

      syncDrawerButtons();
      drawerTitle.focus();
      audit.push("drawer_open", { mode: mode, kind: kind });
    }

    btnAdd.addEventListener("click", function () { toggleDrawer("add"); });
    btnReport.addEventListener("click", function () { toggleDrawer("report"); });
    drawerCloseBtn.addEventListener("click", closeDrawer);

    function escToml(val) {
      return String(val || "").replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\r?\n/g, " ");
    }

    function normalizeSocialInput(raw) {
      var s = String(raw || "").trim();
      if (!s) return null;
      if (/^https?:\/\//i.test(s)) {
        var low = s.toLowerCase();
        if (low.indexOf("x.com/") !== -1 || low.indexOf("twitter.com/") !== -1) return null;
        var plat = "instagram";
        if (low.indexOf("bsky.app") !== -1) plat = "bluesky";
        else if (low.indexOf("facebook.com") !== -1) plat = "facebook";
        else if (low.indexOf("youtube.com") !== -1) plat = "youtube";
        else if (low.indexOf("mastodon") !== -1) plat = "mastodon";
        else if (low.indexOf("linkedin.com") !== -1) plat = "linkedin";
        return { platform: plat, url: s };
      }
      var handle = s.replace(/^@+/, "");
      if (!handle) return null;
      return { platform: "instagram", url: "https://www.instagram.com/" + handle + "/" };
    }

    drawerForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var nm = drName.value.trim();
      var u = drUrl.value.trim();
      if (!nm || !u) {
        drStatus.textContent = "Please include both a listing name and a URL or social link.";
        return;
      }
      var mail = drEmail.value.trim();
      if (mail) {
        try { window.localStorage.setItem("bib_canuckos_reader_email", mail); } catch (err) { }
      }
      var dtRaw = drDate.value.trim();
      var isoMatch = dtRaw.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      var isoDate = isoMatch ? isoMatch[1] : "";
      var startTime = isoDate ? dtRaw.replace(isoDate, "").replace(/^[,\s-]+/, "").trim() : dtRaw;
      var locVal = drLoc.value.trim();
      var fmtVal = drFormat.value || "";
      var feeVal = drFee.value.trim();
      var socObj = normalizeSocialInput(drSocial.value);
      var notesVal = drNotes.value.trim();

      var payload = {
        action: state.drawerMode || "add",
        directory: mode,
        name: nm,
        url: u,
        location: locVal,
        date: isoDate || dtRaw,
        start_time: startTime,
        format: fmtVal,
        fee: feeVal,
        social: socObj ? socObj.url : "",
        email: mail,
        notes: notesVal,
        submitted_utc: new Date().toISOString()
      };

      var noteLines = [
        "Request: " + (state.drawerMode === "report" ? "Correction / Problem Report" : "Add a Listing"),
        "Directory: " + cfg.title,
        "Listing name: " + nm,
        "URL: " + u
      ];
      if (locVal) noteLines.push("Location: " + locVal);
      if (dtRaw) noteLines.push("Date / window: " + dtRaw);
      if (fmtVal) noteLines.push("Format: " + fmtVal);
      if (feeVal) noteLines.push("Fee / admission: " + feeVal);
      if (socObj) noteLines.push("Social link: " + socObj.url);
      if (mail) noteLines.push("Submitted by: " + mail);
      if (notesVal) noteLines.push("Notes: " + notesVal);
      lastPreparedText = noteLines.join("\n");

      try {
        var key = "bib_canuckos_drafts_v1";
        var prev = JSON.parse(window.sessionStorage.getItem(key) || "[]");
        if (!Array.isArray(prev)) prev = [];
        prev.push(payload);
        window.sessionStorage.setItem(key, JSON.stringify(prev.slice(-25)));
      } catch (err) { }

      var contactEmail = (root.getAttribute("data-contact-email") || "").trim();
      var subj = "[Canuckos] " + (state.drawerMode === "report" ? "Correction: " : "Add listing: ") + nm;
      var mailBody = "Canuckos listing note (" + cfg.title + ")\n\n" + lastPreparedText;
      if (contactEmail) {
        drMailBtn.href = "mailto:" + encodeURIComponent(contactEmail) + "?subject=" + encodeURIComponent(subj) + "&body=" + encodeURIComponent(mailBody);
        drMailBtn.hidden = false;
        drStatus.textContent = "Ready below. Click Email to editor to open a pre-filled email draft, or Copy note for email.";
      } else {
        drMailBtn.removeAttribute("href");
        drMailBtn.hidden = true;
        drStatus.textContent = "Ready below. Click Copy note for email to paste into your email or message.";
      }
      drCopyBtn.hidden = false;
      drPreview.textContent = lastPreparedText;
      drPreview.hidden = false;
      audit.push("drawer_submit", { mode: mode, action: payload.action, name: nm });
    });

    drCopyBtn.addEventListener("click", function () {
      if (!lastPreparedText) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(lastPreparedText).then(function () {
          drStatus.textContent = "Copied note for email to clipboard.";
        }).catch(function () {
          drStatus.textContent = "Clipboard copy was blocked by the browser.";
        });
      } else {
        drStatus.textContent = "Clipboard API unavailable in this browser context.";
      }
    });

    // 3b. Public Lending Right (PLR) Strip and Expandable Details (/money mode)
    function createPlrChevronSvg() {
      var ns = "http://www.w3.org/2000/svg";
      var svg = document.createElementNS(ns, "svg");
      svg.setAttribute("class", "ck-plr-chevron");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("width", "14");
      svg.setAttribute("height", "14");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "2.2");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("aria-hidden", "true");
      var poly = document.createElementNS(ns, "polyline");
      poly.setAttribute("points", "6 9 12 15 18 9");
      svg.appendChild(poly);
      return svg;
    }

    var plrSetExpandedRef = null;

    function resolveMoneyBranch() {
      var valid = { grants: "grants", residencies: "residencies", jobs: "jobs", prizes: "prizes", plr: "plr" };
      var attr = String(root.getAttribute("data-money-branch") || "").trim().toLowerCase();
      if (valid[attr]) return valid[attr];
      try {
        var sp = new URLSearchParams(window.location.search || "");
        var q = String(sp.get("branch") || sp.get("section") || sp.get("category") || "").trim().toLowerCase();
        if (valid[q]) return valid[q];
      } catch (e) {}
      try {
        var h = String(window.location.hash || "").replace(/^#/, "").trim().toLowerCase();
        if (valid[h]) return valid[h];
      } catch (e2) {}
      return "";
    }

    if (cfg.showMoneyFilters) {
      var initBranch = resolveMoneyBranch();
      if (initBranch === "plr") {
        state.moneyPlrFocus = true;
      } else if (initBranch) {
        state.moneyCategory = initBranch;
      }
    }

    function renderPlrCard(plr) {
      if (!plrWrap || !plr) return;
      var plrDismissed = false;
      try {
        plrDismissed = !state.moneyPlrFocus && window.sessionStorage.getItem(PLR_DISMISS_KEY) === "1";
      } catch (e) {
        plrDismissed = false;
      }
      plrWrap.innerHTML = "";
      if (plrDismissed) {
        plrWrap.hidden = true;
        return;
      }
      plrWrap.hidden = false;

      var now = new Date();
      var y = now.getFullYear();
      var startM = Number(plr.window_start_month || 2);
      var startD = Number(plr.window_start_day || 15);
      var endM = Number(plr.window_end_month || 5);
      var endD = Number(plr.window_end_day || 1);
      var todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
      var winStartUtc = Date.UTC(y, startM - 1, startD);
      var winEndUtc = Date.UTC(y, endM - 1, endD);

      var statusText = "";
      var isWindowOpen = (todayUtc >= winStartUtc && todayUtc <= winEndUtc);
      var remDateIso = String(plr.next_reminder_date || "");
      if (isWindowOpen) {
        var daysLeft = Math.max(0, Math.round((winEndUtc - todayUtc) / 86400000));
        statusText = "Registration Open Now (" + daysLeft + " days left until May 1)";
      } else {
        var nextYr = todayUtc > winStartUtc ? (y + 1) : y;
        var nextStartUtc = Date.UTC(nextYr, startM - 1, startD);
        var daysUntil = Math.max(1, Math.round((nextStartUtc - todayUtc) / 86400000));
        statusText = "Opens Feb 15, " + nextYr + " (in " + daysUntil + " days)";
        remDateIso = String(nextYr) + "-02-15";
      }
      if (!remDateIso) remDateIso = String(y + 1) + "-02-15";

      var strip = el("div", "ck-plr-strip");
      var stripText = el("p", "ck-plr-strip__text");
      stripText.appendChild(el("strong", "", "Public Lending Right (PLR): "));
      stripText.appendChild(document.createTextNode(
        plr.summary || "Annual federal payments to Canadian writers, translators, illustrators, photographers, narrators, and editors with original written work whose books are held in Canadian public libraries."
      ));
      strip.appendChild(stripText);

      var stripActions = el("div", "ck-plr-strip__actions");
      var expandBtn = el("button", "ck-btn ck-btn--compact ck-plr-strip__toggle");
      expandBtn.type = "button";
      expandBtn.setAttribute("aria-expanded", "false");
      var expandLabel = el("span", "", "Click to expand details");
      expandBtn.appendChild(expandLabel);
      expandBtn.appendChild(createPlrChevronSvg());

      function dismissPlr() {
        plrWrap.hidden = true;
        try {
          window.sessionStorage.setItem(PLR_DISMISS_KEY, "1");
        } catch (e) { }
        audit.push("plr_dismiss", { mode: mode });
      }

      var stripClose = el("button", "ck-newsletter-strip__close ck-plr-strip__close", "\u00d7");
      stripClose.type = "button";
      stripClose.setAttribute("aria-label", "Dismiss Public Lending Right notice");
      stripClose.title = "Dismiss";
      stripClose.addEventListener("click", dismissPlr);

      stripActions.appendChild(expandBtn);
      stripActions.appendChild(stripClose);
      strip.appendChild(stripActions);

      var panel = el("div", "ck-plr-panel");
      var panelId = "ck-plr-panel-" + mode;
      panel.id = panelId;
      panel.hidden = true;
      expandBtn.setAttribute("aria-controls", panelId);

      var isOfficialVerified = false;
      var verDateStr = String(plr.facts_verified_date || plr.last_verified || "").trim();
      var maxAgeDays = Number(plr.max_verified_age_days || 14);
      if (plr.official_verified === true && plr.facts_verified === true && verDateStr) {
        var verParsed = parseIsoDate(verDateStr);
        if (verParsed) {
          var ageDays = Math.round((todayUtc - verParsed.utcMs) / 86400000);
          if (ageDays >= -1 && ageDays <= maxAgeDays) {
            isOfficialVerified = true;
          }
        }
      }

      var panelHead = el("div", "ck-plr-panel__head");
      var headLeft = el("div", "ck-plr-panel__head-main");
      headLeft.appendChild(el("h2", "ck-plr-card__title", plr.title || "Public Lending Right (PLR) Program"));
      var sumBadges = el("div", "ck-plr-card__badges");
      if (isOfficialVerified) {
        sumBadges.appendChild(el("span", isWindowOpen ? "ck-badge ck-badge--open" : "ck-badge", statusText));
        sumBadges.appendChild(el("span", "ck-badge", plr.cost_label || "$0 - Free to register"));
        if (plr.min_payment_cad) {
          sumBadges.appendChild(el("span", "ck-badge", plr.min_payment_cad + " minimum payout"));
        }
        sumBadges.appendChild(el("span", "ck-badge ck-badge--open", "Facts verified " + verDateStr));
      } else {
        sumBadges.appendChild(el("span", "ck-badge", plr.cost_label || "$0 - Free to register"));
        sumBadges.appendChild(el("span", "ck-badge ck-badge--urgent", "Confirm current rules on publiclendingright.ca"));
      }
      headLeft.appendChild(sumBadges);
      panelHead.appendChild(headLeft);

      var headRight = el("div", "ck-plr-panel__head-actions");
      var collapseBtn = el("button", "ck-btn ck-btn--compact ck-plr-collapse-btn");
      collapseBtn.type = "button";
      collapseBtn.setAttribute("aria-expanded", "true");
      collapseBtn.setAttribute("aria-controls", panelId);
      collapseBtn.appendChild(createPlrChevronSvg());
      collapseBtn.appendChild(el("span", "", "Collapse"));
      headRight.appendChild(collapseBtn);

      var panelClose = el("button", "ck-newsletter-strip__close ck-plr-strip__close", "\u00d7");
      panelClose.type = "button";
      panelClose.setAttribute("aria-label", "Dismiss Public Lending Right notice");
      panelClose.title = "Dismiss";
      panelClose.addEventListener("click", dismissPlr);
      headRight.appendChild(panelClose);
      panelHead.appendChild(headRight);
      panel.appendChild(panelHead);

      var body = el("div", "ck-plr-card__body");
      var unverifiedOverview = "Administered by the PLR Commission (Canada Council for the Arts). Confirm current registration dates, hit rate, maximum payout, and eligibility rules directly on publiclendingright.ca.";
      var overviewText = isOfficialVerified
        ? (plr.overview || unverifiedOverview)
        : unverifiedOverview;
      body.appendChild(el("p", "ck-plr-card__desc", overviewText));

      if (isOfficialVerified && Array.isArray(plr.eligibility_checklist) && plr.eligibility_checklist.length > 0) {
        var chkTitle = el("p", "ck-plr-card__check-head", "Official PLR Eligibility Summary (verified " + verDateStr + ")");
        body.appendChild(chkTitle);
        var ul = el("ul", "ck-plr-card__checklist");
        for (var ci = 0; ci < plr.eligibility_checklist.length; ci++) {
          ul.appendChild(el("li", "", plr.eligibility_checklist[ci]));
        }
        body.appendChild(ul);
      } else {
        var unvTitle = el("p", "ck-plr-card__check-head", "PLR Eligibility Summary (unverified - check publiclendingright.ca for updates)");
        body.appendChild(unvTitle);
        body.appendChild(el("p", "ck-plr-card__desc", "Automated fact verification against publiclendingright.ca is pending or expired, so specific thresholds, rates, and eligibility bullets are withheld here. Check publiclendingright.ca directly for current rules."));
      }

      var eligHref = isHumanHtmlUrl(plr.eligibility_url) ? plr.eligibility_url : "https://publiclendingright.ca/eligibility";
      var mainHref = isHumanHtmlUrl(plr.url) ? plr.url : "https://publiclendingright.ca/";
      var plrReminderItem = {
        id: "plr-reminder-" + remDateIso,
        name: "Public Lending Right (PLR) Registration Opens - publiclendingright.ca",
        start_date: remDateIso,
        end_date: remDateIso,
        dates: "Annual registration period: February 15 to May 1",
        location: "Canada (Online at publiclendingright.ca)",
        call_url: mainHref,
        main_url: mainHref,
        notes: "Register eligible Canadian print books, e-books, or commercial human-narrated audiobooks published in the last 5 years with PLR between February 15 and May 1 (max 20 new titles/year; free to register)."
      };

      var actions = el("div", "ck-plr-card__actions");
      var siteBtn = el("a", "ck-btn ck-btn--primary ck-btn--compact", "Visit publiclendingright.ca");
      siteBtn.href = mainHref;
      siteBtn.target = "_blank";
      siteBtn.rel = "noopener noreferrer";
      siteBtn.appendChild(createExternalLinkIconSvg());
      siteBtn.addEventListener("click", function () {
        audit.push("outbound_click", { mode: mode, id: "plr-portal", name: "Public Lending Right" });
      });
      actions.appendChild(siteBtn);

      var eligBtn = el("a", "ck-btn ck-btn--compact", isOfficialVerified ? "Official eligibility criteria" : "Check current eligibility criteria");
      eligBtn.href = eligHref;
      eligBtn.target = "_blank";
      eligBtn.rel = "noopener noreferrer";
      eligBtn.appendChild(createExternalLinkIconSvg());
      actions.appendChild(eligBtn);

      var gcalPlrUrl = buildGoogleCalendarUrl(plrReminderItem);
      if (gcalPlrUrl) {
        var gcalPlrBtn = el("a", "ck-btn ck-btn--compact");
        gcalPlrBtn.href = gcalPlrUrl;
        gcalPlrBtn.target = "_blank";
        gcalPlrBtn.rel = "noopener noreferrer";
        gcalPlrBtn.appendChild(createCalendarIconSvg());
        gcalPlrBtn.appendChild(el("span", "", "Add Feb 15 Reminder (Google Calendar)"));
        gcalPlrBtn.addEventListener("click", function () {
          audit.push("plr_reminder_gcal", { mode: mode, date: remDateIso });
        });
        actions.appendChild(gcalPlrBtn);
      }

      var icsPlrBtn = el("button", "ck-btn ck-btn--compact");
      icsPlrBtn.type = "button";
      icsPlrBtn.appendChild(createCalendarIconSvg());
      icsPlrBtn.appendChild(el("span", "", "Download Reminder (.ics)"));
      icsPlrBtn.addEventListener("click", function () {
        downloadIcs(plrReminderItem);
        audit.push("plr_reminder_ics", { mode: mode, date: remDateIso });
      });
      actions.appendChild(icsPlrBtn);

      body.appendChild(actions);
      panel.appendChild(body);

      function setExpanded(nextOpen) {
        var open = Boolean(nextOpen);
        strip.hidden = open;
        panel.hidden = !open;
        expandBtn.setAttribute("aria-expanded", open ? "true" : "false");
        collapseBtn.setAttribute("aria-expanded", open ? "true" : "false");
        audit.push("plr_toggle", { mode: mode, expanded: open });
      }

      expandBtn.addEventListener("click", function () {
        setExpanded(true);
        collapseBtn.focus();
      });
      collapseBtn.addEventListener("click", function () {
        setExpanded(false);
        expandBtn.focus();
      });

      plrSetExpandedRef = function (open, scrollInto) {
        if (open) {
          plrWrap.hidden = false;
          try { window.sessionStorage.removeItem(PLR_DISMISS_KEY); } catch (e) {}
        }
        setExpanded(open);
        if (scrollInto && plrWrap && typeof plrWrap.scrollIntoView === "function") {
          try { plrWrap.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
        }
      };

      plrWrap.appendChild(strip);
      plrWrap.appendChild(panel);
      if (state.moneyPlrFocus) {
        setExpanded(true);
      }
    }

    // 4. Search and Filter Toolbar (with Collapsible Mobile Filter Drawer on <= 768px)
    var toolbar = el("div", "ck-toolbar");
    var controlsGrid = el("div", "ck-controls-grid");

    var searchRow = el("div", "ck-search-mobile-row");
    var searchField = el("div", "ck-field ck-field--search");
    var searchId = "ck-search-" + mode + "-" + Math.floor(Math.random() * 100000);
    var searchLabel = el("label", "ck-label", "Search");
    searchLabel.setAttribute("for", searchId);
    var searchInput = el("input", "ck-input");
    searchInput.type = "search";
    searchInput.id = searchId;
    searchInput.placeholder = cfg.searchPlaceholder;
    searchInput.autocomplete = "off";
    searchField.appendChild(searchLabel);
    searchField.appendChild(searchInput);
    searchRow.appendChild(searchField);

    var mobileFilterBtn = el("button", "ck-btn ck-btn--compact ck-mobile-filter-toggle", "Filters");
    mobileFilterBtn.type = "button";
    mobileFilterBtn.setAttribute("aria-expanded", "false");
    mobileFilterBtn.addEventListener("click", function () {
      state.mobileFiltersOpen = !state.mobileFiltersOpen;
      toolbar.classList.toggle("is-filters-open", state.mobileFiltersOpen);
      mobileFilterBtn.setAttribute("aria-expanded", state.mobileFiltersOpen ? "true" : "false");
      audit.push("mobile_filters_toggle", { mode: mode, open: state.mobileFiltersOpen });
    });
    searchRow.appendChild(mobileFilterBtn);
    controlsGrid.appendChild(searchRow);

    var secondarySelects = el("div", "ck-secondary-selects ck-mobile-collapsible");

    var locField = el("div", "ck-field");
    var locId = "ck-loc-" + mode + "-" + Math.floor(Math.random() * 100000);
    var locLabel = el("label", "ck-label", "City or Province");
    locLabel.setAttribute("for", locId);
    var locSelect = el("select", "ck-select");
    locSelect.id = locId;
    locSelect.appendChild(new Option("All of Canada", ""));
    locField.appendChild(locLabel);
    locField.appendChild(locSelect);
    secondarySelects.appendChild(locField);

    var formatSelect = null;
    if (cfg.showFormat) {
      var fmtField = el("div", "ck-field");
      var fmtId = "ck-fmt-" + mode + "-" + Math.floor(Math.random() * 100000);
      var fmtLabel = el("label", "ck-label", "Format");
      fmtLabel.setAttribute("for", fmtId);
      formatSelect = el("select", "ck-select");
      formatSelect.id = fmtId;
      formatSelect.appendChild(new Option("All formats", ""));
      formatSelect.appendChild(new Option("In-Person", "in-person"));
      formatSelect.appendChild(new Option("Online", "online"));
      formatSelect.appendChild(new Option("Hybrid", "hybrid"));
      fmtField.appendChild(fmtLabel);
      fmtField.appendChild(formatSelect);
      secondarySelects.appendChild(fmtField);
    }

    var sortField = el("div", "ck-field");
    var sortId = "ck-sort-" + mode + "-" + Math.floor(Math.random() * 100000);
    var sortLabel = el("label", "ck-label", "Sort");
    sortLabel.setAttribute("for", sortId);
    var sortSelect = el("select", "ck-select");
    sortSelect.id = sortId;
    sortSelect.appendChild(new Option("Upcoming or Soonest", "default"));
    if (cfg.showPaysWriters) {
      sortSelect.appendChild(new Option("Paid acceptances first", "paid_first"));
    }
    sortSelect.appendChild(new Option("Name A to Z", "name_asc"));
    sortSelect.appendChild(new Option("Name Z to A", "name_desc"));
    sortSelect.appendChild(new Option("Location A to Z", "loc_asc"));
    sortSelect.appendChild(new Option("Recently Verified", "verified_desc"));
    sortField.appendChild(sortLabel);
    sortField.appendChild(sortSelect);
    secondarySelects.appendChild(sortField);

    controlsGrid.appendChild(secondarySelects);
    toolbar.appendChild(controlsGrid);

    // Facet filter pills (zero-count pills auto-hidden)
    // On Aggregate hub, put the 4 stream combiner pills in their own dedicated row ABOVE status pills
    var streamPillsRow = null;
    if (cfg.isAggregate) {
      streamPillsRow = el("div", "ck-pills-row ck-pills-row--streams ck-pills-row--scroll");
      streamPillsRow.setAttribute("role", "group");
      streamPillsRow.setAttribute("aria-label", "Canuckos directory streams");
    }

    var moneyCatPillsRow = null;
    var moneyCatButtons = {};
    if (cfg.showMoneyFilters) {
      moneyCatPillsRow = el("div", "ck-pills-row ck-pills-row--money-cats ck-pills-row--scroll");
      moneyCatPillsRow.setAttribute("role", "group");
      moneyCatPillsRow.setAttribute("aria-label", "Money categories");
      var moneyCatSpecs = [
        { key: "", label: "All" },
        { key: "grants", label: "Grants" },
        { key: "residencies", label: "Residencies" },
        { key: "jobs", label: "Jobs" },
        { key: "prizes", label: "Contests and Awards" }
      ];
      for (var mIdx = 0; mIdx < moneyCatSpecs.length; mIdx++) {
        (function (spec) {
          var btn = el("button", "ck-pill");
          btn.type = "button";
          btn.setAttribute("aria-pressed", spec.key === "" ? "true" : "false");
          btn.appendChild(el("span", "", spec.label));
          var cnt = el("span", "ck-pill__count", "");
          btn.appendChild(cnt);
          btn.addEventListener("click", function () {
            state.moneyCategory = spec.key;
            if (spec.key !== "jobs" && spec.key !== "") {
              state.liveJobsOnly = false;
            }
            state.userToggledPast = false;
            syncPills();
            renderList();
            audit.push("filter_change", { mode: mode, facet: "money_category", value: spec.key || "all" });
          });
          moneyCatButtons[spec.key || "all"] = { btn: btn, countEl: cnt };
          moneyCatPillsRow.appendChild(btn);
        })(moneyCatSpecs[mIdx]);
      }
      var plrJumpBtn = el("button", "ck-pill");
      plrJumpBtn.type = "button";
      plrJumpBtn.setAttribute("aria-pressed", state.moneyPlrFocus ? "true" : "false");
      plrJumpBtn.appendChild(el("span", "", "Public Lending Right"));
      plrJumpBtn.addEventListener("click", function () {
        state.moneyPlrFocus = !state.moneyPlrFocus;
        plrJumpBtn.setAttribute("aria-pressed", state.moneyPlrFocus ? "true" : "false");
        if (typeof plrSetExpandedRef === "function") {
          plrSetExpandedRef(state.moneyPlrFocus, state.moneyPlrFocus);
        }
        audit.push("filter_change", { mode: mode, facet: "money_category", value: "plr" });
      });
      moneyCatPillsRow.appendChild(plrJumpBtn);
    }

    var pillsRow = el("div", "ck-pills-row ck-pills-row--scroll");
    pillsRow.setAttribute("role", "group");
    pillsRow.setAttribute("aria-label", "Directory quick filters");

    var attrPillsRow = null;
    if (!cfg.isAggregate) {
      attrPillsRow = el("div", "ck-pills-row ck-pills-row--attrs ck-pills-row--scroll");
      attrPillsRow.setAttribute("role", "group");
      attrPillsRow.setAttribute("aria-label", "Additional directory filters");
    }

    var statusButtons = {};
    if (!cfg.showMoneyFilters) {
      var statusSpecs = [
        { key: "active", label: cfg.activeLabel || "Open and Ongoing" },
        { key: "open", label: cfg.openLabel },
        { key: "ongoing", label: cfg.ongoingLabel },
        { key: "past", label: cfg.pastLabel }
      ];
      for (var sIdx = 0; sIdx < statusSpecs.length; sIdx++) {
        (function (spec) {
          var btn = el("button", "ck-pill");
          btn.type = "button";
          btn.setAttribute("aria-pressed", spec.key === "active" ? "true" : "false");
          btn.appendChild(el("span", "", spec.label));
          var cnt = el("span", "ck-pill__count", "");
          btn.appendChild(cnt);
          btn.addEventListener("click", function () {
            state.statusFilter = spec.key;
            state.userToggledPast = false;
            state.userPickedCalYear = false;
            state.calMonth = null;
            state.calDay = null;
            syncPills();
            renderList();
            audit.push("filter_change", { mode: mode, facet: "status", value: spec.key });
          });
          statusButtons[spec.key] = { btn: btn, countEl: cnt };
          pillsRow.appendChild(btn);
        })(statusSpecs[sIdx]);
      }
    }

    var toggleButtons = {};
    var attrToggleKeys = [];
    function addTogglePill(key, label, getter, setter, targetRow) {
      var btn = el("button", "ck-pill");
      btn.type = "button";
      btn.setAttribute("aria-pressed", "false");
      btn.appendChild(el("span", "", label));
      var cnt = el("span", "ck-pill__count", "");
      btn.appendChild(cnt);
      btn.addEventListener("click", function () {
        var next = !getter();
        setter(next);
        state.userToggledPast = false;
        state.userPickedCalYear = false;
        state.calMonth = null;
        state.calDay = null;
        syncPills();
        renderList();
        audit.push("filter_change", { mode: mode, facet: key, value: next });
      });
      toggleButtons[key] = { btn: btn, countEl: cnt, getter: getter };
      var destRow = targetRow || attrPillsRow || pillsRow;
      if (attrPillsRow && destRow === attrPillsRow) {
        attrToggleKeys.push(key);
      }
      destRow.appendChild(btn);
    }

    addTogglePill("fee_free", cfg.showMoneyFilters ? "No-Fee Only" : "Fee-Free", function () { return state.feeFreeOnly; }, function (v) { state.feeFreeOnly = v; });

    if (cfg.showMoneyFilters) {
      addTogglePill("indigenous", "Indigenous", function () { return state.indigenousOnly; }, function (v) { state.indigenousOnly = v; });
      addTogglePill("live_jobs", "Live Jobs Only", function () { return state.liveJobsOnly; }, function (v) {
        state.liveJobsOnly = v;
        if (v) state.moneyCategory = "jobs";
      });
    }
    if (cfg.showPaysWriters && !cfg.isAggregate) {
      addTogglePill("pays_writers", "Paid acceptances", function () { return state.paysWritersOnly; }, function (v) { state.paysWritersOnly = v; });
      if (toggleButtons.pays_writers) {
        toggleButtons.pays_writers.btn.title = "Show only calls with verified paid acceptances";
      }
    }
    if (cfg.showSubmittable) {
      addTogglePill("submittable", "Submittable", function () { return state.submittableOnly; }, function (v) { state.submittableOnly = v; });
    }
    if (cfg.showFormat) {
      addTogglePill("online_quick", "Online", function () { return state.formatFilter === "online"; }, function (v) {
        state.formatFilter = v ? "online" : "";
        if (formatSelect) formatSelect.value = state.formatFilter;
      });
      addTogglePill("inperson_quick", "In-Person", function () { return state.formatFilter === "in-person"; }, function (v) {
        state.formatFilter = v ? "in-person" : "";
        if (formatSelect) formatSelect.value = state.formatFilter;
      });
    }
    if (cfg.showRecurring) {
      addTogglePill("recurring", "Recurring Series", function () { return state.recurringOnly; }, function (v) { state.recurringOnly = v; });
    }
    if (cfg.showLineage) {
      addTogglePill("lineage", "With Past Dates", function () { return state.lineageOnly; }, function (v) { state.lineageOnly = v; });
    }
    if (cfg.showGrantFilters) {
      addTogglePill("grant_only", "Grants", function () { return state.grantCategory === "grant"; }, function (v) { state.grantCategory = v ? "grant" : ""; }, pillsRow);
      addTogglePill("residency_only", "Residencies", function () { return state.grantCategory === "residency"; }, function (v) { state.grantCategory = v ? "residency" : ""; }, pillsRow);
      addTogglePill("scope_federal", "Federal and National", function () { return state.grantScopeGroup === "federal"; }, function (v) { state.grantScopeGroup = v ? "federal" : ""; }, attrPillsRow);
      addTogglePill("scope_provincial", "Provincial and Territorial", function () { return state.grantScopeGroup === "provincial"; }, function (v) { state.grantScopeGroup = v ? "provincial" : ""; }, attrPillsRow);
      addTogglePill("scope_municipal", "Municipal", function () { return state.grantScopeGroup === "municipal"; }, function (v) { state.grantScopeGroup = v ? "municipal" : ""; }, attrPillsRow);
      addTogglePill("scope_wir", "Writer-in-Residence", function () { return state.grantScopeGroup === "wir"; }, function (v) { state.grantScopeGroup = v ? "wir" : ""; }, attrPillsRow);
    }

    var aggDrillLink = null;
    if (cfg.isAggregate) {
      var aggStreamSpecs = [
        { key: "submissions", label: "Submissions", href: (root.getAttribute("data-page-submissions") || "submissions.html") + "?from=canuckos" },
        { key: "events", label: "Events", href: (root.getAttribute("data-page-events") || "events.html") + "?from=canuckos" },
        { key: "workshops", label: "Workshops", href: (root.getAttribute("data-page-workshops") || "workshops.html") + "?from=canuckos" },
        { key: "book-fairs", label: "Bookfairs", href: (root.getAttribute("data-page-book-fairs") || "book_fairs.html") + "?from=canuckos" }
      ];
      for (var aIdx = 0; aIdx < aggStreamSpecs.length; aIdx++) {
        (function (sp) {
          addTogglePill("stream_" + sp.key, sp.label,
            function () { return Boolean(state.activeStreams[sp.key]); },
            function (v) {
              state.activeStreams[sp.key] = v;
              var anyOn = state.activeStreams.submissions || state.activeStreams.events || state.activeStreams.workshops || state.activeStreams["book-fairs"];
              if (!anyOn) {
                state.activeStreams.submissions = true;
                state.activeStreams.events = true;
                state.activeStreams.workshops = true;
                state.activeStreams["book-fairs"] = true;
              }
            },
            streamPillsRow
          );
        })(aggStreamSpecs[aIdx]);
      }
      if (cfg.showPaysWriters) {
        addTogglePill(
          "pays_writers",
          "Paid acceptances",
          function () { return state.paysWritersOnly; },
          function (v) {
            state.paysWritersOnly = v;
            if (v) {
              state.activeStreams.submissions = true;
            }
          },
          streamPillsRow
        );
        if (toggleButtons.pays_writers) {
          toggleButtons.pays_writers.btn.title = "Show only listings with verified paid acceptances";
        }
      }
      aggDrillLink = el("a", "ck-drilldown-link", "");
      aggDrillLink.hidden = true;
      streamPillsRow.appendChild(aggDrillLink);
    }

    var resetBtn = el("button", "ck-btn ck-btn--compact", "Reset");
    resetBtn.type = "button";
    resetBtn.addEventListener("click", function () {
      state.query = "";
      state.statusFilter = "active";
      state.feeFreeOnly = false;
      state.paysWritersOnly = false;
      state.submittableOnly = false;
      state.recurringOnly = false;
      state.lineageOnly = false;
      state.grantCategory = "";
      state.grantScopeGroup = "";
      state.moneyCategory = "";
      state.moneyPlrFocus = false;
      state.indigenousOnly = false;
      state.liveJobsOnly = false;
      state.activeStreams.submissions = true;
      state.activeStreams.events = true;
      state.activeStreams.workshops = true;
      state.activeStreams["book-fairs"] = true;
      state.formatFilter = "";
      state.locationFilter = "";
      state.sortBy = "default";
      state.userToggledPast = false;
      state.userPickedCalYear = false;
      state.calMonth = null;
      state.calDay = null;
      searchInput.value = "";
      locSelect.value = "";
      if (formatSelect) formatSelect.value = "";
      sortSelect.value = "default";
      syncPills();
      renderList();
      audit.push("filter_change", { mode: mode, facet: "reset" });
    });

    if (cfg.showMoneyFilters && moneyCatPillsRow) {
      toolbar.appendChild(moneyCatPillsRow);
      if (attrPillsRow) {
        attrPillsRow.classList.add("ck-mobile-collapsible");
        attrPillsRow.appendChild(resetBtn);
        toolbar.appendChild(attrPillsRow);
      } else {
        moneyCatPillsRow.appendChild(resetBtn);
      }
    } else if (cfg.isAggregate && streamPillsRow) {
      streamPillsRow.appendChild(resetBtn);
      toolbar.appendChild(streamPillsRow);
      pillsRow.classList.add("ck-mobile-collapsible");
      toolbar.appendChild(pillsRow);
    } else if (attrPillsRow) {
      attrPillsRow.classList.add("ck-mobile-collapsible");
      attrPillsRow.appendChild(resetBtn);
      toolbar.appendChild(pillsRow);
      toolbar.appendChild(attrPillsRow);
    } else {
      pillsRow.classList.add("ck-mobile-collapsible");
      pillsRow.appendChild(resetBtn);
      toolbar.appendChild(pillsRow);
    }
    root.appendChild(toolbar);

    // 5. Summary and Timestamp Bar
    var summaryBar = el("div", "ck-summary-bar");
    var summaryCount = el("span", "ck-summary-count", "Loading directory...");
    var summaryMeta = el("span", "ck-summary-meta", "");
    summaryBar.appendChild(summaryCount);
    summaryBar.appendChild(summaryMeta);
    root.appendChild(summaryBar);

    // 6. Calendar 12-Month View Container (shown when viewMode === "calendar")
    var calendarEl = el("section", "ck-calendar-view");
    calendarEl.hidden = true;
    calendarEl.setAttribute("aria-label", "Yearly calendar view");
    root.appendChild(calendarEl);

    // 7. Primary Live List + Empty State + Collapsed Past Fold
    var listEl = el("ol", "ck-list ck-list--list");
    root.appendChild(listEl);

    var emptyEl = el("div", "ck-empty", "No directory listings match the current filters.");
    emptyEl.hidden = true;
    root.appendChild(emptyEl);

    var pastFold = el("details", "ck-past-fold");
    pastFold.hidden = true;
    var pastSummary = el("summary", "ck-past-fold__summary", "Past and closed listings (0)");
    var pastBody = el("div", "ck-past-fold__body");
    var pastListEl = el("ol", "ck-list ck-list--list");
    pastBody.appendChild(pastListEl);
    pastFold.appendChild(pastSummary);
    pastFold.appendChild(pastBody);
    root.appendChild(pastFold);

    pastFold.addEventListener("toggle", function () {
      if (pastFold.open && !state.pastRendered && state.pastItemsCache.length > 0) {
        populateListNode(pastListEl, state.pastItemsCache);
        state.pastRendered = true;
      }
      state.userToggledPast = true;
    });

    var footerNote = el("p", "ck-footer-note", "All listings link directly to organizer websites.");
    root.appendChild(footerNote);

    // View mode switching (List | Cards | Calendar)
    function applyViewMode(nextMode) {
      var prevMode = state.viewMode;
      if (nextMode === "cards") {
        state.viewMode = "cards";
      } else if (nextMode === "calendar") {
        state.viewMode = "calendar";
      } else {
        state.viewMode = "list";
      }
      btnViewList.setAttribute("aria-pressed", state.viewMode === "list" ? "true" : "false");
      btnViewCards.setAttribute("aria-pressed", state.viewMode === "cards" ? "true" : "false");
      btnViewCalendar.setAttribute("aria-pressed", state.viewMode === "calendar" ? "true" : "false");

      if (state.viewMode !== "calendar") {
        var cls = state.viewMode === "cards" ? "ck-list ck-list--cards" : "ck-list ck-list--list";
        listEl.className = cls;
        pastListEl.className = cls;
      } else if (prevMode !== "calendar") {
        state.userPickedCalYear = false;
      }

      if (prevMode !== state.viewMode && (prevMode === "calendar" || state.viewMode === "calendar")) {
        renderList();
      }
      audit.push("view_mode", { mode: mode, viewMode: state.viewMode });
    }

    btnViewList.addEventListener("click", function () { applyViewMode("list"); });
    btnViewCards.addEventListener("click", function () { applyViewMode("cards"); });
    btnViewCalendar.addEventListener("click", function () { applyViewMode("calendar"); });

    // Export actions
    btnExportCsv.addEventListener("click", function () {
      var rowsToExport = state.visibleExportItems;
      var csv = buildCsvExport(rowsToExport);
      var stamp = state.today || new Date().toISOString().slice(0, 10);
      triggerBlobDownload(csv, "text/csv;charset=utf-8", "bibelotages-" + mode + "-" + stamp + ".csv");
      audit.push("export_csv", { mode: mode, count: rowsToExport.length });
    });

    btnExportMd.addEventListener("click", function () {
      var rowsToExport = state.visibleExportItems;
      var updatedLabel = formatTorontoTimestamp(state.generatedUtc, state.today);
      var md = buildMarkdownExport(cfg.title, updatedLabel, rowsToExport);
      var stamp = state.today || new Date().toISOString().slice(0, 10);
      triggerBlobDownload(md, "text/markdown;charset=utf-8", "bibelotages-" + mode + "-" + stamp + ".md");
      audit.push("export_md", { mode: mode, count: rowsToExport.length });
    });

    btnPrint.addEventListener("click", function () {
      audit.push("print", { mode: mode });
      window.print();
    });

    // Input wiring
    var searchDebounce = 0;
    searchInput.addEventListener("input", function () {
      state.query = searchInput.value || "";
      state.userToggledPast = false;
      state.userPickedCalYear = false;
      state.calMonth = null;
      state.calDay = null;
      renderList();
      window.clearTimeout(searchDebounce);
      searchDebounce = window.setTimeout(function () {
        if (state.query.trim()) {
          var parts = getPartitionedItems();
          var totalResults = parts.live.length + parts.past.length;
          audit.push("search", {
            mode: mode,
            query: state.query.trim().slice(0, 80),
            result_count: totalResults,
            live_count: parts.live.length,
            zero_results: totalResults === 0,
            status_filter: state.statusFilter,
            location_filter: state.locationFilter,
            view_mode: state.viewMode
          });
        }
      }, 400);
    });

    locSelect.addEventListener("change", function () {
      state.locationFilter = locSelect.value || "";
      state.userToggledPast = false;
      state.userPickedCalYear = false;
      state.calMonth = null;
      state.calDay = null;
      syncPills();
      renderList();
      audit.push("filter_change", { mode: mode, facet: "location", value: state.locationFilter });
    });

    if (formatSelect) {
      formatSelect.addEventListener("change", function () {
        state.formatFilter = formatSelect.value || "";
        state.userToggledPast = false;
        state.userPickedCalYear = false;
        state.calMonth = null;
        state.calDay = null;
        syncPills();
        renderList();
        audit.push("filter_change", { mode: mode, facet: "format", value: state.formatFilter });
      });
    }

    sortSelect.addEventListener("change", function () {
      state.sortBy = sortSelect.value || "default";
      syncPills();
      renderList();
      audit.push("sort_change", { mode: mode, sort: state.sortBy });
    });

    function countActiveSecondaryFilters() {
      var n = 0;
      if (state.locationFilter) n++;
      if (state.formatFilter) n++;
      if (state.sortBy && state.sortBy !== "default") n++;
      if (state.feeFreeOnly) n++;
      if (state.paysWritersOnly) n++;
      if (state.submittableOnly) n++;
      if (state.recurringOnly) n++;
      if (state.lineageOnly) n++;
      if (state.grantCategory) n++;
      if (state.grantScopeGroup) n++;
      if (state.indigenousOnly) n++;
      if (state.liveJobsOnly) n++;
      if (!cfg.showMoneyFilters && state.statusFilter && state.statusFilter !== "active") n++;
      return n;
    }

    function syncPills() {
      var sKeys = Object.keys(statusButtons);
      for (var i = 0; i < sKeys.length; i++) {
        var sk = sKeys[i];
        statusButtons[sk].btn.setAttribute("aria-pressed", state.statusFilter === sk ? "true" : "false");
      }
      var mKeys = Object.keys(moneyCatButtons);
      for (var mi = 0; mi < mKeys.length; mi++) {
        var mk = mKeys[mi];
        var expected = mk === "all" ? "" : mk;
        moneyCatButtons[mk].btn.setAttribute("aria-pressed", state.moneyCategory === expected ? "true" : "false");
      }
      var tKeys = Object.keys(toggleButtons);
      for (var j = 0; j < tKeys.length; j++) {
        var tk = tKeys[j];
        toggleButtons[tk].btn.setAttribute("aria-pressed", toggleButtons[tk].getter() ? "true" : "false");
      }
      if (mobileFilterBtn) {
        var activeCnt = countActiveSecondaryFilters();
        mobileFilterBtn.textContent = activeCnt > 0 ? ("Filters (" + activeCnt + ")") : "Filters";
      }
      if (aggDrillLink) {
        var onSpecs = [];
        for (var a = 0; a < aggStreamSpecs.length; a++) {
          if (state.activeStreams[aggStreamSpecs[a].key]) onSpecs.push(aggStreamSpecs[a]);
        }
        if (onSpecs.length === 1) {
          aggDrillLink.href = onSpecs[0].href;
          aggDrillLink.textContent = "Open full " + onSpecs[0].label + " directory \u2192";
          aggDrillLink.hidden = false;
        } else {
          aggDrillLink.hidden = true;
        }
      }
    }

    function populateLocationSelect(facets) {
      if (!facets) return;
      var current = locSelect.value;
      locSelect.innerHTML = "";
      locSelect.appendChild(new Option("All of Canada", ""));

      if (Array.isArray(facets.provinces) && facets.provinces.length > 0) {
        var provGroup = document.createElement("optgroup");
        provGroup.label = "Provinces and Regions";
        for (var i = 0; i < facets.provinces.length; i++) {
          var p = facets.provinces[i];
          provGroup.appendChild(new Option(p, "prov:" + p));
        }
        locSelect.appendChild(provGroup);
      }
      if (Array.isArray(facets.cities) && facets.cities.length > 0) {
        var cityGroup = document.createElement("optgroup");
        cityGroup.label = "Cities";
        for (var j = 0; j < facets.cities.length; j++) {
          var c = facets.cities[j];
          cityGroup.appendChild(new Option(c, "city:" + c));
        }
        locSelect.appendChild(cityGroup);
      }
      locSelect.value = current;
    }

    function setPillCount(entry, countNum, alwaysShow) {
      if (!entry) return;
      var n = Number(countNum || 0);
      entry.countEl.textContent = "(" + n + ")";
      entry.btn.hidden = (!alwaysShow && n <= 0);
    }

    var IS_LOCAL_EDITORIAL = (function () {
      try {
        return window.location.protocol === "file:" || /(?:^\?|&)editorial=1(?:&|$)/i.test(window.location.search || "");
      } catch (e) {
        return false;
      }
    })();

    // Exact Ubud native Evil Icons (50x50) + Ubud Mastodon + Bluesky SVG paths
    var UBUD_SOCIAL_SVGS = {
      instagram: {
        label: "Instagram",
        viewBox: "0 0 50 50",
        paths: [
          "M25 12c-3.53 0-3.973.015-5.36.078-1.384.063-2.329.283-3.156.604a6.372 6.372 0 0 0-2.302 1.5 6.372 6.372 0 0 0-1.5 2.303c-.321.826-.54 1.771-.604 3.155C12.015 21.027 12 21.47 12 25c0 3.53.015 3.973.078 5.36.063 1.384.283 2.329.604 3.155.333.855.777 1.58 1.5 2.303a6.372 6.372 0 0 0 2.302 1.5c.827.32 1.772.54 3.156.604 1.387.063 1.83.078 5.36.078 3.53 0 3.973-.015 5.36-.078 1.384-.063 2.329-.283 3.155-.604a6.371 6.371 0 0 0 2.303-1.5 6.372 6.372 0 0 0 1.5-2.303c.32-.826.54-1.771.604-3.155.063-1.387.078-1.83.078-5.36 0-3.53-.015-3.973-.078-5.36-.063-1.384-.283-2.329-.605-3.155a6.372 6.372 0 0 0-1.499-2.303 6.371 6.371 0 0 0-2.303-1.5c-.826-.32-1.771-.54-3.155-.604C28.973 12.015 28.53 12 25 12m0 2.342c3.471 0 3.882.014 5.253.076 1.267.058 1.956.27 2.414.448.607.236 1.04.517 1.495.972.455.455.736.888.972 1.495.178.458.39 1.146.448 2.414.062 1.37.076 1.782.076 5.253s-.014 3.882-.076 5.253c-.058 1.268-.27 1.956-.448 2.414a4.028 4.028 0 0 1-.972 1.495 4.027 4.027 0 0 1-1.495.972c-.458.178-1.147.39-2.414.448-1.37.062-1.782.076-5.253.076s-3.883-.014-5.253-.076c-1.268-.058-1.956-.27-2.414-.448a4.027 4.027 0 0 1-1.495-.972 4.03 4.03 0 0 1-.972-1.495c-.178-.458-.39-1.146-.448-2.414-.062-1.37-.076-1.782-.076-5.253s.014-3.882.076-5.253c.058-1.268.27-1.956.448-2.414.236-.607.517-1.04.972-1.495a4.028 4.028 0 0 1 1.495-.972c.458-.178 1.146-.39 2.414-.448 1.37-.062 1.782-.076 5.253-.076",
          "M25 18a7 7 0 1 0 0 14 7 7 0 0 0 0-14m0 11.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9m8.7-11.4a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 0 1 3.2 0"
        ]
      },
      bluesky: {
        label: "Bluesky",
        viewBox: "-235 -250 1070 1030",
        paths: [
          "M135.72 44.03C202.216 93.951 273.74 195.17 300 249.49c26.262-54.316 97.782-155.54 164.28-205.46C512.26 8.009 590-19.862 590 68.825c0 17.712-10.155 148.79-16.111 170.07-20.703 73.984-96.144 92.854-163.25 81.433 117.3 19.964 147.14 86.092 82.697 152.22-122.39 125.59-175.91-31.511-189.63-71.766-2.514-7.3797-3.6904-10.832-3.7077-7.8964-0.0174-2.9357-1.1937 0.51669-3.7077 7.8964-13.714 40.255-67.233 197.36-189.63 71.766-64.444-66.128-34.605-132.26 82.697-152.22-67.108 11.421-142.55-7.4491-163.25-81.433-5.9562-21.282-16.111-152.36-16.111-170.07 0-88.687 77.742-60.816 125.72-24.795z"
        ]
      },
      mastodon: {
        label: "Mastodon",
        viewBox: "-32 -30 138 140",
        paths: [
          "M73.7014 17.4323C72.5616 9.05152 65.1774 2.4469 56.424 1.1671C54.9472 0.950843 49.3518 0.163818 36.3901 0.163818H36.2933C23.3281 0.163818 20.5465 0.950843 19.0697 1.1671C10.56 2.41145 2.78877 8.34604 0.903306 16.826C-0.00357854 21.0022 -0.100361 25.6322 0.068112 29.8793C0.308275 35.9699 0.354874 42.0498 0.91406 48.1156C1.30064 52.1448 1.97502 56.1419 2.93215 60.0769C4.72441 67.3445 11.9795 73.3925 19.0876 75.86C26.6979 78.4332 34.8821 78.8603 42.724 77.0937C43.5866 76.8952 44.4398 76.6647 45.2833 76.4024C47.1867 75.8033 49.4199 75.1332 51.0616 73.9562V67.8144C45.8976 68.9569 40.7491 69.5519 35.5836 69.5425C26.694 69.5425 24.3031 65.3699 23.6184 63.6327C23.0681 62.1314 22.7186 60.5654 22.5789 58.9744C27.7345 59.9796 32.799 60.5746 37.8813 60.5733C39.1036 60.5733 40.3223 60.5733 41.5447 60.5414C46.6562 60.3996 52.0437 60.1408 57.0728 59.1694C65.3638 57.5847 72.9128 52.8555 73.6799 40.8799C73.7086 40.4084 73.7803 35.9415 73.7803 35.4523C73.7839 33.7896 74.3216 23.6576 73.7014 17.4323ZM61.4925 47.3144H53.1514V27.107C53.1514 22.8528 51.3591 20.6832 47.7136 20.6832C43.7061 20.6832 41.6988 23.2499 41.6988 28.3194V39.3803H33.4078V28.3194C33.4078 23.2499 31.3969 20.6832 27.3894 20.6832C23.7654 20.6832 21.9552 22.8528 21.9516 27.107V47.3144H13.6176V26.4937C13.6176 22.2395 14.7157 18.8598 16.9118 16.3545C19.1772 13.8552 22.1488 12.5719 25.8373 12.5719C30.1064 12.5719 33.3325 14.1955 35.4832 17.4394L37.5587 20.8853L39.6377 17.4394C41.7884 14.1955 45.0145 12.5719 49.2765 12.5719C52.9614 12.5719 55.9329 13.8552 58.2055 16.3545C60.4017 18.8574 61.4997 22.2371 61.4997 26.4937L61.4925 47.3144Z"
        ]
      },
      facebook: {
        label: "Facebook",
        viewBox: "0 0 50 50",
        paths: [
          "M26 20v-3c0-1.3.3-2 2.4-2H31v-5h-4c-5 0-7 3.3-7 7v3h-4v5h4v15h6V25h4.4l.6-5h-5z"
        ]
      },
      youtube: {
        label: "YouTube",
        viewBox: "0 0 50 50",
        paths: [
          "M39.7 18.6s-.3-2.1-1.2-3c-1.1-1.2-2.4-1.2-3-1.3C31.3 14 25 14 25 14s-6.3 0-10.5.3c-.6.1-1.9.1-3 1.3-.9.9-1.2 3-1.2 3S10 21 10 23.4v2.2c0 2.4.3 4.9.3 4.9s.3 2.1 1.2 3c1.1 1.2 2.6 1.2 3.3 1.3 2.4.1 10.2.2 10.2.2s6.3 0 10.5-.3c.6-.1 1.9-.1 3-1.3.9-.9 1.2-3 1.2-3s.3-2.4.3-4.8v-2.2c0-2.4-.3-4.8-.3-4.8zm-17.8 9.8V20l8.1 4.2-8.1 4.2z"
        ]
      },
      linkedin: {
        label: "LinkedIn",
        viewBox: "0 0 50 50",
        paths: [
          "M36.1 12H13.9c-1.1 0-1.9.8-1.9 1.9v22.2c0 1 .9 1.9 1.9 1.9h22.2c1.1 0 1.9-.8 1.9-1.9V13.9c0-1.1-.9-1.9-1.9-1.9zM20 34h-4V22h4v12zm-2-13.6c-1.3 0-2.4-1.1-2.4-2.4 0-1.3 1.1-2.4 2.4-2.4 1.3 0 2.4 1.1 2.4 2.4 0 1.3-1.1 2.4-2.4 2.4zM34 34h-4v-6c0-1.6-.4-3.2-2-3.2s-2 1.6-2 3.2v6h-4V22h4v1.4h.2c.5-1 1.8-1.8 3.3-1.8 3.7 0 4.5 2.4 4.5 5.4v7z"
        ]
      }
    };

    function createUbudSocialLink(plat, url, orgName) {
      var spec = UBUD_SOCIAL_SVGS[plat];
      if (!spec || !url || !isHumanHtmlUrl(url)) return null;
      var a = document.createElement("a");
      a.className = "ck-social-link";
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.title = orgName + " on " + spec.label;
      a.setAttribute("aria-label", orgName + " on " + spec.label);
      var ns = "http://www.w3.org/2000/svg";
      var svg = document.createElementNS(ns, "svg");
      svg.setAttribute("class", "ck-social-icon");
      svg.setAttribute("viewBox", spec.viewBox);
      svg.setAttribute("width", "17");
      svg.setAttribute("height", "17");
      svg.setAttribute("aria-hidden", "true");
      for (var i = 0; i < spec.paths.length; i++) {
        var p = document.createElementNS(ns, "path");
        p.setAttribute("d", spec.paths[i]);
        svg.appendChild(p);
      }
      a.appendChild(svg);
      return a;
    }

    function createExternalLinkIconSvg() {
      var ns = "http://www.w3.org/2000/svg";
      var svg = document.createElementNS(ns, "svg");
      svg.setAttribute("class", "ck-ext-icon");
      svg.setAttribute("width", "11");
      svg.setAttribute("height", "11");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "2.1");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("aria-hidden", "true");
      var p1 = document.createElementNS(ns, "path");
      p1.setAttribute("d", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6");
      var p2 = document.createElementNS(ns, "polyline");
      p2.setAttribute("points", "15 3 21 3 21 9");
      var p3 = document.createElementNS(ns, "line");
      p3.setAttribute("x1", "10");
      p3.setAttribute("y1", "14");
      p3.setAttribute("x2", "21");
      p3.setAttribute("y2", "3");
      svg.appendChild(p1);
      svg.appendChild(p2);
      svg.appendChild(p3);
      return svg;
    }

    function parseHistoryRecordTimestamp(rec) {
      if (!rec) return null;
      var txt = String(rec.dates_or_season || "");
      var iso = txt.match(/(\d{4})-(\d{2})-(\d{2})/);
      if (iso) {
        return Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
      }
      var yr = Number(rec.year || 0);
      if (!yr) {
        var ym = txt.match(/\b(19|20)\d{2}\b/);
        if (ym) yr = Number(ym[0]);
      }
      if (!yr) return null;
      var monMap = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
      var mm = txt.toLowerCase().match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*(\d{1,2})?/);
      if (mm) {
        return Date.UTC(yr, monMap[mm[1]], mm[2] ? Number(mm[2]) : 15);
      }
      return Date.UTC(yr, 5, 15);
    }

    function hasAtLeastMonthBetweenEditions(history) {
      if (!Array.isArray(history) || history.length < 2) return false;
      var timestamps = [];
      var years = Object.create(null);
      var yearCount = 0;
      for (var hi = 0; hi < history.length; hi++) {
        var yVal = Number(history[hi].year || 0);
        if (yVal && !years[yVal]) {
          years[yVal] = true;
          yearCount++;
        }
        var ts = parseHistoryRecordTimestamp(history[hi]);
        if (ts !== null) timestamps.push(ts);
      }
      if (timestamps.length >= 2) {
        var minTs = Math.min.apply(null, timestamps);
        var maxTs = Math.max.apply(null, timestamps);
        return (maxTs - minTs) >= (28 * 86400 * 1000);
      }
      return yearCount >= 2;
    }

    function updateFacetCounts() {
      var counts = (state.facets && state.facets.counts) ? state.facets.counts : null;
      if (!counts) return;

      var openN = Number(counts.open || 0);
      var ongoingN = Number(counts.ongoing || 0);
      var pastN = Number(counts.past || 0);
      var liveN = openN + ongoingN;

      setPillCount(statusButtons.active, liveN, true);
      setPillCount(statusButtons.open, openN, false);
      setPillCount(statusButtons.ongoing, (openN === 0 && ongoingN === liveN) ? 0 : ongoingN, false);
      setPillCount(statusButtons.past, pastN, false);

      var pastDatesEligible = 0;
      var grantN = 0, residencyN = 0, fedN = 0, provN = 0, muniN = 0, wirN = 0;
      var moneyGrantsN = 0, moneyResN = 0, moneyJobsN = 0, moneyLiveJobsN = 0, moneyPrizesN = 0, indigenousN = 0;
      var livePaidN = 0, totalPaidN = 0;
      var streamCounts = { submissions: 0, events: 0, workshops: 0, "book-fairs": 0 };
      for (var pi = 0; pi < state.items.length; pi++) {
        var pit = state.items[pi];
        var pitPast = Boolean(pit.is_past || pit.status_group === "past");
        if (hasAtLeastMonthBetweenEditions(pit.history)) pastDatesEligible++;
        if (pit.category === "grant") grantN++;
        if (pit.category === "residency") residencyN++;
        if (pit.category === "grants") moneyGrantsN++;
        if (pit.category === "residencies") moneyResN++;
        if (pit.category === "jobs") {
          moneyJobsN++;
          if (pit.listing_kind === "live_posting") moneyLiveJobsN++;
        }
        if (pit.category === "prizes") moneyPrizesN++;
        if (pit.indigenous) indigenousN++;
        if (pit.pays_writers) {
          totalPaidN++;
          if (!pitPast) livePaidN++;
        }
        var sc = String(pit.scope || "").toLowerCase();
        if (sc === "federal" || sc === "national") fedN++;
        else if (sc === "provincial" || sc === "territorial") provN++;
        else if (sc === "municipal") muniN++;
        else if (sc === "writer-in-residence") wirN++;
        if (pit._stream && !pitPast) {
          streamCounts[pit._stream] = (streamCounts[pit._stream] || 0) + 1;
        }
      }

      setPillCount(moneyCatButtons.all, state.items.length, true);
      setPillCount(moneyCatButtons.grants, moneyGrantsN, true);
      setPillCount(moneyCatButtons.residencies, moneyResN, true);
      setPillCount(moneyCatButtons.jobs, moneyJobsN, true);
      setPillCount(moneyCatButtons.prizes, moneyPrizesN, true);

      setPillCount(toggleButtons.fee_free, counts.fee_free, false);
      setPillCount(toggleButtons.indigenous, indigenousN, false);
      setPillCount(toggleButtons.live_jobs, moneyLiveJobsN, false);
      if (toggleButtons.pays_writers) {
        var paidBadgeN = state.items.length > 0 ? livePaidN : Number(counts.pays_writers || 0);
        setPillCount(toggleButtons.pays_writers, paidBadgeN, true);
      }
      setPillCount(toggleButtons.submittable, counts.submittable, false);
      setPillCount(toggleButtons.online_quick, counts.online, false);
      setPillCount(toggleButtons.inperson_quick, counts.in_person, false);
      setPillCount(toggleButtons.recurring, counts.recurring, false);
      setPillCount(toggleButtons.lineage, pastDatesEligible, false);
      setPillCount(toggleButtons.grant_only, grantN, false);
      setPillCount(toggleButtons.residency_only, residencyN, false);
      setPillCount(toggleButtons.scope_federal, fedN, false);
      setPillCount(toggleButtons.scope_provincial, provN, false);
      setPillCount(toggleButtons.scope_municipal, muniN, false);
      setPillCount(toggleButtons.scope_wir, wirN, false);
      setPillCount(toggleButtons.stream_submissions, streamCounts.submissions, false);
      setPillCount(toggleButtons.stream_events, streamCounts.events, false);
      setPillCount(toggleButtons.stream_workshops, streamCounts.workshops, false);
      setPillCount(toggleButtons["stream_book-fairs"], streamCounts["book-fairs"], false);

      if (attrPillsRow) {
        var anyAttrVisible = false;
        for (var i = 0; i < attrToggleKeys.length; i++) {
          var ak = attrToggleKeys[i];
          if (toggleButtons[ak] && !toggleButtons[ak].btn.hidden) {
            anyAttrVisible = true;
            break;
          }
        }
        attrPillsRow.hidden = !anyAttrVisible;
        var fallbackResetRow = moneyCatPillsRow || pillsRow;
        if (anyAttrVisible && resetBtn.parentNode !== attrPillsRow) {
          attrPillsRow.appendChild(resetBtn);
        } else if (!anyAttrVisible && resetBtn.parentNode !== fallbackResetRow) {
          fallbackResetRow.appendChild(resetBtn);
        }
      }
    }

    function indexItemSearchText(item) {
      if (item._hay !== undefined) return item._hay;
      var parts = [
        item.name,
        item.location,
        item.city,
        item.province,
        item.platform,
        item.dates,
        item.category === "jobs" ? "" : item.fee,
        item.pay,
        item.notes,
        item.status_badge,
        item.category,
        item.scope,
        item.stipend_or_fee,
        item.prize_badge,
        item.listing_kind,
        item.juried ? "juried" : "",
        item.indigenous ? "indigenous first nations metis inuit" : ""
      ];
      if (Array.isArray(item.history) && item.history.length > 0) {
        for (var i = 0; i < item.history.length; i++) {
          parts.push(String(item.history[i].year || ""));
        }
      }
      item._hay = foldText(parts.join(" "));
      return item._hay;
    }

    function hasActiveUserFilters() {
      return Boolean(
        (state.query && state.query.trim()) ||
        state.feeFreeOnly ||
        state.paysWritersOnly ||
        state.submittableOnly ||
        state.recurringOnly ||
        state.lineageOnly ||
        state.grantCategory ||
        state.grantScopeGroup ||
        state.moneyCategory ||
        state.indigenousOnly ||
        state.liveJobsOnly ||
        state.formatFilter ||
        state.locationFilter
      );
    }

    function sortItems(arr) {
      if (state.sortBy === "default") return arr;
      return arr.slice().sort(function (a, b) {
        if (state.sortBy === "paid_first") {
          var pa = a.pays_writers ? 1 : 0;
          var pb = b.pays_writers ? 1 : 0;
          if (pa !== pb) return pb - pa;
          var sa = a.status_group === "open" ? 2 : (a.status_group === "ongoing" ? 1 : 0);
          var sb = b.status_group === "open" ? 2 : (b.status_group === "ongoing" ? 1 : 0);
          if (sa !== sb) return sb - sa;
          return String(a.name || "").localeCompare(String(b.name || ""));
        }
        if (state.sortBy === "name_asc") {
          return String(a.name || "").localeCompare(String(b.name || ""));
        }
        if (state.sortBy === "name_desc") {
          return String(b.name || "").localeCompare(String(a.name || ""));
        }
        if (state.sortBy === "loc_asc") {
          var lc = String(a.location || "").localeCompare(String(b.location || ""));
          return lc !== 0 ? lc : String(a.name || "").localeCompare(String(b.name || ""));
        }
        if (state.sortBy === "verified_desc") {
          var ta = a.verified_tier === "http_200" ? 2 : (a.verified_tier === "recent" ? 1 : 0);
          var tb = b.verified_tier === "http_200" ? 2 : (b.verified_tier === "recent" ? 1 : 0);
          if (ta !== tb) return tb - ta;
          var vc = String(b.last_verified || "").localeCompare(String(a.last_verified || ""));
          return vc !== 0 ? vc : String(a.name || "").localeCompare(String(b.name || ""));
        }
        return 0;
      });
    }

    function getPartitionedItems() {
      var qFold = foldText(state.query);
      var tokens = qFold ? qFold.split(/\s+/).filter(Boolean) : [];
      var live = [];
      var past = [];

      for (var i = 0; i < state.items.length; i++) {
        var it = state.items[i];
        if (state.feeFreeOnly && !it.fee_free) continue;
        if (state.paysWritersOnly && !it.pays_writers) continue;
        if (state.submittableOnly && !it.is_submittable) continue;
        if (state.recurringOnly && !it.recurring) continue;
        if (state.lineageOnly && !hasAtLeastMonthBetweenEditions(it.history)) continue;
        if (cfg.isAggregate && it._stream && !state.activeStreams[it._stream]) continue;
        if (state.grantCategory && it.category !== state.grantCategory) continue;
        if (state.moneyCategory && it.category !== state.moneyCategory) continue;
        if (state.indigenousOnly && !it.indigenous) continue;
        if (state.liveJobsOnly && it.listing_kind !== "live_posting") continue;
        if (state.grantScopeGroup) {
          var scLow = String(it.scope || "").toLowerCase();
          if (state.grantScopeGroup === "federal" && scLow !== "federal" && scLow !== "national") continue;
          if (state.grantScopeGroup === "provincial" && scLow !== "provincial" && scLow !== "territorial") continue;
          if (state.grantScopeGroup === "municipal" && scLow !== "municipal") continue;
          if (state.grantScopeGroup === "wir" && scLow !== "writer-in-residence") continue;
        }
        if (state.formatFilter && it.format !== state.formatFilter) continue;

        if (state.locationFilter) {
          if (state.locationFilter.indexOf("prov:") === 0) {
            if (it.province !== state.locationFilter.slice(5)) continue;
          } else if (state.locationFilter.indexOf("city:") === 0) {
            if (it.city !== state.locationFilter.slice(5)) continue;
          }
        }

        if (tokens.length > 0) {
          var hay = indexItemSearchText(it);
          var ok = true;
          for (var t = 0; t < tokens.length; t++) {
            if (hay.indexOf(tokens[t]) === -1) {
              ok = false;
              break;
            }
          }
          if (!ok) continue;
        }

        if (it.status_group === "past" || it.is_past) {
          past.push(it);
        } else {
          if (state.statusFilter === "open" && it.status_group !== "open") continue;
          if (state.statusFilter === "ongoing" && it.status_group !== "ongoing") continue;
          live.push(it);
        }
      }

      return {
        live: sortItems(live),
        past: sortItems(past)
      };
    }

    function renderItemRow(item) {
      var li = el("li", item.is_past ? "ck-item is-past" : "ck-item");
      var head = el("div", "ck-item__head");
      var main = el("div", "ck-item__main");

      // Title + verified badge
      var titleWrap = el("div", "ck-item__title-wrap");
      var primaryHref = resolvePrimaryHref(item);
      if (primaryHref) {
        var nameLink = el("a", "ck-item__name", item.name);
        nameLink.href = primaryHref;
        nameLink.target = "_blank";
        nameLink.rel = "noopener noreferrer";
        nameLink.addEventListener("click", function () {
          audit.push("outbound_click", { mode: mode, id: item.id, name: item.name });
        });
        titleWrap.appendChild(nameLink);
      } else {
        titleWrap.appendChild(el("span", "ck-item__name", item.name));
      }

      var isVerifiedSeal = (item.verified_tier === "http_200" || item.verified_tier === "editorial");
      if (isVerifiedSeal) {
        var verBadge = document.createElement("img");
        verBadge.className = "ck-verified";
        verBadge.src = root.getAttribute("data-verified-icon") || DEFAULT_VERIFIED_ICON;
        verBadge.width = 18;
        verBadge.height = 18;
        verBadge.alt = "Verified";
        verBadge.title = "Verified";
        verBadge.decoding = "async";
        titleWrap.appendChild(verBadge);
      } else if (IS_LOCAL_EDITORIAL && primaryHref) {
        var edBtn = el("button", "ck-editorial-btn", "+ Verify");
        edBtn.type = "button";
        edBtn.title = "Copy editorial [[verified]] TOML snippet to clipboard (does not auto-save)";
        edBtn.addEventListener("click", function () {
          var todayIso = state.today || new Date().toISOString().slice(0, 10);
          var toml = "\n[[verified]]\nid = \"" + String(item.id || "").replace(/"/g, "") +
            "\"\nname = \"" + String(item.name || "").replace(/"/g, "\\\"") +
            "\"\ncanonical_url = \"" + String(primaryHref).replace(/"/g, "") +
            "\"\nverified_by = \"editorial\"\nverified_date = \"" + todayIso +
            "\"\nstatus = \"active\"\nreason = \"Manually verified editorial listing.\"\n";
          if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
            navigator.clipboard.writeText(toml).then(function () {
              edBtn.textContent = "Copied TOML";
              window.setTimeout(function () { edBtn.textContent = "+ Verify"; }, 1800);
            }).catch(function () {
              window.prompt("Copy into data/verified_registry.toml:", toml);
            });
          } else {
            window.prompt("Copy into data/verified_registry.toml:", toml);
          }
        });
        titleWrap.appendChild(edBtn);
      }

      if (Array.isArray(item.socials) && item.socials.length > 0) {
        var socWrap = el("span", "ck-socials");
        for (var si = 0; si < item.socials.length; si++) {
          var sObj = item.socials[si];
          var sLinkEl = createUbudSocialLink(String(sObj.platform || "").toLowerCase(), sObj.url, item.name);
          if (sLinkEl) socWrap.appendChild(sLinkEl);
        }
        if (socWrap.childNodes.length > 0) {
          titleWrap.appendChild(socWrap);
        }
      }
      main.appendChild(titleWrap);

      var rawStatusBadge = String(item.status_badge || "");
      var isJuried = Boolean(item.juried) || /\(\s*juried\s*\)/i.test(rawStatusBadge);
      var cleanStatusBadge = rawStatusBadge.replace(/\s*\(\s*juried\s*\)/ig, "").trim();

      // Compact metadata: Location, Dates, secondary links
      var meta = el("div", "ck-item__meta");
      if (item.location) {
        meta.appendChild(el("span", "ck-item__location", item.location));
      }
      var dateText = item.dates || (item.category !== "prizes" && cleanStatusBadge && cleanStatusBadge.toLowerCase() !== "check site" ? cleanStatusBadge : "");
      if (dateText) {
        meta.appendChild(el("span", "ck-item__dates", dateText));
      }
      if (item.fee && !item.fee_free && item.category !== "jobs") {
        meta.appendChild(el("span", "", "Cost: " + item.fee));
      }
      if (cfg.showMoneyFilters && item.pay) {
        meta.appendChild(el("span", "ck-item__pay", item.category === "prizes" ? ("Prize: " + item.pay) : item.pay));
      }
      if (!cfg.showMoneyFilters && item.pay && item.pays_writers && String(item.pay).length > 32) {
        meta.appendChild(el("span", "ck-item__pay", item.pay));
      }
      if (isHumanHtmlUrl(item.main_url) && item.main_url !== primaryHref) {
        var mLink = el("a", "ck-item__extlink", "Main site");
        mLink.href = item.main_url;
        mLink.target = "_blank";
        mLink.rel = "noopener noreferrer";
        meta.appendChild(mLink);
      }
      if (item.is_submittable && isHumanHtmlUrl(item.submittable_url) && item.submittable_url !== primaryHref) {
        var sLink = el("a", "ck-item__extlink", "Submittable");
        sLink.href = item.submittable_url;
        sLink.target = "_blank";
        sLink.rel = "noopener noreferrer";
        meta.appendChild(sLink);
      }
      main.appendChild(meta);
      head.appendChild(main);

      // Right-hand facet tags, calendar (.ics) icon, Past dates toggle, and status / Check site pill rightmost
      var right = el("div", "ck-item__right");
      if (cfg.isAggregate && item._stream_label) {
        right.appendChild(el("span", "ck-badge", item._stream_label));
      }

      if (cfg.showMoneyFilters) {
        var catMap = { grants: "Grant", residencies: "Residency", jobs: (item.listing_kind === "live_posting" ? "Live Job" : "Job Board"), prizes: "Contest / Award" };
        if (!state.moneyCategory && catMap[item.category]) {
          right.appendChild(el("span", "ck-badge", catMap[item.category]));
        }
        if (item.indigenous) {
          right.appendChild(el("span", "ck-badge ck-badge--open", "Indigenous"));
        }
        if (isJuried) {
          right.appendChild(el("span", "ck-badge", "Juried"));
        }
        if (item.category === "residencies" && item.stipend_or_fee) {
          right.appendChild(el("span", "ck-badge", item.stipend_or_fee));
        }
        if (item.category !== "prizes" && item.category !== "jobs" && item.fee_free) {
          right.appendChild(el("span", "ck-badge", "$0 Fee"));
        }
      } else {
        if (item.fee_free) right.appendChild(el("span", "ck-badge", "Fee-free"));
        if (item.pays_writers) {
          var paidTag = (item.pay && String(item.pay).length <= 32) ? String(item.pay) : "Paid acceptance";
          right.appendChild(el("span", "ck-badge ck-badge--open", paidTag));
        }
      }
      if (cfg.showGrantFilters && item.scope) {
        right.appendChild(el("span", "ck-badge", item.scope));
      }
      if (cfg.showFormat && item.format) {
        var fmtTxt = item.format === "in-person" ? "In-person" : (item.format === "hybrid" ? "Hybrid" : "Online");
        right.appendChild(el("span", "ck-badge", fmtTxt));
      }

      if (cfg.showIcs && (item.start_date || item.end_date)) {
        var icsBtn = el("button", "ck-inline-action ck-ics-btn");
        icsBtn.type = "button";
        icsBtn.title = "Add to calendar (.ics)";
        icsBtn.setAttribute("aria-label", "Add " + item.name + " to calendar (.ics)");
        icsBtn.appendChild(createCalendarIconSvg());
        icsBtn.addEventListener("click", function () {
          downloadIcs(item);
          audit.push("ics_download", { mode: mode, id: item.id, name: item.name, date: item.start_date });
        });
        right.appendChild(icsBtn);

        var gcalUrl = buildGoogleCalendarUrl(item);
        if (gcalUrl) {
          var gcalLink = el("a", "ck-inline-action ck-gcal-btn");
          gcalLink.href = gcalUrl;
          gcalLink.target = "_blank";
          gcalLink.rel = "noopener noreferrer";
          gcalLink.title = "Add to Google Calendar";
          gcalLink.setAttribute("aria-label", "Add " + item.name + " to Google Calendar");
          gcalLink.appendChild(createCalendarIconSvg());
          gcalLink.appendChild(el("span", "", "Google Calendar"));
          gcalLink.addEventListener("click", function () {
            audit.push("gcal_click", { mode: mode, id: item.id, name: item.name, date: item.start_date || item.end_date });
          });
          right.appendChild(gcalLink);
        }
      }

      var lineagePanel = null;
      if (cfg.showLineage && hasAtLeastMonthBetweenEditions(item.history)) {
        var spanLabel = item.first_year && item.latest_year && item.first_year !== item.latest_year
          ? ("Past dates (" + item.first_year + "-" + item.latest_year + ")")
          : (item.first_year ? ("Past dates (" + item.first_year + ")") : "Past dates");
        var linBtn = el("button", "ck-lineage-toggle", spanLabel);
        linBtn.type = "button";
        linBtn.setAttribute("aria-expanded", "false");

        lineagePanel = el("div", "ck-lineage-panel");
        lineagePanel.hidden = true;
        lineagePanel.appendChild(el("p", "ck-lineage-head", "Past dates"));
        var linList = el("ul", "ck-lineage-list");
        for (var h = 0; h < item.history.length; h++) {
          var rec = item.history[h];
          var hLi = el("li", "ck-lineage-entry");
          hLi.appendChild(el("span", "ck-lineage-year", String(rec.year || "")));
          hLi.appendChild(el("span", "ck-lineage-dates", rec.dates_or_season || rec.status || "Past edition"));
          if (rec.archive_url) {
            var aLink = el("a", "ck-lineage-link", "Archive");
            aLink.href = rec.archive_url;
            aLink.target = "_blank";
            aLink.rel = "noopener noreferrer";
            hLi.appendChild(aLink);
          }
          linList.appendChild(hLi);
        }
        lineagePanel.appendChild(linList);

        linBtn.addEventListener("click", function () {
          var willOpen = lineagePanel.hidden;
          lineagePanel.hidden = !willOpen;
          linBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
          audit.push("lineage_toggle", { mode: mode, id: item.id, open: willOpen });
        });
        right.appendChild(linBtn);
      }

      if (cleanStatusBadge) {
        var isCheckSite = cleanStatusBadge.toLowerCase() === "check site";
        var checkSiteHref = resolvePrimaryHref(item);
        if (isCheckSite && checkSiteHref) {
          var csLink = el("a", "ck-pill ck-pill--ongoing ck-pill--link");
          csLink.href = checkSiteHref;
          csLink.target = "_blank";
          csLink.rel = "noopener noreferrer";
          csLink.title = "Open " + item.name + " website";
          csLink.appendChild(document.createTextNode(cleanStatusBadge));
          csLink.appendChild(createExternalLinkIconSvg());
          csLink.addEventListener("click", function () {
            audit.push("outbound_click", { mode: mode, id: item.id, name: item.name, source: "check_site_badge" });
          });
          right.appendChild(csLink);
        } else {
          var bCls = "ck-badge";
          if (cleanStatusBadge === "Deadline soon" || cleanStatusBadge === "This week" || cleanStatusBadge === "Starts soon") {
            bCls += " ck-badge--urgent";
          } else if (item.status_group === "open") {
            bCls += " ck-badge--open";
          } else if (item.is_past) {
            bCls += " ck-badge--past";
          }
          right.appendChild(el("span", bCls, cleanStatusBadge));
        }
      }

      head.appendChild(right);
      li.appendChild(head);

      if (item.notes) {
        var noteEl = el("p", "ck-item__note", item.notes);
        noteEl.title = item.notes;
        li.appendChild(noteEl);
      }
      if (lineagePanel) {
        li.appendChild(lineagePanel);
      }
      return li;
    }

    function populateListNode(targetOl, items) {
      targetOl.innerHTML = "";
      var frag = document.createDocumentFragment();
      for (var i = 0; i < items.length; i++) {
        frag.appendChild(renderItemRow(items[i]));
      }
      targetOl.appendChild(frag);
    }

    function compareChrono(a, b) {
      var da = String(a.start_date || a.end_date || "9999-12-31");
      var db = String(b.start_date || b.end_date || "9999-12-31");
      if (da !== db) return da < db ? -1 : 1;
      var ea = String(a.end_date || da);
      var eb = String(b.end_date || db);
      if (ea !== eb) return ea < eb ? -1 : 1;
      return String(a.name || "").localeCompare(String(b.name || ""));
    }

    function renderCalendarView(parts) {
      listEl.hidden = true;
      emptyEl.hidden = true;
      pastFold.hidden = true;
      pastFold.open = false;
      calendarEl.hidden = false;
      calendarEl.innerHTML = "";

      // Strictly respect active statusFilter: Open and Ongoing shows ONLY live upcoming/active listings
      var pool = (state.statusFilter === "past") ? parts.past.slice() : parts.live.slice();

      var yearItemSets = Object.create(null);
      var yearItemLists = Object.create(null);
      var undatedItems = [];

      for (var i = 0; i < pool.length; i++) {
        var it = pool[i];
        var dates = expandItemDates(it, mode);
        if (dates.length === 0) {
          undatedItems.push(it);
          continue;
        }
        var touchedYears = Object.create(null);
        for (var dIdx = 0; dIdx < dates.length; dIdx++) {
          var yr = Number(dates[dIdx].slice(0, 4));
          if (!touchedYears[yr]) {
            touchedYears[yr] = true;
            if (!yearItemSets[yr]) {
              yearItemSets[yr] = Object.create(null);
              yearItemLists[yr] = [];
            }
            if (!yearItemSets[yr][it.id]) {
              yearItemSets[yr][it.id] = true;
              yearItemLists[yr].push({ item: it, dates: dates });
            }
          }
        }
      }

      function pickNearestAvailableYear(targetYr, years) {
        if (!years || years.length === 0) return targetYr;
        if (years.indexOf(targetYr) !== -1) return targetYr;
        var bestYr = years[0];
        var bestDist = Math.abs(bestYr - targetYr);
        for (var yi = 1; yi < years.length; yi++) {
          var candYr = years[yi];
          var candDist = Math.abs(candYr - targetYr);
          if (candDist < bestDist || (candDist === bestDist && candYr >= targetYr && bestYr < targetYr)) {
            bestYr = candYr;
            bestDist = candDist;
          }
        }
        return bestYr;
      }

      var availableYears = Object.keys(yearItemLists).map(Number).sort(function (a, b) { return a - b; });
      var todayParsed = parseIsoDate(state.today);
      var defaultYear = todayParsed ? todayParsed.year : new Date().getFullYear();

      if (state.calYear === null || (!state.userPickedCalYear && availableYears.length > 0 && availableYears.indexOf(state.calYear) === -1)) {
        state.calYear = pickNearestAvailableYear(defaultYear, availableYears);
      }

      var activeYear = state.calYear;
      var yearEntries = yearItemLists[activeYear] || [];

      // Index items by ISO day and by month (0..11) for the active year
      var byDay = Object.create(null);
      var byMonthSets = [];
      var byMonthItems = [];
      for (var m0 = 0; m0 < 12; m0++) {
        byMonthSets.push(Object.create(null));
        byMonthItems.push([]);
      }
      var yearItems = [];

      for (var eIdx = 0; eIdx < yearEntries.length; eIdx++) {
        var entry = yearEntries[eIdx];
        var item = entry.item;
        yearItems.push(item);
        for (var k = 0; k < entry.dates.length; k++) {
          var iso = entry.dates[k];
          if (Number(iso.slice(0, 4)) !== activeYear) continue;
          if (!byDay[iso]) byDay[iso] = [];
          byDay[iso].push(item);
          var moIdx = Number(iso.slice(5, 7)) - 1;
          if (moIdx >= 0 && moIdx < 12 && !byMonthSets[moIdx][item.id]) {
            byMonthSets[moIdx][item.id] = true;
            byMonthItems[moIdx].push(item);
          }
        }
      }

      // If selected day belongs to a different year, clear it
      if (state.calDay && Number(state.calDay.slice(0, 4)) !== activeYear) {
        state.calDay = null;
      }

      // 1. Year Header Bar
      var headerBar = el("div", "ck-cal-header");
      var navGroup = el("div", "ck-cal-nav");

      var prevBtn = el("button", "ck-btn ck-btn--compact", "< " + (activeYear - 1));
      prevBtn.type = "button";
      prevBtn.setAttribute("aria-label", "Previous year " + (activeYear - 1));
      prevBtn.addEventListener("click", function () {
        state.calYear = activeYear - 1;
        state.calMonth = null;
        state.calDay = null;
        state.userPickedCalYear = true;
        renderList();
        audit.push("calendar_year", { mode: mode, year: state.calYear });
      });

      var yearTitle = el("span", "ck-cal-year-title", String(activeYear));
      yearTitle.setAttribute("role", "heading");
      yearTitle.setAttribute("aria-level", "2");

      var nextBtn = el("button", "ck-btn ck-btn--compact", (activeYear + 1) + " >");
      nextBtn.type = "button";
      nextBtn.setAttribute("aria-label", "Next year " + (activeYear + 1));
      nextBtn.addEventListener("click", function () {
        state.calYear = activeYear + 1;
        state.calMonth = null;
        state.calDay = null;
        state.userPickedCalYear = true;
        renderList();
        audit.push("calendar_year", { mode: mode, year: state.calYear });
      });

      navGroup.appendChild(prevBtn);
      navGroup.appendChild(yearTitle);
      navGroup.appendChild(nextBtn);
      headerBar.appendChild(navGroup);

      if (availableYears.length > 0) {
        var yearsBar = el("div", "ck-cal-years");
        yearsBar.setAttribute("role", "group");
        yearsBar.setAttribute("aria-label", "Years with dated listings");
        for (var yIdx = 0; yIdx < availableYears.length; yIdx++) {
          (function (yrVal) {
            var yCount = yearItemLists[yrVal].length;
            var yBtn = el("button", "ck-cal-year-btn", yrVal + " (" + yCount + ")");
            yBtn.type = "button";
            yBtn.setAttribute("aria-pressed", yrVal === activeYear ? "true" : "false");
            yBtn.addEventListener("click", function () {
              state.calYear = yrVal;
              state.calMonth = null;
              state.calDay = null;
              state.userPickedCalYear = true;
              renderList();
              audit.push("calendar_year", { mode: mode, year: yrVal });
            });
            yearsBar.appendChild(yBtn);
          })(availableYears[yIdx]);
        }
        headerBar.appendChild(yearsBar);
      }

      if (state.calMonth !== null || state.calDay !== null) {
        var rightHdr = el("div", "ck-cal-header__right");
        var clearDateBtn = el("button", "ck-btn ck-btn--compact", "Clear date filter (All " + activeYear + ")");
        clearDateBtn.type = "button";
        clearDateBtn.addEventListener("click", function () {
          state.calMonth = null;
          state.calDay = null;
          renderList();
          audit.push("calendar_clear", { mode: mode, year: activeYear });
        });
        rightHdr.appendChild(clearDateBtn);
        headerBar.appendChild(rightHdr);
      }

      calendarEl.appendChild(headerBar);

      if (undatedItems.length > 0 || yearItems.length === 0) {
        var bannerEl = el("div", "ck-cal-banner");
        var datedNoun = mode === "submissions"
          ? (yearItems.length === 1 ? "dated deadline" : "dated deadlines")
          : ("dated " + (yearItems.length === 1 ? "listing" : cfg.nounPlural));
        var bannerParts = [yearItems.length + " " + datedNoun + " in " + activeYear];
        if (undatedItems.length > 0) {
          if (mode === "submissions") {
            bannerParts.push(undatedItems.length + " rolling / year-round " + (undatedItems.length === 1 ? "call" : "calls") + " open anytime below");
          } else {
            bannerParts.push(undatedItems.length + " ongoing / check-site " + cfg.nounPlural + " listed below");
          }
        }
        bannerEl.appendChild(el("p", "ck-cal-banner__text", bannerParts.join(" | ")));

        if (availableYears.length > 0 && (yearItems.length === 0 || availableYears.length > 1)) {
          var jumpWrap = el("div", "ck-cal-banner__jumps");
          jumpWrap.appendChild(el("span", "ck-cal-banner__label", "Jump to:"));
          for (var jIdx = 0; jIdx < availableYears.length; jIdx++) {
            (function (jy) {
              var jCnt = yearItemLists[jy].length;
              var jBtn = el("button", "ck-cal-year-btn", jy + " (" + jCnt + ")");
              jBtn.type = "button";
              jBtn.setAttribute("aria-pressed", jy === activeYear ? "true" : "false");
              jBtn.addEventListener("click", function () {
                state.calYear = jy;
                state.calMonth = null;
                state.calDay = null;
                state.userPickedCalYear = true;
                renderList();
                audit.push("calendar_year", { mode: mode, year: jy });
              });
              jumpWrap.appendChild(jBtn);
            })(availableYears[jIdx]);
          }
          bannerEl.appendChild(jumpWrap);
        }
        calendarEl.appendChild(bannerEl);
      }

      // 2. Stylized Mini-Calendar Grid (upcoming/active months only unless viewing Past and Closed)
      var gridEl = el("div", "ck-cal-grid");
      var todayIso = state.today || "";
      var todayYr = todayParsed ? todayParsed.year : new Date().getFullYear();
      var todayMo = todayParsed ? (todayParsed.month - 1) : new Date().getMonth();

      for (var mo = 0; mo < 12; mo++) {
        if (state.statusFilter !== "past") {
          if (activeYear === todayYr && mo < todayMo) continue;
          if (activeYear > todayYr && byMonthItems[mo].length === 0) continue;
        }
        (function (monthIdx) {
          var monthCount = byMonthItems[monthIdx].length;
          var isMonthSelected = (state.calMonth === monthIdx && state.calDay === null);
          var card = el("div", isMonthSelected ? "ck-cal-month is-selected" : "ck-cal-month");

          var mHead = el("div", "ck-cal-month__head");
          var mBtn = el("button", "ck-cal-month__title");
          mBtn.type = "button";
          mBtn.setAttribute("aria-pressed", isMonthSelected ? "true" : "false");
          mBtn.appendChild(el("span", "", MONTH_NAMES[monthIdx]));
          if (monthCount > 0) {
            mBtn.appendChild(el("span", "ck-cal-month__count", String(monthCount)));
          }
          mBtn.title = monthCount > 0
            ? ("Filter to " + MONTH_NAMES[monthIdx] + " " + activeYear + " (" + monthCount + ")")
            : ("Show " + MONTH_NAMES[monthIdx] + " " + activeYear);
          mBtn.addEventListener("click", function () {
            if (state.calMonth === monthIdx && state.calDay === null) {
              state.calMonth = null;
            } else {
              state.calMonth = monthIdx;
              state.calDay = null;
            }
            renderList();
            audit.push("calendar_month", { mode: mode, year: activeYear, month: state.calMonth });
          });
          mHead.appendChild(mBtn);
          card.appendChild(mHead);

          var wkRow = el("div", "ck-cal-weekdays");
          wkRow.setAttribute("aria-hidden", "true");
          for (var w = 0; w < 7; w++) {
            wkRow.appendChild(el("span", "ck-cal-weekday", WEEKDAY_SHORT[w]));
          }
          card.appendChild(wkRow);

          var daysGrid = el("div", "ck-cal-days");
          var firstDow = new Date(Date.UTC(activeYear, monthIdx, 1)).getUTCDay();
          var daysInMonth = new Date(Date.UTC(activeYear, monthIdx + 1, 0)).getUTCDate();

          for (var pad = 0; pad < firstDow; pad++) {
            var blank = el("span", "ck-cal-day ck-cal-day--empty", "");
            blank.setAttribute("aria-hidden", "true");
            daysGrid.appendChild(blank);
          }

          for (var dayNum = 1; dayNum <= daysInMonth; dayNum++) {
            (function (dVal) {
              var isoStr = formatIsoDate(activeYear, monthIdx, dVal);
              var dayItems = byDay[isoStr] || [];
              var isToday = (isoStr === todayIso);

              if (dayItems.length > 0) {
                var isDaySelected = (state.calDay === isoStr);
                var dCls = "ck-cal-day ck-cal-day--has-events";
                if (isDaySelected) dCls += " is-selected";
                if (isToday) dCls += " is-today";

                var dBtn = el("button", dCls, String(dVal));
                dBtn.type = "button";
                dBtn.setAttribute("aria-pressed", isDaySelected ? "true" : "false");

                var previewTitles = [];
                var maxTitles = Math.min(3, dayItems.length);
                for (var pt = 0; pt < maxTitles; pt++) {
                  previewTitles.push(dayItems[pt].name || "Listing");
                }
                var suffix = dayItems.length > maxTitles ? (", +" + (dayItems.length - maxTitles) + " more") : "";
                var noun = dayItems.length === 1 ? "listing" : "listings";
                var tipStr = formatHumanDate(isoStr) + ": " + dayItems.length + " " + noun + " - " + previewTitles.join(", ") + suffix;
                dBtn.title = tipStr;
                dBtn.setAttribute("aria-label", tipStr);

                dBtn.addEventListener("click", function () {
                  if (state.calDay === isoStr) {
                    state.calDay = null;
                    state.calMonth = null;
                  } else {
                    state.calDay = isoStr;
                    state.calMonth = monthIdx;
                  }
                  renderList();
                  audit.push("calendar_day", { mode: mode, date: state.calDay });
                });
                daysGrid.appendChild(dBtn);
              } else {
                var dSpan = el("span", isToday ? "ck-cal-day is-today" : "ck-cal-day", String(dVal));
                daysGrid.appendChild(dSpan);
              }
            })(dayNum);
          }

          card.appendChild(daysGrid);
          gridEl.appendChild(card);
        })(mo);
      }

      if (gridEl.childNodes.length > 0) {
        calendarEl.appendChild(gridEl);
      }

      // 3. Chronological Dated Listings Below the 12-Month Grid
      var selectedItems;
      var scopeTitle;
      if (state.calDay) {
        selectedItems = (byDay[state.calDay] || []).slice().sort(compareChrono);
        scopeTitle = formatHumanDate(state.calDay) + " (" + selectedItems.length + ")";
      } else if (state.calMonth !== null) {
        selectedItems = (byMonthItems[state.calMonth] || []).slice().sort(compareChrono);
        scopeTitle = MONTH_NAMES[state.calMonth] + " " + activeYear + " (" + selectedItems.length + ")";
      } else {
        selectedItems = yearItems.slice().sort(compareChrono);
        scopeTitle = activeYear + " dated " + cfg.nounPlural + " (" + selectedItems.length + ")";
      }

      var resultsWrap = el("div", "ck-cal-results");
      var resultsHead = el("div", "ck-cal-results__head");
      resultsHead.appendChild(el("h3", "ck-cal-results__title", scopeTitle));
      if (state.calMonth !== null || state.calDay !== null) {
        var showAllBtn = el("button", "ck-btn ck-btn--compact", "All " + activeYear);
        showAllBtn.type = "button";
        showAllBtn.addEventListener("click", function () {
          state.calMonth = null;
          state.calDay = null;
          renderList();
        });
        resultsHead.appendChild(showAllBtn);
      }
      resultsWrap.appendChild(resultsHead);

      if (selectedItems.length > 0) {
        var calList = el("ol", "ck-list ck-list--list");
        populateListNode(calList, selectedItems);
        resultsWrap.appendChild(calList);
      } else {
        var emptyMsg = state.calDay
          ? ("No dated " + cfg.nounPlural + " on " + formatHumanDate(state.calDay) + ".")
          : (state.calMonth !== null
            ? ("No dated " + cfg.nounPlural + " in " + MONTH_NAMES[state.calMonth] + " " + activeYear + ".")
            : ("No dated " + cfg.nounPlural + " in " + activeYear + " match the current filters."));
        resultsWrap.appendChild(el("div", "ck-empty", emptyMsg));
      }

      // Compact collapsed note for undated / check-site items (auto-open when year has 0 dated items)
      state.undatedItemsCache = undatedItems;
      state.undatedRendered = false;
      if (undatedItems.length > 0) {
        var undatedFold = el("details", "ck-past-fold ck-cal-undated");
        var undatedSummary = el("summary", "ck-past-fold__summary", "Undated or check-site " + cfg.nounPlural + " (" + undatedItems.length + ")");
        var undatedBody = el("div", "ck-past-fold__body");
        var undatedList = el("ol", "ck-list ck-list--list");
        undatedBody.appendChild(undatedList);
        undatedFold.appendChild(undatedSummary);
        undatedFold.appendChild(undatedBody);
        undatedFold.addEventListener("toggle", function () {
          if (undatedFold.open && !state.undatedRendered && state.undatedItemsCache.length > 0) {
            populateListNode(undatedList, state.undatedItemsCache);
            state.undatedRendered = true;
          }
        });
        if (yearItems.length === 0) {
          undatedFold.open = true;
          populateListNode(undatedList, state.undatedItemsCache);
          state.undatedRendered = true;
        }
        resultsWrap.appendChild(undatedFold);
      }

      calendarEl.appendChild(resultsWrap);

      state.visibleExportItems = selectedItems.length > 0 ? selectedItems : undatedItems;

      var calSummaryText = yearItems.length + " dated " + cfg.nounPlural + " in " + activeYear;
      if (state.calDay) {
        calSummaryText = selectedItems.length + " " + cfg.nounPlural + " on " + formatHumanDate(state.calDay) + " (" + yearItems.length + " in " + activeYear + ")";
      } else if (state.calMonth !== null) {
        calSummaryText = selectedItems.length + " " + cfg.nounPlural + " in " + MONTH_NAMES[state.calMonth] + " " + activeYear + " (" + yearItems.length + " in " + activeYear + ")";
      }
      if (undatedItems.length > 0) {
        calSummaryText += " (" + undatedItems.length + " undated below)";
      }
      if (state.totalExpected > state.items.length) {
        calSummaryText += " (loading " + state.items.length + " of " + state.totalExpected + ")";
      }
      summaryCount.textContent = calSummaryText;
      summaryMeta.textContent = formatTorontoTimestamp(state.generatedUtc, state.today);
    }

    function renderList() {
      var parts = getPartitionedItems();
      if (state.viewMode === "calendar") {
        renderCalendarView(parts);
        return;
      }

      calendarEl.hidden = true;
      listEl.hidden = false;

      var liveItems = parts.live;
      var pastItems = parts.past;
      var isFiltered = hasActiveUserFilters();
      var totalLoaded = state.items.length;

      state.pastItemsCache = pastItems;
      state.pastRendered = false;
      pastListEl.innerHTML = "";

      if (state.statusFilter === "past") {
        populateListNode(listEl, pastItems);
        pastFold.hidden = true;
        pastFold.open = false;
        emptyEl.hidden = pastItems.length > 0;
        state.visibleExportItems = pastItems;

        var pastText = pastItems.length + " past and closed " + cfg.nounPlural;
        if (state.totalExpected > totalLoaded) {
          pastText += " (loading " + totalLoaded + " of " + state.totalExpected + ")";
        }
        summaryCount.textContent = pastText;
      } else if (state.statusFilter === "open" || state.statusFilter === "ongoing") {
        populateListNode(listEl, liveItems);
        pastFold.hidden = true;
        pastFold.open = false;
        emptyEl.hidden = liveItems.length > 0;
        state.visibleExportItems = liveItems;

        var lbl = state.statusFilter === "open" ? cfg.openLabel.toLowerCase() : cfg.ongoingLabel.toLowerCase();
        var subText = liveItems.length + " " + lbl + " " + cfg.nounPlural;
        if (state.totalExpected > totalLoaded) {
          subText += " (loading " + totalLoaded + " of " + state.totalExpected + ")";
        }
        summaryCount.textContent = subText;
      } else {
        // Default "active" view: render ALL live listings immediately, collapse ALL past/closed below
        populateListNode(listEl, liveItems);
        state.visibleExportItems = liveItems.length > 0 ? liveItems : pastItems;

        if (pastItems.length > 0) {
          pastFold.hidden = false;
          pastSummary.textContent = "Past and closed listings (" + pastItems.length + ")";
          var shouldAutoOpen = (liveItems.length === 0 && pastItems.length > 0);
          if (!state.userToggledPast) {
            pastFold.open = shouldAutoOpen;
          }
          if (pastFold.open) {
            populateListNode(pastListEl, pastItems);
            state.pastRendered = true;
          }
        } else {
          pastFold.hidden = true;
          pastFold.open = false;
        }

        emptyEl.hidden = (liveItems.length > 0 || pastItems.length > 0);

        var countText = "";
        if (isFiltered) {
          countText = liveItems.length + " matching live " + cfg.nounPlural;
          if (pastItems.length > 0) {
            countText += " (" + pastItems.length + " past/closed matches below)";
          }
        } else {
          countText = liveItems.length + " open and ongoing " + cfg.nounPlural;
          if (pastItems.length > 0) {
            countText += " (" + pastItems.length + " past/closed collapsed below)";
          }
        }
        if (state.totalExpected > totalLoaded) {
          countText += " (loading " + totalLoaded + " of " + state.totalExpected + ")";
        }
        summaryCount.textContent = countText;
      }

      summaryMeta.textContent = formatTorontoTimestamp(state.generatedUtc, state.today);
    }

    function loadRemainingEventChunks(chunks) {
      if (state.loadingMoreChunks || chunks.length <= 1) return;
      state.loadingMoreChunks = true;
      var idx = 1;
      function next() {
        if (idx >= chunks.length) {
          state.loadingMoreChunks = false;
          renderList();
          return;
        }
        var c = chunks[idx++];
        loadFeedPayload(state.feedBase, c.key)
          .then(function (data) {
            if (data && Array.isArray(data.items)) {
              for (var k = 0; k < data.items.length; k++) {
                state.items.push(data.items[k]);
              }
            }
            state.chunksLoaded += 1;
            renderList();
            window.setTimeout(next, 25);
          })
          .catch(function () {
            window.setTimeout(next, 50);
          });
      }
      window.setTimeout(next, 40);
    }

    // Initial feed load
    audit.push("card_init", { mode: mode, feedBase: feedBase });

    if (cfg.isAggregate) {
      Promise.all([
        loadFeedPayload(feedBase, "submissions"),
        loadFeedPayload(feedBase, "events_manifest").then(function (man) {
          var ch = Array.isArray(man.chunks) && man.chunks.length > 0 ? man.chunks[0].key : "events_chunk_001";
          return loadFeedPayload(feedBase, ch).then(function (c1) {
            return { generated_utc: man.generated_utc, today: man.today, items: c1.items || [] };
          });
        }),
        loadFeedPayload(feedBase, "workshops"),
        loadFeedPayload(feedBase, "book_fairs")
      ]).then(function (arr) {
        var defs = [
          { key: "submissions", label: "Submission", payload: arr[0] },
          { key: "events", label: "Event", payload: arr[1] },
          { key: "workshops", label: "Workshop", payload: arr[2] },
          { key: "book-fairs", label: "Bookfair", payload: arr[3] }
        ];
        var merged = [];
        var provSet = Object.create(null);
        var citySet = Object.create(null);
        var openN = 0, ongoingN = 0, pastN = 0, feeFreeN = 0, paysWritersN = 0;
        var latestGen = "";
        var todayVal = "";

        for (var d = 0; d < defs.length; d++) {
          var p = defs[d].payload || {};
          if (p.generated_utc && p.generated_utc > latestGen) latestGen = p.generated_utc;
          if (p.today && !todayVal) todayVal = p.today;
          var list = Array.isArray(p.items) ? p.items : [];
          for (var j = 0; j < list.length; j++) {
            var copy = Object.assign({}, list[j], {
              _stream: defs[d].key,
              _stream_label: defs[d].label
            });
            // Keep aggregate stream brisk: include all live items + recent past (skip multi-year event archive bloat)
            var isPast = copy.is_past || copy.status_group === "past";
            if (isPast && defs[d].key === "events") continue;
            if (isPast) pastN++;
            else if (copy.status_group === "open") openN++;
            else ongoingN++;
            if (!isPast && copy.fee_free) feeFreeN++;
            if (!isPast && copy.pays_writers) paysWritersN++;
            if (copy.province) provSet[copy.province] = true;
            if (copy.city) citySet[copy.city] = true;
            merged.push(copy);
          }
        }

        merged.sort(function (a, b) {
          var pa = (a.is_past || a.status_group === "past") ? 2 : (a.status_group === "open" ? 0 : 1);
          var pb = (b.is_past || b.status_group === "past") ? 2 : (b.status_group === "open" ? 0 : 1);
          if (pa !== pb) return pa - pb;
          var da = String(a.start_date || a.end_date || "9999-12-31");
          var db = String(b.start_date || b.end_date || "9999-12-31");
          if (da !== db) return da < db ? -1 : 1;
          return String(a.name || "").localeCompare(String(b.name || ""));
        });

        var provs = Object.keys(provSet).sort();
        if (provs.indexOf("Canada") !== -1) {
          provs = ["Canada"].concat(provs.filter(function (x) { return x !== "Canada"; }));
        }
        state.facets = {
          provinces: provs,
          cities: Object.keys(citySet).sort(),
          formats: [],
          counts: { open: openN, ongoing: ongoingN, past: pastN, fee_free: feeFreeN, pays_writers: paysWritersN, total: merged.length }
        };
        state.generatedUtc = latestGen;
        state.today = todayVal;
        state.items = merged;
        state.totalExpected = merged.length;
        populateLocationSelect(state.facets);
        updateFacetCounts();
        syncPills();
        renderList();
        audit.push("feed_loaded", { mode: mode, loaded: merged.length });
      }).catch(function (err) {
        summaryCount.textContent = "Could not load combined Canuckos feeds.";
        emptyEl.textContent = "Feed unavailable (" + (err && err.message ? err.message : "load error") + ").";
        emptyEl.hidden = false;
      });
      return;
    }

    loadFeedPayload(feedBase, cfg.feedKey)
      .then(function (payload) {
        state.facets = payload.facets || null;
        state.generatedUtc = payload.generated_utc || "";
        state.today = payload.today || "";
        state.plrMeta = payload.plr || null;
        if (cfg.showPlrCard && state.plrMeta) {
          renderPlrCard(state.plrMeta);
        }
        if (btnJobsRss && payload.jobs_rss_url) {
          btnJobsRss.href = joinBase(feedBase, String(payload.jobs_rss_url).replace(/^data\//, ""));
        }
        populateLocationSelect(state.facets);
        updateFacetCounts();
        syncPills();

        if (cfg.chunked) {
          var chunks = Array.isArray(payload.chunks) ? payload.chunks : [];
          state.totalExpected = Number(payload.total_items || 0);
          state.chunksTotal = chunks.length;
          if (chunks.length === 0) {
            renderList();
            return;
          }
          return loadFeedPayload(feedBase, chunks[0].key).then(function (firstChunk) {
            state.items = Array.isArray(firstChunk.items) ? firstChunk.items.slice() : [];
            state.chunksLoaded = 1;
            renderList();
            audit.push("feed_loaded", { mode: mode, loaded: state.items.length, total: state.totalExpected });
            loadRemainingEventChunks(chunks);
          });
        } else {
          state.items = Array.isArray(payload.items) ? payload.items.slice() : [];
          state.totalExpected = state.items.length;
          updateFacetCounts();
          renderList();
          audit.push("feed_loaded", { mode: mode, loaded: state.items.length });
        }
      })
      .catch(function (err) {
        summaryCount.textContent = "Could not load directory feed.";
        emptyEl.textContent = "Feed unavailable (" + (err && err.message ? err.message : "load error") + ").";
        emptyEl.hidden = false;
      });
  }

  function boot() {
    var nodes = document.querySelectorAll("[data-canuckos-mode]");
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].getAttribute("data-canuckos-mounted") === "1") continue;
      nodes[i].setAttribute("data-canuckos-mounted", "1");
      mountCanuckosCard(nodes[i]);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
