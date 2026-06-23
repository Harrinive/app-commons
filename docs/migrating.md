# Migrating to toolbox

## Name mapping (draft plan → shipped)

| Draft name | Shipped name |
|------------|--------------|
| `harry-llm` / `harry_llm` | `llm-router` / `llm_router` |
| `harry-io` / `harry_io` | `atomic-json` / `atomic_json` |
| `flask-kit` / `flask_kit` | `flask-web-auth` / `flask_web_auth` |
| `ui-tokens` | `design-tokens` |

## Scheduled Tasks

Replace `shared/` imports:

```python
# before
from shared.llm_client import call_llm_json
from shared.reporting import write_json_atomic

# after
from llm_router import call_llm_json
from atomic_json import write_json_atomic
```

Delete the `shared/` directory after updating imports.

## Cycloud

```python
# before
from cycloud.ai_client import ChatMessage, create_chat_client

# after
from llm_router import ChatMessage, create_chat_client
```

Auth:

```python
from flask_web_auth import init_auth, require_auth

init_auth(app)
@app.route("/")
@require_auth()
def index(): ...
```

`AI_BACKEND` accepts `cursor`, `openai`, `anthropic`, or alias `claude`.

## Pinning versions

Use git tags for reproducible installs:

```bash
pip install "llm-router[all] @ git+https://github.com/Harrinive/toolbox.git@v0.1.0#subdirectory=packages/llm-router"
```
