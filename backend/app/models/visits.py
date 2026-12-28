"""How many times the site was opened, one row per day (app/usage.py).

Two counters and nothing else: no page, no address, no account. A row
cannot say who came, only how many.
"""

from datetime import date

from sqlalchemy import CheckConstraint, Date
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class DailyVisits(Base):
    __tablename__ = "daily_visits"
    __table_args__ = (CheckConstraint("visitors >= 0 AND visitors <= views", name="visitors_within_views"),)

    day: Mapped[date] = mapped_column(Date, primary_key=True)  # by the clock in Israel
    views: Mapped[int]  # times the site was loaded
    visitors: Mapped[int]  # of those, a browser's first that day
