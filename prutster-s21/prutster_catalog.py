#!/usr/bin/env python3
"""Read-only Tune Rush catalog indexer & release-year resolver for Prutster on S21."""
from __future__ import annotations

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import closing
import csv
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

_TERMUX_HOME = Path("/data/data/com.termux/files/home")
_BASE_HOME = _TERMUX_HOME if _TERMUX_HOME.is_dir() else Path.home()

DEFAULT_TUNERUSH_DB = Path(os.environ.get(
    "PRUTSTER_TUNERUSH_DB",
    str(_BASE_HOME / ".tunerush-solo" / "music-library-v1" / "library.sqlite3"),
))
DEFAULT_TRACKS_DIR = Path(os.environ.get(
    "PRUTSTER_TRACKS_DIR",
    str(_BASE_HOME / ".tunerush-solo" / "music-library-v1" / "tracks"),
))
DEFAULT_CSV_PATH = Path(os.environ.get(
    "PRUTSTER_EXPANSION_CSV",
    str(_BASE_HOME / "tune-rush-solo" / "tunerush-five-expansion-playlists.csv"),
))
DEFAULT_PRUTSTER_DB = Path(os.environ.get(
    "PRUTSTER_DB",
    str(_BASE_HOME / ".prutster" / "prutster.sqlite3"),
))
DEFAULT_EXTRA_TRACKS_JSON = Path(os.environ.get(
    "PRUTSTER_EXTRA_TRACKS_JSON",
    str(_BASE_HOME / ".prutster" / "extra_tracks.json"),
))
_DIR = Path(__file__).resolve().parent
DEFAULT_GUILTY_JSON = _DIR / "guilty_pleasures_db.json" if (_DIR / "guilty_pleasures_db.json").is_file() else _DIR / "guilty_pleasures_200.json"
DEFAULT_POPULAR_JSON = _DIR / "popular_db.json"

_USER_AGENT = "PrutsterS21/1.0 (+https://kalenel.nl/prutster)"
_ITUNES_LOCK = threading.Lock()
_ITUNES_NEXT_AT = 0.0
_YEAR_RE = re.compile(r"(19[4-9]\d|20[0-2]\d)")
_SHA_RE = re.compile(r"^[0-9a-f]{64}$")
_SPOTIFY_ID_RE = re.compile(r"^spotify:track:([A-Za-z0-9]{22})$")
_TRIBUTE_HINTS = (
    "karaoke", "tribute", "cover band", "made famous by", "originally performed",
    "in the style of", "acoustic instrumental", "lullaby", "8-bit", "ringtone",
)
_REISSUE_HINTS = (
    "remaster", "remastered", "deluxe", "anniversary", "greatest hits",
    "best of", "anthology", "live", "karaoke", "compilation", "soundtrack",
)
DUTCH_ARTISTS = frozenset((
    "2 brothers on the 4th floor", "2 unlimited", "abel", "acda en de munnik",
    "afrojack", "ali b", "alice deejay", "andre hazes", "anouk", "antoon",
    "armin van buuren", "benny neyman", "blof", "boudewijn de groot",
    "brainpower", "broederliefde", "caro emerald", "chef special", "ch pz",
    "clouseau", "danny vera", "davina michelle", "de dijk",
    "de jeugd van tegenwoordig", "de kast", "di rect", "dj paul elstak",
    "doe maar", "dolly dots", "don diablo", "duncan laurence", "emma heesters",
    "feestdjruud", "flemming", "focus", "frank boeijen groep", "frans bauer",
    "frenna", "frenna shallipopi", "froukje", "george baker",
    "george baker selection", "gerard joling", "gers pardoel", "goldband",
    "golden earring", "guus meeuwis", "guus meeuwis vagant", "hakkuhbar",
    "hardwell", "het goede doel", "ilse delange", "jan smit", "jody bernal",
    "joost", "k3", "kane", "kensington", "klein orkest", "krezip",
    "kris kross amsterdam", "lange frans baas b", "lil kleine", "luv", "maan",
    "marco borsato", "marco schuitmaker", "mart hoogkamer", "martin garrix",
    "meau", "nick simon", "nicky romero", "nielson", "normaal",
    "oliver heldens", "party animals", "paul de leeuw", "paul elstak",
    "peter koelewijn", "pommelien thijs", "pussycat", "racoon", "rene froger",
    "rob de nijs", "robert van hemert", "ronnie flex", "roxy dekker", "s10",
    "shocking blue", "snelle", "snollebollekes", "spargo", "suzan freek",
    "t spoon", "tiesto", "tol hansse", "vader abraham", "van dik hout",
    "vengaboys", "wim sonneveld", "within temptation", "wolter kroes",
    "yves berendse",
))


