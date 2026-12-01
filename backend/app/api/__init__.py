from typing import Annotated
from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import select, text
from sqlalchemy.orm import Session
from app.db import get_session
from app.errors import DomainError
from app.models import Application, DatasetMetadata, History, Interview, RESOURCES
from app import schemas as s
from app.services import records
from app.services.analytics import dashboard


router = APIRouter(prefix="/api/v1")
DB = Annotated[Session, Depends(get_session)]
QueryParams = Annotated[s.ListQuery, Query()]


def read_snapshot(session):
    session.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))


def resource_router(resource, create_schema, patch_schema, read_schema):
    group = APIRouter(prefix=f"/{resource}", tags=[resource])

    @group.get("", response_model=s.Page[read_schema], operation_id=f"list_{resource}")
    def list_endpoint(params: QueryParams, session: DB):
        with session.begin():
            read_snapshot(session)
            return records.list_records(session, resource, params)

    @group.post(
        "",
        response_model=read_schema,
        status_code=201,
        operation_id=f"create_{resource}",
    )
    def create_endpoint(payload: create_schema, response: Response, session: DB):
        with session.begin():
            record = records.create_record(session, resource, payload)
            data = records.serialize(session, resource, [record])[0]
        response.headers["Location"] = f"/api/v1/{resource}/{record.id}"
        return data

    @group.get(
        "/{record_id}", response_model=read_schema, operation_id=f"get_{resource}"
    )
    def get_endpoint(record_id: s.ID, session: DB):
        with session.begin():
            read_snapshot(session)
            record = records.get_record(session, RESOURCES[resource], int(record_id))
            return records.serialize(session, resource, [record])[0]

    @group.patch(
        "/{record_id}", response_model=read_schema, operation_id=f"patch_{resource}"
    )
    def patch_endpoint(record_id: s.ID, payload: patch_schema, session: DB):
        with session.begin():
            record = records.patch_record(session, resource, int(record_id), payload)
            return records.serialize(session, resource, [record])[0]

    @group.delete("/{record_id}", status_code=204, operation_id=f"delete_{resource}")
    def delete_endpoint(
        record_id: s.ID,
        session: DB,
        expected_version: s.Version,
        expected_application_version: s.Version | None = None,
    ):
        with session.begin():
            records.delete_record(
                session,
                resource,
                int(record_id),
                expected_version,
                expected_application_version,
            )
        return Response(status_code=204)

    return group


for name, create, patch, read in (
    ("candidates", s.CandidateData, s.CandidatePatch, s.CandidateRead),
    ("companies", s.CompanyData, s.CompanyPatch, s.CompanyRead),
    ("jobs", s.JobData, s.JobPatch, s.JobRead),
    ("applications", s.ApplicationData, s.ApplicationPatch, s.ApplicationRead),
    ("offers", s.OfferCreate, s.OfferPatch, s.OfferRead),
):
    router.include_router(resource_router(name, create, patch, read))


@router.post(
    "/applications/{record_id}/status-transitions",
    response_model=s.ApplicationRead,
    tags=["applications"],
)
def change_status(record_id: s.ID, payload: s.Transition, session: DB):
    with session.begin():
        record = records.get_record(session, Application, int(record_id), lock=True)
        if record.status != payload.target_status:
            records.check_version(record, payload.expected_version)
            records.transition(session, record, payload.target_status)
            records.touch(record, records.now(session))
            session.flush()
        return records.serialize(session, "applications", [record])[0]


@router.get(
    "/applications/{record_id}/status-history",
    response_model=list[s.HistoryRead],
    tags=["applications"],
)
def get_history(record_id: s.ID, session: DB):
    with session.begin():
        records.get_record(session, Application, int(record_id))
        return session.scalars(
            select(History)
            .where(History.application_id == int(record_id))
            .order_by(History.sequence_no)
        ).all()


@router.get(
    "/applications/{application_id}/interviews",
    response_model=s.Page[s.InterviewRead],
    tags=["interviews"],
)
def list_interviews(application_id: s.ID, params: QueryParams, session: DB):
    with session.begin():
        read_snapshot(session)
        return records.list_records(session, "interviews", params, int(application_id))


@router.post(
    "/applications/{application_id}/interviews",
    response_model=s.InterviewRead,
    status_code=201,
    tags=["interviews"],
)
def create_interview(
    application_id: s.ID, payload: s.InterviewCreate, response: Response, session: DB
):
    with session.begin():
        record = records.create_record(
            session, "interviews", payload, int(application_id)
        )
        result = records.serialize(session, "interviews", [record])[0]
    response.headers["Location"] = (
        f"/api/v1/applications/{application_id}/interviews/{record.id}"
    )
    return result


@router.get(
    "/applications/{application_id}/interviews/{record_id}",
    response_model=s.InterviewRead,
    tags=["interviews"],
)
def get_interview(application_id: s.ID, record_id: s.ID, session: DB):
    with session.begin():
        record = records.get_record(session, Interview, int(record_id))
        if record.application_id != int(application_id):
            raise DomainError("RESOURCE_NOT_FOUND", "记录不属于该申请", 404)
        return records.serialize(session, "interviews", [record])[0]


@router.patch(
    "/applications/{application_id}/interviews/{record_id}",
    response_model=s.InterviewRead,
    tags=["interviews"],
)
def patch_interview(
    application_id: s.ID, record_id: s.ID, payload: s.InterviewPatch, session: DB
):
    with session.begin():
        record = records.patch_record(
            session, "interviews", int(record_id), payload, int(application_id)
        )
        return records.serialize(session, "interviews", [record])[0]


@router.delete(
    "/applications/{application_id}/interviews/{record_id}",
    status_code=204,
    tags=["interviews"],
)
def delete_interview(
    application_id: s.ID,
    record_id: s.ID,
    session: DB,
    expected_version: s.Version,
    expected_application_version: s.Version,
):
    with session.begin():
        records.delete_record(
            session,
            "interviews",
            int(record_id),
            expected_version,
            expected_application_version,
            int(application_id),
        )
    return Response(status_code=204)


@router.get("/analytics/dashboard", response_model=s.Dashboard, tags=["analytics"])
def get_dashboard(params: Annotated[s.DashboardQuery, Query()], session: DB):
    with session.begin():
        read_snapshot(session)
        return dashboard(session, params)


@router.get("/health/live", tags=["health"])
def live():
    return {"status": "alive"}


@router.get("/health/ready", tags=["health"])
def ready(session: DB):
    with session.begin():
        revision = session.scalar(text("SELECT version_num FROM alembic_version"))
        if revision != "0002_query_indexes":
            raise DomainError("DATABASE_UNAVAILABLE", "数据库迁移尚未就绪", 503)
        metadata = session.get(DatasetMetadata, 1)
        return {
            "status": "ready",
            "database": session.scalar(text("SELECT current_database()")),
            "schema_revision": revision,
            "dataset_id": metadata.dataset_id if metadata else None,
        }
