"""Private phone Bingo. Only the server sees all cards and submitted answers."""
from __future__ import annotations

import hashlib
import random
import re
import secrets
import time
import unicodedata

from prutster_catalog import strip_title_noise

BINGO_COLORS = ("green", "pink", "yellow", "blue", "orange")
BINGO_CATEGORIES = {
    "a": {
        "green": {"color": "green", "name": "Solo or Group?", "prompt": "Is the song by a solo artist, or a band / group / duet?", "exactBonus": False},
        "pink": {"color": "pink", "name": "Before or After 2000?", "prompt": "Was this song released before 2000, or in 2000 or later?", "exactBonus": False},
        "yellow": {"color": "yellow", "name": "Decade", "prompt": "Which decade was this song released in? (e.g. 80s, 90s)", "exactBonus": False},
        "blue": {"color": "blue", "name": "Within ±4 Years", "prompt": "Guess the release year within 4 years! Exact year = erase 1 opponent ✕.", "exactBonus": True, "margin": 4},
        "orange": {"color": "orange", "name": "Within ±2 Years", "prompt": "Guess the release year within 2 years! Exact year = erase 1 opponent ✕.", "exactBonus": True, "margin": 2},
    },
    "b": {
        "green": {"color": "green", "name": "Song Title", "prompt": "Write or name the exact song title!", "exactBonus": False},
        "yellow": {"color": "yellow", "name": "Artist / Band", "prompt": "Write or name the exact artist or band!", "exactBonus": False},
        "pink": {"color": "pink", "name": "Exact Year", "prompt": "Name the exact release year (0-year margin)!", "exactBonus": False, "margin": 0},
        "blue": {"color": "blue", "name": "Decade", "prompt": "Which decade was this song released in?", "exactBonus": False},
        "orange": {"color": "orange", "name": "Within ±3 Years", "prompt": "Guess the release year within 3 years! Exact year = erase 1 opponent ✕.", "exactBonus": True, "margin": 3},
    },
}


class GameError(ValueError):
    pass


def _generate_bingo_board() -> list[list[dict]]:
    """Build a randomized 5x5 Hitster Bingo grid (Latin square of the 5 category colors)."""
    base = list(BINGO_COLORS)
    random.shuffle(base)
    row_shifts = list(range(5))
    col_order = list(range(5))
    random.shuffle(row_shifts)
    random.shuffle(col_order)
    board: list[list[dict]] = []
    for r_idx, shift in enumerate(row_shifts):
        row = []
        for c_idx, c_base in enumerate(col_order):
            row.append({
                "r": r_idx,
                "c": c_idx,
                "color": base[(c_base + shift) % 5],
                "marked": False,
            })
        board.append(row)
    return board


def _bingo_winning_lines(board: list[list[dict]] | None) -> list[list[list[int]]]:
    """Return all completed 5-cell rows, columns, and main diagonals on a Bingo board."""
    if not board or len(board) != 5:
        return []
    lines: list[list[list[int]]] = []
    for r in range(5):
        if all(board[r][c]["marked"] for c in range(5)):
            lines.append([[r, c] for c in range(5)])
    for c in range(5):
        if all(board[r][c]["marked"] for r in range(5)):
            lines.append([[r, c] for r in range(5)])
    if all(board[i][i]["marked"] for i in range(5)):
        lines.append([[i, i] for i in range(5)])
    if all(board[i][4 - i]["marked"] for i in range(5)):
        lines.append([[i, 4 - i] for i in range(5)])
    return lines



ANSWER_SECONDS = 25
PLACE_SECONDS = 15
ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def new_room_code(sessions):
    taken = {s.get("roomCode") for s in sessions}
    while True:
        code = "".join(secrets.choice(ROOM_ALPHABET) for _ in range(6))
        if code not in taken:
            return code


def phone_digest(token):
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def _text(value):
    clean = unicodedata.normalize("NFKD", value.casefold().replace("&", " and "))
    return "".join(c for c in clean if c.isalnum())


