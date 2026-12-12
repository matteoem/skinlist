import { test } from "node:test";
import assert from "node:assert/strict";
import { installMode, shouldNag, DISMISS_DAYS } from "../../js/install.js";

const UA = {
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  ipad: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  instagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0.0.0",
  androidWebview: "Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36",
  desktop: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};
const mode = (ua, extra = {}) => installMode({ ua, touch: false, standalone: false, hasPrompt: false, ...extra });

test("iPhone and iPad get the Share-menu instructions", () => {
  assert.equal(mode(UA.iphone), "ios");
  assert.equal(mode(UA.ipad, { touch: true }), "ios"); // iPadOS says "Macintosh"; touch gives it away
  assert.equal(mode(UA.ipad), null); // a real Mac
});

test("Android: the real Install button when Chrome offers it, instructions otherwise", () => {
  assert.equal(mode(UA.android, { hasPrompt: true }), "prompt");
  assert.equal(mode(UA.android), "android");
});

test("in-app browsers can't install: ask to open the page in the real browser", () => {
  assert.equal(mode(UA.instagram), "inapp");
  assert.equal(mode(UA.androidWebview), "inapp");
});

test("never inside the installed app, never on desktop", () => {
  assert.equal(mode(UA.iphone, { standalone: true }), null);
  assert.equal(mode(UA.desktop), null);
  assert.equal(mode(UA.desktop, { hasPrompt: true }), null);
});

test("closing it hides it for 14 days; installing hides it for good", () => {
  const day = 86400000, now = 100 * day;
  assert.equal(shouldNag({}, now), true);
  assert.equal(shouldNag({ dismissed: now - (DISMISS_DAYS - 1) * day }, now), false);
  assert.equal(shouldNag({ dismissed: now - (DISMISS_DAYS + 1) * day }, now), true);
  assert.equal(shouldNag({ installed: true }, now), false);
});
