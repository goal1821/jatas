from alembic import op

revision = "0002_query_indexes"
down_revision = "0001_core_schema"


def upgrade():
    op.execute(
        "CREATE INDEX ix_app_candidate_created ON applications (candidate_id, created_at DESC, id DESC)"
    )
    op.execute(
        "CREATE INDEX ix_app_candidate_status_created ON applications (candidate_id, status, created_at DESC, id DESC)"
    )
    op.execute(
        "CREATE INDEX ix_app_candidate_applied ON applications (candidate_id, applied_at) WHERE applied_at IS NOT NULL"
    )


def downgrade():
    for name in (
        "ix_app_candidate_applied",
        "ix_app_candidate_status_created",
        "ix_app_candidate_created",
    ):
        op.execute(f"DROP INDEX {name}")
