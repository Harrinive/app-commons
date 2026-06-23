from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

from llm_router import call_llm_json, create_chat_client
from llm_router.messages import ChatMessage
from llm_router.model import ModelSpec
from llm_router.providers.anthropic import AnthropicProvider
from llm_router.providers.cursor import CursorProvider
from llm_router.providers.openai import OpenAIProvider


def test_openai_provider_complete_chat() -> None:
    provider = OpenAIProvider(ModelSpec("openai", "gpt-4.1-mini"))
    mock_client = MagicMock()
    mock_client.chat.completions.create.return_value.choices = [
        MagicMock(message=MagicMock(content=" hello "))
    ]

    with patch.dict("os.environ", {"OPENAI_API_KEY": "test-key"}):
        with patch.object(provider, "_client", return_value=mock_client):
            with patch("llm_router.providers.openai.call_with_timeout", side_effect=lambda fn, **_: fn()):
                with patch("llm_router.providers.openai.retry_with_backoff", side_effect=lambda fn, **_: fn()):
                    text = provider.complete_chat([ChatMessage("user", "Hi")], max_tokens=32)

    assert text == "hello"
    mock_client.chat.completions.create.assert_called_once()


def test_openai_provider_complete_json() -> None:
    provider = OpenAIProvider(ModelSpec("openai", "gpt-4.1-mini"))
    mock_client = MagicMock()
    mock_client.responses.create.return_value.output_text = '{"ok": true}'

    with patch.dict("os.environ", {"OPENAI_API_KEY": "test-key"}):
        with patch.object(provider, "_client", return_value=mock_client):
            with patch("llm_router.providers.openai.call_with_timeout", side_effect=lambda fn, **_: fn()):
                with patch("llm_router.providers.openai.retry_with_backoff", side_effect=lambda fn, **_: fn()):
                    text = provider.complete_json(["payload={}"], system_prompt="json only")

    assert text == '{"ok": true}'


def test_anthropic_provider_complete_json() -> None:
    provider = AnthropicProvider(ModelSpec("anthropic", "claude-sonnet-4-6"))
    mock_client = MagicMock()
    mock_client.messages.create.return_value.content = [MagicMock(text='{"items":[]}')]

    with patch.dict("os.environ", {"ANTHROPIC_API_KEY": "test-key"}):
        with patch.object(provider, "_client", return_value=mock_client):
            with patch("llm_router.providers.anthropic.call_with_timeout", side_effect=lambda fn, **_: fn()):
                with patch("llm_router.providers.anthropic.retry_with_backoff", side_effect=lambda fn, **_: fn()):
                    text = provider.complete_json(["payload={}"], system_prompt="json only")

    assert text == '{"items":[]}'


def test_cursor_provider_missing_api_key() -> None:
    provider = CursorProvider(ModelSpec("cursor", "composer-2.5"))
    with patch.dict("os.environ", {}, clear=True):
        with pytest.raises(RuntimeError, match="CURSOR_API_KEY"):
            provider.complete_json(["payload={}"], system_prompt="json only")


def test_call_llm_json_routes_openai() -> None:
    with patch("llm_router.json_client.get_provider") as get_provider:
        mock_provider = MagicMock()
        mock_provider.complete_json.return_value = "{}"
        get_provider.return_value = mock_provider
        result = call_llm_json("openai:gpt-4.1-mini", ["part"])
    assert result == "{}"
    get_provider.assert_called_once()
