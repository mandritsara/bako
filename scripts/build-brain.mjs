#!/usr/bin/env node
// Builds the lesson part of bako-brain.txt (the Tsimihety tutor's knowledge base) from the
// published HTML lessons in grammar/, theme/ and introduction/. No dependencies.
//
//   node scripts/build-brain.mjs                write it into bako-brain.txt, between the markers
//   node scripts/build-brain.mjs --out FILE     write only the generated block to FILE
//   node scripts/build-brain.mjs --only grammar8,theme13   limit to some lessons (for checking)
//   node scripts/build-brain.mjs --full         every item of every lesson (about 10x larger)
//
// Lessons are only read, never changed. Everything outside the markers in bako-brain.txt is
// kept exactly as it is. Lesson order comes from lessons.json.
//
// Dialect labels: [TSM] Tsimihety, [OFF] Official Malagasy, [?] not marked in the lesson.
// They come from what the lesson itself marks: red = Tsimihety and blue = Official (worked
// out from each page's own <style> and inline colours), class names such as word-tsm / v-off,
// table headings such as "Singular (Tsm)", and text tags "(tsm)", "(off)", "Tsm: …".
// A form with no mark is labelled from its partner only when it is written next to a marked
// form in the same item ("io lehilahy io (Tsm: io lalahy io)"); otherwise it stays [?].

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const START = "<!-- AUTO-GENERATED FROM LESSONS: START -->";
const END = "<!-- AUTO-GENERATED FROM LESSONS: END -->";
const SITE = "https://bako.blog";

// ---------------------------------------------------------------- HTML parsing
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW = new Set(["script", "style", "textarea"]);
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", laquo: "«", raquo: "»", eacute: "é", egrave: "è", ecirc: "ê",
  ocirc: "ô", acirc: "â", agrave: "à", icirc: "î", ccedil: "ç", rarr: "→", larr: "←", times: "×", middot: "·", bull: "•" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
  : ENT[e.toLowerCase()] ?? m);

