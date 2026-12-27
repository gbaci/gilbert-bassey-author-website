// Homepage: swipeable reviews and the announcement video.
(function () {
  // Reviews. Swiping is built into the browser; this adds the arrows and the dots. It never moves on its own.
  const box = document.querySelector(".reviews");
  if (box) {
    const track = box.querySelector(".track");
    const steps = box.querySelector(".steps");
    const dots = steps.querySelector(".dots");
    const count = track.children.length;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    for (let i = 0; i < count; i++) dots.appendChild(document.createElement("span"));

    function current() { return Math.round(track.scrollLeft / track.clientWidth); }
    function mark() {
      const now = current();
      Array.from(dots.children).forEach(function (d, i) { d.classList.toggle("on", i === now); });
    }
    function go(step) {
      const to = (current() + step + count) % count;
      track.scrollTo({ left: to * track.clientWidth, behavior: calm.matches ? "auto" : "smooth" });
    }
    steps.querySelector(".prev").addEventListener("click", function () { go(-1); });
    steps.querySelector(".next").addEventListener("click", function () { go(1); });
    track.addEventListener("scroll", mark, { passive: true });
    steps.hidden = false;
    mark();
  }

  // Video: our play button until it starts, then the normal controls.
  const film = document.querySelector(".film");
  if (film) {
    const video = film.querySelector("video");
    const play = film.querySelector("button");
    video.controls = false;
    play.hidden = false;
    play.addEventListener("click", function () {
      play.hidden = true;
      video.controls = true;
      video.focus();
      const started = video.play();
      if (started) started.catch(function () { /* the normal controls are there to try again */ });
    });
  }
})();
