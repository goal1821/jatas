from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo
from sqlalchemy import func, inspect, or_, select
from sqlalchemy.orm import Session
from app.errors import DomainError
from app.models import (
    Application,
    Candidate,
    Company,
    History,
    Interview,
    Job,
    Offer,
    RESOURCES,
    TRANSITIONS,
)
from app.schemas import (
    ApplicationData,
    CandidateData,
    CompanyData,
    InterviewData,
    JobData,
    OfferData,
)


HK = ZoneInfo("Asia/Hong_Kong")
DATA_SCHEMAS = {
    "candidates": CandidateData,
    "companies": CompanyData,
    "jobs": JobData,
    "applications": ApplicationData,
    "interviews": InterviewData,
    "offers": OfferData,
}


def get_record(session: Session, model, record_id: int, lock=False):
    query = select(model).where(model.id == record_id)
    if lock:
        query = query.with_for_update()
    record = session.scalar(query)
    if record is None:
        raise DomainError("RESOURCE_NOT_FOUND", "记录不存在", 404)
    return record


def check_version(record, expected: int):
    if record.version != expected:
        raise DomainError(
            "VERSION_CONFLICT",
            "记录已更新，请刷新后检查最新内容",
            details={"current_version": record.version},
        )


def now(session: Session):
    return session.scalar(select(func.clock_timestamp()))


def touch(record, timestamp):
    record.updated_at = max(timestamp, record.updated_at)
    record.version += 1


def columns(record):
    return {
        column.key: getattr(record, column.key)
        for column in inspect(type(record)).columns
    }


def counts(session, model, field, ids):
    return dict(
        session.execute(
            select(field, func.count()).where(field.in_(ids)).group_by(field)
        ).all()
    )


def serialize(session: Session, resource: str, records: list):
    if not records:
        return []
    ids = [record.id for record in records]
    result = [columns(record) for record in records]
    if resource == "candidates":
        totals = counts(session, Application, Application.candidate_id, ids)
        for row in result:
            row["application_count"] = totals.get(row["id"], 0)
    if resource == "companies":
        totals = counts(session, Job, Job.company_id, ids)
        for row in result:
            row["job_count"] = totals.get(row["id"], 0)
    if resource in ("jobs", "applications"):
        jobs = (
            records
            if resource == "jobs"
            else session.scalars(
                select(Job).where(Job.id.in_({r.job_id for r in records}))
            ).all()
        )
        job_map = {job.id: job for job in jobs}
        companies = {
            r.id: r
            for r in session.scalars(
                select(Company).where(Company.id.in_({j.company_id for j in jobs}))
            ).all()
        }
        for row in result:
            job = job_map[row["id"] if resource == "jobs" else row["job_id"]]
            company = companies[job.company_id]
            row["company"] = {"id": str(company.id), "name": company.name}
        if resource == "jobs":
            totals = counts(session, Application, Application.job_id, ids)
            for row in result:
                row["application_count"] = totals.get(row["id"], 0)
        else:
            candidates = {
                r.id: r
                for r in session.scalars(
                    select(Candidate).where(
                        Candidate.id.in_({r.candidate_id for r in records})
                    )
                ).all()
            }
            interview_counts = counts(session, Interview, Interview.application_id, ids)
            history_counts = counts(session, History, History.application_id, ids)
            offers = set(
                session.scalars(
                    select(Offer.application_id).where(Offer.application_id.in_(ids))
                )
            )
            for row in result:
                candidate = candidates[row["candidate_id"]]
                job = job_map[row["job_id"]]
                row.update(
                    candidate={
                        "id": str(candidate.id),
                        "full_name": candidate.full_name,
                    },
                    job={"id": str(job.id), "title": job.title},
                    allowed_transitions=list(TRANSITIONS[row["status"]]),
                    interview_count=interview_counts.get(row["id"], 0),
                    history_count=history_counts.get(row["id"], 0),
                    has_offer_details=row["id"] in offers,
                )
    if resource in ("interviews", "offers"):
        versions = dict(
            session.execute(
                select(Application.id, Application.version).where(
                    Application.id.in_({r.application_id for r in records})
                )
            ).all()
        )
        for row in result:
            row["application_version"] = versions[row["application_id"]]
    return result


