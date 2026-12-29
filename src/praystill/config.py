"""Application configuration via environment variables."""

from urllib.parse import urlsplit

from pydantic import AliasChoices, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings

from praystill.services.push import load_private_key

# The agent model value that resolves to the deterministic stub.
STUB_MODEL = "stub"
# OpenRouter models the agent may use: each has zero data retention endpoints.
# Reviewed in code, not configuration, as in Koach.
MODEL_ALLOWLIST = frozenset(
    {
        "anthropic/claude-haiku-5.5",
        "anthropic/claude-sonnet-5.5",
        "anthropic/claude-opus-5.5",
        "openai/gpt-6-luna",
        "openai/gpt-6.2-sol",
    }
)


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    log_level: str = "INFO"
    log_format: str = "json"
    host: str = "0.0.0.0"
    port: int = 8000
    database_url: str = (
        "postgresql+asyncpg://postgres:postgres@localhost:5432/praystill"
    )

    # Browser sign-in (OIDC with PKCE, such as Auth0). Only verified emails in
    # OIDC_ALLOWED_EMAILS (a JSON list) are admitted, matched case-insensitively.
    # On an Amp Box the origin defaults to the deployment's URL.
    browser_origin: str = Field(
        "", validation_alias=AliasChoices("browser_origin", "amp_deployment_url")
    )
    browser_csrf_secret: SecretStr = SecretStr("")
    oidc_issuer: str = ""
    oidc_client_id: str = ""
    oidc_client_secret: SecretStr = SecretStr("")
    oidc_allowed_emails: list[str] = []
    session_hours: int = 24 * 30

    # Recordings are files here, which survives redeploys on an Amp Box.
    data_dir: str = Field(
        ".data",
        validation_alias=AliasChoices("data_dir", "amp_deployment_data_directory"),
    )
    # A Fernet key (`Fernet.generate_key()`) that encrypts each person's
    # OpenRouter key. Without it nobody can save a key, so nothing new is recorded.
    model_key_encryption_key: SecretStr = SecretStr("")
    openrouter_url: str = "https://openrouter.ai/api/v1"
    # The built-in agent's model, reached through OpenRouter with each person's
    # own key. "stub" is a deterministic model for tests and development.
    agent_model: str = "anthropic/claude-sonnet-5.5"
    # Reminders over Web Push: the VAPID private key, a P-256 scalar in
    # base64url (`services/push.new_private_key`). Without it nothing is sent
    # and Settings offers no reminders.
    vapid_private_key: SecretStr = SecretStr("")

    @field_validator("agent_model")
    @classmethod
    def _allowed_model(cls, model: str) -> str:
        if model != STUB_MODEL and model not in MODEL_ALLOWLIST:
            allowed = ", ".join(sorted(MODEL_ALLOWLIST))
            raise ValueError(f"AGENT_MODEL must be stub or one of {allowed}")
        return model

    @field_validator("vapid_private_key")
    @classmethod
    def _vapid_key(cls, key: SecretStr) -> SecretStr:
        """Refuse a key that isn't one at start, rather than at the first send."""
        if key.get_secret_value():
            try:
                load_private_key(key.get_secret_value())
            except ValueError:
                raise ValueError("VAPID_PRIVATE_KEY is not a P-256 key") from None
        return key

    model_config = {"env_file": ".env", "env_file_encoding": "utf-8"}

    @field_validator("oidc_allowed_emails")
    @classmethod
    def _normalize_emails(cls, emails: list[str]) -> list[str]:
        return [email.strip().casefold() for email in emails if email.strip()]

    def email_allowed(self, email: object) -> bool:
        """Whether ``email`` is on the allowlist. Email case never matters."""
        return (
            isinstance(email, str)
            and email.strip().casefold() in self.oidc_allowed_emails
        )

    @model_validator(mode="after")
    def _no_stub_in_production(self) -> "Settings":
        if self.is_production and self.agent_model == STUB_MODEL:
            raise ValueError("AGENT_MODEL is the stub, which production refuses")
        return self

    @property
    def is_production(self) -> bool:
        """A public HTTPS origin: API docs off, ``__Host-`` cookies."""
        url = urlsplit(self.browser_origin)
        return url.scheme == "https" and url.hostname not in {
            "localhost",
            "127.0.0.1",
            "::1",
        }


settings = Settings()
