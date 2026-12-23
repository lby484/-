import json
from typing import Any, AsyncIterator

import httpx
import pytest

from app.main import app
from app.services import llm_service, search_service
from app.services.search_service import SearchError


def parse_sse(text: str) -> list[tuple[str, dict[str, Any]]]:
    events = []
    for block in text.strip().split("\n\n"):
        event = "message"
        data_lines = []
        for line in block.split("\n"):
            if line.startswith("event:"):
                event = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].strip())
        if data_lines:
            events.append((event, json.loads("\n".join(data_lines))))
    return events


@pytest.fixture
async def client():
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def register(client: httpx.AsyncClient, email: str = "alice@example.com") -> dict[str, str]:
    resp = await client.post(
        "/api/auth/register",
        json={"email": email, "username": "Alice", "password": "password123"},
    )
    assert resp.status_code == 201, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.mark.anyio
async def test_register_login_and_me(client):
    headers = await register(client)
    resp = await client.get("/api/auth/me", headers=headers)
    assert resp.status_code == 200
    assert resp.json()["email"] == "alice@example.com"

    # 重复注册
    resp = await client.post(
        "/api/auth/register",
        json={"email": "alice@example.com", "username": "A2", "password": "password123"},
    )
    assert resp.status_code == 409

    # 错误密码
    resp = await client.post(
        "/api/auth/login", json={"email": "alice@example.com", "password": "wrong-pass"}
    )
    assert resp.status_code == 401

    # 正确登录
    resp = await client.post(
        "/api/auth/login", json={"email": "alice@example.com", "password": "password123"}
    )
    assert resp.status_code == 200
    assert "refresh_token" in resp.cookies

    # 未带 token 访问受保护接口
    resp = await client.get("/api/conversations")
    assert resp.status_code == 401


@pytest.mark.anyio
async def test_refresh_token(client):
    await register(client)
    resp = await client.post("/api/auth/refresh")
    assert resp.status_code == 200
    assert resp.json()["access_token"]


@pytest.mark.anyio
async def test_conversation_crud_and_isolation(client):
    headers = await register(client)
    other_headers = await register(client, "bob@example.com")

    resp = await client.post("/api/conversations", json={"model": "flash"}, headers=headers)
    assert resp.status_code == 201
    conv = resp.json()
    conv_id = conv["id"]
    assert conv["title"] == "新对话"

    resp = await client.get("/api/conversations", headers=headers)
    assert resp.json()["total"] == 1

    # 重命名
    resp = await client.patch(
        f"/api/conversations/{conv_id}", json={"title": "我的会话"}, headers=headers
    )
    assert resp.status_code == 200
    assert resp.json()["title"] == "我的会话"

    # 切换模型
    resp = await client.patch(
        f"/api/conversations/{conv_id}", json={"model": "v4-pro"}, headers=headers
    )
    assert resp.json()["model"] == "v4-pro"

    # 非法模型
    resp = await client.patch(
        f"/api/conversations/{conv_id}", json={"model": "gpt-4"}, headers=headers
    )
    assert resp.status_code == 422

    # 其他用户不可见 / 不可操作
    resp = await client.get(f"/api/conversations/{conv_id}", headers=other_headers)
    assert resp.status_code == 404
    resp = await client.delete(f"/api/conversations/{conv_id}", headers=other_headers)
    assert resp.status_code == 404
    resp = await client.get("/api/conversations", headers=other_headers)
    assert resp.json()["total"] == 0

    # 删除
    resp = await client.delete(f"/api/conversations/{conv_id}", headers=headers)
    assert resp.status_code == 204
    resp = await client.get(f"/api/conversations/{conv_id}", headers=headers)
    assert resp.status_code == 404


