/* =========================================================
   admin.js — адмін-панель (admin.html)
   Розділи: Огляд, Користувачі (блокування), Адміни,
   Підтримка (звернення і відповіді), Події (вхід, реєстрація, скасування, лаунчер), Журнал дій.

   Що можна робити, перевіряє не цей файл, а правила RLS у базі
   (supabase/schema.sql). Тут — лише інтерфейс.
   ========================================================= */

import * as SV from "./sv-supabase.js";
const { onAccount, OWNER_EMAIL } = SV;

const tr = (s, ...a) => (window.SVI18n ? window.SVI18n.t(s, ...a) : s.replace(/{(d)}/g, (m, i) => a[+i]));
const LOC = () => (window.SVI18n ? window.SVI18n.locale : "uk-UA");
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const fmtDate = (ts) => (ts && ts.toDate ? ts.toDate().toLocaleDateString(LOC()) : "—");
const fmtTime = (ts) => (ts && ts.toDate ? ts.toDate().toLocaleString(LOC(), { dateStyle: "short", timeStyle: "short" }) : tr("щойно"));
const PROVIDERS = { password: "Email", "google.com": "Google", "microsoft.com": "Microsoft", "github.com": "GitHub" };
const TICKET_STATUS = { new: "Нове", open: "Відповіли", closed: "Закрите" };

let me = null;            // мій акаунт (див. loadAccount у sv-supabase.js)
let users = [];           // усі профілі
let admins = [];          // рядки таблиці admins
let tickets = [];
let ticketFilter = "new";
let openTicketId = null;
let started = false;

/* =========================================================
   ДОСТУП
   ========================================================= */
onAccount((acc) => {
  me = acc;
  const gate = $("[data-gate]");
  const panel = $("[data-admin]");
  if (!acc) {
    showGate("Адмін-панель", "Увійди в акаунт адміністратора.", true);
    panel.hidden = true; started = false; return;
  }
  if (!acc.admin) {
    showGate("Немає доступу", "Цей акаунт не є адміністратором.", false);
    panel.hidden = true; started = false; return;
  }
  gate.hidden = true;
  panel.hidden = false;
  if (!started) { started = true; start(); }
});

function showGate(title, text, signin) {
  $("[data-gate]").hidden = false;
  $("[data-gate-title]").textContent = title;
  $("[data-gate-text]").textContent = text;
  $("[data-gate-signin]").hidden = !signin;
}

/* ---------- Дрібниці ---------- */
let toastTimer;
function toast(text, isError) {
  const t = $("[data-toast]");
  t.textContent = text;
  t.classList.toggle("is-error", !!isError);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
}

function fail(e) {
  console.error("[admin]", e);
  toast(e && e.code === "permission-denied" ? "Немає прав на цю дію." : "Не вдалося. Спробуй ще раз.", true);
}

function confirmAction(title, text, yes = "Так") {
  const d = $("[data-confirm-dialog]");
  $("[data-confirm-title]").textContent = title;
  $("[data-confirm-text]").textContent = text;
  $("[data-confirm-yes]").textContent = yes;
  d.returnValue = "";
  d.showModal();
  return new Promise((res) => d.addEventListener("close", () => res(d.returnValue === "yes"), { once: true }));
}

// Запис у журнал дій (не змінюється і не видаляється — див. правила)
function log(action, target, details = "") {
  return SV.addLog(me.user.uid, me.user.email, action, target, details)
    .catch((e) => console.warn("[admin] log", e));
}

const isOwnerEmail = (email) => (email || "").toLowerCase() === OWNER_EMAIL;
const adminUids = () => new Set(admins.map((a) => a.id));
const adminTitle = (uid) => (admins.find((a) => a.id === uid) || {}).title || "Адмін";

/* =========================================================
   ВКЛАДКИ
   ========================================================= */
function showTab(name) {
  $$("[data-tab]").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === name)));
  $$("[data-section]").forEach((s) => { s.hidden = s.dataset.section !== name; });
  if (name === "log") loadLog();
  if (name === "events") loadEvents();
  try { sessionStorage.setItem("sv_admin_tab", name); } catch (e) { /* немає доступу — не страшно */ }
}