def literal_pattern(value: str):
    escaped = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def cohort_filters(
    query, candidate_id, company_id=None, created_from=None, created_to=None
):
    query = query.where(Application.candidate_id == int(candidate_id))
    if company_id:
        query = query.where(
            Application.job_id.in_(
                select(Job.id).where(Job.company_id == int(company_id))
            )
        )
    if created_from:
        query = query.where(
            Application.created_at >= datetime.combine(created_from, time.min, HK)
        )
    if created_to:
        query = query.where(
            Application.created_at
            < datetime.combine(created_to + timedelta(days=1), time.min, HK)
        )
    return query


def list_records(session, resource, params, parent_id=None):
    model = RESOURCES[resource]
    query = select(model)
    if resource == "applications":
        if not params.candidate_id:
            raise DomainError("VALIDATION_ERROR", "请选择候选人", 422)
        query = cohort_filters(
            query,
            params.candidate_id,
            params.company_id,
            params.created_from,
            params.created_to,
        )
        if params.status:
            query = query.where(Application.status == params.status)
        if params.q:
            pattern = literal_pattern(params.q)
            query = query.where(
                Application.job_id.in_(
                    select(Job.id)
                    .join(Company)
                    .where(
                        or_(
                            Job.title.ilike(pattern, escape="\\"),
                            Company.name.ilike(pattern, escape="\\"),
                        )
                    )
                )
            )
    elif resource == "offers":
        if not params.candidate_id:
            raise DomainError("VALIDATION_ERROR", "请选择候选人", 422)
        query = query.where(
            Offer.application_id.in_(
                select(Application.id).where(
                    Application.candidate_id == int(params.candidate_id)
                )
            )
        )
        if params.application_id:
            query = query.where(Offer.application_id == int(params.application_id))
        if params.decision:
            query = query.where(Offer.decision == params.decision)
    elif resource == "interviews":
        get_record(session, Application, parent_id)
        query = query.where(Interview.application_id == parent_id)
        if params.outcome:
            query = query.where(Interview.outcome == params.outcome)
    else:
        search_fields = {
            "candidates": (Candidate.full_name, Candidate.email),
            "companies": (Company.name,),
            "jobs": (Job.title,),
        }[resource]
        if params.q:
            query = query.where(
                or_(
                    *(
                        field.ilike(literal_pattern(params.q), escape="\\")
                        for field in search_fields
                    )
                )
            )
        if resource == "jobs" and params.company_id:
            query = query.where(Job.company_id == int(params.company_id))
        if resource == "jobs" and params.employment_type:
            query = query.where(Job.employment_type == params.employment_type)
        if resource == "companies" and params.industry:
            query = query.where(Company.industry == params.industry)
    total = session.scalar(select(func.count()).select_from(query.subquery()))
    if resource == "interviews":
        ordered = query.order_by(Interview.round_no, Interview.id)
    else:
        if params.sort_by == "applied_at" and resource != "applications":
            raise DomainError("VALIDATION_ERROR", "当前资源不支持该排序字段", 422)
        sort = getattr(model, params.sort_by)
        order = sort.asc() if params.sort_order == "asc" else sort.desc()
        ordered = query.order_by(order.nulls_last(), model.id.desc())
    records = session.scalars(
        ordered.offset((params.page - 1) * params.page_size).limit(params.page_size)
    ).all()
    return {
        "items": serialize(session, resource, records),
        "total": total,
        "page": params.page,
        "page_size": params.page_size,
    }


def transition(session, application, target):
    if target == application.status:
        return
    if target not in TRANSITIONS[application.status]:
        raise DomainError(
            "INVALID_TRANSITION", f"无法从 {application.status} 变更至 {target}"
        )
    last = session.scalar(
        select(History)
        .where(History.application_id == application.id)
        .order_by(History.sequence_no.desc())
        .limit(1)
    )
    timestamp = max(now(session), last.occurred_at)
    session.add(
        History(
            application_id=application.id,
            sequence_no=last.sequence_no + 1,
            from_status=application.status,
            to_status=target,
            occurred_at=timestamp,
        )
    )
    application.status = target
    if target == "Applied":
        application.applied_at = timestamp


def validate_offer(application, values, timestamp):
    received = values["received_at"]
    decided = values.get("decided_at")
    expiry = values.get("expires_on")
    decision = values.get("decision", "Pending")
    errors = []
    if (
        application.applied_at is None
        or not application.applied_at <= received <= timestamp
    ):
        errors.append("收到时间须在投递时间与当前时间之间")
    if expiry and expiry < received.astimezone(HK).date():
        errors.append("到期日期须在收到日期之后")
    if (decision == "Pending") != (decided is None):
        errors.append("待决定时请清空决定时间，其他决定须填写决定时间")
    if decided and not received <= decided <= timestamp:
        errors.append("决定时间须在收到时间与当前时间之间")
    if decision == "Expired" and (
        expiry is None or expiry >= timestamp.astimezone(HK).date()
    ):
        errors.append("已过期 Offer 须填写早于今日的到期日期")
    if errors:
        raise DomainError("VALIDATION_ERROR", "；".join(errors), 422)


