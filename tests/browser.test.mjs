import assert from "node:assert/strict";
import test from "node:test";
import { findBrowser, missingBrowserMessage } from "../bridge/browser.mjs";

const CHROME_MAC = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const EGO_SYSTEM = "/Applications/ego lite.app/Contents/MacOS/ego lite";
const EGO_USER = "/Users/me/Applications/ego lite.app/Contents/MacOS/ego lite";

/** @param {string[]} present */
function existsOnly(present) {
  const set = new Set(present);
  return (/** @type {string} */ p) => set.has(p);
}

test("findBrowser prefers Google Chrome over ego lite", () => {
  const found = findBrowser({ env: {}, home: "/Users/me", exists: existsOnly([CHROME_MAC, EGO_SYSTEM]) });
  assert.deepEqual(found, { name: "chrome", path: CHROME_MAC });
});

test("findBrowser falls back to ego lite in /Applications, then ~/Applications", () => {
  assert.deepEqual(findBrowser({ env: {}, home: "/Users/me", exists: existsOnly([EGO_SYSTEM, EGO_USER]) }), {
    name: "ego-lite",
    path: EGO_SYSTEM,
  });
  assert.deepEqual(findBrowser({ env: {}, home: "/Users/me", exists: existsOnly([EGO_USER]) }), {
    name: "ego-lite",
    path: EGO_USER,
  });
});

test("findBrowser uses MUSE_BROWSER_PATH before any detected browser", () => {
  const env = { MUSE_BROWSER_PATH: " /opt/chromium/chrome " };
  const found = findBrowser({ env, home: "/Users/me", exists: existsOnly(["/opt/chromium/chrome", CHROME_MAC]) });
  assert.deepEqual(found, { name: "custom", path: "/opt/chromium/chrome" });
});

test("a missing MUSE_BROWSER_PATH is reported instead of silently using another browser", () => {
  const env = { MUSE_BROWSER_PATH: "/nope/chrome" };
  assert.equal(findBrowser({ env, home: "/Users/me", exists: existsOnly([CHROME_MAC]) }), null);
  assert.match(missingBrowserMessage({ env }), /MUSE_BROWSER_PATH does not exist: \/nope\/chrome/);
});

test("findBrowser returns null and names both browsers when nothing is installed", () => {
  assert.equal(findBrowser({ env: {}, home: "/Users/me", exists: existsOnly([]) }), null);
  assert.match(missingBrowserMessage({ env: {} }), /Google Chrome or ego lite/);
});
