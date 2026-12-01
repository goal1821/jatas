from pathlib import Path
from sqlalchemy import MetaData
from sqlalchemy.schema import CreateIndex, CreateTable
from app.models import Base
from scripts.common import connect, parser


def main():
    cli = parser("Export schema from the migrated database")
    cli.add_argument("--output", default="../database/schema.sql")
    args = cli.parse_args()
    engine = connect(args.database)
    metadata = MetaData()
    metadata.reflect(engine, only=list(Base.metadata.tables))
    parts = [
        "-- JATAS schema exported from migrated PostgreSQL. Use Alembic for upgrades."
    ]
    for table in metadata.sorted_tables:
        parts.append(str(CreateTable(table).compile(engine)).strip() + ";")
    for table in metadata.sorted_tables:
        for index in sorted(table.indexes, key=lambda item: item.name):
            if not index.info.get("duplicates_constraint"):
                parts.append(str(CreateIndex(index).compile(engine)).strip() + ";")
    Path(args.output).write_text("\n\n".join(parts) + "\n")
    print(args.output)


if __name__ == "__main__":
    main()
