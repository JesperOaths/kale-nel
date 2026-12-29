"""Question selection and grading for phone Bingo. Only the prompt is public."""
from __future__ import annotations

import json
import random
import re
import secrets
import unicodedata
from datetime import date
from functools import lru_cache
from pathlib import Path

from prutster_catalog import strip_title_noise


class GameError(ValueError):
    pass


TIMERS = {"casual": 30, "classic": 25, "expert": 20}
# Prefer a color's usual themes. All colors remain playable with narrow filters.
THEMES = {
    "casual": {
        "green": ("act", "artistChoice", "dutch"),
        "pink": ("before", "recent", "previous"),
        "yellow": ("decade", "half", "yearChoice"),
        "blue": ("titleChoice", "artistChoice", "collaboration"),
        "orange": ("within5", "closest"),
    },
    "classic": {
        "green": ("act", "artistChoice", "dutch", "collaboration"),
        "pink": ("before", "previous", "recent"),
        "yellow": ("decade", "half", "yearChoice"),
        "blue": ("within4", "titleChoice", "artistChoice"),
        "orange": ("within2", "within3", "closest"),
    },
    "expert": {
        "green": ("title",),
        "pink": ("exact", "previous"),
        "yellow": ("artist",),
        "blue": ("half", "yearChoice", "decade"),
        "orange": ("within1", "closest"),
    },
}

# Explicit catalog credits, not guesses from punctuation or genre. Joint credits
# count as multiple acts. Established duos count as one group. Origin questions
# use a smaller allowlist for BOTH outcomes; unlisted is never a negative.
_CREDITS = {
    key: {name.strip().casefold() for name in names}
    for key, names in json.loads(Path(__file__).with_name("prutster_artists.json")
                                 .read_text(encoding="utf-8")).items()
}
ACTS = {artist: kind for kind in ("solo", "group", "collaboration") for artist in _CREDITS[kind]}
ORIGINS = {artist: kind for kind in ("dutch", "international") for artist in _CREDITS[kind]}


@lru_cache(maxsize=8192)
def _text(value):
    clean = value.casefold().replace("&", " and ").replace("ø", "o")
    if clean in ("p!nk", "ch!pz"):
        clean = clean.replace("!", "i")
    return "".join(c for c in unicodedata.normalize("NFKD", clean) if c.isalnum())


# Full names and unambiguous stage names only, never arbitrary initials/prefixes.
_ALIASES = {}
for names in (
    ("Red Hot Chili Peppers", "RHCP"), ("Michael Jackson", "MJ"),
    ("Creedence Clearwater Revival", "CCR"), ("Guns N' Roses", "GNR"),
    ("Electric Light Orchestra", "ELO"), ("Backstreet Boys", "BSB"),
    ("The Notorious B.I.G.", "Biggie", "Biggie Smalls", "Notorious BIG"),
    ("2Pac", "Tupac", "Tupac Shakur"), ("Jay-Z", "JAY Z"),
    ("Snoop Dogg", "Snoop Doggy Dogg"), ("Puff Daddy", "P. Diddy", "Diddy"),
    ("Kanye West", "Ye"), ("Eminem", "Slim Shady", "Marshall Mathers"),
    ("Jennifer Lopez", "J.Lo"), ("Justin Timberlake", "JT"),
    ("The Weeknd", "Weeknd", "The Weekend"), ("The Black Eyed Peas", "Black Eyed Peas", "BEP"),
):
    for name in names:
        _ALIASES[_text(name)] = _text(names[0])


@lru_cache(maxsize=8192)
def canonical(field, value):
    if field == "title":
        return _text(strip_title_noise(value) or value)
    name = _text(value)
    if name in _ALIASES:
        return _ALIASES[name]
    return _text(re.sub(r"^the\s+", "", value.strip(), flags=re.I))


def _minor_typo(a, b):
    """At most one edit or adjacent swap. Don't blur short names or numbers."""
    if min(len(a), len(b)) < 5 or abs(len(a) - len(b)) > 1:
        return False
    if re.findall(r"\d+", a) != re.findall(r"\d+", b):
        return False
    if len(a) < len(b):
        a, b = b, a
    i = next((i for i in range(len(b)) if a[i] != b[i]), len(b))
    if len(a) != len(b):
        return a[i+1:] == b[i:]
    return a[i+1:] == b[i+1:] or a[i:i+2][::-1] + a[i+2:] == b[i:]