# The library has artist credits but no artist-type field. Only ask Solo or
# Group for known credits. Never infer a band from spaces or a leading "The".
def _credits(names):
    return {name.strip().casefold() for name in names.split("|")}


SOLO = _credits(
    "Bruno Mars|The Weeknd|Drake|Rihanna|Lady Gaga|Eminem|Calvin Harris|Billie Eilish|"
    "Beyoncé|Taylor Swift|Justin Bieber|Marco Borsato|Katy Perry|Ed Sheeran|Britney Spears|"
    "Adele|Kendrick Lamar|Elton John|Dua Lipa|David Guetta|Ariana Grande|Shawn Mendes|"
    "Shakira|Sam Smith|Post Malone|Olivia Rodrigo|Michael Jackson|Doja Cat|Bad Bunny|50 Cent|"
    "USHER|SZA|Kylie Minogue|Justin Timberlake|Harry Styles|DJ Khaled|Cyndi Lauper|"
    "Charlie Puth|Camila Cabello|Bruce Springsteen|Billy Joel|Avril Lavigne|Avicii|Alicia Keys|"
    "Travis Scott|Tina Turner|The Notorious B.I.G.|Sia|Sean Paul|Robbie Williams|Pitbull|"
    "P!nk|Nelly Furtado|Nas|Miley Cyrus|Mariah Carey|Lil Nas X|Kygo|Kanye West|Jennifer Lopez|"
    "JAŸ-Z|Guus Meeuwis|Future|Flo Rida|Falco|Elvis Presley|Donna Summer|Dolly Parton|"
    "Diana Ross|David Bowie|Ciara|Christina Aguilera|Bob Dylan|Bill Withers|Bebe Rexha|"
    "Barry White|André Hazes|Amy Winehouse|2Pac|ZAYN|Youssou N'Dour|Will Smith|Whitney Houston|"
    "Tyla|Teddy Swims|Madonna|Prince|Cher|Stevie Wonder|Bob Marley|Tom Jones|Pink"
)
GROUP = _credits(
    "ABBA|Queen|Linkin Park|Coldplay|Maroon 5|Imagine Dragons|The Beatles|Red Hot Chili Peppers|"
    "Boney M.|Bee Gees|U2|One Direction|Dire Straits|Daft Punk|Arctic Monkeys|AC/DC|"
    "The Rolling Stones|The Cure|TOTO|Suzan & Freek|Simon & Garfunkel|Nirvana|Nickelback|"
    "Metallica|Guns N' Roses|Green Day|Foo Fighters|Fleetwood Mac|Destiny's Child|Depeche Mode|"
    "Creedence Clearwater Revival|Bon Jovi|Backstreet Boys|Aqua|a-ha|Wu-Tang Clan|"
    "Twenty One Pilots|The Script|The Offspring|The Killers|The Chainsmokers|The Beach Boys|"
    "System Of A Down|Pink Floyd|Pearl Jam|Måneskin|Muse|Kings of Leon|Golden Earring|"
    "Earth, Wind & Fire|Doe Maar|Daryl Hall & John Oates|Clean Bandit|CHIC|Black Eyed Peas|"
    "Ace of Base|*NSYNC|t.A.T.u.|blink-182|Wir sind Helden|Wham!|Weezer|Volbeat|Vengaboys|"
    "The Strokes|The Police|The Neighbourhood|The Lumineers|The Cardigans|Oasis|Spice Girls"
)


