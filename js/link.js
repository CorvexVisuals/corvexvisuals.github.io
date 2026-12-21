/* =========================================================
   link.js — сторінка link.html: вхід у лаунчер через сайт.

   Лаунчер відкриває link.html?port=…&state=… і чекає на 127.0.0.1:port.
   Коли людина натискає «Увійти в лаунчер», сайт створює окремий ключ для
   лаунчера (не сесію сайту!) і переходить на http://127.0.0.1:port/done —
   тобто ключ іде ЛИШЕ на цей самий комп'ютер, у лаунчер. Пароль лаунчер не отримує.
   ========================================================= */

import * as SV from "./sv-supabase.js";
import { mountAccountSetup } from "./account-setup.js";
const { onAccount, currentUser, createLauncherToken } = SV;

const params = new URLSearchParams(location.search);
const port = Number(params.get("port"));
const state = params.get("state") || "";
// from=ms: лаунчер щойно увійшов через Microsoft — новій людині пропонуємо пароль і 2FA (див. НІЧ-СТАН.md, «Сайт»)
const fromMs = params.get("from") === "ms";
let setupDone = false;
let setupMounted = false;
const valid = Number.isInteger(port) && port >= 1024 && port <= 65535 && /^[a-f0-9]{32}$/.test(state);

const $ = (s) => document.querySelector(s);
function show(name) {
  document.querySelectorAll("[data-state]").forEach((e) => { e.hidden = e.dataset.state !== name; });
}

let done = false;

if (!valid) {
  show("bad");
} else {
  onAccount((acc) => {
    if (done) return;
    if (!acc) { show("signin"); return; }
    const inSetup = fromMs && !setupDone && (setupMounted || !acc.user.hasPassword);
    if (inSetup) {
      show("setup");
      if (!setupMounted) mountAccountSetup($("[data-setup-box]"), SV, acc.user).catch((e) => console.warn("[link] setup", e));
      setupMounted = true;
    }
    const nick = acc.user.displayName || (acc.user.email || "").split("@")[0];
    $("[data-nick]").textContent = nick;
    $("[data-email]").textContent = acc.user.email || "";
    const av = $("[data-avatar]");
    av.textContent = acc.avatar ? "" : nick.charAt(0).toUpperCase();
    av.style.backgroundImage = acc.avatar ? `url("${acc.avatar}")` : "";
    av.classList.toggle("has-photo", !!acc.avatar);
    if (!inSetup) show("confirm");
  });

  $("[data-setup-next]").addEventListener("click", () => { setupDone = true; show("confirm"); });

  $("[data-confirm]").addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    if (!(await currentUser())) { show("signin"); return; }
    btn.disabled = true;
    try {
      const token = await createLauncherToken();
      done = true;
      // лише зі згодою; без паролів і токенів. Чекаємо недовго, щоб перехід у лаунчер не обірвав запит
      await Promise.race([SV.logEvent("login", "launcher"), new Promise((r) => setTimeout(r, 800))]);
      show("done");
      location.href = `http://127.0.0.1:${port}/done?state=${state}&token=${encodeURIComponent(token)}`;
    } catch (e) {
      console.error("[link]", e);
      btn.disabled = false;
      show("signin");
    }
  });
}
