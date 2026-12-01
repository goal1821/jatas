from functools import lru_cache
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from app.config import settings


@lru_cache
def engine():
    return create_engine(
        settings().database_url,
        pool_size=5,
        max_overflow=5,
        pool_timeout=10,
        pool_pre_ping=True,
        connect_args={
            "options": f"-c timezone=UTC -c statement_timeout={settings().statement_timeout_ms}"
        },
    )


def get_session():
    with Session(engine(), expire_on_commit=False) as session:
        yield session
