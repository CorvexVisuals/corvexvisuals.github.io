/* =========================================================
   sv-supabase.js — спільне підключення до Supabase для всього сайту
   (вхід, профіль користувача, ролі, підтримка, адмінка).
   Замінює sv-firebase.js. Підключається як модуль з auth.js, admin.js,
   settings.js, support-tickets.js і link.js.

   ВАЖЛИВО: усе, що тут перевіряється (адмін, блокування),
   — лише для показу в інтерфейсі. Справжній захист — правила RLS
   в базі (supabase/schema.sql): саме сервер вирішує, хто що може.
   ========================================================= */

import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const cfg = (window.SV_CONFIG || {}).supabase || {};
if (!cfg.url || !cfg.key) throw new Error("not-configured");

/* Власник сайту: його не можна заблокувати чи
   зняти, тільки він додає й видаляє адмінів.
   Той самий email записаний у supabase/schema.sql (is_owner) — міняти в обох місцях. */
export const OWNER_EMAIL = "secondvisuals2@gmail.com";

// Людина прийшла за посиланням «новий пароль» з листа (Supabase кладе type=recovery в адресу).
// Запам'ятовуємо ДО createClient, бо він прибирає цей хвіст з адреси.
export const RECOVERY = /[#&?]type=recovery/.test(location.hash + location.search);

export const sb = createClient(cfg.url, cfg.key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

// Куди вести людину з листа (підтвердження пошти, новий пароль): на цей самий сайт
// Адреса, на яку Supabase повертає людину після входу чи підтвердження пошти. Для файлу з диска і для чужих адрес
// (де її немає в дозволених у Supabase) беремо справжню адресу сайту, інакше буде 404.
const PROD_SITE = "https://corvexvisuals.github.io/";
const SITE = /^https:\/\/corvexvisuals\.github\.io$/.test(location.origin) ? location.origin + location.pathname.replace(/[^/]*$/, "") : PROD_SITE;

/* ---------- Помилки: приводимо до простих кодів, які знають сторінки ---------- */
function fail(e) {
  if (!e) return e;
  const c = e.code || "";
  const m = String(e.message || "");
  let code = e.code;
  if (c === "invalid_credentials") code = "auth/invalid-credential";
  else if (c === "user_already_exists" || c === "email_exists") code = "auth/email-already-in-use";
  else if (c === "weak_password") code = "auth/weak-password";
  else if (c === "over_request_rate_limit" || c === "over_email_send_rate_limit" || e.status === 429) code = "auth/too-many-requests";
  else if (c === "email_not_confirmed") code = "auth/email-not-confirmed";
  else if (c === "validation_failed" || c === "email_address_invalid") code = "auth/invalid-email";
  else if (c === "same_password") code = "auth/same-password";
  else if (c === "mfa_verification_failed" || c === "mfa_challenge_expired") code = "auth/invalid-mfa-code";
  else if (c === "mfa_factor_not_found" || c === "mfa_no_factor") code = "auth/mfa-unavailable";
  else if (c === "42501" || /row-level security|not allowed|permission/i.test(m)) code = "permission-denied";
  else if (/failed to fetch|network/i.test(m)) code = "auth/network-request-failed";
  const err = new Error(m);
  err.code = code;
  err.cause = e;
  return err;
}
const ok = (r) => { if (r.error) throw fail(r.error); return r.data; };

/* ---------- Час: об'єкт з toDate()/toMillis(), як було раніше ---------- */
const ts = (s) => (s ? { toDate: () => new Date(s), toMillis: () => new Date(s).getTime() } : null);

/* ---------- Користувач у зручному вигляді ---------- */
export function isOwner(user) {
  // Лише вхід поштою чи Google: у Microsoft email у токені може підробити чужий tenant (nOAuth)
  return !!user && user.emailVerified && (user.email || "").toLowerCase() === OWNER_EMAIL
    && ["password", "google.com"].includes(providerOf(user));
}

// Як людина увійшла: "password", "google.com"
export function providerOf(user) {
  return (user.providerData[0] && user.providerData[0].providerId) || "password";
}

// Як Supabase називає спосіб входу -> як його називає сайт
const PROVIDER_IDS = { email: "password", google: "google.com", azure: "microsoft.com", github: "github.com" };

function shimUser(u, nameOverride) {
  const p = (u.app_metadata && u.app_metadata.provider) || "email";
  const meta = u.user_metadata || {};
  return {
    uid: u.id,
    email: u.email || "",
    displayName: nameOverride != null ? nameOverride : (meta.name || meta.full_name || ""),
    emailVerified: !!u.email_confirmed_at,
    providerData: [{ providerId: PROVIDER_IDS[p] || p }],
    // Чи є в людини пароль Corvex: або вхід поштою, або пароль, створений після входу через Microsoft/GitHub
    hasPassword: ((u.app_metadata && u.app_metadata.providers) || [p]).includes("email") || !!meta.corvex_pw,
    metadata: { creationTime: u.created_at },
  };
}

function shimProfile(r) {
  if (!r) return null;
  return {
    id: r.id,
    email: r.email,
    name: r.name || "",
    provider: PROVIDER_IDS[r.provider] || r.provider,
    createdAt: ts(r.created_at),
    lastLoginAt: ts(r.last_login_at),
    banned: r.banned_at ? { by: r.banned_by, at: ts(r.banned_at) } : undefined,
    settings: r.settings || undefined,
    eventsConsent: !!r.events_consent,
    mcName: r.mc_name || "",
    mcUuid: r.mc_uuid || "",
  };
}

// Рядок із таблиці адмінів (там же назва ролі, напр. «Головний розробник»), або null
export async function adminRow(user) {
  if (!user) return null;
  try {
    const r = await sb.from("admins").select("uid,title").eq("uid", user.uid).maybeSingle();
    return r.data || null;
  } catch (e) {
    return null;
  }
}

export async function isAdmin(user) {
  return isOwner(user) || !!(await adminRow(user));
}

/* Профіль у базі створюється сам при реєстрації. Тут лише оновлюємо час входу
   (не частіше разу на 10 хвилин, щоб не писати в базу при кожному переході). */
async function loadProfile(user) {
  const r = await sb.from("profiles").select("*").eq("id", user.uid).maybeSingle();
  let row = r.data;
  if (row) {
    const last = row.last_login_at ? new Date(row.last_login_at).getTime() : 0;
    if (Date.now() - last > 10 * 60 * 1000) {
      sb.from("profiles").update({ last_login_at: new Date().toISOString() }).eq("id", user.uid).then(() => {});
    }
  }
  return shimProfile(row);
}

/* Підтвердження пошти тепер відбувається ДО входу (лист із посиланням),
   тож перевіряти пізніше нічого не треба. Лишено для сумісності зі сторінками. */
export async function refreshVerification() { return false; }

/* Усе про поточного користувача одним викликом:
   { user, profile, avatar, admin, owner, banned } */
export async function loadAccount(user) {
  if (!user) return null;
  let profile = null;
  try {
    profile = await loadProfile(user);
  } catch (e) {
    console.warn("[account] profile", e);
  }
  if (profile && profile.name) user = { ...user, displayName: profile.name };
  const owner = isOwner(user);
  let avatar = null;
  try {
    const a = await sb.from("avatars").select("data").eq("uid", user.uid).maybeSingle();
    avatar = a.data ? a.data.data : null;
  } catch (e) {
    console.warn("[account] avatar", e);
  }
  // Мова з профілю — на всіх пристроях однакова (один раз за сеанс, щоб не крутити сторінку)
  const wantLang = profile && profile.settings && profile.settings.lang;
  if (wantLang && window.SVI18n && wantLang !== window.SVI18n.lang && window.SVI18n.LANGS.some((l) => l.code === wantLang)) {
    try {
      if (!sessionStorage.getItem("sv_lang_synced")) {
        sessionStorage.setItem("sv_lang_synced", "1");
        window.SVI18n.set(wantLang, { skipSave: true });
      }
    } catch (e) { /* немає доступу до sessionStorage — не страшно */ }
  }
  // Тема з профілю — на всіх пристроях однакова
  if (profile && profile.settings && window.SVTheme) {
    window.SVTheme.set({ mode: profile.settings.theme, accent: profile.settings.accent }, { silent: true });
  }
  const row = owner ? null : await adminRow(user);
  return {
    user,
    profile,
    avatar,
    owner,
    admin: owner || !!row,
    title: owner ? "Власник" : row ? row.title || "Адмін" : null,
    banned: !owner && !!(profile && profile.banned),
  };
}

/* ---------- Двоетапна перевірка (2FA, код із застосунку) ----------
   Якщо в акаунті ввімкнена 2FA, а код ще не введено, сесія має рівень aal1.
   Такого користувача сайт НЕ вважає ввійшовим, поки він не введе код. */
function aalOf(session) {
  try {
    const b = session.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(b)).aal || "aal1";
  } catch (e) { return "aal1"; }
}
export function needsMfa(session) {
  if (!session || !session.user) return false;
  const has = (session.user.factors || []).some((f) => f.status === "verified");
  return has && aalOf(session) !== "aal2";
}
// Сесія є, але чекає на код 2FA
export async function mfaPending() {
  const { data } = await sb.auth.getSession();
  return needsMfa(data.session);
}
const readySession = (session) => (session && session.user && !needsMfa(session) ? session : null);

/* Швидка підписка: cb(user | null) — лише сесія, без запитів до бази */
export function onUser(cb) {
  let n = 0;
  sb.auth.onAuthStateChange((event, session) => {
    const mine = ++n;
    // Не робимо запитів прямо в обробнику (Supabase може зависнути) — лише після нього
    setTimeout(() => { const ss = readySession(session); if (mine === n) cb(ss ? shimUser(ss.user) : null); }, 0);
  });
}

/* Підписка на зміни акаунта: cb(account | null).
   Викликається одразу після завантаження сторінки і після входу/виходу. */
export function onAccount(cb) {
  let n = 0;
  sb.auth.onAuthStateChange((event, session) => {
    const mine = ++n;
    setTimeout(async () => {
      const ss = readySession(session);
      const acc = ss ? await loadAccount(shimUser(ss.user)) : null;
      if (mine === n) cb(acc);
    }, 0);
  });
}

export async function currentUser() {
  const { data } = await sb.auth.getSession();
  const ss = readySession(data.session);
  return ss ? shimUser(ss.user) : null;
}

/* ---------- Вхід і вихід ---------- */
export async function signIn(email, password) {
  ok(await sb.auth.signInWithPassword({ email, password }));
}

// Лист із посиланням надсилає сам Supabase. Повторний виклик для непідтвердженої пошти надсилає лист ще раз.
export async function signUp(email, password) {
  ok(await sb.auth.signUp({ email, password, options: { emailRedirectTo: SITE } }));
}

export async function resetPassword(email) {
  ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: SITE + "settings.html" }));
}