@pytest.mark.anyio
async def test_chat_stream_with_thinking_and_search(client, monkeypatch):
    captured: dict[str, Any] = {}

    async def fake_stream(*, upstream_model, messages, thinking) -> AsyncIterator:
        captured["model"] = upstream_model
        captured["messages"] = messages
        captured["thinking"] = thinking
        yield ("reasoning", "先分析一下")
        yield ("reasoning", "用户的问题")
        yield ("content", "你好，")
        yield ("content", "这是回答 [1]")

        class Usage:
            prompt_tokens = 10
            completion_tokens = 5

        yield ("usage", Usage())

    async def fake_search(query: str, ori_question: str = ""):
        captured["search_query"] = query
        captured["ori_question"] = ori_question
        return [
            {
                "title": "来源一",
                "url": "https://example.com/1",
                "snippet": "摘要内容",
                "summary": "详细摘要",
                "site_name": "示例网",
                "published_at": "2026-12-01T00:00:00+00:00",
            }
        ]

    async def fake_title(*, upstream_model, messages, thinking=False, max_tokens=64):
        return "测试标题"

    monkeypatch.setattr(llm_service, "stream_chat", fake_stream)
    monkeypatch.setattr(search_service, "web_search", fake_search)
    monkeypatch.setattr(llm_service, "complete_once", fake_title)

    headers = await register(client)
    conv_id = (await client.post("/api/conversations", json={}, headers=headers)).json()["id"]

    resp = await client.post(
        "/api/chat/completions",
        json={
            "conversation_id": conv_id,
            "content": "今天有什么新闻？",
            "model": "v4-pro",
            "thinking": True,
            "search": True,
        },
        headers=headers,
    )
    assert resp.status_code == 200
    events = parse_sse(resp.text)
    names = [e for e, _ in events]
    assert names[0] == "message_start"
    assert "search_status" in names
    assert "search_results" in names
    assert names.count("reasoning") == 2
    assert names.count("content") == 2
    assert "done" in names
    assert "title" in names

    # 上游调用参数
    assert captured["model"] == "deepseek-v4-pro"
    assert captured["thinking"] is True
    assert captured["search_query"] == "今天有什么新闻？"
    assert captured["ori_question"] == "今天有什么新闻？"
    # 搜索结果被拼进上下文
    sys_msgs = [m for m in captured["messages"] if m["role"] == "system"]
    assert any("来源一" in m["content"] for m in sys_msgs)
    assert captured["messages"][-1] == {"role": "user", "content": "今天有什么新闻？"}

    # 落库
    detail = (await client.get(f"/api/conversations/{conv_id}", headers=headers)).json()
    assert detail["title"] == "测试标题"
    assert detail["model"] == "v4-pro"
    msgs = detail["messages"]
    assert len(msgs) == 2
    assert msgs[0]["role"] == "user"
    assert msgs[1]["content"] == "你好，这是回答 [1]"
    assert msgs[1]["reasoning_content"] == "先分析一下用户的问题"
    assert msgs[1]["status"] == "done"
    assert msgs[1]["search_results"][0]["title"] == "来源一"
    assert msgs[1]["prompt_tokens"] == 10

    # 第二轮：历史带上下文，且不再生成标题
    resp = await client.post(
        "/api/chat/completions",
        json={
            "conversation_id": conv_id,
            "content": "继续说说",
            "model": "flash",
            "thinking": False,
            "search": False,
        },
        headers=headers,
    )
    events = parse_sse(resp.text)
    assert "title" not in [e for e, _ in events]
    roles = [m["role"] for m in captured["messages"]]
    assert roles == ["system", "user", "assistant", "user"]
    assert captured["model"] == "deepseek-flash"
    assert captured["thinking"] is False


@pytest.mark.anyio
async def test_chat_search_failure_degrades(client, monkeypatch):
    async def fake_stream(*, upstream_model, messages, thinking) -> AsyncIterator:
        yield ("content", "未搜索也能回答")

    async def failing_search(query: str, ori_question: str = ""):
        raise SearchError("boom")

    monkeypatch.setattr(llm_service, "stream_chat", fake_stream)
    monkeypatch.setattr(search_service, "web_search", failing_search)

    headers = await register(client)
    conv_id = (await client.post("/api/conversations", json={}, headers=headers)).json()["id"]
    resp = await client.post(
        "/api/chat/completions",
        json={"conversation_id": conv_id, "content": "hi", "model": "flash", "search": True},
        headers=headers,
    )
    events = parse_sse(resp.text)
    names = [e for e, _ in events]
    assert "search_status" in names
    assert ("search_status", {"status": "failed", "message": "联网搜索暂不可用，已直接回答"}) in events
    assert "content" in names
    assert "done" in names


@pytest.mark.anyio
async def test_chat_upstream_error_saved(client, monkeypatch):
    async def failing_stream(*, upstream_model, messages, thinking) -> AsyncIterator:
        yield ("content", "部分内容")
        raise RuntimeError("upstream down")from None

    monkeypatch.setattr(llm_service, "stream_chat", failing_stream)

    headers = await register(client)
    conv_id = (await client.post("/api/conversations", json={}, headers=headers)).json()["id"]
    resp = await client.post(
        "/api/chat/completions",
        json={"conversation_id": conv_id, "content": "hi", "model": "flash"},
        headers=headers,
    )
    events = parse_sse(resp.text)
    names = [e for e, _ in events]
    assert names[-1] == "error"
    detail = (await client.get(f"/api/conversations/{conv_id}", headers=headers)).json()
    assistant = detail["messages"][-1]
    assert assistant["status"] == "error"
    assert assistant["content"] == "部分内容"


@pytest.mark.anyio
async def test_deepseek_search_result_mapping():
    data = {
        "results": [
            {
                "title": "标题A",
                "url": "https://a.example.com/1",
                "snippet": "短摘要",
                "summary": "长摘要内容",
                "site_name": "站点A",
                "date": "2026-12-01T00:00:00+00:00",
                "rerank_score": 2.5,
            },
            {"title": "标题B", "url": "https://b.example.com/2", "snippet": "", "summary": "只有长摘要"},
        ]
    }
    items = search_service._map_deepseek_results(data, limit=5)
    assert len(items) == 2
    assert items[0]["snippet"] == "短摘要" and items[0]["summary"] == "长摘要内容"
    assert items[0]["site_name"] == "站点A"
    assert items[1]["snippet"] == "只有长摘要"  # snippet 为空时回退 summary

    ctx = search_service.build_search_context(items)
    assert "[1] 标题A" in ctx and "站点A" in ctx and "2026-12-01" in ctx and "长摘要内容" in ctx
    assert "https://b.example.com/2" in ctx
    assert search_service.build_search_context([]) == ""
