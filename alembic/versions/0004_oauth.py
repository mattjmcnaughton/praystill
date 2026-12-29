"""oauth: connections for hosted apps such as claude.ai

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-29 12:00:00

Expand only: a new table and nullable columns, so the release still running
between migrate and deploy reads and writes none of it. An `api_key` row is
either a key (every new column null) or a connection an app made through OAuth,
whose `key_digest` is its current access token's.

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply this revision."""
    op.add_column("api_key", sa.Column("client_id", sa.Text(), nullable=True))
    op.add_column("api_key", sa.Column("client_host", sa.Text(), nullable=True))
    op.add_column(
        "api_key", sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "api_key", sa.Column("refresh_digest", sa.String(length=64), nullable=True)
    )
    op.add_column(
        "api_key",
        sa.Column("previous_refresh_digest", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "api_key",
        sa.Column("refresh_expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_unique_constraint(
        "api_key_refresh_digest_key", "api_key", ["refresh_digest"]
    )
    op.create_unique_constraint(
        "api_key_previous_refresh_digest_key", "api_key", ["previous_refresh_digest"]
    )
    # A connection has all of these; a key has none.
    op.create_check_constraint(
        "api_key_connection",
        "api_key",
        "num_nonnulls(client_id, client_host, expires_at, refresh_digest,"
        " refresh_expires_at) IN (0, 5)"
        " AND (client_id IS NOT NULL OR previous_refresh_digest IS NULL)",
    )
    op.create_table(
        "oauth_request",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("client_id", sa.Text(), nullable=False),
        sa.Column("client_name", sa.String(length=60), nullable=False),
        sa.Column("client_host", sa.Text(), nullable=False),
        sa.Column("redirect_uri", sa.Text(), nullable=False),
        sa.Column("loopback", sa.Boolean(), nullable=False),
        sa.Column("code_challenge", sa.String(length=128), nullable=False),
        sa.Column("state", sa.Text(), nullable=True),
        sa.Column("binding_digest", sa.String(length=64), nullable=False),
        sa.Column(
            "status", sa.String(length=16), server_default="pending", nullable=False
        ),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("name", sa.String(length=64), nullable=True),
        sa.Column("answered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("code_digest", sa.String(length=64), nullable=True),
        sa.Column("code_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("code_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("api_key_id", sa.Integer(), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["app_user.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["api_key_id"], ["api_key.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code_digest"),
        sa.CheckConstraint(
            "status IN ('pending', 'approved', 'denied')"
            " AND (status = 'pending') = (user_id IS NULL)"
            " AND (status = 'approved') = (code_digest IS NOT NULL)",
            name="oauth_request_status",
        ),
    )
    op.create_index(
        "ix_oauth_request_user_answered",
        "oauth_request",
        ["user_id", "answered_at"],
        unique=False,
    )
    op.create_index(
        "ix_oauth_request_created_at", "oauth_request", ["created_at"], unique=False
    )
    op.add_column(
        "login_transaction", sa.Column("return_to", sa.String(length=64), nullable=True)
    )


def downgrade() -> None:
    """Revert this revision."""
    op.drop_column("login_transaction", "return_to")
    op.drop_index("ix_oauth_request_created_at", table_name="oauth_request")
    op.drop_index("ix_oauth_request_user_answered", table_name="oauth_request")
    op.drop_table("oauth_request")
    # A connection without its columns would read as a key that never expires.
    op.execute("DELETE FROM api_key WHERE client_id IS NOT NULL")
    op.drop_constraint("api_key_connection", "api_key", type_="check")
    op.drop_constraint("api_key_previous_refresh_digest_key", "api_key", type_="unique")
    op.drop_constraint("api_key_refresh_digest_key", "api_key", type_="unique")
    op.drop_column("api_key", "refresh_expires_at")
    op.drop_column("api_key", "previous_refresh_digest")
    op.drop_column("api_key", "refresh_digest")
    op.drop_column("api_key", "expires_at")
    op.drop_column("api_key", "client_host")
    op.drop_column("api_key", "client_id")
