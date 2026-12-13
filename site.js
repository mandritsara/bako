// ------------------------------------------------------------------
// site.js: shared by every page. Loaded by script.js (root pages),
// grammar.js / theme.js / introduction.js (lesson pages) and quiz.js.
//
//  1. Google Analytics, loaded exactly once per page
//  2. Events: audio_play, audio_complete, pdf_download, lesson_nav,
//     tutor_message, video_play, lesson_feedback
//  3. On lesson pages: a "Next lesson" card, a link to the AI tutor
//     and a "Was this lesson helpful?" widget, added after the lesson.
//     Nothing inside the lesson itself is changed.
//
// Nothing personal is stored or sent: no message text, no names.
// ------------------------------------------------------------------
(function () {
  if (window.__BAKO_SITE__) return;
  window.__BAKO_SITE__ = true;

  var GA_ID = "G-DG828TL4V1";

  // ---------- 1. Google Analytics (once) ----------
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== "function") {
    window.gtag = function () { window.dataLayer.push(arguments); };
  }
  // Pages with the inline snippet in <head> already have it: don't load it twice.
  if (!document.querySelector('script[src*="googletagmanager.com/gtag/js"]')) {
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + GA_ID;
    document.head.appendChild(s);
    window.gtag("js", new Date());
    window.gtag("config", GA_ID);
  }

  function track(name, params) {
    try { window.gtag("event", name, params || {}); } catch (e) {}
  }

  // ---------- helpers ----------
  // "/bako/theme/theme%202%20the%20house.pdf" → "/theme/theme 2 the house.pdf"
  function cleanPath(url) {
    try {
      var p = decodeURI(new URL(url, location.href).pathname);
      return p.replace(/^\/bako(?=\/)/, "");
    } catch (e) { return String(url); }
  }
  function fileName(url) { return cleanPath(url).split("/").pop(); }
  // Same key format as script.js and the folder scripts
  function lessonKey(url) { return cleanPath(url).replace(/\.(html|pdf)$/i, "").toLowerCase(); }
  function store(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; }
  }
  function keep(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  var here = cleanPath(location.href);
  var FOLDERS = { grammar: "Grammar Lessons", theme: "Thematic Lessons", introduction: "Introductory Lessons" };
  var TRACK_PAGES = { grammar: "/grammar.html", theme: "/themes.html", introduction: "/introduction.html" };
  var folder = (here.match(/^\/(grammar|theme|introduction)\/[^/]+\.html$/i) || [])[1];
  folder = folder ? folder.toLowerCase() : null;
  var isLesson = !!folder && !/\/(header|footer|index)\.html$/i.test(here);

  // ---------- lessons.json, in order ----------
  var lessonsPromise = null;
  function lessons() {
    if (!lessonsPromise) {
      lessonsPromise = fetch("/lessons.json")
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (data) {
          var out = {};
          (data.lessons || []).forEach(function (cat) {
            out[cat.category] = (cat.links || []).map(function (l) {
              // Old github.io or absolute bako.blog links → root paths
              var pdf = l.url.replace(/^https?:\/\/(mandritsara\.github\.io\/bako|(www\.)?bako\.blog)\//i, "/");
              return { title: l.title, pdf: pdf, html: pdf.replace(/\.pdf$/i, ".html"), key: lessonKey(pdf) };
            });
          });
          return out;
        })
        .catch(function () { return {}; });
    }
    return lessonsPromise;
  }

  // ---------- 2. Events ----------
  // Audio: media events don't bubble, so listen in the capture phase (covers players added later too)
  var played = typeof WeakSet === "function" ? new WeakSet() : null;
  function clip(audio) {
    var src = audio.currentSrc || audio.src || (audio.querySelector("source") || {}).src || "";
    return fileName(src);
  }
  document.addEventListener("play", function (e) {
    var a = e.target;
    if (!a || a.tagName !== "AUDIO") return;
    if (played) { if (played.has(a)) return; played.add(a); } // count the first play, not every resume
    track("audio_play", { lesson: here, clip: clip(a) });
  }, true);
  document.addEventListener("ended", function (e) {
    var a = e.target;
    if (!a || a.tagName !== "AUDIO") return;
    track("audio_complete", { lesson: here, clip: clip(a) });
  }, true);

  // Links: PDFs and moves between lessons
  document.addEventListener("click", function (e) {
    var a = e.target.closest ? e.target.closest("a[href]") : null;
    if (!a) return;
    var href = a.getAttribute("href") || "";
    if (/^(#|mailto:|javascript:)/i.test(href)) return;
    var target = cleanPath(a.href);

    if (/\.pdf$/i.test(target)) {
      track("pdf_download", { file: fileName(a.href), lesson: here });
    }

    if (isLesson && /^\/(grammar|theme|introduction)\/[^/]+\.(html|pdf)$/i.test(target)
        && target.replace(/\.pdf$/i, ".html").toLowerCase() !== here.toLowerCase()) {
      var via = a.closest(".bako-next") ? "next_card" : a.classList.contains("bako-next-own") ? "next_button" : "page";
      lessons().then(function (all) {
        var list = all[FOLDERS[folder]] || [];
        var from = indexOf(list, here), to = indexOf(list, target);
        var direction = from < 0 || to < 0 ? "other" : to === from + 1 ? "next" : to === from - 1 ? "previous" : to > from ? "forward" : "back";
        track("lesson_nav", { from: here, to: target, direction: direction, via: via, lesson: here });
      });
    }
  }, true);

  function indexOf(list, path) {
    var k = lessonKey(path);
    for (var i = 0; i < list.length; i++) if (list[i].key === k) return i;
    return -1;
  }

  // AI tutors: count messages sent (never their text) and the current mode
  function watchTutor() {
    var tutor = /bako-chat\.html$/i.test(here) ? "tsimihety" : /malagasy-chat\.html$/i.test(here) ? "malagasy" : null;
    if (!tutor || typeof window.sendMessage !== "function") return;
    var send = window.sendMessage;
    window.sendMessage = function () {
      var box = document.getElementById("userInput");
      var btn = document.getElementById("sendBtn");
      if (box && box.value.trim() && !(btn && btn.disabled)) {
        var mode = document.querySelector(".mode-btn.active");
        track("tutor_message", { tutor: tutor, mode: mode ? mode.textContent.trim() : "" });
      }
      return send.apply(this, arguments);
    };
  }

  // Videos page: the players only load when someone presses play (see videos.html)
  document.addEventListener("click", function (e) {
    var v = e.target.closest ? e.target.closest("[data-video-id]") : null;
    if (v) track("video_play", { video: v.getAttribute("data-video-title") || v.getAttribute("data-video-id"), lesson: here });
  }, true);

  // ---------- 3. Lesson pages: next lesson, tutor link, feedback ----------
  function lessonExtras() {
    var main = document.querySelector("main");
    if (!isLesson || !main || document.querySelector(".bako-after")) return;

    var box = el("section", "bako-after");
    box.setAttribute("aria-label", "What next");
    main.appendChild(box);

    function tutorLink() {
      var tutor = el("a", "bako-tutor-link", "Practise this with the AI tutor");
      tutor.href = "/bako-chat.html";
      var ti = el("i", "fa-solid fa-comments");
      ti.setAttribute("aria-hidden", "true");
      tutor.insertBefore(ti, tutor.firstChild);
      return tutor;
    }

    lessons().then(function (all) {
      var list = all[FOLDERS[folder]] || [];
      var i = indexOf(list, here);
      var next = i >= 0 ? list[i + 1] : null;

      var card = el("div", "bako-next");
      if (next) {
        var m = next.title.match(/^(Lesson\s+[\w-]+)\s*-?\s*(.*)$/i);
        card.appendChild(el("p", "bako-next-kicker", "Up next"));
        card.appendChild(el("p", "bako-next-title", m ? m[1] + " · " + m[2] : next.title));

        // The lesson's own next link already goes there: make it the prominent
        // button instead of adding a second one
        var own = Array.prototype.filter.call(main.querySelectorAll("a[href]"), function (a) {
          return !box.contains(a) && lessonKey(a.href) === next.key;
        }).pop();
        if (own) {
          own.classList.add("bako-next-own");
          card.classList.add("no-btn");
          card.appendChild(tutorLink());
          box.insertBefore(card, box.firstChild);
          return;
        }

        var go = el("a", "bako-next-btn", "Next lesson");
        go.href = next.html;
        var icon = el("i", "fa-solid fa-chevron-right");
        icon.setAttribute("aria-hidden", "true");
        go.appendChild(icon);
        card.appendChild(go);
        // Use the PDF if this lesson has no web page yet
        fetch(next.html, { method: "HEAD" }).then(function (r) {
          if (!r.ok) { go.href = next.pdf; go.firstChild.textContent = "Next lesson (PDF)"; }
        }).catch(function () {});
      } else {
        card.appendChild(el("p", "bako-next-kicker", "You have reached the last lesson in this track."));
        var back = el("a", "bako-next-btn", "All " + FOLDERS[folder].toLowerCase());
        back.href = TRACK_PAGES[folder];
        card.appendChild(back);
      }

      card.appendChild(tutorLink());
      box.insertBefore(card, box.firstChild);
    });

    // Feedback, asked once per lesson
    var key = lessonKey(here);
    var votes = store("bako-feedback", {});
    if (votes[key]) return;
    var fb = el("div", "bako-feedback");
    fb.appendChild(el("span", "bako-feedback-q", "Was this lesson helpful?"));
    [["helpful", "👍", "Yes, helpful"], ["not_helpful", "👎", "Not helpful"]].forEach(function (v) {
      var b = el("button", "bako-feedback-btn", v[1]);
      b.type = "button";
      b.setAttribute("aria-label", v[2]);
      b.addEventListener("click", function () {
        var all = store("bako-feedback", {});
        all[key] = v[0];
        keep("bako-feedback", all);
        track("lesson_feedback", { lesson: here, value: v[0] });
        fb.textContent = "";
        fb.appendChild(el("span", "bako-feedback-q", "Thanks!"));
      });
      fb.appendChild(b);
    });
    box.appendChild(fb);
  }

  function init() { watchTutor(); lessonExtras(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
