# Migrating from toolbox to app-commons and llm-router

## Split overview

`Harrinive/toolbox` was renamed to `Harrinive/app-commons`, and `packages/llm-router` moved to its own repository at `Harrinive/llm-router` (with both `python/` and `ts/` implementations).

| Previous (`toolbox@v0.1.0`) | Current (`v0.2.0+`) |
|-----------------------------|---------------------|
| `Harrinive/toolbox.git@v0.1.0#subdirectory=packages/llm-router` | `Harrinive/llm-router.git@v0.2.0#subdirectory=python` |
| `Harrinive/toolbox.git@v0.1.0#subdirectory=packages/atomic-json` | `Harrinive/app-commons.git@v0.2.0#subdirectory=packages/atomic-json` |
| `Harrinive/toolbox.git@v0.1.0#subdirectory=packages/flask-web-auth` | `Harrinive/app-commons.git@v0.2.0#subdirectory=packages/flask-web-auth` |
| `toolbox/packages/design-tokens` | `app-commons/packages/design-tokens` |

Tag `v0.1.0` stays in `app-commons` git history so existing pins continue to resolve via GitHub repository redirects until each consumer upgrades.

## Scheduled Tasks

Update `requirements.txt` and `pyproject.toml`:

```text
atomic-json @ git+https://github.com/Harrinive/app-commons.git@v0.2.0#subdirectory=packages/atomic-json
llm-router[all] @ git+https://github.com/Harrinive/llm-router.git@v0.2.0#subdirectory=python
```

Python imports (`from llm_router import ...` and `from atomic_json import ...`) do not change.

## Cycloud

Update `requirements.txt` and `pyproject.toml`:

```text
atomic-json @ git+https://github.com/Harrinive/app-commons.git@v0.2.0#subdirectory=packages/atomic-json
flask-web-auth @ git+https://github.com/Harrinive/app-commons.git@v0.2.0#subdirectory=packages/flask-web-auth
llm-router[all] @ git+https://github.com/Harrinive/llm-router.git@v0.2.0#subdirectory=python
```

## Earlier name mapping

| Draft name | Current name |
|------------|--------------|
| `harry-llm` / `harry_llm` | `llm-router` / `llm_router` |
| `harry-io` / `harry_io` | `atomic-json` / `atomic_json` |
| `flask-kit` / `flask_kit` | `flask-web-auth` / `flask_web_auth` |
| `ui-tokens` | `design-tokens` |