// Вхід через GitHub ("github") або Microsoft ("azure"): людину перекидає на їхню сторінку й повертає назад на цей сайт
export async function signInWithProvider(provider) {
  const options = { redirectTo: SITE };
  if (provider === "azure") options.scopes = "email";
  if (provider === "github") options.scopes = "user:email";
  ok(await sb.auth.signInWithOAuth({ provider, options }));
}

// Другий крок входу: шестизначний код із застосунку-автентифікатора
export async function verifyMfaCode(code) {
  const f = ok(await sb.auth.mfa.listFactors());
  const factor = (f.totp || []).find((x) => x.status === "verified");
  if (!factor) throw fail({ code: "mfa_no_factor", message: "no factor" });
  ok(await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: String(code).replace(/\s/g, "") }));
}

// Увімкнути 2FA: повертає { id, qr, secret }, потім confirmMfa(id, code)
export async function startMfaEnroll() {
  const d = ok(await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Corvex " + Date.now() }));
  return { id: d.id, qr: d.totp.qr_code, secret: d.totp.secret };
}
export async function confirmMfa(factorId, code) {
  ok(await sb.auth.mfa.challengeAndVerify({ factorId, code: String(code).replace(/\s/g, "") }));
}
export async function cancelMfaEnroll(factorId) {
  await sb.auth.mfa.unenroll({ factorId }).catch(() => {});
}
export async function hasMfa() {
  const f = ok(await sb.auth.mfa.listFactors());
  return (f.totp || []).some((x) => x.status === "verified");
}
export async function disableMfa() {
  const f = ok(await sb.auth.mfa.listFactors());
  for (const x of f.totp || []) ok(await sb.auth.mfa.unenroll({ factorId: x.id }));
}

// Пароль для акаунта, створеного через Microsoft/GitHub (потім можна входити й поштою)
export async function setCorvexPassword(newPassword) {
  ok(await sb.auth.updateUser({ password: newPassword, data: { corvex_pw: true } }));
}

export async function signOut() {
  ok(await sb.auth.signOut());
}

/* ---------- Налаштування акаунта (settings.html) ---------- */
export async function saveSettings(user, settings, lang) {
  const l = lang || (window.SVI18n && window.SVI18n.lang) || "uk";
  ok(await sb.from("profiles").update({ settings: { theme: settings.mode, accent: settings.accent, lang: l } }).eq("id", user.uid));
}

// Мову, обрану на сайті, зберігаємо в акаунті (i18n.js викликає це перед перезавантаженням сторінки)
window.SV_LANG_SAVE = async (code) => {
  const u = await currentUser();
  if (!u) return;
  const t = window.SVTheme ? window.SVTheme.get() : { mode: "dark", accent: "#F2F2F2" };
  await saveSettings(u, t, code);
};

export async function saveNick(user, nick) {
  ok(await sb.from("profiles").update({ name: nick }).eq("id", user.uid));
}

// dataUrl — "data:image/jpeg;base64,…" або null, щоб прибрати фото
export async function saveAvatar(user, dataUrl) {
  if (!dataUrl) return ok(await sb.from("avatars").delete().eq("uid", user.uid));
  ok(await sb.from("avatars").upsert({ uid: user.uid, data: dataUrl, updated_at: new Date().toISOString() }));
}

// Скін: PNG 64×64 як data-URL і тип рук (classic | slim). Таблицю створює supabase/skins.sql
export async function loadSkin(user) {
  const r = await sb.from("skins").select("data,model").eq("uid", user.uid).maybeSingle();
  if (r.error) throw r.error;
  return r.data || null;
}

export async function saveSkin(user, dataUrl, model) {
  if (!dataUrl) return ok(await sb.from("skins").delete().eq("uid", user.uid));
  ok(await sb.from("skins").upsert({ uid: user.uid, data: dataUrl, model, updated_at: new Date().toISOString() }));
}

// Перед зміною пароля / email перевіряємо поточний пароль
export async function checkPassword(email, password) {
  ok(await sb.auth.signInWithPassword({ email, password }));
}

export async function changePassword(newPassword) {
  ok(await sb.auth.updateUser({ password: newPassword }));
}

export async function changeEmail(newEmail) {
  ok(await sb.auth.updateUser({ email: newEmail }, { emailRedirectTo: SITE + "settings.html" }));
}

export async function deleteMyAccount() {
  ok(await sb.rpc("delete_my_account"));
  await sb.auth.signOut({ scope: "local" }).catch(() => {});
}

// Повідомити всі частини сторінки (кнопка в меню, вікно акаунта), що профіль змінився
export function notifyAccountChanged() {
  document.dispatchEvent(new CustomEvent("sv:account-changed"));
}

/* =========================================================
   ПОДІЇ ДЛЯ АДМІН-ПАНЕЛІ (лише зі згодою людини)
   Записуємо: час, тип, джерело, ідентифікатор (id акаунта або випадковий id браузера для гостя).
   Не записуємо паролі, токени, IP. Таблицю й функції створює supabase/events.sql.
   ========================================================= */
const CONSENT_KEY = "sv_events_consent";      // "yes" | "no" | немає = ще не питали
const CONSENT_DIRTY = "sv_events_consent_dirty"; // відповідь дана на цьому пристрої й ще не збережена в акаунті
const ANON_KEY = "sv_anon_id";
const LS = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* немає доступу — не страшно */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* */ } },
};

