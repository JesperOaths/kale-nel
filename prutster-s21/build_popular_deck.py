#!/usr/bin/env python3
"""Curate the 400-song 'Popular' Prutster deck: #1 hits & Top-5 most-played songs
from the world's most popular artists/bands, strict <= 2 tracks per artist,
weighted by each decade's most played genres (1960s-2020s).

Outputs:
- prutster-s21/popular_db.json
- prutster-s21/popular-deck/popular-400.md
- prutster-s21/popular-deck/prutster-popular-all-400.csv
- prutster-s21/popular-deck/prutster-popular-new-soundiiz.csv
  (plus part1/part2 CSVs <= 200 rows if > 200 tracks are not yet on S21)
"""
from __future__ import annotations

import collections
import csv
import json
from pathlib import Path
import re
import unicodedata

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_JSON = REPO_ROOT / "prutster-s21" / "popular_db.json"
OUT_DIR = REPO_ROOT / "prutster-s21" / "popular-deck"
S21_DUMP = Path(
    r"C:\Users\jespe\.gemini\antigravity\brain\0b68426d-a76f-48ca-9ff3-9e71da1a2cf7\scratch\s21_current_1987.json"
)

DECADE_TARGETS = {
    1960: 30,
    1970: 50,
    1980: 65,
    1990: 70,
    2000: 75,
    2010: 60,
    2020: 50,
}


def norm(value: str | None) -> str:
    text = unicodedata.normalize("NFKD", str(value or "").casefold())
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return " ".join(re.findall(r"[a-z0-9]+", text))


def strip_title_noise(title: str) -> str:
    s = re.sub(r"[\[(]\s*(?:feat\.?|ft\.?|featuring|with)\s+[^)\]]*[)\]]", "", str(title or ""), flags=re.I)
    s = re.sub(
        r"\s*(?:-|\(|\[)\s*(?:(?:19|20)\d{2}\s+)?(?:remaster(?:ed)?|radio edit|album version|single version|deluxe|live.*|from .+soundtrack).*$",
        "",
        s,
        flags=re.I,
    )
    return s.strip()


