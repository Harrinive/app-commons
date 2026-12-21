# Agent guide for app-commons

Start here when working on Harry's personal apps and looking for shared non-LLM libraries.

- Repo: https://github.com/Harrinive/app-commons (renamed from `Harrinive/toolbox`)
- Companion LLM router repo: https://github.com/Harrinive/llm-router (`Programs/Packages/llm-router/`)
- Local path: `Programs/Packages/app-commons/`
- License: MIT

## What this repo is

`app-commons` is a monorepo of small, installable packages shared across [Scheduled Tasks](https://github.com/Harrinive/Scheduled-Tasks), [Cycloud](https://github.com/Harrinive/Cycloud), and `dychen.net` web apps. Each package does one job. Apps depend on pinned git tags instead of copying code.

Do not duplicate atomic JSON writes, Flask auth, or shared CSS tokens in consumer repos when `app-commons` provides them. For LLM calls, use [Harrinive/llm-router](https://github.com/Harrinive/llm-router).

## Package picker

| Need | Package | Import | Install |
|------|---------|--------|---------|
| Write JSON state files safely (tmp then rename) | `atomic-json` | `atomic_json` | `atomic-json` |
| Flask login (session and Basic Auth) plus base Jinja layout | `flask-web-auth` | `flask_web_auth` | `flask-web-auth` |
| Shared Teahouse theme, self-hosted fonts, `sunlit-monstera` background engine, and Astro components | `dychen-theme` | `@harrinive/dychen-theme` | Release `.tgz` or local path |
| Shared Cloudflare Workers SSO (`auth.dychen.net`) cookie, redirect, and rate-limit helpers | `dychen-auth` | `@harrinive/dychen-auth` | Release `.tgz` or local path |
| Shared CSS theme variables (`dychen`, `cycloud`) | `design-tokens` | CSS or npm | npm or file path |
| Call LLMs (OpenAI, Anthropic, Gemini, DeepSeek, OpenRouter, Cursor) | `llm-router` (separate repo) | `llm_router` / `@harrinive/llm-router` | [Harrinive/llm-router](https://github.com/Harrinive/llm-router) |

## Install

Replace `@v0.2.0` with the latest tag from https://github.com/Harrinive/app-commons/tags.

```bash
pip install "atomic-json @ git+https://github.com/Harrinive/app-commons.git@v0.2.0#subdirectory=packages/atomic-json"
pip install "flask-web-auth @ git+https://github.com/Harrinive/app-commons.git@v0.2.0#subdirectory=packages/flask-web-auth"
```

## API cheat sheet

### atomic-json

```python
from pathlib import Path
from atomic_json import write_json_atomic, write_audit_report

write_json_atomic(Path("data/state.json"), {"version": 1, "items": []})
path = write_audit_report(Path("data/audit"), {"run_id": "daily-batch", "status": "ok"})
```

Writes via a `.tmp` file then an atomic rename. Uses Python stdlib only. See [packages/atomic-json/README.md](packages/atomic-json/README.md).

### flask-web-auth

```python
from flask import Flask, render_template
from flask_web_auth import get_auth_config, init_auth, login_user, logout_user, require_auth

app = Flask(__name__)
init_auth(app, login_endpoint="login")

@app.route("/")
@require_auth()
def index():
    return render_template("index.html")
```

Environment variables are `SECRET_KEY`, `BASIC_AUTH_USERS`, `ADMIN_USERS`, and `PROTECT_READS`. See [packages/flask-web-auth/README.md](packages/flask-web-auth/README.md).

### dychen-theme

Astro and Tailwind v4 package exporting Teahouse styles, self-hosted fonts, `sunlit-monstera` background animation, 3-state theme toggle, scroll shell, and favicon integration.

```js
import { dychenTheme } from '@harrinive/dychen-theme/integration';
```

```css
@import '@harrinive/dychen-theme/styles/base.css';
```

See [packages/dychen-theme/README.md](packages/dychen-theme/README.md).

### design-tokens

CSS only with no Python import.

```css
@import "../path/to/design-tokens/themes/dychen.css";
```

Themes are `dychen` (warm literary) and `cycloud` (mint utility). See [packages/design-tokens/README.md](packages/design-tokens/README.md).

## Known consumers

| Repo | Packages used | Notes |
|------|---------------|-------|
| Scheduled Tasks | `atomic-json` | Batch jobs; also uses `Harrinive/llm-router` |
| dychen-auth | `dychen-theme`, `dychen-auth` | Cloudflare Worker SSO at `auth.dychen.net` |
| Cycloud | `dychen-theme`, `dychen-auth` | Cloudflare Worker at `cycloud.dychen.net`; also uses `Harrinive/llm-router` |
| mini-surveys-web | `dychen-theme`, `dychen-auth` | Cloudflare Worker at `surveys.dychen.net`; also uses `Harrinive/llm-router` |
| create-playlist-web | `dychen-theme`, `dychen-auth` | Cloudflare Worker at `vibelist.dychen.net`; also uses `Harrinive/llm-router` |
| dychen.net | `dychen-theme` | Astro static site on Cloudflare Pages |

## Repo layout

```text
app-commons/
├── AGENTS.md
├── README.md
├── docs/migrating.md
├── .github/workflows/
│   ├── ci.yml
│   └── release-dychen-theme.yml
└── packages/
    ├── atomic-json/          Python: src/atomic_json/, tests/
    ├── flask-web-auth/       Python: src/flask_web_auth/, tests/
    ├── design-tokens/        npm: themes/, tests/
    └── dychen-theme/         npm: src/, assets/, scripts/, tests/
```

## Development commands

```bash
cd packages/atomic-json && pip install -e ".[dev]" && pytest tests -v
cd packages/flask-web-auth && pip install -e ".[dev]" && pytest tests -v
cd packages/design-tokens && npm ci && npm test
cd packages/dychen-theme && npm ci && npm run typecheck && npm test
```

## Legacy and migration names

| Old | Current |
|-----|---------|
| `Harrinive/toolbox` | `Harrinive/app-commons` |
| `toolbox/packages/llm-router` | `Harrinive/llm-router` (`python/` and `ts/`) |
| `harry-io` / `harry_io` | `atomic-json` / `atomic_json` |
| `flask-kit` / `flask_kit` | `flask-web-auth` / `flask_web_auth` |
| `ui-tokens` | `design-tokens` |

Full migration notes live in [docs/migrating.md](docs/migrating.md).

## Agent rules

1. Read each package README before adding APIs.
2. Pin `@v0.x.y` tags in consumer dependencies. Never pin `@main` in production Docker or CI files.
3. Do not copy package source into consumer repos.
4. Run `pytest` or `npm test` in changed packages before tagging.
5. Never commit `.env` files, API keys, or credentials.
