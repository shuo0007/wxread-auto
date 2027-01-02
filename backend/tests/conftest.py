import asyncio
import pytest_asyncio

from app.models.db import close_db_pools


@pytest_asyncio.fixture(autouse=True)
async def _cleanup_db_pools_after_async_test():
    yield
    try:
        await close_db_pools()
    except Exception:
        pass