def question(side, color, track):
    cat = dict(BINGO_CATEGORIES[side][color])
    year = int(track["year"])
    if "margin" in cat:
        cat["kind"] = "year"
        expected = str(year)
    elif side == "a" and color == "green":
        credit = track["artist"].strip().casefold()
        if credit in SOLO or credit in GROUP:
            cat.update(kind="choice", prompt="Is the credited act a solo artist or a group?",
                       choices=["Solo", "Group"])
            expected = "Solo" if credit in SOLO else "Group"
        else:
            cat.update(kind="choice", name="Title length", choices=["Yes", "No"],
                       prompt="Does the song title have at least three words?")
            expected = "Yes" if len(strip_title_noise(track["title"]).split()) >= 3 else "No"
    elif side == "a" and color == "pink":
        cat.update(kind="choice", name="Before 2000?", choices=["Yes", "No"],
                   prompt="Was this song released before 2000?")
        expected = "Yes" if year < 2000 else "No"
    elif side == "b" and color in ("green", "yellow"):
        field = "title" if color == "green" else "artist"
        cat.update(kind=field, prompt="What is the song title?" if field == "title"
                   else "Who is the credited artist or band?")
        expected = track[field]
    else:
        cat.update(kind="decade", prompt="Which decade was this song released in?",
                   choices=[f"{y}s" for y in range(1940, 2030, 10)])
        expected = f"{year // 10 * 10}s"
    return cat, expected


def grade(cat, expected, answer):
    """Validate the raw choice, returning (correct, earned an erasure)."""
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
    accepted = {_text(expected)}
    if cat["kind"] == "title":
        accepted.add(_text(strip_title_noise(expected)))
    return bool(_text(answer)) and _text(answer) in accepted, False


def _cells(player):
    return [cell for row in player["bingoBoard"] for cell in row]


