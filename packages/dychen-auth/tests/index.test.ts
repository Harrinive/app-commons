import { describe, expect, it } from "vitest";
import {
  authenticateRequest,
  buildClearCookieHeaders,
  buildLoginUrl,
  buildSessionCookie,
  checkLoginRateLimit,
  clearLoginRateLimit,
  createSessionToken,
  parseAdminUsers,
  parseUsersMap,
  RATE_LIMIT_MAX_ATTEMPTS,
  RATE_LIMIT_WINDOW_MS,
  readCookie,
  recordFailedLogin,
  resolveCookieDomain,
  sanitizeReturnUrl,
  SESSION_COOKIE_NAME,
  timingSafeEqualString,
  verifyCredentials,
  verifySessionToken,
  type RateLimitDb,
} from "../src/index.js";

function createMemoryRateLimitDb(): RateLimitDb {
  const store = new Map<string, { attempts: number; window_start: number }>();
  return {
    prepare(query: string) {
      return {
        bind(...values: unknown[]) {
          return {
            async first<T>() {
              if (query.startsWith("SELECT")) {
                const row = store.get(String(values[0]));
                return (row ? { ...row } : null) as T | null;
              }
              return null;
            },
            async run() {
              if (query.startsWith("INSERT")) {
                store.set(String(values[0]), { attempts: 1, window_start: Number(values[1]) });
              } else if (query.startsWith("UPDATE")) {
                const key = String(values[0]);
                const existing = store.get(key);
                if (existing) {
                  existing.attempts += 1;
                }
              } else if (query.startsWith("DELETE")) {
                store.delete(String(values[0]));
              }
              return { success: true };
            },
          };
        },
      };
    },
  };
}

