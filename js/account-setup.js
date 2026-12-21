/* =========================================================
   account-setup.js — «Створи акаунт Corvex»: пароль + двоетапна перевірка (2FA).
   Використовують link.html (після входу через Microsoft/GitHub у лаунчері) і settings.html.
   Пароль на сервер не зберігається нами: його приймає Supabase Auth і тримає лише хеш.
   ========================================================= */

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

function field(label, type, id, extra = {}) {
  const wrap = el("div", "form__field");
  const l = el("label", "form__label", label); l.htmlFor = id;
  const i = el("input", "form__input"); i.type = type; i.id = id;
  Object.assign(i, extra);
  wrap.append(l, i);
  return { wrap, input: i };
}

function errText(e) {
  switch (e && e.code) {
    case "auth/weak-password": return "Пароль закороткий — потрібно щонайменше 8 символів.";
    case "auth/same-password": return "Цей пароль уже встановлено.";
    case "auth/invalid-mfa-code": return "Невірний код. Спробуй ще раз.";
    case "auth/network-request-failed": return "Немає з'єднання з інтернетом.";
    default: return "Не вдалося. Спробуй ще раз.";
  }
}

/* ---------- Пароль (лише якщо його ще немає) ---------- */
function passwordPart(SV, user, onChange) {
  const box = el("form", "settings-form");
  box.noValidate = true;
  box.append(el("h3", "settings-h3", "Пароль акаунта Corvex"));
  box.append(el("p", "settings-sub", "З ним можна входити поштою і в лаунчері без Microsoft. Щонайменше 8 символів."));
  const a = field("Новий пароль", "password", "setup-pw", { autocomplete: "new-password", minLength: 8 });
  const b = field("Ще раз", "password", "setup-pw2", { autocomplete: "new-password", minLength: 8 });
  const msg = el("p", "form__hint"); msg.setAttribute("role", "status");
  const go = el("button", "btn btn--primary btn--sm", "Створити пароль"); go.type = "submit";
  box.append(a.wrap, b.wrap, go, msg);
  box.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    msg.textContent = "";
    if (a.input.value.length < 8) { msg.textContent = "Пароль — щонайменше 8 символів."; return; }
    if (a.input.value !== b.input.value) { msg.textContent = "Паролі не збігаються."; return; }
    go.disabled = true;
    try {
      await SV.setCorvexPassword(a.input.value);
      a.input.value = b.input.value = "";
      onChange(true);
    } catch (e) { msg.textContent = errText(e); go.disabled = false; }
  });
  return box;
}

/* ---------- 2FA ---------- */
async function mfaPart(SV, onChange) {
  const box = el("div", "settings-form");
  box.append(el("h3", "settings-h3", "Двоетапна перевірка (2FA)"));
  const body = el("div");
  box.append(body);

  async function show() {
    body.innerHTML = "";
    let on = false;
    try { on = await SV.hasMfa(); } catch (e) { body.append(el("p", "form__hint", "Двоетапну перевірку зараз недоступно.")); return; }
    if (on) {
      body.append(el("p", "settings-sub", "Увімкнено: під час входу сайт просить код із застосунку-автентифікатора."));
      const off = el("button", "btn btn--ghost btn--sm", "Вимкнути"); off.type = "button";
      off.addEventListener("click", async () => {
        off.disabled = true;
        try { await SV.disableMfa(); onChange(); show(); } catch (e) { off.disabled = false; body.append(el("p", "form__hint", errText(e))); }
      });
      body.append(off);
      return;
    }
    body.append(el("p", "settings-sub", "Додатковий захист: окрім пароля, потрібен код із застосунку (Google Authenticator, Microsoft Authenticator, Authy тощо)."));
    const start = el("button", "btn btn--primary btn--sm", "Увімкнути 2FA"); start.type = "button";
    start.addEventListener("click", async () => {
      start.disabled = true;
      try {
        const en = await SV.startMfaEnroll();
        body.innerHTML = "";
        const w = el("div", "mfa-box");
        const img = el("img"); img.alt = "QR-код для застосунку-автентифікатора"; img.src = en.qr;
        const sec = el("p", "settings-sub", "Скануй QR-код у застосунку або введи ключ вручну: ");
        sec.append(el("code", null, en.secret));
        const f = field("Код із застосунку", "text", "setup-mfa", { inputMode: "numeric", autocomplete: "one-time-code", maxLength: 7, placeholder: "123456" });
        const ok = el("button", "btn btn--primary btn--sm", "Підтвердити"); ok.type = "button";
        const cancel = el("button", "auth-link", "Скасувати"); cancel.type = "button";
        const msg = el("p", "form__hint"); msg.setAttribute("role", "status");
        ok.addEventListener("click", async () => {
          const code = f.input.value.replace(/\s/g, "");
          if (!/^\d{6}$/.test(code)) { msg.textContent = "Код — шість цифр."; return; }
          ok.disabled = true;
          try { await SV.confirmMfa(en.id, code); onChange(); show(); }
          catch (e) { msg.textContent = errText(e); ok.disabled = false; }
        });
        cancel.addEventListener("click", async () => { await SV.cancelMfaEnroll(en.id); show(); });
        w.append(img, sec, f.wrap, ok, cancel, msg);
        body.append(w);
      } catch (e) { start.disabled = false; body.append(el("p", "form__hint", errText(e))); }
    });
    body.append(start);
  }
  await show();
  return box;
}

/* Малює блок у container. user — з sv-supabase (hasPassword). onChange() — коли щось змінилось. */
export async function mountAccountSetup(container, SV, user, onChange = () => {}) {
  container.innerHTML = "";
  const redraw = () => mountAccountSetup(container, SV, { ...user, hasPassword: true }, onChange);
  if (!user.hasPassword) container.append(passwordPart(SV, user, () => { onChange(); redraw(); }));
  container.append(await mfaPart(SV, onChange));
}
