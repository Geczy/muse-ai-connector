import assert from "node:assert/strict";
import test from "node:test";
import {
  AUTO_LOGIN_COOLDOWN_MS,
  dueForAutoLogin,
  keepSessions,
  pickLoginHost,
  staleElsewhere,
} from "../src/modules/session-keeper/session-keeper.ts";

function acc(id, status, label = `${id}@mail.com`) {
  return { id, label, status };
}

function host(hostId, name, { accounts = [], chromeFound = true, platform = "darwin", installed = true, connected = true } = {}) {
  return {
    hostId,
    name,
    connected,
    status: { platform, chromeFound, runtime: { installed, dev: null }, accounts },
  };
}

test("pickLoginHost takes the browser machine holding the most mailbox accounts", () => {
  const laptop = host("h-laptop", "MacBook", { accounts: [] });
  const mini = host("h-mini", "Mac mini", { accounts: [acc("a", "signed_in"), acc("b", "signed_out")] });
  const win = host("h-win", "Windows", { platform: "win32", accounts: [acc("a", "signed_in"), acc("b", "x"), acc("c", "x")] });
  const noBrowser = host("h-hub", "Hub", { chromeFound: false, accounts: [acc("a", "x"), acc("b", "x"), acc("c", "x")] });
  assert.equal(pickLoginHost([laptop, win, noBrowser, mini], "")?.hostId, "h-mini");
});

test("pickLoginHost honours the configured host and never falls back to another", () => {
  const mini = host("h-mini", "Mac mini", { accounts: [acc("a", "signed_in")] });
  const ovh = host("h-ovh", "OVH", { accounts: [acc("a", "signed_in"), acc("b", "signed_in")] });
  assert.equal(pickLoginHost([mini, ovh], "mac MINI")?.hostId, "h-mini");
  assert.equal(pickLoginHost([mini, ovh], "h-ovh")?.hostId, "h-ovh");
  const offline = host("h-mini", "Mac mini", { connected: false });
  assert.equal(pickLoginHost([offline, ovh], "h-mini"), null);
});

test("dueForAutoLogin picks signed-out mailbox accounts outside the cooldown", () => {
  const now = 10 * AUTO_LOGIN_COOLDOWN_MS;
  const accounts = [
    acc("dead", "signed_out"),
    acc("alive", "signed_in"),
    acc("unknown", "unknown"),
    acc("main", "signed_out", "main"),
    acc("recent", "signed_out"),
    acc("old", "signed_out"),
  ];
  const attempts = new Map([
    ["recent", now - AUTO_LOGIN_COOLDOWN_MS + 1],
    ["old", now - AUTO_LOGIN_COOLDOWN_MS],
  ]);
  assert.deepEqual(dueForAutoLogin(accounts, attempts, now).map((a) => a.id), ["dead", "old"]);
});

test("staleElsewhere lists accounts alive on the login host but signed out on another connected host", () => {
  const hosts = [
    host("h-mini", "Mac mini", { accounts: [acc("a", "signed_in"), acc("b", "signed_in")] }),
    host("h-ovh", "OVH", { accounts: [acc("a", "signed_out"), acc("b", "signed_in"), acc("c", "signed_out")] }),
    host("h-off", "Off", { connected: false, accounts: [acc("b", "signed_out")] }),
  ];
  assert.deepEqual(staleElsewhere(hosts, "h-mini", new Set(["a", "b"])), ["a"]);
});

test("keepSessions signs in dead accounts once, copies them out, and respects the cooldown", async () => {
  const mini = host("h-mini", "Mac mini", { accounts: [acc("a", "signed_out"), acc("b", "signed_out"), acc("c", "signed_in")] });
  const ovh = host("h-ovh", "OVH", { accounts: [acc("c", "signed_out")] });
  const calls = [];
  let clock = 1_000_000;
  const deps = {
    listHosts: async () => [mini, ovh],
    checkAccounts: async (hostId) => {
      calls.push(["check", hostId]);
      return mini.status.accounts;
    },
    autoLogin: async (hostId, id) => {
      calls.push(["login", hostId, id]);
      if (id === "b") throw new Error("captcha_blocked");
      return { ok: true, status: "signed_in", error: null };
    },
    syncFrom: async (hostId, id) => {
      calls.push(["sync", hostId, id]);
      return [{ ok: true }];
    },
    now: () => clock,
  };
  const attempts = new Map();
  const first = await keepSessions(deps, { preferredHost: "", attempts });
  assert.equal(first.loginHost, "Mac mini");
  assert.equal(first.checked, 3);
  assert.deepEqual(
    first.signedIn.map((r) => [r.id, r.ok, r.error, r.copiedTo]),
    [
      ["a", true, null, 1],
      ["b", false, "captcha_blocked", 0],
    ],
  );
  assert.deepEqual(first.respread, ["c"]);
  assert.deepEqual(calls, [
    ["check", "h-mini"],
    ["login", "h-mini", "a"],
    ["sync", "h-mini", "a"],
    ["login", "h-mini", "b"],
    ["sync", "h-mini", "c"],
  ]);

  calls.length = 0;
  clock += 60_000;
  const second = await keepSessions(deps, { preferredHost: "", attempts });
  assert.deepEqual(second.signedIn, []);
  assert.ok(!calls.some((c) => c[0] === "login"), "no retry inside the cooldown");
});

test("keepSessions does nothing without a usable login host", async () => {
  const deps = {
    listHosts: async () => [host("h-win", "Windows", { platform: "win32" })],
    checkAccounts: async () => assert.fail("must not check"),
    autoLogin: async () => assert.fail("must not sign in"),
    syncFrom: async () => assert.fail("must not sync"),
    now: () => 0,
  };
  assert.deepEqual(await keepSessions(deps, { preferredHost: "", attempts: new Map() }), {
    loginHost: null,
    checked: 0,
    signedIn: [],
    respread: [],
  });
});
