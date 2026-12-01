from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    database_url: str = "postgresql+psycopg://jatas:jatas_local@localhost:5432/jatas"
    test_database_url: str = (
        "postgresql+psycopg://jatas:jatas_local@localhost:5432/jatas_test"
    )
    benchmark_database_url: str = (
        "postgresql+psycopg://jatas:jatas_local@localhost:5432/jatas_benchmark"
    )
    benchmark_api_url: str = "http://api-benchmark:8000"
    statement_timeout_ms: int = 10000
    log_level: str = "INFO"
    evaluation_dir: str = "../evaluation"


@lru_cache
def settings() -> Settings:
    return Settings()


def database_url(name: str) -> str:
    config = settings()
    return {
        "runtime": config.database_url,
        "test": config.test_database_url,
        "benchmark": config.benchmark_database_url,
    }[name]
