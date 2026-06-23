# toolbox

Shared libraries for personal web apps and scheduled jobs.

**Agents:** read [AGENTS.md](AGENTS.md) first — package picker, API cheat sheet, consumers, and dev checklist.

## Packages

| Package | Install | Purpose |
|---------|---------|---------|
| **llm-router** | `pip install "llm-router[all] @ git+https://github.com/Harrinive/toolbox.git@v0.1.0#subdirectory=packages/llm-router"` | Route LLM calls to Cursor, OpenAI, or Anthropic (Claude) |
| **atomic-json** | `pip install "atomic-json @ git+https://github.com/Harrinive/toolbox.git@v0.1.0#subdirectory=packages/atomic-json"` | Crash-safe atomic JSON writes and audit reports |
| **flask-web-auth** | `pip install "flask-web-auth @ git+https://github.com/Harrinive/toolbox.git@v0.1.0#subdirectory=packages/flask-web-auth"` | Flask session + HTTP Basic Auth + base Jinja layout |
| **design-tokens** | npm package in `packages/design-tokens` | CSS theme variables and Tailwind preset |

## Development

```bash
# Python package (example)
cd packages/llm-router
pip install -e ".[all,dev]"
pytest tests -v

# design-tokens
cd packages/design-tokens
npm ci && npm test
```

## Consumers

- [Scheduled Tasks](https://github.com/Harrinive/Scheduled-Tasks) — `llm-router`, `atomic-json`
- [Cycloud](https://github.com/Harrinive/Cycloud) — `llm-router`, `flask-web-auth`, `design-tokens`

See [docs/migrating.md](docs/migrating.md) for upgrade notes and [AGENTS.md](AGENTS.md) for agent-oriented usage.
