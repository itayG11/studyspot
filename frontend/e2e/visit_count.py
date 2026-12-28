"""Prints today's visit count, "<views> <visitors>", for the e2e test: the
page that shows it is the system admin's, whom the demo does not have.

Run from backend/: python <this file>
"""

from datetime import UTC, datetime

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import DailyVisits
from app.usage import local_day

with Session(create_engine(get_settings().database_url)) as db:
    row = db.get(DailyVisits, local_day(datetime.now(UTC)))
    print(row.views if row else 0, row.visitors if row else 0)
