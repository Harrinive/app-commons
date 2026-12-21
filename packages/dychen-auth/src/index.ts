export const SESSION_COOKIE_NAME = "dy_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
export const DEFAULT_AUTH_ORIGIN = "https://auth.dychen.net";
export const DEFAULT_COOKIE_DOMAIN = ".dychen.net";
export const DEFAULT_ALLOWED_HOST_SUFFIX = "dychen.net";
export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const RATE_LIMIT_MAX_ATTEMPTS = 10;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export type AuthLang = "en" | "zh";

export type DychenAuthEnv = {
  AUTH_SECRET?: string;
  AUTH_ORIGIN?: string;
  COOKIE_DOMAIN?: string;
  ADMIN_USERS?: string;
  ALLOWED_RETURN_SUFFIX?: string;
};

export type AuthIdentity =
  | { authenticated: true; user: string; isAdmin: boolean }
  | { authenticated: false; user: null; isAdmin: false };

export type RateLimitPreparedStatement = {
  bind: (...values: unknown[]) => {
    first: <T = Record<string, unknown>>() => Promise<T | null>;
    run: () => Promise<unknown>;
  };
};

export type RateLimitDb = {
  prepare: (query: string) => RateLimitPreparedStatement;
};

export type CookieBuildOptions = {
  cookieName?: string;
  domain?: string;
  ttlSeconds?: number;
};

export type ClearCookieOptions = {
  cookieName?: string;
  domain?: string;
  legacyCookieNames?: readonly string[];
};

export type ReturnUrlOptions = {
  fallbackUrl?: string;
  allowedSuffix?: string;
};

export type LoginUrlOptions = {
  nextUrl?: string;
  lang?: AuthLang;
  switchAccount?: boolean;
};

type SubtleWithTimingSafe = SubtleCrypto & {
  timingSafeEqual?: (a: ArrayBufferView | ArrayBuffer, b: ArrayBufferView | ArrayBuffer) => boolean;
};

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function encodeBase64Url(value: string): string {
  const bytes = encoder.encode(value);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64Url(encoded: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  const padded = encoded
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(encoded.length / 4) * 4, "=");
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return decoder.decode(bytes);
  } catch {
    return null;
  }
}

export async function timingSafeEqualString(provided: string, expected: string): Promise<boolean> {
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);

  const subtle = crypto.subtle as SubtleWithTimingSafe;
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(providedHash, expectedHash);
  }

  const a = new Uint8Array(providedHash);
  const b = new Uint8Array(expectedHash);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

async function signPayload(payload: string, secret: string): Promise<string> {
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return toHex(sig);
}

export async function createSessionToken(
  username: string,
  secret: string,
  nowMs: number = Date.now(),
  ttlSeconds: number = SESSION_TTL_SECONDS
): Promise<string> {
  const trimmedUser = username.trim();
  if (!trimmedUser) {
    throw new Error("Username must be non-empty.");
  }
  if (!secret) {
    throw new Error("AUTH_SECRET must be non-empty.");
  }
  const exp = Math.floor(nowMs / 1000) + ttlSeconds;
  const encodedUser = encodeBase64Url(trimmedUser);
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const nonce = toHex(nonceBytes.buffer);
  const payload = `v1.${exp}.${encodedUser}.${nonce}`;
  const sig = await signPayload(payload, secret);
  return `${payload}.${sig}`;
}

export async function verifySessionToken(
  token: string | null | undefined,
  secret: string,
  nowMs: number = Date.now()
): Promise<string | null> {
  if (!token || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 5 || parts[0] !== "v1") return null;

  const exp = Number(parts[1]);
  if (!Number.isInteger(exp) || exp <= Math.floor(nowMs / 1000)) return null;

  const username = decodeBase64Url(parts[2]);
  if (!username) return null;

  const payload = `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3]}`;
  const expectedSig = await signPayload(payload, secret);
  const matches = await timingSafeEqualString(parts[4], expectedSig);
  return matches ? username : null;
}

export function parseUsersMap(raw: string | undefined): ReadonlyMap<string, string> {
  const users = new Map<string, string>();
  if (!raw) return users;
  for (const entry of raw.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const colonIndex = trimmed.indexOf(":");
    if (colonIndex <= 0) continue;
    const username = trimmed.slice(0, colonIndex).trim();
    const password = trimmed.slice(colonIndex + 1);
    if (username) {
      users.set(username, password);
    }
  }
  return users;
}

export function parseAdminUsers(raw: string | undefined): ReadonlySet<string> {
  const admins = new Set<string>();
  if (!raw) return admins;
  for (const entry of raw.split(",")) {
    const username = entry.trim();
    if (username) {
      admins.add(username);
    }
  }
  return admins;
}

