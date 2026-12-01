from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Generic, Literal, TypeVar, get_args
from urllib.parse import urlparse
from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    EmailStr,
    Field,
    create_model,
    field_validator,
    model_validator,
)


def validate_id(value: str) -> str:
    if int(value) > 9223372036854775807:
        raise ValueError("ID 超出数据库整数范围")
    return value


ID = Annotated[
    str,
    BeforeValidator(str),
    Field(pattern=r"^[1-9][0-9]*$"),
    AfterValidator(validate_id),
]
Status = Literal[
    "Draft", "Applied", "Screening", "Interview", "Offer", "Rejected", "Withdrawn"
]
Employment = Literal["FullTime", "PartTime", "Internship", "Contract"]
InterviewType = Literal["Phone", "Video", "Onsite", "Other"]
Outcome = Literal["Pending", "Passed", "Failed", "Cancelled"]
Decision = Literal["Pending", "Accepted", "Declined", "Expired"]
Version = Annotated[int, Field(ge=1)]
Notes = Annotated[str, Field(max_length=10000)]


def validate_url(value: str) -> str:
    parsed = urlparse(value)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("链接须使用完整的 http 或 https 地址")
    return value


URL = Annotated[str, Field(max_length=2048), AfterValidator(validate_url)]


class Schema(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, from_attributes=True
    )

    @field_validator("*", mode="before")
    @classmethod
    def normalize(cls, value, info):
        if isinstance(value, str):
            value = value.strip()
            annotation = cls.model_fields[info.field_name].annotation
            if not value and type(None) in get_args(annotation):
                return None
        return value


class CandidateData(Schema):
    full_name: str = Field(min_length=1, max_length=100)
    email: EmailStr = Field(max_length=254)
    undergraduate_major: str | None = Field(default=None, max_length=200)

    @field_validator("email", mode="before")
    @classmethod
    def lower_email(cls, value):
        return value.strip().lower() if isinstance(value, str) else value


class CompanyData(Schema):
    name: str = Field(min_length=1, max_length=200)
    industry: str | None = Field(default=None, max_length=100)
    website: URL | None = None
    location: str | None = Field(default=None, max_length=200)


class JobData(Schema):
    company_id: ID
    title: str = Field(min_length=1, max_length=200)
    location: str | None = Field(default=None, max_length=200)
    employment_type: Employment
    source_url: URL | None = None
    description: Notes = ""
    deadline: date | None = None


class ApplicationData(Schema):
    candidate_id: ID
    job_id: ID
    source: str | None = Field(default=None, max_length=80)
    notes: Notes = ""


class InterviewData(Schema):
    round_no: int = Field(ge=1, le=100)
    interview_type: InterviewType
    scheduled_at: AwareDatetime
    location: str | None = Field(default=None, max_length=500)
    outcome: Outcome = "Pending"
    notes: Notes = ""


class OfferData(Schema):
    received_at: AwareDatetime
    amount: Decimal | None = Field(default=None, ge=0, max_digits=14, decimal_places=2)
    currency: str = Field(default="HKD", pattern=r"^[A-Z]{3}$")
    pay_period: Literal["Monthly", "Annual"]
    expires_on: date | None = None
    decision: Decision = "Pending"
    decided_at: AwareDatetime | None = None
    notes: Notes = ""


class InterviewCreate(InterviewData):
    expected_application_version: Version


class OfferCreate(OfferData):
    application_id: ID
    expected_application_version: Version


class Patch(Schema):
    expected_version: Version

    @model_validator(mode="after")
    def validate_changes(self):
        changes = self.model_fields_set - {
            "expected_version",
            "expected_application_version",
        }
        if not changes:
            raise ValueError("至少提交一个业务字段")
        for name in changes:
            if getattr(self, name) is None and name in self.required_non_null:
                raise ValueError(f"{name} 不能为空")
        return self

    @property
    def required_non_null(self) -> set[str]:
        return set()


