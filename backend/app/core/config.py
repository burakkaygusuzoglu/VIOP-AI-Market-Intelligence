"""Application configuration (master spec section 98).

All configuration comes from the environment. Secrets are held as SecretStr
and are never written to logs or to API responses.

There is deliberately no broker configuration: real-money execution is
disabled and broker credentials must never be requested or stored
(master spec section 120).
"""

from __future__ import annotations

from functools import lru_cache
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

AppEnv = Literal["development", "test", "production"]
LogFormat = Literal["json", "console"]

RESEARCH_DEMO_DATABASE = "viop_demo"
"""The only database the isolated Research Demo may use, and the one database
the normal application refuses (WP1)."""

RESEARCH_DEMO_DATABASE_USER = "viop_demo"
"""The demo database's owner role: migrations and backups only."""

RESEARCH_DEMO_RUNTIME_USER = "viop_demo_app"
"""The demo backend's least-privilege runtime role (DML only)."""

RESEARCH_DEMO_ROLES = frozenset({RESEARCH_DEMO_DATABASE_USER, RESEARCH_DEMO_RUNTIME_USER})
"""The only roles a demo process may connect as, and roles the normal
application refuses."""

DEFAULT_ALLOWED_HOSTS = ("localhost", "127.0.0.1", "::1", "[::1]", "backend", "testserver")
"""Host headers the API answers. Loopback names, the compose service name the
frontend proxy and health checks use, and the test client's name. Anything
else - including a hostile DNS name rebound to 127.0.0.1 - is refused."""


