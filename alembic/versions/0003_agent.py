"""agent: conversations, API keys and scripture search

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-29 00:00:00

Expand only: new tables, defaulted columns, and a search column Postgres
keeps from each verse's lines

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply this revision."""
    op.create_table(
        "api_key",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.Column("key_digest", sa.String(length=64), nullable=False),
        sa.Column("hint", sa.String(length=4), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["app_user.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("key_digest"),
    )
    op.create_index(op.f("ix_api_key_user_id"), "api_key", ["user_id"], unique=False)
    op.create_table(
        "conversation",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("last_turn_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["app_user.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_conversation_user_last",
        "conversation",
        ["user_id", "last_turn_at"],
        unique=False,
    )
    op.create_table(
        "turn",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("conversation_id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("author", sa.String(length=16), nullable=False),
        sa.Column("reply_to", sa.UUID(), nullable=True),
        sa.Column("text", sa.Text(), server_default="", nullable=False),
        sa.Column(
            "status", sa.String(length=16), server_default="done", nullable=False
        ),
        sa.Column("messages", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "tool_calls",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default="[]",
            nullable=False,
        ),
        sa.Column(
            "started_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["conversation_id"], ["conversation.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["reply_to"], ["turn.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["app_user.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("reply_to"),
    )
    op.create_index(
        "ix_turn_conversation", "turn", ["conversation_id", "started_at"], unique=False
    )
    op.create_index(
        "ix_turn_one_running_reply",
        "turn",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("status = 'running'"),
    )
    op.add_column(
        "app_user",
        sa.Column(
            "agent_mode",
            sa.String(length=16),
            server_default="apply_directly",
            nullable=False,
        ),
    )
    op.add_column(
        "app_user",
        sa.Column(
            "external_agent_mode",
            sa.String(length=16),
            server_default="apply_directly",
            nullable=False,
        ),
    )
    op.add_column(
        "app_user",
        sa.Column(
            "agent_reads_prayers", sa.Boolean(), server_default="false", nullable=False
        ),
    )
    op.add_column(
        "app_user",
        sa.Column(
            "external_reads_prayers",
            sa.Boolean(),
            server_default="false",
            nullable=False,
        ),
    )
    op.add_column(
        "bible_verse",
        sa.Column(
            "search",
            postgresql.TSVECTOR(),
            sa.Computed(
                "jsonb_to_tsvector('english', lines, '[\"string\"]')", persisted=True
            ),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_bible_verse_search",
        "bible_verse",
        ["search"],
        unique=False,
        postgresql_using="gin",
    )


def downgrade() -> None:
    """Revert this revision."""
    op.drop_index(
        "ix_bible_verse_search", table_name="bible_verse", postgresql_using="gin"
    )
    op.drop_column("bible_verse", "search")
    op.drop_column("app_user", "external_reads_prayers")
    op.drop_column("app_user", "agent_reads_prayers")
    op.drop_column("app_user", "external_agent_mode")
    op.drop_column("app_user", "agent_mode")
    op.drop_index(
        "ix_turn_one_running_reply",
        table_name="turn",
        postgresql_where=sa.text("status = 'running'"),
    )
    op.drop_index("ix_turn_conversation", table_name="turn")
    op.drop_table("turn")
    op.drop_index("ix_conversation_user_last", table_name="conversation")
    op.drop_table("conversation")
    op.drop_index(op.f("ix_api_key_user_id"), table_name="api_key")
    op.drop_table("api_key")
