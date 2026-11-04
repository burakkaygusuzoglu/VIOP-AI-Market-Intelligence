"""Decision-time regime evidence and published validations (research workstream).

A forward migration after ``0009_fact_verification``; nothing earlier is
edited. Two append-only tables:

``backtest_decision_regimes`` - the regime a backtest entry was decided in,
classified by the existing analysis from candles whose coverage ended at or
before the decision. Keyed by the decision it describes (a foreign key to
``backtest_decisions``), so a regime can only describe a decision that
exists. A check makes the causal rule a database fact: ``inputs_through``
may never be later than ``decided_at``. The first classification of a
decision is the one kept - later ones are not written over it.

``validation_results`` - a published strategy-validation result as a JSON
document, one per validation key. Deterministic: the same request publishes
the same document, and a different request under the same key is refused by
the application before it gets here. Never edited.

Neither table holds a price, a fill, a quantity or money of its own: the
validation document summarises outcomes the Phase 9 ledger already recorded.

Revision ID: 0010_strategy_validation
Revises: 0009_fact_verification
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0010_strategy_validation"
down_revision = "0009_fact_verification"
branch_labels = None
depends_on = None

_TABLES = ("backtest_decision_regimes", "validation_results")


def upgrade() -> None:
    op.create_table(
        "backtest_decision_regimes",
        sa.Column("run_id", sa.String(length=64), primary_key=True),
        sa.Column("decision_sequence", sa.Integer(), primary_key=True),
        sa.Column("position_id", sa.String(length=64), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("timeframe", sa.String(length=8), nullable=False),
        sa.Column("regime", sa.String(length=32), nullable=True),
        sa.Column("reason", sa.String(length=500), nullable=False),
        sa.Column("inputs_through", sa.DateTime(timezone=True), nullable=True),
        sa.Column("candle_count", sa.Integer(), nullable=False),
        sa.Column("dataset_id", sa.String(length=64), nullable=False),
        sa.Column("rules", sa.String(length=48), nullable=False),
        sa.Column(
            "recorded_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.ForeignKeyConstraint(
            ["run_id", "decision_sequence"],
            ["backtest_decisions.run_id", "backtest_decisions.sequence"],
            name="fk_decision_regime_decision",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint("candle_count >= 0", name="regime_candle_count_not_negative"),
        sa.CheckConstraint(
            "(candle_count = 0) = (inputs_through IS NULL)", name="regime_inputs_stated"
        ),
        sa.CheckConstraint(
            "inputs_through IS NULL OR inputs_through <= decided_at",
            name="regime_reads_only_the_past",
        ),
        sa.CheckConstraint("btrim(reason) <> ''", name="regime_states_its_reason"),
    )

    op.create_table(
        "validation_results",
        sa.Column("id", sa.String(length=40), primary_key=True),
        sa.Column("key", sa.String(length=40), nullable=False),
        sa.Column("configuration_digest", sa.String(length=16), nullable=False),
        sa.Column("dataset_id", sa.String(length=64), nullable=False),
        sa.Column("symbol", sa.String(length=64), nullable=False),
        sa.Column("strategy_id", sa.String(length=64), nullable=False),
        sa.Column("strategy_version", sa.String(length=32), nullable=False),
        sa.Column("holdout_trades", sa.Integer(), nullable=False),
        sa.Column("document", JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "recorded_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.UniqueConstraint("key", name="uq_validation_results_key"),
        sa.CheckConstraint("holdout_trades >= 0", name="validation_holdout_not_negative"),
    )
    op.create_index("ix_validation_results_created", "validation_results", ["created_at", "id"])

    op.execute(
        """
        CREATE FUNCTION strategy_validation_append_only() RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION '% is append-only (% refused)', TG_TABLE_NAME, TG_OP;
        END;
        $$ LANGUAGE plpgsql;
        """
    )
    for table in _TABLES:
        op.execute(
            f"""
            CREATE TRIGGER {table}_no_update_or_delete
            BEFORE UPDATE OR DELETE ON {table}
            FOR EACH ROW EXECUTE FUNCTION strategy_validation_append_only();
            """
        )


def downgrade() -> None:
    for table in _TABLES:
        op.execute(f"DROP TRIGGER IF EXISTS {table}_no_update_or_delete ON {table}")
    op.execute("DROP FUNCTION IF EXISTS strategy_validation_append_only()")
    op.drop_index("ix_validation_results_created", table_name="validation_results")
    op.drop_table("validation_results")
    op.drop_table("backtest_decision_regimes")
