import hashlib
import json
import random
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from faker import Faker
from sqlalchemy import select, text
from app.models import Base, DatasetMetadata
from scripts.common import connect, output_dir, parser
from scripts.validate_data import checksum, validate


GENERATOR_VERSION = "1.0.0"
PATHS = (
    ("Draft",),
    ("Draft", "Applied"),
    ("Draft", "Applied", "Screening"),
    ("Draft", "Applied", "Screening", "Interview"),
    ("Draft", "Applied", "Screening", "Interview", "Offer"),
    ("Draft", "Applied", "Interview", "Rejected"),
    ("Draft", "Applied", "Withdrawn"),
    ("Draft", "Applied", "Offer"),
)


def common(record_id, timestamp):
    return {
        "id": record_id,
        "created_at": timestamp,
        "updated_at": timestamp,
        "version": 1,
    }


def lifecycles(profile, size, seed, candidate_count, job_count, base_time, cutoff_time):
    rng = random.Random(seed)
    used = set()
    history_id = interview_id = offer_id = 0
    for index in range(size):
        if profile == "golden":
            candidate_id, job_id = 1, index + 1
            path = PATHS[index]
            started = base_time
        else:
            while True:
                candidate_id = (
                    1
                    if index < min(size // 10, job_count)
                    else rng.randint(1, candidate_count)
                )
                job_id = rng.randint(1, job_count)
                if (candidate_id, job_id) not in used:
                    used.add((candidate_id, job_id))
                    break
            path = rng.choices(PATHS, weights=(8, 24, 16, 18, 9, 12, 8, 5))[0]
            available = max(
                0, int((cutoff_time - base_time).total_seconds()) - 5 * 86400
            )
            started = base_time + timedelta(seconds=rng.randint(0, available))
        events = [started + timedelta(days=step) for step in range(len(path))]
        application_id = index + 1
        application = common(application_id, started) | {
            "candidate_id": candidate_id,
            "job_id": job_id,
            "status": path[-1],
            "source": ("Company website", "LinkedIn", "Referral")[index % 3],
            "notes": "Synthetic application for reproducible evaluation",
            "applied_at": events[1] if "Applied" in path else None,
            "updated_at": events[-1],
            "version": len(path),
        }
        history = []
        for step, status in enumerate(path):
            history_id += 1
            history.append(
                {
                    "id": history_id,
                    "application_id": application_id,
                    "sequence_no": step + 1,
                    "from_status": path[step - 1] if step else None,
                    "to_status": status,
                    "occurred_at": events[step],
                }
            )
        interviews = []
        if "Interview" in path:
            rounds = 1 if profile == "golden" else 1 + (index % 3 == 0)
            for round_no in range(1, rounds + 1):
                interview_id += 1
                interview_time = events[path.index("Interview")]
                interviews.append(
                    common(interview_id, interview_time)
                    | {
                        "application_id": application_id,
                        "round_no": round_no,
                        "interview_type": "Video",
                        "scheduled_at": interview_time + timedelta(hours=round_no),
                        "location": "Online",
                        "outcome": "Pending"
                        if path[-1] == "Interview"
                        else "Passed"
                        if path[-1] == "Offer"
                        else "Failed",
                        "notes": "Synthetic interview",
                    }
                )
        offers = []
        if "Offer" in path:
            offer_id += 1
            received = events[-1]
            offers.append(
                common(offer_id, received)
                | {
                    "application_id": application_id,
                    "received_at": received,
                    "amount": Decimal(22000 + index % 15 * 1000).quantize(
                        Decimal("0.01")
                    ),
                    "currency": "HKD",
                    "pay_period": "Monthly",
                    "expires_on": (received + timedelta(days=14)).date(),
                    "decision": "Pending",
                    "decided_at": None,
                    "notes": "Synthetic offer",
                }
            )
        yield {
            "applications": [application],
            "application_status_history": history,
            "interviews": interviews,
            "offers": offers,
        }


def copy_rows(connection, table_name, rows):
    table = Base.metadata.tables[table_name]
    columns = [column.name for column in table.columns]
    sql = f"COPY {table_name} ({', '.join(columns)}) FROM STDIN"
    with connection.connection.driver_connection.cursor() as cursor:
        with cursor.copy(sql) as writer:
            for row in rows:
                writer.write_row(tuple(row.get(name) for name in columns))
    connection.execute(
        text(
            f"SELECT setval(pg_get_serial_sequence('{table_name}', 'id'), COALESCE((SELECT max(id) FROM {table_name}), 1), EXISTS(SELECT 1 FROM {table_name}))"
        )
    )


def seed(connection, profile="demo", applications=None, seed_value=42):
    size = (
        8
        if profile == "golden"
        else applications or (120 if profile == "demo" else 10000)
    )
    candidate_count = 1 if profile == "golden" else 3 if profile == "demo" else 10000
    job_count = 8 if profile == "golden" else 60 if profile == "demo" else 10000
    company_count = 1 if profile == "golden" else 12 if profile == "demo" else 300
    if size < 1 or size > candidate_count * job_count:
        raise ValueError(
            "Application count exceeds available unique candidate/job pairs"
        )
    start = datetime(2026, 1 if profile != "demo" else 9, 1, tzinfo=timezone.utc)
    cutoff = datetime(2026, 11, 30, 23, 59, 59, tzinfo=timezone.utc)
    lock_path = __import__("pathlib").Path(__file__).resolve().parents[1] / "uv.lock"
    parameters = {
        "profile": profile,
        "applications": size,
        "seed": seed_value,
        "base_time": start.isoformat(),
        "cutoff_time": cutoff.isoformat(),
        "generator_version": GENERATOR_VERSION,
        "lock_hash": hashlib.sha256(lock_path.read_bytes()).hexdigest(),
    }
    dataset_id = hashlib.sha256(
        json.dumps(parameters, sort_keys=True).encode()
    ).hexdigest()
    connection.execute(text("SELECT pg_advisory_xact_lock(500301)"))
    existing = connection.execute(select(DatasetMetadata)).mappings().first()
    if existing:
        if (
            existing["dataset_id"] == dataset_id
            and checksum(connection) == existing["data_checksum"]
        ):
            return dict(existing)
        raise ValueError(
            "Target contains a different or modified dataset. Use a dedicated empty database."
        )
    for name in ("candidates", "companies", "job_listings", "applications"):
        if connection.scalar(text(f"SELECT EXISTS(SELECT 1 FROM {name})")):
            raise ValueError("Seed requires empty business tables")
    fake = Faker("en_US")
    fake.seed_instance(seed_value)
    company_names = [
        "Northstar Labs",
        "Harbour Technologies",
        "Meridian Analytics",
        "Atlas Finance",
    ]
    companies = [
        common(i, start)
        | {
            "name": company_names[(i - 1) % 4] + (f" {i}" if i > 4 else ""),
            "industry": ("Technology", "Finance", "Consulting")[i % 3],
            "website": f"https://company-{i}.example.com",
            "location": "Hong Kong",
        }
        for i in range(1, company_count + 1)
    ]
    candidates = [
        common(i, start)
        | {
            "full_name": "Demo Candidate" if profile == "golden" else fake.name(),
            "email": f"candidate{i}@example.com",
            "undergraduate_major": "Computer Science",
        }
        for i in range(1, candidate_count + 1)
    ]
    titles = (
        "Data Analyst",
        "Software Engineer",
        "Product Analyst",
        "Database Engineer",
        "Graduate Consultant",
    )
    jobs = [
        common(i, start)
        | {
            "company_id": (i - 1) % company_count + 1,
            "title": titles[(i - 1) % len(titles)],
            "location": "Hong Kong",
            "employment_type": "FullTime",
            "source_url": f"https://jobs.example.com/{i}",
            "description": "Work with a collaborative team to solve meaningful problems.",
            "deadline": None,
        }
        for i in range(1, job_count + 1)
    ]
    for name, rows in (
        ("companies", companies),
        ("candidates", candidates),
        ("job_listings", jobs),
    ):
        copy_rows(connection, name, rows)
    for table in ("applications", "application_status_history", "interviews", "offers"):
        rows = (
            row
            for lifecycle in lifecycles(
                profile, size, seed_value, candidate_count, job_count, start, cutoff
            )
            for row in lifecycle[table]
        )
        copy_rows(connection, table, rows)
    counts = validate(connection)
    manifest = {
        "singleton_id": 1,
        "dataset_id": dataset_id,
        "profile": profile,
        "parameters": parameters,
        "generator_version": GENERATOR_VERSION,
        "table_counts": counts,
        "data_checksum": checksum(connection),
        "created_at": datetime.now(timezone.utc),
    }
    connection.execute(DatasetMetadata.__table__.insert(), manifest)
    return manifest


def main():
    cli = parser("Seed deterministic data")
    cli.add_argument(
        "--profile", choices=("golden", "demo", "benchmark"), default="demo"
    )
    cli.add_argument("--applications", type=int)
    cli.add_argument("--seed", type=int, default=42)
    args = cli.parse_args()
    if args.profile == "benchmark" and args.database != "benchmark":
        cli.error("Benchmark data requires --database benchmark")
    with connect(args.database).begin() as connection:
        manifest = seed(connection, args.profile, args.applications, args.seed)
    path = output_dir() / "manifests" / f"{manifest['dataset_id']}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(manifest, default=str, indent=2))
    print(
        json.dumps(
            {
                "dataset_id": manifest["dataset_id"],
                "counts": manifest["table_counts"],
                "manifest": str(path),
            }
        )
    )


if __name__ == "__main__":
    main()