def database_values(values):
    return {
        key: int(value) if key.endswith("_id") and value is not None else value
        for key, value in values.items()
    }


def create_record(session, resource, payload, parent_id=None):
    values = payload.model_dump()
    expected_parent = values.pop("expected_application_version", None)
    timestamp = now(session)
    if resource == "jobs":
        get_record(session, Company, int(values["company_id"]))
    if resource == "applications":
        get_record(session, Candidate, int(values["candidate_id"]))
        get_record(session, Job, int(values["job_id"]))
        values.update(status="Draft")
    if resource in ("interviews", "offers"):
        application_id = (
            parent_id if resource == "interviews" else int(values["application_id"])
        )
        application = get_record(session, Application, application_id, lock=True)
        check_version(application, expected_parent)
        valid = (
            ("Applied", "Screening", "Interview")
            if resource == "interviews"
            else ("Applied", "Screening", "Interview", "Offer")
        )
        if application.status not in valid:
            raise DomainError("INVALID_TRANSITION", "当前申请阶段无法新增此记录")
        if resource == "offers":
            validate_offer(application, values, now(session))
        values["application_id"] = application_id
        transition(
            session, application, "Interview" if resource == "interviews" else "Offer"
        )
        touch(application, now(session))
    record = RESOURCES[resource](
        **database_values(values), created_at=timestamp, updated_at=timestamp, version=1
    )
    session.add(record)
    session.flush()
    if resource == "applications":
        session.add(
            History(
                application_id=record.id,
                sequence_no=1,
                from_status=None,
                to_status="Draft",
                occurred_at=timestamp,
            )
        )
        session.flush()
    return record


def lock_for_write(
    session,
    resource,
    record_id,
    expected_version,
    expected_application_version=None,
    parent_id=None,
):
    application = None
    if resource in ("interviews", "offers"):
        child = get_record(session, RESOURCES[resource], record_id)
        if parent_id is not None and child.application_id != parent_id:
            raise DomainError("RESOURCE_NOT_FOUND", "记录不属于该申请", 404)
        application = get_record(session, Application, child.application_id, lock=True)
        check_version(application, expected_application_version)
    record = get_record(session, RESOURCES[resource], record_id, lock=True)
    check_version(record, expected_version)
    return record, application


def patch_record(session, resource, record_id, payload, parent_id=None):
    record, application = lock_for_write(
        session,
        resource,
        record_id,
        payload.expected_version,
        getattr(payload, "expected_application_version", None),
        parent_id,
    )
    changes = payload.model_dump(
        exclude_unset=True, exclude={"expected_version", "expected_application_version"}
    )
    schema = DATA_SCHEMAS[resource]
    current = {key: getattr(record, key) for key in schema.model_fields}
    validated = schema.model_validate(current | changes).model_dump()
    if resource == "jobs":
        get_record(session, Company, int(validated["company_id"]))
    timestamp = now(session)
    if resource == "offers":
        validate_offer(application, validated, timestamp)
    for key, value in database_values(validated).items():
        setattr(record, key, value)
    touch(record, timestamp)
    if application is not None:
        touch(application, timestamp)
    session.flush()
    return record


def delete_record(
    session,
    resource,
    record_id,
    expected_version,
    expected_application_version=None,
    parent_id=None,
):
    record, application = lock_for_write(
        session,
        resource,
        record_id,
        expected_version,
        expected_application_version,
        parent_id,
    )
    references = {
        "candidates": (Application, Application.candidate_id),
        "companies": (Job, Job.company_id),
        "jobs": (Application, Application.job_id),
    }
    if resource in references:
        model, foreign_key = references[resource]
        count = session.scalar(
            select(func.count()).select_from(model).where(foreign_key == record.id)
        )
        if count:
            raise DomainError(
                "RESOURCE_IN_USE",
                "请先处理关联记录",
                details={"resource": resource, "count": count},
            )
    if application is not None:
        touch(application, now(session))
    session.delete(record)
    session.flush()
