"""How many times the site was opened (app/api/visits.py) and the system
admin's numbers page (app/usage.py). Two counters a day, nothing about who."""

import threading
from datetime import UTC, date, datetime, timedelta

import pytest
from conftest import SUNDAY_10AM, place_named
from factories import make_user
from sqlalchemy import Engine, delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import usage
from app.api import visits
from app.models import (
    AuthProvider,
    Booking,
    BookingSource,
    BookingStatus,
    CheckIn,
    CheckInEndReason,
    DailyVisits,
    User,
    UserIdentity,
    UserRole,
)

SUNDAY = date(2026, 10, 11)  # SUNDAY_10AM's day


def rows(session):
    return [(r.day, r.views, r.visitors) for r in session.scalars(select(DailyVisits).order_by(DailyVisits.day))]


def visit(client, first_today):
    return client.post("/visits", json={"first_today": first_today})


@pytest.fixture
def owner(session, braude) -> User:
    user = make_user(session, braude, "owner@gmail.com")
    user.role = UserRole.SYSTEM_ADMIN
    user.created_at = SUNDAY_10AM - timedelta(days=400)
    session.flush()
    return user


# --- counting ---


def test_a_visit_is_counted_without_signing_in(client, session):
    client.user = None
    response = visit(client, True)
    assert response.status_code == 204 and response.content == b""
    assert "set-cookie" not in response.headers
    assert visit(client, False).status_code == 204
    assert rows(session) == [(SUNDAY, 2, 1)]


def test_the_day_changes_at_midnight_in_israel_not_in_utc(client, session):
    client.clock.now = datetime(2026, 10, 11, 20, 59, tzinfo=UTC)  # 23:59 in Israel
    visit(client, True)
    client.clock.now = datetime(2026, 10, 11, 21, 0, tzinfo=UTC)  # midnight in Israel
    visit(client, True)
    assert rows(session) == [(SUNDAY, 1, 1), (date(2026, 10, 12), 1, 1)]


@pytest.mark.parametrize(
    "body", [{}, {"first_today": "maybe"}, {"first_today": 1}, {"first_today": True, "path": "/me"}, []]
)
def test_only_the_one_yes_or_no_is_accepted(client, session, body):
    assert client.post("/visits", json=body).status_code == 422
    assert rows(session) == []


def test_one_address_cannot_run_the_numbers_up(client, session):
    codes = [visit(client, True).status_code for _ in range(visits.PER_MINUTE + 1)]
    assert codes[-2:] == [204, 429]
    assert rows(session) == [(SUNDAY, visits.PER_MINUTE, visits.PER_MINUTE)]


@pytest.mark.parametrize("numbers", [(1, 2), (-1, -1)])
def test_the_database_refuses_impossible_numbers(session, numbers):
    session.add(DailyVisits(day=SUNDAY, views=numbers[0], visitors=numbers[1]))
    with pytest.raises(IntegrityError):
        session.flush()
    session.rollback()