def enrich_track_genres(artist: str, genres: list[str], catalog_id: str = "") -> list[str]:
    """Ensure Dutch/Flemish artists and Dutch party catalog tracks include the 'dutch' genre tag."""
    cleaned = sorted({str(g).strip().lower() for g in (genres or []) if str(g).strip()})
    if "dutch" not in cleaned:
        norm_artist = norm(artist)
        if norm_artist in DUTCH_ARTISTS or str(catalog_id or "").startswith("prutster-guilty:01:"):
            cleaned.append("dutch")
            cleaned.sort()
    return cleaned


def norm(value: str | None) -> str:
    """Normalize text to lowercase ASCII alphanumeric tokens for matching."""
    text = unicodedata.normalize("NFKD", str(value or "").casefold())
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return " ".join(re.findall(r"[a-z0-9]+", text))


def strip_title_noise(title: str) -> str:
    """Remove guest/remaster suffixes for clean API search."""
    s = re.sub(r"[\[(]\s*(?:feat\.?|ft\.?|featuring|with)\s+[^)\]]*[)\]]", "", str(title or ""), flags=re.I)
    s = re.sub(
        r"\s*(?:-|\(|\[)\s*(?:(?:19|20)\d{2}\s+)?(?:remaster(?:ed)?|radio edit|album version|single version|deluxe|live.*|from .+soundtrack).*$",
        "",
        s,
        flags=re.I,
    )
    return s.strip()


