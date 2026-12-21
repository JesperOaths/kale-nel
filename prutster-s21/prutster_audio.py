#!/usr/bin/env python3
"""Metadata-free MP3 frame slicer for Prutster mystery playback on S21.

Strips ID3v2 headers and ID3v1 trailers completely so mystery tracks never
leak title/artist/year metadata in HTTP responses or browser audio buffers.
"""
from __future__ import annotations

import functools
import mmap
from pathlib import Path
import re
import secrets

_RATES = (44100, 48000, 32000)
_BITRATES = {
    3: (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320),
    2: (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160),
}
_SHA_RE = re.compile(r"^[0-9a-f]{64}$")
MAX_CLIP_BYTES = 2_200_000


def frame_header(data: bytes | mmap.mmap, pos: int) -> dict | None:
    """Parse an MPEG audio frame header at byte offset `pos`."""
    if pos + 4 > len(data):
        return None
    h = int.from_bytes(data[pos : pos + 4], "big")
    if h >> 21 != 0x7FF:
        return None
    version = (h >> 19) & 3
    layer = (h >> 17) & 3
    bit_index = (h >> 12) & 15
    rate_index = (h >> 10) & 3
    if version == 1 or layer != 1 or rate_index == 3 or bit_index in (0, 15):
        return None
    rate = _RATES[rate_index] // (1 if version == 3 else 2 if version == 2 else 4)
    bitrate = _BITRATES[3 if version == 3 else 2][bit_index]
    length = (144000 if version == 3 else 72000) * bitrate // rate + ((h >> 9) & 1)
    if length < 4:
        return None
    return {
        "length": length,
        "seconds": (1152 if version == 3 else 576) / rate,
        "rate": rate,
        "bitrate": bitrate,
        "version": version,
    }


def _first_frame(data: bytes | mmap.mmap, start: int = 0, stop: int | None = None) -> tuple[int, dict]:
    end = min(len(data) - 4, start + 131072 if stop is None else stop)
    pos = max(0, start)
    while pos < end:
        candidate = data.find(b"\xff", pos, end)
        if candidate < 0:
            break
        header = frame_header(data, candidate)
        if header:
            nxt = frame_header(data, candidate + header["length"])
            if nxt and nxt["rate"] == header["rate"]:
                return candidate, header
        pos = candidate + 1
    raise ValueError("Recording contains no valid MP3 audio frames.")


def _inspect_data(data: bytes | mmap.mmap) -> dict:
    start = 0
    if len(data) >= 10 and data[:3] == b"ID3":
        size = (
            ((data[6] & 0x7F) << 21)
            | ((data[7] & 0x7F) << 14)
            | ((data[8] & 0x7F) << 7)
            | (data[9] & 0x7F)
        )
        start = 10 + size + (10 if data[5] & 0x10 else 0)
    pos, h = _first_frame(data, start)
    end_audio = len(data)
    if end_audio >= 128 and data[end_audio - 128 : end_audio - 125] == b"TAG":
        end_audio -= 128
    first = data[pos : pos + h["length"]]
    frames = None
    for marker in (b"Xing", b"Info"):
        at = first.find(marker)
        if at >= 0 and at + 12 <= len(first) and int.from_bytes(first[at + 4 : at + 8], "big") & 1:
            frames = int.from_bytes(first[at + 8 : at + 12], "big")
            break
    if not frames:
        at = first.find(b"VBRI")
        if at >= 0 and at + 18 <= len(first):
            frames = int.from_bytes(first[at + 14 : at + 18], "big")
    duration = frames * h["seconds"] if frames else (end_audio - pos) * 8 / (1000 * h["bitrate"])
    if not 15 <= duration <= 7200:
        raise ValueError("Recording duration is invalid.")
    return {"offset": pos, "end": end_audio, "duration": duration, "bitrate": h["bitrate"]}


def inspect_mp3(path: Path) -> dict:
    with Path(path).open("rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as data:
        return _inspect_data(data)


def pick_cues(mp3_path: Path, duration_s: int = 35) -> tuple[int, int]:
    """Choose two recognizable snippet cue points (in ms) for a mystery track."""
    info = inspect_mp3(mp3_path)
    total_ms = int(info["duration"] * 1000)
    clip_ms = min(int(duration_s) * 1000, max(8000, total_ms - 2500))
    max_start = max(1000, total_ms - clip_ms - 1000)
    min_start = min(5000, max_start // 4)

    # Primary cue: 28%–52% (typically chorus / core hook)
    lo1 = max(min_start, int(total_ms * 0.28))
    hi1 = max(lo1 + 1, min(max_start, int(total_ms * 0.52)))
    if lo1 >= max_start:
        cue1 = min_start + secrets.randbelow(max(1, max_start - min_start))
    else:
        cue1 = lo1 + secrets.randbelow(max(1, hi1 - lo1))

    # Secondary alternate cue: 58%–74% or 12%–24%
    lo2 = max(min_start, int(total_ms * 0.58))
    hi2 = max(lo2 + 1, min(max_start, int(total_ms * 0.74)))
    if lo2 < max_start and abs(lo2 - cue1) >= 8000:
        cue2 = lo2 + secrets.randbelow(max(1, hi2 - lo2))
    else:
        lo_alt = min(min_start, int(total_ms * 0.12))
        hi_alt = max(lo_alt + 1, min(max_start, int(total_ms * 0.24)))
        cue2 = lo_alt + secrets.randbelow(max(1, hi_alt - lo_alt))

    return int(cue1), int(cue2)


@functools.lru_cache(maxsize=24)
def _slice_mp3(path_str: str, mtime_ns: int, cue_ms: int, duration_s: int) -> bytes:
    path = Path(path_str)
    if path.stat().st_mtime_ns != mtime_ns:
        raise ValueError("Music file modified; reload track.")
    with path.open("rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as data:
        info = _inspect_data(data)
        audio_bytes = info["end"] - info["offset"]
        duration_sec = max(1.0, info["duration"])
        start_sec = max(0.0, min(cue_ms / 1000.0, duration_sec - 5.0))
        target_sec = max(5.0, min(float(duration_s), duration_sec - start_sec))
        approx = info["offset"] + int(audio_bytes * (start_sec / duration_sec))
        pos, _ = _first_frame(data, approx)
        chunks: list[bytes] = []
        elapsed = 0.0
        total_len = 0
        while elapsed < target_sec and pos + 4 <= info["end"]:
            h = frame_header(data, pos)
            if not h or pos + h["length"] > info["end"]:
                break
            if total_len + h["length"] > MAX_CLIP_BYTES:
                break
            chunks.append(data[pos : pos + h["length"]])
            total_len += h["length"]
            pos += h["length"]
            elapsed += h["seconds"]
        if not chunks:
            raise ValueError("Unable to extract MP3 audio frames.")
        return b"".join(chunks)


def extract_clip(sha256: str, cue_ms: int, duration_s: int, tracks_dir: Path) -> bytes:
    """Return raw metadata-free MP3 bytes for the requested track slice."""
    if not _SHA_RE.fullmatch(str(sha256 or "")):
        raise ValueError("Invalid track identifier.")
    if not 5 <= int(duration_s) <= 45:
        raise ValueError("Invalid clip duration.")
    path = Path(tracks_dir) / f"{sha256}.mp3"
    if not path.is_file() or path.is_symlink():
        raise ValueError("Track file unavailable.")
    return _slice_mp3(str(path), path.stat().st_mtime_ns, int(cue_ms), int(duration_s))
