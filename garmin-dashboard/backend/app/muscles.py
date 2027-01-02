"""Ordnet Garmins Übungskategorien Muskelgruppen zu.

Garmin nennt pro Satz nur die Übung, keine Muskeln. Die Zuordnung stammt daher von hier.
"""

from typing import Any

# Kategorie: (deutscher Name, Hauptmuskeln, mitbeanspruchte Muskeln)
CATEGORIES: dict[str, tuple[str, tuple[str, ...], tuple[str, ...]]] = {
    "BENCH_PRESS": ("Bankdrücken", ("chest",), ("triceps", "shoulders")),
    "CALF_RAISE": ("Wadenheben", ("calves",), ()),
    "CARRY": ("Tragen", ("forearms", "traps"), ("abs", "obliques")),
    "CHOP": ("Holzhacker", ("obliques",), ("abs", "shoulders")),
    "CORE": ("Rumpf", ("abs", "obliques"), ("lower_back",)),
    "CRUNCH": ("Crunch", ("abs",), ("obliques",)),
    "CURL": ("Bizepscurl", ("biceps",), ("forearms",)),
    "DEADLIFT": ("Kreuzheben", ("hamstrings", "glutes", "lower_back"), ("traps", "lats", "forearms")),
    "FLYE": ("Fliegende", ("chest",), ("shoulders",)),
    "HIP_RAISE": ("Hüftheben", ("glutes",), ("hamstrings",)),
    "HIP_STABILITY": ("Hüftstabilität", ("glutes",), ("adductors", "abs")),
    "HIP_SWING": ("Kettlebell-Swing", ("glutes", "hamstrings"), ("lower_back", "shoulders")),
    "HYPEREXTENSION": ("Rückenstrecker", ("lower_back",), ("glutes", "hamstrings")),
    "LATERAL_RAISE": ("Seitheben", ("shoulders",), ("traps",)),
    "LEG_CURL": ("Beinbeuger", ("hamstrings",), ("calves",)),
    "LEG_RAISE": ("Beinheben", ("abs",), ("obliques",)),
    "LUNGE": ("Ausfallschritt", ("quads", "glutes"), ("hamstrings", "adductors")),
    "OLYMPIC_LIFT": ("Olympisches Heben", ("quads", "glutes", "traps"), ("shoulders", "hamstrings", "lower_back")),
    "PLANK": ("Plank", ("abs",), ("obliques", "shoulders")),
    "PLYO": ("Sprungübung", ("quads", "calves"), ("glutes",)),
    "PULL_UP": ("Klimmzug / Latzug", ("lats",), ("biceps", "forearms")),
    "PUSH_UP": ("Liegestütz", ("chest",), ("triceps", "shoulders", "abs")),
    "ROW": ("Rudern", ("lats", "traps"), ("biceps", "shoulders")),
    "SHOULDER_PRESS": ("Schulterdrücken", ("shoulders",), ("triceps", "traps")),
    "SHOULDER_STABILITY": ("Schulterstabilität", ("shoulders",), ("traps",)),
    "SHRUG": ("Schulterheben", ("traps",), ("forearms",)),
    "SIT_UP": ("Sit-up", ("abs",), ("obliques",)),
    "SQUAT": ("Kniebeuge / Beinpresse", ("quads", "glutes"), ("hamstrings", "adductors")),
    "TOTAL_BODY": ("Ganzkörper", ("quads", "chest", "abs"), ("glutes", "shoulders", "triceps")),
    "TRICEPS_EXTENSION": ("Trizepsstrecken", ("triceps",), ()),
    "BATTLE_ROPE": ("Battle Rope", ("shoulders", "forearms"), ("abs",)),
}


def label(category: str) -> str:
    known = CATEGORIES.get(category)
    return known[0] if known else category.replace("_", " ").capitalize()


def trained(exercises: list[dict[str, Any]]) -> dict[str, list[str]]:
    """Muskeln nach Haupt- und Nebenbeanspruchung, ohne Überschneidung."""
    primary: set[str] = set()
    secondary: set[str] = set()
    for exercise in exercises:
        _, main, extra = CATEGORIES.get(exercise["category"], ("", (), ()))
        primary.update(main)
        secondary.update(extra)
    return {"primary": sorted(primary), "secondary": sorted(secondary - primary)}