def test_visits_at_the_same_moment_are_all_counted(engine: Engine):
    """Real transactions, one per thread: none overwrites another's count."""
    many, day = 20, date(2001, 1, 1)
    together = threading.Barrier(many)

    def one(first: bool) -> None:
        with Session(engine) as db:
            together.wait()
            usage.count_visit(db, day, first)
            db.commit()

    threads = [threading.Thread(target=one, args=(i % 2 == 0,)) for i in range(many)]
    try:
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)
        with Session(engine) as db:
            row = db.get(DailyVisits, day)
            assert (row.views, row.visitors) == (many, many // 2)
    finally:
        with Session(engine) as db:
            db.execute(delete(DailyVisits).where(DailyVisits.day == day))
            db.commit()


# --- the numbers page ---


def test_only_the_system_admin_sees_the_numbers(client, session, braude, owner):
    admin = make_user(session, braude, "admin@braude.example")
    admin.role = UserRole.INSTITUTION_ADMIN
    for user, status in ((None, 401), (client.user, 403), (admin, 403), (owner, 200)):
        client.user = user
        assert client.get("/system/usage").status_code == status


def test_days_with_no_visits_are_there_as_zero(client, session, owner):
    session.add_all([
        DailyVisits(day=SUNDAY, views=5, visitors=3),
        DailyVisits(day=SUNDAY - timedelta(days=29), views=2, visitors=1),
        DailyVisits(day=SUNDAY - timedelta(days=30), views=99, visitors=99),  # too old
    ])
    session.flush()
    client.user = owner
    response = client.get("/system/usage")
    assert response.headers["cache-control"] == "no-store"
    days = response.json()["days"]
    assert len(days) == 30
    assert days[0] == {"day": "2026-09-12", "views": 2, "visitors": 1}
    assert days[1] == {"day": "2026-09-13", "views": 0, "visitors": 0}
    assert days[-1] == {"day": "2026-10-11", "views": 5, "visitors": 3}


def _use(session, user, place, at, status=BookingStatus.COMPLETED, simulated=False):
    """A sign-up, a booking and a check-in of this user at this time."""
    user.created_at = at
    session.add(Booking(
        institution_id=user.institution_id, user_id=user.id, place_id=place.id,
        starts_at=at, ends_at=at + timedelta(hours=1), status=status, source=BookingSource.ADVANCE,
    ))
    session.add(CheckIn(
        institution_id=user.institution_id, user_id=user.id, place_id=place.id,
        started_at=at, expires_at=at + timedelta(hours=1), ended_at=at + timedelta(hours=1),
        end_reason=CheckInEndReason.EXPIRED, simulated=simulated,
    ))
    session.flush()


def test_real_use_by_week_without_the_demo_users(client, session, braude, owner):
    room = place_named(braude, *_a_room(braude))
    client.user.created_at = SUNDAY_10AM - timedelta(days=400)
    real = make_user(session, braude, "real@gmail.com")
    session.add(UserIdentity(user_id=real.id, provider=AuthProvider.GOOGLE, subject="g-1"))
    demo = make_user(session, braude, "demo.student@studyspot.invalid")
    session.add(UserIdentity(user_id=demo.id, provider=AuthProvider.DEMO, subject="demo:student"))
    made_up = make_user(session, braude, "sim@studyspot.invalid")
    made_up.simulated = True
    saturday = SUNDAY_10AM - timedelta(days=1)  # the week before
    _use(session, real, room, saturday)
    _use(session, demo, room, saturday + timedelta(hours=2))
    _use(session, made_up, room, saturday + timedelta(hours=4), simulated=True)

    client.user = owner
    weeks = client.get("/system/usage").json()["weeks"]
    assert len(weeks) == 12
    assert weeks[-1] == {"week": "2026-10-11", "sign_ups": 0, "bookings": 0, "check_ins": 0}
    assert weeks[-2] == {"week": "2026-10-04", "sign_ups": 1, "bookings": 1, "check_ins": 1}
    assert sum(w["sign_ups"] + w["bookings"] + w["check_ins"] for w in weeks) == 3


def test_a_cancelled_missed_or_future_booking_is_not_use(client, session, braude, owner):
    room = place_named(braude, *_a_room(braude))
    client.user.created_at = SUNDAY_10AM - timedelta(days=400)
    for at, status in (
        (SUNDAY_10AM - timedelta(hours=3), BookingStatus.CANCELLED),
        (SUNDAY_10AM - timedelta(hours=6), BookingStatus.NO_SHOW),
        (SUNDAY_10AM + timedelta(hours=3), BookingStatus.BOOKED),
    ):
        session.add(Booking(
            institution_id=braude.id, user_id=client.user.id, place_id=room.id,
            starts_at=at, ends_at=at + timedelta(hours=1), status=status, source=BookingSource.ADVANCE,
        ))
    session.flush()
    client.user = owner
    assert sum(w["bookings"] for w in client.get("/system/usage").json()["weeks"]) == 0


def test_a_week_turns_at_saturday_midnight_in_israel_also_when_the_clock_changes(session, braude):
    # 25 Oct 2026, a Sunday: summer time ends at 02:00. Midnight before it is 21:00 UTC.
    for i, at in enumerate((datetime(2026, 10, 24, 20, 59, tzinfo=UTC), datetime(2026, 10, 24, 21, 0, tzinfo=UTC),
                            datetime(2026, 10, 31, 21, 59, tzinfo=UTC), datetime(2026, 10, 31, 22, 0, tzinfo=UTC))):
        make_user(session, braude, f"week{i}@gmail.com").created_at = at
    session.flush()
    weeks = {w.week: w.sign_ups for w in usage.use_by_week(session, datetime(2026, 11, 2, tzinfo=UTC))}
    assert [weeks[date(2026, 10, 18)], weeks[date(2026, 10, 25)], weeks[date(2026, 11, 1)]] == [1, 2, 1]


def test_many_addresses_together_have_a_ceiling_too(client, session):
    from app.ratelimit import LIMITERS

    for _ in range(600):
        LIMITERS["visits:total"].allow("all")
    assert visit(client, True).status_code == 429


def test_the_answer_holds_numbers_only(client, owner):
    client.user = owner
    body = client.get("/system/usage")
    assert set(body.json()) == {"days", "weeks"}
    assert "@" not in body.text


def _a_room(braude) -> tuple[str, str]:
    for building in braude.buildings:
        for place in building.places:
            if place.kind == "group_room":
                return building.code, place.name
    raise AssertionError("no group room in the seed")
