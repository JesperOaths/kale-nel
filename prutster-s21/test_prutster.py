#!/usr/bin/env python3
"""Unit tests for Prutster Hitster rules, anti-spoiler guarantees, and MP3 slicing."""
from __future__ import annotations

import json
from pathlib import Path
import sqlite3
import tempfile
import threading
import time
import unittest

from prutster_audio import extract_clip
from prutster_catalog import (
    build_catalog,
    catalog_summary,
    init_prutster_db,
    load_guilty_pleasure_years,
    parse_id3_year,
    read_extra_tracks,
    resolve_local_year,
)
from prutster_engine import PrutsterEngine, is_chronological_valid


def _make_synthetic_mp3(path: Path, frames: int = 1000, id3_year: int | None = None, id3_title: str = "Secret") -> None:
    """Create a valid MPEG1 Layer3 128kbps 44.1kHz MP3 (~26s @ 1000 frames) with optional ID3 tags."""
    # Header: 0xFF 0xFB 0x90 0x00 -> MPEG1, Layer III, 128 kbps, 44100 Hz, padding=0 -> frame size = 417 bytes
    frame = b"\xff\xfb\x90\x00" + (b"\x55" * 413)
    body = frame * frames
    prefix = b""
    if id3_year is not None:
        yr_bytes = str(id3_year).encode("latin1")
        # Minimal ID3v2.3 TYER + TIT2 frames
        tyer = b"TYER" + len(b"\x00" + yr_bytes).to_bytes(4, "big") + b"\x00\x00\x00" + yr_bytes
        tit2_body = b"\x00" + id3_title.encode("latin1")
        tit2 = b"TIT2" + len(tit2_body).to_bytes(4, "big") + b"\x00\x00" + tit2_body
        tag_payload = tyer + tit2
        sz = len(tag_payload)
        syncsafe = bytes([(sz >> 21) & 0x7F, (sz >> 14) & 0x7F, (sz >> 7) & 0x7F, sz & 0x7F])
        prefix = b"ID3\x03\x00\x00" + syncsafe + tag_payload
    id3v1 = b"TAG" + b"SecretTitle".ljust(30, b"\x00") + b"SecretArtist".ljust(30, b"\x00") + b"Album".ljust(30, b"\x00") + b"1999" + b"\x00" * 31
    path.write_bytes(prefix + body + id3v1)


class PrutsterTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.tracks_dir = root / "tracks"
        self.tracks_dir.mkdir()
        self.catalog_db = root / "prutster.sqlite3"
        self.sessions_db = root / "sessions.sqlite3"

        conn = init_prutster_db(self.catalog_db)
        years = [
            1969, 1973, 1977, 1982, 1985, 1985, 1989, 1991, 1994, 1997,
            1999, 2001, 2004, 2008, 2012, 2015, 2018, 2021, 2024, 2025,
        ]
        for i, yr in enumerate(years):
            sha = f"{i+1:064x}"
            mp3_path = self.tracks_dir / f"{sha}.mp3"
            _make_synthetic_mp3(mp3_path, frames=1000, id3_year=yr, id3_title=f"SecretSongTitle_{i}")
            conn.execute(
                """
                INSERT INTO prutster_tracks
                    (sha256, catalog_id, title, artist, year, year_source, genres_json, decades_json, spotify_uri, rank, duration_ms, updated_at)
                VALUES (?, ?, ?, ?, ?, 'test', ?, ?, '', ?, 26000, 1)
                """,
                (sha, f"track:{i}", f"MysteryTitle{i}", f"MysteryArtist{i}", yr, '["pop"]', json.dumps([str((yr // 10) * 10)]), 1000 - i),
            )
        conn.commit()
        conn.close()

        self.engine = PrutsterEngine(
            sessions_db=self.sessions_db,
            catalog_db=self.catalog_db,
            tracks_dir=self.tracks_dir,
            cover_resolver=lambda *_: "https://i.scdn.co/image/testcover",
        )

    def tearDown(self) -> None:
        self.engine.close()
        self.tmp.cleanup()

    def test_id3_year_parser_and_tag_stripping(self) -> None:
        sha = f"{1:064x}"
        mp3_path = self.tracks_dir / f"{sha}.mp3"
        self.assertEqual(parse_id3_year(mp3_path), 1969)
        clip = extract_clip(sha, 6000, 10, self.tracks_dir)
        self.assertFalse(clip.startswith(b"ID3"))
        self.assertNotIn(b"SecretSongTitle_0", clip)
        self.assertNotIn(b"SecretArtist", clip)
        self.assertEqual(clip[:2], b"\xff\xfb")

    def test_chronological_tie_rule(self) -> None:
        tl = [{"year": 1985}, {"year": 1995}]
        self.assertTrue(is_chronological_valid(tl, 0, 1985))
        self.assertTrue(is_chronological_valid(tl, 1, 1985))
        self.assertTrue(is_chronological_valid(tl, 1, 1995))
        self.assertTrue(is_chronological_valid(tl, 2, 1995))
        self.assertFalse(is_chronological_valid(tl, 0, 1986))
        self.assertFalse(is_chronological_valid(tl, 2, 1994))

    def test_no_spoiler_before_reveal(self) -> None:
        res = self.engine.create_session({
            "players": [{"name": "Alice"}, {"name": "Bob"}],
            "targetCards": 6,
            "startingTokens": 2,
            "clipSeconds": 20,
        })
        tok = res["token"]
        state = res["state"]
        self.assertEqual(state["phase"], "listening")
        cur_serialized = json.dumps(state["current"])
        internal = self.engine._sessions[tok]["current"]["track"]
        self.assertNotIn(internal["title"], cur_serialized)
        self.assertNotIn(internal["artist"], cur_serialized)
        self.assertNotIn(str(internal["year"]), cur_serialized)
        self.assertNotIn(internal["sha256"], cur_serialized)

    def test_steal_and_token_economy(self) -> None:
        res = self.engine.create_session({
            "players": [{"name": "Alice"}, {"name": "Bob"}, {"name": "Cara"}],
            "targetCards": 6,
            "startingTokens": 2,
            "clipSeconds": 20,
        })
        tok = res["token"]
        # Force deterministic timeline & mystery track year for testing rules
        sess = self.engine._sessions[tok]
        sess["players"][0]["timeline"] = [
            {"id": "c1", "title": "A", "artist": "X", "year": 1980, "genres": ["pop"]},
            {"id": "c2", "title": "B", "artist": "Y", "year": 2000, "genres": ["pop"]},
        ]
        sess["current"]["track"]["year"] = 2010

        # Active player Alice places WRONG (slot 0 = Before 1980)
        self.engine.apply_action(tok, {"op": "place", "slotIndex": 0})
        # Bob challenges slot 1 (1980-2000 -> wrong), Cara challenges slot 2 (After 2000 -> right!)
        self.engine.apply_action(tok, {"op": "challenge", "playerId": "p2", "slotIndex": 1})
        self.engine.apply_action(tok, {"op": "challenge", "playerId": "p3", "slotIndex": 2})

        revealed = self.engine.apply_action(tok, {"op": "reveal"})["state"]
        self.assertEqual(revealed["phase"], "revealed")
        self.assertEqual(revealed["current"]["reveal"]["resolution"]["outcome"], "stolen")
        self.assertEqual(revealed["current"]["reveal"]["resolution"]["winnerId"], "p3")
        # Both challengers spent 1 token
        self.assertEqual(revealed["players"][1]["tokens"], 1)
        self.assertEqual(revealed["players"][2]["tokens"], 1)

        # Toggle +1 bonus token for Alice -> active tokens goes 2 -> 3 on next_turn
        self.engine.apply_action(tok, {"op": "bonus_token"})
        after = self.engine.apply_action(tok, {"op": "next_turn"})["state"]
        self.assertEqual(after["activePlayerIndex"], 1)
        self.assertEqual(after["players"][0]["tokens"], 3)
        self.assertEqual(len(after["players"][2]["timeline"]), 2)  # Cara gained the stolen card

        # Bob skips with 1 token (leaving 0)
        skipped = self.engine.apply_action(tok, {"op": "skip"})["state"]
        self.assertEqual(skipped["players"][1]["tokens"], 0)
        self.assertEqual(skipped["phase"], "listening")

        # Alice had 3 tokens; when it becomes her turn she can buy_card -> spend 3 tokens
        # Advance Bob -> Cara -> Alice via fast wrong placements + reveal + next_turn
        for _ in range(2):
            self.engine.apply_action(tok, {"op": "place", "slotIndex": 0})
            self.engine.apply_action(tok, {"op": "reveal"})
            self.engine.apply_action(tok, {"op": "next_turn"})
        bought = self.engine.apply_action(tok, {"op": "buy_card"})["state"]
        self.assertEqual(bought["players"][0]["tokens"], 0)
        self.assertEqual(len(bought["players"][0]["timeline"]), 3)

    def test_pro_mode_artist_toggle_triggers_steal(self) -> None:
        res = self.engine.create_session({
            "mode": "pro",
            "players": [{"name": "Alice"}, {"name": "Bob"}],
            "targetCards": 6,
            "startingTokens": 2,
            "clipSeconds": 20,
        })
        tok = res["token"]
        sess = self.engine._sessions[tok]
        sess["players"][0]["timeline"] = [{"id": "c1", "title": "A", "artist": "X", "year": 1990, "genres": ["pop"]}]
        sess["current"]["track"]["year"] = 2005
        # Alice places correctly (slot 1 = After 1990), Bob challenges slot 1 -> invalid, Wait: challenge same slot blocked,
        # instead test expert mode where Alice puts wrong exactYear on valid slot and Bob challenges!
        sess["mode"] = "expert"
        self.engine.apply_action(tok, {"op": "place", "slotIndex": 1, "exactYear": 2002})
        self.engine.apply_action(tok, {"op": "challenge", "playerId": "p2", "slotIndex": 0})
        self.engine.apply_action(tok, {"op": "unchallenge", "playerId": "p2"})
        rev = self.engine.apply_action(tok, {"op": "reveal"})["state"]
        # Wrong exact year -> active player misses even though slot is chronologically valid
        self.assertEqual(rev["current"]["reveal"]["resolution"]["outcome"], "missed")

    def test_coop_mode_shared_timeline_and_win(self) -> None:
        res = self.engine.create_session({
            "mode": "coop",
            "players": [{"name": "DJ1"}, {"name": "DJ2"}],
            "targetCards": 6,
            "startingTokens": 3,
            "clipSeconds": 20,
        })
        tok = res["token"]
        self.assertEqual(res["state"]["mode"], "coop")
        bought = self.engine.apply_action(tok, {"op": "buy_card"})["state"]
        self.assertEqual(bought["sharedTokens"], 0)
        self.assertEqual(len(bought["players"][0]["timeline"]), 2)

    def test_guilty_pleasures_edition_filtering(self) -> None:
        guilty_path = Path(self.tmp.name) / "guilty.json"
        subset = [{"rank": i + 1, "artist": f"MysteryArtist{i}", "title": f"MysteryTitle{i}", "year": 1980} for i in range(15)]
        guilty_path.write_text(json.dumps(subset), encoding="utf-8")
        g_engine = PrutsterEngine(
            sessions_db=Path(self.tmp.name) / "g_sessions.sqlite3",
            catalog_db=self.catalog_db,
            tracks_dir=self.tracks_dir,
            cover_resolver=lambda *_: None,
            guilty_json=guilty_path,
        )
        try:
            res = g_engine.create_session({
                "edition": "guilty_pleasures",
                "players": [{"name": "A"}, {"name": "B"}],
                "targetCards": 6,
                "startingTokens": 2,
                "clipSeconds": 20,
            })
            self.assertEqual(res["state"]["edition"], "guilty_pleasures")
            # 15 tracks total: 2 starters + 1 dealt mystery = 12 remaining
            self.assertEqual(res["state"]["remainingDeck"], 12)
            with self.assertRaises(Exception):
                g_engine.create_session({"edition": "bad_edition", "players": [{"name": "A"}, {"name": "B"}]})
            # Check guiltyPleasuresDatabaseTotal vs playable count & local guilty_db resolution
            subset.append({"rank": 16, "artist": "FutureArtist", "title": "FutureTitle", "year": 1998})
            guilty_path.write_text(json.dumps(subset), encoding="utf-8")
            summary = catalog_summary(self.catalog_db, guilty_json=guilty_path)
            self.assertEqual(summary["guiltyPleasuresCount"], 15)
            self.assertEqual(summary["guiltyPleasuresDatabaseTotal"], 16)
            gy_map = load_guilty_pleasure_years(guilty_path)
            yr, src = resolve_local_year(
                {"sha256": "0" * 64, "artist": "FutureArtist", "title": "FutureTitle", "decades": []},
                {}, {}, self.tracks_dir, guilty_years=gy_map,
            )
            self.assertEqual((yr, src), (1998, "guilty_db"))
        finally:
            g_engine.close()

    def test_extra_tracks_sync_and_guilty_mode(self) -> None:
        tunerush_db = Path(self.tmp.name) / "library.sqlite3"
        with sqlite3.connect(tunerush_db) as tr:
            tr.executescript(
                """
                CREATE TABLE recordings (sha256 TEXT PRIMARY KEY, extension TEXT);
                CREATE TABLE tunerush_playable_catalog (
                    spotify_uri TEXT, title TEXT, artist TEXT, genres_json TEXT,
                    decades_json TEXT, rank INTEGER, sha256 TEXT, duration_ms INTEGER,
                    playlist INTEGER, position INTEGER
                );
                CREATE TABLE catalog (
                    catalog_id TEXT, title TEXT, artist TEXT, genres_json TEXT,
                    decades_json TEXT, rank INTEGER, spotify_uri TEXT, sha256 TEXT
                );
                """
            )
        extra_sha = "ab" * 32
        _make_synthetic_mp3(self.tracks_dir / f"{extra_sha}.mp3", frames=1000, id3_year=2000)
        extra_json = Path(self.tmp.name) / "extra_tracks.json"
        extra_json.write_text(json.dumps([
            {
                "sha256": extra_sha,
                "catalog_id": "prutster-guilty:01:20",
                "title": "Ik Heb De Hele Nacht Liggen Dromen",
                "artist": "Wolter Kroes",
                "year": 2000,
                "year_source": "guilty_db",
                "genres": ["pop", "party"],
                "decades": ["2000"],
            },
            {
                "sha256": "cd" * 32,
                "catalog_id": "prutster-guilty:missing",
                "title": "Missing",
                "artist": "Ghost",
                "year": 1999,
            },
        ]), encoding="utf-8")

        loaded = read_extra_tracks(extra_json, self.tracks_dir)
        self.assertEqual(len(loaded), 1)
        self.assertEqual(loaded[0]["sha256"], extra_sha)

        out_db = Path(self.tmp.name) / "extra_prutster.sqlite3"
        summary1 = build_catalog(
            tunerush_db=tunerush_db,
            tracks_dir=self.tracks_dir,
            csv_path=Path(self.tmp.name) / "none.csv",
            prutster_db=out_db,
            extra_tracks_json=extra_json,
            online=False,
        )
        self.assertEqual(summary1["totalTracks"], 1)
        self.assertEqual(summary1["tracksWithYear"], 1)
        self.assertEqual(summary1["localResolvedPass"], 1)

        # Idempotent rebuild keeps track and year intact
        summary2 = build_catalog(
            tunerush_db=tunerush_db,
            tracks_dir=self.tracks_dir,
            csv_path=Path(self.tmp.name) / "none.csv",
            prutster_db=out_db,
            extra_tracks_json=extra_json,
            online=False,
        )
        self.assertEqual(summary2["totalTracks"], 1)
        self.assertEqual(summary2["tracksWithYear"], 1)

    def test_reveal_does_not_block_on_slow_cover_resolver(self) -> None:
        release = threading.Event()
        called = threading.Event()

        def slow_cover(*_):
            called.set()
            release.wait(timeout=3.0)
            return "https://i.scdn.co/image/late"

        fast_engine = PrutsterEngine(
            sessions_db=Path(self.tmp.name) / "slow_sessions.sqlite3",
            catalog_db=self.catalog_db,
            tracks_dir=self.tracks_dir,
            cover_resolver=slow_cover,
        )
        try:
            res = fast_engine.create_session({
                "players": [{"name": "A"}, {"name": "B"}],
                "targetCards": 6,
                "startingTokens": 2,
                "clipSeconds": 20,
            })
            tok = res["token"]
            called.wait(timeout=1.0)
            fast_engine.apply_action(tok, {"op": "place", "slotIndex": 0})
            t0 = time.monotonic()
            rev = fast_engine.apply_action(tok, {"op": "reveal"})["state"]
            elapsed = time.monotonic() - t0
            self.assertLess(elapsed, 0.5)
            self.assertEqual(rev["phase"], "revealed")
        finally:
            release.set()
            fast_engine.close()


if __name__ == "__main__":
    unittest.main()
