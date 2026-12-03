// Keeps Muse accounts signed in. On one machine with a browser it pings every account,
// signs in again the ones whose session died (mailbox password from BB Env Catalog, the
// login code from the mailbox over IMAP), then copies the fresh cookies to every machine.
// CAPTCHA, a region block or a wrong password end that account's attempt; the cooldown
// keeps a failing account from being retried more than once per AUTO_LOGIN_COOLDOWN_MS.

export const SESSION_KEEPER_CRON = "*/30 * * * *";
export const AUTO_LOGIN_COOLDOWN_MS = 3 * 60 * 60 * 1000;

export type KeeperAccount = { id: string; label: string; status: "signed_in" | "signed_out" | "unknown" };

export type KeeperHost = {
  hostId: string;
  name: string;
  connected: boolean;
  status: {
    platform: string;
    chromeFound: boolean;
    runtime: { installed: boolean; dev: string | null };
    accounts: KeeperAccount[];
  } | null;
};

export type AutoLoginOutcome = { ok: boolean; status: string | null; error: string | null };

export type KeeperDeps = {
  listHosts(): Promise<KeeperHost[]>;
  checkAccounts(hostId: string): Promise<KeeperAccount[]>;
  autoLogin(hostId: string, accountId: string): Promise<AutoLoginOutcome>;
  syncFrom(hostId: string, accountId: string, hosts: KeeperHost[]): Promise<Array<{ ok: boolean }>>;
  now(): number;
};

export type KeeperResult = {
  loginHost: string | null;
  checked: number;
  signedIn: Array<AutoLoginOutcome & { id: string; copiedTo: number }>;
  respread: string[];
};

const isEmailAccount = (a: KeeperAccount) => a.label.includes("@");

/**
 * The machine that signs accounts in: the configured host id or name, or else the connected
 * machine with a browser and the runtime that holds the most mailbox accounts. A configured
 * host that is offline or has no browser returns null rather than falling back to another one.
 */
export function pickLoginHost(hosts: KeeperHost[], preferred: string): KeeperHost | null {
  const usable = hosts.filter(
    (h) =>
      h.connected &&
      h.status !== null &&
      h.status.chromeFound &&
      h.status.platform !== "win32" &&
      (h.status.runtime.installed || h.status.runtime.dev !== null),
  );
  const want = preferred.trim().toLowerCase();
  if (want) return usable.find((h) => h.hostId.toLowerCase() === want || h.name.toLowerCase() === want) ?? null;
  const mailboxes = (h: KeeperHost) => h.status?.accounts.filter(isEmailAccount).length ?? 0;
  return usable.reduce<KeeperHost | null>((best, h) => (!best || mailboxes(h) > mailboxes(best) ? h : best), null);
}

/** Mailbox accounts whose session is gone and that were not tried within the cooldown. */
export function dueForAutoLogin(accounts: KeeperAccount[], attempts: Map<string, number>, now: number): KeeperAccount[] {
  return accounts.filter((a) => {
    if (a.status !== "signed_out" || !isEmailAccount(a)) return false;
    const last = attempts.get(a.id);
    return last === undefined || now - last >= AUTO_LOGIN_COOLDOWN_MS;
  });
}

/**
 * Accounts alive on the login machine but signed out on another machine: they get the login
 * machine's cookies again (a sync that failed earlier, or a machine that was offline).
 */
export function staleElsewhere(hosts: KeeperHost[], loginHostId: string, alive: Set<string>): string[] {
  const stale = new Set<string>();
  for (const h of hosts) {
    if (h.hostId === loginHostId || !h.connected || !h.status) continue;
    for (const a of h.status.accounts) if (a.status === "signed_out" && alive.has(a.id)) stale.add(a.id);
  }
  return [...stale];
}

export async function keepSessions(
  deps: KeeperDeps,
  { preferredHost, attempts }: { preferredHost: string; attempts: Map<string, number> },
): Promise<KeeperResult> {
  const login = pickLoginHost(await deps.listHosts(), preferredHost);
  if (!login) return { loginHost: null, checked: 0, signedIn: [], respread: [] };

  const accounts = await deps.checkAccounts(login.hostId);
  const signedIn: KeeperResult["signedIn"] = [];
  for (const account of dueForAutoLogin(accounts, attempts, deps.now())) {
    attempts.set(account.id, deps.now());
    let outcome: AutoLoginOutcome;
    try {
      outcome = await deps.autoLogin(login.hostId, account.id);
    } catch (e) {
      outcome = { ok: false, status: null, error: e instanceof Error ? e.message : String(e) };
    }
    let copiedTo = 0;
    if (outcome.ok) {
      const rows = await deps.syncFrom(login.hostId, account.id, await deps.listHosts());
      copiedTo = rows.filter((r) => r.ok).length;
    }
    signedIn.push({ id: account.id, ...outcome, copiedTo });
  }

  const alive = new Set(accounts.filter((a) => a.status === "signed_in").map((a) => a.id));
  const hosts = await deps.listHosts();
  const respread = staleElsewhere(hosts, login.hostId, alive);
  for (const id of respread) await deps.syncFrom(login.hostId, id, hosts);
  return { loginHost: login.name, checked: accounts.length, signedIn, respread };
}
