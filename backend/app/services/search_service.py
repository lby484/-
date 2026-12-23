"""联网搜索服务。

支持两个 provider（由 SEARCH_PROVIDER 配置）：
- deepseek（默认）：DeepSeek 官方 Search API（POST /v1/tools/search），复用 LLM_API_KEY，
  返回带相关性重排的结果，无需额外申请搜索服务的 Key。
- tavily：Tavily Search API，需要 TAVILY_API_KEY。
"""

import logging
from typing import Any

import httpx

from app.config import settings

logger = logging.getLogger(__name__)


class SearchError(Exception):
    pass


def _deepseek_search_url() -> str:
    if settings.deepseek_search_url:
        return settings.deepseek_search_url
    base = settings.llm_base_url.rstrip("/")
    if base.endswith("/v1"):
        base = base[: -len("/v1")]
    return f"{base}/v1/tools/search"


def _map_deepseek_results(data: dict[str, Any], limit: int) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    for item in (data.get("results") or [])[:limit]:
        summary = (item.get("summary") or "").strip()
        snippet = (item.get("snippet") or "").strip()
        results.append(
            {
                "title": item.get("title") or "",
                "url": item.get("url") or "",
                "snippet": (snippet or summary)[:1200],
                "summary": (summary or snippet)[:1200],
                "site_name": item.get("site_name") or "",
                "published_at": item.get("date") or "",
            }
        )
    return results


async def deepseek_search(query: str, ori_question: str = "") -> list[dict[str, Any]]:
    if not settings.llm_api_key:
        raise SearchError("未配置 LLM_API_KEY")
    payload: dict[str, Any] = {
        "query": query[:10000],
        "count": settings.search_top_k,
        "need_content": False,
    }
    if ori_question:
        payload["ori_question"] = ori_question[:10000]
    headers = {
        "Authorization": f"Bearer {settings.llm_api_key}",
        "Content-Type": "application/json",
    }
    try:
        async with httpx.AsyncClient(timeout=settings.search_timeout_seconds) as client:
            resp = await client.post(_deepseek_search_url(), json=payload, headers=headers)
            resp.raise_for_status()
            data = resp.json()
    except Exception as exc:  # noqa: BLE001
        raise SearchError(f"DeepSeek 搜索服务调用失败: {exc}") from exc
    return _map_deepseek_results(data, settings.search_top_k)


async def tavily_search(query: str, ori_question: str = "") -> list[dict[str, Any]]:
    """调用 Tavily 搜索，返回 [{title, url, snippet, ...}]。失败抛 SearchError。"""
    if not settings.tavily_api_key:
        raise SearchError("未配置 TAVILY_API_KEY")
    payload = {
        "api_key": settings.tavily_api_key,
        "query": query,
        "max_results": settings.search_top_k,
        "search_depth": "basic",
        "include_answer": False,
        "include_raw_content": False,
    }
    headers = {"Authorization": f"Bearer {settings.tavily_api_key}"}
    try:
        async with httpx.AsyncClient(timeout=settings.search_timeout_seconds) as client:
            resp = await client.post(settings.tavily_api_url, json=payload, headers=headers)
            resp.raise_for_status()
            data = resp.json()
    except Exception as exc:  # noqa: BLE001
        raise SearchError(f"Tavily 搜索服务调用失败: {exc}") from exc

    results: list[dict[str, Any]] = []
    for item in (data.get("results") or [])[: settings.search_top_k]:
        snippet = (item.get("content") or "")[:1200]
        results.append(
            {
                "title": item.get("title") or "",
                "url": item.get("url") or "",
                "snippet": snippet,
                "summary": snippet,
                "site_name": "",
                "published_at": "",
            }
        )
    return results


async def web_search(query: str, ori_question: str = "") -> list[dict[str, Any]]:
    """按配置选择搜索 provider。"""
    provider = settings.search_provider
    if provider == "deepseek":
        return await deepseek_search(query, ori_question)
    if provider == "tavily":
        return await tavily_search(query, ori_question)
    raise SearchError(f"未知的搜索服务: {provider}")


def build_search_context(results: list[dict[str, Any]]) -> str:
    if not results:
        return ""
    lines = [
        "以下是实时联网搜索结果（按相关度排序），请优先依据这些信息回答用户问题，"
        "在引用搜索结果的句子末尾用 [编号] 标注来源："
    ]
    for idx, item in enumerate(results, start=1):
        content = item.get("summary") or item.get("snippet") or ""
        meta = " / ".join(x for x in [item.get("site_name"), (item.get("published_at") or "")[:10]] if x)
        head = f"[{idx}] {item['title']}" + (f"（{meta}）" if meta else "")
        lines.append(f"{head}\n链接: {item['url']}\n摘要: {content}")
    lines.append(
        "如果搜索结果与问题无关，请忽略它们并说明未能搜到相关信息，不要编造来源。"
    )
    return "\n\n".join(lines)
