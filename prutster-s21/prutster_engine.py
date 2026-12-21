#!/usr/bin/env python3
"""Authoritative Hitster-rules game engine for Prutster on S21."""
from __future__ import annotations

from contextlib import closing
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

from prutster_audio import pick_cues
from prutster_catalog import (
    _BASE_HOME,
    DEFAULT_GUILTY_JSON,
    DEFAULT_PRUTSTER_DB,
    DEFAULT_TRACKS_DIR,
    load_guilty_pleasure_keys,
    norm,
)

DEFAULT_SESSIONS_DB = Path(os.environ.get(
    "PRUTSTER_SESSIONS_DB",
    str(_BASE_HOME / ".prutster" / "sessions.sqlite3"),
))
SESSION_TTL_SECONDS = 24 * 60 * 60
MAX_SESSIONS = 24
MAX_TOKENS = 5
VALID_MODES = frozenset(("original", "pro", "expert", "coop"))
VALID_EDITIONS = frozenset(("normal", "guilty_pleasures"))
VALID_TARGETS = frozenset((6, 8, 10, 12))
PLAYER_COLORS = (
    "#ff4d6d", "#ffb830", "#2de2e6", "#9b5de5",
    "#00f5d4", "#ff7b00", "#f15bb5", "#4cc9f0",
)
_TOKEN_RE = re.compile(r"^[0-9a-f]{64}$")
_TICKET_RE = re.compile(r"^[A-Za-z0-9_-]{24,48}$")
_ALLOWED_COVER_HOSTS = frozenset((
    "i.scdn.co", "image-cdn-fa.spotifycdn.com", "image-cdn.spotifycdn.com",
    "is1-ssl.mzstatic.com", "is2-ssl.mzstatic.com", "is3-ssl.mzstatic.com",
    "is4-ssl.mzstatic.com", "is5-ssl.mzstatic.com",
))


class GameError(ValueError):
    pass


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
    """Official Hitster tie-friendly placement: matching an adjacent card's year is valid."""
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


