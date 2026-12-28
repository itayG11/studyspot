"""The site's own numbers: visits by day, and real use by week, for the
system admin's page. Counts only, never who.

Our own counter, not an outside service: the page may talk only to this
site (connect-src 'self', app/site.py), and nobody else learns who came.
"""

from collections import Counter
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import ColumnElement, Date, cast, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import AuthProvider, Booking, BookingStatus, CheckIn, DailyVisits, User, UserIdentity

SITE_TIMEZONE = ZoneInfo("Asia/Jerusalem")  # one clock for the whole site's days
DAYS = 30
# Bookings and check-ins are deleted 90 days after they end (app/history.py):
# 12 weeks is the most that is still whole.
WEEKS = 12
# Cancelled, or nobody came: the place was not used.
NOT_USED = (BookingStatus.CANCELLED, BookingStatus.NO_SHOW)


def local_day(now: datetime) -> date:
    return now.astimezone(SITE_TIMEZONE).date()


def count_visit(db: Session, day: date, first_today: bool) -> None:
    """Add one in a single statement: reading the number and writing it back
    would lose a visit when two come at the same moment."""
    first = int(first_today)
    row = insert(DailyVisits).values(day=day, views=1, visitors=first)
    db.execute(
        row.on_conflict_do_update(
            index_elements=[DailyVisits.day],
            set_={"views": DailyVisits.views + 1, "visitors": DailyVisits.visitors + first},
        )
    )


@dataclass(frozen=True)
class Day:
    day: date
    views: int
    visitors: int


@dataclass(frozen=True)
class Week:
    week: date  # its Sunday
    sign_ups: int
    bookings: int
    check_ins: int


def visits_by_day(db: Session, today: date) -> list[Day]:
    """The last 30 days, today included; a day with no row had no visits."""
    first = today - timedelta(days=DAYS - 1)
    stored = {
        row.day: row for row in db.scalars(select(DailyVisits).where(DailyVisits.day.between(first, today)))
    }
    days = [first + timedelta(days=n) for n in range(DAYS)]
    return [Day(d, stored[d].views, stored[d].visitors) if d in stored else Day(d, 0, 0) for d in days]


def _sunday(day: date) -> date:
    return day - timedelta(days=(day.weekday() + 1) % 7)  # Monday is 0


def _real_person() -> ColumnElement[bool]:
    """Not one of the demo's made-up students, nor a shared demo user. Someone
    who joined the demo campus with their own account is a real person."""
    demo = select(UserIdentity.id).where(UserIdentity.user_id == User.id, UserIdentity.provider == AuthProvider.DEMO)
    return ~User.simulated & ~demo.exists()


def use_by_week(db: Session, now: datetime) -> list[Week]:
    this_week = _sunday(local_day(now))
    weeks = [this_week - timedelta(weeks=n) for n in reversed(range(WEEKS))]
    since = datetime.combine(weeks[0], time(), SITE_TIMEZONE)

    def count(moment: Any, *joins: Any, where: tuple[ColumnElement[bool], ...] = ()) -> Counter[date]:
        """How many rows per week, by the time in `moment`."""
        day = cast(func.timezone(SITE_TIMEZONE.key, moment), Date)
        query = select(day, func.count()).select_from(User)
        for model in joins:
            query = query.join(model, model.user_id == User.id)
        query = query.where(_real_person(), moment >= since, moment <= now, *where).group_by(day)
        found: Counter[date] = Counter()
        for on, how_many in db.execute(query):
            found[_sunday(on)] += how_many
        return found

    sign_ups = count(User.created_at)
    bookings = count(Booking.starts_at, Booking, where=(Booking.status.not_in(NOT_USED),))
    check_ins = count(CheckIn.started_at, CheckIn)
    return [Week(w, sign_ups[w], bookings[w], check_ins[w]) for w in weeks]
