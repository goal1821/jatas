from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import pytest
from sqlalchemy import func, select, text
from app.errors import DomainError
from app.models import History, TRANSITIONS
from app.services import records
from scripts.seed import seed
from scripts.validate_data import validate


def change(client, application, target):
    return client.post(
        f"/api/v1/applications/{application['id']}/status-transitions",
        json={"target_status": target, "expected_version": application["version"]},
    )


def reach(client, application, status):
    path = {
        "Draft": [],
        "Applied": ["Applied"],
        "Screening": ["Applied", "Screening"],
        "Interview": ["Applied", "Interview"],
        "Offer": ["Applied", "Offer"],
        "Rejected": ["Applied", "Rejected"],
        "Withdrawn": ["Withdrawn"],
    }[status]
    for target in path:
        response = change(client, application, target)
        assert response.status_code == 200, response.text
        application = response.json()
    return application


def test_creation_duplicates_and_email(client, application):
    assert application["status"] == "Draft"
    assert application["version"] == 1 and application["history_count"] == 1
    candidate = client.get(f"/api/v1/candidates/{application['candidate_id']}").json()
    assert candidate["email"] == "test@example.com"
    response = client.post(
        "/api/v1/applications",
        json={
            "candidate_id": application["candidate_id"],
            "job_id": application["job_id"],
        },
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "DUPLICATE_RESOURCE"


@pytest.mark.parametrize(
    "source,target",
    [(source, target) for source, targets in TRANSITIONS.items() for target in targets],
)
def test_all_allowed_transitions(client, application, source, target, test_engine):
    current = reach(client, application, source)
    response = change(client, current, target)
    assert response.status_code == 200, response.text
    assert response.json()["status"] == target
    assert response.json()["version"] == current["version"] + 1
    with test_engine.connect() as connection:
        validate(connection)


@pytest.mark.parametrize(
    "source,target",
    [
        (source, target)
        for source in TRANSITIONS
        for target in TRANSITIONS
        if source != target and target not in TRANSITIONS[source]
    ],
)
def test_all_forbidden_transitions(client, application, source, target):
    current = reach(client, application, source)
    assert change(client, current, target).status_code == 409
    result = client.get(f"/api/v1/applications/{application['id']}").json()
    assert result["status"] == source and result["version"] == current["version"]


def test_idempotent_state_and_stale_patch(client, application):
    applied = change(client, application, "Applied").json()
    repeated = change(client, application, "Applied")
    assert repeated.status_code == 200
    assert repeated.json()["version"] == applied["version"]
    assert repeated.json()["history_count"] == 2
    response = client.patch(
        f"/api/v1/applications/{application['id']}",
        json={"notes": "stale", "expected_version": 1},
    )
    assert response.status_code == 409


def test_transaction_rollback(client, application, monkeypatch):
    original = records.transition

    def fail_after_event(session, record, target):
        original(session, record, target)
        session.flush()
        raise DomainError("INJECTED_FAILURE", "Injected failure", 500)

    monkeypatch.setattr(records, "transition", fail_after_event)
    assert change(client, application, "Applied").status_code == 500
    current = client.get(f"/api/v1/applications/{application['id']}").json()
    assert (
        current["status"] == "Draft"
        and current["history_count"] == 1
        and current["version"] == 1
    )


def test_concurrent_status_updates(client, application, test_engine):
    applied = change(client, application, "Applied").json()
    with ThreadPoolExecutor(max_workers=2) as executor:
        responses = list(
            executor.map(
                lambda target: change(client, applied, target),
                ("Interview", "Rejected"),
            )
        )
    assert sorted(response.status_code for response in responses) == [200, 409]
    with test_engine.connect() as connection:
        validate(connection)
        assert connection.scalar(select(func.count()).select_from(History)) == 3


def test_interview_offer_crud_and_cascade(client, application):
    applied = reach(client, application, "Applied")
    path = f"/api/v1/applications/{application['id']}/interviews"
    payload = {
        "round_no": 1,
        "interview_type": "Video",
        "scheduled_at": "2027-01-01T00:00:00Z",
        "expected_application_version": applied["version"],
    }
    interview = client.post(path, json=payload)
    assert interview.status_code == 201, interview.text
    interview = interview.json()
    assert interview["application_version"] == 3
    duplicate = client.post(path, json=payload | {"expected_application_version": 3})
    assert duplicate.status_code == 409
    current = client.get(f"/api/v1/applications/{application['id']}").json()
    assert current["version"] == 3 and current["history_count"] == 3
    offer = client.post(
        "/api/v1/offers",
        json={
            "application_id": application["id"],
            "received_at": datetime.now(timezone.utc).isoformat(),
            "pay_period": "Monthly",
            "amount": "25000.00",
            "expected_application_version": current["version"],
        },
    )
    assert offer.status_code == 201, offer.text
    offer = offer.json()
    assert offer["application_version"] == 4
    assert (
        client.patch(
            f"{path}/{interview['id']}",
            json={
                "notes": "Updated",
                "expected_version": 1,
                "expected_application_version": 4,
            },
        ).status_code
        == 200
    )
    assert (
        client.delete(
            f"/api/v1/offers/{offer['id']}?expected_version=1&expected_application_version=5"
        ).status_code
        == 204
    )
    current = client.get(f"/api/v1/applications/{application['id']}").json()
    assert current["status"] == "Offer" and current["history_count"] == 4
    assert (
        client.delete(
            f"/api/v1/candidates/{application['candidate_id']}?expected_version=1"
        ).status_code
        == 409
    )
    assert (
        client.delete(
            f"/api/v1/jobs/{application['job_id']}?expected_version=1"
        ).status_code
        == 409
    )
    assert (
        client.delete(
            f"/api/v1/companies/{application['company']['id']}?expected_version=1"
        ).status_code
        == 409
    )
    assert (
        client.delete(
            f"/api/v1/applications/{application['id']}?expected_version=6"
        ).status_code
        == 204
    )
    assert client.get(path).status_code == 404


def test_golden_metrics_and_empty(client, test_engine):
    with test_engine.begin() as connection:
        seed(connection, "golden")
    response = client.get(
        "/api/v1/analytics/dashboard?candidate_id=1&trend_start=2026-01-01&trend_end=2026-01-03&created_from=2026-01-01&created_to=2026-01-01"
    )
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["summary"] == {
        "total_applications": 8,
        "submitted_count": 7,
        "interviewed_count": 3,
        "offered_count": 2,
        "interviewed_and_offered_count": 1,
    }
    assert [item["count"] for item in result["status_distribution"]] == [
        1,
        1,
        1,
        1,
        2,
        1,
        1,
    ]
    assert [item["sample_count"] for item in result["stage_durations"]] == [7, 6, 2, 2]
    assert all(item["avg_hours"] == 24 for item in result["stage_durations"])
    assert result["rates"]["interview_to_offer_rate"]["value"] == 0.333333
    assert [item["count"] for item in result["submission_trend"]] == [0, 7, 0]
    empty = client.get(
        "/api/v1/analytics/dashboard?candidate_id=999&trend_start=2026-01-01&trend_end=2026-01-03"
    ).json()
    assert empty["summary"]["total_applications"] == 0
    assert empty["rates"]["interview_rate"]["value"] is None


def test_validation_pagination_and_literal_search(client, application):
    assert (
        client.patch(
            f"/api/v1/applications/{application['id']}",
            json={"notes": None, "expected_version": 1},
        ).status_code
        == 422
    )
    assert (
        client.patch(
            f"/api/v1/applications/{application['id']}",
            json={"status": "Offer", "expected_version": 1},
        ).status_code
        == 422
    )
    assert client.get("/api/v1/applications").status_code == 422
    assert client.get("/api/v1/jobs?page_size=101").status_code == 422
    assert client.get("/api/v1/companies?q=%25").json()["total"] == 0
    result = client.get(
        f"/api/v1/applications?candidate_id={application['candidate_id']}&page=20"
    ).json()
    assert result["total"] == 1 and result["items"] == []
    assert client.get("/api/v1/jobs/9223372036854775808").status_code == 422
    assert (
        client.post(
            "/api/v1/companies",
            json={"name": "Unsafe", "website": "javascript:alert(1)"},
        ).status_code
        == 422
    )


def test_seed_retry_and_hong_kong_boundary(client, test_engine):
    with test_engine.begin() as connection:
        first = seed(connection, "golden")
    with test_engine.begin() as connection:
        second = seed(connection, "golden")
        assert second["dataset_id"] == first["dataset_id"]
        connection.execute(
            text(
                "UPDATE application_status_history SET occurred_at='2026-01-01T16:00:00Z' WHERE application_id=2 AND sequence_no=2"
            )
        )
        connection.execute(
            text("UPDATE applications SET applied_at='2026-01-01T16:00:00Z' WHERE id=2")
        )
    result = client.get(
        "/api/v1/analytics/dashboard?candidate_id=1&trend_start=2026-01-01&trend_end=2026-01-02"
    ).json()
    assert [point["count"] for point in result["submission_trend"]] == [0, 7]
