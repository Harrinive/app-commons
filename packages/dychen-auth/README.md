# @harrinive/dychen-auth

Shared Cloudflare Workers SSO helpers for `*.dychen.net` apps. Pairs with the central login Worker at `https://auth.dychen.net`.

## Usage

```ts
import {
  authenticateRequest,
  buildClearCookieHeaders,
  loginRedirectResponse,
  unauthorizedJsonResponse,
} from "@harrinive/dychen-auth";

const identity = await authenticateRequest(request, env);
if (!identity.authenticated) {
  if (pathname.startsWith("/api/")) {
    return unauthorizedJsonResponse(request.url, env, { lang: "en" });
  }
  return loginRedirectResponse(request.url, env, { lang: "en" });
}
```

## Environment variables

- `AUTH_SECRET`: shared HMAC-SHA256 signing key (Worker secret, identical across `auth.dychen.net` and consumer Workers).
- `AUTH_ORIGIN`: optional override for the SSO origin (defaults to `https://auth.dychen.net`).
- `COOKIE_DOMAIN`: optional cookie domain override (defaults to `.dychen.net` on `dychen.net` hosts, host-only on loopback).
- `ADMIN_USERS`: optional comma-separated admin usernames (used by apps with admin roles such as Cycloud).
