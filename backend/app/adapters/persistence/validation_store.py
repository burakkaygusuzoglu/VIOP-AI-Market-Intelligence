"""PostgreSQL stores for decision-time regimes and published validations.

Both are append-only (migration 0010 refuses UPDATE and DELETE) and write
with ``ON CONFLICT DO NOTHING``: the first regime classified for a decision,
and the first result published under a key, are the ones kept. Database
failures become a fixed-sentence unavailable error; integrity refusals a
typed conflict. Nothing here leaks a driver message.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Mapping, Sequence
from contextlib import asynccontextmanager

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.adapters.persistence.database import Database
from app.adapters.persistence.validation_models import DecisionRegimeRow, ValidationResultRow
from app.application.validation.ports import (
    StoredValidation,
    ValidationConflictError,
    ValidationStoreUnavailableError,
    ValidationSummary,
)
from app.domain.common.enums import Timeframe
from app.domain.validation.regime_evidence import DecisionRegime, regime_from_value

__all__ = ["SqlAlchemyRegimeEvidenceStore", "SqlAlchemyValidationStore"]


@asynccontextmanager
async def _reachable() -> AsyncIterator[None]:
    try:
        yield
    except IntegrityError:
        raise ValidationConflictError(
            "INTEGRITY_REFUSED", "the validation store refused the entry"
        ) from None
    except SQLAlchemyError as error:
        raise ValidationStoreUnavailableError("the validation store is unreachable") from error


class SqlAlchemyRegimeEvidenceStore:
    def __init__(self, database: Database) -> None:
        self._database = database

    async def get_many(self, run_id: str) -> Mapping[int, DecisionRegime]:
        async with _reachable(), self._database.session() as session:
            rows = (
                (
                    await session.execute(
                        select(DecisionRegimeRow)
                        .where(DecisionRegimeRow.run_id == run_id)
                        .order_by(DecisionRegimeRow.decision_sequence)
                    )
                )
                .scalars()
                .all()
            )
        return {row.decision_sequence: _to_regime(row) for row in rows}

    async def append(self, regimes: Sequence[DecisionRegime]) -> int:
        if not regimes:
            return 0
        statement = (
            insert(DecisionRegimeRow)
            .values([_regime_row(r) for r in regimes])
            .on_conflict_do_nothing(index_elements=["run_id", "decision_sequence"])
            .returning(DecisionRegimeRow.decision_sequence)
        )
        async with _reachable(), self._database.session() as session:
            written = len((await session.execute(statement)).scalars().all())
            await session.commit()
        return written


class SqlAlchemyValidationStore:
    def __init__(self, database: Database) -> None:
        self._database = database

    async def find(self, key: str) -> StoredValidation | None:
        async with _reachable(), self._database.session() as session:
            row = (
                await session.execute(
                    select(ValidationResultRow).where(ValidationResultRow.key == key)
                )
            ).scalar_one_or_none()
        return None if row is None else _to_stored(row)

    async def get(self, validation_id: str) -> StoredValidation | None:
        async with _reachable(), self._database.session() as session:
            row = await session.get(ValidationResultRow, validation_id)
        return None if row is None else _to_stored(row)

    async def save(self, stored: StoredValidation) -> StoredValidation:
        s = stored.summary
        statement = (
            insert(ValidationResultRow)
            .values(
                id=s.validation_id,
                key=s.key,
                configuration_digest=stored.configuration_digest,
                dataset_id=s.dataset_id,
                symbol=s.symbol,
                strategy_id=s.strategy_id,
                strategy_version=s.strategy_version,
                holdout_trades=s.holdout_trades,
                document=dict(stored.document),
                created_at=s.created_at,
            )
            .on_conflict_do_nothing()
            .returning(ValidationResultRow.id)
        )
        async with _reachable(), self._database.session() as session:
            await session.execute(statement)
            await session.commit()
        held = await self.find(s.key)
        if held is None or held.configuration_digest != stored.configuration_digest:
            raise ValidationConflictError(
                "VALIDATION_KEY_REUSED", "this key already published a different validation"
            )
        return held

    async def page(self, *, offset: int, limit: int) -> tuple[tuple[ValidationSummary, ...], int]:
        async with _reachable(), self._database.session() as session:
            total = await session.scalar(select(func.count()).select_from(ValidationResultRow))
            rows = (
                (
                    await session.execute(
                        select(ValidationResultRow)
                        .order_by(ValidationResultRow.created_at.desc(), ValidationResultRow.id)
                        .offset(offset)
                        .limit(limit)
                    )
                )
                .scalars()
                .all()
            )
        return tuple(_summary(row) for row in rows), int(total or 0)


def _regime_row(r: DecisionRegime) -> dict[str, object]:
    return {
        "run_id": r.run_id,
        "decision_sequence": r.decision_sequence,
        "position_id": r.position_id,
        "decided_at": r.decided_at,
        "timeframe": r.timeframe.value,
        "regime": None if r.regime is None else r.regime.value,
        "reason": r.reason,
        "inputs_through": r.inputs_through,
        "candle_count": r.candle_count,
        "dataset_id": r.dataset_id,
        "rules": r.rules,
    }


def _to_regime(row: DecisionRegimeRow) -> DecisionRegime:
    return DecisionRegime(
        run_id=row.run_id,
        decision_sequence=row.decision_sequence,
        position_id=row.position_id,
        decided_at=row.decided_at,
        timeframe=Timeframe(row.timeframe),
        regime=regime_from_value(row.regime),
        reason=row.reason,
        inputs_through=row.inputs_through,
        candle_count=row.candle_count,
        dataset_id=row.dataset_id,
        rules=row.rules,
    )


def _summary(row: ValidationResultRow) -> ValidationSummary:
    return ValidationSummary(
        validation_id=row.id,
        key=row.key,
        dataset_id=row.dataset_id,
        symbol=row.symbol,
        strategy_id=row.strategy_id,
        strategy_version=row.strategy_version,
        holdout_trades=row.holdout_trades,
        created_at=row.created_at,
    )


def _to_stored(row: ValidationResultRow) -> StoredValidation:
    return StoredValidation(
        summary=_summary(row), configuration_digest=row.configuration_digest, document=row.document
    )