async function start() {
  $$("[data-tab]").forEach((t) => t.addEventListener("click", () => showTab(t.dataset.tab)));
  let tab = "overview";
  try { tab = sessionStorage.getItem("sv_admin_tab") || tab; } catch (e) { /* */ }
  showTab(tab);
  bindUsers();
  bindAdmins();
  bindSupport();
  bindEvents();
  await Promise.all([loadUsers(), loadAdmins(), loadTickets()]).catch(fail);
  renderOverview();
}

/* =========================================================
   ОГЛЯД
   ========================================================= */
function renderOverview() {
  const week = Date.now() - 7 * 864e5;
  $('[data-stat="users"]').textContent = users.length;
  $('[data-stat="new7"]').textContent = users.filter((u) => (u.createdAt?.toMillis?.() || 0) > week).length;
  const fresh = tickets.filter((t) => t.status === "new").length;
  $('[data-stat="tickets"]').textContent = fresh;
  const badge = $("[data-new-count]");
  badge.hidden = !fresh;
  badge.textContent = fresh;

  const ru = $("[data-recent-users]"); ru.innerHTML = "";
  users.slice(0, 6).forEach((u) => {
    const li = el("li"); li.append(el("strong", null, u.email), el("span", "admin-muted", fmtTime(u.createdAt))); ru.append(li);
  });
  if (!users.length) ru.append(el("li", "admin-muted", "Поки нікого."));

  const rt = $("[data-recent-tickets]"); rt.innerHTML = "";
  tickets.slice(0, 6).forEach((t) => {
    const li = el("li", "is-clickable");
    li.append(el("strong", null, t.name + " · " + TICKET_STATUS[t.status]), el("span", "admin-muted", t.message.slice(0, 70)));
    li.addEventListener("click", () => { showTab("support"); openTicket(t.id); });
    rt.append(li);
  });
  if (!tickets.length) rt.append(el("li", "admin-muted", "Звернень немає."));
}

/* =========================================================
   КОРИСТУВАЧІ
   ========================================================= */
async function loadUsers() {
  users = await SV.listUsers();
  renderUsers();
}

function bindUsers() {
  $("[data-user-search]").addEventListener("input", renderUsers);
  $("[data-user-filter]").addEventListener("change", renderUsers);
  $("[data-export]").addEventListener("click", exportCsv);
}

function filteredUsers() {
  const q = $("[data-user-search]").value.trim().toLowerCase();
  const f = $("[data-user-filter]").value;
  return users.filter((u) => {
    if (q && !(u.email || "").includes(q) && !(u.name || "").toLowerCase().includes(q)) return false;
    if (f === "banned") return !!u.banned;
    return true;
  });
}

function renderUsers() {
  const tbody = $("[data-users]");
  tbody.innerHTML = "";
  const list = filteredUsers();
  const adm = adminUids();
  $("[data-users-empty]").hidden = list.length > 0;

  list.forEach((u) => {
    const owner = isOwnerEmail(u.email);
    const tr = el("tr");
    if (u.banned) tr.classList.add("is-banned");

    const who = el("td");
    const name = el("div", "admin-user");
    name.append(el("strong", null, u.email));
    if (u.name) name.append(el("span", "admin-muted", u.name));
    const tags = el("div", "admin-tags");
    if (owner) tags.append(el("span", "admin-tag admin-tag--accent", "Власник"));
    else if (adm.has(u.id)) tags.append(el("span", "admin-tag", adminTitle(u.id)));
    if (u.banned) tags.append(el("span", "admin-tag admin-tag--danger", "Заблоковано"));
    if (tags.children.length) name.append(tags);
    who.append(name);

    const actions = el("td", "admin-actions");
    if (!owner) {
      const bb = el("button", "btn btn--ghost btn--sm" + (u.banned ? "" : " admin-btn-danger"), u.banned ? "Розблокувати" : "Заблокувати");
      bb.type = "button";
      bb.addEventListener("click", () => toggleBan(u));
      actions.append(bb);
    }

    tr.append(who, el("td", null, PROVIDERS[u.provider] || u.provider || "—"), el("td", null, fmtDate(u.createdAt)), el("td", null, fmtTime(u.lastLoginAt)), actions);
    tbody.append(tr);
  });
}