class Settings(BaseSettings):
    """Environment-driven settings. See .env.example for the template."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
        # A refused configuration must not print its own secrets: pydantic's
        # error text otherwise echoes the raw input, password included.
        hide_input_in_errors=True,
    )

    # ---------- Application ----------
    app_name: str = "VIOP Intelligence"
    app_env: AppEnv = "development"
    app_version: str = "1.0.0"
    log_level: str = "INFO"
    log_format: LogFormat = "json"

    # ---------- API ----------
    api_host: str = "0.0.0.0"  # noqa: S104 - containers bind all interfaces
    api_port: int = 8000
    api_prefix: str = "/api"
    # NoDecode stops pydantic-settings from JSON-decoding the environment
    # value before the validator below sees it; CORS_ORIGINS is a plain
    # comma-separated string, not JSON.
    cors_origins: Annotated[tuple[str, ...], NoDecode] = ("http://localhost:5173",)

    # ---------- PostgreSQL ----------
    postgres_host: str = "localhost"
    postgres_port: int = 5432
    postgres_user: str = "viop"
    postgres_password: SecretStr = SecretStr("")
    postgres_db: str = "viop"
    database_url: str | None = None
    # Upper bound on a single connection attempt, in seconds. Keeps the
    # health probe responsive when the database is unroutable.
    db_connect_timeout_seconds: int = 5

    # ---------- Anthropic ----------
    # Wired in Phase 6: the Claude Vision adapter reads these. The key is a
    # SecretStr so it is scrubbed from logs by `secrets` below.
    anthropic_api_key: SecretStr | None = Field(default=None)

    vision_model: str = Field(default="")
    """Which model performs screenshot extraction.

    **Deliberately empty by default.** Master spec section 118 forbids
    inventing a fact, and a model identifier is a fact about a provider's
    catalogue that changes without notice. An unset value makes the adapter
    refuse to build with a typed CONFIGURATION failure, which is the honest
    outcome - silently defaulting to some model id would mean sending a user's
    screenshot to whatever that string happened to name.
    """

    vision_timeout_seconds: float = 60.0
    """Per-request timeout handed to the SDK client."""

    vision_max_retries: int = 2
    """Bounded retries, performed by the SDK client rather than by a second
    loop of our own - two layers would multiply into a much longer worst case
    than either intends."""

    vision_max_tokens: int = 2048
    """Response budget for one extraction. Not a business input: nothing in
    the analysis depends on token counts."""

    # Wired in Phase 7B: the Claude synthesis adapter reads these. The API key
    # is shared with vision - one Anthropic credential per deployment - while
    # the model is separate, because synthesis and screenshot extraction are
    # different jobs and a deployment may reasonably size them differently.
    synthesis_model: str = Field(default="")
    """Which model performs narrative synthesis.

    **Deliberately empty by default**, for the same reason as `vision_model`:
    §11 forbids a hidden fallback, and an unconfigured deployment returns
    NOT_CONFIGURED rather than silently choosing a model nobody verified.
    """

    synthesis_timeout_seconds: float = Field(default=90.0, gt=0)
    """Longer than vision: synthesis writes several paragraphs."""

    synthesis_max_retries: int = Field(default=2, ge=0)
    synthesis_max_output_tokens: int = Field(default=4096, gt=0)

    synthesis_context_window: int = Field(default=0, ge=0)
    """The model's hard context limit, in tokens.

    **Deliberately 0 (unset) by default.** A context window is a fact about a
    provider's catalogue that changes without notice; §118 forbids inventing
    one, so an unset value makes synthesis report NOT_CONFIGURED rather than
    budgeting against a number nobody verified.
    """

    synthesis_safety_reserve_tokens: int = Field(default=2_000, ge=0)
    """Whole-request cushion held back from the window, beyond the estimate's
    own margin. See `synthesis/tokens.py`."""

    synthesis_max_prompt_tokens: int = Field(default=0, ge=0)
    """Optional *stricter* application cap on the input, in tokens.

    0 means "no extra cap": the window minus output and reserve is the
    allowance. A cap may lower that and may never raise it.
    """

    synthesis_max_context_entries: int = Field(default=120, gt=0)

    max_request_bytes: int = Field(default=48 * 1024 * 1024, gt=0)

    # ---------- Live simulation (Phase 13) ----------
    # The live workspace plays stored historical datasets over an
    # unauthenticated API that holds a task and memory per session. It is
    # therefore OFF unless explicitly enabled, and it is never composed when
    # APP_ENV=production, whatever this says. A missing or ambiguous
    # deployment configuration must not open a resource-consuming endpoint.
    live_simulation_enabled: bool = False
    # Seconds of silence before the event stream sends a transport heartbeat.
    # A heartbeat says only that the connection is alive; it touches no market
    # state. Bounded so a typo cannot make an idle stream look dead or spin.
    live_heartbeat_seconds: float = Field(default=15.0, ge=0.5, le=300.0)

    # ---------- External data providers (Phase 15) ----------
    # Which licensed market-data provider to compose. "none" is the only value
    # this build accepts: no provider adapter exists, because no licence and no
    # credentials are available to verify one against. An unknown name refuses
    # to start rather than falling back to anything.
    market_data_provider: Literal["none"] = "none"
    # The provider credential, when there is a provider. SecretStr, listed in
    # `secret_values` so it is redacted from every log line; never echoed in a
    # response. Setting it with no provider is a misconfiguration and refuses
    # to start, so a token can never sit unused in an environment unnoticed.
    market_data_provider_token: SecretStr | None = Field(default=None)
    # Phase 15 Part 2B. How long an operator-verified contract fact counts as
    # current before it must be re-verified against its document. Only the
    # read-only source status uses it; no financial consumer reads the journal.
    fact_verification_max_age_days: int = Field(default=30, ge=1, le=366)
    """Outer ceiling on an HTTP request body, enforced before it is read.

    Distinct from every per-field limit: those decide what an *analysis* will
    accept and answer with a typed domain error. This decides what the
    *process* will hold, and is enforced in ASGI before a body exists. A
    measured 64 MiB request was previously materialised in full before the
    8 MiB per-dataset check rejected it.
    """

    # ---------- Isolated Research Demo (WP1) ----------
    # Composes disclosed synthetic contract metadata (TEST_FIXTURE, SYNTH-*
    # symbols) so the money engines can be demonstrated end to end. Off by
    # default. It is only ever composed against its own database with its own
    # credentials, and never in production - see `_research_demo_isolation`.
    research_demo_enabled: bool = False

    # ---------- Local security (v1.0.0) ----------
    # Host headers the API answers (DNS-rebinding protection for an
    # unauthenticated, loopback-only service). Comma-separated in the env.
    allowed_hosts: Annotated[tuple[str, ...], NoDecode] = DEFAULT_ALLOWED_HOSTS

    @property
    def effective_database_name(self) -> str:
        """The database the process will actually connect to.

        Read from DATABASE_URL when it is set, because that wins over
        POSTGRES_DB in `sqlalchemy_url`; checking the wrong one would let an
        isolation rule pass while the process connects elsewhere.
        """
        if self.database_url:
            return urlsplit(self.database_url).path.lstrip("/")
        return self.postgres_db

    @property
    def effective_database_user(self) -> str:
        if self.database_url:
            return urlsplit(self.database_url).username or ""
        return self.postgres_user

    @model_validator(mode="after")
    def _research_demo_isolation(self) -> Settings:
        """Fail closed: the demo and the normal application never share data.

        Every rule raises at startup rather than degrading, so a mistyped
        environment stops the process instead of mixing synthetic and normal
        records.
        """
        database = self.effective_database_name
        if self.research_demo_enabled:
            if self.app_env == "production":
                raise ValueError("RESEARCH_DEMO_ENABLED is refused when APP_ENV=production")
            if database != RESEARCH_DEMO_DATABASE:
                raise ValueError(
                    f"RESEARCH_DEMO_ENABLED requires the database {RESEARCH_DEMO_DATABASE!r}; "
                    f"the configured database is {database!r}"
                )
            if self.effective_database_user not in RESEARCH_DEMO_ROLES:
                raise ValueError(
                    "RESEARCH_DEMO_ENABLED requires one of the demo's own database roles "
                    f"{sorted(RESEARCH_DEMO_ROLES)}, not the normal application's"
                )
        elif database == RESEARCH_DEMO_DATABASE:
            raise ValueError(
                f"the database {RESEARCH_DEMO_DATABASE!r} holds Research Demo data; the normal "
                "application refuses to connect to it (set RESEARCH_DEMO_ENABLED only in the "
                "demo stack)"
            )
        elif self.effective_database_user in RESEARCH_DEMO_ROLES:
            raise ValueError(
                "the normal application refuses the Research Demo's database roles "
                f"{sorted(RESEARCH_DEMO_ROLES)}"
            )
        return self

    @property
    def synthesis_is_configured(self) -> bool:
        """Whether a synthesis call could be attempted at all.

        Requires a key, a model **and** a context window. The window is part of
        the check because budgeting against an invented one is worse than not
        budgeting: it looks like a safeguard. A missing piece produces a typed
        NOT_CONFIGURED rather than a provider round trip.
        """
        key = (
            self.anthropic_api_key.get_secret_value() if self.anthropic_api_key is not None else ""
        )
        return (
            bool(key.strip())
            and bool(self.synthesis_model.strip())
            and self.synthesis_context_window > 0
        )

    @property
    def vision_is_configured(self) -> bool:
        """Whether a vision call could be attempted at all.

        Checked before building an adapter so a missing key or model produces
        a typed configuration error rather than a provider round trip.
        """
        key = (
            self.anthropic_api_key.get_secret_value() if self.anthropic_api_key is not None else ""
        )
        return bool(key.strip()) and bool(self.vision_model.strip())

    @field_validator("synthesis_context_window", mode="before")
    @classmethod
    def _blank_window_is_unset(cls, value: object) -> object:
        """`SYNTHESIS_CONTEXT_WINDOW=` (blank, as the template ships it) means unset.

        Deliberately narrow. Empty values are NOT ignored globally: an empty
        APP_ENV, LIVE_SIMULATION_ENABLED or MARKET_DATA_PROVIDER is ambiguous
        and must still refuse to start.
        """
        if isinstance(value, str) and not value.strip():
            return 0
        return value

    @field_validator("cors_origins", "allowed_hosts", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        """Accept a comma-separated CORS_ORIGINS environment value."""
        if isinstance(value, str):
            return tuple(item.strip() for item in value.split(",") if item.strip())
        return value

    @model_validator(mode="after")
    def _a_token_needs_a_provider(self) -> Settings:
        token = self.market_data_provider_token
        if token is not None and token.get_secret_value() and self.market_data_provider == "none":
            raise ValueError(
                "MARKET_DATA_PROVIDER_TOKEN is set but no market data provider is configured"
            )
        return self

    @field_validator("log_level")
    @classmethod
    def _normalise_log_level(cls, value: str) -> str:
        level = value.upper()
        allowed = {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}
        if level not in allowed:
            raise ValueError(f"log_level must be one of {sorted(allowed)}")
        return level

    @property
    def sqlalchemy_url(self) -> str:
        """SQLAlchemy connection URL, with the password kept out of logs.

        DATABASE_URL, when set, wins over the individual POSTGRES_* values.
        """
        if self.database_url:
            return self.database_url
        password = self.postgres_password.get_secret_value()
        return (
            f"postgresql+psycopg://{self.postgres_user}:{password}"
            f"@{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"
        )

    @property
    def safe_database_target(self) -> str:
        """Host/database description that is safe to log or display."""
        return f"{self.postgres_host}:{self.postgres_port}/{self.postgres_db}"

    def secret_values(self) -> tuple[str, ...]:
        """Every secret string that must be redacted from log output."""
        secrets: list[str] = []
        password = self.postgres_password.get_secret_value()
        if password:
            secrets.append(password)
        if self.anthropic_api_key is not None:
            key = self.anthropic_api_key.get_secret_value()
            if key:
                secrets.append(key)
        if self.market_data_provider_token is not None:
            token = self.market_data_provider_token.get_secret_value()
            if token:
                secrets.append(token)
        return tuple(secrets)

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @property
    def live_simulation_composed(self) -> bool:
        """Whether the live simulation workspace may be composed.

        Both conditions, always: an explicit opt-in, and an environment that
        says it is development or test. Production never, even when opted in.
        """
        return self.live_simulation_enabled and self.app_env in ("development", "test")


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return the process-wide settings instance."""
    return Settings()
