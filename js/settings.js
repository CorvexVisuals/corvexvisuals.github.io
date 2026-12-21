/* =========================================================
   settings.js — сторінка «Налаштування» (settings.html)
   Профіль (фото, нік), Вигляд (тема, колір акценту), Безпека
   (пароль, email), Акаунт (вийти, видалити).
   ========================================================= */

import * as SV from "./sv-supabase.js";
import { mountAccountSetup } from "./account-setup.js";
const { onAccount, saveSettings, saveAvatar, loadSkin, saveSkin, notifyAccountChanged, providerOf, RECOVERY } = SV;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const PROVIDERS = { password: "Email і пароль", "google.com": "Google", "microsoft.com": "Microsoft", "github.com": "GitHub" };
let account = null;

/* ---------- Повідомлення внизу ---------- */
let toastTimer;
function toast(text, isError) {
  const t = $("[data-toast]");
  t.textContent = text;
  t.classList.toggle("is-error", !!isError);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 4000);
}

function errorText(err) {
  switch (err && err.code) {
    case "auth/invalid-credential":
    case "auth/wrong-password": return "Неправильний поточний пароль.";
    case "auth/weak-password": return "Пароль закороткий — потрібно щонайменше 8 символів.";
    case "auth/too-many-requests": return "Забагато спроб. Зачекай кілька хвилин.";
    case "auth/email-already-in-use": return "Цей email уже зайнятий іншим акаунтом.";
    case "auth/invalid-email": return "Схоже, в email помилка.";
    case "auth/same-password": return "Новий пароль такий самий, як поточний.";
    case "auth/network-request-failed": return "Немає з'єднання з інтернетом.";
    case "permission-denied": return "Немає прав на цю дію.";
    default: return "Не вдалося. Спробуй ще раз.";
  }
}

const busy = async (btn, fn) => {
  btn.disabled = true;
  try { return await fn(); } finally { btn.disabled = false; }
};

/* =========================================================
   ДОСТУП: що видно гостю, а що — в акаунті
   ========================================================= */
onAccount((acc) => {
  account = acc;
  $("[data-guest]").hidden = !!acc;
  $$("[data-needs-account]").forEach((e) => { e.hidden = !acc; });
  $("[data-theme-sync]").textContent = acc
    ? "Зберігається в акаунті — однаково на всіх твоїх пристроях."
    : "Зберігається в цьому браузері. Увійди — і тема переїде на всі пристрої.";
  if (acc) renderProfile();
});

/* =========================================================
   ПРОФІЛЬ
   ========================================================= */
function nickOf(user) {
  return user.displayName || (user.email ? user.email.split("@")[0] : "Гравець");
}

function renderProfile() {
  const { user, profile, avatar } = account;
  const av = $("[data-avatar]");
  av.textContent = avatar ? "" : nickOf(user).charAt(0).toUpperCase();
  av.style.backgroundImage = avatar ? `url("${avatar}")` : "";
  av.classList.toggle("has-photo", !!avatar);
  $("[data-avatar-remove]").hidden = !avatar;

  const nick = $("#settings-nick");
  if (document.activeElement !== nick) nick.value = user.displayName || "";
  nick.placeholder = nickOf(user);

  $('[data-fact="email"]').textContent = user.email || "—";
  $('[data-fact="provider"]').textContent = PROVIDERS[providerOf(user)] || providerOf(user);
  const created = profile && profile.createdAt && profile.createdAt.toDate ? profile.createdAt.toDate() : new Date(user.metadata.creationTime);
  $('[data-fact="created"]').textContent = created.toLocaleDateString((window.SVI18n ? window.SVI18n.locale : "uk-UA"));
  $('[data-fact="minecraft"]').textContent = profile && profile.mcName ? profile.mcName : "Не привʼязано · увійди в лаунчері через Microsoft";

  // Безпека: для входу через Google/Microsoft пароль не потрібен
  const prov = providerOf(user);
  const usesPassword = prov === "password" || !!user.hasPassword;
  $("[data-password-only]").hidden = !usesPassword;
  $("[data-oauth-note]").hidden = usesPassword;
  // Пароль (для акаунта з Microsoft/GitHub) і 2FA — один раз для цього акаунта
  const setupBox = $("[data-setup-box]");
  if (setupBox.dataset.uid !== user.uid) {
    setupBox.dataset.uid = user.uid;
    mountAccountSetup(setupBox, SV, user, () => { SV.notifyAccountChanged(); }).catch((e) => console.warn("[settings] setup", e));
  }
  // Згода на запис подій
  const consent = $("[data-events-consent]");
  if (document.activeElement !== consent) consent.checked = SV.eventsConsent() === "yes" || !!(profile && profile.eventsConsent);
  $("[data-oauth-name]").textContent = PROVIDERS[prov] || prov;

  // Власника сайту видалити не можна (правила бази теж не дозволять)
  $("[data-delete-row]").hidden = !!account.owner;
}