class PrutsterEngine:
    """Stateful, SQLite-backed Hitster/Prutster engine running on S21."""

    def __init__(
        self,
        sessions_db: Path = DEFAULT_SESSIONS_DB,
        catalog_db: Path = DEFAULT_PRUTSTER_DB,
        tracks_dir: Path = DEFAULT_TRACKS_DIR,
        cover_resolver=None,
        guilty_json: Path = DEFAULT_GUILTY_JSON,
    ):
        self.sessions_db = Path(sessions_db)
        self.catalog_db = Path(catalog_db)
        self.tracks_dir = Path(tracks_dir)
        self.cover_resolver = cover_resolver or resolve_cover_for_revealed
        self.guilty_json = Path(guilty_json)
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

    def _load_pool(self, genres: list[str], decades: list[str], edition: str = "normal") -> list[dict]:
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
        seen_identities: set[str] = set()
        pool: list[dict] = []

        for r in rows:
            sha = r["sha256"]
            mp3_path = self.tracks_dir / f"{sha}.mp3"
            if not mp3_path.is_file() or mp3_path.is_symlink():
                continue
            if guilty_keys is not None and (norm(r["artist"]), norm(r["title"])) not in guilty_keys:
                continue
            t_genres = json.loads(r["genres_json"] or "[]")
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

    def _draw_track(self, s: dict) -> dict:
        used_shas = set(s["usedShas"])
        used_idents = set(s["usedIdents"])
        for track in s["pool"]:
            if track["sha256"] in used_shas:
                continue
            ident = _track_identity_key(track)
            if ident in used_idents:
                continue
            s["usedShas"].append(track["sha256"])
            s["usedIdents"].append(ident)
            return dict(track)
        raise GameError("No unused songs remain in this filter mix!")

    def _deal_mystery(self, s: dict) -> None:
        track = self._draw_track(s)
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
            "cover": None,
            "resolution": None,
        }
        Thread(
            target=self._prefetch_cover,
            args=(ticket, track.get("spotifyUri", ""), track.get("artist", ""), track.get("title", "")),
            daemon=True,
        ).start()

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
        mode = str(payload.get("mode") or "original").lower()
        if mode not in VALID_MODES:
            raise GameError("Unsupported game mode.")
        edition = str(payload.get("edition") or "normal").lower()
        if edition not in VALID_EDITIONS:
            raise GameError("Unsupported game edition.")
        target_cards = payload.get("targetCards", 10)
        if type(target_cards) is not int or target_cards not in VALID_TARGETS:
            raise GameError("Target cards must be 6, 8, 10, or 12.")
        starting_tokens = payload.get("startingTokens", 2)
        if type(starting_tokens) is not int or not 0 <= starting_tokens <= MAX_TOKENS:
            raise GameError("Starting tokens must be 0..5.")
        clip_seconds = payload.get("clipSeconds", 35)
        if type(clip_seconds) is not int or not 20 <= clip_seconds <= 45:
            raise GameError("Clip duration must be between 20 and 45 seconds.")

        raw_players = payload.get("players")
        min_players = 1 if mode == "coop" else 2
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
            players.append({
                "id": f"p{idx + 1}",
                "name": name,
                "color": color,
                "avatar": avatar,
                "tokens": starting_tokens,
                "timeline": [],
                "stats": {
                    "cardsWon": 0,
                    "steals": 0,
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

        pool = self._load_pool(genres, decades, edition=edition)
        starter_count = 1 if mode == "coop" else len(players)
        min_needed = starter_count + target_cards + 4
        if len(pool) < min_needed:
            raise GameError(
                f"Only {len(pool)} year-verified songs match these filters (need at least {min_needed}). "
                "Select more genres or eras!"
            )

        with self._lock:
            while len(self._sessions) >= MAX_SESSIONS:
                oldest_tok = min(self._sessions, key=lambda k: self._sessions[k].get("updatedAt", 0))
                self._sessions.pop(oldest_tok, None)
                self._conn.execute("DELETE FROM sessions WHERE token=?", (oldest_tok,))

            token = secrets.token_hex(32)
            s: dict = {
                "version": 1,
                "mode": mode,
                "edition": edition,
                "targetCards": target_cards,
                "startingTokens": starting_tokens,
                "clipSeconds": clip_seconds,
                "genres": [str(g) for g in genres],
                "decades": [str(d) for d in decades],
                "pool": pool,
                "usedShas": [],
                "usedIdents": [],
                "players": players,
                "sharedTokens": starting_tokens if mode == "coop" else None,
                "activePlayerIndex": 0,
                "round": 0,
                "phase": "listening",
                "current": None,
                "history": [],
                "winnerId": None,
                "createdAt": time.time(),
                "updatedAt": time.time(),
            }

            if mode == "coop":
                starter = self._draw_track(s)
                players[0]["timeline"] = [_public_card(starter)]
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

    def get_state(self, token: str) -> dict:
        with self._lock:
            s = self._get_session(token)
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
        artist_title_ok = True if s["mode"] == "original" else bool(cur.get("artistTitleOk", True))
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

    def apply_action(self, token: str, payload: dict) -> dict:
        if not isinstance(payload, dict):
            raise GameError("Invalid action payload.")
        op = payload.get("op")
        if not isinstance(op, str):
            raise GameError("Missing operation.")

        with self._lock:
            s = self._get_session(token)
            if s["phase"] == "finished" and op not in ("state",):
                raise GameError("This game has already finished.")

            cur = s["current"]
            active_idx = s["activePlayerIndex"]
            active_player = s["players"][active_idx]
            timeline = self._active_timeline(s)

            if op == "alt_clip":
                if s["phase"] not in ("listening", "challenge"):
                    raise GameError("Cannot switch snippet after reveal.")
                cur["clipPart"] = 2 if cur["clipPart"] == 1 else 1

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
                    cur["exactYear"] = ey
                cur["placedSlot"] = slot
                # Drop any challenger claims colliding with the newly picked slot
                cur["challenges"] = [c for c in cur["challenges"] if c["slotIndex"] != slot]
                s["phase"] = "challenge"

            elif op == "adjust_slot":
                if s["phase"] != "challenge":
                    raise GameError("No placement to adjust.")
                slot = payload.get("slotIndex")
                if slot is None:
                    cur["placedSlot"] = None
                    cur["challenges"] = []
                    s["phase"] = "listening"
                else:
                    if type(slot) is not int or not 0 <= slot <= len(timeline):
                        raise GameError("Invalid timeline slot.")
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
                # Replace any previous claim by this same player
                cur["challenges"] = [c for c in cur["challenges"] if c["playerId"] != pid]
                cur["challenges"].append({"playerId": pid, "slotIndex": slot})

            elif op == "unchallenge":
                if s["phase"] != "challenge":
                    raise GameError("Cannot remove challenge now.")
                pid = payload.get("playerId")
                cur["challenges"] = [c for c in cur["challenges"] if c["playerId"] != pid]

            elif op == "skip":
                if s["phase"] not in ("listening", "challenge"):
                    raise GameError("Cannot skip after reveal.")
                if self._player_tokens(s, active_idx) < 1:
                    raise GameError("Need 1 token to skip a song.")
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
                self._set_player_tokens(s, active_idx, self._player_tokens(s, active_idx) - 3)
                free_track = self._draw_track(s)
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
                if s["mode"] == "original":
                    cur["bonusAwarded"] = not bool(cur.get("bonusAwarded", False))
                else:
                    cur["artistTitleOk"] = not bool(cur.get("artistTitleOk", True))
                    cur["resolution"] = self._compute_resolution(s)

            elif op == "next_turn":
                if s["phase"] != "revealed":
                    raise GameError("Reveal the current song first.")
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

                s["history"].append({
                    "round": s["round"],
                    "playerId": active_player["id"],
                    "playerName": active_player["name"],
                    "outcome": res["outcome"],
                    "winnerId": res["winnerId"],
                    "winnerName": res["winnerName"],
                    "bonusToken": bool(cur.get("bonusAwarded")),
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
        cur = s.get("current") or {}
        phase = s["phase"]
        revealed = phase in ("revealed", "finished")

        current_view = {
            "audioTicket": cur.get("ticket"),
            "clipPart": cur.get("clipPart", 1),
            "clipSeconds": s["clipSeconds"],
            "placedSlot": cur.get("placedSlot"),
            "exactYear": cur.get("exactYear"),
            "challenges": list(cur.get("challenges") or []),
        }
        if revealed and cur.get("track"):
            track = cur["track"]
            current_view["reveal"] = {
                "title": track["title"],
                "artist": track["artist"],
                "year": int(track["year"]),
                "genres": track.get("genres", []),
                "cover": cur.get("cover"),
                "bonusAwarded": bool(cur.get("bonusAwarded")),
                "artistTitleOk": bool(cur.get("artistTitleOk", True)),
                "resolution": cur.get("resolution"),
            }

        return {
            "version": 1,
            "mode": s["mode"],
            "edition": s.get("edition", "normal"),
            "phase": phase,
            "round": s["round"],
            "targetCards": s["targetCards"],
            "clipSeconds": s["clipSeconds"],
            "genres": s["genres"],
            "decades": s["decades"],
            "activePlayerIndex": s["activePlayerIndex"],
            "activePlayerId": s["players"][s["activePlayerIndex"]]["id"],
            "winnerId": s.get("winnerId"),
            "sharedTokens": s.get("sharedTokens"),
            "remainingDeck": max(0, len(s["pool"]) - len(s["usedShas"])),
            "players": [
                {
                    "id": p["id"],
                    "name": p["name"],
                    "color": p["color"],
                    "avatar": p["avatar"],
                    "tokens": p["tokens"],
                    "timeline": list(p["timeline"]),
                    "stats": dict(p["stats"]),
                }
                for p in s["players"]
            ],
            "current": current_view,
            "history": s["history"][-20:],
        }