export function eventsConsent() { return LS.get(CONSENT_KEY); }

function anonId() {
  let id = LS.get(ANON_KEY);
  if (!/^[0-9a-f-]{36}$/.test(id || "")) { id = crypto.randomUUID(); LS.set(ANON_KEY, id); }
  return id;
}

// Людина відповіла на банер або змінила перемикач у налаштуваннях
export async function setEventsConsent(yes) {
  LS.set(CONSENT_KEY, yes ? "yes" : "no");
  if (!yes) LS.del(ANON_KEY);   // випадковий id браузера більше не потрібен
  const u = await currentUser();
  if (u) {
    await sb.from("profiles").update({ events_consent: !!yes }).eq("id", u.uid).then(() => {}, () => {});
    LS.del(CONSENT_DIRTY);
  } else {
    LS.set(CONSENT_DIRTY, "1");
  }
}

// Подія з сайту. Нічого не робить без згоди; помилки ковтає (аналітика не має ламати сайт)
export async function logEvent(type, source = "site") {
  if (eventsConsent() !== "yes") return;
  try { await sb.rpc("log_event", { p_type: type, p_source: source, p_anon: anonId() }); } catch (e) { /* */ }
}

// Після входу: узгоджуємо згоду браузера й акаунта, потім пишемо «увійшов» (база сама зробить із нього «зареєструвався» для нового акаунта)
async function onSignedIn(session) {
  if (!session || !session.user || needsMfa(session)) return;
  const uid = session.user.id;
  try {
    if (LS.get(CONSENT_DIRTY)) {
      await sb.from("profiles").update({ events_consent: eventsConsent() === "yes" }).eq("id", uid);
      LS.del(CONSENT_DIRTY);
    } else {
      const r = await sb.from("profiles").select("events_consent").eq("id", uid).maybeSingle();
      if (r.data) LS.set(CONSENT_KEY, r.data.events_consent ? "yes" : (eventsConsent() || "no"));
    }
    // Один запис на один справжній вхід: last_sign_in_at змінюється лише при новому вході
    const mark = uid + "|" + (session.user.last_sign_in_at || "");
    if (LS.get("sv_login_logged") === mark) return;
    LS.set("sv_login_logged", mark);
    await logEvent("login");
  } catch (e) { /* */ }
}
sb.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_IN" || event === "INITIAL_SESSION" || event === "MFA_CHALLENGE_VERIFIED") setTimeout(() => onSignedIn(session), 0);
});

