import pytest
import pytest_asyncio

from app.core.rate_limit import login_rate_limiter
from app.models.db import close_db_pools


@pytest.fixture(autouse=True)
def _reset_login_rate_limiter():
    login_rate_limiter.reset()
    yield
    login_rate_limiter.reset()


@pytest_asyncio.fixture(autouse=True)
async def _cleanup_db_pools_after_async_test():
    yield
    try:
        await close_db_pools()
    except Exception:
        pass
