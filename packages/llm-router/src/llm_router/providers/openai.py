from __future__ import annotations

import os
from collections.abc import Sequence
from typing import Any

from llm_router.messages import ChatMessage
from llm_router.model import ModelSpec
from llm_router.providers.base import LLMProvider
from llm_router.retry import retry_with_backoff
from llm_router.timeout import call_with_timeout


class OpenAIProvider:
    def __init__(self, spec: ModelSpec) -> None:
        self.spec = spec

    def _api_key(self) -> str:
        api_key = os.environ.get("OPENAI_API_KEY")
        if not api_key:
            raise RuntimeError("OPENAI_API_KEY is required for OpenAI models.")
        return api_key

    def _client(self):
        from openai import OpenAI

        return OpenAI(api_key=self._api_key())

    def complete_chat(self, messages: Sequence[ChatMessage], *, max_tokens: int) -> str:
        client = self._client()
        params: dict[str, Any] = {
            "model": self.spec.model_id,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
        }
        if self.spec.model_id.startswith("gpt-5"):
            params["max_completion_tokens"] = max_tokens
        else:
            params["max_tokens"] = max_tokens

        def _request() -> str:
            resp = client.chat.completions.create(**params)
            text = resp.choices[0].message.content.strip() if resp and resp.choices else ""
            if not text:
                raise RuntimeError("OpenAI returned no text")
            return text

        return retry_with_backoff(
            lambda: call_with_timeout(_request, default_timeout_s=90.0, provider="OpenAI"),
            retries=3,
            base_delay_s=1.0,
            max_delay_s=12.0,
        )

    def complete_json(self, user_parts: Sequence[str], *, system_prompt: str) -> str:
        client = self._client()
        content = "\n\n".join(user_parts)
        payload = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": content},
        ]

        def _request() -> str:
            resp = client.responses.create(model=self.spec.model_id, input=payload)
            return resp.output_text

        return retry_with_backoff(
            lambda: call_with_timeout(_request, default_timeout_s=90.0, provider="OpenAI"),
            retries=3,
            base_delay_s=1.0,
            max_delay_s=12.0,
        )


def build_openai_provider(spec: ModelSpec) -> LLMProvider:
    return OpenAIProvider(spec)
