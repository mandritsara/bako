// Shared analytics, events and lesson extras (see /site.js)
(function loadSiteJs() {
  if (document.querySelector('script[src^="/site.js"]')) return;
  var s = document.createElement("script");
  s.src = "/site.js?v=1";
  document.head.appendChild(s);
})();

// ------------------------------------------------------
// Remember that this lesson was opened, for the progress
// shown on the track page (same key format as script.js)
// ------------------------------------------------------
(function recordLessonVisit() {
  try {
    const key = decodeURI(location.pathname)
      .replace(/^\/bako(?=\/)/, "").replace(/\.(html|pdf)$/i, "").toLowerCase();
    const progress = JSON.parse(localStorage.getItem("bako-progress")) || {};
    progress[key] = Date.now();
    localStorage.setItem("bako-progress", JSON.stringify(progress));
  } catch (e) {}
})();

document.addEventListener("DOMContentLoaded", () => {
  loadHeaderFooter();
});

// ------------------------------------------------------
// Load header.html and footer.html from the SAME folder
// as the current grammar page
// ------------------------------------------------------
function loadHeaderFooter() {
  const header = document.getElementById("header");
  const footer = document.getElementById("footer");

  // Load header
  if (header) {
    fetch("./header.html")
      .then(response => {
        if (!response.ok) throw new Error("Header not found");
        return response.text();
      })
      .then(html => {
        header.innerHTML = html;
      })
      .catch(err => console.error("HEADER LOAD ERROR:", err));
  }

  // Load footer
  if (footer) {
    fetch("./footer.html")
      .then(response => {
        if (!response.ok) throw new Error("Footer not found");
        return response.text();
      })
      .then(html => {
        footer.innerHTML = html;
      })
      .catch(err => console.error("FOOTER LOAD ERROR:", err));
  }
}

