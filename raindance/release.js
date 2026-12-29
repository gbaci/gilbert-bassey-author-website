/* Ali: Raindance release pages: shared behaviour (launch phase, tracking, links, accordions).
   Loaded in <head> so the phase class is on <html> before the page paints. */

(function () {
  // "auto" switches at 1 January 2027, 00:00 WAT. Force with "before" or "after".
  // For QA, add ?phase=before or ?phase=after to any page URL.
  const PHASE = "auto";

  // Free-copy points stop counting on this date, written as it should read on the page
  // (e.g. "31 January 2027"). Empty hides every [data-needs-close] line.
  const POINTS_CLOSE = "31 January 2027";

  const LAUNCH = Date.parse("2027-01-01T00:00:00+01:00");

  let forced = "";
  try { forced = new URLSearchParams(location.search).get("phase") || ""; } catch (e) {}
  if (forced !== "before" && forced !== "after") forced = PHASE === "auto" ? "" : PHASE;

  const now = Date.now();
  const after = forced ? forced === "after" : now >= LAUNCH;
  // Print copies stay signed after launch (Gilbert, 29 Dec 2026). To end signing one day,
  // set this to false and every .signed-only line hides.
  const signed = true;

  const root = document.documentElement;
  root.classList.add(after ? "is-after" : "is-before");
  if (!signed) root.classList.add("is-unsigned");

  // Where this visitor came from (29 Dec 2026), so an order is credited even when the link loses its tag.
  // 1. ?src= in the link (every ad has one): used, and saved on this phone for 30 days.
  // 2. A tag saved on an earlier visit: used with "_ret" added (they came back later, e.g. s2_ig_ret).
  // 3. A Facebook/Instagram link with no tag (a shared post, a bio link): "meta_untagged".
  // 4. The site that sent them, when the phone says: ref_ig, ref_fb, ref_wa, ref_google, ref_x, ref_tt, ref_<site>.
  // A saved ad tag is never replaced by 3 or 4; only a new ?src= replaces it.
  function source() {
    const KEY = "rd_src", DAYS = 30;
    const clean = function (v) { return String(v || "").replace(/[^\w.-]/g, "").slice(0, 40); };
    const save = function (v) { try { localStorage.setItem(KEY, JSON.stringify({ s: v, t: Date.now() })); } catch (e) {} };
    let qs;
    try { qs = new URLSearchParams(location.search); } catch (e) { return ""; }
    const tag = clean(qs.get("src")).replace(/_ret$/, "");
    if (tag) { save(tag); return clean(qs.get("src")); }
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {}
    if (saved && saved.s && Date.now() - saved.t < DAYS * 864e5) return clean(saved.s + "_ret");
    let found = "";
    if (qs.has("fbclid")) found = "meta_untagged";
    else {
      let host = "";
      try { host = new URL(document.referrer).hostname.replace(/^www\./, ""); } catch (e) {}
      if (host && !/(^|\.)gilbertbassey\.com$|^localhost$|^127\./.test(host)) {
        const known = [[/instagram/, "ig"], [/facebook|fb\.com|messenger/, "fb"], [/whatsapp|wa\.me/, "wa"],
          [/google/, "google"], [/(^|\.)t\.co$|twitter|(^|\.)x\.com$/, "x"], [/tiktok/, "tt"], [/threads/, "threads"]];
        const hit = known.find(function (k) { return k[0].test(host); });
        found = "ref_" + (hit ? hit[1] : host.split(".").slice(-2, -1)[0] || host);
      }
    }
    found = clean(found);
    if (found) save(found);
    return found;
  }
  const SRC = source();

  // Pixels: Meta standard events go through "track", everything else through "trackCustom".
  const META_STANDARD = { ViewContent: 1, InitiateCheckout: 1, AddPaymentInfo: 1, Lead: 1, Purchase: 1 };
  const TIKTOK_NAMES = { Lead: "SubmitForm", Purchase: "CompletePayment" };
  // eventId (optional): the same id sent twice is counted once by Meta and TikTok (used for Purchase).
  function track(name, params, eventId) {
    params = Object.assign({ content_id: "ali-raindance" }, params);
    try {
      if (window.fbq) eventId ? fbq(META_STANDARD[name] ? "track" : "trackCustom", name, params, { eventID: eventId })
        : fbq(META_STANDARD[name] ? "track" : "trackCustom", name, params);
      if (window.ttq) eventId ? ttq.track(TIKTOK_NAMES[name] || name, params, { event_id: eventId })
        : ttq.track(TIKTOK_NAMES[name] || name, params);
      if (window.gtag) gtag("event", name, params);
    } catch (e) { /* tracking must never break the page */ }
  }

  // Point a link at a URL, or make it say "Coming soon" when the URL isn't ready yet.
  function wire(el, url) {
    if (url) {
      el.href = url;
      if (/^https?:/.test(url)) { el.target = "_blank"; el.rel = "noopener"; }
      return true;
    }
    el.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (el.dataset.busy) return;
      el.dataset.busy = "1";
      const label = el.querySelector("[data-label]") || el;
      const original = label.textContent;
      label.textContent = "Coming soon";
      setTimeout(function () { label.textContent = original; delete el.dataset.busy; }, 1600);
    });
    return false;
  }

  // Accordions: one item open per group, the +/− sign swaps.
  function accordion(group) {
    const items = Array.from(group.querySelectorAll(".acc-item"));
    function set(item, open) {
      item.querySelector(".acc-q").setAttribute("aria-expanded", String(open));
      item.querySelector(".acc-a").hidden = !open;
      item.querySelector(".acc-sign").textContent = open ? "−" : "+";
    }
    items.forEach(function (item) {
      item.querySelector(".acc-q").addEventListener("click", function () {
        const wasOpen = !item.querySelector(".acc-a").hidden;
        items.forEach(function (other) { set(other, false); });
        if (!wasOpen) set(item, true);
      });
    });
  }

  // Phase copy: data-after / data-after-href swap after launch; data-unsigned swaps once signing ends.
  function applyPhase() {
    if (after) {
      document.querySelectorAll("[data-after]").forEach(function (el) { el.textContent = el.dataset.after; });
      document.querySelectorAll("[data-after-href]").forEach(function (el) { el.href = el.dataset.afterHref; });
    } else if (!signed) {
      document.querySelectorAll("[data-unsigned]").forEach(function (el) { el.textContent = el.dataset.unsigned; });
    }
    document.querySelectorAll("[data-points-close]").forEach(function (el) { el.textContent = POINTS_CLOSE; });
    document.querySelectorAll("[data-needs-close]").forEach(function (el) { el.hidden = !POINTS_CLOSE; });
    document.querySelectorAll("[data-accordion]").forEach(accordion);
  }

  window.RD = { after: after, signed: signed, track: track, wire: wire, pointsClose: POINTS_CLOSE, src: SRC };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", applyPhase);
  else applyPhase();
})();
