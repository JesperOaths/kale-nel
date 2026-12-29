"""Private phone Bingo. Only the server sees all cards and submitted answers."""
from __future__ import annotations

import hashlib
import random
import secrets
import time
import unicodedata

from prutster_questions import TIMERS, GameError, difficulty, grade, plan, settle_closest, year_prompt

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


def _generate_bingo_board() -> list[list[dict]]:
    """Build a randomized 5x5 Bingo grid (Latin square of the 5 category colors)."""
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

    def plan_round(self, fixed=None):
        s = self.s
        colors = {cell["color"] for p in self._eligible() for cell in _cells(p) if not cell["marked"]}
        if len(colors) > 1:
            colors.discard(s["bingoLastColor"])
        color = secrets.choice(sorted(colors) or list(BINGO_COLORS))
        result = plan(s, color, fixed)
        # Only a solo test can deal to one seat. There is no opponent to
        # erase or compete against, and a lone closest guess must be exact.
        if result and len(self.players) == 1 and result[1]["kind"] == "year":
            track, cat, expected = result
            family = "exact" if cat["family"] == "closest" else cat["family"]
            return track, year_prompt(cat["color"], family, erase=False), expected
        return result

    def _spin(self):
        s = self.s
        cur = s["current"]
        if "plan" in cur:
            cat, expected = cur.pop("plan")
        else:
            # A room saved before the upgrade may already have a song cued.
            result = self.plan_round(cur["track"])
            if not result:
                self._end_deck()
                return
            _, cat, expected = result
        color = cat["color"]
        s["recentQuestions"] = (s.get("recentQuestions", []) + [cat["family"]])[-4:]
        cur.update(bingoCategory=cat, bingoColor=color, expected=expected, answers={},
                   deadline=time.time() + TIMERS[difficulty(s)], pending=[], bonuses=[], erased=[])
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
        s["previousYear"] = cur["track"]["year"]
        if cur["bingoCategory"].get("family") == "closest":
            settle_closest(cur["answers"], cur["expected"])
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
            correct, bonus = grade(cur["bingoCategory"], cur["expected"], raw, s["pool"])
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
        if not self.engine._deal_bingo_round(s):
            self._end_deck()

    def _end_deck(self):
        if self.s.get("bingoSoloTest"):
            self.s.update(phase="finished", deckEnded=True, winnerId=None)
            return
        leaders = self._eligible()
        high = max(p["stats"]["bingoMarks"] for p in leaders)
        winner = secrets.choice([p for p in leaders if p["stats"]["bingoMarks"] == high])
        self.s.update(phase="finished", deckEnded=True, winnerId=winner["id"])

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
        elif op in ("bingo_start", "bingo_test_start") and s["phase"] == "bingo_lobby":
            if data.get("revision") != s["revision"]:
                raise GameError("The roster changed. Check who joined before starting.")
            if op == "bingo_test_start":
                if len(self.players) != 1:
                    raise GameError("Exactly one player must join for a solo test.")
            elif len(self.players) < 2:
                raise GameError("At least two players must join.")
            dealt = []
            for p in self.players:
                board = _generate_bingo_board()
                while board in dealt:
                    board = _generate_bingo_board()
                p["bingoBoard"] = board
                dealt.append(board)
            if not self.engine._deal_bingo_round(s):
                raise GameError("Broaden the filters to include more distinct songs.")
            if op == "bingo_test_start":
                s.update(bingoSoloTest=True, bingoErase=False)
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
        public.update(bingoSoloTest=s.get("bingoSoloTest", False),
                      bingoDifficulty=difficulty(s), bingoErase=s.get("bingoErase", True),
                      answerSeconds=TIMERS[difficulty(s)])
        eligible = [p["id"] for p in self._eligible()]
        revealed = phase in ("bingo_reveal", "finished")
        waiting = set(cur.get("pending", [])) | set(cur.get("bonuses", []))
        answers = cur.get("answers", {})
        current = {"bingoCategory": cur.get("bingoCategory")}
        if not player and phase in ("bingo_listen", "bingo_reveal"):
            current["audioTicket"] = cur["ticket"]
        if revealed and "expected" in cur:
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
            if revealed and "expected" in cur:
                me.update(answer=answers.get(pid, {}).get("value"),
                          mayPlace=pid in cur["pending"], mayErase=pid in cur["bonuses"],
                          erased=cur["erased"].count(pid),
                          lastMark=cur["markedThisRound"].get(pid),
                          winningLines=_bingo_winning_lines(player["bingoBoard"]))
            public["me"] = me
        return public
