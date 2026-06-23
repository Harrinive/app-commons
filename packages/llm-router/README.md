# llm-router

Multi-provider LLM gateway for Cursor, OpenAI, and Anthropic (Claude).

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
