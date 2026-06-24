# llm-router

Multi-provider LLM gateway for Cursor, OpenAI, and Anthropic (Claude).

## Related package (Node)

This is the **Python** implementation in [toolbox](https://github.com/Harrinive/toolbox). There is a **TypeScript sibling** with the same model-slug conventions and providers:

| | Python (this package) | Node (sibling) |
|--|----------------------|----------------|
| **Repo** | `Harrinive/toolbox` | `Harrinive/create-playlist-web` |
| **Path** | `packages/llm-router/` | `apps/api/src/llm-router/` |
| **Import** | `from llm_router import …` | `import { completeChat, parseModel } from '../llm-router/index.js'` |
| **Used by** | Cycloud, batch jobs | Vibelist API (`create-playlist-api`) |

Keep **model strings**, env var names (`CURSOR_API_KEY`, `CURSOR_LLM_RUNTIME`, `CURSOR_CLOUD_REPO`), and provider behavior aligned when changing either package. Prefer fixing shared logic in both or extracting the Node copy into toolbox/npm when a second Node consumer appears.

## Model strings

```text
cursor:composer-2.5
openai:gpt-5.5
anthropic:claude-sonnet-4-6
claude:claude-opus-4-8    # alias for anthropic
composer-2.5              # auto-detect cursor
claude-sonnet-4-6         # auto-detect anthropic
gpt-5.5                   # auto-detect openai
```

## Usage

```python
from llm_router import call_llm_json, create_chat_client, ChatMessage, parse_model

text = call_llm_json("openai:gpt-4.1-mini", ["Summarize this payload.", "payload={\"a\":1}"])

client = create_chat_client(backend="anthropic", model="claude-sonnet-4-6")
if client:
    reply = client.complete([ChatMessage("user", "Hello")], max_tokens=256)
```

## Environment

| Variable | Provider |
|----------|----------|
| `CURSOR_API_KEY` | Cursor |
| `OPENAI_API_KEY` | OpenAI |
| `ANTHROPIC_API_KEY` | Anthropic |
| `AI_BACKEND`, `AI_MODEL` | `create_chat_client()` defaults (Cycloud-compatible) |

Install extras: `pip install "llm-router[cursor,openai,anthropic]"` or `[all]`.