# Format: (decade, year, genre, artist, title)
SONGS: list[tuple[int, int, str, str, str]] = [
    # ======================== 1960s (30) ========================
    (1960, 1968, "rock", "The Beatles", "Hey Jude"),
    (1960, 1969, "rock", "The Beatles", "Here Comes The Sun"),
    (1960, 1966, "rock", "The Rolling Stones", "Paint It, Black"),
    (1960, 1965, "rock", "The Rolling Stones", "(I Can't Get No) Satisfaction"),
    (1960, 1961, "pop", "Elvis Presley", "Can't Help Falling in Love"),
    (1960, 1969, "rock", "Elvis Presley", "Suspicious Minds"),
    (1960, 1967, "soul", "Aretha Franklin", "Respect"),
    (1960, 1968, "soul", "Aretha Franklin", "I Say a Little Prayer"),
    (1960, 1968, "soul", "Marvin Gaye", "I Heard It Through the Grapevine"),
    (1960, 1968, "soul", "Otis Redding", "(Sittin' On) The Dock of the Bay"),
    (1960, 1969, "rock", "Creedence Clearwater Revival", "Fortunate Son"),
    (1960, 1969, "rock", "Creedence Clearwater Revival", "Bad Moon Rising"),
    (1960, 1968, "rock", "Jimi Hendrix", "All Along the Watchtower"),
    (1960, 1966, "pop", "The Beach Boys", "Good Vibrations"),
    (1960, 1966, "pop", "The Beach Boys", "Wouldn't It Be Nice"),
    (1960, 1968, "folk", "Simon & Garfunkel", "Mrs. Robinson"),
    (1960, 1961, "soul", "Ben E. King", "Stand by Me"),
    (1960, 1964, "soul", "Sam Cooke", "A Change Is Gonna Come"),
    (1960, 1965, "jazz", "Nina Simone", "Feeling Good"),
    (1960, 1963, "folk", "Johnny Cash", "Ring of Fire"),
    (1960, 1967, "rock", "Van Morrison", "Brown Eyed Girl"),
    (1960, 1967, "rock", "The Doors", "Light My Fire"),
    (1960, 1966, "soul", "The Supremes", "You Can't Hurry Love"),
    (1960, 1964, "soul", "The Temptations", "My Girl"),
    (1960, 1965, "rock", "Bob Dylan", "Like a Rolling Stone"),
    (1960, 1969, "jazz", "Frank Sinatra", "My Way"),
    (1960, 1964, "rock", "Roy Orbison", "Oh, Pretty Woman"),
    (1960, 1960, "soul", "Etta James", "At Last"),
    (1960, 1964, "rock", "The Kinks", "You Really Got Me"),
    (1960, 1967, "pop", "Louis Armstrong", "What a Wonderful World"),

    # ======================== 1970s (50) ========================
    (1970, 1975, "rock", "Queen", "Bohemian Rhapsody"),
    (1970, 1979, "rock", "Queen", "Don't Stop Me Now"),
    (1970, 1977, "rock", "Fleetwood Mac", "Dreams"),
    (1970, 1977, "rock", "Fleetwood Mac", "The Chain"),
    (1970, 1976, "pop", "ABBA", "Dancing Queen"),
    (1970, 1975, "pop", "ABBA", "Mamma Mia"),
    (1970, 1971, "pop", "Elton John", "Tiny Dancer"),
    (1970, 1972, "pop", "Elton John", "Rocket Man"),
    (1970, 1977, "disco", "Bee Gees", "Stayin' Alive"),
    (1970, 1977, "disco", "Bee Gees", "Night Fever"),
    (1970, 1976, "rock", "Eagles", "Hotel California"),
    (1970, 1971, "rock", "Led Zeppelin", "Stairway to Heaven"),
    (1970, 1975, "rock", "Pink Floyd", "Wish You Were Here"),
    (1970, 1979, "rock", "Pink Floyd", "Another Brick in the Wall, Pt. 2"),
    (1970, 1973, "pop", "Billy Joel", "Piano Man"),
    (1970, 1972, "soul", "Stevie Wonder", "Superstition"),
    (1970, 1976, "soul", "Stevie Wonder", "Sir Duke"),
    (1970, 1978, "disco", "Earth, Wind & Fire", "September"),
    (1970, 1977, "reggae", "Bob Marley & The Wailers", "Three Little Birds"),
    (1970, 1977, "reggae", "Bob Marley & The Wailers", "Jamming"),
    (1970, 1972, "rock", "David Bowie", "Starman"),
    (1970, 1974, "rock", "Lynyrd Skynyrd", "Sweet Home Alabama"),
    (1970, 1979, "rock", "AC/DC", "Highway to Hell"),
    (1970, 1977, "rock", "Electric Light Orchestra", "Mr. Blue Sky"),
    (1970, 1976, "rock", "Boston", "More Than a Feeling"),
    (1970, 1979, "rock", "Supertramp", "The Logical Song"),
    (1970, 1973, "folk", "Dolly Parton", "Jolene"),
    (1970, 1971, "soul", "Bill Withers", "Ain't No Sunshine"),
    (1970, 1977, "soul", "Bill Withers", "Lovely Day"),
    (1970, 1979, "rock", "Blondie", "Heart of Glass"),
    (1970, 1978, "disco", "Gloria Gaynor", "I Will Survive"),
    (1970, 1978, "disco", "Chic", "Le Freak"),
    (1970, 1979, "disco", "Donna Summer", "Hot Stuff"),
    (1970, 1978, "rock", "Dire Straits", "Sultans of Swing"),
    (1970, 1971, "pop", "John Lennon", "Imagine"),
    (1970, 1975, "rock", "Bruce Springsteen", "Born to Run"),
    (1970, 1976, "rock", "Kansas", "Carry On Wayward Son"),
    (1970, 1978, "disco", "Village People", "Y.M.C.A."),
    (1970, 1978, "disco", "Boney M.", "Rasputin"),
    (1970, 1970, "pop", "The Jackson 5", "ABC"),
    (1970, 1978, "pop", "Rod Stewart", "Da Ya Think I'm Sexy?"),
    (1970, 1973, "rock", "Aerosmith", "Dream On"),
    (1970, 1979, "rock", "Kiss", "I Was Made for Lovin' You"),
    (1970, 1972, "rock", "Deep Purple", "Smoke on the Water"),
    (1970, 1970, "metal", "Black Sabbath", "Paranoid"),
    (1970, 1976, "rock", "Ramones", "Blitzkrieg Bop"),
    (1970, 1971, "soul", "Marvin Gaye", "What's Going On"),
    (1970, 1970, "pop", "Simon & Garfunkel", "Bridge Over Troubled Water"),
    (1970, 1971, "rock", "The Doors", "Riders on the Storm"),
    (1970, 1979, "disco", "Sister Sledge", "We Are Family"),

    # ======================== 1980s (65) ========================
    (1980, 1982, "pop", "Michael Jackson", "Billie Jean"),
    (1980, 1982, "pop", "Michael Jackson", "Beat It"),
    (1980, 1989, "pop", "Madonna", "Like a Prayer"),
    (1980, 1984, "pop", "Madonna", "Like a Virgin"),
    (1980, 1984, "pop", "Prince", "Purple Rain"),
    (1980, 1984, "pop", "Prince", "When Doves Cry"),
    (1980, 1987, "pop", "Whitney Houston", "I Wanna Dance with Somebody"),
    (1980, 1985, "pop", "Whitney Houston", "How Will I Know"),
    (1980, 1981, "rock", "Phil Collins", "In the Air Tonight"),
    (1980, 1989, "pop", "Phil Collins", "Another Day in Paradise"),
    (1980, 1986, "rock", "Bon Jovi", "Livin' on a Prayer"),
    (1980, 1986, "rock", "Bon Jovi", "You Give Love a Bad Name"),
    (1980, 1987, "rock", "Guns N' Roses", "Sweet Child O' Mine"),
    (1980, 1987, "rock", "Guns N' Roses", "Welcome to the Jungle"),
    (1980, 1987, "rock", "U2", "With or Without You"),
    (1980, 1987, "rock", "U2", "I Still Haven't Found What I'm Looking For"),
    (1980, 1984, "pop", "Wham!", "Wake Me Up Before You Go-Go"),
    (1980, 1984, "pop", "George Michael", "Careless Whisper"),
    (1980, 1985, "pop", "Tears for Fears", "Everybody Wants to Rule the World"),
    (1980, 1985, "pop", "a-ha", "Take on Me"),
    (1980, 1981, "rock", "Journey", "Don't Stop Believin'"),
    (1980, 1983, "pop", "Cyndi Lauper", "Girls Just Want to Have Fun"),
    (1980, 1985, "rock", "Bryan Adams", "Summer of '69"),
    (1980, 1984, "rock", "Bruce Springsteen", "Dancing in the Dark"),
    (1980, 1985, "rock", "Dire Straits", "Money for Nothing"),
    (1980, 1983, "pop", "David Bowie", "Let's Dance"),
    (1980, 1980, "rock", "AC/DC", "Back In Black"),
    (1980, 1983, "pop", "Billy Joel", "Uptown Girl"),
    (1980, 1980, "rock", "Blondie", "Call Me"),
    (1980, 1983, "rock", "The Police", "Every Breath You Take"),
    (1980, 1984, "pop", "Tina Turner", "What's Love Got to Do with It"),
    (1980, 1983, "soul", "Lionel Richie", "All Night Long (All Night)"),
    (1980, 1987, "pop", "Rick Astley", "Never Gonna Give You Up"),
    (1980, 1984, "pop", "Daryl Hall & John Oates", "Out of Touch"),
    (1980, 1982, "rock", "Toto", "Africa"),
    (1980, 1984, "rock", "Foreigner", "I Want to Know What Love Is"),
    (1980, 1982, "pop", "Duran Duran", "Hungry Like the Wolf"),
    (1980, 1983, "electronic", "Eurythmics", "Sweet Dreams (Are Made of This)"),
    (1980, 1984, "rock", "Van Halen", "Jump"),
    (1980, 1987, "rock", "Def Leppard", "Pour Some Sugar on Me"),
    (1980, 1986, "metal", "Metallica", "Master of Puppets"),
    (1980, 1987, "indie", "The Cure", "Just Like Heaven"),
    (1980, 1986, "indie", "The Smiths", "There Is a Light That Never Goes Out"),
    (1980, 1985, "electronic", "Pet Shop Boys", "West End Girls"),
    (1980, 1986, "hiphop", "Run-D.M.C.", "Walk This Way"),
    (1980, 1988, "folk", "Tracy Chapman", "Fast Car"),
    (1980, 1981, "electronic", "Soft Cell", "Tainted Love"),
    (1980, 1982, "rock", "Survivor", "Eye of the Tiger"),
    (1980, 1986, "rock", "Europe", "The Final Countdown"),
    (1980, 1985, "rock", "Simple Minds", "Don't You (Forget About Me)"),
    (1980, 1983, "indie", "Talking Heads", "Burning Down the House"),
    (1980, 1986, "pop", "Crowded House", "Don't Dream It's Over"),
    (1980, 1989, "pop", "Roxette", "The Look"),
    (1980, 1980, "disco", "Kool & The Gang", "Celebration"),
    (1980, 1983, "dance", "The Pointer Sisters", "I'm So Excited"),
    (1980, 1983, "soul", "Chaka Khan", "Ain't Nobody"),
    (1980, 1983, "rock", "Billy Idol", "Rebel Yell"),
    (1980, 1983, "pop", "Culture Club", "Karma Chameleon"),
    (1980, 1983, "pop", "Bonnie Tyler", "Total Eclipse of the Heart"),
    (1980, 1984, "pop", "Kenny Loggins", "Footloose"),
    (1980, 1983, "electronic", "New Order", "Blue Monday"),
    (1980, 1987, "indie", "R.E.M.", "It's the End of the World as We Know It"),
    (1980, 1989, "electronic", "Depeche Mode", "Personal Jesus"),
    (1980, 1988, "pop", "Bobby McFerrin", "Don't Worry Be Happy"),
    (1980, 1988, "hiphop", "N.W.A", "Straight Outta Compton"),

    # ======================== 1990s (70) ========================
    (1990, 1991, "rock", "Nirvana", "Smells Like Teen Spirit"),
    (1990, 1991, "rock", "Nirvana", "Come As You Are"),
    (1990, 1995, "rock", "Oasis", "Wonderwall"),
    (1990, 1995, "rock", "Oasis", "Don't Look Back in Anger"),
    (1990, 1999, "rock", "Red Hot Chili Peppers", "Californication"),
    (1990, 1991, "rock", "Red Hot Chili Peppers", "Under the Bridge"),
    (1990, 1994, "rock", "Green Day", "Basket Case"),
    (1990, 1997, "rock", "Green Day", "Good Riddance (Time of Your Life)"),
    (1990, 1994, "pop", "Mariah Carey", "All I Want for Christmas Is You"),
    (1990, 1995, "rnb", "Mariah Carey", "Fantasy"),
    (1990, 1997, "pop", "Celine Dion", "My Heart Will Go On"),
    (1990, 1998, "pop", "Britney Spears", "...Baby One More Time"),
    (1990, 1999, "pop", "Backstreet Boys", "I Want It That Way"),
    (1990, 1997, "pop", "Backstreet Boys", "Everybody (Backstreet's Back)"),
    (1990, 1996, "pop", "Spice Girls", "Wannabe"),
    (1990, 1995, "hiphop", "2Pac", "California Love"),
    (1990, 1996, "hiphop", "2Pac", "Ambitionz Az a Ridah"),
    (1990, 1997, "hiphop", "The Notorious B.I.G.", "Hypnotize"),
    (1990, 1994, "hiphop", "The Notorious B.I.G.", "Juicy"),
    (1990, 1999, "hiphop", "Dr. Dre", "Still D.R.E."),
    (1990, 1992, "hiphop", "Dr. Dre", "Nuthin' But a 'G' Thang"),
    (1990, 1993, "hiphop", "Snoop Dogg", "Gin and Juice"),
    (1990, 1999, "hiphop", "Eminem", "My Name Is"),
    (1990, 1999, "rnb", "TLC", "No Scrubs"),
    (1990, 1994, "rnb", "TLC", "Waterfalls"),
    (1990, 1999, "rnb", "Destiny's Child", "Say My Name"),
    (1990, 1998, "rnb", "Lauryn Hill", "Doo Wop (That Thing)"),
    (1990, 1992, "indie", "Radiohead", "Creep"),
    (1990, 1991, "indie", "R.E.M.", "Losing My Religion"),
    (1990, 1991, "metal", "Metallica", "Enter Sandman"),
    (1990, 1997, "rock", "Foo Fighters", "Everlong"),
    (1990, 1999, "rock", "Blink-182", "All The Small Things"),
    (1990, 1998, "rock", "The Goo Goo Dolls", "Iris"),
    (1990, 1995, "rock", "No Doubt", "Don't Speak"),
    (1990, 1995, "rock", "Alanis Morissette", "Ironic"),
    (1990, 1997, "indie", "Blur", "Song 2"),
    (1990, 1997, "indie", "The Verve", "Bitter Sweet Symphony"),
    (1990, 1994, "rock", "The Cranberries", "Zombie"),
    (1990, 1997, "pop", "Robbie Williams", "Angels"),
    (1990, 1998, "dance", "Cher", "Believe"),
    (1990, 1999, "latin", "Ricky Martin", "Livin' la Vida Loca"),
    (1990, 1997, "pop", "Shania Twain", "Man! I Feel Like a Woman!"),
    (1990, 1997, "pop", "Savage Garden", "Truly Madly Deeply"),
    (1990, 1993, "dance", "Haddaway", "What Is Love"),
    (1990, 1992, "dance", "Snap!", "Rhythm Is a Dancer"),
    (1990, 1993, "dance", "Corona", "The Rhythm of the Night"),
    (1990, 1999, "dance", "Gigi D'Agostino", "L'Amour Toujours"),
    (1990, 1998, "dance", "Eiffel 65", "Blue (Da Ba Dee)"),
    (1990, 1997, "electronic", "Daft Punk", "Around the World"),
    (1990, 1998, "electronic", "Fatboy Slim", "Praise You"),
    (1990, 1996, "electronic", "The Prodigy", "Firestarter"),
    (1990, 1995, "hiphop", "Coolio", "Gangsta's Paradise"),
    (1990, 1997, "rnb", "Usher", "You Make Me Wanna..."),
    (1990, 1991, "rnb", "Boyz II Men", "End of the Road"),
    (1990, 1998, "rock", "Aerosmith", "I Don't Want to Miss a Thing"),
    (1990, 1997, "indie", "Third Eye Blind", "Semi-Charmed Life"),
    (1990, 1999, "pop", "Smash Mouth", "All Star"),
    (1990, 1999, "latin", "Santana", "Smooth"),
    (1990, 1992, "pop", "Ace of Base", "All That She Wants"),
    (1990, 1997, "dance", "Aqua", "Barbie Girl"),
    (1990, 1998, "dance", "Vengaboys", "Boom, Boom, Boom, Boom!!"),
    (1990, 1994, "soul", "Seal", "Kiss from a Rose"),
    (1990, 1996, "rnb", "Toni Braxton", "Un-Break My Heart"),
    (1990, 1991, "rock", "Pearl Jam", "Alive"),
    (1990, 1994, "rock", "Soundgarden", "Black Hole Sun"),
    (1990, 1992, "metal", "Rage Against The Machine", "Killing In The Name"),
    (1990, 1994, "rock", "Weezer", "Buddy Holly"),
    (1990, 1990, "electronic", "Depeche Mode", "Enjoy the Silence"),
    (1990, 1990, "pop", "Roxette", "It Must Have Been Love"),
    (1990, 1996, "hiphop", "Fugees", "Killing Me Softly With His Song"),

    # ======================== 2000s (75) ========================
    (2000, 2002, "hiphop", "Eminem", "Lose Yourself"),
    (2000, 2007, "pop", "Rihanna", "Umbrella"),
    (2000, 2009, "rnb", "Beyoncé", "Halo"),
    (2000, 2003, "rnb", "Beyoncé", "Crazy In Love"),
    (2000, 2008, "rock", "Coldplay", "Viva La Vida"),
    (2000, 2000, "rock", "Coldplay", "Yellow"),
    (2000, 2007, "hiphop", "Kanye West", "Stronger"),
    (2000, 2005, "hiphop", "Kanye West", "Gold Digger"),
    (2000, 2000, "metal", "Linkin Park", "In the End"),
    (2000, 2003, "metal", "Linkin Park", "Numb"),
    (2000, 2008, "pop", "Lady Gaga", "Poker Face"),
    (2000, 2009, "pop", "Lady Gaga", "Bad Romance"),
    (2000, 2008, "pop", "Taylor Swift", "Love Story"),
    (2000, 2008, "pop", "Katy Perry", "Hot N Cold"),
    (2000, 2006, "pop", "Justin Timberlake", "SexyBack"),
    (2000, 2002, "pop", "Justin Timberlake", "Cry Me a River"),
    (2000, 2004, "rnb", "Usher", "Yeah!"),
    (2000, 2009, "rnb", "Alicia Keys", "Empire State of Mind"),
    (2000, 2003, "hiphop", "Outkast", "Hey Ya!"),
    (2000, 2000, "hiphop", "Outkast", "Ms. Jackson"),
    (2000, 2003, "hiphop", "50 Cent", "In Da Club"),
    (2000, 2003, "hiphop", "50 Cent", "Candy Shop"),
    (2000, 2009, "hiphop", "JAY-Z", "Numb / Encore"),
    (2000, 2006, "rnb", "Akon", "Smack That"),
    (2000, 2009, "dance", "Pitbull", "Hotel Room Service"),
    (2000, 2009, "pop", "Black Eyed Peas", "I Gotta Feeling"),
    (2000, 2003, "pop", "Black Eyed Peas", "Where Is The Love?"),
    (2000, 2002, "pop", "Maroon 5", "This Love"),
    (2000, 2008, "pop", "P!nk", "So What"),
    (2000, 2005, "latin", "Shakira", "Hips Don't Lie"),
    (2000, 2001, "pop", "Shakira", "Whenever, Wherever"),
    (2000, 2006, "soul", "Amy Winehouse", "Back To Black"),
    (2000, 2006, "soul", "Amy Winehouse", "Rehab"),
    (2000, 2008, "soul", "Adele", "Make You Feel My Love"),
    (2000, 2003, "rock", "The Killers", "Mr. Brightside"),
    (2000, 2007, "indie", "Arctic Monkeys", "505"),
    (2000, 2004, "rock", "Muse", "Time Is Running Out"),
    (2000, 2008, "rock", "Kings of Leon", "Sex on Fire"),
    (2000, 2006, "indie", "Snow Patrol", "Chasing Cars"),
    (2000, 2004, "indie", "Keane", "Somewhere Only We Know"),
    (2000, 2005, "rock", "Fall Out Boy", "Sugar, We're Goin Down"),
    (2000, 2006, "rock", "My Chemical Romance", "Welcome to the Black Parade"),
    (2000, 2003, "metal", "Evanescence", "Bring Me To Life"),
    (2000, 2001, "rock", "Nickelback", "How You Remind Me"),
    (2000, 2007, "hiphop", "Flo Rida", "Low"),
    (2000, 2009, "hiphop", "Flo Rida", "Right Round"),
    (2000, 2007, "rnb", "Ne-Yo", "Closer"),
    (2000, 2005, "rnb", "Chris Brown", "Run It!"),
    (2000, 2002, "hiphop", "Nelly", "Dilemma"),
    (2000, 2004, "pop", "Kelly Clarkson", "Since U Been Gone"),
    (2000, 2002, "pop", "Avril Lavigne", "Complicated"),
    (2000, 2004, "pop", "Gwen Stefani", "Hollaback Girl"),
    (2000, 2002, "pop", "Christina Aguilera", "Beautiful"),
    (2000, 2003, "pop", "Britney Spears", "Toxic"),
    (2000, 2008, "pop", "Jason Mraz", "I'm Yours"),
    (2000, 2009, "pop", "Train", "Hey, Soul Sister"),
    (2000, 2007, "pop", "OneRepublic", "Apologize"),
    (2000, 2009, "dance", "David Guetta", "Sexy Bitch"),
    (2000, 2004, "dance", "Eric Prydz", "Call on Me"),
    (2000, 2007, "indie", "MGMT", "Kids"),
    (2000, 2005, "indie", "Gorillaz", "Feel Good Inc."),
    (2000, 2008, "hiphop", "Kid Cudi", "Day 'N' Nite"),
    (2000, 2008, "hiphop", "Lil Wayne", "Lollipop"),
    (2000, 2007, "hiphop", "T-Pain", "Buy U a Drank"),
    (2000, 2005, "reggae", "Sean Paul", "Temperature"),
    (2000, 2009, "pop", "Miley Cyrus", "Party In The U.S.A."),
    (2000, 2009, "pop", "Kesha", "TiK ToK"),
    (2000, 2007, "rock", "Paramore", "Misery Business"),
    (2000, 2003, "rock", "The White Stripes", "Seven Nation Army"),
    (2000, 2004, "indie", "Franz Ferdinand", "Take Me Out"),
    (2000, 2001, "electronic", "Daft Punk", "One More Time"),
    (2000, 2001, "pop", "Kylie Minogue", "Can't Get You Out of My Head"),
    (2000, 2000, "pop", "Nelly Furtado", "I'm Like A Bird"),
    (2000, 2006, "pop", "Nelly Furtado", "Promiscuous"),
    (2000, 2002, "pop", "Robbie Williams", "Feel"),

    # ======================== 2010s (60) ========================
    (2010, 2017, "pop", "Ed Sheeran", "Shape of You"),
    (2010, 2017, "pop", "Ed Sheeran", "Perfect"),
    (2010, 2019, "pop", "The Weeknd", "Blinding Lights"),
    (2010, 2016, "rnb", "The Weeknd", "Starboy"),
    (2010, 2016, "hiphop", "Drake", "One Dance"),
    (2010, 2018, "hiphop", "Drake", "God's Plan"),
    (2010, 2011, "pop", "Carly Rae Jepsen", "Call Me Maybe"),
    (2010, 2010, "pop", "Bruno Mars", "Just the Way You Are"),
    (2010, 2016, "rnb", "Bruno Mars", "That's What I Like"),
    (2010, 2011, "soul", "Adele", "Rolling in the Deep"),
    (2010, 2015, "pop", "Justin Bieber", "Sorry"),
    (2010, 2015, "pop", "Justin Bieber", "Love Yourself"),
    (2010, 2011, "dance", "Rihanna", "We Found Love"),
    (2010, 2017, "pop", "Dua Lipa", "New Rules"),
    (2010, 2019, "pop", "Ariana Grande", "7 rings"),
    (2010, 2017, "pop", "Camila Cabello", "Havana"),
    (2010, 2018, "hiphop", "Post Malone", "Sunflower"),
    (2010, 2017, "hiphop", "Post Malone", "rockstar"),
    (2010, 2019, "pop", "Billie Eilish", "bad guy"),
    (2010, 2017, "rock", "Imagine Dragons", "Believer"),
    (2010, 2017, "rock", "Imagine Dragons", "Thunder"),
    (2010, 2013, "dance", "Avicii", "Wake Me Up"),
    (2010, 2011, "dance", "Avicii", "Levels"),
    (2010, 2014, "dance", "Calvin Harris", "Summer"),
    (2010, 2018, "dance", "Calvin Harris", "One Kiss"),
    (2010, 2011, "dance", "David Guetta", "Titanium"),
    (2010, 2013, "dance", "Martin Garrix", "Animals"),
    (2010, 2014, "electronic", "Kygo", "Firestone"),
    (2010, 2016, "dance", "The Chainsmokers", "Closer"),
    (2010, 2015, "electronic", "Major Lazer", "Lean On"),
    (2010, 2014, "pop", "Sia", "Chandelier"),
    (2010, 2014, "pop", "Sam Smith", "Stay With Me"),
    (2010, 2019, "pop", "Shawn Mendes", "Señorita"),
    (2010, 2019, "pop", "Harry Styles", "Watermelon Sugar"),
    (2010, 2011, "pop", "One Direction", "What Makes You Beautiful"),
    (2010, 2018, "pop", "Maroon 5", "Girls Like You"),
    (2010, 2010, "pop", "Katy Perry", "Firework"),
    (2010, 2015, "pop", "Ellie Goulding", "Love Me Like You Do"),
    (2010, 2013, "pop", "Lorde", "Royals"),
    (2010, 2012, "indie", "Lana Del Rey", "Summertime Sadness"),
    (2010, 2013, "indie", "Hozier", "Take Me To Church"),
    (2010, 2018, "pop", "Lewis Capaldi", "Someone You Loved"),
    (2010, 2012, "folk", "Passenger", "Let Her Go"),
    (2010, 2013, "folk", "Vance Joy", "Riptide"),
    (2010, 2013, "indie", "Bastille", "Pompeii"),
    (2010, 2010, "indie", "Foster The People", "Pumped Up Kicks"),
    (2010, 2015, "rock", "Twenty One Pilots", "Stressed Out"),
    (2010, 2017, "hiphop", "Kendrick Lamar", "HUMBLE."),
    (2010, 2018, "hiphop", "Travis Scott", "SICKO MODE"),
    (2010, 2014, "hiphop", "J. Cole", "No Role Modelz"),
    (2010, 2018, "hiphop", "XXXTENTACION", "SAD!"),
    (2010, 2018, "hiphop", "Juice WRLD", "Lucid Dreams"),
    (2010, 2017, "hiphop", "Lil Uzi Vert", "XO Tour Llif3"),
    (2010, 2018, "hiphop", "Cardi B", "I Like It"),
    (2010, 2017, "latin", "Luis Fonsi", "Despacito"),
    (2010, 2018, "latin", "J Balvin", "Mi Gente"),
    (2010, 2013, "pop", "Pharrell Williams", "Happy"),
    (2010, 2014, "dance", "Mark Ronson", "Uptown Funk"),
    (2010, 2011, "indie", "Gotye", "Somebody That I Used to Know"),
    (2010, 2012, "hiphop", "Macklemore & Ryan Lewis", "Thrift Shop"),

    # ======================== 2020s (50) ========================
    (2020, 2020, "pop", "Dua Lipa", "Levitating"),
    (2020, 2022, "pop", "Harry Styles", "As It Was"),
    (2020, 2022, "pop", "Taylor Swift", "Anti-Hero"),
    (2020, 2024, "pop", "Billie Eilish", "BIRDS OF A FEATHER"),
    (2020, 2021, "pop", "Olivia Rodrigo", "drivers license"),
    (2020, 2021, "pop", "Olivia Rodrigo", "good 4 u"),
    (2020, 2024, "pop", "Sabrina Carpenter", "Espresso"),
    (2020, 2024, "pop", "Sabrina Carpenter", "Please Please Please"),
    (2020, 2022, "rnb", "SZA", "Kill Bill"),
    (2020, 2023, "rnb", "SZA", "Snooze"),
    (2020, 2023, "hiphop", "Doja Cat", "Paint The Town Red"),
    (2020, 2021, "pop", "Doja Cat", "Kiss Me More"),
    (2020, 2022, "latin", "Bad Bunny", "Tití Me Preguntó"),
    (2020, 2020, "latin", "Bad Bunny", "DÁKITI"),
    (2020, 2024, "hiphop", "Kendrick Lamar", "Not Like Us"),
    (2020, 2023, "hiphop", "Travis Scott", "FE!N"),
    (2020, 2024, "hiphop", "Future", "Like That"),
    (2020, 2024, "folk", "Shaboozey", "A Bar Song (Tipsy)"),
    (2020, 2023, "folk", "Morgan Wallen", "Last Night"),
    (2020, 2024, "pop", "Benson Boone", "Beautiful Things"),
    (2020, 2023, "soul", "Teddy Swims", "Lose Control"),
    (2020, 2024, "pop", "Chappell Roan", "Good Luck, Babe!"),
    (2020, 2024, "pop", "Gracie Abrams", "That's So True"),
    (2020, 2023, "pop", "Tate McRae", "greedy"),
    (2020, 2022, "pop", "Lizzo", "About Damn Time"),
    (2020, 2023, "pop", "Miley Cyrus", "Flowers"),
    (2020, 2021, "pop", "The Kid LAROI", "STAY"),
    (2020, 2020, "indie", "Glass Animals", "Heat Waves"),
    (2020, 2024, "folk", "Hozier", "Too Sweet"),
    (2020, 2022, "folk", "Noah Kahan", "Stick Season"),
    (2020, 2023, "folk", "Zach Bryan", "Something in the Orange"),
    (2020, 2023, "hiphop", "Jack Harlow", "Lovin On Me"),
    (2020, 2021, "hiphop", "Lil Nas X", "INDUSTRY BABY"),
    (2020, 2022, "hiphop", "Central Cee", "Doja"),
    (2020, 2022, "rnb", "RAYE", "Escapism."),
    (2020, 2022, "rnb", "Rema", "Calm Down"),
    (2020, 2023, "rnb", "Tyla", "Water"),
    (2020, 2023, "latin", "Karol G", "TQG"),
    (2020, 2023, "latin", "Peso Pluma", "Ella Baila Sola"),
    (2020, 2024, "pop", "ROSÉ", "APT."),
    (2020, 2023, "pop", "Jung Kook", "Seven"),
    (2020, 2020, "pop", "BTS", "Dynamite"),
    (2020, 2023, "electronic", "Peggy Gou", "(It Goes Like) Nanana"),
    (2020, 2022, "electronic", "Fred again..", "Delilah (pull me out of this)"),
    (2020, 2020, "dance", "Tiësto", "The Business"),
    (2020, 2021, "dance", "Farruko", "Pepas"),
    (2020, 2021, "dance", "ACRAZE", "Do It To It"),
    (2020, 2021, "dance", "Lost Frequencies", "Where Are You Now"),
    (2020, 2020, "pop", "Ariana Grande", "positions"),
    (2020, 2022, "pop", "Sam Smith", "Unholy"),
]


