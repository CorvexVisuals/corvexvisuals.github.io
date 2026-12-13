/* =========================================================
   i18n.js — мова сайту (українська, російська, англійська)

   Як це працює: тексти на сторінках написані українською. Цей файл
   дивиться на кожен текст і, якщо для обраної мови в js/i18n-data.js
   є переклад, підміняє його. Так само перекладаються й повідомлення,
   які з'являються пізніше (вікно входу, помилки, звернення).

   - Мова пам'ятається в браузері (localStorage) і, якщо ти в акаунті, — в акаунті.
   - Новий текст: додай його в переклади (див. i18n-data.js) — код не міняється.
   - Шаблони з підстановкою: ключ із {0}, напр. "Лист надіслано на {0}".
   - Не перекладати шматок сторінки: атрибут data-no-i18n.

   Підключається з defer у <head> кожної сторінки.
   ========================================================= */

(function () {
  "use strict";

  var LANGS = [
    { code: "uk", name: "Українська", short: "UA", locale: "uk-UA" },
    { code: "ru", name: "Русский", short: "RU", locale: "ru-RU" },
    { code: "en", name: "English", short: "EN", locale: "en-GB" },
  ];
  var DATA = window.SV_I18N || {};
  var KEY = "sv_lang";
  var CYR = /[А-Яа-яІіЇїЄєҐґ]/;

  function known(code) { return LANGS.some(function (l) { return l.code === code; }); }

  /* Пошукові роботи завжди бачать українську версію: так у видачі Google заголовок і опис українські (а переклад робить сам Google). */
  var BOT = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|telegrambot|lighthouse/i.test(navigator.userAgent || "");

  function detect() {
    if (BOT) return "uk";
    try { var s = localStorage.getItem(KEY); if (known(s)) return s; } catch (e) { /* немає доступу — не страшно */ }
    var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ""];
    for (var i = 0; i < list.length; i++) {
      var p = String(list[i] || "").slice(0, 2).toLowerCase();
      if (known(p)) return p;
    }
    return "uk";
  }

  var lang = detect();
  var info = LANGS.filter(function (l) { return l.code === lang; })[0];
  var dict = DATA[lang] || {};
  document.documentElement.lang = lang;

  /* ---------- Шаблони з {0}, {1} ---------- */
  var patterns = [];
  Object.keys(dict).forEach(function (k) {
    if (k.indexOf("{0}") === -1) return;
    var src = k.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{(\d)\}/g, "(.+?)");
    patterns.push({ re: new RegExp("^" + src + "$"), to: dict[k] });
  });

  function norm(s) { return s.replace(/\s+/g, " ").trim(); }

  function lookup(text) {
    var key = norm(text);
    if (!key || !CYR.test(key)) return null;
    var hit = dict[key];
    if (hit != null) return hit;
    for (var i = 0; i < patterns.length; i++) {
      var m = patterns[i].re.exec(key);
      if (m) return patterns[i].to.replace(/\{(\d)\}/g, function (_, n) { return m[+n + 1] != null ? m[+n + 1] : ""; });
    }
    return null;
  }

  /* ---------- Переклад вузлів ---------- */
  var SKIP = "script,style,noscript,textarea,[data-no-i18n],.ticket-msg__text,.admin-user,[contenteditable]";
  var ATTRS = ["placeholder", "aria-label", "title", "alt"];

  function skipped(el) { return !!(el && el.closest && el.closest(SKIP)); }

  function text(node) {
    if (!node.nodeValue || !CYR.test(node.nodeValue)) return;
    if (skipped(node.parentElement)) return;
    var tr = lookup(node.nodeValue);
    if (tr == null) return;
    var v = node.nodeValue, lead = /^\s*/.exec(v)[0], trail = /\s*$/.exec(v)[0];
    var out = lead + tr + trail;
    if (out !== v) node.nodeValue = out;
  }

  function attr(el, name) {
    var v = el.getAttribute(name);
    if (!v || !CYR.test(v) || el.closest("[data-no-i18n],.ticket-msg__text,.admin-user")) return;
    var tr = lookup(v);
    if (tr != null && tr !== v) el.setAttribute(name, tr);
  }

  function tree(root) {
    if (lang === "uk" || !root) return;
    if (root.nodeType === 3) { text(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9) return;
    var el = root.nodeType === 9 ? root.documentElement : root;
    if (skipped(el)) return;
    var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    var n;
    while ((n = w.nextNode())) text(n);
    var els = el.querySelectorAll("[placeholder],[aria-label],[title],[alt]");
    for (var i = 0; i < els.length; i++) ATTRS.forEach(function (a) { if (els[i].hasAttribute(a)) attr(els[i], a); });
    if (el.nodeType === 1) ATTRS.forEach(function (a) { if (el.hasAttribute(a)) attr(el, a); });
  }

  function meta() {
    if (lang === "uk") return;
    var t = lookup(document.title);
    if (t) document.title = t;
    document.querySelectorAll('meta[name="description"],meta[property^="og:"],meta[name^="twitter:"]').forEach(function (m) {
      var c = m.getAttribute("content");
      var tr = c && lookup(c);
      if (tr) m.setAttribute("content", tr);
    });
  }

  /* ---------- Перемикач мови в шапці ---------- */
  function addSwitcher() {
    var inner = document.querySelector(".site-header__inner");
    if (!inner || inner.querySelector(".lang-switch")) return;
    var cur = LANGS.filter(function (l) { return l.code === lang; })[0] || LANGS[0];

    var wrap = document.createElement("div");
    wrap.className = "lang-switch";
    wrap.setAttribute("data-no-i18n", "");

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lang-switch__btn";
    btn.setAttribute("aria-haspopup", "listbox");
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-label", lang === "uk" ? "Мова" : (lookup("Мова") || "Мова"));
    btn.innerHTML = '<span>' + cur.short + '</span><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

    var menu = document.createElement("ul");
    menu.className = "lang-switch__menu";
    menu.setAttribute("role", "listbox");
    menu.hidden = true;
    LANGS.forEach(function (l) {
      var li = document.createElement("li");
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(l.code === lang));
      var b = document.createElement("button");
      b.type = "button";
      b.className = "lang-switch__item" + (l.code === lang ? " is-current" : "");
      b.lang = l.code;
      b.innerHTML = '<b>' + l.short + '</b><span>' + l.name + '</span>';
      b.addEventListener("click", function () { menu.hidden = true; if (l.code !== lang) api.set(l.code); });
      li.appendChild(b);
      menu.appendChild(li);
    });

    function close() { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); }
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
      btn.setAttribute("aria-expanded", String(!menu.hidden));
    });
    document.addEventListener("click", function (e) { if (!wrap.contains(e.target)) close(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { close(); btn.focus(); } });

    wrap.appendChild(btn);
    wrap.appendChild(menu);
    var acc = inner.querySelector(".account-btn");
    inner.insertBefore(wrap, acc || null);
  }

  /* ---------- Публічне API ---------- */
  var api = {
    lang: lang,
    locale: (info || LANGS[0]).locale,
    LANGS: LANGS,
    // Переклад рядка з коду: SVI18n.t("Збережено") або з підстановкою SVI18n.t("Лист на {0}", email)
    t: function (uk) {
      var tr = lang === "uk" ? null : lookup(uk);
      var s = tr == null ? uk : tr;
      for (var i = 1; i < arguments.length; i++) s = s.replace("{" + (i - 1) + "}", arguments[i]);
      return s;
    },
    // Змінити мову: запам'ятати, дати акаунту зберегти вибір, перезавантажити сторінку
    set: function (code, opts) {
      if (!known(code)) return Promise.resolve();
      try { localStorage.setItem(KEY, code); } catch (e) { /* */ }
      var save = !(opts && opts.skipSave) && typeof window.SV_LANG_SAVE === "function" ? window.SV_LANG_SAVE(code) : null;
      var wait = Promise.race([Promise.resolve(save).catch(function () {}), new Promise(function (r) { setTimeout(r, 2500); })]);
      return wait.then(function () { location.reload(); });
    },
  };
  window.SVI18n = api;

  function start() {
    addSwitcher();
    if (lang === "uk") return;
    tree(document);
    meta();
    new MutationObserver(function (list) {
      list.forEach(function (m) {
        if (m.type === "childList") m.addedNodes.forEach(function (n) { tree(n); });
        else if (m.type === "characterData") text(m.target);
        else if (m.type === "attributes") attr(m.target, m.attributeName);
      });
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
