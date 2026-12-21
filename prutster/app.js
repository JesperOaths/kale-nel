"use strict";
(() => {
  const STORE_KEY = "prutster_active_session_v1";
  const SETUP_KEY = "prutster_last_setup_v1";
  const PLAYER_COLORS = ["#ff4d6d", "#ffb830", "#2de2e6", "#9b5de5", "#00f5d4", "#ff7b00", "#f15bb5", "#4cc9f0"];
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

  // 8 crisp inline SVG avatar paths (safe geometric icons, zero external assets)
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

  // Audio playback state
  const audioEl = new Audio();
  audioEl.preload = "auto";
  let currentAudioKey = "";
  let currentBlobUrl = "";
  let audioLoading = false;
  let audioContext = null;

  const setupConfig = loadSetupConfig();

  function loadSetupConfig() {
    const defaults = {
      edition: "normal",
      mode: "original",
      targetCards: 10,
      startingTokens: 2,
      clipSeconds: 35,
      genres: [],
      decades: [],
      players: [
        { name: "Player 1", color: PLAYER_COLORS[0], avatar: 0 },
        { name: "Player 2", color: PLAYER_COLORS[2], avatar: 1 }
      ]
    };
    try {
      const saved = JSON.parse(localStorage.getItem(SETUP_KEY) || "null");
      if (saved && Array.isArray(saved.players) && saved.players.length >= 2) {
        return { ...defaults, ...saved };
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

  function toast(msg, ms = 3600) {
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
      if (audioContext.state === "suspended") audioContext.resume();
      const now = audioContext.currentTime;
      const tone = (freq, start, dur, type = "triangle", gain = 0.09) => {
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
        tone(420, now, 0.09);
        tone(630, now + 0.07, 0.12);
      } else if (kind === "challenge") {
        tone(523, now, 0.1, "sawtooth", 0.07);
        tone(659, now + 0.09, 0.14, "sawtooth", 0.07);
      } else if (kind === "win") {
        tone(523, now, 0.12);
        tone(659, now + 0.1, 0.12);
        tone(784, now + 0.2, 0.18);
        tone(1046, now + 0.32, 0.28);
      } else if (kind === "steal") {
        tone(587, now, 0.1, "square", 0.06);
        tone(784, now + 0.1, 0.12, "square", 0.06);
        tone(987, now + 0.22, 0.22, "square", 0.06);
      } else if (kind === "miss") {
        tone(280, now, 0.16, "sawtooth", 0.06);
        tone(190, now + 0.14, 0.26, "sawtooth", 0.06);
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

  function releaseBlobUrl() {
    if (currentBlobUrl) {
      URL.revokeObjectURL(currentBlobUrl);
      currentBlobUrl = "";
    }
  }

  function stopAudio(clear = false) {
    try { audioEl.pause(); } catch {}
    $("vinyl-disc").classList.remove("spinning");
    $("tonearm").classList.remove("engaged");
    $("eq-bars").classList.remove("active");
    $("btn-play-pause").textContent = "▶ PLAY CLIP";
    if (clear) {
      audioEl.removeAttribute("src");
      releaseBlobUrl();
      currentAudioKey = "";
      $("audio-scrubber").value = "0";
      $("audio-timer-label").textContent = "0:00 / " + formatSec(state?.clipSeconds || 35);
    }
  }

  async function loadAndPlayAudio(autoPlay = true) {
    const cur = state?.current;
    if (!cur?.audioTicket) return;
    const key = cur.audioTicket + ":" + (cur.clipPart || 1);
    if (currentAudioKey === key && currentBlobUrl) {
      if (autoPlay) {
        try {
          await audioEl.play();
        } catch {
          toast("Tap PLAY CLIP to start audio");
        }
      }
      return;
    }
    if (audioLoading) return;
    audioLoading = true;
    $("btn-play-pause").textContent = "Loading clip…";
    try {
      const url = "/prutster/api/audio/" + encodeURIComponent(cur.audioTicket) + "?part=" + (cur.clipPart || 1);
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load song clip from S21");
      const blob = await res.blob();
      releaseBlobUrl();
      currentBlobUrl = URL.createObjectURL(blob);
      currentAudioKey = key;
      audioEl.src = currentBlobUrl;
      audioEl.currentTime = 0;
      if (autoPlay) {
        await audioEl.play();
      } else {
        $("btn-play-pause").textContent = "▶ PLAY CLIP";
      }
    } catch (err) {
      $("btn-play-pause").textContent = "▶ PLAY CLIP";
      toast(err.message || "Audio playback failed");
    } finally {
      audioLoading = false;
    }
  }

  audioEl.addEventListener("play", () => {
    $("vinyl-disc").classList.add("spinning");
    $("tonearm").classList.add("engaged");
    $("eq-bars").classList.add("active");
    $("btn-play-pause").textContent = "⏸ PAUSE";
  });

  audioEl.addEventListener("pause", () => {
    $("vinyl-disc").classList.remove("spinning");
    $("tonearm").classList.remove("engaged");
    $("eq-bars").classList.remove("active");
    $("btn-play-pause").textContent = "▶ PLAY CLIP";
  });

  audioEl.addEventListener("ended", () => {
    $("vinyl-disc").classList.remove("spinning");
    $("tonearm").classList.remove("engaged");
    $("eq-bars").classList.remove("active");
    $("btn-play-pause").textContent = "↺ PLAY AGAIN";
  });

  audioEl.addEventListener("timeupdate", () => {
    const dur = audioEl.duration || state?.clipSeconds || 35;
    const cur = audioEl.currentTime || 0;
    $("audio-scrubber").value = String(Math.round((cur / Math.max(1, dur)) * 1000));
    $("audio-timer-label").textContent = formatSec(cur) + " / " + formatSec(dur);
  });

  $("audio-scrubber").addEventListener("input", (e) => {
    const dur = audioEl.duration;
    if (!dur) return;
    audioEl.currentTime = (Number(e.target.value) / 1000) * dur;
  });

  // ---------- SETUP RENDERING ----------
  function renderRoster() {
    const container = $("player-roster");
    container.replaceChildren();
    setupConfig.players.forEach((p, idx) => {
      const row = document.createElement("div");
      row.className = "player-edit-row";
      row.style.borderColor = p.color;

      const avBtn = document.createElement("button");
      avBtn.type = "button";
      avBtn.className = "avatar-pick-btn";
      avBtn.title = "Change avatar";
      avBtn.appendChild(makeSvgAvatar(p.avatar, p.color, 22));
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
      colorBtn.title = "Change color";
      colorBtn.style.backgroundColor = p.color;
      colorBtn.addEventListener("click", () => {
        const curIdx = PLAYER_COLORS.indexOf(p.color);
        p.color = PLAYER_COLORS[(curIdx + 1) % PLAYER_COLORS.length];
        saveSetupConfig();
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
          saveSetupConfig();
          renderRoster();
        });
        row.appendChild(rm);
      }

      container.appendChild(row);
    });
    $("btn-add-player").disabled = setupConfig.players.length >= 8;
  }

  function renderFilterChips() {
    const gWrap = $("genre-chips");
    gWrap.replaceChildren();
    const allG = document.createElement("button");
    allG.type = "button";
    allG.className = "chip" + (setupConfig.genres.length === 0 ? " selected" : "");
    allG.textContent = "All Genres";
    allG.addEventListener("click", () => {
      setupConfig.genres = [];
      saveSetupConfig();
      renderFilterChips();
    });
    gWrap.appendChild(allG);

    for (const [key, label] of GENRES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip" + (setupConfig.genres.includes(key) ? " selected" : "");
      const count = healthSummary?.genres?.[key];
      btn.textContent = count ? `${label} (${count})` : label;
      btn.addEventListener("click", () => {
        const i = setupConfig.genres.indexOf(key);
        if (i >= 0) setupConfig.genres.splice(i, 1);
        else setupConfig.genres.push(key);
        saveSetupConfig();
        renderFilterChips();
      });
      gWrap.appendChild(btn);
    }

    const dWrap = $("decade-chips");
    dWrap.replaceChildren();
    const allD = document.createElement("button");
    allD.type = "button";
    allD.className = "chip" + (setupConfig.decades.length === 0 ? " selected" : "");
    allD.textContent = "All Eras";
    allD.addEventListener("click", () => {
      setupConfig.decades = [];
      saveSetupConfig();
      renderFilterChips();
    });
    dWrap.appendChild(allD);

    for (const [key, label] of DECADES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip" + (setupConfig.decades.includes(key) ? " selected" : "");
      const count = healthSummary?.decades?.[key];
      btn.textContent = count ? `${label} (${count})` : label;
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
      $("edition-normal-count").textContent = `${healthSummary.tracksWithYear} songs`;
      const gp = healthSummary.guiltyPleasuresCount ?? 200;
      const gpTotal = healthSummary.guiltyPleasuresDatabaseTotal ?? gp;
      $("edition-guilty-count").textContent = gpTotal > gp ? `${gp} playable / ${gpTotal} db` : `${gp} hits`;
      $("pool-estimate").textContent = setupConfig.edition === "guilty_pleasures"
        ? (gpTotal > gp
          ? `${gp} playable Guilty Pleasures on S21 (${gpTotal} total in Guilty Pleasures database)`
          : `${gp} curated Guilty Pleasures on S21`)
        : `${healthSummary.tracksWithYear} songs with verified years on S21`;
    }
  }

  function syncSetupButtons() {
    const isGuilty = setupConfig.edition === "guilty_pleasures";
    document.body.classList.toggle("edition-guilty", isGuilty);
    document.querySelectorAll("#edition-selector .edition-box").forEach((el) => {
      el.classList.toggle("selected", el.dataset.edition === setupConfig.edition);
    });
    document.querySelectorAll("#mode-selector .mode-card").forEach((el) => {
      el.classList.toggle("selected", el.dataset.mode === setupConfig.mode);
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
    text.textContent = "Waking S21 music library…";
    $("btn-retry-s21").hidden = true;
    try {
      const h = await apiFetch("/health");
      if (h.online) {
        healthSummary = h;
        pill.className = "s21-pill online";
        text.textContent = `S21 ONLINE · ${h.tracksWithYear} songs ready`;
        renderFilterChips();
      } else {
        pill.className = "s21-pill offline";
        text.textContent = "S21 offline — open Termux on S21 and retry";
        $("btn-retry-s21").hidden = false;
      }
    } catch {
      pill.className = "s21-pill offline";
      text.textContent = "Unable to reach S21 bridge";
      $("btn-retry-s21").hidden = false;
    }
  }

  // ---------- GAME ACTIONS ----------
  async function sendAction(op, payload = {}) {
    if (busy || !token) return;
    busy = true;
    try {
      const res = await apiFetch("/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op, ...payload })
      });
      state = res.state;
      renderApp();
    } catch (err) {
      toast(err.message || "Action failed");
    } finally {
      busy = false;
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
    const cleanedPlayers = cfg.players.map((p, i) => ({
      name: (p.name || "").trim() || "Player " + (i + 1),
      color: p.color,
      avatar: p.avatar
    }));
    busy = true;
    $("btn-start-game").textContent = "Dealing cards from S21…";
    try {
      const res = await apiFetch("/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          edition: cfg.edition || "normal",
          mode: cfg.mode,
          targetCards: cfg.targetCards,
          startingTokens: cfg.startingTokens,
          clipSeconds: cfg.clipSeconds,
          genres: cfg.genres,
          decades: cfg.decades,
          players: cleanedPlayers
        })
      });
      token = res.token;
      state = res.state;
      armedChallengerId = null;
      localStorage.setItem(STORE_KEY, JSON.stringify({ token, savedAt: Date.now() }));
      stopAudio(true);
      requestWakeLock();
      renderApp();
    } catch (err) {
      toast(err.message || "Could not start game");
    } finally {
      busy = false;
      $("btn-start-game").textContent = "START PRUTSTER PARTY";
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

    const yr = document.createElement("div");
    yr.className = "hit-card-year";
    yr.textContent = isMystery ? "?" : String(card.year);

    const title = document.createElement("div");
    title.className = "hit-card-title";
    title.textContent = isMystery ? "Mystery Vinyl" : card.title;

    const artist = document.createElement("div");
    artist.className = "hit-card-artist";
    artist.textContent = isMystery ? "Locked in" : card.artist;

    el.append(era, yr, title, artist);
    return el;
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
      const count = state.mode === "coop" ? state.players[0].timeline.length : p.timeline.length;
      cards.textContent = `${count}/${state.targetCards}`;

      const toks = document.createElement("span");
      toks.className = "score-tok-count";
      toks.textContent = `🪙${state.mode === "coop" ? state.sharedTokens : p.tokens}`;

      meta.append(name, cards, toks);
      btn.appendChild(meta);
      btn.addEventListener("click", () => openPeekModal(p));
      strip.appendChild(btn);
    });
  }

  function renderTimeline() {
    const s = state;
    const cur = s.current;
    const activePlayer = s.players[s.activePlayerIndex];
    const timeline = s.mode === "coop" ? s.players[0].timeline : activePlayer.timeline;
    const track = $("timeline-track");
    track.replaceChildren();

    $("timeline-owner-title").textContent = s.mode === "coop"
      ? `Shared Team Timeline (${timeline.length}/${s.targetCards})`
      : `${activePlayer.name}'s Timeline (${timeline.length}/${s.targetCards})`;

    const canActivePick = s.phase === "listening";
    const inChallenge = s.phase === "challenge";
    const isRevealed = s.phase === "revealed";

    if (canActivePick) {
      $("timeline-instruction").textContent = "Listen to the clip, then tap any glowing gap to place your mystery vinyl.";
    } else if (inChallenge) {
      $("timeline-instruction").textContent = armedChallengerId
        ? "Tap any open gap to drop your Prutster steal token!"
        : "Select a challenger below to steal, or tap FLIP & REVEAL CARD!";
    } else if (isRevealed) {
      $("timeline-instruction").textContent = "Compare the revealed year with the timeline placement.";
    }

    const slotLabel = (idx) => {
      if (timeline.length === 0) return "Start Here";
      if (idx === 0) return "Before\n" + timeline[0].year;
      if (idx === timeline.length) return "After\n" + timeline[timeline.length - 1].year;
      return timeline[idx - 1].year + " –\n" + timeline[idx].year;
    };

    for (let i = 0; i <= timeline.length; i++) {
      const challengeOnSlot = cur.challenges.find((c) => c.slotIndex === i);
      const isPlacedHere = cur.placedSlot === i && !isRevealed;

      if (isPlacedHere) {
        const mysteryCard = buildTimelineCard({ year: 2000 }, true);
        mysteryCard.style.borderColor = activePlayer.color;
        if (s.mode === "expert" && cur.exactYear) {
          mysteryCard.querySelector(".hit-card-year").textContent = String(cur.exactYear);
        }
        track.appendChild(mysteryCard);
      } else if (canActivePick || (inChallenge && (armedChallengerId || challengeOnSlot))) {
        const slotBtn = document.createElement("button");
        slotBtn.type = "button";
        slotBtn.className = "slot-btn" +
          (armedChallengerId ? " challenge-target" : "") +
          (challengeOnSlot ? " claimed-slot" : "");
        slotBtn.textContent = slotLabel(i);

        if (challengeOnSlot) {
          const cp = s.players.find((p) => p.id === challengeOnSlot.playerId);
          const badge = document.createElement("span");
          badge.className = "steal-badge";
          badge.style.backgroundColor = cp?.color || "#ff4d6d";
          badge.textContent = "🪙 " + (cp?.name || "Steal");
          slotBtn.appendChild(badge);
        }

        slotBtn.addEventListener("click", async () => {
          if (canActivePick) {
            const payload = { slotIndex: i };
            if (s.mode === "expert") {
              const yr = parseInt($("expert-year-input").value, 10);
              if (!Number.isFinite(yr) || yr < 1940 || yr > 2029) {
                toast("Enter an exact year between 1940 and 2029 first!");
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
      }

      if (i < timeline.length) {
        track.appendChild(buildTimelineCard(timeline[i], false));
      }
    }
  }

  function renderChallengeAndRevealDocks() {
    const s = state;
    const cur = s.current;
    const inChallenge = s.phase === "challenge";
    const isRevealed = s.phase === "revealed";

    $("challenge-dock").hidden = !inChallenge;
    $("reveal-dock").hidden = !isRevealed;

    if (inChallenge) {
      const cWrap = $("challenger-buttons");
      cWrap.replaceChildren();
      if (s.mode === "coop") {
        $("challenge-help").textContent = "No challenges in Co-op mode — flip the card when your team is ready!";
      } else {
        $("challenge-help").textContent = "Other players with ≥1 token can tap their name, then tap an open slot to try to steal!";
        s.players.forEach((p, idx) => {
          if (idx === s.activePlayerIndex) return;
          const existing = cur.challenges.find((c) => c.playerId === p.id);
          const btn = document.createElement("button");
          btn.type = "button";
          const isArmed = armedChallengerId === p.id;
          btn.className = "challenger-btn" + (isArmed ? " armed" : "") + (existing ? " placed" : "");
          btn.disabled = p.tokens < 1 && !existing;
          btn.appendChild(makeSvgAvatar(p.avatar, p.color, 18));
          const lbl = document.createElement("span");
          lbl.textContent = existing
            ? `${p.name} (Placed · Tap to cancel)`
            : `${p.name} (🪙${p.tokens})`;
          btn.appendChild(lbl);
          btn.addEventListener("click", async () => {
            if (existing) {
              armedChallengerId = null;
              await sendAction("unchallenge", { playerId: p.id });
            } else {
              armedChallengerId = isArmed ? null : p.id;
              renderTimeline();
              renderChallengeAndRevealDocks();
            }
          });
          cWrap.appendChild(btn);
        });
      }
    }

    if (isRevealed && cur.reveal) {
      const rev = cur.reveal;
      const res = rev.resolution;
      const vb = $("verdict-banner");
      const vh = $("verdict-headline");
      const vd = $("verdict-detail");
      const activePlayer = s.players[s.activePlayerIndex];

      vb.className = "verdict-banner " + (res.outcome === "active_win" ? "win" : res.outcome === "stolen" ? "stolen" : "missed");
      if (res.outcome === "active_win") {
        vh.textContent = `NAILED IT! ${res.winnerName} keeps ${rev.year}!`;
        vd.textContent = `Chronological placement is spot-on.`;
      } else if (res.outcome === "stolen") {
        vh.textContent = `PRUTSTER STEAL! ${res.winnerName} steals the card!`;
        vd.textContent = `${activePlayer.name} missed, and ${res.winnerName} nailed the timeline gap!`;
      } else {
        vh.textContent = `MISSED! ${rev.year} goes to the discard pile.`;
        vd.textContent = !res.activeYearOk
          ? `Exact year ${cur.exactYear} did not match ${rev.year}.`
          : !res.activeArtistTitleOk
            ? `Marked as missing Artist & Title.`
            : `No player placed ${rev.year} in the right gap.`;
      }

      const bonusBtn = $("btn-bonus-toggle");
      if (s.mode === "original") {
        bonusBtn.classList.toggle("active", Boolean(rev.bonusAwarded));
        $("bonus-btn-label").textContent = rev.bonusAwarded
          ? "✓ +1 🪙 Awarded (Artist & Title)"
          : "+1 🪙 Guessed Artist & Title?";
      } else {
        bonusBtn.classList.toggle("active", Boolean(rev.artistTitleOk));
        $("bonus-btn-label").textContent = rev.artistTitleOk
          ? "✓ Knew Artist & Title (Tap if missed)"
          : "✗ Missed Artist & Title (Tap if correct)";
      }

      const nextIdx = (s.activePlayerIndex + 1) % s.players.length;
      const nextName = s.players[nextIdx].name;
      const someoneWinning = res.winnerId && (
        (s.mode === "coop" ? s.players[0].timeline.length : s.players.find((p) => p.id === res.winnerId).timeline.length) + 1 >= s.targetCards
      );
      $("btn-next-turn").textContent = someoneWinning ? "CROWN WINNER 🏆" : `NEXT PLAYER → ${nextName}`;
    }
  }

  function renderGame() {
    const s = state;
    const cur = s.current;
    const activePlayer = s.players[s.activePlayerIndex];

    const isGuiltyGame = s.edition === "guilty_pleasures";
    document.body.classList.toggle("edition-guilty", isGuiltyGame);
    $("hud-edition-badge").textContent = isGuiltyGame ? "GUILTY PLEASURES" : "NORMAL";
    $("hud-mode-badge").textContent = s.mode.toUpperCase();
    $("turn-avatar").replaceChildren(makeSvgAvatar(activePlayer.avatar, activePlayer.color, 26));
    $("turn-title").textContent = `${activePlayer.name}'s Turn`;
    $("turn-subtitle").textContent = `Round ${s.round} · Goal: ${s.targetCards} cards · Tokens: 🪙 ${s.mode === "coop" ? s.sharedTokens : activePlayer.tokens}`;
    $("turn-banner").style.background = `linear-gradient(90deg, ${activePlayer.color}36, rgba(34,21,58,0.92))`;

    $("phase-pill").textContent = s.phase === "listening"
      ? "1. LISTEN & PLACE"
      : s.phase === "challenge"
        ? "2. CHALLENGE OR REVEAL"
        : "3. REVEALED";
    $("deck-left-pill").textContent = `Deck: ${s.remainingDeck}`;

    const isRevealed = s.phase === "revealed";
    $("vinyl-wrap").hidden = isRevealed;
    $("reveal-card-hero").hidden = !isRevealed;
    $("token-actions-bar").hidden = isRevealed;
    $("expert-year-box").hidden = s.mode !== "expert" || isRevealed;

    const myTokens = s.mode === "coop" ? s.sharedTokens : activePlayer.tokens;
    $("btn-skip-song").disabled = myTokens < 1 || isRevealed;
    $("btn-buy-card").disabled = myTokens < 3 || s.phase !== "listening";
    $("btn-alt-clip").textContent = (cur.clipPart || 1) === 1 ? "♪ Part 2" : "♪ Part 1";
    $("btn-alt-clip").disabled = isRevealed;

    if (isRevealed && cur.reveal) {
      const rev = cur.reveal;
      $("reveal-year-big").textContent = String(rev.year);
      $("reveal-song-title").textContent = rev.title;
      $("reveal-song-artist").textContent = rev.artist;
      if (rev.cover) {
        $("reveal-cover-img").src = rev.cover;
        $("reveal-cover-img").hidden = false;
        $("reveal-era-fallback").hidden = true;
      } else {
        $("reveal-cover-img").hidden = true;
        $("reveal-era-fallback").hidden = false;
        $("reveal-era-fallback").textContent = String(Math.floor(rev.year / 10) * 10) + "s";
      }
    }

    renderScoreboard();
    renderTimeline();
    renderChallengeAndRevealDocks();

    // Load clip cleanly without wiping already-playing track
    const wantedKey = cur.audioTicket + ":" + (cur.clipPart || 1);
    if (!isRevealed && currentAudioKey !== wantedKey) {
      stopAudio(true);
    }
  }

  function renderVictory() {
    stopAudio(true);
    const s = state;
    const winner = s.players.find((p) => p.id === s.winnerId) || s.players[0];
    $("victory-winner-name").textContent = s.mode === "coop" ? "Team Victory!" : `${winner.name} Wins!`;
    $("victory-sub").textContent = `Completed ${winner.timeline.length} chronological hits in ${s.round} rounds.`;

    const tl = $("victory-timeline");
    tl.replaceChildren();
    winner.timeline.forEach((c) => tl.appendChild(buildTimelineCard(c, false)));

    const st = $("victory-standings");
    st.replaceChildren();
    const sorted = [...s.players].sort((a, b) => (b.timeline.length - a.timeline.length) || (b.tokens - a.tokens));
    sorted.forEach((p, rank) => {
      const card = document.createElement("div");
      card.className = "standing-card";
      card.style.borderColor = p.color;
      const head = document.createElement("strong");
      head.textContent = `#${rank + 1} ${p.name} — ${p.timeline.length} cards`;
      const meta = document.createElement("div");
      meta.className = "muted-text";
      meta.textContent = `🪙 ${p.tokens} tokens · Steals: ${p.stats.steals} · Best streak: ${p.stats.bestStreak}`;
      card.append(head, meta);
      st.appendChild(card);
    });

    const conf = $("confetti-layer");
    conf.replaceChildren();
    const colors = [PLAYER_COLORS[0], PLAYER_COLORS[1], PLAYER_COLORS[2], PLAYER_COLORS[4]];
    for (let i = 0; i < 36; i++) {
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
    const timeline = state.mode === "coop" ? state.players[0].timeline : player.timeline;
    $("peek-title").textContent = `${player.name}'s Timeline`;
    $("peek-meta").textContent = `${timeline.length}/${state.targetCards} cards · 🪙 ${state.mode === "coop" ? state.sharedTokens : player.tokens} tokens · Best streak: ${player.stats.bestStreak}`;
    const wrap = $("peek-cards");
    wrap.replaceChildren();
    timeline.forEach((c) => wrap.appendChild(buildTimelineCard(c, false)));
    $("modal-peek").showModal();
  }

  // ---------- EVENT WIRING ----------
  $("btn-add-player").addEventListener("click", () => {
    if (setupConfig.players.length >= 8) return;
    const idx = setupConfig.players.length;
    setupConfig.players.push({
      name: "Player " + (idx + 1),
      color: PLAYER_COLORS[idx % PLAYER_COLORS.length],
      avatar: idx % AVATAR_PATHS.length
    });
    saveSetupConfig();
    renderRoster();
  });

  $("edition-selector").addEventListener("click", (e) => {
    const box = e.target.closest(".edition-box");
    if (!box) return;
    setupConfig.edition = box.dataset.edition === "guilty_pleasures" ? "guilty_pleasures" : "normal";
    saveSetupConfig();
    syncSetupButtons();
    renderFilterChips();
  });

  $("mode-selector").addEventListener("click", (e) => {
    const card = e.target.closest(".mode-card");
    if (!card) return;
    setupConfig.mode = card.dataset.mode;
    saveSetupConfig();
    syncSetupButtons();
    renderRoster();
  });

  $("target-pills").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    setupConfig.targetCards = Number(chip.dataset.target);
    saveSetupConfig();
    syncSetupButtons();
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
    setupConfig.clipSeconds = Number(chip.dataset.clip);
    saveSetupConfig();
    syncSetupButtons();
  });

  $("btn-retry-s21").addEventListener("click", checkS21Health);
  $("btn-start-game").addEventListener("click", () => startNewGame());

  $("btn-play-pause").addEventListener("click", async () => {
    const cur = state?.current;
    if (!cur?.audioTicket) return;
    const key = cur.audioTicket + ":" + (cur.clipPart || 1);
    if (currentAudioKey === key && currentBlobUrl) {
      if (audioEl.paused) {
        try { await audioEl.play(); } catch { toast("Tap again to play audio"); }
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
    const key = cur.audioTicket + ":" + (cur.clipPart || 1);
    if (currentAudioKey === key && currentBlobUrl) {
      audioEl.currentTime = 0;
      try { await audioEl.play(); } catch {}
    } else {
      await loadAndPlayAudio(true);
    }
  });

  $("btn-alt-clip").addEventListener("click", async () => {
    stopAudio(true);
    await sendAction("alt_clip");
    await loadAndPlayAudio(true);
  });

  $("btn-skip-song").addEventListener("click", async () => {
    stopAudio(true);
    armedChallengerId = null;
    await sendAction("skip");
  });

  $("btn-buy-card").addEventListener("click", async () => {
    await sendAction("buy_card");
  });

  $("btn-change-slot").addEventListener("click", async () => {
    armedChallengerId = null;
    await sendAction("adjust_slot", { slotIndex: null });
  });

  $("btn-reveal-now").addEventListener("click", async () => {
    armedChallengerId = null;
    await sendAction("reveal");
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
    $("btn-sfx-toggle").textContent = sfxEnabled ? "SFX ON" : "SFX OFF";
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
    state = null;
    token = "";
    localStorage.removeItem(STORE_KEY);
    renderApp();
    checkS21Health();
  });

  $("btn-play-again").addEventListener("click", () => {
    const samePlayers = state.players.map((p) => ({ name: p.name, color: p.color, avatar: p.avatar }));
    startNewGame({
      ...setupConfig,
      edition: state.edition || setupConfig.edition || "normal",
      mode: state.mode,
      targetCards: state.targetCards,
      clipSeconds: state.clipSeconds,
      genres: state.genres,
      decades: state.decades,
      players: samePlayers
    });
  });

  $("btn-back-setup").addEventListener("click", () => {
    state = null;
    token = "";
    localStorage.removeItem(STORE_KEY);
    renderApp();
    checkS21Health();
  });

  // Boot: restore saved game if present, check S21 health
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

  boot();
})();