function parse(html) {
  const root = { tag: "#root", attrs: {}, children: [], parent: null };
  let cur = root, i = 0;
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/?([a-zA-Z][\w-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (m.index > i) cur.children.push({ text: decode(html.slice(i, m.index)), parent: cur });
    i = re.lastIndex;
    if (!m[1]) continue; // comment / doctype
    const tag = m[1].toLowerCase();
    if (m[0][1] === "/") {
      let n = cur;
      while (n && n.tag !== tag) n = n.parent;
      if (n) cur = n.parent || root;
      continue;
    }
    const attrs = {};
    for (const a of m[2].matchAll(/([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g))
      attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? "");
    const el = { tag, attrs, children: [], parent: cur };
    cur.children.push(el);
    if (RAW.has(tag)) {
      const close = html.toLowerCase().indexOf("</" + tag, i);
      el.children.push({ text: html.slice(i, close < 0 ? html.length : close), parent: el });
      i = re.lastIndex = close < 0 ? html.length : html.indexOf(">", close) + 1;
    } else if (!VOID.has(tag) && !m[3]) cur = el;
  }
  if (i < html.length) cur.children.push({ text: decode(html.slice(i)), parent: cur });
  return root;
}

const isEl = (n) => n && n.tag;
const cls = (n) => (n.attrs?.class || "").split(/\s+/).filter(Boolean);
function* walk(n) { yield n; for (const c of n.children || []) yield* walk(c); }
const find = (n, pred) => { for (const x of walk(n)) if (isEl(x) && pred(x)) return x; return null; };
const findAll = (n, pred) => [...walk(n)].filter((x) => isEl(x) && pred(x));
const text = (n) => (n.text != null ? n.text : (RAW.has(n.tag) ? "" : n.children.map(text).join(n.tag === "br" ? " " : "")));
const clean = (s) => s.replace(/\s+/g, " ").replace(/\s+([,.;:!?)])/g, "$1").replace(/\(\s+/g, "(").trim();

// ---------------------------------------------------------------- colours → dialect
function hue(hex) {
  let h = hex.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const [r, g, b] = [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 0.15) return null; // grey / black / white
  let H = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (H * 60 + 360) % 360;
}
function colourDialect(css) {
  const m = /(?:^|;|\s)color\s*:\s*(#[0-9a-f]{3,6}|red|blue|darkred|crimson|navy)\b/i.exec(css || "");
  if (!m) return null;
  const c = m[1].toLowerCase();
  if (["red", "darkred", "crimson"].includes(c)) return "TSM";
  if (["blue", "navy"].includes(c)) return "OFF";
  const h = hue(c);
  if (h == null) return null;
  if (h < 25 || h > 335) return "TSM";
  if (h >= 190 && h <= 250) return "OFF";
  return null;
}
// class name → dialect, from the page's <style> plus name hints
function classMap(doc) {
  const map = {};
  for (const st of findAll(doc, (n) => n.tag === "style")) {
    for (const r of text(st).matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const d = colourDialect(r[2]);
      if (!d) continue;
      for (const sel of r[1].split(",")) {
        const last = sel.trim().split(/[\s>+~]+/).pop() || "";
        const c = (last.match(/\.([\w-]+)/g) || []).pop();
        if (c && !/^(btn|nav|badge|alert|breadcrumb|card|page|header|footer)/.test(c.slice(1))) map[c.slice(1)] ??= d;
      }
    }
  }
  return map;
}
function hintDialect(c) {
  if (/(^|[-_])(tsm|tsimihety)([-_]|$)/i.test(c) || c === "text-danger") return "TSM";
  if (/(^|[-_])(off|official)([-_]|$)/i.test(c)) return "OFF";
  return null;
}
const isEnglishClass = (c) => /(^|[-_])(en|eng|english|translation|meaning|gloss)([-_]|$)/i.test(c);

// ---------------------------------------------------------------- lesson structure
const SKIP_TAGS = new Set(["nav", "audio", "script", "style", "button", "select", "option", "form", "input", "img", "svg", "figure", "iframe"]);
const SKIP_CLASS = /(exercise|quiz|answer|solution|practice|practise|breadcrumb|btn|download|legend|crumbs)/i;
const SKIP_HEADING = /(exercise|practi[cs]e|quiz|answer|test yourself|review|homework|download)/i;
const BLOCK = new Set(["p", "li", "tr", "div", "td", "th", "dd", "dt", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "section", "table", "ul", "ol", "header", "article", "tbody", "thead"]);

function skipped(n) {
  for (let x = n; x && x.tag !== "main"; x = x.parent) {
    if (!isEl(x)) continue;
    if (SKIP_TAGS.has(x.tag) || SKIP_CLASS.test(x.attrs.class || "") || SKIP_CLASS.test(x.attrs.id || "")) return true;
    if (x.attrs.hidden != null || /display\s*:\s*none/.test(x.attrs.style || "")) return true;
  }
  return false;
}

// Section heading that governs a node (nearest preceding h2/h3 in document order)
function headingsInOrder(main) {
  const out = [];
  for (const n of walk(main)) if (isEl(n) && /^h[2-4]$/.test(n.tag)) out.push(n);
  return out;
}

// A unit is a leaf block: one vocabulary line, one table row, one example
let colKinds = new Map();
let rowPeriod = new Map(); // tr → number of columns per item, when the heading repeats ("English | Malagasy | English | Malagasy")
function units(main) {
  const out = [];
  const visit = (n, skip) => {
    if (!isEl(n)) return;
    if (/^h[1-6]$/.test(n.tag)) return;
    if (n.tag === "tr") {
      const cells = n.children.filter((c) => c.tag === "td");
      const per = rowPeriod.get(n);
      if (per && cells.length > per) {
        for (let i = 0; i < cells.length; i += per) {
          const group = cells.slice(i, i + per);
          if (group.some((c) => text(c).trim())) out.push({ tag: "div", attrs: {}, children: group, parent: n, group: true });
        }
        return;
      }
      const own = (c) => findAll(c, (x) => x !== c && (cls(x).some((k) => hintDialect(k) || isEnglishClass(k)) || x.tag === "strong")).length >= 2;
      if (cells.length > 1 && !cells.some((c) => colKinds.has(c)) && cells.every((c) => !text(c).trim() || own(c))) cells.forEach((c) => text(c).trim() && out.push(c));
      else out.push(n);
      return;
    }
    const kids = n.children.filter(isEl);
    const hasBlock = kids.some((k) => BLOCK.has(k.tag) && text(k).trim());
    if (!hasBlock && BLOCK.has(n.tag) && text(n).trim()) { out.push(n); return; }
    kids.forEach((k) => visit(k));
  };
  visit(main);
  return out.filter((u) => !skipped(u));
}

// Runs of text with the dialect / English mark of their nearest marked ancestor
function runs(unit, cmap, colDia) {
  const out = [];
  const markOf = (n) => {
    for (let x = n; x && x !== unit.parent && x.tag !== "tr"; x = x.parent) { // a row's marks live in its cells
      if (!isEl(x)) continue;
      for (const c of cls(x)) {
        if (isEnglishClass(c)) return "EN";
        const d = cmap[c] || hintDialect(c);
        if (d) return d;
      }
      const d = colourDialect(x.attrs.style);
      if (d) return d;
      if ((x.tag === "td" || x.tag === "th") && colDia?.has(x)) return colDia.get(x);
    }
    return null;
  };
  const rec = (n) => {
    if (n.text != null) { if (n.text.trim()) out.push({ t: n.text, d: markOf(n.parent), it: !!(n.parent && /^(em|i)$/.test(n.parent.tag)), b: !!(n.parent && /^(strong|b)$/.test(n.parent.tag)) }); return; }
    if (SKIP_TAGS.has(n.tag) || n.tag === "sup") return;
    if (/^(td|th|div|p|li|br)$/.test(n.tag) && out.length) out.push({ t: " | ", d: "SEP" });
    n.children.forEach(rec);
  };
  rec(unit);
  return out;
}

// Table columns: dialect from the heading row ("Singular (Tsm)", "Official", "English")
function tableColumns(table) {
  const map = new Map();
  const rows = findAll(table, (n) => n.tag === "tr");
  if (!rows.length) return map;
  const head = rows.find((r) => r.children.some((c) => c.tag === "th")) || null;
  if (!head) return map;
  const kinds = head.children.filter((c) => c.tag === "th" || c.tag === "td").flatMap((c) => {
    const t = text(c).toLowerCase(), span = +c.attrs.colspan || 1;
    const k = /tsimihety|\(tsm\)|\btsm\b/.test(t) ? "TSM" : /official|\(off\)|\boff\b/.test(t) ? "OFF" : /english|meaning|translation/.test(t) ? "EN" : null;
    return Array(span).fill(k);
  });
  const hasDia = kinds.includes("TSM") || kinds.includes("OFF");
  for (const r of rows) {
    if (r === head) continue;
    r.children.filter((c) => c.tag === "td" || c.tag === "th").forEach((c, i) => {
      const k = kinds[i] || (hasDia ? "EN" : null);
      if (k) map.set(c, k);
    });
  }
  return map;
}

// ---------------------------------------------------------------- items
const EN_WORDS = /\b(the|a|an|is|are|am|was|were|i|you|he|she|it|we|they|my|your|his|her|our|their|this|that|these|those|what|who|where|when|how|to|of|in|on|for|with|and|or|not|do|does|did|have|has|go|come|be|will|can|me|him|them|us|there|here|please|thank|yes|no|good|morning|evening|day|night|man|woman|child|house|water|rice|eat|drink|big|small)\b/i;
const looksEnglish = (s) => {
  const w = s.toLowerCase().match(/[a-z']+/g) || [];
  if (!w.length) return false;
  const en = w.filter((x) => EN_WORDS.test(x)).length;
  return en / w.length >= 0.34 || (w.length <= 2 && /^(to |a |an |the )/i.test(s));
};
const MG_HINT = /(^|\s)(ny|sy|aho|zaho|izy|ianao|anao|tsy|ve|moa|ary|dia|amin|ho|an'|no|ity|io|iny|ireo|izay|mi|ma|man|mam|mpa|mpi|mp)\S*/i;
const looksMalagasy = (s) => /[a-zàâôêîé]/i.test(s) && !looksEnglish(s) && (MG_HINT.test(s) || /[ôâ]|ny\b|ana\b|aka\b|ina\b|tra\b|gny\b|ka\b|y\b/i.test(s));

function tagged(s) {
  // "Manao bazary (tsm)" → TSM ; "Tsm: zôvy iny" → TSM
  const m = /^(.*?)\s*\((tsm|tsimihety|off|official)\)\s*$/i.exec(s) || /^(?:\(|)\s*(tsm|tsimihety|off|official)\s*[:=]\s*(.*?)\)?$/i.exec(s);
  if (!m) return null;
  const [form, tag] = /^(tsm|tsimihety|off|official)$/i.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]];
  return { t: clean(form), d: /^t/i.test(tag) ? "TSM" : "OFF" };
}

// Turns a unit's runs into { forms: [{d, t}], en }
function item(rs, inRow) {
  const forms = [], en = [];
  // join neighbouring runs with the same mark
  const merged = [];
  for (const r of rs) {
    const last = merged[merged.length - 1];
    if (last && last.d === r.d && r.d !== "SEP" && !(r.b && !last.b)) { last.t += r.t; last.it = last.it && r.it; }
    else merged.push({ ...r });
  }
  let pending = null;
  for (const r of merged) {
    if (r.d === "SEP") { pending = null; continue; }
    let t = clean(r.t);
    if (!t) continue;
    if (/^[A-Z][\w ]{0,12}:$/.test(t) && r.b) continue; // speaker label "A:", "Bako:"
    const lead = /^(?:\)\s*)?(.*?)\(?\s*\b(tsm|off|tsimihety|official)\s*:\s*$/i.exec(t);
    if (lead && r.d !== "EN") { pending = /^t/i.test(lead[2]) ? "TSM" : "OFF"; t = clean(lead[1]); if (!t) continue; }
    else if (pending && r.d == null && (r.b || r.it)) { forms.push({ d: pending, t: t.replace(/^\(|\)$/g, "") }); pending = null; continue; }
    t = t.replace(/^\)\s*/, "");
    if (!t) continue;
    if (r.d === "EN") { en.push(t); continue; }
    if (r.d === "TSM" || r.d === "OFF") {
      const tg = tagged(t);
      if (tg) forms.push(tg);
      else if (/^\(?(tsm|off|tsimihety|official)\)?\.?$/i.test(t)) { /* a bare tag on its own */
        const f = forms[forms.length - 1]; if (f && f.d === "?") f.d = /^\(?t/i.test(t) ? "TSM" : "OFF";
      } else forms.push({ d: r.d, t: t.replace(/^[=:–—-]\s*|\s*[=:–—-]$/g, "") });
      continue;
    }
    // unmarked text: split "X = meaning", "(Tsm: X)", "(off)" tags, parentheses
    t = t.replace(/^[A-Z][a-z]{0,10}\s*:\s+/, ""); // speaker label inside the text
    for (let part of t.split(/\s*(?=\()|(?<=\))\s*/)) {
      part = clean(part);
      if (!part) continue;
      const bare = /^\((tsm|off|tsimihety|official)\)\.?$/i.exec(part);
      if (bare) { const f = forms[forms.length - 1]; if (f) f.d = /^t/i.test(bare[1]) ? "TSM" : "OFF"; continue; }
      const tg = tagged(part.replace(/^\(|\)$/g, "").trim()) || tagged(part);
      if (tg) { forms.push(tg); continue; }
      const eqs = /^(.*?)\s*=\s*(.+)$/.exec(part); // "X = meaning": the right side is the meaning
      if (eqs) { if (eqs[1]) forms.push({ d: "?", t: eqs[1].replace(/^\(|\)$/g, "") }); en.push(eqs[2].replace(/^\(|\)$/g, "")); continue; }
      const eq = /^(.*?)\s*:\s*(.+)$/.exec(part);
      if (eq && looksEnglish(eq[2]) && !looksEnglish(eq[1])) { if (eq[1]) forms.push({ d: "?", t: eq[1] }); en.push(eq[2]); continue; }
      if (eq && !eq[1] && looksEnglish(eq[2])) { en.push(eq[2]); continue; }
      const p = part.replace(/^[=:–—-]\s*|\s*[=:–—-]$/g, "").replace(/^\((.*)\)$/, "$1").trim();
      if (!p || /^[…. ()\-|]+$/.test(p)) continue;
      if (looksEnglish(p)) en.push(p);
      else if (looksMalagasy(p) || r.b || r.it) forms.push({ d: "?", t: p });
    }
  }
  // A form with no mark, written next to a marked one, is the other dialect
  const marked = forms.filter((f) => f.d !== "?");
  if (marked.length && marked.every((f) => f.d === marked[0].d)) {
    const other = marked[0].d === "TSM" ? "OFF" : "TSM";
    const unmarked = forms.filter((f) => f.d === "?");
    const short = (t) => t.split(/\s+/).length <= 4 && !/[.!]$/.test(t);
    if (!inRow && unmarked.length === 1 && forms.length === 2 && short(unmarked[0].t)) unmarked[0].d = other;
  }
  return { forms: forms.filter((f) => f.t.length > 0 && f.t.length < 140), en: clean(en.join("; ")).replace(/^\((.*)\)$/, "$1") };
}

// ---------------------------------------------------------------- per lesson
function lessonFile(url) {
  const p = decodeURI(url.replace(/^https?:\/\/(mandritsara\.github\.io\/bako|(www\.)?bako\.blog)\//i, "")).replace(/\.pdf$/i, ".html");
  return p;
}

function extract(file, meta) {
  const html = readFileSync(join(ROOT, file), "utf8");
  const doc = parse(html);
  const main = find(doc, (n) => n.tag === "main") || doc;
  const cmap = classMap(doc);

  // Title and topic from the lesson's own header
  const header = find(main, (n) => n.tag === "header") || main;
  const h1 = find(header, (n) => n.tag === "h1");
  const subs = findAll(header, (n) => n.tag === "p").map((p) => clean(text(p)))
    .filter((t) => t && !/^\(?(january|february|march|april|may|june|july|august|september|october|november|december|\d{4})|malagasy[–-]tsimihety with bako/i.test(t));
  const heads = headingsInOrder(main).filter((h) => !skipped(h)).map((h) => clean(text(h)))
    .filter((t) => t && !SKIP_HEADING.test(t) && t.length < 80);
  const firstPara = find(main, (n) => n.tag === "p" && !skipped(n) && n.parent?.tag !== "header" && clean(text(n)).length > 60 && looksEnglish(text(n)));

  // Columns of every table
  const colDia = new Map();
  for (const t of findAll(main, (n) => n.tag === "table")) for (const [k, v] of tableColumns(t)) colDia.set(k, v);
  colKinds = colDia;
  rowPeriod = new Map();
  for (const t of findAll(main, (n) => n.tag === "table")) {
    const head = find(t, (n) => n.tag === "tr" && n.children.some((c) => c.tag === "th"));
    if (!head) continue;
    const L = head.children.filter((c) => c.tag === "th" || c.tag === "td").map((c) => clean(text(c)).toLowerCase());
    for (let per = 1; per < L.length; per++) {
      if (L.length % per === 0 && L.every((x, i) => x === L[i % per])) {
        findAll(t, (n) => n.tag === "tr" && n !== head).forEach((r) => rowPeriod.set(r, per));
        break;
      }
    }
  }

  // Which units sit under an exercise heading → skip them
  const order = [...walk(main)].filter(isEl);
  const pos = new Map(order.map((n, i) => [n, i]));
  const hs = headingsInOrder(main).map((h) => ({ i: pos.get(h), skip: SKIP_HEADING.test(text(h)), level: +h.tag[1] }));
  const underExercise = (u) => {
    const i = pos.get(u); let s = false;
    for (const h of hs) { if (h.i > i) break; if (h.level <= 3) s = h.skip; else if (h.skip) s = true; }
    return s;
  };

  const items = [], seen = new Set();
  for (const u of units(main)) {
    if (header.tag === "header" && header.contains?.(u)) continue;
    let inHeader = false; for (let x = u; x; x = x.parent) if (x === header && header !== main) inHeader = true;
    if (inHeader || underExercise(u)) continue;
    if (u.tag === "tr" && u.children.some((c) => c.tag === "th") && !u.children.some((c) => c.tag === "td")) continue;
    if (/shown in|in (blue|red)\b.*\b(bold|italic)|\b(blue|red)\s*=|colour key/i.test(text(u))) continue;
    const it = item(runs(u, cmap, colDia), u.tag === "tr" || u.group);
    if (!it.forms.length || (!it.en && it.forms.length < 2)) continue;
    if (it.en.length > 160 || it.forms.some((f) => f.t.length > 100)) continue;          // explanatory prose
    if (it.forms.every((f) => !/[a-zà-ÿ]{2}/i.test(f.t))) continue;                      // answer keys "1 = j, 2 = h"
    if (it.forms.every((f) => f.d === "?") && !it.en) continue;
    const key = it.forms.map((f) => f.d + f.t).join("|") + "=" + it.en;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(it);
  }

  const title = clean(text(h1 || { text: meta.title }));
  const topic = subs.slice(0, 2).join(" — ").slice(0, 220);
  return { title, topic, heads, intro: firstPara ? clean(text(firstPara)).slice(0, 220) : "", items };
}

// ---------------------------------------------------------------- output
function fmtItem(it) {
  const forms = it.forms.map((f) => `[${f.d}] ${f.t}`).join(" / ");
  return it.en ? `${forms} = ${it.en}` : forms;
}

// Compact (default): one line per Tsimihety word or short phrase, "tsimihety (official) = English",
// in lesson order, each form once. Every chat message sends the whole brain to the model, so this
// keeps it small. --full writes every item of every lesson, with [TSM]/[OFF]/[?] labels.
const MAX_WORDS = 4;
// Official-only words (from the hand-written key differences): a "Tsimihety" form containing
// one of them is probably mislabelled in the lesson, so it is left out and reported instead.
const OFFICIAL_ONLY = /(^|[\s/(])(aho|ianao|isika|izahay|ianareo|inona|iza|oviana|rahoviana|ahoana|manahoana|maninona)(?=$|[\s?.!,/)])/i;
const suspicious = [];
function usable(tsm, off, en) {
  if (!off.length) return false; // only real pairs: a Tsimihety form next to a different Official one
  if (tsm.some((t) => looksEnglish(t) || /\b(but|except|fortunately|luckily|traditional|cloth|means|twins)\b/i.test(t))) return false;
  const T = tsm.join("/"), O = off.join("/");
  if ([T, O].some((t) => /[A-ZÀ-Ý]{4,}/.test(t) && /[a-zà-ÿ]{2}/.test(t))) return false; // table headings mixed in ("Zaho/AMINAHY")
  if (/[A-ZÀ-Ý]{4,}/.test(T) !== /[A-ZÀ-Ý]{4,}/.test(O)) return false;
  if ([T, O].some((t) => /\(\d|[a-zà-ÿ][A-ZÀ-Ý]{2}/.test(t))) return false; // "voasANA (2.)"
  if ([T, O].some((t) => t.split("/").some((x, i, a) => a.some((y, j) => j !== i && y.trim().startsWith(x.trim() + " "))))) return false; // "Efa/Efa mafana"
  if (/[;:]\s*[.;]|\btsm\b|\bIn;/.test(en) || /→.{40,}/.test(en)) return false;
  if (/^[→?.:;|]|\||pronounced|if you're|^it was|:$/i.test(en.trim())) return false;
  if (tsm.some((t) => !t || t.split(/\s+/).length > MAX_WORDS || /[a-zôâ][A-Z]/.test(t) || /^[\/…. ]|[\/]$|\(\(|\)\)|\/\s*\//.test(t) || /[.!]$/.test(t))) return false;
  if (!en || /^\(|\((tsm|off)\)|^(it’s|it's|i am|i|it)$/i.test(en.trim()) || !/[a-z]{2}/i.test(en)) return false;
  if (off.some((o) => /^[\/…. ]|[\/]$/.test(o))) return false;
  return true;
}
const RULES = [
  "RULES FOR THE TUTOR:",
  "- For Tsimihety, use ONLY the Tsimihety forms listed in this knowledge base. Never invent a Tsimihety word, spelling or form.",
  "- If a Tsimihety form is not listed, give the Official Malagasy and say plainly that you are not sure of the Tsimihety form (Bako can confirm).",
];

function build(only, full) {
  const data = JSON.parse(readFileSync(join(ROOT, "lessons.json"), "utf8"));
  const out = [START];
  let count = 0;
  const seen = new Set();
  if (full) {
    out.push("## LESSON CONTENT (generated from the published lessons; do not edit by hand)", ...RULES,
      "- [TSM] = Tsimihety, [OFF] = Official Malagasy, [?] = the lesson does not mark which (unconfirmed for Tsimihety).", "");
  } else {
    out.push("## TSIMIHETY VOCABULARY FROM THE LESSONS (generated by scripts/build-brain.mjs; do not edit by hand)", ...RULES,
      "Format: tsimihety (official malagasy) = English. Only forms the lessons mark as Tsimihety and that differ from the official form.", "");
  }
  for (const cat of data.lessons) {
    if (full) out.push(`### ${cat.category.toUpperCase()}`);
    for (const l of cat.links) {
      const file = lessonFile(l.url);
      const key = file.replace(/^.*\//, "").replace(/\.html$/, "");
      if (only && !only.some((o) => key.startsWith(o))) continue;
      if (!existsSync(join(ROOT, file))) { if (full) out.push("", `# ${l.title} (PDF only, not extracted)`); continue; }
      const x = extract(file, l);
      count++;
      if (full) {
        out.push("", `# ${l.title} — ${SITE}/${encodeURI(file)}`);
        if (x.topic) out.push(`Topic: ${x.topic}`);
        if (x.heads.length) out.push(`Sections: ${[...new Set(x.heads)].join(" · ")}`);
        x.items.forEach((it) => out.push(fmtItem(it)));
        continue;
      }
      for (let it of x.items) {
        const strip = (t) => t.replace(/\s*\((?:pronounced|includes|excludes)[^)]*\)/gi, "").replace(/(?<=[\p{L}?…])tsm$/u, "").trim();
        it = { ...it, en: it.en.replace(/^\d+;\s*/, "") };
        const tsm = it.forms.filter((f) => f.d === "TSM").map((f) => strip(f.t));
        const off = it.forms.filter((f) => f.d === "OFF").map((f) => strip(f.t));
        if (!tsm.length || !usable(tsm, off, it.en)) continue;
        if (tsm.some((t) => OFFICIAL_ONLY.test(t))) { suspicious.push(`${l.title}: "${tsm.join("/")}" is marked Tsimihety but contains an Official-only word`); continue; }
        if (off.length && tsm.join("/").toLowerCase() === off.join("/").toLowerCase()) continue; // same in both
        const k = tsm.join("/").toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(`${tsm.join("/")}${off.length ? ` (${off.join("/")})` : ""} = ${it.en}`);
      }
    }
    if (full) out.push("");
  }
  out.push(END);
  return { text: out.join("\n"), count };
}

// ---------------------------------------------------------------- main
const args = process.argv.slice(2);
const arg = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const only = arg("--only")?.split(",");
const { text: block, count } = build(only, args.includes("--full"));

if (arg("--out")) {
  writeFileSync(arg("--out"), block + "\n");
  console.log(`${count} lessons → ${arg("--out")} (${Buffer.byteLength(block)} bytes, ${block.split(/\s+/).length} words)`);
} else {
  const brainPath = join(ROOT, "bako-brain.txt");
  const brain = readFileSync(brainPath, "utf8");
  const a = brain.indexOf(START), b = brain.indexOf(END);
  const next = a >= 0 && b > a
    ? brain.slice(0, a) + block + brain.slice(b + END.length)
    : brain.replace(/\n*$/, "\n\n") + block + "\n";
  if (next !== brain) writeFileSync(brainPath, next);
  if (suspicious.length) console.log("Left out, to check with Bako:\n  " + [...new Set(suspicious)].join("\n  "));
  console.log(`${count} lessons; bako-brain.txt ${next === brain ? "unchanged" : "updated"} (${Buffer.byteLength(next)} bytes, ${next.split(/\s+/).length} words)`);
}
