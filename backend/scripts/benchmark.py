import csv
import hashlib
import json
import platform
import statistics
import subprocess
import time
from pathlib import Path
from functools import lru_cache
from datetime import date, datetime, timezone
from sqlalchemy import text
from app.queries.analytics import analysis_queries
from scripts.common import connect, output_dir, parser
from scripts.indexes import INDEXES, current_indexes, set_indexes


@lru_cache(maxsize=1)
def git_sha():
    revision = None
    try:
        result = subprocess.run(
            ["git", "rev-parse", "HEAD"], capture_output=True, text=True
        )
        if result.returncode == 0:
            revision = result.stdout.strip()
            status = subprocess.run(
                ["git", "status", "--porcelain"], capture_output=True, text=True
            )
            if status.returncode == 0 and not status.stdout.strip():
                return revision
    except FileNotFoundError:
        pass
    root = Path(__file__).resolve().parents[1]
    digest = hashlib.sha256()
    sources = list((root / "app").rglob("*.py")) + list((root / "scripts").glob("*.py"))
    sources += [root / "uv.lock"]
    for source in sorted(sources):
        digest.update(str(source.relative_to(root)).encode())
        digest.update(source.read_bytes())
    prefix = revision[:12] + "-dirty-" if revision else "source-"
    return prefix + digest.hexdigest()[:16]


def result_hash(rows):
    canonical = sorted(
        json.dumps(list(row), default=str, sort_keys=True) for row in rows
    )
    return hashlib.sha256("\n".join(canonical).encode()).hexdigest()


def percentile(values, probability):
    ordered = sorted(values)
    index = (len(ordered) - 1) * probability
    lower = int(index)
    upper = min(lower + 1, len(ordered) - 1)
    return ordered[lower] + (ordered[upper] - ordered[lower]) * (index - lower)


def queries(candidate_id, as_of):
    analysis, bindings = analysis_queries(
        candidate_id, None, None, None, date(2026, 1, 1), date(2026, 11, 30), as_of
    )
    bindings.update(candidate_id=int(candidate_id), status="Applied")
    result = {
        "Q1_page": text(
            "SELECT id, job_id, status FROM applications WHERE candidate_id=:candidate_id ORDER BY created_at DESC,id DESC LIMIT 20"
        ),
        "Q1_count": text(
            "SELECT count(*) FROM applications WHERE candidate_id=:candidate_id"
        ),
        "Q2_status": text(
            "SELECT id,status FROM applications WHERE candidate_id=:candidate_id AND status=:status ORDER BY created_at DESC,id DESC LIMIT 20"
        ),
        "Q3_summary": analysis["summary"],
        "Q4_trend": analysis["submission_trend"],
        "Q4_duration": analysis["stage_durations"],
        "Q5_join": text(
            "SELECT a.id,j.title,c.name FROM applications a JOIN job_listings j ON j.id=a.job_id JOIN companies c ON c.id=j.company_id WHERE a.candidate_id=:candidate_id ORDER BY a.created_at DESC,a.id DESC LIMIT 20"
        ),
    }
    global_analysis, _ = analysis_queries(
        None, None, None, None, date(2026, 1, 1), date(2026, 11, 30), as_of
    )
    result["Q3_global"] = global_analysis["summary"]
    return result, bindings


