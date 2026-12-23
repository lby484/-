from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

LogicalModel = Literal["flash", "v4-pro"]


# ---------- Auth ----------
class RegisterRequest(BaseModel):
    email: EmailStr
    username: str = Field(min_length=1, max_length=50)
    password: str = Field(min_length=8, max_length=72)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str
    username: str
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserOut


# ---------- Conversations ----------
class ConversationCreate(BaseModel):
    title: str | None = Field(default=None, max_length=120)
    model: LogicalModel = "flash"


class ConversationUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    model: LogicalModel | None = None


class ConversationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    model: str
    created_at: datetime
    updated_at: datetime


class ConversationListOut(BaseModel):
    items: list[ConversationOut]
    total: int


class SearchResultItem(BaseModel):
    title: str
    url: str
    snippet: str = ""


class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    conversation_id: int
    role: str
    content: str
    reasoning_content: str | None = None
    model: str | None = None
    thinking_enabled: bool = False
    search_enabled: bool = False
    search_results: list[dict[str, Any]] | None = None
    status: str = "done"
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    created_at: datetime


class ConversationDetailOut(ConversationOut):
    messages: list[MessageOut] = []


# ---------- Chat ----------
class ChatRequest(BaseModel):
    conversation_id: int
    content: str = Field(min_length=1, max_length=32000)
    model: LogicalModel = "flash"
    thinking: bool = False
    search: bool = False