// Для адмінів: події за період і тип. Не більше 5000 останніх.
export async function listEvents({ from, to, type } = {}) {
  let q = sb.from("events").select("id,at,type,source,actor,user_id").order("at", { ascending: false }).limit(5000);
  if (from) q = q.gte("at", from.toISOString());
  if (to) q = q.lt("at", to.toISOString());
  if (type && type !== "all") q = q.eq("type", type);
  return ok(await q).map((r) => ({ id: r.id, at: ts(r.at), type: r.type, source: r.source, actor: r.actor, userId: r.user_id }));
}

/* ---------- Вхід у лаунчер ---------- */
// Окремий ключ для лаунчера (сесію сайту лаунчеру не віддаємо)
export async function createLauncherToken() {
  return ok(await sb.rpc("create_launcher_token"));
}

// Вийти в лаунчері на всіх комп'ютерах: усі його ключі скасовуються
export async function revokeLauncherKeys() {
  ok(await sb.rpc("revoke_all_launcher_tokens"));
}

// Усе, що сайт знає про людину, одним JSON-файлом
export async function exportMyData(account) {
  const tickets = await listMyTickets(account.user.uid);
  for (const t of tickets) t.messages = (await listMessages(t.id)).map((m) => ({ from: m.from, text: m.text, at: m.at && m.at.toDate().toISOString() }));
  const p = account.profile || {};
  const iso = (x) => (x && x.toDate ? x.toDate().toISOString() : null);
  const data = {
    exportedAt: new Date().toISOString(),
    account: { id: account.user.uid, email: account.user.email, nickname: account.user.displayName, createdAt: iso(p.createdAt), lastLoginAt: iso(p.lastLoginAt), signInMethod: providerOf(account.user) },
    settings: p.settings || null,
    hasAvatar: !!account.avatar,
    supportTickets: tickets.map((t) => ({ id: t.id, status: t.status, message: t.message, createdAt: iso(t.createdAt), updatedAt: iso(t.updatedAt), messages: t.messages })),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "second-visuals-my-data.json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* =========================================================
   ДАНІ: підтримка, адмінка. Усе повертається в тому вигляді,
   до якого звикли сторінки (поля camelCase, час через toDate()).
   ========================================================= */
const shimTicket = (r) => ({
  id: r.id, uid: r.uid, email: r.email, name: r.name, message: r.message,
  status: r.status, lastFrom: r.last_from, createdAt: ts(r.created_at), updatedAt: ts(r.updated_at),
});
const shimMsg = (r) => ({ id: r.id, from: r.sender, uid: r.uid, name: r.name, text: r.text, at: ts(r.at) });

export async function createTicket({ uid, email, name, message }) {
  ok(await sb.from("tickets").insert({ uid: uid || null, email, name, message }));
}

export async function listMyTickets(uid) {
  return ok(await sb.from("tickets").select("*").eq("uid", uid).order("updated_at", { ascending: false })).map(shimTicket);
}

export async function listAllTickets() {
  return ok(await sb.from("tickets").select("*").order("updated_at", { ascending: false }).limit(300)).map(shimTicket);
}

export async function listMessages(ticketId) {
  return ok(await sb.from("ticket_messages").select("*").eq("ticket_id", ticketId).order("at")).map(shimMsg);
}

export async function addMessage(ticketId, { from, uid, name, text }) {
  ok(await sb.from("ticket_messages").insert({ ticket_id: ticketId, sender: from, uid, name, text }));
}

// patch: { status?, lastFrom? } — час оновлення ставить база
export async function updateTicket(ticketId, patch) {
  const row = {};
  if (patch.status) row.status = patch.status;
  if (patch.lastFrom) row.last_from = patch.lastFrom;
  ok(await sb.from("tickets").update(row).eq("id", ticketId));
}

export async function listUsers() {
  return ok(await sb.from("profiles").select("*").order("created_at", { ascending: false }).limit(2000)).map(shimProfile);
}

export async function findUserByEmail(email) {
  const r = ok(await sb.from("profiles").select("id,email").ilike("email", email).limit(1));
  return r[0] ? { id: r[0].id, email: r[0].email } : null;
}

export async function setBanned(uid, banned, byUid) {
  ok(await sb.from("profiles").update(banned
    ? { banned_by: byUid, banned_at: new Date().toISOString() }
    : { banned_by: null, banned_at: null }).eq("id", uid));
}

export async function listAdmins() {
  return ok(await sb.from("admins").select("*")).map((r) => ({ id: r.uid, email: r.email, title: r.title || "", addedAt: ts(r.added_at) }));
}

export async function addAdmin(uid, email, byUid) {
  ok(await sb.from("admins").insert({ uid, email, added_by: byUid }));
}

export async function removeAdmin(uid) {
  ok(await sb.from("admins").delete().eq("uid", uid));
}

export async function addLog(by, byEmail, action, target, details) {
  ok(await sb.from("audit_log").insert({ by, by_email: byEmail, action, target, details }));
}

export async function listLog() {
  return ok(await sb.from("audit_log").select("*").order("at", { ascending: false }).limit(200))
    .map((r) => ({ id: r.id, byEmail: r.by_email, action: r.action, target: r.target, details: r.details, at: ts(r.at) }));
}
