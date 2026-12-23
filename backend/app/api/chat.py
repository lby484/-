import asyncio
import json
import logging
from datetime import datetime
from typing import Any

from fastapi import APIRouter, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select

from app.config import settings
from app.database import SessionLocal
from app.deps import CurrentUser, DbSession
from app.models import Conversation, Message
from app.schemas import ChatRequest
from app.services import llm_service, search_service, title_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/chat", tags=["chat"])


def sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


async def _persist_assistant(
    message_id: int,
    *,
    content: str,
    reasoning: str,
    search_results: list[dict[str, Any]] | None = None,
    status: str = "done",
    usage: Any = None,
) -> None:
    async with SessionLocal() as session:
        msg = await session.get(Message, message_id)
        if msg is None:
            return
        msg.content = content
        msg.reasoning_content = reasoning or None
        msg.search_results = search_results
        msg.status = status
        if usage is not None:
            msg.prompt_tokens = getattr(usage, "prompt_tokens", None)
            msg.completion_tokens = getattr(usage, "completion_tokens", None)
        await session.commit()


async def _persist_title(conversation_id: int, title: str) -> None:
    async with SessionLocal() as session:
        conv = await session.get(Conversation, conversation_id)
        if conv is not None and conv.title == title_service.DEFAULT_TITLE:
            conv.title = title
            await session.commit()


@router.post("/completions")
async def chat_completions(payload: ChatRequest, user: CurrentUser, db: DbSession):
    conv = await db.get(Conversation, payload.conversation_id)
    if conv is None or conv.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="会话不存在")

    prior = (
        await db.scalars(
            select(Message).where(Message.conversation_id == conv.id).order_by(Message.id.asc())
        )
    ).all()
    is_first_turn = not any(m.role == "user" for m in prior)
    history: list[dict[str, str]] = [
        {"role": m.role, "content": m.content} for m in prior if m.content.strip()
    ]
    if settings.llm_max_history_messages > 0:
        history = history[-settings.llm_max_history_messages :]
    history.append({"role": "user", "content": payload.content})

    now = datetime.now()
    user_msg = Message(
        conversation_id=conv.id,
        role="user",
        content=payload.content,
        model=payload.model,
        thinking_enabled=payload.thinking,
        search_enabled=payload.search,
        status="done",
        created_at=now,
    )
    assistant_msg = Message(
        conversation_id=conv.id,
        role="assistant",
        content="",
        model=payload.model,
        thinking_enabled=payload.thinking,
        search_enabled=payload.search,
        status="streaming",
    )
    db.add(user_msg)
    db.add(assistant_msg)
    conv.model = payload.model
    conv.updated_at = now
    await db.commit()
    await db.refresh(user_msg)
    await db.refresh(assistant_msg)

    conversation_id = conv.id
    user_msg_id = user_msg.id
    assistant_id = assistant_msg.id
    upstream_model = settings.upstream_model(payload.model)

    async def event_stream():
        reasoning_parts: list[str] = []
        content_parts: list[str] = []
        search_results: list[dict[str, Any]] | None = None
        usage: Any = None
        finalized = False

        yield sse(
            "message_start",
            {
                "conversation_id": conversation_id,
                "user_message_id": user_msg_id,
                "assistant_message_id": assistant_id,
            },
        )
        try:
            search_context = ""
            if payload.search:
                yield sse("search_status", {"status": "searching"})
                try:
                    search_results = await search_service.web_search(
                        payload.content, ori_question=payload.content
                    )
                    yield sse("search_results", {"results": search_results})
                    search_context = search_service.build_search_context(search_results)
                except search_service.SearchError as exc:
                    logger.warning("search failed: %s", exc)
                    search_results = []
                    yield sse(
                        "search_status",
                        {"status": "failed", "message": "联网搜索暂不可用，已直接回答"},
                    )

            upstream_messages = llm_service.build_upstream_messages(history, search_context)
            async for kind, data in llm_service.stream_chat(
                upstream_model=upstream_model,
                messages=upstream_messages,
                thinking=payload.thinking,
            ):
                if kind == "reasoning":
                    reasoning_parts.append(data)
                    yield sse("reasoning", {"delta": data})
                elif kind == "content":
                    content_parts.append(data)
                    yield sse("content", {"delta": data})
                elif kind == "usage":
                    usage = data

            content = "".join(content_parts)
            reasoning = "".join(reasoning_parts)
            await _persist_assistant(
                assistant_id,
                content=content,
                reasoning=reasoning,
                search_results=search_results,
                status="done",
                usage=usage,
            )
            finalized = True
            yield sse(
                "done",
                {
                    "message_id": assistant_id,
                    "conversation_id": conversation_id,
                    "usage": {
                        "prompt_tokens": getattr(usage, "prompt_tokens", None),
                        "completion_tokens": getattr(usage, "completion_tokens", None),
                    },
                },
            )

            if is_first_turn:
                fallback = title_service.quick_title(payload.content)
                title = await title_service.generate_title(payload.content, fallback)
                try:
                    await _persist_title(conversation_id, title)
                except Exception:  # noqa: BLE001
                    logger.exception("persist title failed")
                yield sse("title", {"conversation_id": conversation_id, "title": title})
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001
            logger.exception("chat stream failed")
            finalized = True
            try:
                await _persist_assistant(
                    assistant_id,
                    content="".join(content_parts),
                    reasoning="".join(reasoning_parts),
                    search_results=search_results,
                    status="error",
                    usage=usage,
                )
            except Exception:  # noqa: BLE001
                logger.exception("persist failed message failed")
            yield sse("error", {"message": f"模型调用失败：{exc}"})
        finally:
            if not finalized:
                # 客户端断开 / 停止生成：保存已生成部分
                try:
                    await asyncio.shield(
                        _persist_assistant(
                            assistant_id,
                            content="".join(content_parts),
                            reasoning="".join(reasoning_parts),
                            search_results=search_results,
                            status="stopped",
                            usage=usage,
                        )
                    )
                except BaseException:  # noqa: BLE001
                    logger.exception("persist stopped message failed")

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
