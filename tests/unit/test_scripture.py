"""Turning chosen verses into the phrases a lectio shows. The text is invented."""

from praystill.services.scripture import phrases_of, verse_lines


def prose(text: str) -> list[dict]:
    return [{"text": text, "indent": False}]


def texts(lines: list[dict]) -> list[str]:
    return [p["text"] for p in phrases_of(lines)]


def test_prose_breaks_after_punctuation_and_before_a_joiner_in_long_phrases() -> None:
    assert texts(
        prose(
            "Walk with me, all who are tired of the road, "
            "and I will sit with you by the river while the lamps burn low."
        )
    ) == [
        "Walk with me,",
        "all who are tired of the road,",
        "and I will sit with you by the river",
        "while the lamps burn low.",
    ]


def test_a_short_fragment_joins_a_neighbour_without_crossing_a_sentence() -> None:
    assert texts(prose("Then she said, “Look up. Behold, the lamps are lit.”")) == [
        "Then she said, “Look up.",
        "Behold, the lamps are lit.”",
    ]


def test_quotes_whose_partner_is_outside_the_verses_are_dropped() -> None:
    lines = prose("the bread is warm and the door is open.”")
    assert texts(lines) == ["the bread is warm and the door is open."]


def test_a_doubled_closing_quote_in_the_source_is_dropped_with_its_partner() -> None:
    # Matthew 6:34 as the BSB source writes it, closing a quote opened earlier.
    content = [
        "Therefore do not worry about tomorrow, for tomorrow will worry about "
        "itself. Today has enough trouble of its own.’’"
    ]
    assert texts(verse_lines(content))[-1] == "Today has enough trouble of its own."
    # ’’’ is a single quote nested in a double; both were opened earlier.
    assert verse_lines(["be exposed on it.’’’"])[0]["text"] == "be exposed on it.’”"
    assert texts(prose("be exposed on it.’’’")) == ["be exposed on it."]


def test_single_quotes_balance_without_touching_apostrophes() -> None:
    assert texts(prose("leave my father’s house and the elders’ gate.’")) == [
        "leave my father’s house and the elders’ gate."
    ]
    assert texts(prose("The keeper said, ‘Go in by the gate.’ So we went in.")) == [
        "The keeper said,",
        "‘Go in by the gate.’",
        "So we went in.",
    ]


def test_poetry_keeps_its_lines_and_indents() -> None:
    lines = [
        {"text": "The hills are quiet tonight,", "indent": False},
        {"text": "and the wind has gone to sleep.", "indent": True},
    ]
    assert phrases_of(lines) == lines


def test_poetry_broken_at_a_footnote_is_put_back_together() -> None:
    lines = [
        {"text": "Happy", "indent": False},
        {"text": "are those who wait,", "indent": False},
        {"text": "in the garden as", "indent": True},
        {"text": "Bread", "indent": False},
        {"text": "and salt for the", "indent": True},
        {"text": "road.", "indent": True},
        {"text": "’", "indent": True},
        {"text": "Sing now.", "indent": False},
    ]
    assert phrases_of(lines) == [
        {"text": "Happy are those who wait,", "indent": False},
        {"text": "in the garden as", "indent": True},
        {"text": "Bread and salt for the road.", "indent": False},
        {"text": "Sing now.", "indent": False},
    ]


def test_prose_that_introduces_poetry_is_still_split() -> None:
    prose = (
        "The keeper walked down to the harbor at dusk, and he sang to the boats there."
    )
    lines = [
        {"text": prose, "indent": False},
        {"text": "Come home, little boats,", "indent": False},
        {"text": "the water is dark.", "indent": True},
    ]
    assert [p["text"] for p in phrases_of(lines)] == [
        "The keeper walked down to the harbor at dusk,",
        "and he sang to the boats there.",
        "Come home, little boats,",
        "the water is dark.",
    ]


def test_verses_drop_superscriptions_and_footnote_markers() -> None:
    content = [
        {"text": "A song for the evening.", "descriptive": True},
        {"lineBreak": True},
        {"text": "The hills are quiet,", "poem": 1},
        {"text": "the wind asleep.", "poem": 2},
    ]
    assert verse_lines(content) == [
        {"text": "The hills are quiet,", "indent": False},
        {"text": "the wind asleep.", "indent": True},
    ]
    assert verse_lines(["The door ", {"noteId": 4}, "is open ."]) == [
        {"text": "The door is open.", "indent": False}
    ]