class BingoRoom:
    """One operation under the engine's lock. Only plain session data persists."""

    def __init__(self, engine, session):
        self.engine = engine
        self.s = session
        self.players = session["players"]

    def join(self, name, digest, palette):
        if len(self.players) >= 8:
            raise GameError("This room already has eight players.")
        if not isinstance(name, str):
            raise GameError("Choose a player name.")
        name = " ".join(unicodedata.normalize("NFKC", name).split())
        if not 1 <= len(name) <= 20 or any(unicodedata.category(c).startswith("C") for c in name):
            raise GameError("Use a name of 1–20 characters.")
        if any(p["name"].casefold() == name.casefold() for p in self.players):
            raise GameError("That name is taken. Pick another.")
        slot = next(i for i in range(8) if all(p["avatar"] != i for p in self.players))
        player = dict(id=secrets.token_hex(8), name=name, color=palette[slot], avatar=slot,
                      phone=digest, bingoBoard=None, stats={"bingoMarks": 0})
        self.players.append(player)
        self.s["revision"] += 1
        return player

    def _eligible(self):
        tied = self.s["bingoTiebreakIds"]
        return [p for p in self.players if not tied or p["id"] in tied]

    def _spin(self):
        s = self.s
        cur = s["current"]
        colors = {cell["color"] for p in self._eligible() for cell in _cells(p) if not cell["marked"]}
        if len(colors) > 1:
            colors.discard(s["bingoLastColor"])
        color = secrets.choice(sorted(colors) or list(BINGO_COLORS))
        cat, expected = question(s["bingoSide"], color, cur["track"])
        cur.update(bingoCategory=cat, bingoColor=color, expected=expected, answers={},
                   deadline=time.time() + ANSWER_SECONDS, pending=[], bonuses=[], erased=[])
        s.update(phase="bingo_listen", bingoLastColor=color)

    def _options(self, player):
        color = self.s["current"]["bingoColor"]
        return [cell for cell in _cells(player) if cell["color"] == color and not cell["marked"]]

    def _targets(self, player):
        return [p for p in self.players if p != player and p["stats"]["bingoMarks"]]

    def _reveal(self, now):
        s = self.s
        cur = s["current"]
        with self.engine._cover_lock:
            cur["cover"] = self.engine._prefetched_covers.pop(cur["ticket"], None)
        s["phase"] = "bingo_reveal"
        cur["deadline"] = now + PLACE_SECONDS
        for p in self._eligible():
            pid = p["id"]
            answer = cur["answers"].get(pid)
            if answer and answer["correct"] and not s["bingoTiebreakIds"]:
                if self._options(p):
                    cur["pending"].append(pid)
                if answer["bonus"] and self._targets(p):
                    cur["bonuses"].append(pid)

    def _place(self, player, cell):
        cur = self.s["current"]
        cell["marked"] = True
        player["stats"]["bingoMarks"] += 1
        cur["markedThisRound"][player["id"]] = [cell["r"], cell["c"]]
        cur["pending"].remove(player["id"])

    def tick(self):
        """Close windows even when a host disconnects. Called on reads and writes."""
        s = self.s
        cur = s["current"]
        now = time.time()
        if s["phase"] == "bingo_listen" and (
            len(cur["answers"]) == len(self._eligible()) or now >= cur["deadline"]
        ):
            self._reveal(now)
        elif s["phase"] == "bingo_reveal" and now >= cur["deadline"] and (
            cur["pending"] or cur["bonuses"]
        ):
            for p in self.players:
                if p["id"] in cur["pending"]:
                    self._place(p, secrets.choice(self._options(p)))
            cur["bonuses"].clear()
        else:
            return False
        s["revision"] += 1
        return True

    def _controller(self, player, data):
        s = self.s
        cur = s["current"]
        pid = player["id"]
        op = data["op"]
        if "playerId" in data or player not in self._eligible():
            raise GameError("This action is not available for your seat.")
        if op == "bingo_answer" and s["phase"] == "bingo_listen":
            if pid in cur["answers"] or time.time() >= cur["deadline"]:
                raise GameError("Answers are locked.")
            raw = data.get("answer")
            correct, bonus = grade(cur["bingoCategory"], cur["expected"], raw)
            cur["answers"][pid] = dict(value=raw.strip(), correct=correct, bonus=bonus)
        elif op == "bingo_place" and s["phase"] == "bingo_reveal" and pid in cur["pending"]:
            r, c = data.get("row"), data.get("col")
            if type(r) is not int or type(c) is not int or not (0 <= r < 5 and 0 <= c < 5):
                raise GameError("Invalid square.")
            cell = player["bingoBoard"][r][c]
            if cell not in self._options(player):
                raise GameError("Choose a free square of the question color.")
            self._place(player, cell)
        elif op == "bingo_bonus" and s["phase"] == "bingo_reveal" and pid in cur["bonuses"]:
            target_id = data.get("targetPlayerId")
            if target_id is not None:
                target = next((p for p in self._targets(player) if p["id"] == target_id), None)
                if not target:
                    raise GameError("Choose an opponent with a mark.")
                cell = secrets.choice([c for c in _cells(target) if c["marked"]])
                cell["marked"] = False
                target["stats"]["bingoMarks"] -= 1
                cur["erased"].append(target_id)
            cur["bonuses"].remove(pid)
        else:
            raise GameError("That action is locked.")

    def _next(self):
        s = self.s
        cur = s["current"]
        if cur["pending"] or cur["bonuses"]:
            raise GameError("Players are still choosing their squares.")
        contenders = self._eligible()
        if s["bingoTiebreakIds"]:
            # Sudden death is decided by answers, even on a full card.
            winners = [p for p in contenders if cur["answers"].get(p["id"], {}).get("correct")] or contenders
        else:
            winners = [p for p in contenders if _bingo_winning_lines(p["bingoBoard"])]
        if len(winners) == 1:
            s.update(phase="finished", winnerId=winners[0]["id"])
            return
        s["bingoTiebreakIds"] = [p["id"] for p in winners]
        if len(s["usedShas"]) >= len(s["pool"]):
            leaders = winners or contenders
            high = max(p["stats"]["bingoMarks"] for p in leaders)
            s.update(phase="finished", deckEnded=True,
                     winnerId=secrets.choice([p for p in leaders if p["stats"]["bingoMarks"] == high])["id"])
            return
        self.engine._deal_bingo_round(s)

    def act(self, player, data):
        s = self.s
        op = data["op"]
        if type(data.get("round")) is not int or data["round"] != s["round"]:
            raise GameError("The round has changed. Refreshing…")
        if player:
            if s["phase"] == "bingo_reveal" and time.time() >= s["current"]["deadline"]:
                raise GameError("The choice window has closed.")
            self._controller(player, data)
        elif op == "bingo_close":
            s["phase"] = "closed"
        elif op == "bingo_remove" and s["phase"] == "bingo_lobby":
            self.players[:] = [p for p in self.players if p["id"] != data.get("targetPlayerId")]
        elif op == "bingo_start" and s["phase"] == "bingo_lobby":
            if data.get("revision") != s["revision"]:
                raise GameError("The roster changed. Check who joined before starting.")
            if len(self.players) < 2:
                raise GameError("At least two players must join.")
            dealt = []
            for p in self.players:
                board = _generate_bingo_board()
                while board in dealt:
                    board = _generate_bingo_board()
                p["bingoBoard"] = board
                dealt.append(board)
            self.engine._deal_bingo_round(s)
        elif op == "bingo_spin" and s["phase"] == "bingo_spin":
            self._spin()
        elif op == "bingo_next" and s["phase"] == "bingo_reveal":
            self._next()
        else:
            raise GameError("That action is locked.")
        s["revision"] += 1

    def view(self, player):
        """Whitelist fields by role and phase. Never serialize the room itself."""
        s = self.s
        phase = s["phase"]
        cur = s["current"] or {}
        public = {key: s[key] for key in (
            "mode", "version", "revision", "roomCode", "phase", "bingoSide",
            "round", "winnerId", "edition", "clipSeconds", "genres", "decades",
        )}
        eligible = [p["id"] for p in self._eligible()]
        revealed = phase in ("bingo_reveal", "finished")
        waiting = set(cur.get("pending", [])) | set(cur.get("bonuses", []))
        answers = cur.get("answers", {})
        current = {"bingoCategory": cur.get("bingoCategory")}
        if not player and phase in ("bingo_listen", "bingo_reveal"):
            current["audioTicket"] = cur["ticket"]
        if revealed:
            track = cur["track"]
            current["reveal"] = dict(title=track["title"], artist=track["artist"],
                                     year=track["year"], cover=cur.get("cover"),
                                     answer=cur["expected"])
        if phase == "bingo_listen" or (phase == "bingo_reveal" and waiting):
            current["remainingMs"] = max(0, round((cur["deadline"] - time.time()) * 1000))
        roster = []
        for p in self.players:
            pid = p["id"]
            entry = {key: p[key] for key in ("id", "name", "color", "avatar")}
            entry.update(marks=p["stats"]["bingoMarks"],
                         lines=len(_bingo_winning_lines(p["bingoBoard"])),
                         eligible=pid in eligible)
            if revealed:
                entry.update(correct=answers.get(pid, {}).get("correct"), choosing=pid in waiting)
            if not player:
                entry["answered"] = pid in answers
            roster.append(entry)
        public.update(players=roster, current=current, responseCount=len(answers),
                      eligibleCount=len(eligible), waitingCount=len(waiting),
                      tiebreak=bool(s["bingoTiebreakIds"]), deckEnded=s.get("deckEnded", False),
                      remainingDeck=len(s["pool"]) - len(s["usedShas"]))
        if player:
            pid = player["id"]
            me = dict(id=pid, board=player["bingoBoard"], submitted=pid in answers)
            if revealed:
                me.update(answer=answers.get(pid, {}).get("value"),
                          mayPlace=pid in cur["pending"], mayErase=pid in cur["bonuses"],
                          erased=cur["erased"].count(pid),
                          lastMark=cur["markedThisRound"].get(pid),
                          winningLines=_bingo_winning_lines(player["bingoBoard"]))
            public["me"] = me
        return public