/* ---------- Блокування ---------- */
async function toggleBan(u) {
  const ban = !u.banned;
  const ok = await confirmAction(
    ban ? "Заблокувати користувача?" : "Розблокувати користувача?",
    ban ? tr("{0} не зможе писати в підтримку, а на сайті побачить, що акаунт заблоковано.", u.email) : tr("{0} знову зможе користуватись сайтом.", u.email),
    ban ? "Заблокувати" : "Розблокувати"
  );
  if (!ok) return;
  try {
    await SV.setBanned(u.id, ban, me.user.uid);
    await log(ban ? "ban" : "unban", u.email);
    toast(ban ? tr("Заблоковано: {0}", u.email) : tr("Розблоковано: {0}", u.email));
    await loadUsers(); renderOverview();
  } catch (e) { fail(e); }
}

/* ---------- Експорт ---------- */
function exportCsv() {
  const rows = [["email", "name", "provider", "created", "last_login", "banned"]];
  filteredUsers().forEach((u) => rows.push([u.email, u.name || "", u.provider || "", fmtDate(u.createdAt), fmtTime(u.lastLoginAt), u.banned ? "так" : ""]));
  const csv = "﻿" + rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(",")).join("\n");
  const a = el("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "second-visuals-users.csv"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* =========================================================
   АДМІНИ
   ========================================================= */
async function loadAdmins() {
  admins = await SV.listAdmins();
  renderAdmins();
  renderUsers();
}

function bindAdmins() {
  const form = $("[data-admin-add]");
  form.hidden = !me.owner;
  $("[data-admin-add-hint]").hidden = !me.owner;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = form.querySelector("input");
    const email = input.value.trim().toLowerCase();
    if (isOwnerEmail(email)) { toast("Це власник — він і так має всі права.", true); return; }
    try {
      const found = await SV.findUserByEmail(email);
      if (!found) { toast("Такого користувача немає. Попроси його спершу зареєструватися на сайті.", true); return; }
      const uid = found.id;
      if (adminUids().has(uid)) { toast("Він уже адмін.", true); return; }
      await SV.addAdmin(uid, email, me.user.uid);
      await log("admin_add", email);
      input.value = "";
      toast(tr("Додано адміна: {0}", email));
      await loadAdmins();
    } catch (err) { fail(err); }
  });
}

function renderAdmins() {
  const ul = $("[data-admins]");
  ul.innerHTML = "";
  const owner = el("li");
  owner.append(el("strong", null, OWNER_EMAIL), el("span", "admin-tag admin-tag--accent", "Власник"));
  ul.append(owner);
  admins.forEach((a) => {
    const li = el("li");
    li.append(el("strong", null, a.email), el("span", "admin-tag", a.title || "Адмін"), el("span", "admin-muted", "з " + fmtDate(a.addedAt)));
    if (me.owner) {
      const rm = el("button", "btn btn--ghost btn--sm admin-btn-danger", "Забрати права"); rm.type = "button";
      rm.addEventListener("click", async () => {
        if (!(await confirmAction("Забрати права адміна?", tr("{0} більше не матиме доступу до адмін-панелі.", a.email), "Забрати"))) return;
        try {
          await SV.removeAdmin(a.id);
          await log("admin_remove", a.email);
          toast(tr("Права забрано: {0}", a.email));
          await loadAdmins();
        } catch (e) { fail(e); }
      });
      li.append(rm);
    }
    ul.append(li);
  });
}

/* =========================================================
   ПІДТРИМКА
   ========================================================= */
async function loadTickets() {
  tickets = await SV.listAllTickets();
  renderTickets();
}

function bindSupport() {
  $$("[data-ticket-filter] [data-status]").forEach((b) => b.addEventListener("click", () => {
    ticketFilter = b.dataset.status;
    $$("[data-ticket-filter] [data-status]").forEach((x) => x.classList.toggle("is-active", x === b));
    renderTickets();
  }));
}