def _matches(field, expected, answer, pool):
    guess = _text(answer)
    target = canonical(field, expected)
    # Only the catalog's own title may contain a removable suffix. Do not
    # strip arbitrary extra guesses that a player appends to their submission.
    key = canonical(field, answer) if field == "artist" else guess
    if not key:
        return False
    if key == target or guess == _text(expected):
        return True
    if not _minor_typo(key, target):
        return False
    if field == "artist" and answer.strip().casefold() in ACTS:
        return False
    # A typo cannot stand in for two different answers in this deck.
    for t in pool:
        other = canonical(field, t[field])
        if other != target and (key == other or _minor_typo(key, other)):
            return False
    return True


def grade(cat, expected, answer, pool=()):
    if not isinstance(answer, str) or not 1 <= len(answer.strip()) <= 160:
        raise GameError("Enter one answer.")
    answer = answer.strip()
    if "choices" in cat:
        if answer not in cat["choices"]:
            raise GameError("Pick one of the displayed answers.")
        return answer == expected, False
    if cat["kind"] == "year":
        if not re.fullmatch(r"[0-9]{4}", answer) or not 1940 <= int(answer) <= 2029:
            raise GameError("Enter a year from 1940 to 2029.")
        diff = abs(int(answer) - int(expected))
        return diff <= cat["margin"], diff == 0 and cat["exactBonus"]
    return _matches(cat["kind"], expected, answer, pool), False


def settle_closest(answers, expected):
    """Grade together only at reveal. A lone or identical guess must be exact."""
    distances = {pid: abs(int(a["value"]) - int(expected)) for pid, a in answers.items()}
    contested = len({a["value"] for a in answers.values()}) > 1
    best = min(distances.values(), default=0) if contested else 0
    for pid, answer in answers.items():
        answer["correct"] = distances[pid] == best


def fair_margin(years, margin):
    """No single guess may cover more than 70% of remaining tracks.

    A guess with tolerance m covers an inclusive interval of width 2m.
    Test the densest interval, not just the minimum and maximum release years.
    """
    left = 0
    for right, year in enumerate(years):
        while year - years[left] > 2 * margin:
            left += 1
        if 10 * (right - left + 1) > 7 * len(years):
            return False
    return len(years) > 1


def year_prompt(color, family, erase):
    margin = int(family[-1]) if family.startswith("within") else 0
    bonus = erase and margin > 0
    if family == "closest":
        name = "Closest year"
        prompt = "Guess the release year. Closest wins, including ties. If all guesses match, only the exact year wins."
    elif margin:
        name = f"Within ±{margin} " + ("year" if margin == 1 else "years")
        prompt = f"Guess the release year within {margin} " + ("year." if margin == 1 else "years.")
        if bonus:
            prompt += " Exact year earns an erase."
    else:
        name, prompt = "Exact year", "What year was this song released?"
    return dict(kind="year", color=color, family=family, name=name, prompt=prompt,
                margin=margin, exactBonus=bonus)


def _grouped(tracks, answer):
    groups = {}
    for track in tracks:
        value = answer(track)
        if value is not None:
            groups.setdefault(value, []).append(track)
    return groups


def _select(groups, fixed):
    # Draw an outcome first so even a rare Yes is as likely as a No.
    if len(groups) < 2:
        return None
    if fixed is not None:
        return next(((key, fixed) for key, items in groups.items() if fixed in items), None)
    answer = secrets.choice(list(groups))
    return answer, secrets.choice(groups[answer])


def _act_answer(family, track):
    credit = track["artist"].strip().casefold()
    if family == "dutch":
        return {"dutch": "Yes", "international": "No"}.get(ORIGINS.get(credit))
    kind = ACTS.get(credit)
    if not kind:
        return None
    if family == "act":
        return "Solo" if kind == "solo" else "Group / duet"
    return "Yes" if kind == "collaboration" else "No"


