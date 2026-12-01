from pathlib import Path
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from app.config import database_url
from scripts.common import parser


def migrate(url):
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    command.upgrade(config, "head")


def main():
    cli = parser("Create or migrate a project database")
    cli.add_argument("--create", action="store_true")
    cli.add_argument("--migrate", action="store_true")
    cli.add_argument("--recreate", action="store_true")
    cli.add_argument("--confirm-database")
    args = cli.parse_args()
    url = make_url(database_url(args.database))
    if args.create or args.recreate:
        if args.database == "runtime" or url.database not in (
            "jatas_test",
            "jatas_benchmark",
        ):
            cli.error(
                "Creation and reset are limited to jatas_test and jatas_benchmark"
            )
        if args.recreate and args.confirm_database != url.database:
            cli.error("Supply --confirm-database with the exact database name")
        admin = create_engine(
            url.set(database="postgres"), isolation_level="AUTOCOMMIT"
        )
        with admin.connect() as connection:
            exists = connection.scalar(
                text("SELECT 1 FROM pg_database WHERE datname=:name"),
                {"name": url.database},
            )
            quoted = connection.dialect.identifier_preparer.quote(url.database)
            if exists and args.recreate:
                connection.exec_driver_sql(f"DROP DATABASE {quoted} WITH (FORCE)")
                exists = False
            if not exists:
                connection.exec_driver_sql(f"CREATE DATABASE {quoted}")
        admin.dispose()
    if args.migrate:
        migrate(url.render_as_string(hide_password=False))
    print(f"Database {url.database} ready")


if __name__ == "__main__":
    main()
