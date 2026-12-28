"""The site was opened: add one to today's count (app/usage.py).

The browser says one thing, whether this is its first visit today, which it
knows from a date it keeps itself (frontend src/logic/visit.ts). Anyone may
call it, so it is limited; the numbers are a good estimate, not a proof.
"""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, ConfigDict, StrictBool
from sqlalchemy.orm import Session

from app.api.deps import get_session
from app.clock import get_now
from app.ratelimit import per_ip
from app.usage import count_visit, local_day

router = APIRouter(tags=["visits"])

# A whole campus may share one address, so an address gets room; the total
# keeps a flood from writing to the database without end. A minute only, no
# daily limit: that one would hold every visitor's address for a day.
PER_MINUTE = 60
visit_limit = per_ip("visits", limit=PER_MINUTE, window_seconds=60, total_limit=600, evict=True)


class VisitIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    first_today: StrictBool


@router.post("/visits", status_code=204, dependencies=[Depends(visit_limit)])
def record_visit(
    body: VisitIn, db: Annotated[Session, Depends(get_session)], now: Annotated[datetime, Depends(get_now)]
) -> Response:
    count_visit(db, local_day(now), body.first_today)
    db.commit()
    return Response(status_code=204)
