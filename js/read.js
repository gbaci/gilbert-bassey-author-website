// A Decent Man reading page: chapter menu, remembering the reader's place, and the sign-up step.
(function () {
  const KEY = "adm-reading", body = document.body, $ = function (id) { return document.getElementById(id); };
  let mem = {};
  try { mem = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) {} }
  if (/[?&]open=1/.test(location.search)) { mem.open = true; save(); }   // the link in the email
  if (mem.open) body.classList.remove("shut");

  const links = Array.from(document.querySelectorAll("#toc a"));
  const chapters = Array.from(document.querySelectorAll(".ch"));
  const toc = $("toc"), open = $("open");
  let now = -1, ready = false, busy = false;

  function menu(on) { toc.classList.toggle("open", on); open.setAttribute("aria-expanded", String(on)); }
  open.addEventListener("click", function () { menu(!toc.classList.contains("open")); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") menu(false); });

  links.forEach(function (a) {
    a.addEventListener("click", function (e) {
      e.preventDefault();
      menu(false);
      const c = chapters[+a.dataset.c];
      (c.offsetParent ? c : $("gate")).scrollIntoView();   // chapters past the sign-up lead to the sign-up
    });
  });

  // Where the reader is: the chapter for the menu, the paragraph for coming back.
  function place() {
    busy = false;
    let at = 0;
    chapters.forEach(function (c, i) { if (c.offsetParent && c.getBoundingClientRect().top < 160) at = i; });
    if (at !== now) {
      now = at;
      links.forEach(function (a, i) {
        a.classList.toggle("on", i === at);
        if (i === at) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
      });
      $("now").textContent = links[at].querySelector("span").textContent;
      toc.scrollTop = Math.max(0, links[at].offsetTop - 200);
    }
    const max = document.documentElement.scrollHeight - innerHeight;
    $("line").style.transform = "scaleX(" + (max > 0 ? Math.min(1, scrollY / max) : 0) + ")";
    if (!ready || scrollY < 400) return;
    const kids = chapters[at].children;
    let p = 0;
    for (let i = 0; i < kids.length; i++) if (kids[i].getBoundingClientRect().top < 160) p = i;
    mem.c = at; mem.p = p; save();
  }
  addEventListener("scroll", function () { if (!busy) { busy = true; requestAnimationFrame(place); } }, { passive: true });

  const old = (mem.c > 0 || mem.p > 2) && chapters[mem.c];
  if (old && old.offsetParent) {
    const spot = old.children[mem.p] || old, b = $("back");
    b.querySelector("span").textContent = links[mem.c].querySelector("span").textContent;
    b.hidden = false;
    b.querySelector("a").addEventListener("click", function (e) { e.preventDefault(); spot.scrollIntoView(); });
  }
  place();
  ready = true;

  // The sign-up goes to Netlify Forms, then netlify/functions/submission-created adds it to MailerLite.
  $("gf").addEventListener("submit", function (e) {
    e.preventDefault();
    const form = this, go = $("g-go"), err = $("g-err");
    const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);   // testing on this computer sends nothing
    go.disabled = true; go.textContent = "OPENING…"; err.textContent = "";
    (local ? Promise.resolve({ ok: true }) : fetch("/", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(new FormData(form)).toString()
    })).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      try { if (window.fbq) fbq("track", "Lead", { content_name: "a decent man chapters" }); if (window.ttq) ttq.track("SubmitForm"); if (window.gtag) gtag("event", "Lead", { content_name: "a decent man chapters" }); } catch (x) {}
      mem.open = true; save();
      body.classList.remove("shut");
      $("rest").querySelector(".ch").scrollIntoView();
      place();
    }).catch(function () {
      go.disabled = false; go.textContent = "KEEP READING";
      err.textContent = "that didn’t go through. please check your connection and try again.";
    });
  });
})();
