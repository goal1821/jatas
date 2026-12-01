from pathlib import Path
import os
import subprocess
import sys
from sqlalchemy import text
from app.config import settings


def test_concurrent_migrations_from_empty_schema(test_engine):
    with test_engine.begin() as connection:
        connection.execute(text("DROP SCHEMA public CASCADE"))
        connection.execute(text("CREATE SCHEMA public"))
    environment = dict(os.environ, DATABASE_URL=settings().test_database_url)
    command = [sys.executable, "-m", "alembic", "upgrade", "head"]
    root = Path(__file__).resolve().parents[1]
    processes = [
        subprocess.Popen(
            command,
            cwd=root,
            env=environment,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        for _ in range(2)
    ]
    for process in processes:
        stdout, stderr = process.communicate(timeout=30)
        assert process.returncode == 0, (stdout + stderr).decode()
    with test_engine.connect() as connection:
        assert (
            connection.scalar(text("SELECT version_num FROM alembic_version"))
            == "0002_query_indexes"
        )
