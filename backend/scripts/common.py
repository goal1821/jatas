import argparse
from pathlib import Path
from sqlalchemy import create_engine
from app.config import database_url, settings


def parser(description: str, default="runtime"):
    result = argparse.ArgumentParser(description=description)
    result.add_argument(
        "--database", choices=("runtime", "test", "benchmark"), default=default
    )
    return result


def connect(name):
    return create_engine(
        database_url(name), connect_args={"options": "-c timezone=UTC"}
    )


def output_dir():
    path = Path(settings().evaluation_dir).resolve()
    path.mkdir(parents=True, exist_ok=True)
    return path
