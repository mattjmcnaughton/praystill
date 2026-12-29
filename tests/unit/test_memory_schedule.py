"""The six-step schedule and how a selection is split into parts to learn."""

from datetime import date, timedelta

import pytest

from praystill.services.memory import schedule, split_parts

DAY = date(2030, 1, 15)  # fixed-date: ok (schedule takes today as an argument)


def days(n: int) -> date:
    return DAY + timedelta(days=n)


def test_learning_lights_no_pane_and_comes_back_tomorrow_however_it_went() -> None:
    for result in ("good", "nearly", "again"):
        assert schedule(0, 0, DAY, DAY, result) == (0, days(1))


@pytest.mark.parametrize(
    ("step", "expected"),
    [(0, (1, days(3))), (1, (2, days(7))), (2, (3, days(16))), (5, (6, days(180)))],
)
def test_a_clean_review_lights_the_next_pane(step: int, expected: tuple) -> None:
    assert schedule(step, 3, DAY, DAY, "good") == expected


def test_six_panes_is_the_top() -> None:
    assert schedule(6, 9, DAY, DAY, "good") == (6, days(180))


def test_a_slip_keeps_the_step_and_repeats_its_wait() -> None:
    assert schedule(2, 4, DAY, DAY, "nearly") == (2, days(7))
    assert schedule(0, 1, DAY, DAY, "nearly") == (0, days(1))


def test_needing_the_text_drops_two_panes_but_never_below_none() -> None:
    assert schedule(4, 6, DAY, DAY, "again") == (2, days(1))
    assert schedule(1, 2, DAY, DAY, "again") == (0, days(1))


def test_a_passage_late_by_more_than_its_wait_drops_a_pane_first() -> None:
    # Three panes wait 16 days. Due 16 days ago is on the edge, so no drop;
    # 17 days ago drops to two, and a clean review lights the third again.
    assert schedule(3, 5, days(-16), DAY, "good") == (4, days(35))
    assert schedule(3, 5, days(-17), DAY, "good") == (3, days(16))
    assert schedule(3, 5, days(-17), DAY, "nearly") == (2, days(7))


def test_parts_are_at_most_three_verses_and_seventy_five_words() -> None:
    assert split_parts([(v, 10) for v in range(1, 8)]) == [(1, 3), (4, 6), (7, 7)]
    # John 15:4–5 (33 and 28 words) stays one part; a third verse of 15 would
    # pass seventy-five words, so it starts the next.
    assert split_parts([(1, 33), (2, 28), (3, 15), (4, 10)]) == [(1, 2), (3, 4)]


def test_a_verse_longer_than_a_part_is_a_part_alone() -> None:
    assert split_parts([(1, 12), (2, 80), (3, 12)]) == [(1, 1), (2, 2), (3, 3)]