/* ---------- Скидання пароля за посиланням з листа ---------- */
if (RECOVERY) {
  const field = $("#pw-current").closest(".form__field");
  field.hidden = true;
  $("#pw-current").required = false;
  $("[data-pw-reset]").hidden = true;
  const hint = document.createElement("p");
  hint.className = "settings-sub";
  hint.textContent = "Ти прийшов за посиланням з листа — введи новий пароль нижче.";
  field.before(hint);
  onAccount(() => { const sec = $("#security"); if (sec) sec.scrollIntoView({ block: "start" }); });
}

/* ---------- Фото ---------- */
const fileInput = $("[data-avatar-file]");
$("[data-avatar-pick]").addEventListener("click", () => fileInput.click());

// Обрізати до квадрата по центру, зменшити до 160×160 і стиснути
async function toAvatarDataUrl(file) {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 160;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#1D1729"; // прозорі PNG — на темному фоні, бо JPEG не має прозорості
  ctx.fillRect(0, 0, 160, 160);
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 160, 160);
  // JPEG, а не WebP: його вміє показувати й лаунчер (Java не читає WebP)
  for (const q of [0.88, 0.75, 0.6, 0.45]) {
    const url = canvas.toDataURL("image/jpeg", q);
    if (url.length <= 58000) return url;
  }
  throw new Error("too-big");
}

fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  fileInput.value = "";
  if (!file || !account) return;
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { toast("Потрібна картинка JPG, PNG або WebP.", true); return; }
  if (file.size > 15 * 1024 * 1024) { toast("Файл завеликий — до 15 МБ.", true); return; }
  try {
    const url = await toAvatarDataUrl(file);
    await saveAvatar(account.user, url);
    account.avatar = url;
    renderProfile();
    notifyAccountChanged();
    toast("Фото оновлено.");
  } catch (e) {
    console.error("[settings] avatar", e);
    toast(e.message === "too-big" ? "Не вдалося стиснути фото. Спробуй інше." : errorText(e), true);
  }
});

$("[data-avatar-remove]").addEventListener("click", async (ev) => {
  await busy(ev.currentTarget, async () => {
    try {
      await saveAvatar(account.user, null);
      account.avatar = null;
      renderProfile();
      notifyAccountChanged();
      toast("Фото прибрано — тепер замість нього літера.");
    } catch (e) { toast(errorText(e), true); }
  });
});

/* ---------- Скін ---------- */
const skinView = $("[data-skin-view]");
const skinFile = $("[data-skin-file]");
let skinData = null, skinModel = "classic";

function drawSkin() {
  const ctx = skinView.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, 128, 256);
  $("[data-skin-remove]").hidden = !skinData;
  if (!skinData) {
    ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.font = "14px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("Скіна немає", 64, 128);
    return;
  }
  const img = new Image();
  img.onload = () => {
    const k = 8, aw = skinModel === "slim" ? 3 : 4;
    const part = (sx, sy, w, h, dx, dy) => ctx.drawImage(img, sx, sy, w, h, dx * k, dy * k, w * k, h * k);
    part(4, 20, 4, 12, 4, 20); part(20, 52, 4, 12, 8, 20);
    part(20, 20, 8, 12, 4, 8);
    part(44, 20, aw, 12, 4 - aw, 8); part(36, 52, aw, 12, 12, 8);
    part(8, 8, 8, 8, 4, 0);
    part(4, 36, 4, 12, 4, 20); part(4, 52, 4, 12, 8, 20);
    part(20, 36, 8, 12, 4, 8);
    part(44, 36, aw, 12, 4 - aw, 8); part(52, 52, aw, 12, 12, 8);
    part(40, 8, 8, 8, 4, 0);
  };
  img.src = skinData;
}

// Старий 64×32 → 64×64 (ліві рука й нога — дзеркало правих)
async function toSkinDataUrl(file) {
  const bmp = await createImageBitmap(file);
  if (bmp.width !== 64 || (bmp.height !== 64 && bmp.height !== 32)) throw new Error("not-skin");
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const ctx = c.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(bmp, 0, 0);
  if (bmp.height === 32) {
    for (const [sx, sy, dx, dy] of [[0, 16, 16, 48], [40, 16, 32, 48]]) {
      ctx.save(); ctx.translate(dx + 16, dy); ctx.scale(-1, 1);
      ctx.drawImage(bmp, sx, sy, 16, 16, 0, 0, 16, 16);
      ctx.restore();
    }
  }
  return c.toDataURL("image/png");
}

async function loadMySkin() {
  try {
    const s = await loadSkin(account.user);
    skinData = s ? s.data : null; skinModel = s ? s.model : "classic";
  } catch (e) { skinData = null; console.warn("[settings] skin", e); }
  const r = $('[name="skin-model"][value="' + skinModel + '"]'); if (r) r.checked = true;
  drawSkin();
}
onAccount(() => { if (account) loadMySkin(); });

