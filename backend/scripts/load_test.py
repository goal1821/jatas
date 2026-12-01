import asyncio
import csv
import time
import httpx
from sqlalchemy import text
from app.config import settings
from scripts.benchmark import git_sha, percentile
from scripts.common import connect, output_dir, parser


async def measure(client, path, concurrency, duration):
    latencies = []
    failures = 0
    deadline = time.perf_counter() + duration

    async def worker():
        nonlocal failures
        while time.perf_counter() < deadline:
            started = time.perf_counter()
            try:
                response = await client.get(path)
                if response.is_success:
                    latencies.append((time.perf_counter() - started) * 1000)
                else:
                    failures += 1
            except httpx.HTTPError:
                failures += 1

    started = time.perf_counter()
    await asyncio.gather(*(worker() for _ in range(concurrency)))
    elapsed = time.perf_counter() - started
    return {
        "duration_s": round(elapsed, 3),
        "requests_ok": len(latencies),
        "requests_failed": failures,
        "throughput_rps": round(len(latencies) / elapsed, 3),
        "p50_ms": round(percentile(latencies, 0.5), 3) if latencies else None,
        "p95_ms": round(percentile(latencies, 0.95), 3) if latencies else None,
    }


async def run(args):
    with connect("benchmark").connect() as connection:
        metadata = connection.execute(
            text("SELECT dataset_id FROM dataset_metadata WHERE profile='benchmark'")
        ).scalar_one()
        scale = connection.scalar(text("SELECT count(*) FROM applications"))
        candidate = connection.scalar(
            text(
                "SELECT candidate_id FROM applications GROUP BY candidate_id ORDER BY count(*) DESC LIMIT 1"
            )
        )
        database = connection.scalar(text("SELECT current_database()"))
    async with httpx.AsyncClient(
        base_url=settings().benchmark_api_url,
        timeout=15,
        limits=httpx.Limits(max_connections=args.concurrency),
    ) as client:
        ready = (await client.get("/api/v1/health/ready")).json()
        if (
            ready.get("database") != database
            or ready.get("dataset_id") != metadata
            or ready.get("schema_revision") != "0002_query_indexes"
        ):
            raise ValueError("API target does not match benchmark database")
        paths = [
            f"/api/v1/applications?candidate_id={candidate}",
            f"/api/v1/analytics/dashboard?candidate_id={candidate}&trend_start=2026-01-01&trend_end=2026-11-30",
        ]
        rows = []
        for path in paths:
            await measure(client, path, args.concurrency, args.warmup)
            result = await measure(client, path, args.concurrency, args.duration)
            rows.append(
                {
                    "git_sha": git_sha(),
                    "dataset_id": metadata,
                    "scale": scale,
                    "endpoint": path.split("?")[0],
                    "concurrency": args.concurrency,
                    **result,
                }
            )
            print(rows[-1], flush=True)
    output = output_dir() / "raw" / "api_load.csv"
    output.parent.mkdir(exist_ok=True)
    exists = output.exists()
    with output.open("a", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]))
        if not exists:
            writer.writeheader()
        writer.writerows(rows)


def main():
    cli = parser("Load test the isolated benchmark API", "benchmark")
    cli.add_argument("--concurrency", type=int, default=10)
    cli.add_argument("--duration", type=int, default=60)
    cli.add_argument("--warmup", type=int, default=5)
    args = cli.parse_args()
    if (
        args.database != "benchmark"
        or min(args.concurrency, args.duration, args.warmup) < 1
    ):
        cli.error("Use benchmark database and positive timing/concurrency values")
    asyncio.run(run(args))


if __name__ == "__main__":
    main()
