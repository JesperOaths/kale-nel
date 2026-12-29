#!/usr/bin/env python3
"""Authoritative game engine for Prutster on S21."""
from __future__ import annotations

from contextlib import closing
import copy
from functools import lru_cache
import hashlib
import hmac
import json
import os
from pathlib import Path
import random
import re
import secrets
import sqlite3
from threading import Lock, RLock, Thread
import time
import urllib.error
import urllib.parse
import urllib.request

from prutster_questions import TIMERS
from prutster_bingo import (
    BINGO_CATEGORIES, BINGO_COLORS, BingoRoom, GameError, _bingo_winning_lines,
    new_room_code, phone_digest,
)
from prutster_audio import pick_cues
from prutster_catalog import (
    _BASE_HOME,
    DEFAULT_GUILTY_JSON,
    DEFAULT_POPULAR_JSON,
    DEFAULT_PRUTSTER_DB,
    DEFAULT_TRACKS_DIR,
    enrich_track_genres,
    load_guilty_pleasure_keys,
    load_popular_keys,
    matches_deck_keys,
    norm,
)

DEFAULT_SESSIONS_DB = Path(os.environ.get(
    "PRUTSTER_SESSIONS_DB",
    str(_BASE_HOME / ".prutster" / "sessions.sqlite3"),
))
SESSION_TTL_SECONDS = 24 * 60 * 60
MAX_SESSIONS = 24
MAX_TOKENS = 5
MAX_UNDO_STEPS = 10
VALID_MODES = frozenset(("original", "pro", "expert", "coop", "two_decades", "bingo"))
VALID_EDITIONS = frozenset(("all", "normal", "popular", "guilty_pleasures"))
VALID_TARGETS = frozenset((6, 8, 10, 12))
VALID_DECADES = ("1960", "1970", "1980", "1990", "2000", "2010", "2020")
PLAYER_COLORS = (
    "#ff3b5c", "#00d2ff", "#ffb800", "#22c55e",
    "#a855f7", "#ff6b00", "#ec4899", "#3b82f6",
    "#84cc16", "#14b8a6", "#f43f5e", "#eab308",
    "#6366f1", "#f97316", "#e879f9", "#e2e8f0",
)
_TOKEN_RE = re.compile(r"^[0-9a-f]{64}$")
_TICKET_RE = re.compile(r"^[A-Za-z0-9_-]{24,48}$")
_ALLOWED_COVER_HOSTS = frozenset((
    "i.scdn.co", "image-cdn-fa.spotifycdn.com", "image-cdn.spotifycdn.com",
    "is1-ssl.mzstatic.com", "is2-ssl.mzstatic.com", "is3-ssl.mzstatic.com",
    "is4-ssl.mzstatic.com", "is5-ssl.mzstatic.com",
))


def _safe_cover_url(url: str | None) -> str | None:
    if not isinstance(url, str) or len(url) > 500:
        return None
    parts = urllib.parse.urlsplit(url)
    host = (parts.hostname or "").lower()
    if parts.scheme == "https" and (host in _ALLOWED_COVER_HOSTS or host.endswith(".mzstatic.com")):
        return url
    return None


@lru_cache(maxsize=512)
def resolve_cover_for_revealed(spotify_uri: str, artist: str, title: str) -> str | None:
    """Resolve verified HTTPS album art only after reveal (fast 2s timeout)."""
    sp = re.fullmatch(r"spotify:track:([A-Za-z0-9]{22})", str(spotify_uri or "").strip())
    if sp:
        try:
            url = "https://open.spotify.com/oembed?" + urllib.parse.urlencode(
                {"url": f"https://open.spotify.com/track/{sp.group(1)}"}
            )
            req = urllib.request.Request(url, headers={"User-Agent": "PrutsterS21/1.0"})
            with urllib.request.urlopen(req, timeout=2.0) as resp:
                data = json.load(resp)
                img = _safe_cover_url(data.get("thumbnail_url"))
                if img:
                    return img
        except (OSError, ValueError, TypeError):
            pass
    try:
        q = urllib.parse.urlencode({"term": f"{artist} {title}", "entity": "song", "limit": 1, "country": "NL"})
        req = urllib.request.Request("https://itunes.apple.com/search?" + q, headers={"User-Agent": "PrutsterS21/1.0"})
        with urllib.request.urlopen(req, timeout=2.0) as resp:
            results = json.load(resp).get("results") or []
        if results:
            art = str(results[0].get("artworkUrl100") or "").replace("100x100bb", "400x400bb")
            return _safe_cover_url(art)
    except (OSError, ValueError, TypeError):
        pass
    return None


def is_chronological_valid(timeline: list[dict], slot_index: int, year: int) -> bool:
    """Tie-friendly placement: matching an adjacent card's year is valid."""
    if not 0 <= slot_index <= len(timeline):
        return False
    left_ok = slot_index == 0 or year >= int(timeline[slot_index - 1]["year"])
    right_ok = slot_index == len(timeline) or year <= int(timeline[slot_index]["year"])
    return left_ok and right_ok


def insert_sorted_card(timeline: list[dict], card: dict) -> list[dict]:
    """Return a copy of timeline with `card` inserted in ascending chronological order."""
    updated = list(timeline)
    updated.append(card)
    updated.sort(key=lambda c: (int(c["year"]), c.get("artist", "").casefold(), c.get("title", "").casefold()))
    return updated


def _public_card(card: dict) -> dict:
    return {
        "id": card["id"],
        "title": card["title"],
        "artist": card["artist"],
        "year": int(card["year"]),
        "genres": card.get("genres", []),
        "cover": card.get("cover"),
    }


def _track_identity_key(track: dict) -> str:
    return hashlib.sha256(f"{norm(track.get('artist'))}|{norm(track.get('title'))}".encode()).hexdigest()[:20]


def _validate_adjacent_decades(raw_decades) -> list[str]:
    """Validate that a player's Two Decades choice is 2 distinct adjacent decades."""
    if not isinstance(raw_decades, list) or len(raw_decades) != 2:
        raise GameError("Each player must pick 2 adjacent decades (e.g. 80s & 90s).")
    cleaned = sorted({str(d).strip() for d in raw_decades if str(d).strip() in VALID_DECADES})
    if len(cleaned) != 2 or abs(int(cleaned[1]) - int(cleaned[0])) != 10:
        raise GameError("Each player must pick 2 adjacent decades (e.g. 80s & 90s).")
    return cleaned


