import os

os.environ["DATABASE_URL"] = (
    "mysql+aiomysql://root:root@127.0.0.1:3306/deepseek_chat_test?charset=utf8mb4"
)
os.environ["JWT_SECRET"] = "test-secret"
os.environ["LLM_API_KEY"] = "test-key"
os.environ["TAVILY_API_KEY"] = "test-tavily"

import pytest  # noqa: E402

from app.database import Base, engine, ensure_database_exists  # noqa: E402


@pytest.fixture(scope="session")
def anyio_backend():
    return "asyncio"


@pytest.fixture(autouse=True)
async def fresh_tables():
    ensure_database_exists()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    yield
    await engine.dispose()