function renderTickets() {
  const ul = $("[data-tickets]");
  ul.innerHTML = "";
  const list = tickets.filter((t) => ticketFilter === "all" || t.status === ticketFilter);
  if (!list.length) ul.append(el("li", "admin-empty", "Тут порожньо."));
  list.forEach((t) => {
    const li = el("li", "admin-ticket" + (t.id === openTicketId ? " is-active" : ""));
    li.tabIndex = 0;
    li.append(el("strong", null, t.name), el("span", "admin-ticket__status admin-ticket__status--" + t.status, TICKET_STATUS[t.status]),
      el("p", null, t.message.slice(0, 90)), el("span", "admin-muted", fmtTime(t.updatedAt) + (t.uid ? "" : tr(" · гість"))));
    li.addEventListener("click", () => openTicket(t.id));
    li.addEventListener("keydown", (e) => { if (e.key === "Enter") openTicket(t.id); });
    ul.append(li);
  });
}

async function openTicket(id) {
  openTicketId = id;
  renderTickets();
  const t = tickets.find((x) => x.id === id);
  const box = $("[data-thread]");
  box.innerHTML = "";
  if (!t) return;

  const head = el("div", "admin-thread__head");
  head.append(el("h2", null, t.name));
  const meta = el("p", "admin-muted");
  const mail = el("a", null, t.email); mail.href = "mailto:" + t.email;
  meta.append(mail, document.createTextNode(" · " + fmtTime(t.createdAt) + (t.uid ? tr(" · в акаунті") : tr(" · гість"))));
  head.append(meta);
  box.append(head);
  if (!t.uid) box.append(el("p", "admin-note", "Це гість — відповідь на сайті він не побачить. Напиши йому на email."));

  const thread = el("div", "admin-thread__msgs");
  const first = el("div", "ticket-msg ticket-msg--user");
  first.append(el("span", "ticket-msg__who", t.name), el("span", "ticket-msg__time", fmtTime(t.createdAt)), el("p", "ticket-msg__text", t.message));
  thread.append(first);
  box.append(thread);

  try {
    const msgs = await SV.listMessages(id);
    msgs.forEach((m) => {
      const item = el("div", "ticket-msg ticket-msg--" + m.from);
      item.append(el("span", "ticket-msg__who", m.from === "admin" ? "Підтримка" : t.name), el("span", "ticket-msg__time", fmtTime(m.at)), el("p", "ticket-msg__text", m.text));
      thread.append(item);
    });
  } catch (e) { fail(e); }

  if (t.uid) {
    const form = el("form", "ticket__reply");
    const ta = el("textarea", "form__textarea"); ta.rows = 4; ta.maxLength = 2000; ta.placeholder = "Відповідь користувачу…"; ta.setAttribute("aria-label", "Відповідь");
    const send = el("button", "btn btn--primary btn--sm", "Відповісти"); send.type = "submit";
    form.append(ta, send);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = ta.value.trim();
      if (!text) return;
      send.disabled = true;
      try {
        await SV.addMessage(id, { from: "admin", uid: me.user.uid, name: "Підтримка", text });
        await SV.updateTicket(id, { status: "open", lastFrom: "admin" });
        await log("ticket_reply", t.email, text.slice(0, 80));
        toast("Відповідь надіслано");
        await loadTickets(); renderOverview(); openTicket(id);
      } catch (err) { fail(err); send.disabled = false; }
    });
    box.append(form);
  }

  const actions = el("div", "admin-thread__actions");
  const next = t.status === "closed" ? "open" : "closed";
  const sb = el("button", "btn btn--ghost btn--sm", t.status === "closed" ? "Відкрити знову" : "Закрити звернення"); sb.type = "button";
  sb.addEventListener("click", async () => {
    try {
      await SV.updateTicket(id, { status: next });
      await log("ticket_status", t.email, TICKET_STATUS[next]);
      await loadTickets(); renderOverview(); openTicket(id);
    } catch (e) { fail(e); }
  });
  actions.append(sb);
  box.append(actions);
}

/* =========================================================
   ЖУРНАЛ ДІЙ
   ========================================================= */
