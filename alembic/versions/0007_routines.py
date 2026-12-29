"""routines: practices prayed one after another, and everyone's three starters

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-29 22:40:00

Expand only: a new table, so the release still running between migrate and
deploy reads and writes none of it. Everyone already signed in gets the three
starting routines; people who sign in later get them from the app.

"""

import json
from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# As services.routines.STARTERS had them when this revision was written.
STARTERS = [
    (
        "Morning",
        "morning",
        [
            {"practice": "lectio", "minutes": 10, "passage": "next"},
            {"practice": "memorize", "new": True},
        ],
    ),
    (
        "Midday",
        "midday",
        [
            {"practice": "read"},
            {"practice": "word", "minutes": 5, "word": "Jesus"},
        ],
    ),
    (
        "Night",
        "night",
        [
            {"practice": "examen", "pace": "guided", "stretches": True, "minutes": 10},
            {"practice": "word", "minutes": 10, "word": "peace"},
        ],
    ),
]


def upgrade() -> None:
    """Apply this revision."""
    op.create_table(
        "routine",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=40), nullable=False),
        sa.Column("part", sa.String(length=8), nullable=False),
        sa.Column("off", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("skipped_on", sa.Date(), nullable=True),
        sa.Column("done_on", sa.Date(), nullable=True),
        sa.Column("steps", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["app_user.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_routine_user_id"), "routine", ["user_id"], unique=False)
    for name, part, steps in STARTERS:
        op.execute(
            sa.text(
                "INSERT INTO routine (user_id, name, part, steps) "
                "SELECT id, :name, :part, CAST(:steps AS jsonb) "
                "FROM app_user ORDER BY id"
            ).bindparams(name=name, part=part, steps=json.dumps(steps))
        )


def downgrade() -> None:
    """Revert this revision."""
    op.drop_index(op.f("ix_routine_user_id"), table_name="routine")
    op.drop_table("routine")
