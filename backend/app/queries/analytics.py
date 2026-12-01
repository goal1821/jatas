from datetime import datetime, time, timedelta
from sqlalchemy import text
from app.services.records import HK


def analysis_queries(
    candidate_id, company_id, created_from, created_to, trend_start, trend_end, as_of
):
    predicates = ["a.created_at <= :as_of"]
    parameters = {
        "as_of": as_of,
        "trend_start": trend_start,
        "trend_end": trend_end,
        "trend_start_utc": datetime.combine(trend_start, time.min, HK),
        "trend_end_utc": datetime.combine(trend_end + timedelta(days=1), time.min, HK),
    }
    for name, value, predicate in (
        (
            "candidate_id",
            int(candidate_id) if candidate_id else None,
            "a.candidate_id = :candidate_id",
        ),
        (
            "company_id",
            int(company_id) if company_id else None,
            "j.company_id = :company_id",
        ),
        (
            "start_utc",
            datetime.combine(created_from, time.min, HK) if created_from else None,
            "a.created_at >= :start_utc",
        ),
        (
            "end_utc",
            datetime.combine(created_to + timedelta(days=1), time.min, HK)
            if created_to
            else None,
            "a.created_at < :end_utc",
        ),
    ):
        if value is not None:
            predicates.append(predicate)
            parameters[name] = value
    cohort = (
        """WITH cohort AS (
        SELECT a.id, a.status, a.applied_at
        FROM applications a JOIN job_listings j ON j.id = a.job_id
        WHERE """
        + " AND ".join(predicates)
        + ") "
    )
    queries = {
        "summary": cohort
        + """, flags AS (
            SELECT c.id,
                bool_or(h.to_status = 'Applied') AS submitted,
                bool_or(h.to_status = 'Interview') AS interviewed,
                bool_or(h.to_status = 'Offer') AS offered
            FROM cohort c JOIN application_status_history h ON h.application_id = c.id
            WHERE h.occurred_at <= :as_of GROUP BY c.id
        ) SELECT count(*) AS total_applications,
            count(*) FILTER (WHERE submitted) AS submitted_count,
            count(*) FILTER (WHERE interviewed) AS interviewed_count,
            count(*) FILTER (WHERE offered) AS offered_count,
            count(*) FILTER (WHERE interviewed AND offered) AS interviewed_and_offered_count
        FROM flags""",
        "status_distribution": cohort
        + "SELECT status, count(*) AS count FROM cohort GROUP BY status",
        "stage_reach": cohort
        + """SELECT h.to_status AS stage, count(DISTINCT c.id) AS count
            FROM cohort c JOIN application_status_history h ON h.application_id = c.id
            WHERE h.occurred_at <= :as_of AND h.to_status IN ('Applied','Screening','Interview','Offer')
            GROUP BY h.to_status""",
        "submission_trend": cohort
        + """, days AS (
            SELECT CAST(:trend_start AS date) + n AS day
            FROM generate_series(0, CAST(:trend_end AS date) - CAST(:trend_start AS date)) AS series(n)
        ), daily AS (
            SELECT (applied_at AT TIME ZONE 'Asia/Hong_Kong')::date AS day, count(*) AS count
            FROM cohort WHERE applied_at >= :trend_start_utc AND applied_at < :trend_end_utc
                AND applied_at <= :as_of GROUP BY 1
        ) SELECT days.day AS date, COALESCE(daily.count, 0) AS count
            FROM days LEFT JOIN daily USING (day) ORDER BY days.day""",
        "stage_durations": cohort
        + """, ordered AS (
            SELECT h.to_status AS stage, h.occurred_at,
                lead(h.occurred_at) OVER (PARTITION BY h.application_id ORDER BY h.sequence_no) AS next_at
            FROM cohort c JOIN application_status_history h ON h.application_id = c.id
            WHERE h.occurred_at <= :as_of
        ) SELECT stage, count(*) AS sample_count,
            avg(extract(epoch FROM (next_at - occurred_at)) / 3600.0) AS avg_hours
            FROM ordered WHERE next_at IS NOT NULL AND stage IN ('Draft','Applied','Screening','Interview')
            GROUP BY stage""",
    }
    return {name: text(sql) for name, sql in queries.items()}, parameters
