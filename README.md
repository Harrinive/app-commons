# app-commons

Shared non-LLM libraries for Harry's personal web apps and scheduled jobs. Renamed from `toolbox` after extracting `llm-router` into [Harrinive/llm-router](https://github.com/Harrinive/llm-router).

Read [AGENTS.md](AGENTS.md) for the package picker, API reference, consumers, and development checklist.

## Packages

| Package | Install | Purpose |
|---------|---------|---------|
| `atomic-json` | `pip install "atomic-json @ git+https://github.com/Harrinive/app-commons.git@v0.2.0#subdirectory=packages/atomic-json"` | Crash-safe atomic JSON writes and audit reports |
| `flask-web-auth` | `pip install "flask-web-auth @ git+https://github.com/Harrinive/app-commons.git@v0.2.0#subdirectory=packages/flask-web-auth"` | Flask session and HTTP Basic Auth plus base Jinja layout |
| `dychen-theme` | Release tarball or local path in `packages/dychen-theme` | Shared Teahouse Tailwind v4 theme, self-hosted fonts, `sunlit-monstera` background engine, and Astro components |
| `dychen-auth` | Release tarball or local path in `packages/dychen-auth` | Shared Cloudflare Workers SSO session verification, `.dychen.net` cookie helpers, redirect sanitization, and D1 rate limiting |
| `design-tokens` | npm package in `packages/design-tokens` | CSS theme variables (`dychen`, `cycloud`) and Tailwind preset |

## Companion repo

- [Harrinive/llm-router](https://github.com/Harrinive/llm-router) holds the Python and TypeScript multi-provider LLM router formerly shipped here at `packages/llm-router`.

## Development

```bash
# Python packages
cd packages/atomic-json
pip install -e ".[dev]"
pytest tests -v

cd ../flask-web-auth
pip install -e ".[dev]"
pytest tests -v

# design-tokens
cd ../design-tokens
npm ci && npm test

# dychen-theme
cd ../dychen-theme
npm ci && npm run typecheck && npm test

# dychen-auth
cd ../dychen-auth
npm ci && npm run build && npm run typecheck && npm test
```

## Consumers

- [Scheduled Tasks](https://github.com/Harrinive/Scheduled-Tasks) uses `atomic-json`.
- [dychen-auth](https://github.com/Harrinive/dychen-auth) uses `dychen-theme` and `dychen-auth`.
- [Cycloud](https://github.com/Harrinive/Cycloud) uses `dychen-theme` and `dychen-auth`.
- [mini-surveys-web](https://github.com/Harrinive/mini-surveys-web) uses `dychen-theme` and `dychen-auth`.
- [create-playlist-web](https://github.com/Harrinive/create-playlist-web) uses `dychen-theme` and `dychen-auth`.
- [dychen.net](https://github.com/Harrinive/dychen-net) uses `dychen-theme`.

See [docs/migrating.md](docs/migrating.md) for upgrade notes and [AGENTS.md](AGENTS.md) for agent usage.
