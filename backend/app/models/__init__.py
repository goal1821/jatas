from datetime import date, datetime
from decimal import Decimal
from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


STATUSES = (
    "Draft",
    "Applied",
    "Screening",
    "Interview",
    "Offer",
    "Rejected",
    "Withdrawn",
)
TRANSITIONS = {
    "Draft": ("Applied", "Withdrawn"),
    "Applied": ("Screening", "Interview", "Offer", "Rejected", "Withdrawn"),
    "Screening": ("Interview", "Offer", "Rejected", "Withdrawn"),
    "Interview": ("Offer", "Rejected", "Withdrawn"),
    "Offer": (),
    "Rejected": (),
    "Withdrawn": (),
}
STATUS_SQL = (
    "('Draft','Applied','Screening','Interview','Offer','Rejected','Withdrawn')"
)


class Base(DeclarativeBase):
    pass


class Record:
    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        CheckConstraint("updated_at >= created_at"),
        server_default=func.now(),
    )
    version: Mapped[int] = mapped_column(
        Integer, CheckConstraint("version >= 1"), default=1, server_default="1"
    )


class Company(Record, Base):
    __tablename__ = "companies"
    name: Mapped[str] = mapped_column(
        String(200), CheckConstraint("length(trim(name)) > 0")
    )
    industry: Mapped[str | None] = mapped_column(String(100))
    website: Mapped[str | None] = mapped_column(String(2048))
    location: Mapped[str | None] = mapped_column(String(200))


class Candidate(Record, Base):
    __tablename__ = "candidates"
    full_name: Mapped[str] = mapped_column(
        String(100), CheckConstraint("length(trim(full_name)) > 0")
    )
    email: Mapped[str] = mapped_column(
        String(254), CheckConstraint("email = lower(trim(email))"), unique=True
    )
    undergraduate_major: Mapped[str | None] = mapped_column(String(200))


class Job(Record, Base):
    __tablename__ = "job_listings"
    company_id: Mapped[int] = mapped_column(
        ForeignKey("companies.id", ondelete="RESTRICT"), index=True
    )
    title: Mapped[str] = mapped_column(
        String(200), CheckConstraint("length(trim(title)) > 0")
    )
    location: Mapped[str | None] = mapped_column(String(200))
    employment_type: Mapped[str] = mapped_column(
        String(20),
        CheckConstraint(
            "employment_type IN ('FullTime','PartTime','Internship','Contract')"
        ),
    )
    source_url: Mapped[str | None] = mapped_column(String(2048))
    description: Mapped[str] = mapped_column(Text, default="", server_default="")
    deadline: Mapped[date | None] = mapped_column(Date)


class Application(Record, Base):
    __tablename__ = "applications"
    __table_args__ = (
        UniqueConstraint("candidate_id", "job_id", name="uq_application_candidate_job"),
        CheckConstraint(f"status IN {STATUS_SQL}", name="ck_application_status"),
        CheckConstraint("applied_at IS NULL OR applied_at >= created_at"),
        CheckConstraint("status <> 'Draft' OR applied_at IS NULL"),
        CheckConstraint("status IN ('Draft','Withdrawn') OR applied_at IS NOT NULL"),
    )
    candidate_id: Mapped[int] = mapped_column(
        ForeignKey("candidates.id", ondelete="RESTRICT")
    )
    job_id: Mapped[int] = mapped_column(
        ForeignKey("job_listings.id", ondelete="RESTRICT"), index=True
    )
    status: Mapped[str] = mapped_column(
        String(16), default="Draft", server_default="Draft"
    )
    source: Mapped[str | None] = mapped_column(String(80))
    notes: Mapped[str] = mapped_column(Text, default="", server_default="")
    applied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class History(Base):
    __tablename__ = "application_status_history"
    __table_args__ = (
        UniqueConstraint("application_id", "sequence_no", name="uq_history_sequence"),
        CheckConstraint("sequence_no >= 1"),
        CheckConstraint(f"to_status IN {STATUS_SQL}"),
        CheckConstraint(f"from_status IS NULL OR from_status IN {STATUS_SQL}"),
        CheckConstraint(
            "(sequence_no = 1 AND from_status IS NULL AND to_status = 'Draft') OR (sequence_no > 1 AND from_status IS NOT NULL AND from_status <> to_status)"
        ),
    )
    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    application_id: Mapped[int] = mapped_column(
        ForeignKey("applications.id", ondelete="CASCADE")
    )
    sequence_no: Mapped[int] = mapped_column(Integer)
    from_status: Mapped[str | None] = mapped_column(String(16))
    to_status: Mapped[str] = mapped_column(String(16))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Interview(Record, Base):
    __tablename__ = "interviews"
    __table_args__ = (
        UniqueConstraint("application_id", "round_no", name="uq_interview_round"),
    )
    application_id: Mapped[int] = mapped_column(
        ForeignKey("applications.id", ondelete="CASCADE")
    )
    round_no: Mapped[int] = mapped_column(
        SmallInteger, CheckConstraint("round_no BETWEEN 1 AND 100")
    )
    interview_type: Mapped[str] = mapped_column(
        String(16),
        CheckConstraint("interview_type IN ('Phone','Video','Onsite','Other')"),
    )
    scheduled_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    location: Mapped[str | None] = mapped_column(String(500))
    outcome: Mapped[str] = mapped_column(
        String(16),
        CheckConstraint("outcome IN ('Pending','Passed','Failed','Cancelled')"),
        default="Pending",
        server_default="Pending",
    )
    notes: Mapped[str] = mapped_column(Text, default="", server_default="")


