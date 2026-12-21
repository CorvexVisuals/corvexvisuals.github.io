/* =========================================================
   auth.js — вікно входу і реєстрації (на ВСІХ сторінках)

   Акаунти зберігає Supabase Auth:
   - email + пароль: «Увійти» або «Створити акаунт»
   Supabase сам перевіряє паролі, тримає сесію (після
   перезавантаження сторінки ти лишаєшся в акаунті) і надсилає
   листи для підтвердження пошти та скидання пароля.

   Налаштування (ключі проєкту Supabase) — у js/config.js.
   ========================================================= */

(function () {
  "use strict";

  const openButtons = document.querySelectorAll("[data-auth-open]");
  if (!openButtons.length) return;

  const SCRIPT_URL = document.currentScript && document.currentScript.src;
  const sbConfig = (window.SV_CONFIG || {}).supabase || {};
  const configured = !!(sbConfig.url && sbConfig.key);

  // Старий вхід зберігав ім'я в пам'яті браузера — більше не потрібен
  try { localStorage.removeItem("sv_user"); } catch (e) { /* немає доступу — не страшно */ }

  /* =========================================================
     ВІКНО. Створюємо його тут, а не в кожному HTML-файлі,
     щоб розмітка була в одному місці.
     ========================================================= */
  const dialog = document.createElement("dialog");
  dialog.className = "auth-dialog";
  dialog.setAttribute("aria-labelledby", "auth-title");
  dialog.innerHTML = `
    <button class="auth-dialog__close" type="button" aria-label="Закрити вікно" data-auth-close>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
    </button>

    <!-- Стан 1: ще не увійшов -->
    <div class="auth-dialog__view" data-view="signed-out">
      <h2 class="auth-dialog__title" id="auth-title">Вхід в акаунт</h2>
      <p class="auth-dialog__text">Увійди або створи акаунт Corvex Visuals.</p>

      <form class="auth-form" novalidate data-auth-form>
        <div class="form__field">
          <label class="form__label" for="auth-email">Email</label>
          <input class="form__input" type="email" id="auth-email" name="email" placeholder="you@example.com" autocomplete="email" inputmode="email" required>
        </div>

        <div class="form__field">
          <div class="auth-form__label-row">
            <label class="form__label" for="auth-password">Пароль</label>
            <button class="auth-link" type="button" data-auth-reset>Забули пароль?</button>
          </div>
          <div class="auth-password">
            <input class="form__input" type="password" id="auth-password" name="password" placeholder="Щонайменше 8 символів" autocomplete="current-password" minlength="8" required>
            <button class="auth-password__toggle" type="button" aria-label="Показати пароль" aria-pressed="false" data-auth-toggle>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
          </div>
        </div>

        <div class="auth-form__actions">
          <button class="btn btn--primary btn--block" type="submit" data-auth-signin>Увійти</button>
          <button class="btn btn--ghost btn--block" type="button" data-auth-signup>Створити акаунт</button>
        </div>
      </form>

      <div class="auth-divider" role="separator"><span>або</span></div>

      <div class="auth-providers">
        <button class="provider-btn" type="button" data-auth-provider="azure">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="2" y="2" width="9.5" height="9.5" fill="#f25022"/><rect x="12.5" y="2" width="9.5" height="9.5" fill="#7fba00"/><rect x="2" y="12.5" width="9.5" height="9.5" fill="#00a4ef"/><rect x="12.5" y="12.5" width="9.5" height="9.5" fill="#ffb900"/></svg>
          Продовжити з Microsoft
        </button>
        <button class="provider-btn" type="button" data-auth-provider="github">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>
          Продовжити з GitHub
        </button>
      </div>
    </div>

    <!-- Стан 1б: акаунт із двоетапною перевіркою — потрібен код -->
    <div class="auth-dialog__view" data-view="mfa" hidden>
      <h2 class="auth-dialog__title">Двоетапна перевірка</h2>
      <p class="auth-dialog__text">Введи шестизначний код із застосунку-автентифікатора.</p>
      <form class="auth-form" novalidate data-mfa-form>
        <div class="form__field">
          <label class="form__label" for="auth-mfa">Код</label>
          <input class="form__input" type="text" id="auth-mfa" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123456" required>
        </div>
        <div class="auth-form__actions">
          <button class="btn btn--primary btn--block" type="submit" data-mfa-submit>Підтвердити</button>
          <button class="btn btn--ghost btn--block" type="button" data-mfa-logout>Вийти</button>
        </div>
      </form>
    </div>

    <!-- Стан 2: увійшов -->
    <div class="auth-dialog__view" data-view="signed-in" hidden>
      <div class="auth-profile">
        <span class="auth-profile__avatar" data-auth-letter aria-hidden="true"></span>
        <div>
          <h2 class="auth-dialog__title auth-profile__name" data-auth-name></h2>
          <p class="auth-profile__email" data-auth-email></p>
        </div>
      </div>
      <div class="auth-badges">
        <span class="auth-badge" data-auth-role hidden></span>
      </div>
      <p class="auth-dialog__msg is-error" data-auth-banned hidden>
        Акаунт заблоковано адміністратором. Якщо це помилка — напиши нам у Telegram.
      </p>
      <a class="btn btn--primary btn--block auth-admin-link" href="admin.html" data-auth-admin hidden>Адмін-панель</a>
      <div class="auth-signed-actions">
        <a class="btn btn--ghost btn--block" href="settings.html" data-auth-settings>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>
          Налаштування
        </a>
        <button class="btn btn--ghost btn--block" type="button" data-auth-logout>Вийти</button>
      </div>
    </div>

    <!-- Повідомлення: помилки, «лист надіслано» тощо -->
    <p class="auth-dialog__msg" role="status" aria-live="polite" data-auth-msg></p>
  `;
  document.body.appendChild(dialog);

  const $ = (sel) => dialog.querySelector(sel);
  const form = $("[data-auth-form]");
  const emailInput = $("#auth-email");
  const passInput = $("#auth-password");
  const msgEl = $("[data-auth-msg]");
  const busyButtons = dialog.querySelectorAll("[data-auth-signin], [data-auth-signup], [data-auth-reset], [data-auth-provider], [data-mfa-submit]");

  function showMessage(text, kind) {
    msgEl.textContent = text || "";
    msgEl.classList.toggle("is-error", kind === "error");
  }

  function setBusy(busy) {
    busyButtons.forEach((b) => { b.disabled = busy; });
    dialog.classList.toggle("is-busy", busy);
  }

  function markInvalid(input, bad) {
    input.classList.toggle("is-invalid", bad);
    input.setAttribute("aria-invalid", bad ? "true" : "false");
  }

  /* ---------- Відкрити / закрити ---------- */
  openButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      showMessage("");
      dialog.showModal();
      if (!currentUser) emailInput.focus();
    });
  });
  $("[data-auth-close]").addEventListener("click", () => dialog.close());
  // «Скасував вхід»: закрив вікно, так і не ввійшовши (подія пишеться лише зі згодою — див. sv-supabase.js)
  dialog.addEventListener("close", () => {
    if (currentUser || mfaNeeded || signupSent) { signupSent = false; return; }
    ready.then(() => svMod.logEvent("login_cancel")).catch(() => {});
  });
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });

  /* ---------- Показати / сховати пароль ---------- */
  $("[data-auth-toggle]").addEventListener("click", function () {
    const show = passInput.type === "password";
    passInput.type = show ? "text" : "password";
    this.setAttribute("aria-pressed", String(show));
    this.setAttribute("aria-label", show ? "Сховати пароль" : "Показати пароль");
  });

  /* =========================================================
     SUPABASE — вантажимо одразу, щоб на кнопці в меню
     одразу було видно, що ти в акаунті.
     ========================================================= */
  let currentUser = null;
  let mfaNeeded = false;  // сесія є, але потрібен код двоетапної перевірки
  let signupSent = false; // людина створила акаунт і чекає лист — закриття вікна не «скасування»
  let account = null;     // { profile, admin, owner, banned } — див. sv-supabase.js
  let svMod = null;       // сам модуль sv-supabase.js

  function reloadAccount(user) {
    return svMod.loadAccount(user).then((acc) => {
      if (currentUser && currentUser.uid === user.uid) { account = acc; render(); }
    });
  }

  // Спільний модуль лежить поруч із цим файлом (js/sv-supabase.js)
  const moduleUrl = new URL("sv-supabase.js", SCRIPT_URL || location.href).href;
  const ready = configured
    ? import(moduleUrl).then((sv) => {
        svMod = sv;
        sv.onUser((user) => {
          currentUser = user;
          account = null;
          mfaNeeded = false;
          render();
          if (user) { reloadAccount(user); return; }
          sv.mfaPending().then((p) => {
            if (!p || currentUser) return;
            mfaNeeded = true;
            render();
            if (!dialog.open) dialog.showModal();
          }).catch(() => {});
        });
        offerEventsConsent(sv);
      })
    : Promise.reject(new Error("not-configured"));
  ready.catch(() => {}); // помилку покажемо, коли людина натисне кнопку

  function withAuth(action) {
    return ready.then(action, (err) => {
      showMessage(
        err && err.message === "not-configured"
          ? "Вхід не налаштований: додай ключі Supabase у js/config.js."
          : "Не вдалося з'єднатися із сервером входу. Перевір інтернет і спробуй ще раз.",
        "error"
      );
    });
  }

  /* ---------- Зрозумілі тексти помилок ---------- */
  function errorText(err) {
    switch (err && err.code) {
      case "auth/invalid-email": return "Схоже, в email помилка.";
      case "auth/missing-password": return "Введи пароль.";
      case "auth/invalid-credential":
      case "auth/invalid-login-credentials":
      case "auth/wrong-password":
      case "auth/user-not-found": return "Невірний email або пароль.";
      case "auth/email-already-in-use": return "Акаунт з таким email уже є. Натисни «Увійти».";
      case "auth/weak-password": return "Пароль закороткий — потрібно щонайменше 8 символів.";
      case "auth/too-many-requests": return "Забагато спроб. Зачекай кілька хвилин і спробуй знову.";
      case "auth/network-request-failed": return "Немає з'єднання з інтернетом.";
      case "auth/email-not-confirmed": return "Пошту ще не підтверджено. Відкрий посилання з листа (зазирни в «Спам») або натисни «Створити акаунт» ще раз — ми надішлемо лист знову.";
      case "auth/invalid-mfa-code": return "Невірний код. Спробуй ще раз.";
      case "auth/mfa-unavailable": return "Двоетапну перевірку не знайдено. Вийди й увійди знову.";
      case "auth/user-disabled": return "Цей акаунт заблоковано.";
      case "permission-denied": return "Немає прав на цю дію.";
      default: return "Щось пішло не так. Спробуй ще раз.";
    }
  }

  // Перевірка полів перед відправкою
  function readForm(needPassword) {
    const email = emailInput.value.trim();
    const password = passInput.value;
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    const passOk = password.length >= 8;
    markInvalid(emailInput, !emailOk);
    markInvalid(passInput, needPassword && !passOk);
    if (!emailOk) { showMessage("Введи правильний email.", "error"); emailInput.focus(); return null; }
    if (needPassword && !passOk) { showMessage("Пароль — щонайменше 8 символів.", "error"); passInput.focus(); return null; }
    return { email, password };
  }

  function run(promiseFactory) {
    setBusy(true);
    showMessage("");
    return withAuth(promiseFactory)
      .catch((err) => {
        console.error("[auth]", err);
        showMessage(errorText(err), "error");
      })
      .finally(() => setBusy(false));
  }

  /* ---------- Увійти (email + пароль) ---------- */
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const data = readForm(true);
    if (!data) return;
    run(() => svMod.signIn(data.email, data.password));
  });

  /* ---------- Створити акаунт ---------- */
  $("[data-auth-signup]").addEventListener("click", () => {
    const data = readForm(true);
    if (!data) return;
    run(() =>
      svMod.signUp(data.email, data.password).then(() => {
        signupSent = true;
        showMessage("Ми надіслали лист на " + data.email + ". Відкрий посилання з нього, щоб підтвердити пошту, — і увійди. Не бачиш листа — зазирни в «Спам».");
      })
    );
  });

  /* ---------- Забули пароль ---------- */
  $("[data-auth-reset]").addEventListener("click", () => {
    const data = readForm(false);
    if (!data) return;
    run(() =>
      svMod.resetPassword(data.email).then(() => {
        // Однаковий текст, є акаунт чи ні — щоб не можна було перевіряти чужі email
        showMessage("Якщо акаунт з цим email існує, ми надіслали на нього посилання для нового пароля.");
      })
    );
  });

  /* ---------- Вхід через Microsoft ---------- */
  dialog.querySelectorAll("[data-auth-provider]").forEach((btn) => {
    btn.addEventListener("click", () => {
      run(() => svMod.signInWithProvider(btn.dataset.authProvider));
    });
  });

  /* ---------- Код двоетапної перевірки ---------- */
  const mfaInput = $("#auth-mfa");
  $("[data-mfa-form]").addEventListener("submit", (e) => {
    e.preventDefault();
    const code = mfaInput.value.replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) { showMessage("Код — шість цифр.", "error"); mfaInput.focus(); return; }
    run(() => svMod.verifyMfaCode(code).then(() => { mfaInput.value = ""; location.reload(); }));
  });
  $("[data-mfa-logout]").addEventListener("click", () => {
    run(() => svMod.signOut().then(() => { mfaNeeded = false; render(); }));
  });

  /* ---------- Вийти ---------- */
  $("[data-auth-logout]").addEventListener("click", () => {
    run(() => svMod.signOut());
  });

  /* ---------- Показати потрібний стан ---------- */
  function displayName(user) {
    return user.displayName || (user.email ? user.email.split("@")[0] : "Гравець");
  }

  function render() {
    const user = currentUser;
    $('[data-view="signed-out"]').hidden = !!user || mfaNeeded;
    $('[data-view="mfa"]').hidden = !mfaNeeded || !!user;
    $('[data-view="signed-in"]').hidden = !user;
    // Повідомлення — одразу під кнопками, з якими людина зараз працює
    if (user) $('[data-view="signed-in"]').appendChild(msgEl);
    else if (mfaNeeded) $('[data-view="mfa"]').appendChild(msgEl);
    else $('[data-view="signed-out"] .auth-form__actions').after(msgEl);

    if (user) {
      const name = displayName(account ? account.user : user);
      $("[data-auth-name]").textContent = name;
      $("[data-auth-email]").textContent = user.email || "";
      paintAvatar($("[data-auth-letter]"), name, account && account.avatar);

      // Роль і блокування — коли профіль підвантажився з бази
      const roleEl = $("[data-auth-role]");
      roleEl.hidden = !(account && account.admin);
      roleEl.textContent = account && account.admin ? (account.title || (account.owner ? "Власник" : "Адмін")) : "";
      $("[data-auth-admin]").hidden = !(account && account.admin);
      $("[data-auth-banned]").hidden = !(account && account.banned);
      form.reset();
      markInvalid(emailInput, false);
      markInvalid(passInput, false);
    }

    openButtons.forEach((btn) => {
      btn.classList.toggle("is-signed-in", !!user);
      const letter = btn.querySelector(".account-btn__letter");
      if (letter) paintAvatar(letter, user ? displayName(account ? account.user : user) : "", user && account && account.avatar);
      btn.setAttribute("aria-label", user ? "Акаунт: " + displayName(account ? account.user : user) : "Вхід в акаунт");
    });
  }

  /* Аватар: власне фото, а поки його немає — перша літера ніка на кольорі акценту */
  function paintAvatar(el, name, photo) {
    el.textContent = photo ? "" : (name || "").charAt(0).toUpperCase();
    el.style.backgroundImage = photo ? "url(\"" + photo + "\")" : "";
    el.classList.toggle("has-photo", !!photo);
  }

  // Налаштування змінили нік чи фото — оновлюємо кнопку й вікно без перезавантаження
  document.addEventListener("sv:account-changed", () => { if (currentUser) reloadAccount(currentUser); });

  /* ---------- Згода на запис подій (банер зі стислим поясненням) ---------- */
  function offerEventsConsent(sv) {
    if (sv.eventsConsent() !== null) return;
    if (document.querySelector(".events-banner")) return;
    const bar = document.createElement("div");
    bar.className = "events-banner";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Приватність");
    bar.innerHTML = `
      <p>Можна записувати, що ти увійшов, зареєструвався чи скасував вхід, і що запускав лаунчер: лише час, тип події та анонімний ідентифікатор. Без паролів, токенів і IP-адреси. Вимкнути можна будь-коли в «Налаштування → Приватність».</p>
      <div class="events-banner__actions">
        <button class="btn btn--primary btn--sm" type="button" data-consent="yes">Дозволити</button>
        <button class="btn btn--ghost btn--sm" type="button" data-consent="no">Ні, дякую</button>
      </div>`;
    bar.querySelectorAll("[data-consent]").forEach((b) => b.addEventListener("click", () => {
      sv.setEventsConsent(b.dataset.consent === "yes");
      bar.remove();
    }));
    document.body.appendChild(bar);
  }

  render();
})();