export async function verifyCredentials(
  users: ReadonlyMap<string, string>,
  username: string,
  password: string
): Promise<boolean> {
  const trimmedUser = username.trim();
  const expected = users.get(trimmedUser);
  const match = await timingSafeEqualString(password, expected ?? "invalid-placeholder-secret");
  return expected !== undefined && match;
}

export function readCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "::1" || lower === "[::1]";
}

export function resolveCookieDomain(
  requestUrl: string,
  configuredDomain: string = DEFAULT_COOKIE_DOMAIN
): string | null {
  let hostname: string;
  try {
    hostname = new URL(requestUrl).hostname.toLowerCase();
  } catch {
    return null;
  }

  if (isLoopbackHost(hostname)) return null;

  const bare = configuredDomain.trim().replace(/^\.+/, "").toLowerCase();
  if (!bare) return null;

  if (hostname === bare || hostname.endsWith(`.${bare}`)) {
    return `.${bare}`;
  }
  return null;
}

export function buildSessionCookie(
  token: string,
  requestUrl: string,
  options: CookieBuildOptions = {}
): string {
  const cookieName = options.cookieName ?? SESSION_COOKIE_NAME;
  const ttlSeconds = options.ttlSeconds ?? SESSION_TTL_SECONDS;
  const isHttps = new URL(requestUrl).protocol === "https:";
  const domain = resolveCookieDomain(requestUrl, options.domain);
  const attrs = [
    `${cookieName}=${encodeURIComponent(token)}`,
    "Path=/",
    `Max-Age=${ttlSeconds}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (domain) {
    attrs.push(`Domain=${domain}`);
  }
  if (isHttps) {
    attrs.push("Secure");
  }
  return attrs.join("; ");
}

export function buildClearSessionCookie(
  requestUrl: string,
  options: { cookieName?: string; domain?: string | null } = {}
): string {
  const cookieName = options.cookieName ?? SESSION_COOKIE_NAME;
  const isHttps = new URL(requestUrl).protocol === "https:";
  const domain =
    options.domain === null ? null : resolveCookieDomain(requestUrl, options.domain);
  const attrs = [
    `${cookieName}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (domain) {
    attrs.push(`Domain=${domain}`);
  }
  if (isHttps) {
    attrs.push("Secure");
  }
  return attrs.join("; ");
}

export function buildClearCookieHeaders(
  requestUrl: string,
  options: ClearCookieOptions = {}
): string[] {
  const cookieName = options.cookieName ?? SESSION_COOKIE_NAME;
  const domain = resolveCookieDomain(requestUrl, options.domain);
  const headers: string[] = [];

  if (domain) {
    headers.push(buildClearSessionCookie(requestUrl, { cookieName, domain }));
  }
  headers.push(buildClearSessionCookie(requestUrl, { cookieName, domain: null }));

  for (const legacyName of options.legacyCookieNames ?? []) {
    if (legacyName && legacyName !== cookieName) {
      headers.push(buildClearSessionCookie(requestUrl, { cookieName: legacyName, domain: null }));
    }
  }

  return headers;
}

export function sanitizeReturnUrl(
  raw: string | null | undefined,
  requestUrl: string,
  options: ReturnUrlOptions = {}
): string {
  const allowedSuffix = (options.allowedSuffix ?? DEFAULT_ALLOWED_HOST_SUFFIX)
    .trim()
    .replace(/^\.+/, "")
    .toLowerCase();
  const fallbackUrl = options.fallbackUrl ?? `https://${allowedSuffix}/`;

  if (!raw) return fallbackUrl;
  const trimmed = raw.trim();
  if (!trimmed) return fallbackUrl;

  let currentUrl: URL;
  try {
    currentUrl = new URL(requestUrl);
  } catch {
    return fallbackUrl;
  }

  const currentIsLoopback = isLoopbackHost(currentUrl.hostname);

  let target: URL;
  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
      return fallbackUrl;
    }
    try {
      target = new URL(trimmed, currentUrl.origin);
    } catch {
      return fallbackUrl;
    }
  } else {
    try {
      target = new URL(trimmed);
    } catch {
      return fallbackUrl;
    }
  }

  if (target.username || target.password) {
    return fallbackUrl;
  }

  const host = target.hostname.toLowerCase();
  if (
    target.protocol === "https:" &&
    (host === allowedSuffix || host.endsWith(`.${allowedSuffix}`))
  ) {
    return target.toString();
  }

  if (currentIsLoopback && target.protocol === "http:" && isLoopbackHost(host)) {
    return target.toString();
  }

  return fallbackUrl;
}