$("[data-skin-pick]").addEventListener("click", () => skinFile.click());
skinFile.addEventListener("change", async () => {
  const file = skinFile.files[0];
  skinFile.value = "";
  if (!file || !account) return;
  if (file.type !== "image/png") { toast("Потрібен файл PNG.", true); return; }
  try {
    const url = await toSkinDataUrl(file);
    await saveSkin(account.user, url, skinModel);
    skinData = url; drawSkin();
    toast("Скін збережено. Лаунчер підтягне його.");
  } catch (e) {
    console.error("[settings] skin", e);
    toast(e.message === "not-skin" ? "Це не скін: потрібен PNG 64×64 або 64×32." : errorText(e), true);
  }
});
$$('[name="skin-model"]').forEach((r) => r.addEventListener("change", async () => {
  skinModel = r.value; drawSkin();
  if (skinData && account) { try { await saveSkin(account.user, skinData, skinModel); } catch (e) { toast(errorText(e), true); } }
}));
$("[data-skin-remove]").addEventListener("click", async (ev) => {
  await busy(ev.currentTarget, async () => {
    try { await saveSkin(account.user, null); skinData = null; drawSkin(); toast("Скін прибрано."); }
    catch (e) { toast(errorText(e), true); }
  });
});

/* ---------- Нік ---------- */
$("[data-nick-form]").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const input = $("#settings-nick");
  const nick = input.value.trim().replace(/\s+/g, " ");
  if (nick.length < 2 || nick.length > 24) { toast("Нік — від 2 до 24 символів.", true); input.focus(); return; }
  await busy(ev.submitter || ev.target.querySelector("[type=submit]"), async () => {
    try {
      await SV.saveNick(account.user, nick);
      account.user.displayName = nick;
      renderProfile();
      notifyAccountChanged();
      toast("Нік збережено.");
    } catch (e) { console.error(e); toast(errorText(e), true); }
  });
});

/* =========================================================
   ВИГЛЯД
   ========================================================= */
const T = window.SVTheme;
const accentsBox = $("[data-accents]");
const customInput = $("[data-accent-custom]");

T.PRESETS.forEach((p) => {
  const label = document.createElement("label");
  label.className = "accent-option";
  label.title = p.name;
  label.innerHTML = `<input type="radio" name="accent" value="${p.value}"><span class="accent-option__dot" style="--dot:${p.value}"></span><span class="visually-hidden">${p.name}</span>`;
  accentsBox.append(label);
});

let saveTimer;
function persist() {
  if (!account) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveSettings(account.user, T.get()).catch((e) => { console.error("[settings] theme", e); toast("Не вдалося зберегти тему в акаунті.", true); });
  }, 600);
}

function renderTheme() {
  const cur = T.get();
  $$('input[name="theme-mode"]').forEach((r) => { r.checked = r.value === cur.mode; });
  let preset = false;
  $$('input[name="accent"]').forEach((r) => { r.checked = r.value === cur.accent; preset ||= r.checked; });
  customInput.value = cur.accent.toLowerCase();
  customInput.closest(".accent-custom__label").classList.toggle("is-active", !preset);
  const fit = T.fit(cur.accent);
  const note = $("[data-accent-note]");
  note.hidden = !fit.adjusted;
  if (fit.adjusted) note.textContent = `Для цієї теми колір трохи ${cur.mode === "light" || (cur.mode === "system" && document.documentElement.dataset.theme === "light") ? "затемнено" : "висвітлено"} (${fit.hex}), щоб текст добре читався.`;
}

$$('input[name="theme-mode"]').forEach((r) => r.addEventListener("change", () => { T.set({ mode: r.value }); renderTheme(); persist(); }));
accentsBox.addEventListener("change", (e) => { if (e.target.name === "accent") { T.set({ accent: e.target.value }); renderTheme(); persist(); } });
customInput.addEventListener("input", () => { T.set({ accent: customInput.value }); renderTheme(); });
customInput.addEventListener("change", persist);
$("[data-accent-reset]").addEventListener("click", () => { T.set({ accent: T.DEFAULT.accent }); renderTheme(); persist(); });
document.addEventListener("sv:theme", renderTheme);
renderTheme();

/* =========================================================
   БЕЗПЕКА
   ========================================================= */
// Перед чутливою дією перевіряємо поточний пароль
function reauth(password) {
  return SV.checkPassword(account.user.email, password);
}

