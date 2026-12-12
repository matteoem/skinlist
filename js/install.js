// Decides how to offer "install the app" on this device. Pure, so it can be tested without a browser.

export const DISMISS_DAYS = 14;

// Browsers built into other apps can't add to the home screen. WhatsApp on iPhone opens Safari's own
// view and can't be told apart: there the iPhone instructions still work through "Open in Safari".
const IN_APP = /FBAN|FBAV|Instagram|Line\/|Snapchat|TikTok|musical_ly|BytedanceWebview|Telegram|; wv\)/;

/**
 * Promises "prompt" (Chrome gave us a real install button), "android" / "ios" (show the steps),
 * "inapp" (open the page in the real browser first) or null (desktop, or already installed: offer nothing).
 */
export function installMode({ ua, touch, standalone, hasPrompt }) {
  if (standalone) return null;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch); // iPadOS reports as a Mac
  const android = /Android/.test(ua);
  if (!ios && !android) return null;
  if (IN_APP.test(ua)) return "inapp";
  if (ios) return "ios";
  return hasPrompt ? "prompt" : "android";
}

/** Whether the bar may show by itself: not after "installed", not within DISMISS_DAYS of a ✕. */
export function shouldNag(state, now) {
  if (state.installed) return false;
  return !(state.dismissed && now - state.dismissed < DISMISS_DAYS * 86400000);
}
