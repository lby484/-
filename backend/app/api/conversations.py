from datetime import datetime

from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import selectinload

from app.deps import CurrentUser, DbSession
from app.models import Conversation
from app.schemas import (
    ConversationCreate,
    ConversationDetailOut,
    ConversationListOut,
    ConversationOut,
    ConversationUpdate,
)

router = APIRouter(prefix="/api/conversations", tags=["conversations"])


async def _get_owned_conversation(db: DbSession, user_id: int, conversation_id: int) -> Conversation:
    conv = await db.get(Conversation, conversation_id)
    if conv is None or conv.user_id != user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="会话不存在")
    return conv


@router.get("", response_model=ConversationListOut)
async def list_conversations(user: CurrentUser, db: DbSession, page: int = 1, size: int = 50):
    page = max(page, 1)
    size = min(max(size, 1), 100)
    total = await db.scalar(
        select(func.count()).select_from(Conversation).where(Conversation.user_id == user.id)
    )
    rows = await db.scalars(
        select(Conversation)
        .where(Conversation.user_id == user.id)
        .order_by(Conversation.updated_at.desc(), Conversation.id.desc())
        .offset((page - 1) * size)
        .limit(size)
    )
    return ConversationListOut(
        items=[ConversationOut.model_validate(c) for c in rows],
        total=total or 0,
    )


@router.post("", response_model=ConversationOut, status_code=status.HTTP_201_CREATED)
async def create_conversation(payload: ConversationCreate, user: CurrentUser, db: DbSession):
    title = (payload.title or "").strip() or "新对话"
    conv = Conversation(user_id=user.id, title=title[:120], model=payload.model)
    db.add(conv)
    await db.commit()
    await db.refresh(conv)
    return conv


@router.get("/{conversation_id}", response_model=ConversationDetailOut)
async def get_conversation(conversation_id: int, user: CurrentUser, db: DbSession):
    conv = await db.scalar(
        select(Conversation)
        .options(selectinload(Conversation.messages))
        .where(Conversation.id == conversation_id, Conversation.user_id == user.id)
    )
    if conv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="会话不存在")
    detail = ConversationDetailOut.model_validate(conv)
    for msg in detail.messages:
        if msg.status == "streaming":
            msg.status = "stopped"  # 服务重启等遗留的流式状态按已停止展示
    return detail


@router.patch("/{conversation_id}", response_model=ConversationOut)
async def update_conversation(
    conversation_id: int, payload: ConversationUpdate, user: CurrentUser, db: DbSession
):
    conv = await _get_owned_conversation(db, user.id, conversation_id)
    if payload.title is not None:
        title = payload.title.strip()
        if not title:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="标题不能为空")
        conv.title = title[:120]
    if payload.model is not None:
        conv.model = payload.model
    conv.updated_at = datetime.now()
    await db.commit()
    await db.refresh(conv)
    return conv


@router.delete("/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(conversation_id: int, user: CurrentUser, db: DbSession):
    conv = await _get_owned_conversation(db, user.id, conversation_id)
    await db.execute(delete(Conversation).where(Conversation.id == conv.id))
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