export function resolveAuthOrigin(env: Pick<DychenAuthEnv, "AUTH_ORIGIN">): string {
  return (env.AUTH_ORIGIN?.trim() || DEFAULT_AUTH_ORIGIN).replace(/\/+$/, "");
}

export function buildLoginUrl(
  requestUrl: string,
  env: Pick<DychenAuthEnv, "AUTH_ORIGIN">,
  options: LoginUrlOptions = {}
): string {
  const authOrigin = resolveAuthOrigin(env);
  const loginUrl = new URL(`${authOrigin}/login`);
  const nextUrl = options.nextUrl ?? requestUrl;
  if (nextUrl) {
    loginUrl.searchParams.set("next", nextUrl);
  }
  if (options.lang) {
    loginUrl.searchParams.set("lang", options.lang);
  }
  if (options.switchAccount) {
    loginUrl.searchParams.set("switch", "1");
  }
  return loginUrl.toString();
}

export function buildLogoutUrl(
  requestUrl: string,
  env: Pick<DychenAuthEnv, "AUTH_ORIGIN">,
  options: { nextUrl?: string; lang?: AuthLang } = {}
): string {
  const authOrigin = resolveAuthOrigin(env);
  const logoutUrl = new URL(`${authOrigin}/logout`);
  if (options.nextUrl ?? requestUrl) {
    logoutUrl.searchParams.set("next", options.nextUrl ?? requestUrl);
  }
  if (options.lang) {
    logoutUrl.searchParams.set("lang", options.lang);
  }
  return logoutUrl.toString();
}

export async function authenticateRequest(
  request: Request,
  env: Pick<DychenAuthEnv, "AUTH_SECRET" | "ADMIN_USERS">,
  nowMs: number = Date.now()
): Promise<AuthIdentity> {
  const secret = env.AUTH_SECRET?.trim() ?? "";
  if (!secret) {
    return { authenticated: false, user: null, isAdmin: false };
  }

  const token = readCookie(request.headers.get("Cookie"), SESSION_COOKIE_NAME);
  if (!token) {
    return { authenticated: false, user: null, isAdmin: false };
  }

  const user = await verifySessionToken(token, secret, nowMs);
  if (!user) {
    return { authenticated: false, user: null, isAdmin: false };
  }

  const admins = parseAdminUsers(env.ADMIN_USERS);
  return {
    authenticated: true,
    user,
    isAdmin: admins.has(user),
  };
}

export function unauthorizedJsonResponse(
  requestUrl: string,
  env: Pick<DychenAuthEnv, "AUTH_ORIGIN">,
  options: LoginUrlOptions = {}
): Response {
  const loginUrl = buildLoginUrl(requestUrl, env, options);
  return Response.json(
    { error: "Unauthorized", loginUrl },
    {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

export function loginRedirectResponse(
  requestUrl: string,
  env: Pick<DychenAuthEnv, "AUTH_ORIGIN">,
  options: LoginUrlOptions = {}
): Response {
  const loginUrl = buildLoginUrl(requestUrl, env, options);
  return new Response(null, {
    status: 302,
    headers: {
      Location: loginUrl,
      "Cache-Control": "no-store",
    },
  });
}

export function clientIpKey(request: Request): string {
  const ip =
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "local";
  return `login:${ip}`;
}

export async function checkLoginRateLimit(
  db: RateLimitDb,
  key: string,
  nowMs: number = Date.now()
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const row = await db
    .prepare("SELECT attempts, window_start FROM rate_limits WHERE key = ?")
    .bind(key)
    .first<{ attempts: number; window_start: number }>();

  if (!row || nowMs - row.window_start >= RATE_LIMIT_WINDOW_MS) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (row.attempts >= RATE_LIMIT_MAX_ATTEMPTS) {
    const remainingMs = RATE_LIMIT_WINDOW_MS - (nowMs - row.window_start);
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)) };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordFailedLogin(
  db: RateLimitDb,
  key: string,
  nowMs: number = Date.now()
): Promise<void> {
  const row = await db
    .prepare("SELECT attempts, window_start FROM rate_limits WHERE key = ?")
    .bind(key)
    .first<{ attempts: number; window_start: number }>();

  if (!row || nowMs - row.window_start >= RATE_LIMIT_WINDOW_MS) {
    await db
      .prepare(
        "INSERT INTO rate_limits (key, attempts, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET attempts = 1, window_start = excluded.window_start"
      )
      .bind(key, nowMs)
      .run();
    return;
  }

  await db
    .prepare("UPDATE rate_limits SET attempts = attempts + 1 WHERE key = ?")
    .bind(key)
    .run();
}

export async function clearLoginRateLimit(db: RateLimitDb, key: string): Promise<void> {
  await db.prepare("DELETE FROM rate_limits WHERE key = ?").bind(key).run();
}