def _try(family, color, tracks, years, session, fixed, short=False):
    level = difficulty(session)
    cat = dict(family=family, kind="choice", color=color, exactBonus=False)
    if family.startswith("within") or family in ("exact", "closest"):
        cat = year_prompt(color, family, session.get("bingoErase", True) and not session["bingoTiebreakIds"])
        if not fair_margin(years, cat["margin"]) or (family == "closest" and len(set(years)) < 4):
            return None
        track = fixed or secrets.choice(tracks)
        return track, cat, str(track["year"])

    if family in ("artist", "title", "artistChoice", "titleChoice", "yearChoice"):
        field = family.removesuffix("Choice")

        def key(t):
            value = str(t[field]).strip()
            if not value or len(value) > 160:
                return None
            return value if field == "year" else canonical(field, value) or None

        groups = _grouped(tracks, key)
        chosen = _select(groups, fixed)
        if not chosen:
            return None
        correct, track = chosen
        expected = str(track[field]).strip()
        name, prompt = {
            "artist": ("Artist", "Who is the credited artist or band?"),
            "title": ("Song title", "What is the song title?"),
            "year": ("Release year", "Which year was this song released in?"),
        }[field]
        cat.update(name=name, prompt=prompt)
        if family.endswith("Choice"):
            n = 3 if level == "casual" else 4
            if len(groups) < n:
                if not short:
                    return None
                n = len(groups)
            others = random.sample([k for k in groups if k != correct], n - 1)
            cat["choices"] = [expected] + [str(secrets.choice(groups[k])[field]).strip() for k in others]
            random.shuffle(cat["choices"])
        else:
            cat["kind"] = field
        return track, cat, expected

    if family in ("act", "collaboration", "dutch"):
        if family == "dutch" and any(g.casefold() == "dutch" for g in session["genres"]):
            return None
        name, prompt = {
            "act": ("Solo or group", "Is the credited act a solo artist or a group / duet?"),
            "collaboration": ("Collaboration", "Does the artist credit list separate acts together? Regular duos and bands count as one act."),
            "dutch": ("Dutch act", "Is the credited artist or group Dutch?"),
        }[family]
        groups = _grouped(tracks, lambda t: _act_answer(family, t))
        choices = ["Solo", "Group / duet"] if family == "act" else ["Yes", "No"]
    elif family in ("decade", "half"):
        if family == "decade":
            name, prompt = "Decade", "Which decade was this song released in?"
            groups = _grouped(tracks, lambda t: str(t["year"] // 10 * 10) + "s")
            cat["kind"] = "decade"
        else:
            name, prompt = "Half-decade", "Which half of its decade was this song released in?"
            groups = _grouped(tracks, lambda t: "First · 0–4" if t["year"] % 10 < 5 else "Second · 5–9")
        choices = sorted(groups)
    else:
        choices = ["Yes", "No"]
        if family == "previous":
            last = session.get("previousYear")
            if not last:
                return None
            name, prompt = "Previous song", f"Was this released before the previous song ({last})?"
            groups = _grouped(tracks, lambda t: None if t["year"] == last else
                              "Yes" if t["year"] < last else "No")
        elif family == "recent":
            first = date.today().year - 9
            name, prompt = "Last ten years", f"Was this released in {first} or later?"
            groups = _grouped(tracks, lambda t: "Yes" if t["year"] >= first else "No")
        elif family == "before":
            splits = [y for y in range(1945, 2030, 5) if years[0] < y <= years[-1]]
            if not splits:
                return None
            cutoff = secrets.choice(splits)
            name, prompt = "Before or after", f"Was this song released before {cutoff}?"
            groups = _grouped(tracks, lambda t: "Yes" if t["year"] < cutoff else "No")
        else:
            raise ValueError(f"Unknown Bingo question {family}")
    chosen = _select(groups, fixed)
    if not chosen:
        return None
    expected, track = chosen
    cat.update(name=name, prompt=prompt, choices=choices)
    return track, cat, expected


def difficulty(session):
    return session.get("bingoDifficulty", "expert" if session.get("bingoSide") == "b" else "classic")


def plan(session, color, fixed=None):
    """Use only the filtered, unplayed deck, including a pre-dealt v2 song."""
    used = set(session["usedShas"])
    tracks = [t for t in session["pool"] if t["sha256"] not in used]
    if fixed is not None:
        tracks.append(fixed)
    if len(tracks) < 2:
        return None
    years = sorted(t["year"] for t in tracks)
    level = difficulty(session)
    primary = list(THEMES[level][color])
    backup = (["artist", "title", "exact"] if level == "expert" else
              ["artistChoice", "titleChoice", "yearChoice", "half", "before"])
    short = ["artistChoice", "titleChoice", "yearChoice"]
    for families, allow_short in ((primary, False), (backup, False), (short, True)):
        random.shuffle(families)
        recent = session.get("recentQuestions", [])
        families.sort(key=lambda f: recent.index(f) + 1 if f in recent else 0)
        for family in families:
            result = _try(family, color, tracks, years, session, fixed, short=allow_short)
            if result:
                return result
    return None
