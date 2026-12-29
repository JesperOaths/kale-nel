"use strict";
(() => {
  const STORE_KEY = "prutster_active_session_v1";
  const SETUP_KEY = "prutster_last_setup_v1";
  const PLAYER_COLORS = [
    "#ff3b5c", "#00d2ff", "#ffb800", "#22c55e",
    "#a855f7", "#ff6b00", "#ec4899", "#3b82f6",
    "#84cc16", "#14b8a6", "#f43f5e", "#eab308",
    "#6366f1", "#f97316", "#e879f9", "#e2e8f0"
  ];
  const CLIP_CHOICES = [20, 30, 40];
  const GENRES = [
    ["pop", "Pop"],
    ["rock", "Rock"],
    ["hiphop", "Hip-Hop"],
    ["dance", "Dance"],
    ["electronic", "Electronic"],
    ["indie", "Indie"],
    ["dutch", "Dutch"],
    ["disco", "Disco"],
    ["rnb", "R&B"],
    ["metal", "Metal"]
  ];
  const DECADES = [
    ["1960", "60s"],
    ["1970", "70s"],
    ["1980", "80s"],
    ["1990", "90s"],
    ["2000", "2000s"],
    ["2010", "2010s"],
    ["2020", "2020s"]
  ];
  const ADJACENT_DECADE_PAIRS = [
    ["1960", "1970", "60s–70s"],
    ["1970", "1980", "70s–80s"],
    ["1980", "1990", "80s–90s"],
    ["1990", "2000", "90s–00s"],
    ["2000", "2010", "00s–10s"],
    ["2010", "2020", "10s–20s"]
  ];
  const BINGO_SIDE_META = {
    a: [
      ["green", "Solo or Group?"],
      ["pink", "Before 2000?"],
      ["yellow", "Decade"],
      ["blue", "±4 Years"],
      ["orange", "±2 Years"]
    ],
    b: [
      ["green", "Song Title"],
      ["yellow", "Artist / Band"],
      ["pink", "Exact Year"],
      ["blue", "Decade"],
      ["orange", "±3 Years"]
    ]
  };

  const AVATAR_PATHS = [
    "M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9zm0 12a3 3 0 1 1 3-3 3 3 0 0 1-3 3z",
    "M5 17l2-9 5 4 5-4 2 9H5zm0 2h14v2H5v-2z",
    "M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7zm4 5a2 2 0 1 0 2-2 2 2 0 0 0-2 2zm8 0a2 2 0 1 0 2-2 2 2 0 0 0-2 2z",
    "M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z",
    "M13 2L4 14h6l-1 8 9-12h-6l1-8z",
    "M12 2l2.9 6.26L22 9.27l-5 4.87L18.18 22 12 18.27 5.82 22 7 14.14l-5-4.87 7.1-1.01L12 2z",
    "M12 3a9 9 0 0 0-9 9v5a3 3 0 0 0 3 3h2v-7H5v-1a7 7 0 0 1 14 0v1h-3v7h2a3 3 0 0 0 3-3v-5a9 9 0 0 0-9-9z",
    "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm-1 14.5v-9l6 4.5-6 4.5z"
  ];

  const $ = (id) => document.getElementById(id);

  let token = "";
  let state = null;
  let healthSummary = null;
  let busy = false;
  let armedChallengerId = null;
  let sfxEnabled = true;
  let wakeLock = null;
  let lastTimelineCounts = null;
  let openColorPickerIdx = null;
  let bingoEraseMode = false;

  // 25s Bingo Disco Ball timer state
  let bingoTimerTicket = "";
  let bingoTimerSec = 25;
  let bingoTimerRunning = false;
  let bingoTimerInterval = null;

  // Audio + background prefetch state
  const audioEl = new Audio();
  audioEl.preload = "auto";
  let currentAudioKey = "";
  let currentBlobUrl = "";
  let audioContext = null;
  const prefetchedBlobs = new Map();
  const inflightPrefetches = new Map();

  const setupConfig = loadSetupConfig();

  function snapClipSeconds(val) {
    const n = Number(val);
    if (CLIP_CHOICES.includes(n)) return n;
    if (!Number.isFinite(n)) return 30;
    return n <= 25 ? 20 : n <= 35 ? 30 : 40;
  }

  function hexToRgb(hex) {
    const clean = String(hex || "").replace("#", "");
    if (!/^[0-9a-f]{6}$/i.test(clean)) return [128, 128, 128];
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16)
    ];
  }

  function rgbHue(r, g, b) {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    if (d < 0.08) return null;
    let h = 0;
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    return ((h * 60) + 360) % 360;
  }

  function colorDistance(hexA, hexB) {
    const [r1, g1, b1] = hexToRgb(hexA);
    const [r2, g2, b2] = hexToRgb(hexB);
    const rMean = (r1 + r2) / 2;
    const dr = r1 - r2;
    const dg = g1 - g2;
    const db = b1 - b2;
    const rgbDist = Math.sqrt(
      (2 + rMean / 256) * dr * dr +
      4 * dg * dg +
      (2 + (255 - rMean) / 256) * db * db
    );
    const h1 = rgbHue(r1, g1, b1);
    const h2 = rgbHue(r2, g2, b2);
    let hueBonus = 180;
    if (h1 !== null && h2 !== null) {
      const diff = Math.abs(h1 - h2);
      hueBonus = Math.min(diff, 360 - diff);
    }
    return rgbDist + hueBonus * 1.4;
  }

  function pickDistinctColor(usedColors) {
    const usedSet = new Set((usedColors || []).map((c) => String(c || "").toLowerCase()));
    const unused = PLAYER_COLORS.filter((c) => !usedSet.has(c.toLowerCase()));
    const candidates = unused.length ? unused : PLAYER_COLORS;
    if (!usedColors || usedColors.length === 0) return candidates[0];
    let best = candidates[0];
    let bestScore = -1;
    for (const cand of candidates) {
      const minDist = Math.min(...usedColors.map((u) => colorDistance(cand, u)));
      if (minDist > bestScore) {
        bestScore = minDist;
        best = cand;
      }
    }
    return best;
  }

  function formatDecadePairLabel(decades) {
    if (!Array.isArray(decades) || decades.length !== 2) return "";
    const sorted = [...decades].sort();
    const match = ADJACENT_DECADE_PAIRS.find(([a, b]) => a === sorted[0] && b === sorted[1]);
    if (match) return match[2];
    return sorted.map((d) => d.slice(2) + "s").join("–");
  }

  function isAdjacentDecadePair(decades) {
    if (!Array.isArray(decades) || decades.length !== 2) return false;
    const sorted = [...decades].map(String).sort();
    return ADJACENT_DECADE_PAIRS.some(([a, b]) => a === sorted[0] && b === sorted[1]);
  }

  function loadSetupConfig() {
    const defaults = {
      edition: "all",
      mode: "original",
      bingoSide: "a",
      targetCards: 10,
      startingTokens: 2,
      clipSeconds: 30,
      genres: [],
      decades: [],
      players: [
        { name: "Player 1", color: PLAYER_COLORS[0], avatar: 0, decades: [] },
        { name: "Player 2", color: PLAYER_COLORS[1], avatar: 1, decades: [] }
      ]
    };
    try {
      const saved = JSON.parse(localStorage.getItem(SETUP_KEY) || "null");
      if (saved && Array.isArray(saved.players) && saved.players.length >= 2) {
        const players = saved.players.map((p, idx) => ({
          name: String(p.name || `Player ${idx + 1}`),
          color: p.color || PLAYER_COLORS[idx % PLAYER_COLORS.length],
          avatar: Number.isInteger(p.avatar) ? p.avatar : idx % AVATAR_PATHS.length,
          decades: Array.isArray(p.decades) ? p.decades.map(String) : []
        }));
        const validEdition = ["all", "normal", "guilty_pleasures"].includes(saved.edition) ? saved.edition : "all";
        return {
          ...defaults,
          ...saved,
          edition: validEdition,
          bingoSide: saved.bingoSide === "b" ? "b" : "a",
          clipSeconds: snapClipSeconds(saved.clipSeconds),
          players
        };
      }
    } catch {}
    return defaults;
  }

  function saveSetupConfig() {
    try {
      localStorage.setItem(SETUP_KEY, JSON.stringify(setupConfig));
    } catch {}
  }

  function makeSvgAvatar(idx, color, size = 24) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("fill", color || "#fff");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", AVATAR_PATHS[idx % AVATAR_PATHS.length]);
    svg.appendChild(path);
    return svg;
  }

  function toast(msg, ms = 2800) {
    const el = $("toast");
    el.textContent = String(msg || "");
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, ms);
  }

  function playSfx(kind) {
    if (!sfxEnabled) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioContext) audioContext = new Ctx();
      if (audioContext.state === "suspended") {
        audioContext.resume().catch(() => {});
      }
      const now = audioContext.currentTime;
      const tone = (freq, start, dur, type = "triangle", gain = 0.08) => {
        const osc = audioContext.createOscillator();
        const g = audioContext.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, start);
        g.gain.setValueAtTime(gain, start);
        g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(g);
        g.connect(audioContext.destination);
        osc.start(start);
        osc.stop(start + dur);
      };
      if (kind === "lock") {
        tone(659.25, now, 0.14, "triangle", 0.25);
        tone(830.61, now + 0.07, 0.16, "triangle", 0.25);
        tone(987.77, now + 0.14, 0.28, "triangle", 0.26);
        tone(1318.51, now + 0.14, 0.32, "sine", 0.16);
      } else if (kind === "challenge") {
        tone(523.25, now, 0.1, "sawtooth", 0.09);
        tone(659.25, now + 0.08, 0.14, "sawtooth", 0.09);
      } else if (kind === "coin_steal") {
        tone(880, now, 0.08, "sine", 0.14);
        tone(1318.5, now + 0.07, 0.18, "sine", 0.14);
      } else if (kind === "spin") {
        [440, 523, 659, 784, 880, 1046].forEach((f, idx) => {
          tone(f, now + idx * 0.055, 0.07, "sine", 0.1);
        });
      } else if (kind === "buzzer") {
        tone(220, now, 0.22, "sawtooth", 0.22);
        tone(196, now + 0.22, 0.34, "sawtooth", 0.22);
      } else if (kind === "undo") {
        tone(520, now, 0.08, "triangle", 0.11);
        tone(370, now + 0.07, 0.12, "triangle", 0.11);
      } else if (kind === "win") {
        tone(523.25, now, 0.11);
        tone(659.25, now + 0.09, 0.11);
        tone(783.99, now + 0.18, 0.16);
        tone(1046.5, now + 0.3, 0.24);
      } else if (kind === "steal") {
        tone(587.33, now, 0.09, "square", 0.07);
        tone(783.99, now + 0.09, 0.11, "square", 0.07);
        tone(987.77, now + 0.2, 0.2, "square", 0.07);
      } else if (kind === "miss") {
        tone(280, now, 0.14, "sawtooth", 0.07);
        tone(190, now + 0.12, 0.22, "sawtooth", 0.07);
      }
    } catch {}
  }

  async function apiFetch(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (token && !headers.Authorization) {
      headers.Authorization = "Bearer " + token;
    }
    const res = await fetch("/prutster/api" + path, {
      ...options,
      headers,
      cache: "no-store"
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Request failed (" + res.status + ")");
    }
    return data;
  }

  function formatSec(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ":" + String(r).padStart(2, "0");
  }

  function clearPrefetchCache(keepKey = "") {
    for (const [k, url] of prefetchedBlobs.entries()) {
      if (k !== keepKey) {
        URL.revokeObjectURL(url);
        prefetchedBlobs.delete(k);
      }
    }
    for (const [k, entry] of inflightPrefetches.entries()) {
      if (k !== keepKey) {
        try { entry.controller.abort(); } catch {}
        inflightPrefetches.delete(k);
      }
    }
  }

  function setDeckPlayingVisual(playing) {
    $("turntable-deck").classList.toggle("playing", playing);
    $("vinyl-disc").classList.toggle("spinning", playing);
    $("tonearm").classList.toggle("engaged", playing);
    $("eq-bars").classList.toggle("active", playing);
  }

  function stopBingoTimer(reset = false) {
    if (bingoTimerInterval) {
      clearInterval(bingoTimerInterval);
      bingoTimerInterval = null;
    }
    bingoTimerRunning = false;
    if (reset) bingoTimerSec = 25;
    updateBingoTimerUi();
  }

  function updateBingoTimerUi() {
    const box = $("bingo-timer-box");
    const num = $("bingo-timer-num");
    const btn = $("btn-bingo-timer");
    if (!box || !num || !btn) return;
    num.textContent = `${bingoTimerSec}s`;
    box.classList.toggle("running", bingoTimerRunning && bingoTimerSec > 5);
    box.classList.toggle("urgent", bingoTimerRunning && bingoTimerSec > 0 && bingoTimerSec <= 5);
    box.classList.toggle("expired", bingoTimerSec === 0);
    btn.textContent = bingoTimerRunning
      ? "⏸ Pause"
      : bingoTimerSec === 0
        ? "↺ Reset 25s"
        : bingoTimerSec < 25
          ? "▶ Resume"
          : "▶ Start 25s";
  }

  function startBingoTimer(forceReset = false) {
    if (forceReset) bingoTimerSec = 25;
    if (bingoTimerSec <= 0) bingoTimerSec = 25;
    if (bingoTimerInterval) clearInterval(bingoTimerInterval);
    bingoTimerRunning = true;
    updateBingoTimerUi();
    bingoTimerInterval = setInterval(() => {
      bingoTimerSec = Math.max(0, bingoTimerSec - 1);
      if (bingoTimerSec === 0) {
        clearInterval(bingoTimerInterval);
        bingoTimerInterval = null;
        bingoTimerRunning = false;
        playSfx("buzzer");
        toast("⏰ Time's up! Reveal the answer!", 2400);
      }
      updateBingoTimerUi();
    }, 1000);
  }

  function stopAudio(clear = false) {
    try { audioEl.pause(); } catch {}
    setDeckPlayingVisual(false);
    $("btn-play-pause").textContent = "▶ PLAY CLIP";
    if (clear) {
      audioEl.removeAttribute("src");
      currentAudioKey = "";
      currentBlobUrl = "";
      $("audio-scrubber").value = "0";
      $("audio-timer-label").textContent = "0:00 / " + formatSec(state?.clipSeconds || 30);
    }
  }

  function prefetchAudio(ticket) {
    if (!ticket) return Promise.resolve("");
    const key = ticket + ":1";
    if (prefetchedBlobs.has(key)) return Promise.resolve(prefetchedBlobs.get(key));
    if (inflightPrefetches.has(key)) return inflightPrefetches.get(key).promise;

    clearPrefetchCache(key);
    const controller = new AbortController();
    const url = "/prutster/api/audio/" + encodeURIComponent(ticket) + "?part=1";
    const promise = fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error("Could not load song clip from S21");
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        prefetchedBlobs.set(key, blobUrl);
        return blobUrl;
      })
      .finally(() => {
        inflightPrefetches.delete(key);
      });

    inflightPrefetches.set(key, { controller, promise });
    return promise;
  }

  async function loadAndPlayAudio(autoPlay = true) {
    const cur = state?.current;
    if (!cur?.audioTicket) return;
    const key = cur.audioTicket + ":1";

    if (currentAudioKey === key && currentBlobUrl) {
      if (autoPlay) {
        try { await audioEl.play(); } catch { toast("Tap PLAY CLIP to start"); }
      }
      return;
    }

    if (!prefetchedBlobs.has(key)) {
      $("btn-play-pause").textContent = "Loading…";
    }
    try {
      const blobUrl = await prefetchAudio(cur.audioTicket);
      if (!blobUrl) return;
      currentBlobUrl = blobUrl;
      currentAudioKey = key;
      audioEl.src = blobUrl;
      audioEl.currentTime = 0;
      if (autoPlay) {
        await audioEl.play();
      } else {
        $("btn-play-pause").textContent = "▶ PLAY CLIP";
      }
    } catch (err) {
      if (err?.name !== "AbortError") {
        $("btn-play-pause").textContent = "▶ PLAY CLIP";
        toast(err.message || "Audio playback failed");
      }
    }
  }

  audioEl.addEventListener("play", () => {
    setDeckPlayingVisual(true);
    $("btn-play-pause").textContent = "⏸ PAUSE";
    if (state?.mode === "bingo" && state?.phase === "bingo_listen" && !bingoTimerRunning && bingoTimerSec === 25) {
      startBingoTimer(false);
    }
  });

  audioEl.addEventListener("pause", () => {
    setDeckPlayingVisual(false);
    $("btn-play-pause").textContent = "▶ PLAY CLIP";
  });

  audioEl.addEventListener("ended", () => {
    setDeckPlayingVisual(false);
    $("btn-play-pause").textContent = "↺ PLAY AGAIN";
  });

  audioEl.addEventListener("timeupdate", () => {
    const dur = audioEl.duration || state?.clipSeconds || 30;
    const cur = audioEl.currentTime || 0;
    $("audio-scrubber").value = String(Math.round((cur / Math.max(1, dur)) * 1000));
    $("audio-timer-label").textContent = formatSec(cur) + " / " + formatSec(dur);
  });

  $("audio-scrubber").addEventListener("input", (e) => {
    const dur = audioEl.duration;
    if (!dur) return;
    audioEl.currentTime = (Number(e.target.value) / 1000) * dur;
  });

  // ---------- SETUP FILTER INTERSECTION HELPERS ----------
  function countEligibleFromBuckets(edition, selectedGenres, selectedDecades) {
    const buckets = healthSummary?.filterBuckets;
    if (!Array.isArray(buckets)) return null;
    const gList = (selectedGenres || []).map((g) => String(g).toLowerCase());
    const dList = (selectedDecades || []).map(String);
    let total = 0;
    for (const b of buckets) {
      if (edition === "normal" && !b.nm) continue;
      if (edition === "guilty_pleasures" && !b.gp) continue;
      if (dList.length && !dList.includes(String(b.d))) continue;
      if (gList.length && !(b.g || []).some((bg) => gList.includes(String(bg).toLowerCase()))) continue;
      total += Number(b.n || 0);
    }
    return total;
  }

  function renderFilterChips() {
    const isTwoDecades = setupConfig.mode === "two_decades";
    const activeDecades = isTwoDecades ? [] : setupConfig.decades;
    const hasBuckets = Array.isArray(healthSummary?.filterBuckets);
    const maxDeckSongs = countEligibleFromBuckets(setupConfig.edition, [], []);

    const gWrap = $("genre-chips");
    gWrap.replaceChildren();
    const allG = document.createElement("button");
    allG.type = "button";
    allG.className = "chip" + (setupConfig.genres.length === 0 ? " selected" : "");
    allG.textContent = maxDeckSongs !== null ? `All Genres (${maxDeckSongs})` : "All Genres";
    allG.addEventListener("click", () => {
      setupConfig.genres = [];
      saveSetupConfig();
      renderFilterChips();
      if (isTwoDecades) renderRoster();
    });
    gWrap.appendChild(allG);

    for (const [key, label] of GENRES) {
      const btn = document.createElement("button");
      btn.type = "button";
      const isSelected = setupConfig.genres.includes(key);
      const count = hasBuckets
        ? countEligibleFromBuckets(setupConfig.edition, [key], activeDecades)
        : (setupConfig.edition === "all" && !activeDecades.length ? (healthSummary?.genres?.[key] ?? null) : null);
      btn.className = "chip" + (isSelected ? " selected" : "") + (count === 0 ? " empty-count" : "");
      btn.textContent = count !== null ? `${label} (${count})` : label;
      btn.addEventListener("click", () => {
        const i = setupConfig.genres.indexOf(key);
        if (i >= 0) setupConfig.genres.splice(i, 1);
        else setupConfig.genres.push(key);
        saveSetupConfig();
        renderFilterChips();
        if (isTwoDecades) renderRoster();
      });
      gWrap.appendChild(btn);
    }

    $("decades-two-mode-note").hidden = !isTwoDecades;
    const dWrap = $("decade-chips");
    dWrap.replaceChildren();
    const allD = document.createElement("button");
    allD.type = "button";
    allD.disabled = isTwoDecades;
    allD.className = "chip" + (!isTwoDecades && setupConfig.decades.length === 0 ? " selected" : "");
    allD.textContent = maxDeckSongs !== null ? `All Eras (${maxDeckSongs})` : "All Eras";
    allD.addEventListener("click", () => {
      setupConfig.decades = [];
      saveSetupConfig();
      renderFilterChips();
    });
    dWrap.appendChild(allD);

    for (const [key, label] of DECADES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.disabled = isTwoDecades;
      const isSelected = !isTwoDecades && setupConfig.decades.includes(key);
      const count = hasBuckets
        ? countEligibleFromBuckets(setupConfig.edition, setupConfig.genres, [key])
        : (setupConfig.edition === "all" && !setupConfig.genres.length ? (healthSummary?.decades?.[key] ?? null) : null);
      btn.className = "chip" + (isSelected ? " selected" : "") + (count === 0 ? " empty-count" : "");
      btn.textContent = count !== null ? `${label} (${count})` : label;
      btn.addEventListener("click", () => {
        const i = setupConfig.decades.indexOf(key);
        if (i >= 0) setupConfig.decades.splice(i, 1);
        else setupConfig.decades.push(key);
        saveSetupConfig();
        renderFilterChips();
      });
      dWrap.appendChild(btn);
    }

    if (healthSummary) {
      $("edition-all-count").textContent = `${healthSummary.tracksWithYear} hits`;
      $("edition-normal-count").textContent = `${healthSummary.normalCount ?? healthSummary.tracksWithYear} hits`;
      const gp = healthSummary.guiltyPleasuresCount ?? 400;
      $("edition-guilty-count").textContent = `${gp} hits`;
    }

    const totalEligible = countEligibleFromBuckets(setupConfig.edition, setupConfig.genres, activeDecades);
    const estEl = $("pool-estimate");
    const minNeeded = setupConfig.mode === "bingo"
      ? Math.max(16, setupConfig.players.length * 2 + 8)
      : (setupConfig.mode === "coop" ? 1 : setupConfig.players.length) + setupConfig.targetCards + 4;
    const tagParts = [];
    if (setupConfig.genres.length) {
      tagParts.push(setupConfig.genres.map((g) => GENRES.find((x) => x[0] === g)?.[1] || g).join("/"));
    }
    if (!isTwoDecades && setupConfig.decades.length) {
      tagParts.push(setupConfig.decades.map((d) => DECADES.find((x) => x[0] === d)?.[1] || d).join("/"));
    }
    if (isTwoDecades) {
      tagParts.push("Per-player eras");
    }

    if (totalEligible !== null) {
      const suffix = tagParts.length ? ` · ${tagParts.join(" in ")}` : " · All Genres & Eras";
      estEl.textContent = `${totalEligible} eligible${suffix}`;
      estEl.classList.toggle("low-pool", !isTwoDecades && totalEligible < minNeeded);
    } else {
      estEl.textContent = tagParts.length ? tagParts.join(" · ") : "All Genres & Eras";
      estEl.classList.remove("low-pool");
    }

    const hasAnyFilter = setupConfig.genres.length > 0 || (!isTwoDecades && setupConfig.decades.length > 0);
    $("btn-reset-filters").hidden = !hasAnyFilter;
  }

  // ---------- SETUP ROSTER RENDERING ----------
  function renderRoster() {
    const container = $("player-roster");
    const isTwoDecades = setupConfig.mode === "two_decades";
    const hasBuckets = Array.isArray(healthSummary?.filterBuckets);
    container.classList.toggle("two-decades-roster", isTwoDecades);
    container.replaceChildren();

    setupConfig.players.forEach((p, idx) => {
      const card = document.createElement("div");
      card.className = "player-setup-card" + (isTwoDecades && !isAdjacentDecadePair(p.decades) ? " needs-era" : "");
      card.style.borderColor = p.color;

      const row = document.createElement("div");
      row.className = "player-edit-row";

      const avBtn = document.createElement("button");
      avBtn.type = "button";
      avBtn.className = "avatar-pick-btn";
      avBtn.title = "Change avatar";
      avBtn.appendChild(makeSvgAvatar(p.avatar, p.color, 24));
      avBtn.addEventListener("click", () => {
        p.avatar = (p.avatar + 1) % AVATAR_PATHS.length;
        saveSetupConfig();
        renderRoster();
      });

      const input = document.createElement("input");
      input.type = "text";
      input.maxLength = 20;
      input.className = "player-name-input";
      input.value = p.name;
      input.placeholder = "Player " + (idx + 1);
      input.addEventListener("input", () => {
        p.name = input.value;
        saveSetupConfig();
      });

      const colorBtn = document.createElement("button");
      colorBtn.type = "button";
      colorBtn.className = "color-dot-btn";
      colorBtn.title = "Pick player color";
      colorBtn.style.backgroundColor = p.color;
      colorBtn.addEventListener("click", () => {
        openColorPickerIdx = openColorPickerIdx === idx ? null : idx;
        renderRoster();
      });

      row.append(avBtn, input, colorBtn);

      if (setupConfig.players.length > 2 || (setupConfig.mode === "coop" && setupConfig.players.length > 1)) {
        const rm = document.createElement("button");
        rm.type = "button";
        rm.className = "remove-player-btn";
        rm.textContent = "×";
        rm.title = "Remove player";
        rm.addEventListener("click", () => {
          setupConfig.players.splice(idx, 1);
          if (openColorPickerIdx === idx) openColorPickerIdx = null;
          else if (openColorPickerIdx !== null && openColorPickerIdx > idx) openColorPickerIdx -= 1;
          saveSetupConfig();
          renderRoster();
          renderFilterChips();
        });
        row.appendChild(rm);
      }

      card.appendChild(row);

      if (openColorPickerIdx === idx) {
        const usedByOthers = new Set(
          setupConfig.players
            .filter((_, j) => j !== idx)
            .map((op) => String(op.color || "").toLowerCase())
        );
        const palette = document.createElement("div");
        palette.className = "color-swatch-grid";
        for (const hex of PLAYER_COLORS) {
          const sw = document.createElement("button");
          sw.type = "button";
          const isMine = String(p.color || "").toLowerCase() === hex.toLowerCase();
          const isTaken = usedByOthers.has(hex.toLowerCase());
          sw.className = "color-swatch" + (isMine ? " selected" : "") + (isTaken ? " taken" : "");
          sw.style.backgroundColor = hex;
          sw.title = isTaken ? "Used by another player" : hex;
          sw.addEventListener("click", () => {
            p.color = hex;
            openColorPickerIdx = null;
            saveSetupConfig();
            renderRoster();
          });
          palette.appendChild(sw);
        }
        card.appendChild(palette);
      }

      if (isTwoDecades) {
        const eraWrap = document.createElement("div");
        eraWrap.className = "player-era-picker";

        const eraHead = document.createElement("div");
        eraHead.className = "player-era-head";
        const validPair = isAdjacentDecadePair(p.decades);
        if (validPair) {
          const pairCount = hasBuckets
            ? countEligibleFromBuckets(setupConfig.edition, setupConfig.genres, p.decades)
            : null;
          eraHead.textContent = pairCount !== null
            ? `✓ ${formatDecadePairLabel(p.decades)} · ${pairCount} songs`
            : `✓ ${formatDecadePairLabel(p.decades)}`;
          eraHead.classList.add("ready");
        } else {
          eraHead.textContent = "Pick 2 adjacent decades:";
        }
        eraWrap.appendChild(eraHead);

        const pairGrid = document.createElement("div");
        pairGrid.className = "player-era-grid";
        for (const [d0, d1, label] of ADJACENT_DECADE_PAIRS) {
          const btn = document.createElement("button");
          btn.type = "button";
          const selected = Array.isArray(p.decades) && p.decades.includes(d0) && p.decades.includes(d1);
          const cnt = hasBuckets
            ? countEligibleFromBuckets(setupConfig.edition, setupConfig.genres, [d0, d1])
            : null;
          btn.className = "era-pair-btn" + (selected ? " selected" : "") + (cnt === 0 ? " empty-count" : "");
          const lblSpan = document.createElement("span");
          lblSpan.className = "era-pair-label";
          lblSpan.textContent = label;
          const cntSpan = document.createElement("span");
          cntSpan.className = "era-pair-count";
          cntSpan.textContent = cnt !== null ? `${cnt} songs` : "—";
          btn.append(lblSpan, cntSpan);
          btn.addEventListener("click", () => {
            p.decades = [d0, d1];
            saveSetupConfig();
            renderRoster();
          });
          pairGrid.appendChild(btn);
        }
        eraWrap.appendChild(pairGrid);
        card.appendChild(eraWrap);
      }

      container.appendChild(card);
    });

    $("btn-add-player").disabled = setupConfig.players.length >= 8;
  }

  function syncSetupButtons() {
    const isGuilty = setupConfig.edition === "guilty_pleasures";
    const isBingo = setupConfig.mode === "bingo";
    document.body.classList.toggle("edition-guilty", isGuilty);
    document.querySelectorAll("#edition-selector .edition-box").forEach((el) => {
      el.classList.toggle("selected", el.dataset.edition === setupConfig.edition);
    });
    document.querySelectorAll("#mode-selector .mode-card").forEach((el) => {
      el.classList.toggle("selected", el.dataset.mode === setupConfig.mode);
    });
    $("target-config-block").hidden = isBingo;
    $("token-config-block").hidden = isBingo;
    $("bingo-side-block").hidden = !isBingo;
    document.querySelectorAll("#bingo-side-pills .chip").forEach((el) => {
      el.classList.toggle("selected", el.dataset.side === setupConfig.bingoSide);
    });
    document.querySelectorAll("#target-pills .chip").forEach((el) => {
      el.classList.toggle("selected", Number(el.dataset.target) === setupConfig.targetCards);
    });
    document.querySelectorAll("#token-pills .chip").forEach((el) => {
      el.classList.toggle("selected", Number(el.dataset.tokens) === setupConfig.startingTokens);
    });
    document.querySelectorAll("#clip-pills .chip").forEach((el) => {
      el.classList.toggle("selected", Number(el.dataset.clip) === setupConfig.clipSeconds);
    });
  }

  async function checkS21Health() {
    const pill = $("s21-status-pill");
    const text = $("s21-status-text");
    pill.className = "s21-pill s21-checking";
    text.textContent = "Connecting S21…";
    $("btn-retry-s21").hidden = true;
    try {
      const h = await apiFetch("/health");
      if (h.online) {
        healthSummary = h;
        pill.className = "s21-pill online";
        text.textContent = `S21 ONLINE · ${h.tracksWithYear} hits`;
        renderFilterChips();
        if (setupConfig.mode === "two_decades") renderRoster();
      } else {
        pill.className = "s21-pill offline";
        text.textContent = "S21 offline";
        $("btn-retry-s21").hidden = false;
      }
    } catch {
      pill.className = "s21-pill offline";
      text.textContent = "S21 unreachable";
      $("btn-retry-s21").hidden = false;
    }
  }

  // ---------- GAME ACTIONS ----------
  async function sendAction(op, payload = {}) {
    if (busy || !token) return false;
    busy = true;
    $("view-game").classList.add("is-busy");
    try {
      const res = await apiFetch("/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op, ...payload })
      });
      state = res.state;
      renderApp();
      return true;
    } catch (err) {
      toast(err.message || "Action failed");
      return false;
    } finally {
      busy = false;
      $("view-game").classList.remove("is-busy");
    }
  }

  async function performUndo() {
    if (!state?.undoAvailable || busy) return;
    const prevTicket = state?.current?.audioTicket || "";
    const prevLabel = state.undoLabel || "last action";
    armedChallengerId = null;
    bingoEraseMode = false;
    const ok = await sendAction("undo");
    if (ok) {
      playSfx("undo");
      if ((state?.current?.audioTicket || "") !== prevTicket) {
        stopAudio(true);
      }
      toast("Reversed: " + prevLabel, 2400);
    }
  }

  async function requestWakeLock() {
    try {
      if ("wakeLock" in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request("screen");
        wakeLock.addEventListener("release", () => { wakeLock = null; });
      }
    } catch {}
  }

  async function startNewGame(overrideConfig = null) {
    if (busy) return;
    const cfg = overrideConfig || setupConfig;
    if (cfg.mode === "two_decades") {
      const missing = cfg.players.find((p) => !isAdjacentDecadePair(p.decades));
      if (missing) {
        toast(`Pick 2 adjacent decades for ${missing.name || "every player"}!`);
        renderRoster();
        return;
      }
    }
    const cleanedPlayers = cfg.players.map((p, i) => ({
      name: (p.name || "").trim() || "Player " + (i + 1),
      color: p.color,
      avatar: p.avatar,
      decades: cfg.mode === "two_decades" ? [...p.decades].sort() : []
    }));
    busy = true;
    $("btn-start-game").textContent = "DEALING CARDS…";
    try {
      const res = await apiFetch("/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          edition: cfg.edition || "all",
          mode: cfg.mode,
          bingoSide: cfg.bingoSide || "a",
          targetCards: cfg.targetCards,
          startingTokens: cfg.startingTokens,
          clipSeconds: snapClipSeconds(cfg.clipSeconds),
          genres: cfg.genres,
          decades: cfg.mode === "two_decades" ? [] : cfg.decades,
          players: cleanedPlayers
        })
      });
      token = res.token;
      state = res.state;
      armedChallengerId = null;
      bingoEraseMode = false;
      openColorPickerIdx = null;
      stopBingoTimer(true);
      clearPrefetchCache();
      localStorage.setItem(STORE_KEY, JSON.stringify({ token, savedAt: Date.now() }));
      stopAudio(true);
      requestWakeLock();
      renderApp();
    } catch (err) {
      toast(err.message || "Could not start game");
    } finally {
      busy = false;
      $("btn-start-game").textContent = "START GAME";
    }
  }

  // ---------- GAME TABLE RENDERING ----------
  function buildTimelineCard(card, isMystery = false) {
    const el = document.createElement("div");
    const decade = Math.floor((Number(card.year) || 2000) / 10) * 10;
    el.className = "hit-card era-" + decade + (isMystery ? " mystery-placed" : "");

    const era = document.createElement("div");
    era.className = "hit-card-era";
    era.textContent = isMystery ? "YOUR PICK" : `${decade}s`;
    el.appendChild(era);

    if (!isMystery && card.cover) {
      const img = document.createElement("img");
      img.className = "hit-card-thumb";
      img.src = card.cover;
      img.alt = card.title || "Album Art";
      img.loading = "lazy";
      img.onerror = () => {
        if (img.dataset.fallback) return;
        img.dataset.fallback = "1";
        img.src = "./assets/prutster-vinyl-label.jpg";
      };
      el.appendChild(img);
    }

    const yr = document.createElement("div");
    yr.className = "hit-card-year";
    yr.textContent = isMystery ? "?" : String(card.year);

    const title = document.createElement("div");
    title.className = "hit-card-title";
    title.textContent = isMystery ? "Mystery Vinyl" : card.title;

    const artist = document.createElement("div");
    artist.className = "hit-card-artist";
    artist.textContent = isMystery ? "Locked in" : card.artist;

    el.append(yr, title, artist);
    return el;
  }

  function buildFlippedRowCard(rev, res) {
    const el = document.createElement("div");
    const isCorrect = res.outcome === "active_win";
    el.className = "hit-card flipped-card " + (isCorrect ? "flipped-correct" : "flipped-wrong");

    const badge = document.createElement("div");
    badge.className = "flipped-status-badge";
    badge.textContent = isCorrect ? "✓ CORRECT" : "✗ MISSED";

    const artWrap = document.createElement("div");
    artWrap.className = "hit-card-art-wrap";
    const img = document.createElement("img");
    img.className = "hit-card-art";
    img.src = rev.cover || "./assets/prutster-vinyl-label.jpg";
    img.alt = rev.title || "Revealed Record";
    img.onerror = () => {
      if (img.dataset.fallback) return;
      img.dataset.fallback = "1";
      img.src = "./assets/prutster-vinyl-label.jpg";
    };
    artWrap.appendChild(img);

    const yr = document.createElement("div");
    yr.className = "hit-card-year";
    yr.textContent = String(rev.year);

    const title = document.createElement("div");
    title.className = "hit-card-title";
    title.textContent = rev.title;

    const artist = document.createElement("div");
    artist.className = "hit-card-artist";
    artist.textContent = rev.artist;

    el.append(badge, artWrap, yr, title, artist);
    return el;
  }

  function buildBingoBoardCard(player, interactiveMode, activeColor, eraseMode) {
    const card = document.createElement("div");
    const hasBingo = Array.isArray(player.bingoLines) && player.bingoLines.length > 0;
    const isTied = Array.isArray(state?.bingoTiebreakIds) && state.bingoTiebreakIds.includes(player.id);
    card.className = "bingo-player-card" + (hasBingo ? " has-bingo" : "");
    card.style.borderColor = player.color;

    const head = document.createElement("div");
    head.className = "bingo-card-head";
    head.appendChild(makeSvgAvatar(player.avatar, player.color, 22));

    const name = document.createElement("span");
    name.className = "bingo-card-player-name";
    name.textContent = player.name;
    head.appendChild(name);

    const marks = (player.bingoBoard || []).flat().filter((c) => c.marked).length;
    const badge = document.createElement("span");
    badge.className = "bingo-card-badge" + (hasBingo ? " winner" : "");
    badge.textContent = hasBingo ? (isTied ? "⚡ TIED" : "🎉 BINGO!") : `✕ ${marks}`;
    head.appendChild(badge);
    card.appendChild(head);

    const winCoords = new Set();
    for (const line of player.bingoLines || []) {
      for (const [r, c] of line) {
        winCoords.add(`${r}:${c}`);
      }
    }
    const markedThisRound = state?.current?.markedThisRound?.[player.id] || null;

    const grid = document.createElement("div");
    grid.className = "bingo-grid";
    for (const row of player.bingoBoard || []) {
      for (const cell of row) {
        const isWinCell = winCoords.has(`${cell.r}:${cell.c}`);
        const isThisRound = Boolean(markedThisRound && markedThisRound[0] === cell.r && markedThisRound[1] === cell.c);
        const canMark = interactiveMode === "mark" && !eraseMode && cell.color === activeColor && (!cell.marked || isThisRound);
        const canErase = interactiveMode === "mark" && eraseMode && cell.marked;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "bingo-cell bingo-c-" + cell.color +
          (cell.marked ? " marked" : "") +
          (isWinCell ? " win-cell" : "") +
          (isThisRound ? " just-marked" : "") +
          (canMark ? " target-cell" : "") +
          (canErase ? " erase-target" : "");
        btn.disabled = !(canMark || canErase);
        btn.textContent = cell.marked ? "✕" : "";

        if (canMark) {
          btn.title = isThisRound ? "Tap to unmark" : `Mark ${cell.color} for ${player.name}`;
          btn.addEventListener("click", () => {
            sendAction("bingo_mark", { playerId: player.id, row: cell.r, col: cell.c });
          });
        } else if (canErase) {
          btn.title = `Erase ${player.name}'s mark`;
          btn.addEventListener("click", async () => {
            const ok = await sendAction("bingo_erase", { targetPlayerId: player.id, row: cell.r, col: cell.c });
            if (ok) bingoEraseMode = false;
          });
        }
        grid.appendChild(btn);
      }
    }
    card.appendChild(grid);
    return card;
  }

  function renderScoreboard() {
    const strip = $("scoreboard-strip");
    strip.replaceChildren();
    state.players.forEach((p, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const isActive = idx === state.activePlayerIndex;
      btn.className = "score-pill" + (isActive ? " active" : "");
      if (isActive) btn.style.borderColor = p.color;

      btn.appendChild(makeSvgAvatar(p.avatar, p.color, 20));
      const meta = document.createElement("div");
      meta.className = "score-pill-meta";

      const name = document.createElement("span");
      name.textContent = p.name;

      const cards = document.createElement("span");
      cards.className = "score-cards-count";
      if (state.mode === "bingo") {
        const marks = (p.bingoBoard || []).flat().filter((c) => c.marked).length;
        const lines = (p.bingoLines || []).length;
        cards.textContent = lines > 0 ? `🎉${marks}` : `✕${marks}`;
        meta.append(name, cards);
      } else {
        const count = state.mode === "coop" ? state.players[0].timeline.length : p.timeline.length;
        cards.textContent = `${count}/${state.targetCards}`;

        const toks = document.createElement("span");
        toks.className = "score-tok-count";
        toks.textContent = `🪙${state.mode === "coop" ? state.sharedTokens : p.tokens}`;

        meta.append(name, cards, toks);
        if (state.mode === "two_decades" && Array.isArray(p.decades) && p.decades.length === 2) {
          const era = document.createElement("span");
          era.className = "score-era-tag";
          era.textContent = formatDecadePairLabel(p.decades);
          meta.appendChild(era);
        }
      }
      btn.appendChild(meta);
      btn.addEventListener("click", () => openPeekModal(p));
      strip.appendChild(btn);
    });
  }

  function renderBingoStage() {
    const s = state;
    const cur = s.current;
    const activePlayer = s.players[s.activePlayerIndex];
    const side = s.bingoSide || "a";
    const isSpin = s.phase === "bingo_spin";
    const isListen = s.phase === "bingo_listen";
    const isReveal = s.phase === "bingo_reveal";

    $("bingo-round-title").textContent = `🪩 Hitster Bingo · Round ${s.round}`;
    $("bingo-side-badge").textContent = side === "b" ? "SIDE B · EXPERT" : "SIDE A · CLASSIC";
    const tieIds = s.bingoTiebreakIds || [];
    $("bingo-tie-badge").hidden = tieIds.length === 0;

    syncUndoButton("btn-undo-bingo", "undo-label-bingo");

    $("bingo-spin-box").hidden = !isSpin;
    $("bingo-listen-box").hidden = !isListen;
    $("bingo-reveal-box").hidden = !isReveal;

    if (isSpin) {
      $("bingo-spinner-prompt").textContent = tieIds.length
        ? `⚡ Sudden-Death Tie-Breaker! ${activePlayer.name} spins!`
        : `${activePlayer.name}'s turn to spin the Disco Ball!`;
      const leg = $("bingo-legend-row");
      leg.replaceChildren();
      for (const [col, label] of BINGO_SIDE_META[side] || BINGO_SIDE_META.a) {
        const pill = document.createElement("span");
        pill.className = "bingo-legend-pill bingo-c-" + col;
        pill.textContent = label;
        leg.appendChild(pill);
      }
    }

    if (isListen && cur.bingoCategory) {
      const cat = cur.bingoCategory;
      const banner = $("bingo-cat-banner");
      banner.className = "bingo-cat-banner bingo-border-" + cat.color;
      const cpill = $("bingo-cat-color-pill");
      cpill.className = "bingo-cat-color-pill bingo-c-" + cat.color;
      cpill.textContent = cat.color.toUpperCase();
      $("bingo-cat-name").textContent = cat.name;
      $("bingo-cat-prompt").textContent = cat.prompt;

      if (bingoTimerTicket !== cur.audioTicket) {
        bingoTimerTicket = cur.audioTicket || "";
        stopBingoTimer(true);
      } else {
        updateBingoTimerUi();
      }

      const lBoards = $("bingo-listen-boards");
      lBoards.replaceChildren();
      s.players.forEach((p) => {
        lBoards.appendChild(buildBingoBoardCard(p, "view", cat.color, false));
      });
    }

    if (isReveal && cur.reveal) {
      stopBingoTimer(false);
      const rev = cur.reveal;
      const cat = cur.bingoCategory || {};
      const pills = $("bingo-answer-pills");
      pills.replaceChildren();
      const infoPills = [
        [`${rev.year}`, "gold"],
        [rev.decade, "cyan"],
        [rev.before2000 ? "Before 2000" : "2000 or Later", "pink"],
        [`${rev.title} — ${rev.artist}`, "neutral"]
      ];
      for (const [txt, cls] of infoPills) {
        const sp = document.createElement("span");
        sp.className = "bingo-ans-pill " + cls;
        sp.textContent = txt;
        pills.appendChild(sp);
      }

      $("bingo-mark-hint").textContent = bingoEraseMode
        ? "🎯 Tap any marked ✕ on an opponent's board to erase it!"
        : `Tap a glowing ${(cat.color || "").toUpperCase()} square on every player who answered right!`;

      const eraseBar = $("bingo-erase-bar");
      eraseBar.hidden = !cat.exactBonus;
      if (cat.exactBonus) {
        const eBtn = $("btn-bingo-erase-mode");
        eBtn.classList.toggle("active", bingoEraseMode);
        eBtn.textContent = bingoEraseMode
          ? "✕ Cancel Erase Mode (return to marking)"
          : "🎯 EXACT YEAR BONUS: Erase 1 Opponent's ✕";
      }

      const rBoards = $("bingo-reveal-boards");
      rBoards.replaceChildren();
      s.players.forEach((p) => {
        rBoards.appendChild(buildBingoBoardCard(p, "mark", cat.color, bingoEraseMode));
      });

      const winners = s.players.filter((p) => (p.bingoLines || []).length > 0);
      const nextBtn = $("btn-bingo-next");
      if (winners.length === 1) {
        nextBtn.textContent = `CROWN ${winners[0].name.toUpperCase()} BINGO 🏆`;
      } else if (winners.length > 1) {
        nextBtn.textContent = "SUDDEN DEATH TIE-BREAKER ⚡";
      } else {
        nextBtn.textContent = "NEXT ROUND →";
      }
    }
  }

  function renderTimeline() {
    const s = state;
    const cur = s.current;
    const activePlayer = s.players[s.activePlayerIndex];
    const timeline = s.mode === "coop" ? s.players[0].timeline : activePlayer.timeline;
    const track = $("timeline-track");
    track.replaceChildren();

    $("timeline-owner-title").textContent = s.mode === "coop"
      ? `Team · ${timeline.length}/${s.targetCards}`
      : `${activePlayer.name} · ${timeline.length}/${s.targetCards}`;

    const eraTag = $("timeline-era-badge");
    if (s.mode === "two_decades" && Array.isArray(activePlayer.decades) && activePlayer.decades.length === 2) {
      eraTag.textContent = formatDecadePairLabel(activePlayer.decades);
      eraTag.hidden = false;
    } else {
      eraTag.hidden = true;
    }

    const canActivePick = s.phase === "listening";
    const inChallenge = s.phase === "challenge";
    const isRevealed = s.phase === "revealed";
    const rev = isRevealed ? cur.reveal : null;
    const res = rev?.resolution || null;

    if (canActivePick) {
      $("phase-pill").textContent = "Tap a gap";
    } else if (inChallenge) {
      if (armedChallengerId) {
        const ap = s.players.find((p) => p.id === armedChallengerId);
        $("phase-pill").textContent = `⚡ ${ap?.name || "Steal"}: Tap a glowing gap!`;
      } else {
        $("phase-pill").textContent = "Steal or Reveal!";
      }
    } else if (isRevealed && res) {
      $("phase-pill").textContent = res.outcome === "active_win"
        ? "Correct spot!"
        : res.outcome === "stolen"
          ? `⚡ Stolen by ${res.winnerName}!`
          : "Wrong spot";
    }

    const slotLabel = (idx) => {
      if (timeline.length === 0) return "Place Here";
      if (idx === 0) return "Before\n" + timeline[0].year;
      if (idx === timeline.length) return "After\n" + timeline[timeline.length - 1].year;
      return timeline[idx - 1].year + " – " + timeline[idx].year;
    };

    const armedPlayer = armedChallengerId ? s.players.find((p) => p.id === armedChallengerId) : null;
    const winningSteal = isRevealed && res?.outcome === "stolen"
      ? (res.challengeResults || []).find((c) => c.won)
      : null;

    let scrollFocusEl = null;
    let cardCount = 0;
    let slotCount = 0;

    for (let i = 0; i <= timeline.length; i++) {
      const challengeOnSlot = cur.challenges.find((c) => c.slotIndex === i);
      const isPlacedHere = cur.placedSlot === i && !isRevealed;
      const isRevealedHere = isRevealed && cur.placedSlot === i && rev && res;
      const isWinningStealSlot = Boolean(winningSteal && winningSteal.slotIndex === i);

      if (isRevealedHere) {
        const flippedEl = buildFlippedRowCard(rev, res);
        track.appendChild(flippedEl);
        cardCount += 1;
        scrollFocusEl = flippedEl;
      } else if (isPlacedHere) {
        const mysteryCard = buildTimelineCard({ year: 2000 }, true);
        mysteryCard.style.borderColor = activePlayer.color;
        if (s.mode === "expert" && cur.exactYear) {
          mysteryCard.querySelector(".hit-card-year").textContent = String(cur.exactYear);
        }
        track.appendChild(mysteryCard);
        cardCount += 1;
        scrollFocusEl = mysteryCard;
      } else if (isWinningStealSlot) {
        const winSlot = document.createElement("div");
        winSlot.className = "slot-btn steal-winner-slot";
        const icon = document.createElement("span");
        icon.className = "slot-plus";
        icon.textContent = "⚡";
        const txt = document.createElement("span");
        txt.textContent = `STOLEN\n${winningSteal.playerName}`;
        winSlot.append(icon, txt);
        track.appendChild(winSlot);
        slotCount += 1;
      } else if (canActivePick || (inChallenge && (armedChallengerId || challengeOnSlot))) {
        const slotBtn = document.createElement("button");
        slotBtn.type = "button";
        slotBtn.className = "slot-btn" +
          (armedChallengerId ? " challenge-target" : "") +
          (challengeOnSlot ? " claimed-slot" : "");

        const icon = document.createElement("span");
        icon.className = "slot-plus";
        icon.textContent = armedChallengerId ? "⚡" : "+";

        const txt = document.createElement("span");
        txt.textContent = slotLabel(i);
        slotBtn.append(icon, txt);

        if (armedPlayer) {
          const targetBadge = document.createElement("span");
          targetBadge.className = "steal-target-pill";
          targetBadge.style.borderColor = armedPlayer.color;
          targetBadge.textContent = `STEAL: ${armedPlayer.name}`;
          slotBtn.appendChild(targetBadge);
        }

        if (challengeOnSlot) {
          const cp = s.players.find((p) => p.id === challengeOnSlot.playerId);
          const badge = document.createElement("span");
          badge.className = "steal-badge";
          badge.style.backgroundColor = cp?.color || "#ff3b5c";
          badge.textContent = "⚡ " + (cp?.name || "Steal");
          slotBtn.appendChild(badge);
        }

        slotBtn.addEventListener("click", async () => {
          if (canActivePick) {
            const payload = { slotIndex: i };
            if (s.mode === "expert") {
              const yr = parseInt($("expert-year-input").value, 10);
              if (!Number.isFinite(yr) || yr < 1940 || yr > 2029) {
                toast("Pick exact year (1940–2029)");
                return;
              }
              payload.exactYear = yr;
            }
            playSfx("lock");
            await sendAction("place", payload);
          } else if (inChallenge && armedChallengerId) {
            const pid = armedChallengerId;
            armedChallengerId = null;
            playSfx("challenge");
            await sendAction("challenge", { playerId: pid, slotIndex: i });
          }
        });
        track.appendChild(slotBtn);
        slotCount += 1;
      }

      if (i < timeline.length) {
        track.appendChild(buildTimelineCard(timeline[i], false));
        cardCount += 1;
      }
    }

    lastTimelineCounts = { cardCount, slotCount };
    applyTimelineDensity(track, cardCount, slotCount);

    if (scrollFocusEl) {
      requestAnimationFrame(() => {
        try {
          scrollFocusEl.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
        } catch {}
      });
    }
  }

  function applyTimelineDensity(track, cardCount, slotCount) {
    const scroller = $("timeline-scroller");
    const availW = (scroller && scroller.clientWidth) ? scroller.clientWidth : 760;
    const total = cardCount + slotCount;
    const est = cardCount * 168 + slotCount * 106 + Math.max(0, total - 1) * 10;
    let density = "density-normal";
    if (est > availW - 24) {
      if (total <= 10) density = "density-compact";
      else if (total <= 16) density = "density-dense";
      else density = "density-ultra";
    }
    track.className = "timeline-track " + density;
  }

  function syncUndoButton(btnId, labelId) {
    const btn = $(btnId);
    const lbl = $(labelId);
    if (!btn || !lbl) return;
    const avail = Boolean(state?.undoAvailable);
    btn.disabled = !avail;
    lbl.textContent = avail ? (state.undoLabel || "Undo last step") : "Nothing to undo yet";
  }

  function renderDocks() {
    const s = state;
    const cur = s.current;
    const activePlayer = s.players[s.activePlayerIndex];
    const myTokens = s.mode === "coop" ? s.sharedTokens : activePlayer.tokens;
    const isListening = s.phase === "listening";
    const inChallenge = s.phase === "challenge";
    const isRevealed = s.phase === "revealed";
    const coop = s.mode === "coop";

    $("listening-dock").hidden = !isListening;
    $("challenge-dock").hidden = !inChallenge;
    $("reveal-dock").hidden = !isRevealed;

    if (isListening) {
      $("btn-skip-song").disabled = myTokens < 1;
      $("btn-buy-card").disabled = myTokens < 3;
      syncUndoButton("btn-undo-listen", "undo-label-listen");
    }

    if (inChallenge) {
      $("btn-skip-challenge").disabled = myTokens < 1;
      syncUndoButton("btn-undo-challenge", "undo-label-challenge");

      const opps = s.players.filter((_, idx) => idx !== s.activePlayerIndex);
      const canAnySteal = !coop && (opps.some((p) => p.tokens >= 1) || cur.challenges.length > 0);
      const stealPanel = $("steal-panel");
      stealPanel.hidden = coop || !canAnySteal;

      if (!stealPanel.hidden) {
        const head = $("steal-panel-head");
        const sub = $("steal-panel-sub");
        stealPanel.classList.toggle("is-armed", Boolean(armedChallengerId));
        if (armedChallengerId) {
          const ap = s.players.find((p) => p.id === armedChallengerId);
          head.textContent = `⚡ ${ap?.name || "PLAYER"} STEALING (−1 🪙)`;
          sub.textContent = "Now tap any glowing gap on the timeline above!";
        } else if (cur.challenges.length > 0) {
          head.textContent = `⚡ ${cur.challenges.length} STEAL${cur.challenges.length > 1 ? "S" : ""} LOCKED IN`;
          sub.textContent = "Tap another player to add a steal, or tap a placed player to cancel.";
        } else {
          head.textContent = "⚡ STEAL THIS CARD? (−1 🪙)";
          sub.textContent = "1. Tap your player card below  →  2. Tap a glowing gap above";
        }

        const cWrap = $("challenger-buttons");
        cWrap.replaceChildren();
        opps.forEach((p) => {
          const existing = cur.challenges.find((c) => c.playerId === p.id);
          const isArmed = armedChallengerId === p.id;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "steal-player-card" + (isArmed ? " armed" : "") + (existing ? " placed" : "");
          btn.style.setProperty("--player-accent", p.color);
          btn.disabled = p.tokens < 1 && !existing;

          const av = makeSvgAvatar(p.avatar, p.color, 28);
          const info = document.createElement("div");
          info.className = "steal-player-info";
          const nm = document.createElement("div");
          nm.className = "steal-player-name";
          nm.textContent = p.name;
          const st = document.createElement("div");
          st.className = "steal-player-status";
          if (existing) st.textContent = "✓ Placed · Tap to cancel";
          else if (isArmed) st.textContent = "⚡ TAP A GAP ABOVE";
          else if (p.tokens < 1) st.textContent = "No coins left";
          else st.textContent = "Tap to steal (−1 🪙)";
          info.append(nm, st);

          const coinPill = document.createElement("span");
          coinPill.className = "steal-coin-pill";
          coinPill.textContent = existing ? "✕" : `🪙 ${p.tokens}`;

          btn.append(av, info, coinPill);
          btn.addEventListener("click", async () => {
            if (existing) {
              armedChallengerId = null;
              await sendAction("unchallenge", { playerId: p.id });
            } else {
              armedChallengerId = isArmed ? null : p.id;
              renderTimeline();
              renderDocks();
            }
          });
          cWrap.appendChild(btn);
        });
      }

      $("btn-reveal-now").textContent = cur.challenges.length > 0
        ? `REVEAL CARD · ${cur.challenges.length} STEAL${cur.challenges.length > 1 ? "S" : ""}`
        : "REVEAL CARD";
    }

    if (isRevealed && cur.reveal) {
      const rev = cur.reveal;
      const res = rev.resolution;
      const vb = $("verdict-banner");
      const vh = $("verdict-headline");
      const vs = $("verdict-sub");

      vb.className = "verdict-banner " + (res.outcome === "active_win" ? "win" : res.outcome === "stolen" ? "stolen" : "missed");
      if (res.outcome === "active_win") {
        vh.textContent = `✓ NAILED IT! ${res.winnerName} keeps ${rev.year}`;
      } else if (res.outcome === "stolen") {
        vh.textContent = `⚡ STOLEN! ${res.winnerName} wins ${rev.year}`;
      } else {
        vh.textContent = `✗ MISSED · ${rev.year}`;
      }

      const coinStealPid = rev.coinStealPlayerId || null;
      const thief = coinStealPid ? s.players.find((p) => p.id === coinStealPid) : null;
      if (thief) {
        vs.textContent = `🎤 ${thief.name} called Artist & Title and steals 1 🪙 from ${activePlayer.name}!`;
        vs.hidden = false;
      } else {
        vs.hidden = true;
      }

      const coinPanel = $("coin-steal-panel");
      if (coop) {
        coinPanel.hidden = true;
      } else {
        coinPanel.hidden = false;
        const activeCoins = activePlayer.tokens;
        $("coin-steal-sub").textContent = activeCoins > 0
          ? `Did someone else call the full Artist & Title? Tap them to steal 1 🪙 from ${activePlayer.name}!`
          : `Did someone else call the full Artist & Title? Tap them for +1 🪙! (${activePlayer.name} has 0 🪙)`;

        const csWrap = $("coin-steal-buttons");
        csWrap.replaceChildren();
        const opps = s.players.filter((_, idx) => idx !== s.activePlayerIndex);
        opps.forEach((p) => {
          const isChosen = coinStealPid === p.id;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "steal-player-card coin-steal-card" + (isChosen ? " placed" : "");
          btn.style.setProperty("--player-accent", p.color);

          const av = makeSvgAvatar(p.avatar, p.color, 28);
          const info = document.createElement("div");
          info.className = "steal-player-info";
          const nm = document.createElement("div");
          nm.className = "steal-player-name";
          nm.textContent = p.name;
          const st = document.createElement("div");
          st.className = "steal-player-status";
          st.textContent = isChosen ? "✓ Stealing 1 🪙 · Tap to undo" : "Tap to steal 1 🪙";
          info.append(nm, st);

          const coinPill = document.createElement("span");
          coinPill.className = "steal-coin-pill";
          coinPill.textContent = isChosen ? "+1 🪙" : `🪙 ${p.tokens}`;

          btn.append(av, info, coinPill);
          btn.addEventListener("click", async () => {
            const ok = await sendAction("coin_steal", { playerId: p.id });
            if (ok && !isChosen) playSfx("coin_steal");
          });
          csWrap.appendChild(btn);
        });
      }

      const bonusBtn = $("btn-bonus-toggle");
      if (s.mode === "original" || s.mode === "two_decades") {
        bonusBtn.classList.toggle("active", Boolean(rev.bonusAwarded));
        $("bonus-btn-label").textContent = rev.bonusAwarded
          ? `✓ +1 🪙 TO ${activePlayer.name.toUpperCase()}`
          : `+1 🪙 ${activePlayer.name.toUpperCase()} KNEW IT`;
      } else {
        bonusBtn.classList.toggle("active", Boolean(rev.artistTitleOk));
        $("bonus-btn-label").textContent = rev.artistTitleOk ? "✓ KNEW SONG" : "✗ MISSED SONG";
      }

      syncUndoButton("btn-undo-reveal", "undo-label-reveal");

      const nextIdx = (s.activePlayerIndex + 1) % s.players.length;
      const nextName = s.players[nextIdx].name;
      const someoneWinning = res.winnerId && (
        (s.mode === "coop" ? s.players[0].timeline.length : s.players.find((p) => p.id === res.winnerId).timeline.length) + 1 >= s.targetCards
      );
      $("btn-next-turn").textContent = someoneWinning ? "CROWN WINNER 🏆" : `NEXT → ${nextName}`;
    }
  }

  function renderGame() {
    const s = state;
    const cur = s.current;
    const activePlayer = s.players[s.activePlayerIndex];
    const isBingo = s.mode === "bingo";

    const ed = s.edition || "all";
    document.body.classList.toggle("edition-guilty", ed === "guilty_pleasures");
    $("hud-edition-badge").textContent = ed === "guilty_pleasures" ? "GUILTY" : ed === "normal" ? "NORMAL" : "ALL DECKS";
    const modeLabel = s.mode === "two_decades" ? "2 DECADES" : isBingo ? "BINGO" : s.mode.toUpperCase();
    $("hud-mode-badge").textContent = modeLabel;
    $("hud-mode-badge").hidden = s.mode === "original";

    $("turn-avatar").replaceChildren(makeSvgAvatar(activePlayer.avatar, activePlayer.color, 26));
    $("turn-title").textContent = activePlayer.name;
    if (isBingo) {
      $("turn-meta").textContent = `🪩 R${s.round} · Side ${(s.bingoSide || "a").toUpperCase()}`;
    } else {
      const eraText = s.mode === "two_decades" && activePlayer.decades?.length === 2
        ? ` · ${formatDecadePairLabel(activePlayer.decades)}`
        : "";
      $("turn-meta").textContent = `🪙 ${s.mode === "coop" ? s.sharedTokens : activePlayer.tokens} · R${s.round}${eraText}`;
    }
    $("hud-turn-pill").style.borderColor = activePlayer.color;
    $("deck-left-pill").textContent = `${s.remainingDeck} left`;

    const isRevealed = s.phase === "revealed" || s.phase === "bingo_reveal";
    $("turntable-deck").hidden = isRevealed;
    $("reveal-card-hero").hidden = !isRevealed;
    $("expert-year-box").hidden = s.mode !== "expert" || isRevealed;

    if (isRevealed && cur.reveal) {
      const rev = cur.reveal;
      $("reveal-year-big").textContent = String(rev.year);
      $("reveal-song-title").textContent = rev.title;
      $("reveal-song-artist").textContent = rev.artist;
      if (rev.cover) {
        const covImg = $("reveal-cover-img");
        covImg.onerror = () => {
          covImg.hidden = true;
          $("reveal-era-fallback").hidden = false;
          $("reveal-era-fallback").textContent = String(Math.floor(rev.year / 10) * 10) + "s";
        };
        covImg.src = rev.cover;
        covImg.hidden = false;
        $("reveal-era-fallback").hidden = true;
      } else {
        $("reveal-cover-img").hidden = true;
        $("reveal-era-fallback").hidden = false;
        $("reveal-era-fallback").textContent = String(Math.floor(rev.year / 10) * 10) + "s";
      }
    }

    $("timeline-header").hidden = isBingo;
    $("timeline-scroller").hidden = isBingo;
    $("bingo-stage").hidden = !isBingo;

    renderScoreboard();
    if (isBingo) {
      $("listening-dock").hidden = true;
      $("challenge-dock").hidden = true;
      $("reveal-dock").hidden = true;
      renderBingoStage();
    } else {
      stopBingoTimer(true);
      renderTimeline();
      renderDocks();
    }

    const wantedKey = cur.audioTicket + ":1";
    if (!isRevealed) {
      if (currentAudioKey !== wantedKey) {
        stopAudio(true);
      }
      if (!isBingo || s.phase === "bingo_listen") {
        prefetchAudio(cur.audioTicket).catch(() => {});
      }
    }
  }

  function renderVictory() {
    stopAudio(true);
    stopBingoTimer(true);
    clearPrefetchCache();
    const s = state;
    const winner = s.players.find((p) => p.id === s.winnerId) || s.players[0];
    $("victory-winner-name").textContent = s.mode === "coop"
      ? "Team Victory!"
      : s.mode === "bingo"
        ? `🪩 BINGO! ${winner.name} Wins!`
        : `${winner.name} Wins!`;

    const tl = $("victory-timeline");
    tl.replaceChildren();

    if (s.mode === "bingo") {
      const wMarks = (winner.bingoBoard || []).flat().filter((c) => c.marked).length;
      $("victory-sub").textContent = `Completed Bingo in ${s.round} rounds · ${wMarks} squares marked`;
      tl.appendChild(buildBingoBoardCard(winner, "view", "", false));
    } else {
      $("victory-sub").textContent = `${winner.timeline.length} cards in ${s.round} rounds`;
      winner.timeline.forEach((c) => tl.appendChild(buildTimelineCard(c, false)));
    }

    const undoVic = $("btn-undo-victory");
    undoVic.hidden = !s.undoAvailable;
    if (s.undoAvailable) {
      undoVic.textContent = `↩ ${s.undoLabel || "Undo Last Turn"}`;
    }

    const st = $("victory-standings");
    st.replaceChildren();
    const sorted = s.mode === "bingo"
      ? [...s.players].sort((a, b) =>
          ((b.bingoLines || []).length - (a.bingoLines || []).length) ||
          ((b.stats?.bingoMarks || 0) - (a.stats?.bingoMarks || 0))
        )
      : [...s.players].sort((a, b) => (b.timeline.length - a.timeline.length) || (b.tokens - a.tokens));

    sorted.forEach((p, rank) => {
      const card = document.createElement("div");
      card.className = "standing-card";
      card.style.borderColor = p.color;
      const head = document.createElement("strong");
      const meta = document.createElement("div");
      meta.className = "muted-text";
      if (s.mode === "bingo") {
        const marks = (p.bingoBoard || []).flat().filter((c) => c.marked).length;
        head.textContent = `#${rank + 1} ${p.name} — ${marks} squares`;
        meta.textContent = `Bingo lines: ${(p.bingoLines || []).length}`;
      } else {
        head.textContent = `#${rank + 1} ${p.name} — ${p.timeline.length} cards`;
        const coinSt = p.stats.coinSteals ? ` · Coin Steals: ${p.stats.coinSteals}` : "";
        meta.textContent = `🪙 ${p.tokens} · Card Steals: ${p.stats.steals}${coinSt}`;
      }
      card.append(head, meta);
      st.appendChild(card);
    });

    const conf = $("confetti-layer");
    conf.replaceChildren();
    const colors = [PLAYER_COLORS[0], PLAYER_COLORS[1], PLAYER_COLORS[2], PLAYER_COLORS[3]];
    for (let i = 0; i < 32; i++) {
      const bit = document.createElement("span");
      bit.className = "confetti-piece";
      bit.style.left = Math.round(Math.random() * 100) + "%";
      bit.style.backgroundColor = colors[i % colors.length];
      bit.style.animationDuration = (2.8 + Math.random() * 2.5).toFixed(2) + "s";
      bit.style.animationDelay = (Math.random() * 1.5).toFixed(2) + "s";
      conf.appendChild(bit);
    }
  }

  function renderApp() {
    const inGame = Boolean(state && state.phase !== "finished");
    const isFinished = Boolean(state && state.phase === "finished");
    if (!inGame && !isFinished) {
      document.body.classList.toggle("edition-guilty", setupConfig.edition === "guilty_pleasures");
    }
    $("view-setup").hidden = inGame || isFinished;
    $("view-game").hidden = !inGame;
    $("view-victory").hidden = !isFinished;

    if (inGame) renderGame();
    else if (isFinished) renderVictory();
  }

  function openPeekModal(player) {
    const wrap = $("peek-cards");
    wrap.replaceChildren();
    if (state.mode === "bingo") {
      const marks = (player.bingoBoard || []).flat().filter((c) => c.marked).length;
      $("peek-title").textContent = `${player.name}'s Bingo Card`;
      $("peek-meta").textContent = `${marks} squares marked · ${(player.bingoLines || []).length} Bingo lines`;
      wrap.appendChild(buildBingoBoardCard(player, "view", "", false));
    } else {
      const timeline = state.mode === "coop" ? state.players[0].timeline : player.timeline;
      const eraStr = state.mode === "two_decades" && player.decades?.length === 2
        ? ` · ${formatDecadePairLabel(player.decades)}`
        : "";
      $("peek-title").textContent = `${player.name}'s Timeline`;
      $("peek-meta").textContent = `${timeline.length}/${state.targetCards} cards · 🪙 ${state.mode === "coop" ? state.sharedTokens : player.tokens}${eraStr}`;
      timeline.forEach((c) => wrap.appendChild(buildTimelineCard(c, false)));
    }
    $("modal-peek").showModal();
  }

  // ---------- EVENT WIRING ----------
  $("btn-add-player").addEventListener("click", () => {
    if (setupConfig.players.length >= 8) return;
    const idx = setupConfig.players.length;
    const usedColors = setupConfig.players.map((p) => p.color);
    setupConfig.players.push({
      name: "Player " + (idx + 1),
      color: pickDistinctColor(usedColors),
      avatar: idx % AVATAR_PATHS.length,
      decades: []
    });
    openColorPickerIdx = null;
    saveSetupConfig();
    renderRoster();
    renderFilterChips();
  });

  $("edition-selector").addEventListener("click", (e) => {
    const box = e.target.closest(".edition-box");
    if (!box) return;
    setupConfig.edition = box.dataset.edition || "all";
    saveSetupConfig();
    syncSetupButtons();
    renderFilterChips();
    if (setupConfig.mode === "two_decades") renderRoster();
  });

  $("mode-selector").addEventListener("click", (e) => {
    const card = e.target.closest(".mode-card");
    if (!card) return;
    setupConfig.mode = card.dataset.mode;
    saveSetupConfig();
    syncSetupButtons();
    renderRoster();
    renderFilterChips();
  });

  $("bingo-side-pills").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    setupConfig.bingoSide = chip.dataset.side === "b" ? "b" : "a";
    saveSetupConfig();
    syncSetupButtons();
  });

  $("target-pills").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    setupConfig.targetCards = Number(chip.dataset.target);
    saveSetupConfig();
    syncSetupButtons();
    renderFilterChips();
  });

  $("token-pills").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    setupConfig.startingTokens = Number(chip.dataset.tokens);
    saveSetupConfig();
    syncSetupButtons();
  });

  $("clip-pills").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    setupConfig.clipSeconds = snapClipSeconds(chip.dataset.clip);
    saveSetupConfig();
    syncSetupButtons();
  });

  $("btn-reset-filters").addEventListener("click", () => {
    setupConfig.genres = [];
    if (setupConfig.mode !== "two_decades") setupConfig.decades = [];
    saveSetupConfig();
    renderFilterChips();
    if (setupConfig.mode === "two_decades") renderRoster();
  });

  $("btn-retry-s21").addEventListener("click", checkS21Health);
  $("btn-start-game").addEventListener("click", () => startNewGame());

  $("btn-play-pause").addEventListener("click", async () => {
    const cur = state?.current;
    if (!cur?.audioTicket) return;
    if (state?.mode === "bingo" && state?.phase === "bingo_spin") {
      toast("Spin the Disco Ball first to reveal the category!");
      return;
    }
    const key = cur.audioTicket + ":1";
    if (currentAudioKey === key && currentBlobUrl) {
      if (audioEl.paused) {
        try { await audioEl.play(); } catch { toast("Tap PLAY CLIP again"); }
      } else {
        audioEl.pause();
      }
      return;
    }
    await loadAndPlayAudio(true);
  });

  $("btn-replay").addEventListener("click", async () => {
    const cur = state?.current;
    if (!cur?.audioTicket) return;
    if (state?.mode === "bingo" && state?.phase === "bingo_spin") {
      toast("Spin the Disco Ball first!");
      return;
    }
    const key = cur.audioTicket + ":1";
    if (currentAudioKey === key && currentBlobUrl) {
      audioEl.currentTime = 0;
      try { await audioEl.play(); } catch {}
    } else {
      await loadAndPlayAudio(true);
    }
  });

  // Standard timeline controls
  $("btn-skip-song").addEventListener("click", async () => {
    stopAudio(true);
    armedChallengerId = null;
    await sendAction("skip");
  });

  $("btn-skip-challenge").addEventListener("click", async () => {
    stopAudio(true);
    armedChallengerId = null;
    await sendAction("skip");
  });

  $("btn-buy-card").addEventListener("click", async () => {
    await sendAction("buy_card");
  });

  $("btn-undo-listen").addEventListener("click", performUndo);
  $("btn-undo-challenge").addEventListener("click", performUndo);
  $("btn-undo-reveal").addEventListener("click", performUndo);
  $("btn-undo-victory").addEventListener("click", performUndo);
  $("btn-undo-bingo").addEventListener("click", performUndo);

  $("btn-reveal-now").addEventListener("click", async () => {
    armedChallengerId = null;
    const ok = await sendAction("reveal");
    if (!ok) return;
    const out = state?.current?.reveal?.resolution?.outcome;
    if (out === "active_win") playSfx("win");
    else if (out === "stolen") playSfx("steal");
    else playSfx("miss");
  });

  $("btn-bonus-toggle").addEventListener("click", () => sendAction("bonus_token"));

  $("btn-next-turn").addEventListener("click", async () => {
    stopAudio(true);
    armedChallengerId = null;
    await sendAction("next_turn");
  });

  // Bingo controls
  $("btn-bingo-spin").addEventListener("click", async () => {
    if (busy) return;
    const ball = $("bingo-disco-ball");
    ball.classList.add("spinning");
    playSfx("spin");
    setTimeout(async () => {
      ball.classList.remove("spinning");
      await sendAction("bingo_spin");
    }, 360);
  });

  $("btn-bingo-timer").addEventListener("click", () => {
    if (bingoTimerRunning) {
      stopBingoTimer(false);
    } else if (bingoTimerSec === 0) {
      startBingoTimer(true);
    } else {
      startBingoTimer(false);
    }
  });

  $("btn-bingo-reveal").addEventListener("click", async () => {
    stopBingoTimer(false);
    bingoEraseMode = false;
    const ok = await sendAction("bingo_reveal");
    if (ok) playSfx("lock");
  });

  $("btn-bingo-erase-mode").addEventListener("click", () => {
    bingoEraseMode = !bingoEraseMode;
    renderBingoStage();
  });

  $("btn-bingo-next").addEventListener("click", async () => {
    stopAudio(true);
    stopBingoTimer(true);
    bingoEraseMode = false;
    const ok = await sendAction("bingo_next");
    if (ok && state?.phase === "finished") {
      playSfx("win");
    }
  });

  $("btn-year-minus").addEventListener("click", () => {
    const inp = $("expert-year-input");
    inp.value = String(Math.max(1940, (parseInt(inp.value, 10) || 1995) - 1));
  });
  $("btn-year-plus").addEventListener("click", () => {
    const inp = $("expert-year-input");
    inp.value = String(Math.min(2029, (parseInt(inp.value, 10) || 1995) + 1));
  });
  document.querySelector(".decade-jumps").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-jump]");
    if (btn) $("expert-year-input").value = btn.dataset.jump;
  });

  $("btn-sfx-toggle").addEventListener("click", () => {
    sfxEnabled = !sfxEnabled;
    $("btn-sfx-toggle").textContent = sfxEnabled ? "🔊" : "🔇";
  });

  $("btn-fullscreen").addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {}
  });

  $("btn-rules-open").addEventListener("click", () => $("modal-rules").showModal());
  $("btn-rules-hud").addEventListener("click", () => $("modal-rules").showModal());
  $("btn-close-rules").addEventListener("click", () => $("modal-rules").close());
  $("btn-close-peek").addEventListener("click", () => $("modal-peek").close());

  $("btn-end-game").addEventListener("click", () => {
    stopAudio(true);
    stopBingoTimer(true);
    clearPrefetchCache();
    state = null;
    token = "";
    localStorage.removeItem(STORE_KEY);
    renderApp();
    checkS21Health();
  });

  $("btn-play-again").addEventListener("click", () => {
    const samePlayers = state.players.map((p) => ({
      name: p.name,
      color: p.color,
      avatar: p.avatar,
      decades: Array.isArray(p.decades) ? [...p.decades] : []
    }));
    startNewGame({
      ...setupConfig,
      edition: state.edition || setupConfig.edition || "all",
      mode: state.mode,
      bingoSide: state.bingoSide || setupConfig.bingoSide || "a",
      targetCards: state.targetCards,
      clipSeconds: snapClipSeconds(state.clipSeconds),
      genres: state.genres,
      decades: state.decades,
      players: samePlayers
    });
  });

  $("btn-back-setup").addEventListener("click", () => {
    stopAudio(true);
    stopBingoTimer(true);
    clearPrefetchCache();
    state = null;
    token = "";
    localStorage.removeItem(STORE_KEY);
    renderApp();
    checkS21Health();
  });

  async function boot() {
    renderRoster();
    syncSetupButtons();
    renderFilterChips();
    checkS21Health();

    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (saved?.token && Date.now() - (saved.savedAt || 0) < 24 * 3600 * 1000) {
        token = saved.token;
        const data = await apiFetch("/state");
        if (data?.state) {
          $("resume-banner").hidden = false;
          $("resume-meta").textContent = `${data.state.players.length} players · Round ${data.state.round}`;
          $("btn-resume-game").onclick = () => {
            state = data.state;
            requestWakeLock();
            renderApp();
          };
          $("btn-discard-save").onclick = () => {
            token = "";
            localStorage.removeItem(STORE_KEY);
            $("resume-banner").hidden = true;
          };
        }
      }
    } catch {
      token = "";
      localStorage.removeItem(STORE_KEY);
    }
  }

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    if (!state || state.phase === "finished" || state.mode === "bingo" || !lastTimelineCounts) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      applyTimelineDensity($("timeline-track"), lastTimelineCounts.cardCount, lastTimelineCounts.slotCount);
    }, 80);
  });

  boot();
})();
