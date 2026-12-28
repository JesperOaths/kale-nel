# Prutster Decade-Balancing Spotify Playlists (16 Playlists · 850 Songs)

These 16 curated playlists balance every decade in the Prutster S21 catalog up to the **~300-song baseline** (matching the 2000s at 303 tracks), with **zero overlap** against existing S21 tracks (`1,590` library tracks) or `guilty_pleasures_db.json` (`400` tracks).

## Decade Balance Summary

| Decade | Current S21 | Playlists Added | New Songs Added | Target Total |
| --- | ---: | --- | ---: | ---: |
| **1960s** | 54 | `01`–`05` (5 × 50) | +250 | **304** |
| **1970s** | 124 | `06`–`08` (3 × 60) | +180 | **304** |
| **1980s** | 196 | `09`–`10` (2 × 55) | +110 | **306** |
| **1990s** | 203 | `11`–`12` (2 × 50) | +100 | **303** |
| **2000s** | 303 | *(already at baseline)* | 0 | **303** |
| **2010s** | 246 | `13` (1 × 60) | +60 | **306** |
| **2020s** | 156 | `14`–`16` (3 × 50) | +150 | **306** |
| **Total** | **1,282** | **16 playlists** | **+850** | **2,132** |

## Playlists

- **01** (`01-1960s-british-invasion`): Prutster 1960s Pt. 1 - Beatles, Stones & British Invasion (50 tracks)
- **02** (`02-1960s-motown-and-soul`): Prutster 1960s Pt. 2 - Motown, Soul & R&B Greats (50 tracks)
- **03** (`03-1960s-folk-and-classic-rock`): Prutster 1960s Pt. 3 - Folk, Psychedelic & Classic Rock (50 tracks)
- **04** (`04-1960s-pop-surf-and-crooners`): Prutster 1960s Pt. 4 - Pop, Surf, Girl Groups & Crooners (50 tracks)
- **05** (`05-1960s-nederbeat-and-global-hits`): Prutster 1960s Pt. 5 - Nederbeat, Chanson & Global 60s Hits (50 tracks)
- **06** (`06-1970s-classic-rock`): Prutster 1970s Pt. 1 - Classic Rock & Arena Anthems (60 tracks)
- **07** (`07-1970s-disco-funk-and-soul`): Prutster 1970s Pt. 2 - Disco, Funk & Soul Classics (60 tracks)
- **08** (`08-1970s-pop-and-dutch-classics`): Prutster 1970s Pt. 3 - Pop, Soft Rock & Dutch 70s Classics (60 tracks)
- **09** (`09-1980s-synthpop-and-pop`): Prutster 1980s Pt. 1 - Synthpop, New Wave & Pop Anthems (55 tracks)
- **10** (`10-1980s-rock-and-dutch-hits`): Prutster 1980s Pt. 2 - Rock, Arena & Dutch 80s (55 tracks)
- **11** (`11-1990s-rock-and-britpop`): Prutster 1990s Pt. 1 - Alternative Rock, Grunge & Britpop (50 tracks)
- **12** (`12-1990s-pop-rnb-and-dance`): Prutster 1990s Pt. 2 - Pop, R&B, Hip-Hop & Dance Anthems (50 tracks)
- **13** (`13-2010s-pop-edm-and-dutch-hits`): Prutster 2010s - Pop, EDM, Indie & Dutch Hits (60 tracks)
- **14** (`14-2020s-global-pop-hits`): Prutster 2020s Pt. 1 - Global Pop & Chart Toppers (50 tracks)
- **15** (`15-2020s-dance-hiphop-and-indie`): Prutster 2020s Pt. 2 - Dance, Electronic, Hip-Hop & Indie (50 tracks)
- **16** (`16-2020s-dutch-and-euro-hits`): Prutster 2020s Pt. 3 - Dutch 2020s, Eurovision & Euro Hits (50 tracks)

## Creating in Spotify

- **CSV import:** Use any `*-spotify-import.csv` (`artist,title`) with TuneMyMusic / Soundiiz, or
- **Spotify Web API script:**
  ```powershell
  $env:PRUTSTER_SPOTIFY_ACCESS_TOKEN = "<your-oauth-token>"
  py .\prutster-s21\create_decade_spotify_playlists.py --execute
  ```
  (Run without `--execute` first for a dry-run preview.)
