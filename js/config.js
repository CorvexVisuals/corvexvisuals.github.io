/* =========================================================
   config.js — налаштування сайту
   Підключається на всіх сторінках ПЕРЕД auth.js.
   ========================================================= */

window.SV_CONFIG = {
  /* Telegram-бот Corvex Client. Поки botUrl порожній, кнопки «Бот» приховані.
     Коли створиш бота в @BotFather, впиши сюди його адресу, напр. "https://t.me/ІмʼяБота". */
  botUrl: "https://t.me/CorvexVisualsBot",

  /* ---------- Supabase (акаунти, профілі, підтримка) ----------
     Ці значення — НЕ секрет: «publishable» ключ так і задуманий, що лежить
     у коді сайту. Захист — у правилах RLS в базі (supabase/schema.sql).
     Секретний ключ (sb_secret_…) сюди НІКОЛИ не вставляй.

     Де взяти: https://supabase.com/dashboard → проєкт → Project Settings → API Keys. */
  supabase: {
    url: "https://mtaupbtogkdptycitwgb.supabase.co",
    key: "sb_publishable_hCHckk5W4TukiOuV0puKdw_UhKI0fna",
  },
};
