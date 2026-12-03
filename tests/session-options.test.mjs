import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { BUSY_TEXTS, COMPOSER_SELECTOR, launchOptions } from "../bridge/session.mjs";

const sessionSrc = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bridge", "session.mjs"), "utf8");

test("launchOptions forces en-US and uses the Chrome channel for Google Chrome", () => {
  const chrome = { name: "chrome", path: "/usr/bin/google-chrome" };
  const headed = launchOptions({ headless: false, browser: chrome });
  assert.equal(headed.channel, "chrome");
  assert.equal(headed.executablePath, undefined);
  assert.equal(headed.locale, "en-US");
  assert.equal(headed.headless, false);
  assert.ok(headed.args.includes("--lang=en-US"));
  const hidden = launchOptions({ headless: true, browser: chrome });
  assert.equal(hidden.headless, true);
});

test("launchOptions launches ego lite and MUSE_BROWSER_PATH by executable path", () => {
  const egoPath = "/Applications/ego lite.app/Contents/MacOS/ego lite";
  const ego = launchOptions({ headless: true, browser: { name: "ego-lite", path: egoPath } });
  assert.equal(ego.executablePath, egoPath);
  assert.equal(ego.channel, undefined);
  assert.equal(ego.locale, "en-US");
  assert.ok(ego.args.includes("--lang=en-US"));
  assert.ok(ego.args.includes("--skip-onboarding"));
  const custom = launchOptions({ headless: false, browser: { name: "custom", path: "/opt/chromium/chrome" } });
  assert.equal(custom.executablePath, "/opt/chromium/chrome");
  assert.equal(custom.headless, false);
  assert.ok(!custom.args.includes("--skip-onboarding"));
  const chrome = launchOptions({ headless: true, browser: { name: "chrome", path: "/usr/bin/google-chrome" } });
  assert.ok(!chrome.args.includes("--skip-onboarding"));
});

test("launchOptions keeps the Chrome channel when no browser is found", () => {
  assert.equal(launchOptions({ headless: true, browser: null }).channel, "chrome");
});

test("COMPOSER_SELECTOR is a textarea CSS selector", () => {
  assert.equal(typeof COMPOSER_SELECTOR, "string");
  assert.match(COMPOSER_SELECTOR, /textarea/);
});

test("BUSY_TEXTS includes is working", () => {
  assert.ok(Array.isArray(BUSY_TEXTS));
  assert.ok(BUSY_TEXTS.includes("is working"));
});

test("openSession launches with launchOptions and send uses COMPOSER_SELECTOR", () => {
  assert.match(sessionSrc, /launchPersistentContext\(\s*userDataDir\s*,\s*launchOptions\(\s*\{\s*headless\s*\}\s*\)\s*\)/);
  assert.match(sessionSrc, /page\.locator\(\s*COMPOSER_SELECTOR\s*\)/);
  assert.doesNotMatch(sessionSrc, /getByRole\(\s*"textbox"\s*,\s*\{\s*name:\s*"Message"/);
});