def _count_artists() -> collections.Counter:
    return collections.Counter(norm(a) for _, _, _, a, _ in SONGS)


def main() -> int:
    dec_counts = collections.Counter(dec for dec, _, _, _, _ in SONGS)
    for dec, target in DECADE_TARGETS.items():
        assert dec_counts[dec] == target, f"{dec}s count is {dec_counts[dec]}, expected {target}"
    assert len(SONGS) == 400, f"Total is {len(SONGS)}, expected 400"

    seen_keys: set[tuple[str, str]] = set()
    artist_counts: collections.Counter = collections.Counter()
    for dec, yr, genre, artist, title in SONGS:
        assert dec <= yr <= dec + 9, f"Year {yr} out of decade {dec}: {artist} - {title}"
        na, nt = norm(artist), norm(title)
        assert na and nt, f"Empty norm key: {artist} - {title}"
        assert (na, nt) not in seen_keys, f"Duplicate song: {artist} - {title}"
        seen_keys.add((na, nt))
        artist_counts[na] += 1
        assert artist_counts[na] <= 2, f"Artist > 2 tracks ({artist_counts[na]}): {artist}"

    assert max(artist_counts.values()) <= 2

    s21_rows = json.loads(S21_DUMP.read_text(encoding="utf-8"))
    s21_exact: set[tuple[str, str]] = set()
    s21_stripped: set[tuple[str, str]] = set()
    for row in s21_rows:
        a = norm(row.get("artist"))
        t = norm(row.get("title"))
        st = norm(strip_title_noise(row.get("title") or ""))
        if a and t:
            s21_exact.add((a, t))
        if a and st:
            s21_stripped.add((a, st))

    db_entries: list[dict] = []
    new_tracks: list[dict] = []
    existing_count = 0

    for idx, (dec, yr, genre, artist, title) in enumerate(SONGS, 1):
        na = norm(artist)
        nt = norm(title)
        st = norm(strip_title_noise(title))
        on_s21 = (na, nt) in s21_exact or (na, nt) in s21_stripped or (na, st) in s21_exact or (na, st) in s21_stripped
        source = "s21-existing" if on_s21 else "popular-playlist"
        if on_s21:
            existing_count += 1
        entry = {
            "rank": idx,
            "year": yr,
            "decade": dec,
            "genre": genre,
            "artist": artist,
            "title": title,
            "source": source,
        }
        db_entries.append(entry)
        if not on_s21:
            new_tracks.append(entry)

    OUT_JSON.write_text(json.dumps(db_entries, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    with (OUT_DIR / "prutster-popular-all-400.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["title", "artist"])
        for row in db_entries:
            w.writerow([row["title"], row["artist"]])

    with (OUT_DIR / "prutster-popular-new-soundiiz.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["title", "artist"])
        for row in new_tracks:
            w.writerow([row["title"], row["artist"]])

    part_files: list[Path] = []
    if len(new_tracks) > 200:
        for p_idx in range(0, len(new_tracks), 200):
            part_num = (p_idx // 200) + 1
            pp = OUT_DIR / f"prutster-popular-new-part{part_num}.csv"
            with pp.open("w", encoding="utf-8", newline="") as f:
                w = csv.writer(f)
                w.writerow(["title", "artist"])
                for row in new_tracks[p_idx : p_idx + 200]:
                    w.writerow([row["title"], row["artist"]])
            part_files.append(pp)

    genre_by_dec = collections.defaultdict(collections.Counter)
    for row in db_entries:
        genre_by_dec[row["decade"]][row["genre"]] += 1

    md_lines = [
        "# Prutster Popular Deck (400 #1 Hits & Top-5 Songs)",
        "",
        f"- **Total tracks:** {len(db_entries)} (strict max 2 per artist across {len(artist_counts)} unique artists)",
        f"- **Already playable on S21:** {existing_count}",
        f"- **New tracks for Spotify playlist:** {len(new_tracks)}",
        "",
        "## Decade & Genre Breakdown",
        "",
        "| Decade | Count | Top Genres |",
        "| ---: | ---: | --- |",
    ]
    for dec in sorted(DECADE_TARGETS):
        top_g = ", ".join(f"{g} ({n})" for g, n in genre_by_dec[dec].most_common())
        md_lines.append(f"| {dec}s | {dec_counts[dec]} | {top_g} |")

    md_lines.extend(["", "## Full 400-Track List", "", "| # | Decade | Year | Genre | Artist | Title | Status |", "| ---: | ---: | ---: | --- | --- | --- | --- |"])
    for r in db_entries:
        st_lbl = "On S21" if r["source"] == "s21-existing" else "New (Spotify)"
        md_lines.append(f"| {r['rank']} | {r['decade']}s | {r['year']} | {r['genre']} | {r['artist']} | {r['title']} | {st_lbl} |")

    (OUT_DIR / "popular-400.md").write_text("\n".join(md_lines) + "\n", encoding="utf-8")

    print(f"BUILT {len(db_entries)} Popular tracks across {len(artist_counts)} unique artists (max {max(artist_counts.values())}/artist)")
    print(f"Already on S21: {existing_count} | New for Spotify CSV: {len(new_tracks)}")
    for dec in sorted(DECADE_TARGETS):
        print(f"  {dec}s ({dec_counts[dec]}):", dict(genre_by_dec[dec].most_common()))
    if part_files:
        print("Split parts (<=200):", [p.name for p in part_files])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