// details were saved in Ukrainian ("до 01.02.2027", "назавжди", "забрано"): show them in the current language
const trDetail = (d) => (/^до /.test(d) ? tr("до {0}", d.slice(3)) : tr(d));
const ACTIONS = {
  ban: "заблокував", unban: "розблокував",
  admin_add: "додав адміна", admin_remove: "забрав права адміна", ticket_reply: "відповів у підтримці", ticket_status: "змінив статус звернення",
};

async function loadLog() {
  const ul = $("[data-log]");
  try {
    const entries = await SV.listLog();
    ul.innerHTML = "";
    if (!entries.length) ul.append(el("li", "admin-muted", "Поки що жодних дій."));
    entries.forEach((x) => {
      const li = el("li");
      li.append(el("span", "admin-muted", fmtTime(x.at)),
        el("span", null, x.byEmail + " " + tr(ACTIONS[x.action] || x.action) + ": " + x.target + (x.details ? " (" + trDetail(x.details) + ")" : "")));
      ul.append(li);
    });
  } catch (e) { fail(e); }
}

/* =========================================================
   ПОДІЇ: «увійшов», «зареєструвався», «скасував вхід», «тестував лаунчер»
   Таблицю створює supabase/events.sql. Записи є лише від людей, які дали згоду.
   ========================================================= */
const EVENT_TYPES = { login: "Увійшов", signup: "Зареєструвався", login_cancel: "Скасував вхід", launcher_test: "Тестував лаунчер" };
const EVENT_SOURCES = { site: "Сайт", launcher: "Лаунчер" };

function bindEvents() {
  $("[data-event-refresh]").addEventListener("click", loadEvents);
  $("[data-event-type]").addEventListener("change", loadEvents);
  $("[data-event-from]").addEventListener("change", loadEvents);
  $("[data-event-to]").addEventListener("change", loadEvents);
}

// Хто це: пошта з профілю, якщо знаємо; інакше короткий id; гість — «гість»
function eventWho(ev) {
  if (!ev.userId) return tr("гість") + " · " + ev.actor.slice(0, 8);
  const u = users.find((x) => x.id === ev.userId);
  return u ? u.email : ev.userId.slice(0, 8);
}

async function loadEvents() {
  const ul = $("[data-events]");
  try {
    const type = $("[data-event-type]").value;
    const f = $("[data-event-from]").value;
    const t = $("[data-event-to]").value;
    const from = f ? new Date(f + "T00:00:00") : null;
    const to = t ? new Date(new Date(t + "T00:00:00").getTime() + 864e5) : null;   // «до» включно: беремо до кінця цього дня

    // Підрахунок за добу й тиждень — за всіма типами, незалежно від фільтра
    const weekAgo = new Date(Date.now() - 7 * 864e5);
    const recent = await SV.listEvents({ from: weekAgo });
    const dayAgo = Date.now() - 864e5;
    const stats = $("[data-event-stats]"); stats.innerHTML = "";
    Object.keys(EVENT_TYPES).forEach((k) => {
      const of = recent.filter((e) => e.type === k);
      const day = of.filter((e) => e.at.toMillis() > dayAgo).length;
      const box = el("div", "admin-stat");
      box.append(el("span", "admin-stat__num", day + " / " + of.length), el("span", "admin-stat__label", tr(EVENT_TYPES[k]) + " · " + tr("доба / тиждень")));
      stats.append(box);
    });

    const list = await SV.listEvents({ from, to, type });
    ul.innerHTML = "";
    $("[data-events-empty]").hidden = list.length > 0;
    list.slice(0, 500).forEach((e) => {
      const li = el("li");
      li.append(el("span", "admin-muted", fmtTime(e.at)), el("strong", null, tr(EVENT_TYPES[e.type] || e.type)),
        el("span", "admin-events__who", eventWho(e)), el("span", "admin-muted", tr(EVENT_SOURCES[e.source] || e.source)));
      ul.append(li);
    });
  } catch (e) {
    // таблиці ще немає (events.sql не застосовано) або немає прав
    ul.innerHTML = "";
    ul.append(el("li", "admin-muted", "Події ще не підключені: у базі немає таблиці events (supabase/events.sql)."));
    console.warn("[admin] events", e);
  }
}
