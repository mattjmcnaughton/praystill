"""reminders: push devices, reminder sends, and each person's times and zone

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-29 16:00:00

Expand only: new tables and a defaulted and a nullable column, so the release
still running between migrate and deploy reads and writes none of it.

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply this revision."""
    op.add_column(
        "app_user",
        sa.Column(
            "reminder_times",
            postgresql.ARRAY(sa.Time()),
            server_default="{}",
            nullable=False,
        ),
    )
    op.add_column(
        "app_user", sa.Column("time_zone", sa.String(length=64), nullable=True)
    )
    op.create_table(
        "push_device",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("endpoint", sa.Text(), nullable=False),
        sa.Column("p256dh", sa.Text(), nullable=False),
        sa.Column("auth", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "last_seen_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["app_user.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("endpoint"),
    )
    op.create_index(
        op.f("ix_push_device_user_id"), "push_device", ["user_id"], unique=False
    )
    op.create_table(
        "reminder_send",
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("local_date", sa.Date(), nullable=False),
        sa.Column("at", sa.Time(), nullable=False),
        sa.Column(
            "sent_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("outcome", sa.String(length=16), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["app_user.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "local_date", "at"),
    )


def downgrade() -> None:
    """Revert this revision."""
    op.drop_table("reminder_send")
    op.drop_index(op.f("ix_push_device_user_id"), table_name="push_device")
    op.drop_table("push_device")
    op.drop_column("app_user", "time_zone")
    op.drop_column("app_user", "reminder_times")
