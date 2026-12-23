"""DeepSeek 官方 API 的 OpenAI 兼容封装。

官方文档要点（2026-12）：
- 模型名：deepseek-flash / deepseek-v4-pro，base_url = https://api.deepseek.com
- 思考模式开关（OpenAI 格式）：请求体 {"thinking": {"type": "enabled" | "disabled"}}，
  经 openai SDK 的 extra_body 传入；默认 enabled。
- 思考强度：reasoning_effort = "low" | "high" | "max"（默认 high）。
- 流式返回中 delta.reasoning_content 为思考内容，delta.content 为正文。
- 不带 tools 参数时，历史轮的 reasoning_content 不需要回传（传了也会被忽略）。
"""

import logging
from typing import Any, AsyncIterator, Literal

from openai import AsyncOpenAI

from app.config import settings

logger = logging.getLogger(__name__)

ClientEvent = tuple[Literal["reasoning", "content", "usage"], Any]

_client: AsyncOpenAI | None = None


def get_client() -> AsyncOpenAI:
    global _client
    if _client is None:
        if not settings.llm_api_key:
            raise RuntimeError("未配置 LLM_API_KEY")
        _client = AsyncOpenAI(
            api_key=settings.llm_api_key,
            base_url=settings.llm_base_url,
            timeout=settings.llm_timeout_seconds,
            max_retries=1,
        )
    return _client


def reset_client() -> None:
    """测试用：强制下次重建客户端。"""
    global _client
    _client = None


SYSTEM_PROMPT = (
    "你是 DeepSeek 助手，由深度求索（DeepSeek）开发的 AI 助手。"
    "请用清晰、准确、有条理的中文回答用户问题；必要时使用 Markdown 排版，"
    "公式用 LaTeX，代码块标注语言。"
)


def build_upstream_messages(
    history: list[dict[str, str]],
    search_context: str = "",
) -> list[dict[str, str]]:
    messages: list[dict[str, str]] = [{"role": "system", "content": SYSTEM_PROMPT}]
    if search_context:
        messages.append({"role": "system", "content": search_context})
    messages.extend(history)
    return messages


async def stream_chat(
    *,
    upstream_model: str,
    messages: list[dict[str, str]],
    thinking: bool,
) -> AsyncIterator[ClientEvent]:
    """流式调用 DeepSeek，产出 ("reasoning"|"content"|"usage", payload) 事件。"""
    kwargs: dict[str, Any] = {
        "model": upstream_model,
        "messages": messages,
        "stream": True,
        "stream_options": {"include_usage": True},
    }
    if thinking:
        kwargs["reasoning_effort"] = settings.llm_reasoning_effort
        kwargs["extra_body"] = {"thinking": {"type": "enabled"}}
    else:
        kwargs["extra_body"] = {"thinking": {"type": "disabled"}}

    client = get_client()
    stream = await client.chat.completions.create(**kwargs)
    try:
        async for chunk in stream:
            usage = getattr(chunk, "usage", None)
            choices = getattr(chunk, "choices", None) or []
            if not choices:
                if usage is not None:
                    yield ("usage", usage)
                continue
            delta = choices[0].delta
            reasoning = getattr(delta, "reasoning_content", None)
            if reasoning:
                yield ("reasoning", reasoning)
            content = getattr(delta, "content", None)
            if content:
                yield ("content", content)
            if usage is not None:
                yield ("usage", usage)
    finally:
        await stream.close()


async def complete_once(
    *,
    upstream_model: str,
    messages: list[dict[str, str]],
    thinking: bool = False,
    max_tokens: int = 64,
) -> str:
    """非流式小请求（用于生成会话标题等）。"""
    kwargs: dict[str, Any] = {
        "model": upstream_model,
        "messages": messages,
        "max_tokens": max_tokens,
    }
    if thinking:
        kwargs["extra_body"] = {"thinking": {"type": "enabled"}}
    else:
        kwargs["extra_body"] = {"thinking": {"type": "disabled"}}
    client = get_client()
    resp = await client.chat.completions.create(**kwargs)
    return (resp.choices[0].message.content or "").strip()