def patch_schema(name: str, data_schema: type[Schema], excluded=(), child=False):
    fields = {}
    non_null = set()
    for field_name, field in data_schema.model_fields.items():
        if field_name in excluded:
            continue
        annotation = field.annotation
        if type(None) not in get_args(annotation):
            non_null.add(field_name)
        fields[field_name] = (field.rebuild_annotation() | None, None)
    if child:
        fields["expected_application_version"] = (Version, ...)
    model = create_model(name, __base__=Patch, **fields)
    model.required_non_null = property(lambda self: non_null)
    return model


CandidatePatch = patch_schema("CandidatePatch", CandidateData)
CompanyPatch = patch_schema("CompanyPatch", CompanyData)
JobPatch = patch_schema("JobPatch", JobData)
ApplicationPatch = patch_schema(
    "ApplicationPatch", ApplicationData, ("candidate_id", "job_id")
)
InterviewPatch = patch_schema("InterviewPatch", InterviewData, child=True)
OfferPatch = patch_schema("OfferPatch", OfferData, child=True)


class RecordRead(Schema):
    id: ID
    created_at: datetime
    updated_at: datetime
    version: int


class Reference(Schema):
    id: ID
    name: str


class CandidateReference(Schema):
    id: ID
    full_name: str


class JobReference(Schema):
    id: ID
    title: str


class CandidateRead(CandidateData, RecordRead):
    application_count: int = 0


class CompanyRead(CompanyData, RecordRead):
    job_count: int = 0


class JobRead(JobData, RecordRead):
    company: Reference
    application_count: int = 0


class ApplicationRead(ApplicationData, RecordRead):
    status: Status
    applied_at: datetime | None
    candidate: CandidateReference
    job: JobReference
    company: Reference
    allowed_transitions: list[Status]
    interview_count: int
    has_offer_details: bool
    history_count: int


class InterviewRead(InterviewData, RecordRead):
    application_id: ID
    application_version: int


class OfferRead(OfferData, RecordRead):
    application_id: ID
    application_version: int


class HistoryRead(Schema):
    id: ID
    application_id: ID
    sequence_no: int
    from_status: Status | None
    to_status: Status
    occurred_at: datetime


T = TypeVar("T")


class Page(Schema, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


class Transition(Schema):
    target_status: Status
    expected_version: Version


class ListQuery(Schema):
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=20, ge=1, le=100)
    sort_by: Literal["created_at", "updated_at", "applied_at"] = "created_at"
    sort_order: Literal["asc", "desc"] = "desc"
    q: str = Field(default="", max_length=100)
    candidate_id: ID | None = None
    company_id: ID | None = None
    application_id: ID | None = None
    status: Status | None = None
    employment_type: Employment | None = None
    industry: str | None = None
    outcome: Outcome | None = None
    decision: Decision | None = None
    created_from: date | None = None
    created_to: date | None = None

    @model_validator(mode="after")
    def date_order(self):
        if (
            self.created_from
            and self.created_to
            and self.created_from > self.created_to
        ):
            raise ValueError("开始日期须早于或等于结束日期")
        return self


class DashboardQuery(Schema):
    candidate_id: ID
    company_id: ID | None = None
    created_from: date | None = None
    created_to: date | None = None
    trend_start: date
    trend_end: date

    @model_validator(mode="after")
    def valid_dates(self):
        if (
            self.created_from
            and self.created_to
            and self.created_from > self.created_to
        ):
            raise ValueError("创建日期开始日须早于结束日")
        if (
            self.trend_start > self.trend_end
            or (self.trend_end - self.trend_start).days >= 366
        ):
            raise ValueError("趋势日期范围须为 1 至 366 日")
        return self


class Rate(Schema):
    numerator: int
    denominator: int
    value: float | None


class StatusCount(Schema):
    status: Status
    count: int


class StageCount(Schema):
    stage: Status
    count: int


class TrendPoint(Schema):
    date: date
    count: int


class StageDuration(Schema):
    stage: Status
    sample_count: int
    avg_hours: float | None


class Dashboard(Schema):
    as_of: datetime
    timezone: str
    filters: DashboardQuery
    summary: dict[str, int]
    rates: dict[str, Rate]
    status_distribution: list[StatusCount]
    stage_reach: list[StageCount]
    submission_trend: list[TrendPoint]
    stage_durations: list[StageDuration]
