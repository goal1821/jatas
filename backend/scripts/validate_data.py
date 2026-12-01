import hashlib
import json
from sqlalchemy import select, text
from app.models import Base, TRANSITIONS
from scripts.common import connect, parser


BUSINESS_TABLES = tuple(
    sorted(name for name in Base.metadata.tables if name != "dataset_metadata")
)


def checksum(connection):
    digest = hashlib.sha256()
    for name in BUSINESS_TABLES:
        table = Base.metadata.tables[name]
        result = connection.execute(
            select(table).order_by(table.c.id).execution_options(yield_per=10000)
        )
        for row in result.mappings():
            normalized = json.dumps(
                dict(row), sort_keys=True, default=str, separators=(",", ":")
            )
            digest.update((name + normalized + "\n").encode())
        result.close()
    return digest.hexdigest()


def validate(connection):
    checks = {
        "history_continuity": """WITH h AS (
            SELECT *, row_number() OVER (PARTITION BY application_id ORDER BY sequence_no) AS expected,
                lag(to_status) OVER (PARTITION BY application_id ORDER BY sequence_no) AS previous_status,
                lag(occurred_at) OVER (PARTITION BY application_id ORDER BY sequence_no) AS previous_time
            FROM application_status_history
        ) SELECT application_id AS id FROM h WHERE sequence_no <> expected
            OR (sequence_no > 1 AND (from_status <> previous_status OR occurred_at < previous_time)) LIMIT 5""",
        "current_projection": """SELECT a.id FROM applications a LEFT JOIN LATERAL (
            SELECT to_status FROM application_status_history h WHERE h.application_id=a.id ORDER BY sequence_no DESC LIMIT 1
        ) latest ON true WHERE latest.to_status IS DISTINCT FROM a.status LIMIT 5""",
        "applied_projection": """SELECT a.id FROM applications a LEFT JOIN (
            SELECT application_id, min(occurred_at) AS applied_at FROM application_status_history
            WHERE to_status='Applied' GROUP BY application_id
        ) h ON h.application_id=a.id WHERE a.applied_at IS DISTINCT FROM h.applied_at LIMIT 5""",
        "initial_timestamp": """SELECT a.id FROM applications a JOIN application_status_history h ON h.application_id=a.id
            WHERE h.sequence_no=1 AND h.occurred_at <> a.created_at LIMIT 5""",
        "offer_timestamps": """SELECT o.id FROM offers o JOIN applications a ON a.id=o.application_id
            WHERE a.applied_at IS NULL OR o.received_at<a.applied_at OR o.received_at>clock_timestamp()
                OR o.decided_at>clock_timestamp() LIMIT 5""",
    }
    failures = {}
    for name, sql in checks.items():
        ids = connection.execute(text(sql)).scalars().all()
        if ids:
            failures[name] = ids
    allowed = [
        (source, target)
        for source, targets in TRANSITIONS.items()
        for target in targets
    ]
    clauses = " OR ".join(
        f"(from_status='{source}' AND to_status='{target}')"
        for source, target in allowed
    )
    ids = (
        connection.execute(
            text(
                f"SELECT application_id FROM application_status_history WHERE sequence_no>1 AND NOT ({clauses}) LIMIT 5"
            )
        )
        .scalars()
        .all()
    )
    if ids:
        failures["legal_transitions"] = ids
    if failures:
        raise ValueError(json.dumps(failures))
    return {
        name: connection.scalar(text(f"SELECT count(*) FROM {name}"))
        for name in BUSINESS_TABLES
    }


def main():
    args = parser("Validate database integrity").parse_args()
    with connect(args.database).connect() as connection:
        counts = validate(connection)
        print(json.dumps({"valid": True, "counts": counts}))


if __name__ == "__main__":
    main()
