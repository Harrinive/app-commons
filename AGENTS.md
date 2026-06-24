# Agent guide — toolbox

**Start here** if you are an AI agent working on Harry's personal apps and need shared libraries from this monorepo.

**Repo:** https://github.com/Harrinive/toolbox  
**Local path:** `Programs/Packages/toolbox/`  
**License:** MIT

---

## What this repo is

A **monorepo of small, installable packages** extracted from [Scheduled Tasks](https://github.com/Harrinive/Scheduled-Tasks) and [Cycloud](https://github.com/Harrinive/Cycloud). Each package does one job. Apps depend on packages via git tag installs — not by copying code.

**Do not** duplicate LLM routing, atomic JSON writes, or Flask auth in consumer repos when toolbox already provides it.

---

## Package picker (read this first)

| Need | Package | Import | Install |
|------|---------|--------|---------|
| Call Cursor / OpenAI / Claude (chat or strict JSON) | **llm-router** | `llm_router` | `llm-router[all]` |
| Write JSON state files safely (tmp → rename) | **atomic-json** | `atomic_json` | `atomic-json` |
| Flask login (session + Basic Auth) + base Jinja layout | **flask-web-auth** | `flask_web_auth` | `flask-web-auth` |
| Shared CSS theme variables (dychen / Cycloud look) | **design-tokens** | (npm/CSS) | copy or npm path |

### Decision tree

```text
Need an LLM?
  ├─ Structured JSON output (batch jobs, scoring) → llm_router.call_llm_json
  └─ Prose / chat (doctor's note, summaries)     → llm_router.create_chat_client

Need persistent JSON on disk?
  └─ atomic_json.write_json_atomic / write_audit_report

Building a Flask web app with login?
  └─ flask_web_auth.init_auth + @require_auth

Styling a site to match dychen.net or Cycloud?
  └─ design-tokens/themes/*.css or tailwind.preset.js
```

---

## Install (pin a tag)

Replace `@v0.1.0` with the latest tag from https://github.com/Harrinive/toolbox/tags .

```bash
pip install "llm-router[all] @ git+https://github.com/Harrinive/toolbox.git@v0.1.0#subdirectory=packages/llm-router"
pip install "atomic-json @ git+https://github.com/Harrinive/toolbox.git@v0.1.0#subdirectory=packages/atomic-json"
pip install "flask-web-auth @ git+https://github.com/Harrinive/toolbox.git@v0.1.0#subdirectory=packages/flask-web-auth"
```

**requirements.txt** (same URLs, one per line):

```text
llm-router[all] @ git+https://github.com/Harrinive/toolbox.git@v0.1.0#subdirectory=packages/llm-router
atomic-json @ git+https://github.com/Harrinive/toolbox.git@v0.1.0#subdirectory=packages/atomic-json
flask-web-auth @ git+https://github.com/Harrinive/toolbox.git@v0.1.0#subdirectory=packages/flask-web-auth
```

**Optional extras:** `llm-router[cursor]`, `[openai]`, `[anthropic]`, or `[all]`.

---

## API cheat sheet

### llm-router

**Node sibling:** TypeScript port in [create-playlist-web `apps/api/src/llm-router/`](https://github.com/Harrinive/create-playlist-web/tree/main/apps/api/src/llm-router) (`completeChat`, `parseModel`). Same model slugs and env vars — keep both in sync when changing provider behavior.

**Two call styles:**

| Style | Function | Use when |
|-------|----------|----------|
| JSON | `call_llm_json(model, user_parts)` | Batch jobs, schema validation, scoring |
| Chat | `create_chat_client(...).complete(messages, max_tokens=...)` | Prose, multi-turn context |

**Model strings** (prefix or auto-detect):

```text
cursor:composer-2.5
openai:gpt-5.5
anthropic:claude-sonnet-4-6
claude:claude-opus-4-8     # alias → anthropic
composer-2.5               # auto → cursor
claude-sonnet-4-6          # auto → anthropic
gpt-5.5                    # auto → openai
```

**Common imports:**

```python
from llm_router import (
    ChatMessage,
    call_llm_json,
    create_chat_client,
    make_json_payload_prompt,
    parse_model,
    validate_items_output,
    DEFAULT_JSON_SYSTEM_PROMPT,
)
```

**Environment:**

| Variable | Used by |
|----------|---------|
| `CURSOR_API_KEY` | Cursor provider |
| `OPENAI_API_KEY` | OpenAI provider |
| `ANTHROPIC_API_KEY` | Anthropic (Claude) provider |
| `AI_BACKEND`, `AI_MODEL`, `AI_MODEL_PARAMS` | `create_chat_client()` defaults (`AI_BACKEND`: `cursor` \| `openai` \| `anthropic` \| `claude`) |
| `CURSOR_LLM_RUNTIME` | `local` (default) or `cloud` (default in CI) |
| `CURSOR_CLOUD_REPO`, `CURSOR_CLOUD_REF` | Required when Cursor runtime is `cloud` |
| `LLM_CALL_TIMEOUT_S` | Per-call timeout override |

**Example — JSON batch (Scheduled Tasks pattern):**

```python
from llm_router import call_llm_json, make_json_payload_prompt

raw = call_llm_json(
    "openai:gpt-4.1-mini",
    ["Return strict JSON.", make_json_payload_prompt({"items": [...]})],
)
```

**Example — chat (Cycloud pattern):**

```python
from llm_router import ChatMessage, create_chat_client

client = create_chat_client()  # reads AI_BACKEND, AI_MODEL from env
if client:
    text = client.complete([ChatMessage("user", prompt)], max_tokens=800)
```

More detail: [packages/llm-router/README.md](packages/llm-router/README.md)

---

### atomic-json

```python
from pathlib import Path
from atomic_json import write_json_atomic, write_audit_report

write_json_atomic(Path("data/state.json"), {"version": 1, "items": []})
path = write_audit_report(Path("data/audit"), {"run_id": "daily-batch", "status": "ok"})
```

- Writes via `.tmp` then atomic rename — no partial files on crash.
- Stdlib only; no third-party deps.

More detail: [packages/atomic-json/README.md](packages/atomic-json/README.md)

---

### flask-web-auth

```python
from flask import Flask, render_template
from flask_web_auth import get_auth_config, init_auth, login_user, logout_user, require_auth

app = Flask(__name__)
init_auth(app, login_endpoint="login")

@app.route("/login", methods=["GET", "POST"])
def login():
    # on success: login_user(app, username)
    ...

@app.route("/")
@require_auth()
def index():
    return render_template("index.html")

@app.route("/admin")
@require_auth(require_admin=True)
def admin():
    ...
```

**Environment:**

| Variable | Purpose |
|----------|---------|
| `SECRET_KEY` | Flask session signing |
| `BASIC_AUTH_USERS` | `user:pass,user2:pass2` |
| `ADMIN_USERS` | Comma-separated admin usernames |
| `PROTECT_READS` | `true` to require auth on read routes |

**Jinja:** extend `base.html` from the package (register template loader — see Cycloud `app.py`). Set `data-theme="cycloud"` and link `design-tokens` CSS.

More detail: [packages/flask-web-auth/README.md](packages/flask-web-auth/README.md)

---

### design-tokens

CSS-only; no Python import.

```css
@import "../path/to/design-tokens/themes/dychen.css";
/* or themes/cycloud.css — sets --color-bg, --color-primary, --text-main, etc. */
```

```js
import preset from "./packages/design-tokens/tailwind.preset.js";
export default { presets: [preset] };
```

Themes: **`dychen`** (warm literary), **`cycloud`** (mint utility).

More detail: [packages/design-tokens/README.md](packages/design-tokens/README.md)

---

## Known consumers

| Repo | Packages used | Notes |
|------|---------------|-------|
| **Scheduled Tasks** | `llm-router`, `atomic-json` | Batch jobs; `call_llm_json` in task adapters; no Flask |
| **Cycloud** | `llm-router`, `flask-web-auth`, `design-tokens` | Fly.io Flask app; `create_chat_client` for AI report |
| **dychen.net** | `design-tokens` (planned) | Astro static site; not wired yet |
| **create-playlist** (planned) | `llm-router`, `atomic-json` | Web app not built yet |

When editing a consumer, **prefer bumping the toolbox tag** in `requirements.txt` / `pyproject.toml` / `Dockerfile` over re-implementing logic locally.

---

## Repo layout

```text
toolbox/
├── AGENTS.md                 ← this file
├── README.md
├── docs/migrating.md         ← old name → new name; import renames
├── .github/workflows/ci.yml
└── packages/
    ├── llm-router/           Python — src/llm_router/, tests/
    ├── atomic-json/          Python — src/atomic_json/, tests/
    ├── flask-web-auth/       Python — src/flask_web_auth/, tests/
    └── design-tokens/        npm — themes/, vitest
```

Each Python package: `pyproject.toml`, `src/<import_name>/`, `tests/`, own README.

---

## Development commands

```bash
# From repo root — example: llm-router
cd packages/llm-router
pip install -e ".[all,dev]"
pytest tests -v

# design-tokens
cd packages/design-tokens
npm ci && npm test
```

CI runs pytest on all three Python packages + vitest on design-tokens (see `.github/workflows/ci.yml`).

---

## Adding a new package (checklist)

1. Create `packages/<pip-name>/` with `pyproject.toml`, `src/<import_snake>/`, `tests/`, `README.md`.
2. Keep **one clear purpose** per package; no app-specific logic.
3. Add **unit tests** — no live API keys in tests; mock external SDKs.
4. Add the package folder to CI matrix in `.github/workflows/ci.yml` (Python) or add a job (Node).
5. Document install snippet in root `README.md` and this file.
6. Tag a release (`v0.x.y`) after merge; consumers pin the tag in git URLs.

---

## Legacy / migration names

If you see old names in chat history or plans:

| Old | Current |
|-----|---------|
| `harry-llm` / `harry_llm` | `llm-router` / `llm_router` |
| `harry-io` / `harry_io` | `atomic-json` / `atomic_json` |
| `flask-kit` / `flask_kit` | `flask-web-auth` / `flask_web_auth` |
| `ui-tokens` | `design-tokens` |
| `Scheduled Tasks/shared/` | removed — use toolbox packages |

Full migration notes: [docs/migrating.md](docs/migrating.md)

---

## Out of scope (do not add here without a plan)

- **spotify-api** — still in `spotify-mcp-server`; not extracted yet
- **PyPI publish** — git+install only for now
- Full **create-playlist** web app
- App business logic (cycle tracking, quantum digest, etc.) — stays in consumer repos

---

## Agent rules of thumb

1. **Read package README** before inventing APIs — public surface is in each package's `__init__.py` or README.
2. **Pin `@v0.x.y` tags** in consumer deps — never `@main` in production Docker/CI.
3. **Do not copy** toolbox source into consumer repos; depend on the package.
4. **Tests must pass** before tagging — run `pytest` / `npm test` in the changed package.
5. **Secrets** — never commit `.env`, API keys, or Cycloud credentials.
