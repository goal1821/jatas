from sqlalchemy import text
from scripts.common import connect, parser


INDEXES = {
    "ix_app_candidate_created": "ON applications (candidate_id, created_at DESC, id DESC)",
    "ix_app_candidate_status_created": "ON applications (candidate_id, status, created_at DESC, id DESC)",
    "ix_app_candidate_applied": "ON applications (candidate_id, applied_at) WHERE applied_at IS NOT NULL",
}


def current_indexes(connection):
    return (
        set(
            connection.scalars(
                text("SELECT indexname FROM pg_indexes WHERE schemaname='public'")
            )
        )
        & INDEXES.keys()
    )


def set_indexes(connection, names):
    for name, definition in INDEXES.items():
        if name in names:
            connection.execute(text(f"CREATE INDEX IF NOT EXISTS {name} {definition}"))
        else:
            connection.execute(text(f"DROP INDEX IF EXISTS {name}"))
    connection.execute(text("ANALYZE applications"))


def main():
    cli = parser("Switch benchmark query indexes", "benchmark")
    cli.add_argument("--mode", choices=("baseline", "optimized"), required=True)
    args = cli.parse_args()
    if args.database != "benchmark":
        cli.error("Index experiments require --database benchmark")
    with connect(args.database).begin() as connection:
        set_indexes(connection, set(INDEXES) if args.mode == "optimized" else set())
    print(f"Indexes configured: {args.mode}")


if __name__ == "__main__":
    main()
