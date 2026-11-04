"""Strategy-validation tables (research workstream, Part 2).

Mirrors migration ``0010_strategy_validation``; an integration test compares
the two. The append-only triggers live only in the migration.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql import func

from app.adapters.persistence.base import Base


class DecisionRegimeRow(Base):
    __tablename__ = "backtest_decision_regimes"

    run_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    decision_sequence: Mapped[int] = mapped_column(Integer, primary_key=True)
    position_id: Mapped[str] = mapped_column(String(64), nullable=False)
    decided_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    timeframe: Mapped[str] = mapped_column(String(8), nullable=False)
    regime: Mapped[str | None] = mapped_column(String(32), nullable=True)
    reason: Mapped[str] = mapped_column(String(500), nullable=False)
    inputs_through: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    candle_count: Mapped[int] = mapped_column(Integer, nullable=False)
    dataset_id: Mapped[str] = mapped_column(String(64), nullable=False)
    rules: Mapped[str] = mapped_column(String(48), nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    __table_args__ = (
        ForeignKeyConstraint(
            ["run_id", "decision_sequence"],
            ["backtest_decisions.run_id", "backtest_decisions.sequence"],
            name="fk_decision_regime_decision",
            ondelete="RESTRICT",
        ),
        CheckConstraint("candle_count >= 0", name="regime_candle_count_not_negative"),
        CheckConstraint(
            "(candle_count = 0) = (inputs_through IS NULL)", name="regime_inputs_stated"
        ),
        CheckConstraint(
            "inputs_through IS NULL OR inputs_through <= decided_at",
            name="regime_reads_only_the_past",
        ),
        CheckConstraint("btrim(reason) <> ''", name="regime_states_its_reason"),
    )


class ValidationResultRow(Base):
    __tablename__ = "validation_results"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    key: Mapped[str] = mapped_column(String(40), nullable=False)
    configuration_digest: Mapped[str] = mapped_column(String(16), nullable=False)
    dataset_id: Mapped[str] = mapped_column(String(64), nullable=False)
    symbol: Mapped[str] = mapped_column(String(64), nullable=False)
    strategy_id: Mapped[str] = mapped_column(String(64), nullable=False)
    strategy_version: Mapped[str] = mapped_column(String(32), nullable=False)
    holdout_trades: Mapped[int] = mapped_column(Integer, nullable=False)
    document: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    __table_args__ = (
        UniqueConstraint("key", name="uq_validation_results_key"),
        CheckConstraint("holdout_trades >= 0", name="validation_holdout_not_negative"),
        Index("ix_validation_results_created", "created_at", "id"),
    )