def year_matches_decades(year: int | None, decades: list[str]) -> bool:
    """Return True if year falls inside any audited decade (or if decades is empty)."""
    if year is None or not 1940 <= int(year) <= 2029:
        return False
    if not decades:
        return True
    decade_str = str((int(year) // 10) * 10)
    return decade_str in decades


def parse_id3_year(path: Path) -> int | None:
    """Extract release year from ID3v2 (TDOR/TORY/TDRC/TYER/TDRL) or ID3v1 tags."""
    try:
        file_size = path.stat().st_size
        with path.open("rb") as f:
            hdr = f.read(10)
            if len(hdr) == 10 and hdr[:3] == b"ID3":
                ver = hdr[3]
                size = (
                    ((hdr[6] & 0x7F) << 21)
                    | ((hdr[7] & 0x7F) << 14)
                    | ((hdr[8] & 0x7F) << 7)
                    | (hdr[9] & 0x7F)
                )
                tag_data = f.read(min(size, 2_000_000))
                pos = 0
                found: dict[str, int] = {}
                if ver in (3, 4):
                    while pos + 10 <= len(tag_data):
                        fid = tag_data[pos : pos + 4]
                        if fid == b"\x00\x00\x00\x00":
                            break
                        if ver == 4:
                            fsize = (
                                ((tag_data[pos + 4] & 0x7F) << 21)
                                | ((tag_data[pos + 5] & 0x7F) << 14)
                                | ((tag_data[pos + 6] & 0x7F) << 7)
                                | (tag_data[pos + 7] & 0x7F)
                            )
                        else:
                            fsize = int.from_bytes(tag_data[pos + 4 : pos + 8], "big")
                        if fsize <= 0 or pos + 10 + fsize > len(tag_data):
                            break
                        if fid in (b"TDOR", b"TORY", b"TDRC", b"TYER", b"TDRL"):
                            body = tag_data[pos + 10 : pos + 10 + min(fsize, 64)]
                            m = _YEAR_RE.search(body.decode("latin1", errors="ignore"))
                            if m:
                                found[fid.decode("latin1")] = int(m.group(1))
                        pos += 10 + fsize
                    for key in ("TDOR", "TORY", "TDRC", "TYER", "TDRL"):
                        if key in found:
                            return found[key]
            if file_size >= 128:
                f.seek(file_size - 128)
                tail = f.read(128)
                if tail[:3] == b"TAG":
                    m = _YEAR_RE.search(tail[93:97].decode("latin1", errors="ignore"))
                    if m:
                        return int(m.group(1))
    except OSError:
        return None
    return None


def _http_get_text(url: str, timeout: float = 8.0) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": _USER_AGENT, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read(512_000).decode("utf-8", errors="ignore")


def fetch_spotify_release_year(spotify_uri: str | None) -> int | None:
    """Fetch release year from public Spotify track page meta tags."""
    m = _SPOTIFY_ID_RE.fullmatch(str(spotify_uri or "").strip())
    if not m:
        return None
    url = f"https://open.spotify.com/track/{m.group(1)}"
    try:
        html = _http_get_text(url, timeout=8.0)
    except (OSError, urllib.error.URLError, TimeoutError, ValueError):
        return None
    patterns = (
        r'name=["\']music:release_date["\'][^>]+content=["\'](\d{4})',
        r'content=["\'](\d{4})(?:-\d{2}-\d{2})?["\'][^>]+name=["\']music:release_date["\']',
        r'"release_date"\s*:\s*"(\d{4})',
    )
    for pat in patterns:
        hit = re.search(pat, html)
        if hit:
            y = int(hit.group(1))
            if 1940 <= y <= 2029:
                return y
    return None


def _is_tribute_like(artist_name: str, collection_name: str, orig_artist_norm: str) -> bool:
    comb = f"{artist_name} {collection_name}".casefold()
    for hint in _TRIBUTE_HINTS:
        if hint in comb and hint not in orig_artist_norm:
            return True
    return False


def _token_overlap(a: str, b: str) -> bool:
    ta = set(norm(a).split())
    tb = set(norm(b).split())
    if not ta or not tb:
        return False
    if ta <= tb or tb <= ta:
        return True
    return len(ta & tb) >= max(1, min(len(ta), len(tb)) - 1)


def fetch_itunes_earliest_year(
    artist: str,
    title: str,
    decades: list[str],
) -> tuple[int | None, str]:
    """Query iTunes Search API and return the earliest credible original release year."""
    global _ITUNES_NEXT_AT
    clean_title = strip_title_noise(title) or title
    query = urllib.parse.urlencode({
        "term": f"{artist} {clean_title}",
        "entity": "song",
        "limit": 12,
        "country": "NL",
    })
    with _ITUNES_LOCK:
        wait = _ITUNES_NEXT_AT - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        _ITUNES_NEXT_AT = time.monotonic() + 0.35
    try:
        raw = _http_get_text("https://itunes.apple.com/search?" + query, timeout=8.0)
        results = json.loads(raw).get("results") or []
    except (OSError, urllib.error.URLError, TimeoutError, ValueError, TypeError):
        return None, ""

    orig_artist_norm = norm(artist)
    orig_title_norm = norm(clean_title)
    decade_years: list[int] = []
    studio_years: list[int] = []
    all_matched_years: list[int] = []

    for item in results:
        if not isinstance(item, dict):
            continue
        rd = str(item.get("releaseDate") or "")
        if len(rd) < 4 or not rd[:4].isdigit():
            continue
        year = int(rd[:4])
        if not 1940 <= year <= 2029:
            continue
        r_artist = str(item.get("artistName") or "")
        r_title = str(item.get("trackName") or "")
        r_album = str(item.get("collectionName") or "")
        if _is_tribute_like(r_artist, r_album, orig_artist_norm):
            continue
        if not _token_overlap(orig_artist_norm, r_artist):
            continue
        if not _token_overlap(orig_title_norm, strip_title_noise(r_title)):
            continue
        all_matched_years.append(year)
        comb_lower = f"{r_title} {r_album}".casefold()
        is_reissue = any(h in comb_lower for h in _REISSUE_HINTS)
        if not is_reissue:
            studio_years.append(year)
        if decades and year_matches_decades(year, decades):
            decade_years.append(year)

    if decades:
        if decade_years:
            return min(decade_years), "itunes_decade"
        return None, ""
    if studio_years:
        return min(studio_years), "itunes"
    if all_matched_years:
        return min(all_matched_years), "itunes_reissue"
    return None, ""


def _load_expansion_csv_years(csv_path: Path) -> dict[tuple[str, str], int]:
    out: dict[tuple[str, str], int] = {}
    if not csv_path.is_file():
        return out
    try:
        with csv_path.open("r", encoding="utf-8-sig", errors="replace", newline="") as f:
            reader = csv.DictReader(f)
            for row in reader:
                try:
                    y = int(str(row.get("year") or "").strip())
                except ValueError:
                    continue
                if not 1940 <= y <= 2029:
                    continue
                key = (norm(row.get("artist")), norm(row.get("title")))
                if all(key) and key not in out:
                    out[key] = y
    except OSError:
        pass
    return out


def _open_readonly_sqlite(db_path: Path) -> sqlite3.Connection:
    uri = f"file:{urllib.parse.quote(str(db_path.resolve()))}?mode=ro"
    conn = sqlite3.connect(uri, uri=True, timeout=15)
    conn.row_factory = sqlite3.Row
    return conn


def init_prutster_db(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    conn = sqlite3.connect(db_path, timeout=20)
    conn.row_factory = sqlite3.Row
    conn.executescript(
        """
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS prutster_tracks (
            sha256 TEXT PRIMARY KEY,
            catalog_id TEXT NOT NULL,
            title TEXT NOT NULL,
            artist TEXT NOT NULL,
            year INTEGER,
            year_source TEXT NOT NULL DEFAULT '',
            genres_json TEXT NOT NULL DEFAULT '[]',
            decades_json TEXT NOT NULL DEFAULT '[]',
            spotify_uri TEXT,
            rank INTEGER NOT NULL DEFAULT 0,
            duration_ms INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_prutster_tracks_year ON prutster_tracks(year);
        """
    )
    return conn


def read_tunerush_source(tunerush_db: Path, tracks_dir: Path) -> tuple[list[dict], dict[str, int]]:
    """Read deduplicated playable tracks and audit years read-only from Tune Rush."""
    if not tunerush_db.is_file():
        raise FileNotFoundError(f"Tune Rush database not found: {tunerush_db}")
    with closing(_open_readonly_sqlite(tunerush_db)) as src:
        rows = src.execute(
            """
            SELECT * FROM (
                SELECT c.spotify_uri AS catalog_id, c.title, c.artist, c.genres_json,
                       c.decades_json, c.rank, c.spotify_uri, c.sha256,
                       COALESCE(c.duration_ms, 0) AS duration_ms, c.playlist, c.position
                FROM tunerush_playable_catalog c
                JOIN recordings r ON r.sha256 = c.sha256
                WHERE r.extension = '.mp3'
                UNION ALL
                SELECT c.catalog_id AS catalog_id, c.title, c.artist, c.genres_json,
                       c.decades_json, c.rank, COALESCE(c.spotify_uri, c.catalog_id) AS spotify_uri,
                       c.sha256, 0 AS duration_ms, 11 AS playlist, 0 AS position
                FROM catalog c
                JOIN recordings r ON r.sha256 = c.sha256
                WHERE c.catalog_id LIKE 'tunerush-extra:%' AND r.extension = '.mp3'
            )
            ORDER BY playlist, position, catalog_id
            """
        ).fetchall()

        audit_years: dict[str, int] = {}
        for table in ("tunerush_decade_audit_v838", "tunerush_decade_mixed_audit_v839"):
            try:
                for row in src.execute(
                    f"SELECT sha256, source_year FROM {table} WHERE source_year IS NOT NULL"
                ):
                    try:
                        y = int(row["source_year"])
                    except (TypeError, ValueError):
                        continue
                    if 1940 <= y <= 2029 and row["sha256"]:
                        audit_years[row["sha256"]] = y
            except sqlite3.OperationalError:
                pass

    dedup: dict[str, dict] = {}
    for row in rows:
        sha = row["sha256"]
        if not sha:
            continue
        mp3_path = tracks_dir / f"{sha}.mp3"
        if not mp3_path.is_file() or mp3_path.is_symlink():
            continue
        genres = json.loads(row["genres_json"] or "[]")
        decades = json.loads(row["decades_json"] or "[]")
        entry = dedup.get(sha)
        if entry is None:
            dedup[sha] = {
                "sha256": sha,
                "catalog_id": row["catalog_id"],
                "title": str(row["title"] or "").strip(),
                "artist": str(row["artist"] or "").strip(),
                "genres": sorted(set(str(g) for g in genres if g)),
                "decades": sorted(set(str(d) for d in decades if d)),
                "spotify_uri": row["spotify_uri"] if str(row["spotify_uri"] or "").startswith("spotify:track:") else "",
                "rank": int(row["rank"] or 0),
                "duration_ms": int(row["duration_ms"] or 0),
            }
        else:
            entry["genres"] = sorted(set(entry["genres"]) | set(str(g) for g in genres if g))
            entry["decades"] = sorted(set(entry["decades"]) | set(str(d) for d in decades if d))
            if not entry["spotify_uri"] and str(row["spotify_uri"] or "").startswith("spotify:track:"):
                entry["spotify_uri"] = row["spotify_uri"]
            if row["duration_ms"] and not entry["duration_ms"]:
                entry["duration_ms"] = int(row["duration_ms"])
    return list(dedup.values()), audit_years


def read_extra_tracks(extra_json: Path, tracks_dir: Path) -> list[dict]:
    """Read Prutster-owned extra tracks from JSON whose MP3s exist in `tracks_dir`."""
    p = Path(extra_json)
    if not p.is_file():
        return []
    try:
        items = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    if not isinstance(items, list):
        return []
    out: list[dict] = []
    seen_shas: set[str] = set()
    for idx, item in enumerate(items):
        if not isinstance(item, dict):
            continue
        sha = str(item.get("sha256") or "").strip().lower()
        if not _SHA_RE.fullmatch(sha) or sha in seen_shas:
            continue
        mp3_path = tracks_dir / f"{sha}.mp3"
        if not mp3_path.is_file() or mp3_path.is_symlink():
            continue
        title = str(item.get("title") or "").strip()
        artist = str(item.get("artist") or "").strip()
        if not title or not artist:
            continue
        year: int | None = None
        if item.get("year") is not None:
            try:
                y = int(item["year"])
                if 1940 <= y <= 2029:
                    year = y
            except (TypeError, ValueError):
                year = None
        genres = sorted(set(str(g) for g in (item.get("genres") or []) if g))
        decades = sorted(set(str(d) for d in (item.get("decades") or []) if d))
        if not decades and year is not None:
            decades = [str((year // 10) * 10)]
        spotify_uri = str(item.get("spotify_uri") or "").strip()
        if spotify_uri and not spotify_uri.startswith("spotify:track:"):
            spotify_uri = ""
        seen_shas.add(sha)
        out.append({
            "sha256": sha,
            "catalog_id": str(item.get("catalog_id") or f"prutster-extra:{idx + 1}"),
            "title": title,
            "artist": artist,
            "year": year,
            "year_source": str(item.get("year_source") or "extra_manifest"),
            "genres": genres,
            "decades": decades,
            "spotify_uri": spotify_uri,
            "rank": int(item.get("rank") or 0),
            "duration_ms": int(item.get("duration_ms") or 0),
        })
    return out


def resolve_local_year(
    track: dict,
    audit_years: dict[str, int],
    csv_years: dict[tuple[str, str], int],
    tracks_dir: Path,
    guilty_years: dict[tuple[str, str], int] | None = None,
    popular_years: dict[tuple[str, str], int] | None = None,
) -> tuple[int | None, str]:
    """Resolve release year using fast local sources only."""
    sha = track["sha256"]
    decades = track["decades"]

    if sha in audit_years:
        return audit_years[sha], "audit"

    pre_year = track.get("year")
    if pre_year is not None:
        try:
            py = int(pre_year)
        except (TypeError, ValueError):
            py = None
        if py is not None and 1940 <= py <= 2029:
            return py, str(track.get("year_source") or "extra_manifest")

    csv_key = (norm(track["artist"]), norm(track["title"]))
    stripped_key = (norm(track["artist"]), norm(strip_title_noise(track["title"])))
    if csv_key in csv_years and year_matches_decades(csv_years[csv_key], decades):
        return csv_years[csv_key], "expansion_csv"

    if guilty_years:
        gy = guilty_years.get(csv_key) or guilty_years.get(stripped_key)
        if gy and 1940 <= gy <= 2029:
            return gy, "guilty_db"

    if popular_years:
        py_db = popular_years.get(csv_key) or popular_years.get(stripped_key)
        if py_db and 1940 <= py_db <= 2029:
            return py_db, "popular_db"

    id3_year = parse_id3_year(tracks_dir / f"{sha}.mp3")
    if id3_year and year_matches_decades(id3_year, decades):
        return id3_year, "id3"

    return None, ""


def resolve_online_year(track: dict) -> tuple[int | None, str]:
    """Resolve original release year online (Spotify track meta + iTunes cross-check)."""
    decades = track["decades"]
    sp_year = fetch_spotify_release_year(track.get("spotify_uri"))
    if sp_year and decades and year_matches_decades(sp_year, decades):
        return sp_year, "spotify"

    it_year, it_source = fetch_itunes_earliest_year(track["artist"], track["title"], decades)
    if it_year:
        if not decades and sp_year and sp_year < it_year and (it_year - sp_year) <= 25:
            return sp_year, "spotify"
        return it_year, it_source

    if sp_year:
        if not decades:
            return sp_year, "spotify_unverified_decade"
        # Accept Spotify only if within 2 years of an audited decade boundary (Dec/Jan release shift)
        sp_dec = (sp_year // 10) * 10
        if any(abs(sp_year - int(d)) <= 2 or abs(sp_year - (int(d) + 9)) <= 2 for d in decades if d.isdigit()):
            return sp_year, "spotify_boundary"
        # Never accept e.g. 2018 compilation year for a 1980s track
        _ = sp_dec
    return None, ""


def build_catalog(
    *,
    tunerush_db: Path = DEFAULT_TUNERUSH_DB,
    tracks_dir: Path = DEFAULT_TRACKS_DIR,
    csv_path: Path = DEFAULT_CSV_PATH,
    prutster_db: Path = DEFAULT_PRUTSTER_DB,
    extra_tracks_json: Path = DEFAULT_EXTRA_TRACKS_JSON,
    online: bool = True,
    force: bool = False,
    workers: int = 6,
    limit: int | None = None,
) -> dict:
    """Sync Tune Rush and Prutster extra tracks into SQLite and enrich release years."""
    tracks, audit_years = read_tunerush_source(tunerush_db, tracks_dir)
    seen_shas = {t["sha256"] for t in tracks}
    for extra in read_extra_tracks(extra_tracks_json, tracks_dir):
        if extra["sha256"] not in seen_shas:
            tracks.append(extra)
            seen_shas.add(extra["sha256"])
    csv_years = _load_expansion_csv_years(csv_path)
    guilty_years = load_guilty_pleasure_years()
    popular_years = load_popular_years()
    conn = init_prutster_db(prutster_db)
    now_ts = int(time.time())

    existing = {
        row["sha256"]: dict(row)
        for row in conn.execute("SELECT sha256, year, year_source FROM prutster_tracks").fetchall()
    }

    pending_online: list[dict] = []
    local_resolved = 0

    for t in tracks:
        t["genres"] = enrich_track_genres(t["artist"], t.get("genres") or [], t.get("catalog_id", ""))
        prev = existing.get(t["sha256"])
        if prev and prev["year"] is not None and not force:
            conn.execute(
                """
                UPDATE prutster_tracks
                SET catalog_id=?, title=?, artist=?, genres_json=?, decades_json=?,
                    spotify_uri=?, rank=?, duration_ms=?, updated_at=?
                WHERE sha256=?
                """,
                (
                    t["catalog_id"], t["title"], t["artist"],
                    json.dumps(t["genres"]), json.dumps(t["decades"]),
                    t["spotify_uri"], t["rank"], t["duration_ms"], now_ts, t["sha256"],
                ),
            )
            continue

        yr, src = resolve_local_year(t, audit_years, csv_years, tracks_dir, guilty_years, popular_years)
        if yr is not None:
            local_resolved += 1
        elif online:
            pending_online.append(t)

        conn.execute(
            """
            INSERT INTO prutster_tracks
                (sha256, catalog_id, title, artist, year, year_source, genres_json,
                 decades_json, spotify_uri, rank, duration_ms, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(sha256) DO UPDATE SET
                catalog_id=excluded.catalog_id,
                title=excluded.title,
                artist=excluded.artist,
                year=COALESCE(excluded.year, prutster_tracks.year),
                year_source=CASE WHEN excluded.year IS NOT NULL THEN excluded.year_source ELSE prutster_tracks.year_source END,
                genres_json=excluded.genres_json,
                decades_json=excluded.decades_json,
                spotify_uri=excluded.spotify_uri,
                rank=excluded.rank,
                duration_ms=excluded.duration_ms,
                updated_at=excluded.updated_at
            """,
            (
                t["sha256"], t["catalog_id"], t["title"], t["artist"],
                yr, src, json.dumps(t["genres"]), json.dumps(t["decades"]),
                t["spotify_uri"], t["rank"], t["duration_ms"], now_ts,
            ),
        )
    conn.commit()

    if limit is not None and limit > 0:
        pending_online = pending_online[:limit]

    online_resolved = 0
    if online and pending_online:
        done = 0
        with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
            fut_map = {pool.submit(resolve_online_year, t): t for t in pending_online}
            for fut in as_completed(fut_map):
                t = fut_map[fut]
                done += 1
                try:
                    yr, src = fut.result()
                except Exception:
                    yr, src = None, ""
                if yr is not None:
                    online_resolved += 1
                    conn.execute(
                        "UPDATE prutster_tracks SET year=?, year_source=?, updated_at=? WHERE sha256=?",
                        (yr, src, int(time.time()), t["sha256"]),
                    )
                if done % 25 == 0:
                    conn.commit()
                    print(f"Enriched {done}/{len(pending_online)} ({online_resolved} years found)", flush=True)
        conn.commit()

    summary = catalog_summary(prutster_db)
    summary["localResolvedPass"] = local_resolved
    summary["onlineResolvedPass"] = online_resolved
    conn.close()
    return summary


def _guilty_path(path: Path = DEFAULT_GUILTY_JSON) -> Path:
    p = Path(path)
    if p.is_file():
        return p
    alt = Path(__file__).resolve().parent / "guilty_pleasures_200.json"
    return alt if alt.is_file() else p


def _load_deck_years(path: Path) -> dict[tuple[str, str], int]:
    """Return normalized (artist, title) -> year map from a curated deck JSON file."""
    if not path.is_file():
        return {}
    try:
        items = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    years: dict[tuple[str, str], int] = {}
    if isinstance(items, list):
        for item in items:
            if not isinstance(item, dict):
                continue
            a, t = norm(item.get("artist")), norm(item.get("title"))
            try:
                y = int(item.get("year") or 0)
            except (TypeError, ValueError):
                continue
            if a and t and 1940 <= y <= 2029:
                years[(a, t)] = y
    return years


def load_guilty_pleasure_years(path: Path = DEFAULT_GUILTY_JSON) -> dict[tuple[str, str], int]:
    """Return normalized (artist, title) -> year map from the Guilty Pleasures database."""
    return _load_deck_years(_guilty_path(path))


def load_guilty_pleasure_keys(path: Path = DEFAULT_GUILTY_JSON) -> set[tuple[str, str]]:
    """Return normalized (artist, title) keys for the curated Guilty Pleasures database."""
    return set(load_guilty_pleasure_years(path).keys())


def load_popular_years(path: Path = DEFAULT_POPULAR_JSON) -> dict[tuple[str, str], int]:
    """Return normalized (artist, title) -> year map from the Popular database."""
    return _load_deck_years(Path(path))


def load_popular_keys(path: Path = DEFAULT_POPULAR_JSON) -> set[tuple[str, str]]:
    """Return normalized (artist, title) keys for the curated Popular database."""
    return set(load_popular_years(path).keys())


def matches_deck_keys(artist: str, title: str, keys: set[tuple[str, str]]) -> bool:
    """Match (artist, title) against deck keys, ignoring remaster/live/deluxe suffixes."""
    if not keys:
        return False
    na = norm(artist)
    if (na, norm(title)) in keys:
        return True
    st = norm(strip_title_noise(title))
    return bool(st and (na, st) in keys)


def catalog_summary(
    prutster_db: Path = DEFAULT_PRUTSTER_DB,
    guilty_json: Path = DEFAULT_GUILTY_JSON,
    tracks_dir: Path | None = None,
    popular_json: Path = DEFAULT_POPULAR_JSON,
) -> dict:
    guilty_keys = load_guilty_pleasure_keys(guilty_json)
    popular_keys = load_popular_keys(popular_json)
    if not prutster_db.is_file():
        return {
            "totalTracks": 0,
            "tracksWithYear": 0,
            "normalCount": 0,
            "popularCount": 0,
            "popularDatabaseTotal": len(popular_keys),
            "guiltyPleasuresCount": 0,
            "guiltyPleasuresDatabaseTotal": len(guilty_keys),
            "genres": {},
            "decades": {},
            "sources": {},
            "filterBuckets": [],
        }
    with closing(sqlite3.connect(prutster_db, timeout=10)) as conn:
        conn.row_factory = sqlite3.Row
        total = conn.execute("SELECT COUNT(*) FROM prutster_tracks").fetchone()[0]
        rows = conn.execute(
            "SELECT sha256, catalog_id, artist, title, year, year_source, genres_json FROM prutster_tracks WHERE year IS NOT NULL"
        ).fetchall()
    matched_guilty: set[tuple[str, str]] = set()
    matched_popular: set[tuple[str, str]] = set()
    genres: Counter[str] = Counter()
    decades: Counter[str] = Counter()
    sources: Counter[str] = Counter()
    bucket_counts: Counter[tuple[str, tuple[str, ...], bool, bool, bool]] = Counter()
    seen_identities: set[tuple[str, str]] = set()
    tracks_dir_path = Path(tracks_dir) if tracks_dir is not None else None
    playable_with_year = 0
    normal_count = 0

    for r in rows:
        sha = r["sha256"]
        if tracks_dir_path is not None:
            mp3_path = tracks_dir_path / f"{sha}.mp3"
            if not mp3_path.is_file() or mp3_path.is_symlink():
                continue
        k = (norm(r["artist"]), norm(r["title"]))
        if k in seen_identities:
            continue
        seen_identities.add(k)

        playable_with_year += 1
        y = int(r["year"])
        decade_str = str((y // 10) * 10)
        decades[decade_str] += 1
        sources[str(r["year_source"] or "unknown")] += 1
        catalog_id = str(r["catalog_id"] or "")
        t_genres = enrich_track_genres(
            r["artist"], json.loads(r["genres_json"] or "[]"), catalog_id
        )
        for g in t_genres:
            genres[str(g)] += 1
        is_normal = not catalog_id.startswith("prutster-guilty:") and not catalog_id.startswith("prutster-popular:")
        if is_normal:
            normal_count += 1
        is_gp = matches_deck_keys(r["artist"], r["title"], guilty_keys)
        if is_gp:
            matched_guilty.add(k)
        is_pop = bool(
            catalog_id.startswith("prutster-popular:")
            or matches_deck_keys(r["artist"], r["title"], popular_keys)
        )
        if is_pop:
            matched_popular.add(k)
        bucket_counts[(decade_str, tuple(t_genres), is_normal, is_gp, is_pop)] += 1

    filter_buckets = [
        {"d": d, "g": list(gs), "nm": nm, "gp": gp, "pop": pop, "n": n}
        for (d, gs, nm, gp, pop), n in sorted(bucket_counts.items())
    ]
    return {
        "totalTracks": int(total),
        "tracksWithYear": playable_with_year,
        "normalCount": normal_count,
        "popularCount": len(matched_popular),
        "popularDatabaseTotal": len(popular_keys),
        "guiltyPleasuresCount": len(matched_guilty),
        "guiltyPleasuresDatabaseTotal": len(guilty_keys),
        "genres": dict(genres.most_common()),
        "decades": dict(sorted(decades.items())),
        "sources": dict(sources.most_common()),
        "filterBuckets": filter_buckets,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Prutster S21 catalog builder & year resolver")
    parser.add_argument("--build-local", action="store_true", help="Sync catalog using local metadata only")
    parser.add_argument("--build", action="store_true", help="Sync catalog and enrich missing years online")
    parser.add_argument("--stats", action="store_true", help="Show catalog coverage statistics")
    parser.add_argument("--force", action="store_true", help="Re-resolve existing years")
    parser.add_argument("--workers", type=int, default=6, help="Concurrent HTTP workers (default 6)")
    parser.add_argument("--limit", type=int, default=None, help="Max tracks to enrich online in this run")
    args = parser.parse_args(argv)

    if args.build_local:
        res = build_catalog(online=False, force=args.force)
        print(json.dumps(res, indent=2))
        return 0
    if args.build:
        res = build_catalog(online=True, force=args.force, workers=args.workers, limit=args.limit)
        print(json.dumps(res, indent=2))
        return 0
    print(json.dumps(catalog_summary(), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
