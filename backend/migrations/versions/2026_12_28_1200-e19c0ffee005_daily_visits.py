"""daily visits

Revision ID: e19c0ffee005
Revises: d19c0ffee004
Create Date: 2026-12-28 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'e19c0ffee005'
down_revision: Union[str, Sequence[str], None] = 'd19c0ffee004'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('daily_visits',
    sa.Column('day', sa.Date(), nullable=False),
    sa.Column('views', sa.Integer(), nullable=False),
    sa.Column('visitors', sa.Integer(), nullable=False),
    sa.CheckConstraint('visitors >= 0 AND visitors <= views', name=op.f('ck_daily_visits_visitors_within_views')),
    sa.PrimaryKeyConstraint('day', name=op.f('pk_daily_visits'))
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('daily_visits')
