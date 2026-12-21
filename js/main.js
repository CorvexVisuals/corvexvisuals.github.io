/* =========================================================
   main.js — загальні скрипти для ВСІХ сторінок
   - меню на телефоні (кнопка-бургер)
   - поточний рік у низу сторінки
   ========================================================= */

(function () {
  "use strict";

  // Адреса Telegram-бота — з js/config.js (botUrl); у HTML лишається запасний href
  const botUrl = (window.SV_CONFIG || {}).botUrl;
  if (botUrl && /^https:\/\/t\.me\//.test(botUrl)) {
    document.querySelectorAll("[data-bot-link]").forEach((a) => { a.href = botUrl; a.hidden = false; });
  }

  /* ---------- Меню на телефоні ---------- */
  const toggle = document.querySelector(".nav-toggle"); // кнопка-бургер
  const nav = document.getElementById("site-nav");       // саме меню

  if (toggle && nav) {
    // Відкрити або закрити меню
    function setMenu(open) {
      nav.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Закрити меню" : "Відкрити меню");
    }

    // Клік по бургеру — перемикаємо стан
    toggle.addEventListener("click", function () {
      const isOpen = toggle.getAttribute("aria-expanded") === "true";
      setMenu(!isOpen);
    });

    // Клік по пункту меню — закриваємо меню
    nav.addEventListener("click", function (event) {
      if (event.target.closest("a")) setMenu(false);
    });

    // Клавіша Escape — закриваємо меню і повертаємо фокус на бургер
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && nav.classList.contains("is-open")) {
        setMenu(false);
        toggle.focus();
      }
    });

    // Клік будь-де поза меню — закриваємо
    document.addEventListener("click", function (event) {
      if (!nav.contains(event.target) && !toggle.contains(event.target)) {
        setMenu(false);
      }
    });

    // Якщо екран став широким (повернули телефон / розтягнули вікно) — скидаємо стан
    window.matchMedia("(min-width: 821px)").addEventListener("change", function (e) {
      if (e.matches) setMenu(false);
    });
  }

  /* ---------- Поточний рік у низу сторінки ---------- */
  // Шукає всі <span data-year> і вписує туди поточний рік
  const year = String(new Date().getFullYear());
  document.querySelectorAll("[data-year]").forEach(function (el) {
    el.textContent = year;
  });
  /* ---------- Кнопки «Завантажити»: пряме посилання на установник останнього релізу ---------- */
  // Без JS кнопка веде на сторінку релізу; тут підставляємо файл CorvexVisuals-<версія>-Setup.exe і версію в підписі.
  const dl = document.querySelectorAll('a[href$="/releases/latest"]');
  if (dl.length && window.fetch) {
    fetch("https://api.github.com/repos/CorvexVisuals/corvexvisuals.github.io/releases/latest")
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (rel) {
        if (!rel || !rel.assets) return;
        const a = rel.assets.find(function (x) { return /-Setup\.exe$/i.test(x.name); });
        if (!a) return;
        dl.forEach(function (el) { el.href = a.browser_download_url; el.setAttribute("download", a.name); });
        const ver = String(rel.tag_name || "").replace(/^v/, "");
        document.querySelectorAll("[data-version]").forEach(function (el) { el.textContent = ver; });
      })
      .catch(function () { /* лишається посилання на сторінку релізу */ });
  }
})();