$("[data-password-form]").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const cur = $("#pw-current").value, nw = $("#pw-new").value, rep = $("#pw-repeat").value;
  if (!RECOVERY && !cur) { toast("Введи поточний пароль.", true); return; }
  if (nw.length < 8) { toast("Новий пароль — щонайменше 8 символів.", true); return; }
  if (nw !== rep) { toast("Нові паролі не збігаються.", true); return; }
  if (!RECOVERY && nw === cur) { toast("Новий пароль такий самий, як поточний.", true); return; }
  await busy(ev.target.querySelector("[type=submit]"), async () => {
    try {
      // Після посилання з листа людина вже довела, що це її пошта — поточний пароль не питаємо
      if (!RECOVERY) await reauth(cur);
      await SV.changePassword(nw);
      ev.target.reset();
      toast("Пароль змінено.");
    } catch (e) { toast(errorText(e), true); }
  });
});

$("[data-events-consent]").addEventListener("change", async (ev) => {
  try { await SV.setEventsConsent(ev.target.checked); toast(ev.target.checked ? "Дякуємо! Події входу записуватимуться." : "Записувати події більше не будемо."); }
  catch (e) { toast(errorText(e), true); }
});

$("[data-pw-reset]").addEventListener("click", async () => {
  try {
    await SV.resetPassword(account.user.email);
    toast("Надіслали лист на " + account.user.email + " — там посилання для нового пароля.");
  } catch (e) { toast(errorText(e), true); }
});

$("[data-email-form]").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const email = $("#email-new").value.trim();
  const pw = $("#email-pw").value;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast("Введи правильний email.", true); return; }
  if (email.toLowerCase() === (account.user.email || "").toLowerCase()) { toast("Це твій поточний email.", true); return; }
  await busy(ev.target.querySelector("[type=submit]"), async () => {
    try {
      await reauth(pw);
      await SV.changeEmail(email);
      ev.target.reset();
      toast("Лист надіслано на " + email + " (і на поточну пошту). Відкрий посилання — і email зміниться.");
    } catch (e) { toast(errorText(e), true); }
  });
});

/* =========================================================
   МОВА
   ========================================================= */
(function () {
  const box = $("[data-lang-options]");
  if (!box || !window.SVI18n) return;
  const I = window.SVI18n;
  box.setAttribute("data-no-i18n", "");
  I.LANGS.forEach((l) => {
    const label = document.createElement("label");
    label.className = "theme-option lang-option";
    label.innerHTML = `<input type="radio" name="site-lang" value="${l.code}"${l.code === I.lang ? " checked" : ""}><span class="lang-option__code">${l.short}</span><span class="theme-option__name">${l.name}</span>`;
    box.append(label);
  });
  box.addEventListener("change", (e) => { if (e.target.name === "site-lang") I.set(e.target.value); });
})();

/* =========================================================
   ЛАУНЧЕР І ПРИВАТНІСТЬ
   ========================================================= */
$("[data-revoke-launcher]").addEventListener("click", async (ev) => {
  await busy(ev.currentTarget, async () => {
    try {
      await SV.revokeLauncherKeys();
      toast("Вхід у лаунчері скасовано на всіх комп’ютерах.");
    } catch (e) { toast(errorText(e), true); }
  });
});

$("[data-export]").addEventListener("click", async (ev) => {
  await busy(ev.currentTarget, async () => {
    try {
      await SV.exportMyData(account);
      toast("Файл із твоїми даними збережено.");
    } catch (e) { console.error("[settings] export", e); toast(errorText(e), true); }
  });
});

/* =========================================================
   АКАУНТ
   ========================================================= */
$("[data-logout]").addEventListener("click", async () => {
  await SV.signOut();
  location.href = "index.html";
});

const delDialog = $("[data-delete-dialog]");
const delMsg = $("[data-delete-msg]");
$("[data-delete]").addEventListener("click", () => {
  const isPassword = providerOf(account.user) === "password";
  $("[data-delete-pw]").hidden = !isPassword;
  $("[data-delete-pw-hint]").hidden = !isPassword;
  delMsg.hidden = true;
  $("[data-delete-form]").reset();
  delDialog.showModal();
});

$("[data-delete-form]").addEventListener("submit", async (ev) => {
  if (ev.submitter && ev.submitter.value === "cancel") return; // звичайне закриття
  ev.preventDefault();
  const showErr = (t) => { delMsg.textContent = t; delMsg.hidden = false; };
  if ($("#delete-word").value.trim().toUpperCase() !== "ВИДАЛИТИ") { showErr("Введи слово ВИДАЛИТИ."); return; }
  const user = account.user;
  await busy(ev.submitter, async () => {
    try {
      // Перед видаленням просимо підтвердити паролем
      if (providerOf(user) === "password") await reauth($("#delete-pw").value);
      await SV.deleteMyAccount();
      try { localStorage.removeItem("sv_theme"); } catch (e) { /* */ }
      location.href = "index.html";
    } catch (e) {
      console.error("[settings] delete", e);
      showErr(errorText(e));
    }
  });
});
