// Checks that every Ukrainian text on the pages has a translation in js/i18n-data.js (ru, en).
// Exit code 1 if something is missing, so it can run in CI.  Usage: node scripts/check-i18n.js
const fs = require("fs");
const vm = require("vm");
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync("js/i18n-data.js", "utf8"), ctx);
const D = ctx.window.SV_I18N;
const cyr = /[А-Яа-яІіЇїЄєҐґ]/;
const norm = (s) => s.replace(/\s+/g, " ").trim();
const langs = ["ru", "en"];

function decode(s) {
  return s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&laquo;/g, "«").replace(/&raquo;/g, "»")
    .replace(/&mdash;/g, "—").replace(/&ndash;/g, "–").replace(/&hellip;/g, "…").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
}
function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function patternMatch(dict, key) {
  for (const k of Object.keys(dict)) {
    if (k.indexOf("{0}") === -1) continue;
    const src = escapeRe(k).replace(/\\\{(\d)\\\}/g, "(.+?)");
    if (new RegExp("^" + src + "$").test(key)) return true;
  }
  return false;
}
const missing = new Map();
function check(text, where) {
  const key = norm(decode(text));
  if (!key || !cyr.test(key)) return;
  for (const l of langs) {
    const d = D[l] || {};
    if (d[key] === undefined && !patternMatch(d, key)) {
      if (!missing.has(key)) missing.set(key, new Set([where]));
      missing.get(key).add(l);
    }
  }
}
for (const f of fs.readdirSync(".").filter((f) => f.endsWith(".html"))) {
  const h = fs.readFileSync(f, "utf8").replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const attr = /(placeholder|title|alt|aria-label)="([^"]*)"/g;
  let m;
  while ((m = attr.exec(h))) check(m[2], f);
  for (const p of h.replace(/<[^>]*>/g, "\u0001").split("\u0001")) check(p, f);
}
console.log("translations:", langs.map((l) => l + "=" + Object.keys(D[l] || {}).length).join(" "));
if (missing.size) {
  console.log("MISSING (" + missing.size + "):");
  for (const [k, v] of missing) console.log(" -", JSON.stringify(k), [...v].join(","));
  process.exit(1);
}
console.log("OK: every text on the pages is translated");
