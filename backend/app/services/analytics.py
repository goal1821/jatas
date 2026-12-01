from sqlalchemy import select, func
from app.models import STATUSES
from app.queries.analytics import analysis_queries


def dashboard(session, params):
    as_of = session.scalar(select(func.clock_timestamp()))
    queries, bindings = analysis_queries(
        params.candidate_id,
        params.company_id,
        params.created_from,
        params.created_to,
        params.trend_start,
        params.trend_end,
        as_of,
    )
    results = {
        name: [dict(row) for row in session.execute(query, bindings).mappings()]
        for name, query in queries.items()
    }
    summary = results["summary"][0]
    rates = {}
    for name, numerator, denominator in (
        ("interview_rate", summary["interviewed_count"], summary["submitted_count"]),
        ("offer_rate", summary["offered_count"], summary["submitted_count"]),
        (
            "interview_to_offer_rate",
            summary["interviewed_and_offered_count"],
            summary["interviewed_count"],
        ),
    ):
        rates[name] = {
            "numerator": numerator,
            "denominator": denominator,
            "value": round(numerator / denominator, 6) if denominator else None,
        }
    status = {row["status"]: row["count"] for row in results["status_distribution"]}
    stages = {row["stage"]: row["count"] for row in results["stage_reach"]}
    durations = {row["stage"]: row for row in results["stage_durations"]}
    return {
        "as_of": as_of,
        "timezone": "Asia/Hong_Kong",
        "filters": params.model_dump(),
        "summary": summary,
        "rates": rates,
        "status_distribution": [
            {"status": name, "count": status.get(name, 0)} for name in STATUSES
        ],
        "stage_reach": [
            {"stage": name, "count": stages.get(name, 0)}
            for name in ("Applied", "Screening", "Interview", "Offer")
        ],
        "submission_trend": results["submission_trend"],
        "stage_durations": [
            durations.get(name, {"stage": name, "sample_count": 0, "avg_hours": None})
            for name in ("Draft", "Applied", "Screening", "Interview")
        ],
    }
