#!/usr/bin/env python3
"""Create or update the 16 Prutster decade-balancing Spotify playlists (metadata only).

Reads `decade-balance-playlists/manifest.json` and uses the official Spotify Web API.
Never downloads audio. Requires an owner-authorized OAuth access token with
`playlist-modify-private` (supply via PRUTSTER_SPOTIFY_ACCESS_TOKEN) when `--execute`
is passed. Default mode is a dry-run preview.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_MANIFEST = Path(__file__).resolve().parent / "decade-balance-playlists" / "manifest.json"
DEFAULT_STATE = Path(os.environ.get(
    "PRUTSTER_SPOTIFY_DECADE_PLAYLIST_STATE",
    str(Path.home() / ".prutster" / "spotify-decade-playlists.json"),
))
API = "https://api.spotify.com/v1"
_URI = re.compile(r"^spotify:track:[A-Za-z0-9]{22}$")


def norm(value: str | None) -> str:
    s = unicodedata.normalize("NFKD", str(value or "").casefold())
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    return " ".join(re.findall(r"[a-z0-9]+", s))


class SpotifyClient:
    def __init__(self, token: str):
        if not token or not token.strip():
            raise ValueError("PRUTSTER_SPOTIFY_ACCESS_TOKEN is required for --execute.")
        self.token = token.strip()

    def call(self, method: str, path: str, payload: dict | None = None, params: dict | None = None) -> dict:
        url = API + path
        if params:
            url += "?" + urllib.parse.urlencode(params)
        body = json.dumps(payload).encode("utf-8") if payload is not None else None
        req = urllib.request.Request(
            url,
            method=method,
            data=body,
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": "PrutsterDecadePlaylistBuilder/1.0",
            },
        )
        for attempt in range(5):
            try:
                with urllib.request.urlopen(req, timeout=18) as resp:
                    raw = resp.read(2_000_000)
                    return json.loads(raw) if raw else {}
            except urllib.error.HTTPError as err:
                if err.code == 429 and attempt < 4:
                    delay = int(err.headers.get("Retry-After", "3"))
                    time.sleep(max(1, min(delay, 60)))
                    continue
                raise ValueError(f"Spotify API error HTTP {err.code}") from err
        raise RuntimeError("Spotify API retry limit reached.")

    def find_track_uri(self, artist: str, title: str) -> str | None:
        q = f'track:"{title}" artist:"{artist}"'
        res = self.call("GET", "/search", params={"q": q, "type": "track", "limit": 5})
        items = (res.get("tracks") or {}).get("items") or []
        if not items:
            res = self.call("GET", "/search", params={"q": f"{artist} {title}", "type": "track", "limit": 5})
            items = (res.get("tracks") or {}).get("items") or []
        na, nt = norm(artist), norm(title)
        for item in items:
            uri = item.get("uri")
            if not isinstance(uri, str) or not _URI.fullmatch(uri):
                continue
            artists = [norm(a.get("name")) for a in item.get("artists") or []]
            if any(na in a or a in na for a in artists) and norm(item.get("name")) == nt:
                return uri
        for item in items:
            uri = item.get("uri")
            if isinstance(uri, str) and _URI.fullmatch(uri):
                return uri
        return None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Create 16 Prutster decade-balancing Spotify playlists")
    parser.add_argument("--execute", action="store_true", help="Create playlists on Spotify using OAuth token")
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    args = parser.parse_args(argv)

    playlists = json.loads(args.manifest.read_text(encoding="utf-8"))
    if not args.execute:
        by_decade: dict[str, int] = {}
        for p in playlists:
            d = str(p.get("decade") or "")
            by_decade[d] = by_decade.get(d, 0) + int(p["tracks"])
        print(json.dumps({
            "dryRun": True,
            "playlists": len(playlists),
            "totalTracks": sum(int(p["tracks"]) for p in playlists),
            "tracksByDecade": by_decade,
            "names": [p["name"] for p in playlists],
        }, indent=2))
        return 0

    token = os.environ.get("PRUTSTER_SPOTIFY_ACCESS_TOKEN", "")
    client = SpotifyClient(token)
    me = client.call("GET", "/me")
    if not me.get("id"):
        raise SystemExit("Spotify /me lookup failed.")

    state = json.loads(DEFAULT_STATE.read_text(encoding="utf-8")) if DEFAULT_STATE.is_file() else {}
    summary = []
    for pl in playlists:
        slug = pl["slug"]
        pid = (state.get(slug) or {}).get("id")
        if not pid:
            created = client.call("POST", "/me/playlists", {
                "name": pl["name"],
                "public": False,
                "description": pl["description"],
            })
            pid = created["id"]
        uris = []
        missing = []
        for s in pl["songs"]:
            uri = client.find_track_uri(s["artist"], s["title"])
            if uri:
                uris.append(uri)
            else:
                missing.append(f"{s['artist']} - {s['title']}")
        if uris:
            client.call("PUT", f"/playlists/{pid}/items", {"uris": uris[:100]})
            for i in range(100, len(uris), 100):
                client.call("POST", f"/playlists/{pid}/items", {"uris": uris[i : i + 100]})
        url = f"https://open.spotify.com/playlist/{pid}"
        state[slug] = {"id": pid, "url": url, "matched": len(uris), "missing": missing}
        summary.append({"name": pl["name"], "url": url, "added": len(uris), "missing": len(missing)})

    DEFAULT_STATE.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    tmp = DEFAULT_STATE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, indent=2), encoding="utf-8")
    os.chmod(tmp, 0o600)
    os.replace(tmp, DEFAULT_STATE)
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