describe("dychen-auth tokens and credentials", () => {
  it("signs and verifies session tokens including unicode usernames", async () => {
    const secret = "test-shared-secret-32-bytes-long";
    const now = 1_700_000_000_000;
    const token = await createSessionToken("harry", secret, now);
    expect(await verifySessionToken(token, secret, now + 1000)).toBe("harry");

    const unicodeToken = await createSessionToken("用户A", secret, now);
    expect(await verifySessionToken(unicodeToken, secret, now + 1000)).toBe("用户A");
  });

  it("rejects tampered, expired, or wrong-secret tokens", async () => {
    const secret = "test-shared-secret-32-bytes-long";
    const now = 1_700_000_000_000;
    const token = await createSessionToken("harry", secret, now, 60);

    expect(await verifySessionToken(token, "wrong-secret", now + 1000)).toBeNull();
    expect(await verifySessionToken(token, secret, now + 61_000)).toBeNull();

    const parts = token.split(".");
    parts[2] = "YWRtaW4";
    expect(await verifySessionToken(parts.join("."), secret, now + 1000)).toBeNull();
  });

  it("parses users with colons in passwords and verifies credentials safely", async () => {
    const users = parseUsersMap("harry:pass:with:colons, guest : simple ");
    expect(users.get("harry")).toBe("pass:with:colons");
    expect(users.get("guest")).toBe(" simple");

    expect(await verifyCredentials(users, "harry", "pass:with:colons")).toBe(true);
    expect(await verifyCredentials(users, "harry", "wrong")).toBe(false);
    expect(await verifyCredentials(users, "nobody", "pass:with:colons")).toBe(false);
    expect(await timingSafeEqualString("abc", "abc")).toBe(true);
    expect(await timingSafeEqualString("abc", "abd")).toBe(false);
  });

  it("authenticates requests and resolves admin flags", async () => {
    const secret = "test-shared-secret";
    const token = await createSessionToken("harry", secret);
    const req = new Request("https://cycloud.dychen.net/api/dashboard", {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}` },
    });

    const adminIdentity = await authenticateRequest(req, {
      AUTH_SECRET: secret,
      ADMIN_USERS: "harry,admin2",
    });
    expect(adminIdentity).toEqual({ authenticated: true, user: "harry", isAdmin: true });

    const viewerIdentity = await authenticateRequest(req, {
      AUTH_SECRET: secret,
      ADMIN_USERS: "other",
    });
    expect(viewerIdentity).toEqual({ authenticated: true, user: "harry", isAdmin: false });
    expect(parseAdminUsers(" a , b ").has("b")).toBe(true);
  });
});

describe("dychen-auth cookies and redirects", () => {
  it("scopes cookies to .dychen.net on dychen.net subdomains and host-only on loopback", () => {
    expect(resolveCookieDomain("https://auth.dychen.net/login")).toBe(".dychen.net");
    expect(resolveCookieDomain("https://dychen.net/")).toBe(".dychen.net");
    expect(resolveCookieDomain("http://127.0.0.1:8787/login")).toBeNull();
    expect(resolveCookieDomain("https://example.com/login")).toBeNull();

    const prodCookie = buildSessionCookie("tok+1", "https://auth.dychen.net/api/auth/login");
    expect(prodCookie).toContain("dy_session=tok%2B1");
    expect(prodCookie).toContain("Domain=.dychen.net");
    expect(prodCookie).toContain("Secure");
    expect(prodCookie).toContain("HttpOnly");
    expect(prodCookie).toContain("SameSite=Lax");

    const localCookie = buildSessionCookie("tok", "http://127.0.0.1:8787/api/auth/login");
    expect(localCookie).not.toContain("Domain=");
    expect(localCookie).not.toContain("Secure");

    expect(readCookie("foo=1; dy_session=tok%2B1", SESSION_COOKIE_NAME)).toBe("tok+1");
  });

  it("builds clear cookie headers for domain, host-only, and legacy cookies", () => {
    const headers = buildClearCookieHeaders("https://surveys.dychen.net/api/auth/logout", {
      legacyCookieNames: ["ms_session"],
    });
    expect(headers).toHaveLength(3);
    expect(headers[0]).toContain("dy_session=");
    expect(headers[0]).toContain("Domain=.dychen.net");
    expect(headers[0]).toContain("Max-Age=0");
    expect(headers[1]).toContain("dy_session=");
    expect(headers[1]).not.toContain("Domain=");
    expect(headers[2]).toContain("ms_session=");
    expect(headers[2]).toContain("Max-Age=0");
  });

  it("sanitizes return URLs strictly to https *.dychen.net (and loopback only on loopback)", () => {
    expect(
      sanitizeReturnUrl("https://surveys.dychen.net/report?a=1", "https://auth.dychen.net/login")
    ).toBe("https://surveys.dychen.net/report?a=1");
    expect(
      sanitizeReturnUrl("https://dychen.net/", "https://auth.dychen.net/login")
    ).toBe("https://dychen.net/");
    expect(
      sanitizeReturnUrl("https://evil.com/phish", "https://auth.dychen.net/login")
    ).toBe("https://dychen.net/");
    expect(
      sanitizeReturnUrl("https://dychen.net.evil.com/", "https://auth.dychen.net/login")
    ).toBe("https://dychen.net/");
    expect(
      sanitizeReturnUrl("http://surveys.dychen.net/", "https://auth.dychen.net/login")
    ).toBe("https://dychen.net/");
    expect(
      sanitizeReturnUrl("https://user:pass@surveys.dychen.net/", "https://auth.dychen.net/login")
    ).toBe("https://dychen.net/");
    expect(
      sanitizeReturnUrl("http://127.0.0.1:8787/", "https://auth.dychen.net/login")
    ).toBe("https://dychen.net/");
    expect(
      sanitizeReturnUrl("http://127.0.0.1:8788/build", "http://127.0.0.1:8787/login")
    ).toBe("http://127.0.0.1:8788/build");
  });

  it("builds login redirect URLs with next, lang, and switch flags", () => {
    const url = buildLoginUrl(
      "https://cycloud.dychen.net/edit?id=4",
      { AUTH_ORIGIN: "https://auth.dychen.net" },
      { lang: "en", switchAccount: true }
    );
    const parsed = new URL(url);
    expect(parsed.origin).toBe("https://auth.dychen.net");
    expect(parsed.pathname).toBe("/login");
    expect(parsed.searchParams.get("next")).toBe("https://cycloud.dychen.net/edit?id=4");
    expect(parsed.searchParams.get("lang")).toBe("en");
    expect(parsed.searchParams.get("switch")).toBe("1");
  });
});

describe("dychen-auth D1 rate limiter", () => {
  it("blocks after max failed attempts and resets after window or clear", async () => {
    const db = createMemoryRateLimitDb();
    const key = "login:1.2.3.4";
    const start = 1_700_000_000_000;

    for (let i = 0; i < RATE_LIMIT_MAX_ATTEMPTS; i += 1) {
      expect((await checkLoginRateLimit(db, key, start + i * 1000)).allowed).toBe(true);
      await recordFailedLogin(db, key, start + i * 1000);
    }

    const blocked = await checkLoginRateLimit(db, key, start + 20_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    const afterWindow = await checkLoginRateLimit(db, key, start + RATE_LIMIT_WINDOW_MS + 1);
    expect(afterWindow.allowed).toBe(true);

    await clearLoginRateLimit(db, key);
    expect((await checkLoginRateLimit(db, key, start + 20_000)).allowed).toBe(true);
  });
});
