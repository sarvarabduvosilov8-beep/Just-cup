// Telegram bots can send files of up to 50 MB; stay a little under it.
export const TELEGRAM_MAX_BYTES = 49 * 1024 * 1024;

type TelegramWebApp = { initData: string; ready: () => void; expand: () => void };

/** Launch data when the site is open inside the Telegram bot as a Mini App, otherwise null. Browser only. */
export function telegramInitData(): string | null {
  const app = (window as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
  if (!app || !app.initData) return null;
  app.ready();
  app.expand();
  return app.initData;
}

