"""Request and reply bodies for routines: the steps and their settings."""

from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

Part = Literal["morning", "midday", "night", "any"]


class LectioStep(BaseModel):
    practice: Literal["lectio"] = "lectio"
    minutes: Literal[10, 15, 20] = 10
    # The next of the Psalms after the last passage prayed, or choose each time.
    passage: Literal["next", "choose"] = "next"


class WordStep(BaseModel):
    practice: Literal["word"] = "word"
    minutes: Literal[1, 5, 10, 15, 20, 30] = 10
    word: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=24)
    ] = "peace"


class ExamenStep(BaseModel):
    practice: Literal["examen"] = "examen"
    pace: Literal["guided", "own"] = "guided"
    stretches: bool = False
    minutes: Literal[5, 10, 15] = 10


class MemorizeStep(BaseModel):
    practice: Literal["memorize"] = "memorize"
    # Learn today's new passage too, or only review.
    new: bool = True


class ReadStep(BaseModel):
    practice: Literal["read"] = "read"


Step = Annotated[
    LectioStep | WordStep | ExamenStep | MemorizeStep | ReadStep,
    Field(discriminator="practice"),
]


class RoutineIn(BaseModel):
    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)
    ]
    part: Part = "any"
    off: bool = False
    # The person's own dates: skipped for that day, and last prayed to the end.
    skipped_on: date | None = None
    done_on: date | None = None
    steps: list[Step] = Field(default_factory=list, max_length=8)


class RoutineOut(RoutineIn):
    id: int
