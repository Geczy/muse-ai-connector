// Picks the Chromium browser that runs Muse sign-in windows and the Playwright fallback.
// Plain ESM, Node built-ins only: host.mjs bundles it and the runtime imports it directly.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/google-chrome",
];
// A macOS app bundle path: always POSIX separators, whatever OS evaluates it.
const EGO_LITE_BINARY = "ego lite.app/Contents/MacOS/ego lite";

/** @typedef {{ name: "custom" | "chrome" | "ego-lite", path: string }} MuseBrowser */

/**
 * `MUSE_BROWSER_PATH` wins; otherwise Google Chrome, then ego lite (macOS).
 * A set but missing `MUSE_BROWSER_PATH` returns null instead of silently using another browser.
 * @param {{ env?: Record<string, string | undefined>, home?: string, exists?: (p: string) => boolean }} [opts]
 * @returns {MuseBrowser | null}
 */
export function findBrowser({ env = process.env, home = os.homedir(), exists = fs.existsSync } = {}) {
  const override = env.MUSE_BROWSER_PATH?.trim();
  if (override) return exists(override) ? { name: "custom", path: override } : null;
  const chrome = CHROME_PATHS.find((p) => exists(p));
  if (chrome) return { name: "chrome", path: chrome };
  const ego = [path.posix.join("/Applications", EGO_LITE_BINARY), path.posix.join(home, "Applications", EGO_LITE_BINARY)].find(
    (p) => exists(p),
  );
  return ego ? { name: "ego-lite", path: ego } : null;
}

/**
 * @param {{ env?: Record<string, string | undefined> }} [opts]
 */
export function missingBrowserMessage({ env = process.env } = {}) {
  const override = env.MUSE_BROWSER_PATH?.trim();
  if (override) return `MUSE_BROWSER_PATH does not exist: ${override}`;
  return "A Chromium browser is required: Google Chrome or ego lite (or set MUSE_BROWSER_PATH).";
}