def run(
    database="benchmark",
    repeats=30,
    warmups=5,
    compare=True,
    query_filter="all",
    candidate_ids=None,
):
    root = output_dir()
    for directory in ("raw", "plans", "manifests"):
        (root / directory).mkdir(exist_ok=True)
    engine = connect(database)
    rows = []
    hashes = {}
    with engine.connect() as connection:
        metadata = (
            connection.execute(
                text("SELECT * FROM dataset_metadata WHERE singleton_id=1")
            )
            .mappings()
            .one()
        )
        if metadata["profile"] != "benchmark":
            raise ValueError("Benchmark dataset required")
        scale = connection.scalar(text("SELECT count(*) FROM applications"))
        original = current_indexes(connection)
        populated = connection.execute(
            text(
                "SELECT candidate_id,count(*) AS n FROM applications GROUP BY candidate_id ORDER BY n,candidate_id"
            )
        ).all()
        selected = candidate_ids or [
            populated[len(populated) // 2].candidate_id,
            populated[-1].candidate_id,
        ]
        as_of = connection.scalar(text("SELECT clock_timestamp()"))
        version = connection.scalar(text("SELECT version()"))
        connection.commit()
        try:
            modes = ("baseline", "optimized") if compare else ("optimized",)
            for mode in modes:
                with connection.begin():
                    set_indexes(
                        connection, set(INDEXES) if mode == "optimized" else set()
                    )
                    connection.execute(text("ANALYZE"))
                for candidate_id in dict.fromkeys(selected):
                    statements, parameters = queries(candidate_id, as_of)
                    cohort_size = connection.scalar(
                        text(
                            "SELECT count(*) FROM applications WHERE candidate_id=:id"
                        ),
                        {"id": candidate_id},
                    )
                    for name, statement in statements.items():
                        if query_filter != "all" and not name.startswith(query_filter):
                            continue
                        for _ in range(warmups):
                            connection.execute(statement, parameters).all()
                        timings = []
                        for iteration in range(repeats):
                            start = time.perf_counter()
                            result = connection.execute(statement, parameters).all()
                            elapsed = (time.perf_counter() - start) * 1000
                            digest = result_hash(result)
                            key = (candidate_id, name)
                            if key in hashes and hashes[key] != digest:
                                raise ValueError(f"Query result changed: {key}")
                            hashes[key] = digest
                            rows.append(
                                {
                                    "git_sha": git_sha(),
                                    "dataset_id": metadata["dataset_id"],
                                    "scale": scale,
                                    "candidate_id": candidate_id,
                                    "cohort_size": scale
                                    if name == "Q3_global"
                                    else cohort_size,
                                    "query_id": name,
                                    "index_mode": mode,
                                    "run_no": iteration + 1,
                                    "elapsed_ms": round(elapsed, 4),
                                    "rows": len(result),
                                    "result_hash": digest,
                                }
                            )
                            timings.append(elapsed)
                        plan = connection.execute(
                            text(
                                "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) "
                                + str(statement)
                            ),
                            parameters,
                        ).scalar_one()
                        (
                            root
                            / "plans"
                            / f"{scale}-{candidate_id}-{name}-{mode}.json"
                        ).write_text(json.dumps(plan, default=str, indent=2))
                        print(
                            json.dumps(
                                {
                                    "scale": scale,
                                    "candidate": candidate_id,
                                    "query": name,
                                    "mode": mode,
                                    "median_ms": round(statistics.median(timings), 3),
                                    "p95_ms": round(percentile(timings, 0.95), 3),
                                }
                            ),
                            flush=True,
                        )
                    connection.commit()
        finally:
            connection.rollback()
            with connection.begin():
                set_indexes(connection, original)
        environment = {
            "dataset_id": metadata["dataset_id"],
            "scale": scale,
            "platform": platform.platform(),
            "processor": platform.processor(),
            "python": platform.python_version(),
            "postgresql": version,
            "seed_parameters": metadata["parameters"],
            "git_sha": git_sha(),
            "warmups": warmups,
            "repeats": repeats,
            "cache": "warm",
            "timing": "client round trip with full result fetch",
            "as_of": as_of.isoformat(),
            "generated_at": datetime.now(timezone.utc).isoformat(),
        }
        (root / "manifests" / f"benchmark-{scale}.json").write_text(
            json.dumps(environment, indent=2)
        )
    path = root / "raw" / "query_timings.csv"
    exists = path.exists()
    with path.open("a", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]))
        if not exists:
            writer.writeheader()
        writer.writerows(rows)
    engine.dispose()
    return path


def main():
    cli = parser("Reproducible read-only SQL benchmarks", "benchmark")
    cli.add_argument(
        "--query", default="all", choices=("all", "Q1", "Q2", "Q3", "Q4", "Q5")
    )
    cli.add_argument("--compare-indexes", action="store_true")
    cli.add_argument("--repeats", type=int, default=30)
    cli.add_argument("--warmups", type=int, default=5)
    args = cli.parse_args()
    if args.database != "benchmark" or args.repeats < 1 or args.warmups < 0:
        cli.error("Use benchmark database and positive repeat count")
    print(
        run(args.database, args.repeats, args.warmups, args.compare_indexes, args.query)
    )


if __name__ == "__main__":
    main()
