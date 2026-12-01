from pathlib import Path
from alembic import op

revision = "0001_core_schema"
down_revision = None


def upgrade():
    sql = Path(__file__).with_suffix(".sql").read_text()
    op.get_bind().exec_driver_sql(sql)


def downgrade():
    for table in (
        "dataset_metadata",
        "offers",
        "interviews",
        "application_status_history",
        "applications",
        "job_listings",
        "candidates",
        "companies",
    ):
        op.execute(f"DROP TABLE {table}")
