"""FastAPI application factory and composition root.

Concrete adapters are constructed here and injected into use cases. No other
module outside app/api/dependencies.py may wire infrastructure.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import replace
from datetime import timedelta

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.adapters.demo.contracts import build_demo_provider, demo_trust
from app.adapters.live.dataset_playback import ReplayDatasetCatalog
from app.adapters.market_data.csv_provider import CsvCandleTextParser
from app.adapters.performance.backtest_source import BacktestRunPerformanceSource
from app.adapters.performance.paper_source import SqlPaperPerformanceSource
from app.adapters.persistence.backtest_store import SqlAlchemyBacktestStore
from app.adapters.persistence.database import Database
from app.adapters.persistence.fact_store import SqlAlchemyFactVerificationStore
from app.adapters.persistence.health import SqlAlchemyDatabaseHealth
from app.adapters.persistence.journal_store import SqlAlchemyJournalStore
from app.adapters.persistence.paper_store import SqlAlchemyPaperStore
from app.adapters.persistence.replay_store import SqlAlchemyReplayStore
from app.adapters.persistence.shadow_store import SqlAlchemyShadowStore
from app.adapters.persistence.validation_store import (
    SqlAlchemyRegimeEvidenceStore,
    SqlAlchemyValidationStore,
)
from app.adapters.products.futures import FuturesProductResolver, FuturesSnapshotCodec
from app.adapters.sourcing.unavailable_calendar import UnavailableSessionCalendar
from app.adapters.system.clock import SystemClock
from app.adapters.validation.readers import ReplayDatasetCandles, StoredShadowJournal
from app.api.concurrency import build_gates
from app.api.limits import RequestSizeLimitMiddleware, bounded_validation_response
from app.api.middleware import (
    DeploymentModeHeaderMiddleware,
    HostAllowlistMiddleware,
    RequestContextMiddleware,
    SecurityHeadersMiddleware,
)
from app.api.providers import (
    build_screenshot_analyzer,
    build_synthesis_settings,
    build_synthesizer,
)
from app.api.routes.analysis import (
    get_candle_parser,
    get_contract_metadata,
    get_synthesis_settings,
    get_synthesizer,
)
from app.api.routes.analysis import router as analysis_router
from app.api.routes.backtest import router as backtest_router
from app.api.routes.deployment import NORMAL_DEPLOYMENT, DeploymentInfo
from app.api.routes.deployment import router as deployment_router
from app.api.routes.health import router as health_router
from app.api.routes.live import local_request_policy
from app.api.routes.live import router as live_router
from app.api.routes.paper import router as paper_router
from app.api.routes.performance import router as performance_router
from app.api.routes.replay import router as replay_router
from app.api.routes.screenshots import get_analyzer
from app.api.routes.screenshots import router as screenshots_router
from app.api.routes.shadow import router as shadow_router
from app.api.routes.sources import router as sources_router
from app.api.routes.validation import router as validation_router
from app.application.live.workspace import LiveWorkspace
from app.application.performance.service import PerformanceService
from app.application.shadow.ports import ShadowStoreUnavailableError
from app.application.shadow.service import ShadowRunner
from app.application.shadow.workspace import ShadowWorkspace, recover_interrupted_runs
from app.application.sourcing.source_status import SourceComposition, SourceStatusService
from app.application.use_cases.get_liveness import GetLiveness
from app.application.use_cases.get_system_health import GetSystemHealth
from app.application.validation.regime_tagging import RegimeTagger
from app.application.vision.decode import configure_image_safety
from app.core.config import Settings, get_settings
from app.core.logging import configure_logging, get_logger
from app.domain.common.trust import PRODUCTION_TRUST

DISCLAIMER = (
    "VIOP Intelligence is an analytical, educational and "
    "decision-support tool. It does not guarantee financial outcomes and it "
    "never places real orders. The user enters every real trade manually."
)


# ----------------------------------------------------------------------
# Phase 8 wires what Phase 7 deferred.
#
# Phase 7 left synthesis unrouted because nothing could supply it a *trusted*
# `SynthesisContext`: no market-data provider was composed, there was no
# analysis route, and accepting an analysis from the request body would have
# handed a client the ActionEnvelope - the Phase 6 provenance defect rebuilt on
# purpose.
#
# `POST /api/analysis` closes that. It builds a real deterministic analysis
# from user-supplied historical OHLCV using the Phase 1-4 engines, and the
# synthesis context is derived from *that* result, server-side. The client
# supplies candles, an account and risk settings; it cannot supply an
# indicator, a risk verdict or an action.
#
# Both AI providers are optional and are constructed here, once, from
# configuration:
#
#   * unconfigured -> the builder returns None -> a typed NOT_CONFIGURED state.
#     No vendor client is constructed and no request is made.
#   * configured   -> the real adapter, injected through the route's dependency
#     seam. The seam exists so tests can substitute a fake transport; it is no
#     longer the *only* thing that fills it, which was the Phase 8A finding.
# ----------------------------------------------------------------------


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the application with all dependencies wired."""
    settings = settings or get_settings()
    configure_logging(
        level=settings.log_level,
        log_format=settings.log_format,
        secrets=settings.secret_values(),
    )
    # Pillow's process-wide decompression-bomb backstop, set once here rather
    # than per request. Request-scoped mutation of a process global was
    # measured leaking across threads, so per-image limits are enforced by
    # `DecodePolicy` arithmetic instead - this only stops Pillow's own guard
    # being looser than anything this application would accept.
    configure_image_safety()
    logger = get_logger("app.startup")

    # WP1 - the trust policy and the only contract metadata this process will
    # ever compose, decided here and nowhere else.
    #
    # * Normal application: PRODUCTION_TRUST, no contract provider, no product
    #   resolver. Exactly the behaviour before WP1: every money engine refuses
    #   PRODUCT_METADATA_UNAVAILABLE.
    # * Isolated Research Demo (RESEARCH_DEMO_ENABLED, already checked by
    #   `Settings` against its own database, role and environment): the demo
    #   policy, which admits only its own disclosed TEST_FIXTURE facts for its
    #   own SYNTH-* symbols. `build_demo_provider` re-checks every fact and
    #   raises - stopping startup - on anything else.
    trust = demo_trust() if settings.research_demo_enabled else PRODUCTION_TRUST
    demo_provider = build_demo_provider(trust) if settings.research_demo_enabled else None
    deployment = replace(
        DeploymentInfo(
            mode="RESEARCH_DEMO",
            trust_policy=trust.name,
            synthetic_symbols=tuple(sorted(trust.fixture_symbols)),
        )
        if demo_provider is not None
        else NORMAL_DEPLOYMENT,
        # What is actually composed, read from the same settings that decide it.
        live_simulation=settings.live_simulation_composed,
        vision=settings.vision_is_configured,
        synthesis=settings.synthesis_is_configured,
    )

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        database = Database(
            settings.sqlalchemy_url,
            connect_timeout=settings.db_connect_timeout_seconds,
        )
        application.state.database = database
        # Phase 9 paper trading. The store and the snapshot codec are always
        # composed; the product resolver only in the Research Demo. The normal
        # application has no verified contract metadata provider (see
        # `get_contract_metadata`), so every new paper position is refused
        # with PRODUCT_METADATA_UNAVAILABLE rather than opened against assumed
        # specifications. The codec restores stored snapshots under *this
        # process's* trust policy; a stored row can never choose its own.
        application.state.paper_store = SqlAlchemyPaperStore(database)
        application.state.product_codec = FuturesSnapshotCodec(trust)
        application.state.product_resolver = (
            FuturesProductResolver(demo_provider) if demo_provider is not None else None
        )
        clock = SystemClock()
        application.state.clock = clock
        # Phase 10 journal and performance. Analytics read the append-only
        # ledger, never the mutable projection. The snapshot codec is handed to
        # the source so a still-open position's current mark can be replayed
        # from its own ledger and checked against the stored row.
        # Phase 12 backtesting. The store is composed; the product resolver is
        # not, for the same reason as Phase 9 - so a run that would need to
        # price a simulated trade is refused rather than assumed.
        backtest_store = SqlAlchemyBacktestStore(database)
        application.state.backtest_store = backtest_store
        application.state.journal_store = SqlAlchemyJournalStore(database)
        application.state.performance_source = SqlPaperPerformanceSource(
            database, application.state.product_codec
        )
        # Phase 11 replay. One more store and nothing else: replay drives the
        # engines above rather than owning any of their numbers, and the
        # service is assembled per request from these same objects.
        application.state.replay_store = SqlAlchemyReplayStore(database)
        # A run's outcomes are scoped at construction rather than by a filter,
        # so one Phase 10 service is built per run. The route may not reach an
        # adapter, so the composition root - which may - hands it this.
        journal_store = application.state.journal_store

        def backtest_performance(run_id: str) -> PerformanceService:
            return PerformanceService(
                source=BacktestRunPerformanceSource(
                    backtest_store, application.state.product_codec, run_id
                ),
                journal=journal_store,
                clock=clock,
            )

        application.state.backtest_performance = backtest_performance
        # Phase 13. The live workspace plays *stored* historical datasets
        # through the Part 1 streaming machinery; its provenance is the
        # constant SIMULATED_HISTORICAL_STREAM and no setting changes that. It
        # holds a task and candle books per session and this application has
        # no authentication, so it is composed only on an explicit opt-in
        # (LIVE_SIMULATION_ENABLED=true) in development or test - never in
        # production, and never because a variable was missing. Everywhere
        # else every live route answers LIVE_DISABLED. No contract metadata
        # provider is passed, as everywhere else.
        live_workspace: LiveWorkspace | None = (
            LiveWorkspace(
                catalog=ReplayDatasetCatalog(application.state.replay_store),
                clock=clock,
                parser=candle_parser,
                contracts=None,
            )
            if settings.live_simulation_composed
            else None
        )
        if settings.live_simulation_enabled and live_workspace is None:
            logger.warning(
                "live simulation opt-in ignored",
                extra={"app_env": settings.app_env},
            )
        application.state.live_workspace = live_workspace
        application.state.live_request_policy = (
            None if live_workspace is None else local_request_policy(settings.cors_origins)
        )
        # Phase 14. Shadow observes a live session and writes a persistent
        # journal. It exists only where the live workspace does, because it has
        # nothing to watch otherwise and because it inherits exactly the same
        # local-only boundary - it opens no door of its own. No contract
        # metadata provider is passed here either, so every proposed entry
        # records METADATA_UNAVAILABLE rather than an approved quantity.
        shadow_store = SqlAlchemyShadowStore(database)
        shadow_workspace: ShadowWorkspace | None = (
            ShadowWorkspace(
                runner=ShadowRunner(
                    store=shadow_store,
                    clock=clock,
                    parser=candle_parser,
                    resolver=None,
                    contracts=None,
                ),
                store=shadow_store,
                live=live_workspace,
                financial_metadata=False,
            )
            if live_workspace is not None
            else None
        )
        application.state.shadow_workspace = shadow_workspace
        if shadow_workspace is not None:
            # A previous process may have stopped mid-observation. Its runs are
            # closed as INTERRUPTED before anything new starts, never resumed.
            # An unreachable journal must not stop the application starting.
            try:
                await recover_interrupted_runs(shadow_store, clock)
            except ShadowStoreUnavailableError:
                logger.warning("shadow restart reconciliation skipped: journal unreachable")
        # Phase 15 Part 2B. Source status is read-only and always composed, so
        # it can say what is *not* here. It describes this process: the
        # provider setting (only "none" is accepted), no grant, no connection,
        # the Phase 13 simulation if composed, and the calendar that always
        # answers UNAVAILABLE. The verification journal is read here and
        # written only by the local operator command - no HTTP route writes
        # it, and no risk, paper, backtest or shadow composition reads it.
        application.state.source_status = SourceStatusService(
            composition=SourceComposition(
                market_data_provider=settings.market_data_provider,
                simulated_market_data=live_workspace is not None,
                calendar_source_composed=False,
            ),
            store=SqlAlchemyFactVerificationStore(database),
            calendar=UnavailableSessionCalendar(),
            # Read per call, like every route's clock (``get_clock``), so the
            # composed clock stays the one authority for "now".
            clock=lambda: application.state.clock.now(),
            metadata_max_age=timedelta(days=settings.fact_verification_max_age_days),
            # No provider delivers anything, so this bound never applies yet.
            delivery_max_age=timedelta(minutes=5),
        )
        # Strategy validation (research workstream). Read-mostly: validations
        # are computed through the same backtest runner - so they are refused
        # PRODUCT_METADATA_UNAVAILABLE exactly when backtests are - and
        # published once to an append-only store. The readers below can only
        # read datasets and shadow journals; nothing here writes either.
        application.state.backtest_outcome_source = lambda run_id: BacktestRunPerformanceSource(
            backtest_store, application.state.product_codec, run_id
        )
        application.state.validation_candles = ReplayDatasetCandles(application.state.replay_store)
        application.state.validation_shadow = StoredShadowJournal(shadow_store)
        application.state.validation_store = SqlAlchemyValidationStore(database)
        application.state.regime_tagger = RegimeTagger(
            candles=application.state.validation_candles,
            parser=candle_parser,
            store=SqlAlchemyRegimeEvidenceStore(database),
        )
        application.state.live_heartbeat_seconds = settings.live_heartbeat_seconds
        application.state.get_liveness = GetLiveness(
            clock=clock,
            app_env=settings.app_env,
            version=settings.app_version,
        )
        application.state.get_system_health = GetSystemHealth(
            clock=clock,
            database=SqlAlchemyDatabaseHealth(database, settings.safe_database_target),
            app_env=settings.app_env,
            version=settings.app_version,
        )
        logger.info(
            "application started",
            extra={
                "app_env": settings.app_env,
                "version": settings.app_version,
                "database_target": settings.safe_database_target,
                "execution_mode": "ANALYSIS_AND_SIGNALS_ONLY",
                "deployment_mode": deployment.mode,
                "trust_policy": trust.name,
            },
        )
        try:
            yield
        finally:
            # Owned tasks first: every live session is cancelled and awaited
            # before the store it reads from goes away.
            if shadow_workspace is not None:
                await shadow_workspace.shutdown()
            if live_workspace is not None:
                await live_workspace.shutdown()
            await database.dispose()
            logger.info("application stopped")

    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description=DISCLAIMER,
        lifespan=lifespan,
    )
    # Fixed for the life of the process; read by GET /api/deployment and by the
    # expensive routes. Set here, outside the lifespan, so they exist before the
    # first request and a test client cannot observe a gap.
    application.state.deployment = deployment
    application.state.capability_gates = build_gates()
    # Order matters. Starlette builds the stack with the *last* added
    # middleware outermost, so this reads inside-out:
    #
    #   CORS  ->  RequestSizeLimit  ->  RequestContext  ->  routes
    #
    # The size limiter sits inside CORS so a 413 still carries the headers a
    # browser needs in order to read it, and outside everything that could
    # assemble a body from `receive` - which is the whole point, since it can
    # only bound what it wraps.
    application.add_middleware(RequestContextMiddleware)
    application.add_middleware(
        RequestSizeLimitMiddleware,
        max_bytes=settings.max_request_bytes,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        # Exactly the headers the interface sends, not a wildcard.
        allow_headers=["Accept", "Content-Type", "Idempotency-Key", "X-Request-ID"],
    )
    # Outermost, so every response - errors, 413s and CORS preflights included
    # - names the deployment it came from (WP1).
    application.add_middleware(DeploymentModeHeaderMiddleware, mode=deployment.mode)
    # v1.0.0 local hardening, outermost of all so even a refused host or a 413
    # carries the headers. The host allowlist refuses any Host header that is
    # not a loopback name: the API is unauthenticated, and a hostile web page
    # that rebinds its own DNS name to 127.0.0.1 must not be able to talk to it.
    # Live and shadow keep their own, stricter local-request policy.
    application.add_middleware(
        HostAllowlistMiddleware,
        allowed=settings.allowed_hosts,
        delegated=(f"{settings.api_prefix}/live", f"{settings.api_prefix}/shadow"),
    )
    application.add_middleware(SecurityHeadersMiddleware)

    @application.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        """422 bodies are bounded; see `bounded_validation_response`."""
        status, payload = bounded_validation_response(exc)
        return JSONResponse(status_code=status, content=payload)

    application.include_router(health_router, prefix=settings.api_prefix)
    application.include_router(deployment_router, prefix=settings.api_prefix)
    application.include_router(screenshots_router, prefix=settings.api_prefix)
    application.include_router(analysis_router, prefix=settings.api_prefix)
    application.include_router(paper_router, prefix=settings.api_prefix)
    application.include_router(performance_router, prefix=settings.api_prefix)
    application.include_router(replay_router, prefix=settings.api_prefix)
    application.include_router(backtest_router, prefix=settings.api_prefix)
    application.include_router(live_router, prefix=settings.api_prefix)
    application.include_router(shadow_router, prefix=settings.api_prefix)
    application.include_router(sources_router, prefix=settings.api_prefix)
    application.include_router(validation_router, prefix=settings.api_prefix)

    # The composition root fills the provider seams. Overriding a dependency is
    # how the *application* injects its adapters here, not a test-only hook -
    # but a test that overrides these must not thereby be the only reason they
    # are ever filled, which is what `tests/unit/test_composition_root.py`
    # checks without any override in place.
    # An instance, not the class: FastAPI would otherwise treat the class as a
    # dependency callable and try to build its __init__ parameters as request
    # fields, which fails on `tzinfo | None`.
    candle_parser = CsvCandleTextParser()
    application.dependency_overrides[get_candle_parser] = lambda: candle_parser
    if demo_provider is not None:
        # Research Demo only: the analysis and replay routes read contract
        # metadata through this seam. In the normal application it is never
        # filled and `get_contract_metadata` answers None, as before WP1.
        application.dependency_overrides[get_contract_metadata] = lambda: demo_provider

    analyzer = build_screenshot_analyzer(settings)
    if analyzer is not None:
        application.dependency_overrides[get_analyzer] = lambda: analyzer

    synthesizer = build_synthesizer(settings)
    application.dependency_overrides[get_synthesizer] = lambda: synthesizer
    synthesis_settings = build_synthesis_settings(settings)
    application.dependency_overrides[get_synthesis_settings] = lambda: synthesis_settings

    logger.info(
        "providers composed",
        extra={
            "vision_configured": settings.vision_is_configured,
            "synthesis_configured": settings.synthesis_is_configured,
        },
    )
    return application


app = create_app()
