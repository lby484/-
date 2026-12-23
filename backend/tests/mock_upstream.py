"""本地联调用的 DeepSeek / Tavily 模拟上游。

用于在没有真实 API Key 的情况下走通全链路（流式、深度思考、联网搜索、标题生成）。

启动：uvicorn tests.mock_upstream:app --port 8010
然后后端环境变量：
    LLM_BASE_URL=http://127.0.0.1:8010/v1
    TAVILY_API_URL=http://127.0.0.1:8010/search
"""

import asyncio
import json
import time
import uuid

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, StreamingResponse

app = FastAPI()


def chunk(model: str, delta: dict, finish_reason: str | None = None, usage: dict | None = None):
    payload = {
        "id": f"chatcmpl-{uuid.uuid4().hex[:8]}",
        "object": "chat.completion.chunk",
        "created": int(time.time()),
        "model": model,
        "choices": [] if usage else [{"index": 0, "delta": delta, "finish_reason": finish_reason}],
    }
    if usage:
        payload["usage"] = usage
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


@app.post("/v1/chat/completions")
async def chat_completions(request: Request):
    body = await request.json()
    model = body.get("model", "mock")
    messages = body.get("messages", [])
    thinking = (body.get("thinking") or {}).get("type", "enabled") != "disabled"
    last_user = next((m["content"] for m in reversed(messages) if m["role"] == "user"), "")
    has_search = any(m["role"] == "system" and "实时联网搜索结果" in m["content"] for m in messages)

    if not body.get("stream"):
        # 标题生成等非流式请求
        title = (last_user[:14] or "新对话").replace("\n", " ")
        return JSONResponse(
            {
                "id": "chatcmpl-title",
                "object": "chat.completion",
                "created": int(time.time()),
                "model": model,
                "choices": [
                    {"index": 0, "message": {"role": "assistant", "content": title}, "finish_reason": "stop"}
                ],
                "usage": {"prompt_tokens": 12, "completion_tokens": 6, "total_tokens": 18},
            }
        )

    async def gen():
        yield chunk(model, {"role": "assistant", "content": ""})
        if thinking:
            for piece in ["用户的问题是：", last_user, "。", "我需要先梳理关键点，", "然后分条作答。"]:
                yield chunk(model, {"reasoning_content": piece})
                await asyncio.sleep(0.05)
        answer = [
            f"这是来自 **{model}** 的回答（thinking={thinking}, search={has_search}）。\n\n",
            "针对你的问题「" + last_user[:30] + "」，要点如下：\n\n",
            "1. 第一点说明\n",
            "2. 第二点说明\n\n",
        ]
        if has_search:
            answer.append("根据搜索结果，相关内容见 [1]。\n\n")
        answer.append("```python\nprint('hello deepseek')\n```\n\n")
        answer.append("公式示例：$E = mc^2$\n")
        for piece in answer:
            yield chunk(model, {"content": piece})
            await asyncio.sleep(0.05)
        yield chunk(model, {}, finish_reason="stop")
        yield chunk(model, {}, usage={"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150})
        yield "data: [DONE]\n\n"

    return StreamingResponse(gen(), media_type="text/event-stream")


def _mock_results(q: str) -> list[dict]:
    return [
        {
            "title": f"搜索结果 {i}：{q[:20]}",
            "url": f"https://example.com/article/{i}",
            "snippet": f"这是关于「{q[:30]}」的第 {i} 条搜索结果摘要，包含相关的事实信息。",
            "summary": f"这是关于「{q[:30]}」的第 {i} 条搜索结果的详细摘要，内容更完整，供模型阅读引用。",
            "site_name": "example.com",
            "date": "2026-12-23T00:00:00+00:00",
        }
        for i in range(1, 4)
    ]


@app.post("/v1/tools/search")
async def tools_search(request: Request):
    """DeepSeek 官方 Search API 的模拟。"""
    body = await request.json()
    q = body.get("query", "")
    return {"results": _mock_results(q)}


@app.post("/search")
async def search(request: Request):
    """Tavily 的模拟。"""
    body = await request.json()
    q = body.get("query", "")
    return {
        "query": q,
        "results": [
            {
                "title": r["title"],
                "url": r["url"],
                "content": r["snippet"],
            }
            for r in _mock_results(q)
        ],
    }