class Offer(Record, Base):
    __tablename__ = "offers"
    __table_args__ = (
        CheckConstraint("decision IN ('Pending','Accepted','Declined','Expired')"),
        CheckConstraint(
            "(decision = 'Pending' AND decided_at IS NULL) OR (decision <> 'Pending' AND decided_at IS NOT NULL)"
        ),
        CheckConstraint("decided_at IS NULL OR decided_at >= received_at"),
        CheckConstraint(
            "expires_on IS NULL OR expires_on >= (received_at AT TIME ZONE 'Asia/Hong_Kong')::date"
        ),
    )
    application_id: Mapped[int] = mapped_column(
        ForeignKey("applications.id", ondelete="CASCADE"), unique=True
    )
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    amount: Mapped[Decimal | None] = mapped_column(
        Numeric(14, 2), CheckConstraint("amount >= 0")
    )
    currency: Mapped[str] = mapped_column(
        String(3),
        CheckConstraint("currency ~ '^[A-Z]{3}$'"),
        default="HKD",
        server_default="HKD",
    )
    pay_period: Mapped[str] = mapped_column(
        String(8), CheckConstraint("pay_period IN ('Monthly','Annual')")
    )
    expires_on: Mapped[date | None] = mapped_column(Date)
    decision: Mapped[str] = mapped_column(
        String(8), default="Pending", server_default="Pending"
    )
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notes: Mapped[str] = mapped_column(Text, default="", server_default="")


class DatasetMetadata(Base):
    __tablename__ = "dataset_metadata"
    singleton_id: Mapped[int] = mapped_column(
        SmallInteger, CheckConstraint("singleton_id=1"), primary_key=True, default=1
    )
    dataset_id: Mapped[str] = mapped_column(String(64))
    profile: Mapped[str] = mapped_column(
        String(16), CheckConstraint("profile IN ('golden','demo','benchmark')")
    )
    parameters: Mapped[dict] = mapped_column(JSONB)
    generator_version: Mapped[str] = mapped_column(String(64))
    table_counts: Mapped[dict] = mapped_column(JSONB)
    data_checksum: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


RESOURCES = {
    "candidates": Candidate,
    "companies": Company,
    "jobs": Job,
    "applications": Application,
    "interviews": Interview,
    "offers": Offer,
}

Index(
    "ix_app_candidate_created",
    Application.candidate_id,
    Application.created_at.desc(),
    Application.id.desc(),
)
Index(
    "ix_app_candidate_status_created",
    Application.candidate_id,
    Application.status,
    Application.created_at.desc(),
    Application.id.desc(),
)
Index(
    "ix_app_candidate_applied",
    Application.candidate_id,
    Application.applied_at,
    postgresql_where=Application.applied_at.is_not(None),
)
