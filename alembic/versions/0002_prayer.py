"""prayer: scripture, recordings and prayers

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-28 00:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply this revision."""
    op.create_table(
        "bible_book",
        sa.Column("code", sa.String(length=3), nullable=False),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.Column("common_name", sa.String(length=64), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("chapters", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("code"),
        sa.UniqueConstraint("position"),
    )
    op.create_table(
        "bible_verse",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("book_code", sa.String(length=3), nullable=False),
        sa.Column("chapter", sa.Integer(), nullable=False),
        sa.Column("verse", sa.Integer(), nullable=False),
        sa.Column("lines", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.ForeignKeyConstraint(
            ["book_code"],
            ["bible_book.code"],
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("book_code", "chapter", "verse"),
    )
    op.create_table(
        "passage",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("book_code", sa.String(length=3), nullable=False),
        sa.Column("chapter", sa.Integer(), nullable=False),
        sa.Column("first_verse", sa.Integer(), nullable=False),
        sa.Column("last_verse", sa.Integer(), nullable=False),
        sa.Column("reference", sa.String(length=64), nullable=False),
        sa.Column("phrases", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["book_code"],
            ["bible_book.code"],
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("book_code", "chapter", "first_verse", "last_verse"),
    )
    op.create_table(
        "prayer_session",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("practice", sa.String(length=16), nullable=False),
        sa.Column("passage_id", sa.Integer(), nullable=True),
        sa.Column("word", sa.String(length=32), nullable=True),
        sa.Column("kept_phrase", sa.Text(), nullable=True),
        sa.Column("minutes", sa.Integer(), nullable=False),
        sa.Column("bell", sa.String(length=16), nullable=False),
        sa.Column("every", sa.Integer(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed", sa.Boolean(), nullable=False),
        sa.Column("request_key", sa.String(length=64), nullable=True),
        sa.ForeignKeyConstraint(
            ["passage_id"],
            ["passage.id"],
        ),
        sa.ForeignKeyConstraint(["user_id"], ["app_user.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("request_key"),
    )
    op.create_index(
        "ix_prayer_session_user_ended", "prayer_session", ["user_id", "ended_at"]
    )
    op.create_table(
        "recording",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("passage_id", sa.Integer(), nullable=False),
        sa.Column("voice", sa.String(length=16), nullable=False),
        sa.Column(
            "status", sa.String(length=16), server_default="recording", nullable=False
        ),
        sa.Column("model", sa.String(length=64), nullable=False),
        sa.Column("speaker", sa.String(length=64), nullable=False),
        sa.Column("tempo", sa.Float(), nullable=False),
        sa.Column("spoken_text", sa.Text(), nullable=False),
        sa.Column("file_name", sa.String(length=64), nullable=True),
        sa.Column("duration", sa.Float(), nullable=True),
        sa.Column(
            "phrase_times", postgresql.JSONB(astext_type=sa.Text()), nullable=True
        ),
        sa.Column("word_times", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("cost_usd", sa.Numeric(precision=10, scale=6), nullable=True),
        sa.Column("recorded_by", sa.Integer(), nullable=True),
        sa.Column(
            "started_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["passage_id"], ["passage.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["recorded_by"], ["app_user.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("passage_id", "voice"),
    )
    op.add_column(
        "app_user",
        sa.Column(
            "voice", sa.String(length=16), server_default="female", nullable=False
        ),
    )
    op.add_column(
        "app_user", sa.Column("model_key_ciphertext", sa.Text(), nullable=True)
    )
    op.add_column(
        "app_user", sa.Column("model_key_hint", sa.String(length=4), nullable=True)
    )


def downgrade() -> None:
    """Revert this revision."""
    op.drop_column("app_user", "model_key_hint")
    op.drop_column("app_user", "model_key_ciphertext")
    op.drop_column("app_user", "voice")
    op.drop_table("recording")
    op.drop_index("ix_prayer_session_user_ended", table_name="prayer_session")
    op.drop_table("prayer_session")
    op.drop_table("passage")
    op.drop_table("bible_verse")
    op.drop_table("bible_book")
