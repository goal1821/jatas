import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session
from app.config import settings
from app.db import get_session
from app.main import app
from scripts.manage_database import migrate


@pytest.fixture(scope="session")
def test_engine():
    url = settings().test_database_url
    if make_url(url).database != "jatas_test":
        raise RuntimeError("Tests require a dedicated jatas_test database")
    migrate(url)
    engine = create_engine(url, pool_size=5)
    yield engine
    engine.dispose()


@pytest.fixture(autouse=True)
def clean_database(test_engine):
    with test_engine.begin() as connection:
        connection.execute(
            text(
                "TRUNCATE companies, candidates, job_listings, applications, application_status_history, interviews, offers, dataset_metadata RESTART IDENTITY CASCADE"
            )
        )


@pytest.fixture
def client(test_engine):
    def session_override():
        with Session(test_engine, expire_on_commit=False) as session:
            yield session

    app.dependency_overrides[get_session] = session_override
    with TestClient(app, raise_server_exceptions=False) as client:
        yield client
    app.dependency_overrides.clear()


@pytest.fixture
def application(client):
    candidate = client.post(
        "/api/v1/candidates",
        json={"full_name": "Test Candidate", "email": "TEST@example.com"},
    ).json()
    company = client.post("/api/v1/companies", json={"name": "Test Company"}).json()
    job = client.post(
        "/api/v1/jobs",
        json={
            "company_id": company["id"],
            "title": "Engineer",
            "employment_type": "FullTime",
        },
    ).json()
    response = client.post(
        "/api/v1/applications",
        json={"candidate_id": candidate["id"], "job_id": job["id"]},
    )
    assert response.status_code == 201, response.text
    return response.json()
