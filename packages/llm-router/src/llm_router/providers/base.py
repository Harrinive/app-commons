from __future__ import annotations

from collections.abc import Sequence
from typing import Protocol

from llm_router.messages import ChatMessage


class LLMProvider(Protocol):
    def complete_chat(self, messages: Sequence[ChatMessage], *, max_tokens: int) -> str: ...

    def complete_json(self, user_parts: Sequence[str], *, system_prompt: str) -> str: ...
