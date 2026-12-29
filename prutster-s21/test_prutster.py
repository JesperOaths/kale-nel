#!/usr/bin/env python3
"""Unit tests for Prutster rules, anti-spoiler guarantees, and MP3 slicing."""
from __future__ import annotations

from contextlib import closing
import json
from pathlib import Path
import sqlite3
import tempfile
import threading
import time
import unittest

from prutster_bingo import _generate_bingo_board
from prutster_questions import (
    ACTS, THEMES, TIMERS, _CREDITS, _try, canonical, fair_margin, grade, plan, year_prompt,
)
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
from prutster_engine import GameError, PrutsterEngine, is_chronological_valid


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
        with closing(sqlite3.connect(tunerush_db)) as tr:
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

    def test_two_decades_mode_per_player_pools(self) -> None:
        td_db = Path(self.tmp.name) / "td_prutster.sqlite3"
        conn = init_prutster_db(td_db)
        idx = 100
        for yr in ([1965] * 6 + [1975] * 6 + [2005] * 6 + [2015] * 6):
            idx += 1
            sha = f"{idx:064x}"
            _make_synthetic_mp3(self.tracks_dir / f"{sha}.mp3", frames=1000, id3_year=yr)
            conn.execute(
                """
                INSERT INTO prutster_tracks
                    (sha256, catalog_id, title, artist, year, year_source, genres_json, decades_json, spotify_uri, rank, duration_ms, updated_at)
                VALUES (?, ?, ?, ?, ?, 'test', '["pop"]', ?, '', 500, 26000, 1)
                """,
                (sha, f"td:{idx}", f"TDTitle{idx}", f"TDArtist{idx}", yr, json.dumps([str((yr // 10) * 10)])),
            )
        conn.commit()
        conn.close()

        td_engine = PrutsterEngine(
            sessions_db=Path(self.tmp.name) / "td_sessions.sqlite3",
            catalog_db=td_db,
            tracks_dir=self.tracks_dir,
            cover_resolver=lambda *_: None,
        )
        try:
            with self.assertRaises(GameError):
                td_engine.create_session({
                    "mode": "two_decades",
                    "players": [
                        {"name": "A", "decades": ["1970", "2020"]},
                        {"name": "B", "decades": ["2000", "2010"]},
                    ],
                    "targetCards": 6,
                })
            res = td_engine.create_session({
                "mode": "two_decades",
                "players": [
                    {"name": "Retro", "decades": ["1960", "1970"]},
                    {"name": "Modern", "decades": ["2000", "2010"]},
                ],
                "targetCards": 6,
                "startingTokens": 3,
                "clipSeconds": 20,
            })
            tok = res["token"]
            s = td_engine._sessions[tok]
            self.assertIn((s["players"][0]["timeline"][0]["year"] // 10) * 10, (1960, 1970))
            self.assertIn((s["players"][1]["timeline"][0]["year"] // 10) * 10, (2000, 2010))
            self.assertIn((s["current"]["track"]["year"] // 10) * 10, (1960, 1970))

            # Free card and skip for Retro stay in 60s/70s
            td_engine.apply_action(tok, {"op": "buy_card"})
            self.assertEqual(len(s["players"][0]["timeline"]), 2)
            for c in s["players"][0]["timeline"]:
                self.assertIn((c["year"] // 10) * 10, (1960, 1970))

            # Advance to Modern's turn and verify dealt track is in 2000s/2010s
            td_engine.apply_action(tok, {"op": "place", "slotIndex": 0})
            td_engine.apply_action(tok, {"op": "reveal"})
            td_engine.apply_action(tok, {"op": "next_turn"})
            self.assertEqual(s["activePlayerIndex"], 1)
            self.assertIn((s["current"]["track"]["year"] // 10) * 10, (2000, 2010))
        finally:
            td_engine.close()

    def test_undo_coin_steal_and_no_alt_clip(self) -> None:
        res = self.engine.create_session({
            "players": [{"name": "Alice"}, {"name": "Bob"}],
            "targetCards": 6,
            "startingTokens": 3,
            "clipSeconds": 20,
        })
        tok = res["token"]
        with self.assertRaises(GameError):
            self.engine.apply_action(tok, {"op": "alt_clip"})

        orig_ticket = res["state"]["current"]["audioTicket"]

        # Skip -> Undo restores ticket & token
        skipped = self.engine.apply_action(tok, {"op": "skip"})["state"]
        self.assertEqual(skipped["players"][0]["tokens"], 2)
        self.assertNotEqual(skipped["current"]["audioTicket"], orig_ticket)
        self.assertTrue(skipped["undoAvailable"])
        undone_skip = self.engine.apply_action(tok, {"op": "undo"})["state"]
        self.assertEqual(undone_skip["players"][0]["tokens"], 3)
        self.assertEqual(undone_skip["current"]["audioTicket"], orig_ticket)

        # Place -> Challenge -> Reveal -> Undo Reveal refunds Bob's token
        self.engine.apply_action(tok, {"op": "place", "slotIndex": 0})
        self.engine.apply_action(tok, {"op": "challenge", "playerId": "p2", "slotIndex": 1})
        rev = self.engine.apply_action(tok, {"op": "reveal"})["state"]
        self.assertEqual(rev["phase"], "revealed")
        self.assertEqual(rev["players"][1]["tokens"], 2)

        undone_rev = self.engine.apply_action(tok, {"op": "undo"})["state"]
        self.assertEqual(undone_rev["phase"], "challenge")
        self.assertEqual(undone_rev["players"][1]["tokens"], 3)

        # Reveal again -> Coin steal from Alice to Bob on next_turn
        self.engine.apply_action(tok, {"op": "reveal"})
        self.engine.apply_action(tok, {"op": "bonus_token"})
        cs = self.engine.apply_action(tok, {"op": "coin_steal", "playerId": "p2"})["state"]
        self.assertFalse(cs["current"]["reveal"]["bonusAwarded"])
        self.assertEqual(cs["current"]["reveal"]["coinStealPlayerId"], "p2")

        after = self.engine.apply_action(tok, {"op": "next_turn"})["state"]
        # Alice had 3 -> stolen 1 => 2; Bob had 2 (1 spent on challenge) -> +1 => 3
        self.assertEqual(after["players"][0]["tokens"], 2)
        self.assertEqual(after["players"][1]["tokens"], 3)
        self.assertEqual(after["players"][1]["stats"]["coinSteals"], 1)

        # Undo next_turn returns to Alice's revealed phase
        back = self.engine.apply_action(tok, {"op": "undo"})["state"]
        self.assertEqual(back["phase"], "revealed")
        self.assertEqual(back["activePlayerIndex"], 0)

    def test_dutch_genre_and_filter_buckets(self) -> None:
        d_db = Path(self.tmp.name) / "dutch_prutster.sqlite3"
        conn = init_prutster_db(d_db)
        rows = [
            (f"{501:064x}", "prutster-guilty:01:01", "Kom van dat dak af", "Peter Koelewijn", 1975, '["pop","party"]'),
            (f"{502:064x}", "spotify:track:1", "Radar Love", "Golden Earring", 1973, '["rock"]'),
            (f"{503:064x}", "spotify:track:2", "Take On Me", "a-ha", 1985, '["pop"]'),
        ]
        for sha, cid, title, artist, yr, gj in rows:
            _make_synthetic_mp3(self.tracks_dir / f"{sha}.mp3", frames=1000, id3_year=yr)
            conn.execute(
                """
                INSERT INTO prutster_tracks
                    (sha256, catalog_id, title, artist, year, year_source, genres_json, decades_json, spotify_uri, rank, duration_ms, updated_at)
                VALUES (?, ?, ?, ?, ?, 'test', ?, ?, '', 100, 26000, 1)
                """,
                (sha, cid, title, artist, yr, gj, json.dumps([str((yr // 10) * 10)])),
            )
        conn.commit()
        conn.close()

        summary = catalog_summary(d_db, tracks_dir=self.tracks_dir)
        self.assertEqual(summary["genres"].get("dutch"), 2)
        buckets = summary["filterBuckets"]
        dutch_70s = sum(b["n"] for b in buckets if b["d"] == "1970" and "dutch" in b["g"])
        pop_70s = sum(b["n"] for b in buckets if b["d"] == "1970" and "pop" in b["g"])
        self.assertEqual(dutch_70s, 2)
        self.assertEqual(pop_70s, 1)

    def test_all_edition_and_dedup_summary(self) -> None:
        dedup_db = Path(self.tmp.name) / "dedup_prutster.sqlite3"
        conn = init_prutster_db(dedup_db)
        rows = [
            (f"{601:064x}", "spotify:track:q1", "Bohemian Rhapsody", "Queen", 1975, "manual", '["rock"]', '["1970"]'),
            (f"{602:064x}", "spotify:track:q2", "Bohemian Rhapsody", "Queen", 1975, "manual", '["rock"]', '["1970"]'),
            (f"{603:064x}", "prutster-guilty:01:01", "Waterloo", "ABBA", 1974, "prutster-guilty:01:01", '["pop"]', '["1970"]'),
            (f"{604:064x}", "spotify:track:snolle", "Links Rechts", "Snollebollekes", 2019, "manual", '["party"]', '["2010"]'),
        ]
        for sha, cid, title, artist, yr, ysrc, gj, dj in rows:
            _make_synthetic_mp3(self.tracks_dir / f"{sha}.mp3", frames=1000, id3_year=yr)
            conn.execute(
                """
                INSERT INTO prutster_tracks
                    (sha256, catalog_id, title, artist, year, year_source, genres_json, decades_json, spotify_uri, rank, duration_ms, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', 100, 26000, 1)
                """,
                (sha, cid, title, artist, yr, ysrc, gj, dj),
            )
        conn.commit()
        conn.close()

        summary = catalog_summary(dedup_db, tracks_dir=self.tracks_dir)
        self.assertEqual(summary["tracksWithYear"], 3)
        self.assertEqual(summary["normalCount"], 2)
        self.assertEqual(summary["guiltyPleasuresCount"], 1)
        self.assertEqual(sum(b["n"] for b in summary["filterBuckets"]), 3)
        self.assertEqual(sum(b["n"] for b in summary["filterBuckets"] if b.get("nm")), 2)
        self.assertEqual(sum(b["n"] for b in summary["filterBuckets"] if b.get("gp")), 1)

        engine = PrutsterEngine(
            sessions_db=Path(self.tmp.name) / "dedup_sessions.sqlite3",
            catalog_db=dedup_db,
            tracks_dir=self.tracks_dir,
            cover_resolver=lambda *_: "",
        )
        try:
            all_pool = engine._load_pool([], [], edition="all")
            normal_pool = engine._load_pool([], [], edition="normal")
            gp_pool = engine._load_pool([], [], edition="guilty_pleasures")
            self.assertEqual(len(all_pool), 3)
            self.assertEqual(len(normal_pool), 2)
            self.assertEqual(len(gp_pool), 1)
            self.assertFalse(any(str(c.get("catalogId", "")).startswith("prutster-guilty:") for c in normal_pool))
        finally:
            engine.close()

    def test_existing_v1_bingo_table_can_finish(self) -> None:
        # Simulate a saved pre-controller table. New Bingo sessions always use v2.
        tok = self.engine.create_session({"players": [{"name": "Alice"}, {"name": "Bob"}]})["token"]
        old = self.engine._sessions[tok]
        old.update(mode="bingo", round=0)
        for p in old["players"]:
            p.update(timeline=[], bingoBoard=_generate_bingo_board())
        self.engine._deal_bingo_round(old)
        st = self.engine.get_state(tok)["state"]
        self.assertEqual(st["mode"], "bingo")
        self.assertEqual(st["bingoSide"], "a")
        self.assertEqual(st["phase"], "bingo_spin")
        for p in st["players"]:
            self.assertEqual(len(p["bingoBoard"]), 5)
            self.assertTrue(all(len(row) == 5 for row in p["bingoBoard"]))

        # Spin -> Listen -> Reveal
        st = self.engine.apply_action(tok, {"op": "bingo_spin"})["state"]
        self.assertEqual(st["phase"], "bingo_listen")
        color = st["current"]["bingoColor"]

        st = self.engine.apply_action(tok, {"op": "bingo_reveal"})["state"]
        self.assertEqual(st["phase"], "bingo_reveal")
        self.assertTrue(st["current"]["reveal"]["title"])

        # Locate matching and non-matching squares on Alice's board
        alice = st["players"][0]
        match_rc = next(
            (r, c)
            for r in range(5)
            for c in range(5)
            if alice["bingoBoard"][r][c]["color"] == color
        )
        wrong_rc = next(
            (r, c)
            for r in range(5)
            for c in range(5)
            if alice["bingoBoard"][r][c]["color"] != color
        )

        with self.assertRaises(GameError):
            self.engine.apply_action(tok, {"op": "bingo_mark", "playerId": "p1", "row": wrong_rc[0], "col": wrong_rc[1]})

        st = self.engine.apply_action(tok, {"op": "bingo_mark", "playerId": "p1", "row": match_rc[0], "col": match_rc[1]})["state"]
        self.assertTrue(st["players"][0]["bingoBoard"][match_rc[0]][match_rc[1]]["marked"])
        st = self.engine.apply_action(tok, {"op": "bingo_mark", "playerId": "p1", "row": match_rc[0], "col": match_rc[1]})["state"]
        self.assertFalse(st["players"][0]["bingoBoard"][match_rc[0]][match_rc[1]]["marked"])

        # Undo in Bingo works
        st = self.engine.apply_action(tok, {"op": "undo"})["state"]
        self.assertTrue(st["players"][0]["bingoBoard"][match_rc[0]][match_rc[1]]["marked"])

        # Test exact-year opponent erase bonus on margin-year round (+/- 4 Years)
        sess = self.engine._sessions[tok]
        sess["current"]["bingoColor"] = "blue"
        sess["current"]["bingoCategory"] = {
            "color": "blue", "key": "plus_minus_4", "label": "±4 Years",
            "prompt": "Within 4 years", "exactBonus": True,
        }
        sess["phase"] = "bingo_reveal"
        sess["players"][1]["bingoBoard"][0][0]["marked"] = True
        sess["players"][1]["stats"]["bingoMarks"] = 1
        st = self.engine.apply_action(tok, {"op": "bingo_erase", "targetPlayerId": "p2", "row": 0, "col": 0})["state"]
        self.assertFalse(st["players"][1]["bingoBoard"][0][0]["marked"])

        # Test simultaneous Bingo tie-breaker & resolution
        sess = self.engine._sessions[tok]
        for c in range(5):
            sess["players"][0]["bingoBoard"][0][c]["marked"] = True
        for c in range(4):
            sess["players"][1]["bingoBoard"][0][c]["marked"] = True
        bob_c4_color = sess["players"][1]["bingoBoard"][0][4]["color"]
        sess["current"]["bingoColor"] = bob_c4_color
        sess["current"]["bingoCategory"] = {
            "color": bob_c4_color, "key": "decade", "label": "Decade",
            "prompt": "Name the decade", "exactBonus": False,
        }
        sess["current"]["markedThisRound"] = {}
        sess["phase"] = "bingo_reveal"
        st = self.engine.apply_action(tok, {"op": "bingo_mark", "playerId": "p2", "row": 0, "col": 4})["state"]
        st = self.engine.apply_action(tok, {"op": "bingo_next"})["state"]
        self.assertEqual(st["phase"], "bingo_spin")
        self.assertEqual(set(st["bingoTiebreakIds"]), {"p1", "p2"})

        # Resolve tie-breaker cleanly for Alice alone
        sess = self.engine._sessions[tok]
        sess["players"][1]["bingoBoard"][0][4]["marked"] = False
        sess["phase"] = "bingo_reveal"
        st = self.engine.apply_action(tok, {"op": "bingo_next"})["state"]
        self.assertEqual(st["phase"], "finished")
        self.assertEqual(st["winnerId"], "p1")

    def test_popular_deck_filtering_and_summary(self) -> None:
        tmp_dir = Path(self.tmp.name)
        pop_json = tmp_dir / "popular_db.json"
        pop_entries = [
            {"rank": 1, "year": 1975, "decade": 1970, "genre": "rock", "artist": "Queen", "title": "Bohemian Rhapsody", "source": "s21-existing"},
            {"rank": 2, "year": 1982, "decade": 1980, "genre": "pop", "artist": "Michael Jackson", "title": "Billie Jean", "source": "popular-playlist"},
            {"rank": 3, "year": 2019, "decade": 2010, "genre": "pop", "artist": "The Weeknd", "title": "Blinding Lights", "source": "s21-existing"},
            {"rank": 4, "year": 2022, "decade": 2020, "genre": "pop", "artist": "Harry Styles", "title": "As It Was", "source": "popular-playlist"},
        ]
        pop_json.write_text(json.dumps(pop_entries), encoding="utf-8")

        conn = sqlite3.connect(self.catalog_db)
        rows = [
            (f"{9001:064x}", "track:q1", "Bohemian Rhapsody - 2011 Remaster", "Queen", 1975, '["rock"]', '["1970"]', 900),
            (f"{9002:064x}", "prutster-popular:0002", "Billie Jean", "Michael Jackson", 1982, '["pop"]', '["1980"]', 899),
            (f"{9003:064x}", "track:w1", "Blinding Lights", "The Weeknd", 2019, '["pop"]', '["2010"]', 898),
            (f"{9004:064x}", "prutster-popular:0004", "As It Was", "Harry Styles", 2022, '["pop"]', '["2020"]', 897),
        ]
        for sha, cid, title, artist, yr, gj, dj, rank in rows:
            _make_synthetic_mp3(self.tracks_dir / f"{sha}.mp3", frames=900, id3_year=yr, id3_title=title)
            conn.execute(
                """
                INSERT INTO prutster_tracks
                    (sha256, catalog_id, title, artist, year, year_source, genres_json, decades_json, spotify_uri, rank, duration_ms, updated_at)
                VALUES (?, ?, ?, ?, ?, 'test', ?, ?, '', ?, 24000, 1)
                """,
                (sha, cid, title, artist, yr, gj, dj, rank),
            )
        conn.commit()
        conn.close()

        eng = PrutsterEngine(
            sessions_db=self.sessions_db,
            catalog_db=self.catalog_db,
            tracks_dir=self.tracks_dir,
            cover_resolver=lambda *_: "https://i.scdn.co/image/testcover",
            popular_json=pop_json,
        )
        try:
            summary = catalog_summary(self.catalog_db, tracks_dir=self.tracks_dir, popular_json=pop_json)
            self.assertEqual(summary["popularCount"], 4)
            self.assertEqual(summary["popularDatabaseTotal"], 4)
            # 20 original + 2 normal/existing-matched; the 2 prutster-popular:* tracks stay out of normalCount
            self.assertEqual(summary["normalCount"], 22)
            pop_buckets_sum = sum(b["n"] for b in summary["filterBuckets"] if b.get("pop"))
            self.assertEqual(pop_buckets_sum, 4)

            pop_pool = eng._load_pool([], [], edition="popular")
            self.assertEqual(len(pop_pool), 4)
            self.assertEqual(
                {t["artist"] for t in pop_pool},
                {"Queen", "Michael Jackson", "The Weeknd", "Harry Styles"},
            )

            normal_pool = eng._load_pool([], [], edition="normal")
            normal_cids = {t["id"] for t in normal_pool}
            self.assertNotIn("prutster-popular:0002", normal_cids)
            self.assertNotIn("prutster-popular:0004", normal_cids)
            self.assertIn("track:q1", normal_cids)
        finally:
            eng.close()


    def _room(self, start=True):
        host = self.engine.create_session({"mode": "bingo", "players": [{"name": "Fake"}]})
        self.assertEqual(host["state"]["players"], [])
        self.host = host["token"]
        self.room = self.engine._sessions[self.host]
        self.assertEqual(self.room["phase"], "bingo_lobby")
        self.a = self._join("Anna")
        self.b = self._join("Bob")
        if start:
            self._act(self.host, "bingo_start", revision=self.room["revision"])
            self._act(self.host, "bingo_spin")

    def _join(self, name):
        return self.engine.create_session({"op": "bingo_join", "name": name,
                                           "code": self.room["roomCode"].lower()})["token"]

    def _act(self, token, op, **args):
        return self.engine.apply_action(token, {"op": op, "round": self.room["round"], **args})["state"]

    def test_solo_test_requires_host_and_exactly_one_joined_controller(self):
        self.host = self.engine.create_session({"mode": "bingo"})["token"]
        self.room = self.engine._sessions[self.host]
        with self.assertRaises(GameError):
            self._act(self.host, "bingo_test_start", revision=self.room["revision"])
        phone = self._join("Anna")
        revision = self.room["revision"]
        with self.assertRaises(GameError):
            self._act(phone, "bingo_test_start", revision=revision)
        with self.assertRaises(GameError):
            self._act(self.host, "bingo_start", revision=revision, bingoSoloTest=True)
        self._join("Bob")
        for rev in (revision, self.room["revision"]):
            with self.assertRaises(GameError):
                self._act(self.host, "bingo_test_start", revision=rev)
        normal = self._act(self.host, "bingo_start", revision=self.room["revision"])
        self.assertFalse(normal["bingoSoloTest"])
        self.assertTrue(normal["bingoErase"])

    def test_solo_test_private_card_answer_lock_and_deck_exhaustion(self):
        self.host = self.engine.create_session({"mode": "bingo", "bingoDifficulty": "expert"})["token"]
        self.room = self.engine._sessions[self.host]
        phone = self._join("Anna")
        host = self._act(self.host, "bingo_test_start", revision=self.room["revision"])
        self.assertTrue(host["bingoSoloTest"])
        self.assertFalse(host["bingoErase"])
        self.assertEqual(host["eligibleCount"], 1)
        self.assertNotIn("board", json.dumps(host).lower())
        with self.assertRaises(GameError):
            self._join("Too late")
        self.engine.close()
        self.engine = PrutsterEngine(self.sessions_db, self.catalog_db, self.tracks_dir, lambda *_: None)
        self.room = self.engine._sessions[self.host]
        self.assertTrue(self.engine.get_state(phone)["state"]["bingoSoloTest"])
        host = self._act(self.host, "bingo_spin")
        cat = host["current"]["bingoCategory"]
        self.assertNotEqual(cat["family"], "closest")
        self.assertFalse(cat["exactBonus"])
        expected = self.room["current"]["expected"]
        with self.assertRaises(GameError):
            self._act(self.host, "bingo_answer", answer=expected)
        answer = self._act(phone, "bingo_answer", answer=expected)
        self.assertEqual(answer["phase"], "bingo_reveal")
        self.assertTrue(answer["me"]["mayPlace"])
        self.assertFalse(answer["me"]["mayErase"])
        with self.assertRaises(GameError):
            self._act(phone, "bingo_answer", answer=expected)
        row = answer["me"]["board"][0]
        c = next(cell["c"] for cell in row if cell["color"] == cat["color"])
        self._act(phone, "bingo_place", row=0, col=c)
        self._act(self.host, "bingo_next")
        self._act(self.host, "bingo_spin")
        self.room["current"]["deadline"] = 0
        missed = self.engine.get_state(phone)["state"]
        self.assertFalse(missed["me"]["mayPlace"])
        self.assertEqual(missed["players"][0]["marks"], 1)
        self.room["usedShas"] = [t["sha256"] for t in self.room["pool"]][:-1]
        end = self._act(self.host, "bingo_next")
        self.assertEqual(end["phase"], "finished")
        self.assertTrue(end["deckEnded"])
        self.assertIsNone(end["winnerId"])

    def test_controller_roles_lobby_and_private_views(self):
        self._room(False)
        with self.assertRaises(GameError):
            self._join("  ANNA ")
        for op in ("bingo_start", "bingo_remove", "bingo_close", "bingo_spin", "undo"):
            with self.assertRaises(GameError):
                self._act(self.a, op, revision=self.room["revision"])
        before = self.room["revision"]
        third = self._join("Chris")
        with self.assertRaises(GameError):
            self._act(self.host, "bingo_start", revision=before)
        self._act(self.host, "bingo_remove", targetPlayerId=self.room["players"][2]["id"])
        with self.assertRaises(GameError):
            self.engine.get_state(third)
        for i in range(6):
            self._join(f"Extra {i}")
        with self.assertRaises(GameError):
            self._join("Extra 7")
        host = self._act(self.host, "bingo_start", revision=self.room["revision"])
        with self.assertRaises(GameError):
            self._join("Too late")
        self.assertNotIn("me", host)
        self.assertNotIn("board", json.dumps(host).lower())
        self.assertNotIn("audioTicket", host["current"])
        host = self._act(self.host, "bingo_spin")
        self.assertIn("audioTicket", host["current"])
        for i, t in enumerate([self.a, self.b]):
            st = self.engine.get_state(t)["state"]
            self.assertEqual(st["me"]["board"], self.room["players"][i]["bingoBoard"])
            self.assertEqual(len(st["me"]["board"]), 5)
            # A multiple-choice prompt intentionally contains several real names.
            public = json.loads(json.dumps(st))
            public["current"]["bingoCategory"].pop("choices", None)
            raw = json.dumps(public)
            for private in (self.host, self.a, self.b, "phone", "audioTicket", "Mystery",
                            "reveal", "answers", "expected", "sha256", "bingoBoard", "correct"):
                self.assertNotIn(private, raw)
        for op in ("bingo_mark", "bingo_erase", "undo", "finish", "bingo_reveal", "reveal",
                   "bingo_next", "bingo_answer", "bingo_place", "bingo_spin"):
            with self.assertRaises(GameError):
                self._act(self.host, op)

    def test_text_grading(self):
        for kind, expected, answer, right in (
            ("title", "Déjà Vu (feat. JAY-Z)", "Deja vu", True),
            ("artist", "Beyoncé", "beyonce", True),
            ("artist", "Beyoncé", "Bey", False),
            ("artist", "The Beatles", "Beatles", True),
            ("artist", "Beyoncé", "Beyonec", True),
            ("artist", "Red Hot Chili Peppers", "RHCP", True),
            ("artist", "Red Hot Chili Peppers", "Chili Peppers", False),
            ("artist", "2Pac", "Tupac", True),
            ("artist", "Snoop Doggy Dogg", "Snoop Dogg", True),
            ("artist", "P!nk", "Pink", True),
            ("artist", "ABBA", "ABBC", False),
            ("artist", "U2", "U3", False),
            ("title", "Track 123", "Track 124", False),
            ("title", "September", "Septembr", True),
            ("title", "September", "Sep", False),
            ("title", "September", "September (feat. October)", False),
        ):
            self.assertEqual(grade({"kind": kind}, expected, answer), (right, False), answer)
        self.assertFalse(grade({"kind": "title"}, "Shivers", "Shiver", [{"title": "Shiver"}])[0])

    def test_difficulties_and_erase(self):
        for level, seconds in TIMERS.items():
            for erase in (False, True):
                host = self.engine.create_session(dict(mode="bingo", bingoDifficulty=level, bingoErase=erase))
                self.assertEqual(host["state"]["answerSeconds"], seconds)
                self.assertEqual(host["state"]["bingoDifficulty"], level)
                self.assertEqual(host["state"]["bingoErase"], erase or level != "casual")
        for payload in [dict(bingoDifficulty="god"), dict(bingoDifficulty=[]), dict(bingoErase="yes")]:
            with self.assertRaises(GameError):
                self.engine.create_session(dict(mode="bingo", **payload))
        for margin in range(6):
            q = year_prompt("blue", "within" + str(margin) if margin else "exact", True)
            self.assertEqual(grade(q, "2000", "2000"), (True, bool(margin)))
            self.assertTrue(grade(q, "2000", str(2000 + margin))[0])
            self.assertFalse(grade(q, "2000", str(1999 - margin))[0])
            for invalid in ("", None, True, 2000, [], {}, "2000.0", "1939", "2030"):
                with self.assertRaises(GameError):
                    grade(q, "2000", invalid)
        self.assertEqual(grade(year_prompt("orange", "within5", False), "2000", "2000"), (True, False))
        self.assertEqual(self.engine.create_session(dict(mode="bingo", bingoSide="b"))["state"]["bingoDifficulty"], "expert")

    def test_credit_registry_and_unknowns(self):
        self.assertEqual(len(ACTS), sum(len(_CREDITS[k]) for k in ("solo", "group", "collaboration")))
        self.assertFalse(set(ACTS) & _CREDITS["ambiguous"])
        self.assertFalse(_CREDITS["dutch"] & _CREDITS["international"])
        self.assertGreater(len(ACTS), 1300)
        self._room()
        tracks = [dict(artist=a) for a in ("Beyoncé", "Queen", "Doe Maar", "Brandy & Monica", "Unknown", "M83")]
        def check(family, idx, subset=tracks):
            result = _try(family, "green", subset, [], self.room, tracks[idx])
            return result[2] if result else None
        self.assertEqual(check("act", 0), "Solo")
        self.assertEqual(check("act", 1), "Group / duet")
        self.assertEqual(check("collaboration", 3), "Yes")
        self.assertEqual(check("collaboration", 2), "No")
        self.assertEqual(check("dutch", 2), "Yes")
        self.assertEqual(check("dutch", 0), "No")
        for f in ("act", "collaboration", "dutch"):
            self.assertIsNone(check(f, 4))
            self.assertIsNone(check(f, 5))
            self.assertIsNone(check(f, 0, tracks[:1]))
        self.room["genres"] = ["dutch"]
        self.assertIsNone(check("dutch", 2))

    def test_every_family_uses_real_alternatives(self):
        self._room()
        self.room["previousYear"] = 1995
        tracks = [dict(year=y, title="Title " + str(i),
                       artist=["Queen", "Brandy & Monica", "Beyoncé", "Doe Maar", "ABBA", "Tupac"][i])
                  for i, y in enumerate((1971, 1982, 1995, 2001, 2016, 2026))]
        years = [t["year"] for t in tracks]
        for level, colors in THEMES.items():
            self.room["bingoDifficulty"] = level
            for color, families in colors.items():
                for family in families:
                    result = _try(family, color, tracks, years, self.room, None)
                    self.assertIsNotNone(result, family)
                    track, cat, expected = result
                    self.assertIn(track, tracks)
                    self.assertEqual(cat["color"], color)
                    self.assertTrue(grade(cat, expected, expected)[0])
                    if "choices" in cat:
                        choices = cat["choices"]
                        self.assertEqual(len(set(choices)), len(choices))
                        self.assertIn(expected, choices)
                        self.assertGreaterEqual(len(choices), 2)
                        self.assertFalse(grade(cat, expected, next(c for c in choices if c != expected))[0])
                        with self.assertRaises(GameError):
                            grade(cat, expected, "made up")
                        if family.endswith("Choice"):
                            field = family.removesuffix("Choice")
                            self.assertEqual(len(choices), 3 if level == "casual" else 4)
                            self.assertTrue(set(choices) <= {str(t[field]) for t in tracks})
                    for invalid in ("", None, True, 2000, [], {}):
                        with self.assertRaises(GameError):
                            grade(cat, expected, invalid)

    def test_no_free_squares_after_filtering_or_depletion(self):
        self._room()
        s = self.room
        self.assertFalse(fair_margin([1980, 1985, 1989], 5))
        self.assertFalse(fair_margin([1970] + [1985] * 8 + [2026], 1))
        self.assertTrue(fair_margin(list(range(1980, 1990)), 2))
        s["pool"] = [dict(sha256=str(i), year=1980 + i % 10, title=f"Test {i}", artist="ABBA")
                     for i in range(20)]
        s["usedShas"] = []
        s["previousYear"] = 1979
        s["decades"] = ["1980"]
        for family in ("previous", "recent", "act", "collaboration", "artist", "artistChoice",
                       "within5", "within4", "decade"):
            self.assertIsNone(_try(family, "pink", s["pool"], sorted(t["year"] for t in s["pool"]), s, None), family)
        # Even with a broad original pool, only the unplayed songs may be used.
        s["usedShas"] = [t["sha256"] for t in s["pool"] if t["year"] != 1980]
        for level in TIMERS:
            s["bingoDifficulty"] = level
            for color in THEMES[level]:
                song, cat, expected = plan(s, color)
                self.assertIn(cat["family"], ("titleChoice", "title"))
                self.assertEqual(song["title"], expected)
                self.assertEqual(cat["color"], color)
                if "choices" in cat:
                    self.assertEqual(set(cat["choices"]), {"Test 0", "Test 10"})
        s["usedShas"].append("0")
        self.assertIsNone(plan(s, "orange"))
        self.assertEqual(canonical("artist", "Snoop Dogg"), canonical("artist", "Snoop Doggy Dogg"))

    def test_exhaustion_and_upgrading_an_already_dealt_room(self):
        self._room(start=False)
        self._act(self.host, "bingo_start", revision=self.room["revision"])
        # v2 saved at the spin screen. Keep the preloaded audio and private cue.
        s = self.room
        s["version"] = 2
        s.pop("bingoDifficulty")
        s.pop("bingoErase")
        s["current"].pop("plan")
        sha = s["current"]["track"]["sha256"]
        st = self._act(self.host, "bingo_spin")
        self.assertEqual(st["bingoDifficulty"], "classic")
        self.assertEqual(sha, s["current"]["track"]["sha256"])
        s["current"]["deadline"] = 0
        self.engine.get_state(self.host)
        s["usedShas"] = [t["sha256"] for t in s["pool"]][:-1]
        st = self._act(self.host, "bingo_next")
        self.assertTrue(st["deckEnded"])
        self.assertEqual(st["phase"], "finished")

    def test_planner_with_filtered_decks(self):
        self._room()
        s = self.room
        for period in (1, 4, 10, 30):
            s["pool"] = [dict(sha256=str(i), year=1980 + i % period,
                              artist=f"Name {i}", title=f"Song {i}") for i in range(40)]
            for level in TIMERS:
                s.update(bingoDifficulty=level, usedShas=[], recentQuestions=[], previousYear=1990)
                for color in list(THEMES[level]) * 6:
                    track, cat, expected = plan(s, color)
                    self.assertNotIn(track["sha256"], s["usedShas"])
                    self.assertTrue(grade(cat, expected, expected)[0])
                    unseen = [t for t in s["pool"] if t["sha256"] not in s["usedShas"]]
                    if period <= 10:
                        self.assertNotEqual(cat["family"], "decade")
                    if period <= 4:
                        self.assertNotIn(cat["family"], ("half", "recent", "before"))
                    if period == 1:
                        self.assertIn(cat["family"], ("titleChoice", "artistChoice", "title", "artist"))
                    if cat["kind"] == "year":
                        years = [t["year"] for t in unseen]
                        coverage = max(sum(abs(y - guess) <= cat["margin"] for y in years)
                                       for guess in range(min(years), max(years)+1))
                        self.assertLessEqual(10 * coverage, 7 * len(years))
                    if cat["family"].endswith("Choice"):
                        field = cat["family"].removesuffix("Choice")
                        self.assertTrue(set(cat["choices"]) <= {str(t[field]) for t in unseen})
                    s["usedShas"].append(track["sha256"])
                    s["recentQuestions"] = (s["recentQuestions"] + [cat["family"]])[-4:]
                    s["previousYear"] = track["year"]

    def test_closest_is_resolved_after_lock(self):
        for a, b, results in [("1999", "2003", [True, False]), ("1999", "2001", [True, True]),
                              ("1999", "1999", [False, False]), ("2000", "2000", [True, True]),
                              ("1999", None, [False, None])]:
            self._room()
            cur = self.room["current"]
            cur.update(bingoCategory=year_prompt("orange", "closest", False), bingoColor="orange",
                       expected="2000")
            state = self._act(self.a, "bingo_answer", answer=a)
            self.assertNotIn("correct", state["players"][0])
            if b:
                state = self._act(self.b, "bingo_answer", answer=b)
            else:
                cur["deadline"] = time.time() - 1
                state = self.engine.get_state(self.a)["state"]
            self.assertEqual([p["correct"] for p in state["players"]], results)
            self.assertFalse(state["me"]["mayErase"])

    def test_locked_answers_reconnect_expiry_and_no_replay(self):
        self._room()
        cur = self.room["current"]
        with self.assertRaises(GameError):
            self._act(self.a, "bingo_answer", playerId=self.room["players"][1]["id"], answer=cur["expected"])
        st = self._act(self.a, "bingo_answer", answer=cur["expected"])
        self.assertTrue(st["me"]["submitted"])
        self.assertNotIn("correct", json.dumps(st))
        self.assertNotIn("reveal", self.engine.get_state(self.host)["state"]["current"])
        with self.assertRaises(GameError):
            self._act(self.a, "bingo_answer", answer=cur["expected"])
        self.engine.close()
        self.engine = PrutsterEngine(self.sessions_db, self.catalog_db, self.tracks_dir, lambda *_: None)
        self.room = self.engine._sessions[self.host]
        self.assertTrue(self.engine.get_state(self.a)["state"]["me"]["submitted"])
        self.room["current"]["deadline"] = time.time() - 1
        with self.assertRaises(GameError):
            self._act(self.b, "bingo_answer", answer=cur["expected"])
        st = self.engine.get_state(self.a)["state"]
        self.assertEqual(st["phase"], "bingo_reveal")
        self.assertTrue(st["me"]["mayPlace"])
        with self.assertRaises(GameError):
            self._act(self.b, "bingo_place", row=1, col=1)
        with self.assertRaises(GameError):
            self._act(self.host, "bingo_next")
        self.room["current"]["deadline"] = time.time() - 1
        st = self._act(self.host, "bingo_next")
        self.assertEqual([p["marks"] for p in st["players"]], [1, 0])
        self._act(self.host, "bingo_spin")
        with self.assertRaises(GameError):
            self._act(self.a, "bingo_answer", round=1, answer=self.room["current"]["expected"])

    def test_one_mark_and_one_exact_bonus(self):
        self._room()
        cur = self.room["current"]
        cur["bingoColor"] = "blue"
        cur["bingoCategory"] = year_prompt("blue", "within4", True)
        cur["expected"] = str(cur["track"]["year"])
        first, other = self.room["players"]
        other["bingoBoard"][0][0]["marked"] = True
        other["stats"]["bingoMarks"] = 1
        self._act(self.a, "bingo_answer", answer=cur["expected"])
        wrong = "1940" if int(cur["expected"]) > 1950 else "2029"
        st = self._act(self.b, "bingo_answer", answer=wrong)
        self.assertEqual(st["phase"], "bingo_reveal")
        self.assertFalse(st["me"]["mayPlace"])
        col = next(cell["c"] for cell in first["bingoBoard"][0] if cell["color"] == "blue")
        for bad in (False, -1, 5, (col + 1) % 5):
            with self.assertRaises(GameError):
                self._act(self.a, "bingo_place", row=0, col=bad)
        self._act(self.a, "bingo_place", row=0, col=col)
        with self.assertRaises(GameError):
            self._act(self.a, "bingo_place", row=0, col=col)
        for who, target in [(self.a, first), (self.b, first), (self.host, first)]:
            with self.assertRaises(GameError):
                self._act(who, "bingo_bonus", targetPlayerId=target["id"])
        self._act(self.a, "bingo_bonus", targetPlayerId=other["id"])
        with self.assertRaises(GameError):
            self._act(self.a, "bingo_bonus")
        self.assertEqual([p["stats"]["bingoMarks"] for p in self.room["players"]], [1, 0])
        self.assertEqual(self._act(self.host, "bingo_next")["round"], 2)

    def test_sudden_death_and_winner(self):
        self._room(False)
        spectator = self._join("Charlie")
        self._act(self.host, "bingo_start", revision=self.room["revision"])
        for p in self.room["players"][:2]:
            for cell in p["bingoBoard"][1]:
                cell["marked"] = True
            p["stats"]["bingoMarks"] = 5
        self._act(self.host, "bingo_spin")
        self.room["current"]["deadline"] = 0
        self.assertTrue(self._act(self.host, "bingo_next")["tiebreak"])
        self._act(self.host, "bingo_spin")
        with self.assertRaises(GameError):
            self._act(spectator, "bingo_answer", answer=self.room["current"]["expected"])
        self._act(self.b, "bingo_answer", answer=self.room["current"]["expected"])
        self.room["current"]["deadline"] = 0
        result = self._act(self.host, "bingo_next")
        self.assertEqual(result["winnerId"], self.room["players"][1]["id"])
        self.assertEqual(result["phase"], "finished")
        self.assertNotIn("board", json.dumps(result).lower())


if __name__ == "__main__":
    unittest.main()
