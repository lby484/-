import logging
import re

from app.config import settings
from app.services import llm_service

logger = logging.getLogger(__name__)

DEFAULT_TITLE = "新对话"


def quick_title(text: str, limit: int = 20) -> str:
    cleaned = re.sub(r"\s+", " ", text).strip()
    if not cleaned:
        return DEFAULT_TITLE
    return cleaned if len(cleaned) <= limit else cleaned[:limit] + "…"


async def generate_title(first_message: str, fallback: str) -> str:
    """用 flash 模型生成一个 ≤15 字的会话标题；失败回退到本地截断标题。"""
    try:
        title = await llm_service.complete_once(
            upstream_model=settings.llm_model_flash,
            messages=[
                {
                    "role": "system",
                    "content": "根据用户的第一条消息，为这段对话起一个简短标题。要求：不超过15个汉字，不要引号、句号、前缀，直接输出标题。",
                },
                {"role": "user", "content": first_message[:2000]},
            ],
            thinking=False,
            max_tokens=32,
        )
        title = title.strip().strip("\"'“”‘’《》【】").replace("\n", " ")
        if not title:
            return fallback
        return title[:30]
    except Exception as exc:  # noqa: BLE001
        logger.warning("generate_title failed, fallback used: %s", exc)
        return fallback