class PrutsterEngine:
    """Stateful, SQLite-backed Prutster engine running on S21."""

    def __init__(
        self,
        sessions_db: Path = DEFAULT_SESSIONS_DB,
        catalog_db: Path = DEFAULT_PRUTSTER_DB,
        tracks_dir: Path = DEFAULT_TRACKS_DIR,
        cover_resolver=None,
        guilty_json: Path = DEFAULT_GUILTY_JSON,
        popular_json: Path = DEFAULT_POPULAR_JSON,
    ):
        self.sessions_db = Path(sessions_db)
        self.catalog_db = Path(catalog_db)
        self.tracks_dir = Path(tracks_dir)
        self.cover_resolver = cover_resolver or resolve_cover_for_revealed
        self.guilty_json = Path(guilty_json)
        self.popular_json = Path(popular_json)
        self._lock = RLock()
        self._cover_lock = Lock()
        self._prefetched_covers: dict[str, str | None] = {}
        self._sessions: dict[str, dict] = {}

        self.sessions_db.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        self._conn = sqlite3.connect(self.sessions_db, check_same_thread=False, timeout=20)
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                updated_at REAL NOT NULL,
                state_json TEXT NOT NULL
            )
            """
        )
        self._conn.commit()
        self._restore()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def _restore(self) -> None:
        cutoff = time.time() - SESSION_TTL_SECONDS
        rows = self._conn.execute(
            "SELECT token, state_json FROM sessions WHERE updated_at >= ? ORDER BY updated_at DESC LIMIT ?",
            (cutoff, MAX_SESSIONS),
        ).fetchall()
        for token, raw in rows:
            if not _TOKEN_RE.fullmatch(token):
                continue
            try:
                self._sessions[token] = json.loads(raw)
            except ValueError:
                continue

    def _persist(self, token: str) -> None:
        s = self._sessions[token]
        s["updatedAt"] = time.time()
        self._conn.execute(
            """
            INSERT INTO sessions(token, updated_at, state_json)
            VALUES (?, ?, ?)
            ON CONFLICT(token) DO UPDATE SET updated_at=excluded.updated_at, state_json=excluded.state_json
            """,
            (token, s["updatedAt"], json.dumps(s, separators=(",", ":"), ensure_ascii=False)),
        )
        cutoff = time.time() - SESSION_TTL_SECONDS
        self._conn.execute("DELETE FROM sessions WHERE updated_at < ?", (cutoff,))
        self._conn.commit()

    def _load_pool(self, genres: list[str], decades: list[str], edition: str = "all") -> list[dict]:
        if not self.catalog_db.is_file():
            raise GameError("Prutster song catalog is not built yet.")
        with closing(sqlite3.connect(self.catalog_db, timeout=10)) as db:
            db.row_factory = sqlite3.Row
            rows = db.execute(
                """
                SELECT sha256, catalog_id, title, artist, year, genres_json,
                       decades_json, spotify_uri, rank, duration_ms
                FROM prutster_tracks
                WHERE year IS NOT NULL
                """
            ).fetchall()

        genres_set = set(str(g).lower() for g in genres if g)
        decades_set = set(str(d) for d in decades if d)
        guilty_keys = load_guilty_pleasure_keys(self.guilty_json) if edition == "guilty_pleasures" else None
        popular_keys = load_popular_keys(self.popular_json) if edition == "popular" else None
        seen_identities: set[str] = set()
        pool: list[dict] = []

        for r in rows:
            sha = r["sha256"]
            mp3_path = self.tracks_dir / f"{sha}.mp3"
            if not mp3_path.is_file() or mp3_path.is_symlink():
                continue
            catalog_id = str(r["catalog_id"] or "")
            if edition == "normal" and (
                catalog_id.startswith("prutster-guilty:")
                or catalog_id.startswith("prutster-popular:")
            ):
                continue
            if guilty_keys is not None and not matches_deck_keys(r["artist"], r["title"], guilty_keys):
                continue
            if popular_keys is not None and not (
                catalog_id.startswith("prutster-popular:")
                or matches_deck_keys(r["artist"], r["title"], popular_keys)
            ):
                continue
            t_genres = enrich_track_genres(
                r["artist"], json.loads(r["genres_json"] or "[]"), catalog_id
            )
            y = int(r["year"])
            t_decade = str((y // 10) * 10)
            if genres_set and not (set(str(g).lower() for g in t_genres) & genres_set):
                continue
            if decades_set and t_decade not in decades_set:
                continue
            track = {
                "id": r["catalog_id"],
                "sha256": sha,
                "title": r["title"],
                "artist": r["artist"],
                "year": y,
                "genres": t_genres,
                "spotifyUri": r["spotify_uri"] or "",
                "rank": int(r["rank"] or 0),
            }
            ident = _track_identity_key(track)
            if ident in seen_identities:
                continue
            seen_identities.add(ident)
            pool.append(track)

        random.shuffle(pool)
        return pool

    def _draw_track(self, s: dict, allowed_decades: list[str] | None = None, selected=None) -> dict:
        used_shas = set(s["usedShas"])
        used_idents = set(s["usedIdents"])
        decade_filter = set(allowed_decades) if allowed_decades else None
        for track in ([selected] if selected is not None else s["pool"]):
            if track["sha256"] in used_shas:
                continue
            if decade_filter is not None:
                t_decade = str((int(track["year"]) // 10) * 10)
                if t_decade not in decade_filter:
                    continue
            ident = _track_identity_key(track)
            if ident in used_idents:
                continue
            s["usedShas"].append(track["sha256"])
            s["usedIdents"].append(ident)
            return dict(track)
        if decade_filter is not None:
            era_label = " & ".join(f"{d[2:]}s" for d in sorted(decade_filter))
            raise GameError(f"No unused songs remain for {era_label} in this filter mix!")
        raise GameError("No unused songs remain in this filter mix!")

    def _deal_mystery(self, s: dict) -> None:
        active_player = s["players"][s["activePlayerIndex"]]
        allowed_decades = active_player.get("decades") if s["mode"] == "two_decades" else None
        track = self._draw_track(s, allowed_decades=allowed_decades)
        mp3_path = self.tracks_dir / f"{track['sha256']}.mp3"
        cue1, cue2 = pick_cues(mp3_path, duration_s=s["clipSeconds"])
        ticket = secrets.token_urlsafe(24)
        s["round"] += 1
        s["phase"] = "listening"
        s["current"] = {
            "track": track,
            "ticket": ticket,
            "cueMs1": cue1,
            "cueMs2": cue2,
            "clipPart": 1,
            "placedSlot": None,
            "exactYear": None,
            "challenges": [],
            "artistTitleOk": True,
            "bonusAwarded": False,
            "coinStealPlayerId": None,
            "cover": None,
            "resolution": None,
        }
        Thread(
            target=self._prefetch_cover,
            args=(ticket, track.get("spotifyUri", ""), track.get("artist", ""), track.get("title", "")),
            daemon=True,
        ).start()

    def _deal_bingo_round(self, s: dict) -> bool:
        # Plan before cueing audio. No prompt or answer leaves the server at deal.
        if s.get("roomCode"):
            planned = BingoRoom(self, s).plan_round()
            if not planned:
                return False
            selected, category, expected = planned
            track = self._draw_track(s, selected=selected)
        else:
            track = self._draw_track(s)
        mp3_path = self.tracks_dir / f"{track['sha256']}.mp3"
        cue1, cue2 = pick_cues(mp3_path, duration_s=s["clipSeconds"])
        ticket = secrets.token_urlsafe(24)
        s["round"] += 1
        s["phase"] = "bingo_spin"
        s["current"] = {
            "track": track,
            "ticket": ticket,
            "cueMs1": cue1,
            "cueMs2": cue2,
            "clipPart": 1,
            "bingoColor": None,
            "bingoCategory": None,
            "markedThisRound": {},
            "erasedThisRound": [],
            "challenges": [],
            "cover": None,
            "resolution": None,
        }
        if s.get("roomCode"):
            s["current"]["plan"] = [category, expected]
        Thread(
            target=self._prefetch_cover,
            args=(ticket, track.get("spotifyUri", ""), track.get("artist", ""), track.get("title", "")),
            daemon=True,
        ).start()
        return True

    def _prefetch_cover(self, ticket: str, spotify_uri: str, artist: str, title: str) -> None:
        """Resolve reveal artwork asynchronously while players listen to the clip."""
        try:
            cover = self.cover_resolver(spotify_uri, artist, title)
        except Exception:
            cover = None
        with self._cover_lock:
            self._prefetched_covers[ticket] = cover
            while len(self._prefetched_covers) > 64:
                self._prefetched_covers.pop(next(iter(self._prefetched_covers)), None)

    def create_session(self, payload: dict) -> dict:
        if not isinstance(payload, dict):
            raise GameError("Invalid setup payload.")
        if payload.get("op") == "bingo_join":
            return self._join_bingo(payload)
        mode = str(payload.get("mode") or "original").lower()
        if mode not in VALID_MODES:
            raise GameError("Unsupported game mode.")
        edition = str(payload.get("edition") or "all").lower()
        if edition not in VALID_EDITIONS:
            raise GameError("Unsupported game edition.")
        bingo_side = str(payload.get("bingoSide") or "a").lower()
        if bingo_side not in ("a", "b"):
            raise GameError("Bingo board side must be 'a' or 'b'.")
        target_cards = payload.get("targetCards", 10)
        if type(target_cards) is not int or target_cards not in VALID_TARGETS:
            raise GameError("Target cards must be 6, 8, 10, or 12.")
        starting_tokens = payload.get("startingTokens", 2)
        if type(starting_tokens) is not int or not 0 <= starting_tokens <= MAX_TOKENS:
            raise GameError("Starting tokens must be 0..5.")
        clip_seconds = payload.get("clipSeconds", 30)
        if type(clip_seconds) is not int or not 20 <= clip_seconds <= 45:
            raise GameError("Clip duration must be between 20 and 45 seconds.")

        # A Bingo seat can only be created by joining from a controller.
        raw_players = [] if mode == "bingo" else payload.get("players")
        min_players = {"bingo": 0, "coop": 1}.get(mode, 2)
        if not isinstance(raw_players, list) or not min_players <= len(raw_players) <= 8:
            raise GameError(f"Choose {min_players} to 8 players.")

        players: list[dict] = []
        used_names: set[str] = set()
        for idx, p in enumerate(raw_players):
            if not isinstance(p, dict):
                raise GameError("Invalid player entry.")
            name = str(p.get("name") or f"Player {idx + 1}").strip()[:20]
            if not name:
                name = f"Player {idx + 1}"
            if name.casefold() in used_names:
                name = f"{name[:17]} #{idx + 1}"
            used_names.add(name.casefold())
            color = str(p.get("color") or PLAYER_COLORS[idx % len(PLAYER_COLORS)])
            if not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
                color = PLAYER_COLORS[idx % len(PLAYER_COLORS)]
            avatar = p.get("avatar", idx % 8)
            if type(avatar) is not int or not 0 <= avatar <= 7:
                avatar = idx % 8
            p_decades = _validate_adjacent_decades(p.get("decades")) if mode == "two_decades" else []
            players.append({
                "id": f"p{idx + 1}",
                "name": name,
                "color": color,
                "avatar": avatar,
                "decades": p_decades,
                "tokens": starting_tokens,
                "timeline": [],
                "bingoBoard": None,
                "stats": {
                    "cardsWon": 0,
                    "steals": 0,
                    "coinSteals": 0,
                    "bingoMarks": 0,
                    "tokensEarned": 0,
                    "streak": 0,
                    "bestStreak": 0,
                    "roundsPlayed": 0,
                },
            })

        genres = payload.get("genres") or []
        decades = payload.get("decades") or []
        if not isinstance(genres, list) or not isinstance(decades, list):
            raise GameError("Invalid filters.")

        pool = self._load_pool(genres, [] if mode == "two_decades" else decades, edition=edition)
        if mode == "two_decades":
            pair_groups: dict[tuple[str, str], list[dict]] = {}
            for p in players:
                key = (p["decades"][0], p["decades"][1])
                pair_groups.setdefault(key, []).append(p)
            for pair, grp in pair_groups.items():
                pair_set = set(pair)
                avail = sum(1 for t in pool if str((int(t["year"]) // 10) * 10) in pair_set)
                needed = len(grp) + target_cards + 2
                if avail < needed:
                    era_label = f"{pair[0][2:]}s–{pair[1][2:]}s"
                    who = ", ".join(gp["name"] for gp in grp)
                    raise GameError(
                        f"Only {avail} songs match {era_label} for {who} (need at least {needed}). "
                        "Broaden genres or pick different decades!"
                    )
        elif mode == "bingo":
            level = payload.get("bingoDifficulty", "expert" if bingo_side == "b" else "classic")
            if not isinstance(level, str) or level not in TIMERS:
                raise GameError("Choose Casual, Classic or Expert.")
            erase = payload.get("bingoErase", False)
            if type(erase) is not bool:
                raise GameError("Choose whether to allow erase bonuses.")
            bingo_side = "b" if level == "expert" else "a"
            min_needed = 16
            if len(pool) < min_needed:
                raise GameError(
                    f"Only {len(pool)} year-verified songs match these filters (need at least {min_needed} for Bingo)."
                )
        else:
            starter_count = 1 if mode == "coop" else len(players)
            min_needed = starter_count + target_cards + 4
            if len(pool) < min_needed:
                raise GameError(
                    f"Only {len(pool)} year-verified songs match these filters (need at least {min_needed}). "
                    "Select more genres or eras!"
                )

        with self._lock:
            while len(self._sessions) >= MAX_SESSIONS:
                # A burst of new sessions must not evict an active table.
                evictable = [key for key, game in self._sessions.items()
                             if game["phase"] in ("closed", "finished") or
                             time.time() - game["updatedAt"] > 3600 or
                             (game["phase"] == "bingo_lobby" and not game["players"])]
                if not evictable:
                    raise GameError("All tables are busy. Please try again later.")
                oldest_tok = min(evictable, key=lambda k: self._sessions[k].get("updatedAt", 0))
                self._sessions.pop(oldest_tok, None)
                self._conn.execute("DELETE FROM sessions WHERE token=?", (oldest_tok,))

            token = secrets.token_hex(32)
            s: dict = {
                "version": 1,
                "mode": mode,
                "edition": edition,
                "bingoSide": bingo_side,
                "bingoLastColor": None,
                "bingoTiebreakIds": [],
                "targetCards": target_cards,
                "startingTokens": starting_tokens,
                "clipSeconds": clip_seconds,
                "genres": [str(g) for g in genres],
                "decades": [] if mode == "two_decades" else [str(d) for d in decades],
                "pool": pool,
                "usedShas": [],
                "usedIdents": [],
                "players": players,
                "sharedTokens": starting_tokens if mode == "coop" else None,
                "activePlayerIndex": 0,
                "round": 0,
                "phase": "bingo_spin" if mode == "bingo" else "listening",
                "current": None,
                "history": [],
                "undoStack": [],
                "winnerId": None,
                "createdAt": time.time(),
                "updatedAt": time.time(),
            }

            if mode == "bingo":
                s.update(version=3, phase="bingo_lobby", revision=1,
                         bingoDifficulty=level, bingoErase=level != "casual" or erase,
                         roomCode=new_room_code(self._sessions.values()))
            elif mode == "coop":
                starter = self._draw_track(s)
                players[0]["timeline"] = [_public_card(starter)]
                self._deal_mystery(s)
            elif mode == "two_decades":
                for p in players:
                    starter = self._draw_track(s, allowed_decades=p["decades"])
                    p["timeline"] = [_public_card(starter)]
                self._deal_mystery(s)
            else:
                for p in players:
                    starter = self._draw_track(s)
                    p["timeline"] = [_public_card(starter)]
                self._deal_mystery(s)

            self._sessions[token] = s
            self._persist(token)
            return {"token": token, "state": self.public_view(s)}

    def _get_session(self, token: str) -> dict:
        if not isinstance(token, str) or not _TOKEN_RE.fullmatch(token):
            raise GameError("Invalid session token.")
        s = next((v for k, v in self._sessions.items() if hmac.compare_digest(k, token)), None)
        if not s or time.time() - s.get("updatedAt", 0) > SESSION_TTL_SECONDS:
            raise GameError("Game session expired.")
        return s

    def _join_bingo(self, payload: dict) -> dict:
        code = str(payload.get("code", "")).strip().upper()
        with self._lock:
            for host, s in self._sessions.items():
                if s.get("roomCode") == code and s["phase"] == "bingo_lobby":
                    room = BingoRoom(self, self._get_session(host))
                    token = secrets.token_hex(32)
                    player = room.join(payload.get("name"), phone_digest(token), PLAYER_COLORS)
                    self._persist(host)
                    return {"token": token, "state": room.view(player)}
        raise GameError("Room not found or already started. Check the code.")

    def _principal(self, token: str):
        """Return the hosting session and an optional authenticated controller."""
        if isinstance(token, str) and _TOKEN_RE.fullmatch(token):
            digest = phone_digest(token)
            for host, game in self._sessions.items():
                if game.get("roomCode"):
                    for player in game["players"]:
                        if hmac.compare_digest(player["phone"], digest):
                            return host, self._get_session(host), player
        return token, self._get_session(token), None

    def get_state(self, token: str) -> dict:
        with self._lock:
            host, s, player = self._principal(token)
            if s.get("roomCode"):
                room = BingoRoom(self, s)
                if room.tick():
                    self._persist(host)
                return {"state": room.view(player)}
            return {"state": self.public_view(s)}

    def resolve_audio(self, ticket: str, part: int = 1) -> tuple[dict, int, int] | None:
        """Resolve an opaque audio ticket without ever leaking track metadata."""
        if not isinstance(ticket, str) or not _TICKET_RE.fullmatch(ticket):
            return None
        with self._lock:
            for s in self._sessions.values():
                cur = s.get("current")
                if not cur:
                    continue
                if hmac.compare_digest(cur.get("ticket", ""), ticket):
                    cue = cur["cueMs2"] if int(part) == 2 else cur["cueMs1"]
                    return cur["track"], int(cue), int(s["clipSeconds"])
        return None

    def _active_timeline(self, s: dict) -> list[dict]:
        if s["mode"] == "coop":
            return s["players"][0]["timeline"]
        return s["players"][s["activePlayerIndex"]]["timeline"]

    def _player_tokens(self, s: dict, player_index: int) -> int:
        if s["mode"] == "coop":
            return int(s["sharedTokens"] or 0)
        return int(s["players"][player_index]["tokens"])

    def _set_player_tokens(self, s: dict, player_index: int, value: int) -> None:
        clamped = max(0, min(MAX_TOKENS, int(value)))
        if s["mode"] == "coop":
            s["sharedTokens"] = clamped
            for p in s["players"]:
                p["tokens"] = clamped
        else:
            s["players"][player_index]["tokens"] = clamped

    def _compute_resolution(self, s: dict) -> dict:
        """Evaluate active player and all challengers on the current mystery card."""
        cur = s["current"]
        track = cur["track"]
        year = int(track["year"])
        timeline = self._active_timeline(s)
        slot = cur["placedSlot"]
        slot_valid = slot is not None and is_chronological_valid(timeline, slot, year)
        year_ok = True if s["mode"] != "expert" else (cur.get("exactYear") == year)
        artist_title_ok = True if s["mode"] in ("original", "two_decades") else bool(cur.get("artistTitleOk", True))
        active_wins = bool(slot_valid and year_ok and artist_title_ok)

        active_player = s["players"][s["activePlayerIndex"]]
        winner_id: str | None = None
        winner_name: str | None = None
        outcome = "missed"
        challenge_results = []

        if active_wins:
            outcome = "active_win"
            winner_id = active_player["id"]
            winner_name = active_player["name"]
            for ch in cur["challenges"]:
                challenger = next(p for p in s["players"] if p["id"] == ch["playerId"])
                c_valid = is_chronological_valid(timeline, ch["slotIndex"], year)
                challenge_results.append({
                    "playerId": ch["playerId"],
                    "playerName": challenger["name"],
                    "slotIndex": ch["slotIndex"],
                    "validSlot": c_valid,
                    "won": False,
                })
        else:
            stolen = False
            for ch in cur["challenges"]:
                challenger = next(p for p in s["players"] if p["id"] == ch["playerId"])
                c_valid = is_chronological_valid(timeline, ch["slotIndex"], year)
                won_steal = False
                if c_valid and not stolen:
                    stolen = True
                    won_steal = True
                    outcome = "stolen"
                    winner_id = challenger["id"]
                    winner_name = challenger["name"]
                challenge_results.append({
                    "playerId": ch["playerId"],
                    "playerName": challenger["name"],
                    "slotIndex": ch["slotIndex"],
                    "validSlot": c_valid,
                    "won": won_steal,
                })

        return {
            "outcome": outcome,
            "activeSlotValid": slot_valid,
            "activeYearOk": year_ok,
            "activeArtistTitleOk": artist_title_ok,
            "winnerId": winner_id,
            "winnerName": winner_name,
            "challengeResults": challenge_results,
        }

    def _push_undo(self, s: dict, label: str) -> None:
        stack = s.setdefault("undoStack", [])
        snapshot = {
            "label": label,
            "phase": s["phase"],
            "round": s["round"],
            "activePlayerIndex": s["activePlayerIndex"],
            "sharedTokens": s.get("sharedTokens"),
            "bingoLastColor": s.get("bingoLastColor"),
            "bingoTiebreakIds": list(s.get("bingoTiebreakIds") or []),
            "winnerId": s.get("winnerId"),
            "usedShas": list(s["usedShas"]),
            "usedIdents": list(s["usedIdents"]),
            "players": copy.deepcopy(s["players"]),
            "current": copy.deepcopy(s.get("current")),
            "history": copy.deepcopy(s["history"]),
        }
        stack.append(snapshot)
        if len(stack) > MAX_UNDO_STEPS:
            del stack[: len(stack) - MAX_UNDO_STEPS]

    def apply_action(self, token: str, payload: dict) -> dict:
        if not isinstance(payload, dict):
            raise GameError("Invalid action payload.")
        op = payload.get("op")
        if not isinstance(op, str):
            raise GameError("Missing operation.")

        with self._lock:
            host, s, player = self._principal(token)
            # Dedicated allowlists prevent old mark/undo/reveal routes from
            # touching a phone game. Only already saved v1 tables use those.
            if s.get("roomCode"):
                room = BingoRoom(self, s)
                if room.tick():
                    self._persist(host)
                room.act(player, payload)
                room.tick()
                self._persist(host)
                return {"state": room.view(player)}
            if s["phase"] == "finished" and op not in ("state", "undo"):
                raise GameError("This game has already finished.")

            cur = s["current"]
            active_idx = s["activePlayerIndex"]
            active_player = s["players"][active_idx]
            timeline = self._active_timeline(s)

            if op == "undo":
                stack = s.get("undoStack") or []
                if not stack:
                    raise GameError("Nothing to undo yet.")
                snap = stack.pop()
                s["phase"] = snap["phase"]
                s["round"] = snap["round"]
                s["activePlayerIndex"] = snap["activePlayerIndex"]
                s["sharedTokens"] = snap["sharedTokens"]
                s["bingoLastColor"] = snap.get("bingoLastColor")
                s["bingoTiebreakIds"] = list(snap.get("bingoTiebreakIds") or [])
                s["winnerId"] = snap["winnerId"]
                s["usedShas"] = snap["usedShas"]
                s["usedIdents"] = snap["usedIdents"]
                s["players"] = snap["players"]
                s["current"] = snap["current"]
                s["history"] = snap["history"]
                restored_cur = s.get("current") or {}
                ticket = restored_cur.get("ticket")
                track = restored_cur.get("track")
                if ticket and track:
                    with self._cover_lock:
                        has_cover = ticket in self._prefetched_covers
                    if not has_cover and not restored_cur.get("cover"):
                        Thread(
                            target=self._prefetch_cover,
                            args=(ticket, track.get("spotifyUri", ""), track.get("artist", ""), track.get("title", "")),
                            daemon=True,
                        ).start()

            elif op == "place":
                if s["phase"] not in ("listening", "challenge"):
                    raise GameError("Cannot place card right now.")
                slot = payload.get("slotIndex")
                if type(slot) is not int or not 0 <= slot <= len(timeline):
                    raise GameError("Invalid timeline slot.")
                if s["mode"] == "expert":
                    ey = payload.get("exactYear")
                    if type(ey) is not int or not 1940 <= ey <= 2029:
                        raise GameError("Expert mode requires an exact year guess (1940–2029).")
                self._push_undo(s, "Undo placement (pick another gap)")
                if s["mode"] == "expert":
                    cur["exactYear"] = payload.get("exactYear")
                cur["placedSlot"] = slot
                # Drop any challenger claims colliding with the newly picked slot
                cur["challenges"] = [c for c in cur["challenges"] if c["slotIndex"] != slot]
                s["phase"] = "challenge"

            elif op == "adjust_slot":
                if s["phase"] != "challenge":
                    raise GameError("No placement to adjust.")
                slot = payload.get("slotIndex")
                if slot is None:
                    self._push_undo(s, "Restore placement")
                    cur["placedSlot"] = None
                    cur["challenges"] = []
                    s["phase"] = "listening"
                else:
                    if type(slot) is not int or not 0 <= slot <= len(timeline):
                        raise GameError("Invalid timeline slot.")
                    self._push_undo(s, "Undo placement move")
                    cur["placedSlot"] = slot
                    cur["challenges"] = [c for c in cur["challenges"] if c["slotIndex"] != slot]

            elif op == "challenge":
                if s["phase"] != "challenge":
                    raise GameError("Active player must pick a slot before challenges.")
                if s["mode"] == "coop":
                    raise GameError("Challenges are disabled in Co-op mode.")
                pid = payload.get("playerId")
                slot = payload.get("slotIndex")
                p_idx = next((i for i, p in enumerate(s["players"]) if p["id"] == pid), None)
                if p_idx is None or p_idx == active_idx:
                    raise GameError("Invalid challenger.")
                if type(slot) is not int or not 0 <= slot <= len(timeline):
                    raise GameError("Invalid challenge slot.")
                if slot == cur["placedSlot"]:
                    raise GameError("Cannot challenge the exact same slot as the active player.")
                if any(c["slotIndex"] == slot for c in cur["challenges"]):
                    raise GameError("Another player already claimed that slot.")
                if s["players"][p_idx]["tokens"] < 1:
                    raise GameError("Challenger needs at least 1 token.")
                self._push_undo(s, f"Undo {s['players'][p_idx]['name']}'s steal")
                # Replace any previous claim by this same player
                cur["challenges"] = [c for c in cur["challenges"] if c["playerId"] != pid]
                cur["challenges"].append({"playerId": pid, "slotIndex": slot})

            elif op == "unchallenge":
                if s["phase"] != "challenge":
                    raise GameError("Cannot remove challenge now.")
                pid = payload.get("playerId")
                existing_ch = next((c for c in cur["challenges"] if c["playerId"] == pid), None)
                if existing_ch is not None:
                    ch_player = next((p for p in s["players"] if p["id"] == pid), None)
                    ch_name = ch_player["name"] if ch_player else "player"
                    self._push_undo(s, f"Restore {ch_name}'s steal")
                cur["challenges"] = [c for c in cur["challenges"] if c["playerId"] != pid]

            elif op == "skip":
                if s["phase"] not in ("listening", "challenge"):
                    raise GameError("Cannot skip after reveal.")
                if self._player_tokens(s, active_idx) < 1:
                    raise GameError("Need 1 token to skip a song.")
                self._push_undo(s, "Undo Skip Song (restore song & +1 coin)")
                self._set_player_tokens(s, active_idx, self._player_tokens(s, active_idx) - 1)
                s["history"].append({
                    "round": s["round"],
                    "playerId": active_player["id"],
                    "playerName": active_player["name"],
                    "outcome": "skipped",
                    "card": _public_card(cur["track"]),
                })
                s["round"] -= 1  # Keep round number steady for replacement song
                self._deal_mystery(s)

            elif op == "buy_card":
                if s["phase"] != "listening":
                    raise GameError("Buy a free card before placing a mystery song.")
                if self._player_tokens(s, active_idx) < 3:
                    raise GameError("Need 3 tokens to buy a free card.")
                allowed_decades = active_player.get("decades") if s["mode"] == "two_decades" else None
                self._push_undo(s, "Undo Free Card (remove card & +3 coins)")
                self._set_player_tokens(s, active_idx, self._player_tokens(s, active_idx) - 3)
                free_track = self._draw_track(s, allowed_decades=allowed_decades)
                free_card = _public_card(free_track)
                target_owner = s["players"][0] if s["mode"] == "coop" else active_player
                target_owner["timeline"] = insert_sorted_card(target_owner["timeline"], free_card)
                active_player["stats"]["cardsWon"] += 1
                s["history"].append({
                    "round": s["round"],
                    "playerId": active_player["id"],
                    "playerName": active_player["name"],
                    "outcome": "bought_card",
                    "card": free_card,
                })
                if len(target_owner["timeline"]) >= s["targetCards"]:
                    s["phase"] = "finished"
                    s["winnerId"] = target_owner["id"]

            elif op == "reveal":
                if s["phase"] not in ("listening", "challenge"):
                    raise GameError("Already revealed.")
                if cur["placedSlot"] is None:
                    raise GameError("Place the card on your timeline before revealing.")
                self._push_undo(s, "Undo Reveal (hide card & refund steals)")
                # Deduct 1 token per participating challenger upon reveal
                for ch in cur["challenges"]:
                    c_idx = next(i for i, p in enumerate(s["players"]) if p["id"] == ch["playerId"])
                    self._set_player_tokens(s, c_idx, self._player_tokens(s, c_idx) - 1)
                with self._cover_lock:
                    cur["cover"] = self._prefetched_covers.pop(cur["ticket"], None)
                cur["resolution"] = self._compute_resolution(s)
                s["phase"] = "revealed"

            elif op == "bonus_token":
                if s["phase"] != "revealed":
                    raise GameError("Reveal the song first.")
                if s["mode"] in ("original", "two_decades"):
                    new_val = not bool(cur.get("bonusAwarded", False))
                    cur["bonusAwarded"] = new_val
                    if new_val:
                        cur["coinStealPlayerId"] = None
                else:
                    new_val = not bool(cur.get("artistTitleOk", True))
                    cur["artistTitleOk"] = new_val
                    if new_val:
                        cur["coinStealPlayerId"] = None
                    cur["resolution"] = self._compute_resolution(s)

            elif op == "coin_steal":
                if s["phase"] != "revealed":
                    raise GameError("Reveal the song before awarding an Artist & Title coin steal.")
                if s["mode"] == "coop":
                    raise GameError("Coin steals are disabled in Co-op mode.")
                pid = payload.get("playerId")
                if not pid or pid == cur.get("coinStealPlayerId"):
                    cur["coinStealPlayerId"] = None
                else:
                    p_idx = next((i for i, p in enumerate(s["players"]) if p["id"] == pid), None)
                    if p_idx is None or p_idx == active_idx:
                        raise GameError("Invalid player for Artist & Title coin steal.")
                    cur["coinStealPlayerId"] = pid
                    cur["bonusAwarded"] = False
                    if s["mode"] == "pro":
                        cur["artistTitleOk"] = False
                        cur["resolution"] = self._compute_resolution(s)

            elif op == "next_turn":
                if s["phase"] != "revealed":
                    raise GameError("Reveal the current song first.")
                self._push_undo(s, f"Back to {active_player['name']}'s reveal")
                res = cur["resolution"] or self._compute_resolution(s)
                track_card = _public_card({**cur["track"], "cover": cur.get("cover")})
                active_player["stats"]["roundsPlayed"] += 1

                if res["outcome"] == "active_win":
                    owner = s["players"][0] if s["mode"] == "coop" else active_player
                    owner["timeline"] = insert_sorted_card(owner["timeline"], track_card)
                    active_player["stats"]["cardsWon"] += 1
                    active_player["stats"]["streak"] += 1
                    active_player["stats"]["bestStreak"] = max(
                        active_player["stats"]["bestStreak"], active_player["stats"]["streak"]
                    )
                else:
                    active_player["stats"]["streak"] = 0
                    if res["outcome"] == "stolen" and res["winnerId"]:
                        stealer = next(p for p in s["players"] if p["id"] == res["winnerId"])
                        stealer["timeline"] = insert_sorted_card(stealer["timeline"], track_card)
                        stealer["stats"]["steals"] += 1
                        stealer["stats"]["cardsWon"] += 1

                if cur.get("bonusAwarded"):
                    before = self._player_tokens(s, active_idx)
                    self._set_player_tokens(s, active_idx, before + 1)
                    if self._player_tokens(s, active_idx) > before:
                        active_player["stats"]["tokensEarned"] += 1

                coin_steal_pid = cur.get("coinStealPlayerId")
                if coin_steal_pid and s["mode"] != "coop":
                    thief_idx = next((i for i, p in enumerate(s["players"]) if p["id"] == coin_steal_pid), None)
                    if thief_idx is not None and thief_idx != active_idx:
                        active_before = self._player_tokens(s, active_idx)
                        if active_before > 0:
                            self._set_player_tokens(s, active_idx, active_before - 1)
                        thief_before = self._player_tokens(s, thief_idx)
                        self._set_player_tokens(s, thief_idx, thief_before + 1)
                        if self._player_tokens(s, thief_idx) > thief_before:
                            s["players"][thief_idx]["stats"]["tokensEarned"] += 1
                        s["players"][thief_idx]["stats"]["coinSteals"] = (
                            s["players"][thief_idx]["stats"].get("coinSteals", 0) + 1
                        )

                s["history"].append({
                    "round": s["round"],
                    "playerId": active_player["id"],
                    "playerName": active_player["name"],
                    "outcome": res["outcome"],
                    "winnerId": res["winnerId"],
                    "winnerName": res["winnerName"],
                    "bonusToken": bool(cur.get("bonusAwarded")),
                    "coinStealPlayerId": coin_steal_pid,
                    "card": track_card,
                })

                winner = next((p for p in s["players"] if len(p["timeline"]) >= s["targetCards"]), None)
                if winner is not None:
                    s["phase"] = "finished"
                    s["winnerId"] = winner["id"]
                else:
                    s["activePlayerIndex"] = (active_idx + 1) % len(s["players"])
                    try:
                        self._deal_mystery(s)
                    except GameError:
                        s["phase"] = "finished"
                        best = max(s["players"], key=lambda p: (len(p["timeline"]), p["tokens"]))
                        s["winnerId"] = best["id"]

            elif op == "bingo_spin":
                if s["mode"] != "bingo" or s["phase"] != "bingo_spin":
                    raise GameError("Can only spin the Disco Ball at the start of a Bingo round.")
                tie_ids = set(s.get("bingoTiebreakIds") or [])
                relevant_players = [p for p in s["players"] if not tie_ids or p["id"] in tie_ids]
                available_colors = [
                    col for col in BINGO_COLORS
                    if any(
                        cell["color"] == col and not cell["marked"]
                        for p in relevant_players
                        for row in (p.get("bingoBoard") or [])
                        for cell in row
                    )
                ]
                if not available_colors:
                    available_colors = list(BINGO_COLORS)
                if len(available_colors) > 1 and s.get("bingoLastColor") in available_colors:
                    available_colors = [c for c in available_colors if c != s.get("bingoLastColor")]
                chosen_color = random.choice(available_colors)
                self._push_undo(s, "Undo Disco Ball spin")
                cur["bingoColor"] = chosen_color
                cur["bingoCategory"] = dict(BINGO_CATEGORIES[s.get("bingoSide", "a")][chosen_color])
                s["bingoLastColor"] = chosen_color
                s["phase"] = "bingo_listen"

            elif op == "bingo_reveal":
                if s["mode"] != "bingo" or s["phase"] != "bingo_listen":
                    raise GameError("Spin the Disco Ball and listen before revealing.")
                self._push_undo(s, "Undo Bingo reveal")
                with self._cover_lock:
                    cur["cover"] = self._prefetched_covers.pop(cur["ticket"], None)
                s["phase"] = "bingo_reveal"

            elif op == "bingo_mark":
                if s["mode"] != "bingo" or s["phase"] != "bingo_reveal":
                    raise GameError("Reveal the Bingo song before marking squares.")
                pid = payload.get("playerId")
                row = payload.get("row")
                col = payload.get("col")
                p_idx = next((i for i, p in enumerate(s["players"]) if p["id"] == pid), None)
                if p_idx is None:
                    raise GameError("Invalid Bingo player.")
                if type(row) is not int or type(col) is not int or not (0 <= row < 5 and 0 <= col < 5):
                    raise GameError("Invalid Bingo board cell.")
                target_player = s["players"][p_idx]
                board = target_player["bingoBoard"]
                cell = board[row][col]
                if cell["color"] != cur.get("bingoColor"):
                    raise GameError(f"You can only mark {cur.get('bingoColor')} squares this round.")
                marked_map = cur.setdefault("markedThisRound", {})
                prev_rc = marked_map.get(pid)
                if prev_rc == [row, col]:
                    self._push_undo(s, f"Restore {target_player['name']}'s mark")
                    cell["marked"] = False
                    marked_map.pop(pid, None)
                    target_player["stats"]["bingoMarks"] = max(0, int(target_player["stats"].get("bingoMarks", 0)) - 1)
                else:
                    if cell["marked"]:
                        raise GameError("That square was already marked in an earlier round.")
                    self._push_undo(s, f"Undo {target_player['name']}'s mark")
                    if prev_rc is not None:
                        board[prev_rc[0]][prev_rc[1]]["marked"] = False
                    else:
                        target_player["stats"]["bingoMarks"] = int(target_player["stats"].get("bingoMarks", 0)) + 1
                    cell["marked"] = True
                    marked_map[pid] = [row, col]

            elif op == "bingo_erase":
                if s["mode"] != "bingo" or s["phase"] != "bingo_reveal":
                    raise GameError("Can only erase an opponent's mark during Bingo reveal.")
                cat = cur.get("bingoCategory") or {}
                if not cat.get("exactBonus"):
                    raise GameError("Exact-year erase bonus only applies on ±2, ±3, or ±4 year categories.")
                target_pid = payload.get("targetPlayerId")
                row = payload.get("row")
                col = payload.get("col")
                t_idx = next((i for i, p in enumerate(s["players"]) if p["id"] == target_pid), None)
                if t_idx is None:
                    raise GameError("Invalid target player.")
                if type(row) is not int or type(col) is not int or not (0 <= row < 5 and 0 <= col < 5):
                    raise GameError("Invalid Bingo board cell.")
                target_player = s["players"][t_idx]
                cell = target_player["bingoBoard"][row][col]
                if not cell["marked"]:
                    raise GameError("That square is not marked.")
                self._push_undo(s, f"Restore {target_player['name']}'s erased X")
                cell["marked"] = False
                target_player["stats"]["bingoMarks"] = max(0, int(target_player["stats"].get("bingoMarks", 0)) - 1)
                marked_map = cur.setdefault("markedThisRound", {})
                if marked_map.get(target_pid) == [row, col]:
                    marked_map.pop(target_pid, None)
                cur.setdefault("erasedThisRound", []).append({
                    "targetPlayerId": target_pid,
                    "row": row,
                    "col": col,
                })

            elif op == "bingo_next":
                if s["mode"] != "bingo" or s["phase"] != "bingo_reveal":
                    raise GameError("Reveal the Bingo song before advancing.")
                self._push_undo(s, "Back to Bingo reveal")
                track_card = _public_card({**cur["track"], "cover": cur.get("cover")})
                for p in s["players"]:
                    p["stats"]["roundsPlayed"] += 1
                s["history"].append({
                    "round": s["round"],
                    "playerId": active_player["id"],
                    "playerName": active_player["name"],
                    "outcome": "bingo_round",
                    "bingoColor": cur.get("bingoColor"),
                    "markedPlayerIds": list((cur.get("markedThisRound") or {}).keys()),
                    "card": track_card,
                })
                winners = [p for p in s["players"] if _bingo_winning_lines(p.get("bingoBoard"))]
                tie_ids = list(s.get("bingoTiebreakIds") or [])
                if tie_ids:
                    marked_ids = set((cur.get("markedThisRound") or {}).keys())
                    still_winning = [p for p in winners if p["id"] in tie_ids]
                    scored_contenders = [p for p in still_winning if p["id"] in marked_ids]
                    if len(winners) == 1:
                        s["phase"] = "finished"
                        s["winnerId"] = winners[0]["id"]
                    elif len(scored_contenders) == 1:
                        s["phase"] = "finished"
                        s["winnerId"] = scored_contenders[0]["id"]
                    else:
                        if not still_winning and len(winners) > 1:
                            s["bingoTiebreakIds"] = [p["id"] for p in winners]
                        s["activePlayerIndex"] = (active_idx + 1) % len(s["players"])
                        try:
                            self._deal_bingo_round(s)
                        except GameError:
                            s["phase"] = "finished"
                            best = max(s["players"], key=lambda p: (len(_bingo_winning_lines(p.get("bingoBoard"))), p["stats"].get("bingoMarks", 0)))
                            s["winnerId"] = best["id"]
                elif len(winners) == 1:
                    s["phase"] = "finished"
                    s["winnerId"] = winners[0]["id"]
                elif len(winners) > 1:
                    s["bingoTiebreakIds"] = [p["id"] for p in winners]
                    s["activePlayerIndex"] = (active_idx + 1) % len(s["players"])
                    try:
                        self._deal_bingo_round(s)
                    except GameError:
                        s["phase"] = "finished"
                        best = max(winners, key=lambda p: p["stats"].get("bingoMarks", 0))
                        s["winnerId"] = best["id"]
                else:
                    s["activePlayerIndex"] = (active_idx + 1) % len(s["players"])
                    try:
                        self._deal_bingo_round(s)
                    except GameError:
                        s["phase"] = "finished"
                        best = max(s["players"], key=lambda p: p["stats"].get("bingoMarks", 0))
                        s["winnerId"] = best["id"]

            elif op == "finish":
                s["phase"] = "finished"
                if not s.get("winnerId"):
                    best = max(s["players"], key=lambda p: (len(p["timeline"]), p["tokens"]))
                    s["winnerId"] = best["id"]

            else:
                raise GameError("Unsupported operation.")

            self._persist(token)
            return {"state": self.public_view(s)}

    def public_view(self, s: dict) -> dict:
        """Build client-safe game state, strictly withholding mystery track metadata until reveal."""
        if s.get("roomCode"):
            return BingoRoom(self, s).view(None)
        cur = s.get("current") or {}
        phase = s["phase"]
        revealed = phase in ("revealed", "bingo_reveal", "finished")

        current_view = {
            "audioTicket": cur.get("ticket"),
            "clipPart": cur.get("clipPart", 1),
            "clipSeconds": s["clipSeconds"],
            "placedSlot": cur.get("placedSlot"),
            "exactYear": cur.get("exactYear"),
            "challenges": list(cur.get("challenges") or []),
            "bingoColor": cur.get("bingoColor"),
            "bingoCategory": cur.get("bingoCategory"),
            "markedThisRound": dict(cur.get("markedThisRound") or {}),
            "erasedThisRound": list(cur.get("erasedThisRound") or []),
        }
        if revealed and cur.get("track"):
            track = cur["track"]
            yr = int(track["year"])
            current_view["reveal"] = {
                "title": track["title"],
                "artist": track["artist"],
                "year": yr,
                "decade": f"{(yr // 10) * 10}s",
                "before2000": yr < 2000,
                "genres": track.get("genres", []),
                "cover": cur.get("cover"),
                "bonusAwarded": bool(cur.get("bonusAwarded")),
                "artistTitleOk": bool(cur.get("artistTitleOk", True)),
                "coinStealPlayerId": cur.get("coinStealPlayerId"),
                "resolution": cur.get("resolution"),
            }

        active_player = s["players"][s["activePlayerIndex"]]
        used_shas = set(s["usedShas"])
        if s["mode"] == "two_decades":
            active_decs = set(active_player.get("decades") or [])
            remaining_deck = sum(
                1 for t in s["pool"]
                if t["sha256"] not in used_shas and str((int(t["year"]) // 10) * 10) in active_decs
            )
        else:
            remaining_deck = max(0, len(s["pool"]) - len(s["usedShas"]))

        undo_stack = s.get("undoStack") or []

        return {
            "version": 1,
            "mode": s["mode"],
            "edition": s.get("edition", "all"),
            "bingoSide": s.get("bingoSide", "a"),
            "bingoTiebreakIds": list(s.get("bingoTiebreakIds") or []),
            "phase": phase,
            "round": s["round"],
            "targetCards": s["targetCards"],
            "clipSeconds": s["clipSeconds"],
            "genres": s["genres"],
            "decades": s["decades"],
            "activePlayerIndex": s["activePlayerIndex"],
            "activePlayerId": active_player["id"],
            "winnerId": s.get("winnerId"),
            "sharedTokens": s.get("sharedTokens"),
            "remainingDeck": remaining_deck,
            "undoAvailable": bool(undo_stack),
            "undoLabel": undo_stack[-1]["label"] if undo_stack else "",
            "players": [
                {
                    "id": p["id"],
                    "name": p["name"],
                    "color": p["color"],
                    "avatar": p["avatar"],
                    "decades": list(p.get("decades") or []),
                    "tokens": p["tokens"],
                    "timeline": list(p["timeline"]),
                    "bingoBoard": p.get("bingoBoard"),
                    "bingoLines": _bingo_winning_lines(p.get("bingoBoard")),
                    "stats": dict(p["stats"]),
                }
                for p in s["players"]
            ],
            "current": current_view,
            "history": s["history"][-20:],
        }
