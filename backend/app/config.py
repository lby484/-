from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

LOGICAL_MODELS = ("flash", "v4-pro")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(".env",), env_file_encoding="utf-8", extra="ignore")

    # MySQL
    database_url: str = "mysql+aiomysql://root:root@127.0.0.1:3306/deepseek_chat?charset=utf8mb4"
    database_echo: bool = False

    # Auth
    jwt_secret: str = "change-me-in-production"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 30
    refresh_token_days: int = 7
    cookie_secure: bool = False

    # CORS
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    # DeepSeek 官方 API
    llm_base_url: str = "https://api.deepseek.com"
    llm_api_key: str = ""
    llm_model_flash: str = "deepseek-flash"
    llm_model_pro: str = "deepseek-v4-pro"
    llm_reasoning_effort: Literal["low", "high", "max"] = "high"
    llm_timeout_seconds: float = 180
    llm_max_history_messages: int = 40

    # 联网搜索：deepseek（官方 Search API，复用 LLM_API_KEY）| tavily
    search_provider: Literal["deepseek", "tavily"] = "deepseek"
    deepseek_search_url: str = ""
    tavily_api_key: str = ""
    tavily_api_url: str = "https://api.tavily.com/search"
    search_top_k: int = 5
    search_timeout_seconds: float = 15

    def upstream_model(self, logical_model: str) -> str:
        if logical_model == "flash":
            return self.llm_model_flash
        if logical_model == "v4-pro":
            return self.llm_model_pro
        raise ValueError(f"unknown model: {logical_model}")


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
