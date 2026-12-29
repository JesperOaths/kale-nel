"use strict";

window.createBingo = function createBingo({apiFetch, makeSvgAvatar, toast, requestWakeLock,
                                            playSfx, update, exitToSetup}) {
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls = "") => {
    const node = document.createElement(tag);
    node.className = cls;
    node.textContent = text;
    return node;
  };
  const button = (text, fn, cls = "btn btn-outline") => {
    const node = el("button", text, cls);
    node.type = "button";
    node.onclick = fn;
    return node;
  };
  const phoneKey = code => "prutster_bingo_v2_" + code;
  const levels = {casual: "Casual", classic: "Classic", expert: "Expert"};
  const labels = {
    casual: {green: "Artist", pink: "Before / after", yellow: "Era", blue: "Song / act", orange: "Year"},
    classic: {green: "Artist", pink: "Before / after", yellow: "Era", blue: "Mixed", orange: "Year"},
    expert: {green: "Title", pink: "Release", yellow: "Artist", blue: "Era", orange: "Year"}
  };
  const level = () => game.bingoDifficulty || (game.bingoSide === "b" ? "expert" : "classic");
  const settings = () => levels[level()] + " · " + (game.answerSeconds || 25) + "s to answer"
    + " · Erases " + (game.bingoErase === false ? "off" : "on");
  const symbols = {green: "◆", pink: "♥", yellow: "★", blue: "●", orange: "▲"};
  let game, key, pollTimer, clockTimer, deadline, loading, saving, invite, lastPopup;
  let phone = false;

  function stop() {
    clearTimeout(pollTimer);
    clearInterval(clockTimer);
    $("b-network").hidden = true;
    if ($("b-popup").open) $("b-popup").close();
    game = key = lastPopup = null;
  }

  function clock() {
    const seconds = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
    for (const id of ["b-host-time", "b-phone-time", "b-answer-time"]) {
      const out = $(id);
      out.hidden = !deadline;
      out.textContent = seconds + "s";
      out.classList.toggle("urgent", seconds <= 5);
    }
    if (deadline && !seconds && $("b-popup").open) {
      $("b-popup").close();
      $("b-message").textContent = "Time’s up";
      $("b-hint").textContent = "Checking answers…";
    }
  }

  function syncClock(data) {
    const ms = data.current.remainingMs;
    deadline = ms == null ? 0 : performance.now() + ms;
    clearInterval(clockTimer);
    clock();
    if (deadline) clockTimer = setInterval(clock, 200);
  }

  function schedule(delay) {
    clearTimeout(pollTimer);
    if (!key || ["finished", "closed"].includes(game?.phase)) return;
    pollTimer = setTimeout(poll, delay ?? (document.hidden ? 4500 : 1250 + Math.random() * 250));
  }

  function receive(next) {
    if (game && next.revision < game.revision) return;
    $("b-network").hidden = true;
    syncClock(next);
    if (game?.revision === next.revision) return; // Keep keyboard, focus and unsent answers.
    if (phone) {
      game = next;
      renderPhone();
    } else update(next);
  }

  async function poll() {
    const session = key;
    if (!session || saving || loading || game?.phase === "finished") return;
    loading = true;
    try {
      const {state} = await apiFetch("/state", {
        headers: {Authorization: "Bearer " + session}, signal: AbortSignal.timeout(9000)
      });
      if (key === session && !saving) receive(state);
    } catch (error) {
      if (key !== session) return;
      if (error.status === 401) {
        if (phone) {
          localStorage.removeItem(phoneKey($("b-entry").value));
          stop();
          showJoin("This seat is no longer active. Check with the host.");
        } else {
          exitToSetup();
          toast("Room expired.");
        }
      } else {
        $("b-network").hidden = false;
        $("b-network").textContent = "Reconnecting to the room…";
      }
    } finally {
      loading = false;
      schedule();
    }
  }

  async function act(op, extra = {}) {
    if (!key || saving || !game) return;
    const session = key;
    saving = true;
    const form = $("b-answer");
    $("b-answer-error").textContent = "";
    form.setAttribute("aria-busy", "true");
    try {
      const {state} = await apiFetch("/action", {
        method: "POST",
        headers: {"Content-Type": "application/json", Authorization: "Bearer " + session},
        body: JSON.stringify({op, round: game.round, ...extra}),
        signal: AbortSignal.timeout(11000)
      });
      if (session === key) receive(state);
    } catch (error) {
      const msg = error.message || "Connection interrupted. Checking your move…";
      if ($("b-popup").open) $("b-answer-error").textContent = msg;
      else toast(msg);
    } finally {
      form.removeAttribute("aria-busy");
      saving = false;
      schedule(350);
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && key) {
      requestWakeLock();
      schedule(0);
    }
  });

  function legend(node) {
    node.replaceChildren();
    for (const [color, text] of Object.entries(labels[level()])) {
      node.append(el("span", symbols[color] + " " + text, "b-chip bingo-c-" + color));
    }
  }

  function seat(p) {
    const row = el("div", "", "b-seat");
    row.append(makeSvgAvatar(p.avatar, p.color, 26), el("strong", p.name));
    return row;
  }

  function host(state, token) {
    if (token !== key) {
      stop();
      key = token;
      schedule(200);
    }
    game = state;
    syncClock(game);
    if (game.phase !== "bingo_lobby") return;
    const count = game.players.length;
    const url = new URL("./", location.href);
    $("b-url").textContent = url.host + url.pathname;
    url.hash = "bingo=" + game.roomCode;
    if (invite !== url.href) {
      invite = url.href;
      $("b-qr").replaceChildren();
      if (typeof window.qrcode === "function") {
        const qr = window.qrcode(0, "M");
        qr.addData(invite);
        qr.make();
        // Only numbers and paths generated by the local QR library.
        $("b-qr").innerHTML = qr.createSvgTag({cellSize: 6, margin: 24, scalable: true});
      } else {
        $("b-qr").textContent = "Join with the room code";
      }
    }
    $("b-code").textContent = game.roomCode;
    $("b-settings").textContent = settings() + " · " + game.clipSeconds + "s clips";
    $("b-count").textContent = count + " of 8 joined";
    $("b-guests").replaceChildren();
    for (const p of game.players) {
      const row = seat(p);
      const remove = button("×", () => act("bingo_remove", {targetPlayerId: p.id}), "btn-mini");
      remove.setAttribute("aria-label", "Remove " + p.name);
      row.append(remove);
      $("b-guests").append(row);
    }
    for (let i = count; i < 8; i++) {
      $("b-guests").append(el("div", "+   Open seat", "b-seat b-empty"));
    }
    $("b-guidance").textContent = count < 2
      ? "Regular Bingo needs two players. For a solo test, join once on a phone or in another tab."
      : "Check the names. Starting locks the room and deals everyone a private card.";
    $("b-solo").hidden = count > 1;
    $("b-test-start").disabled = count !== 1;
    $("b-test-tab").href = invite;
    $("b-test-tab").hidden = count !== 0;
    $("b-start").disabled = count < 2;
  }

  function closeRoom() {
    if (confirm("Close this game for everyone?")) act("bingo_close");
  }

  $("b-cancel").onclick = closeRoom;
  $("b-copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(invite);
      toast("Invite link copied");
    } catch { prompt("Copy the room link", invite); }
  };
  $("b-test-start").onclick = () => act("bingo_test_start", {revision: game.revision});
  $("b-start").onclick = () => act("bingo_start", {revision: game.revision});
  $("btn-bingo-spin").onclick = () => {
    playSfx("spin");
    act("bingo_spin");
  };
  $("btn-bingo-next").onclick = () => act("bingo_next");

  function renderStage() {
    const {round, phase, players, tiebreak, current, responseCount, eligibleCount, waitingCount} = game;
    const spin = phase === "bingo_spin";
    const listen = phase === "bingo_listen";
    const reveal = phase === "bingo_reveal";
    const cat = current.bingoCategory;
    $("b-round").textContent = (game.bingoSoloTest ? "Solo test · " : "") + (tiebreak ? "Sudden death" : "Round " + round) + "   /   "
      + (spin ? "Ready" : listen ? "Answer on your phone" : "The answer");
    $("b-category").replaceChildren();
    if (cat) $("b-category").append(el("span", symbols[cat.color] + " " + cat.name, "b-chip bingo-c-" + cat.color));
    $("b-question").textContent = spin ? (tiebreak ? "Who breaks the tie?" : "Ready to spin?")
      : listen ? cat.prompt : current.reveal.answer;
    $("b-detail").textContent = spin ? (tiebreak ? "Only tied players answer this round." : settings())
      : listen ? "Answers lock as soon as you send them."
      : current.reveal.artist + " · " + current.reveal.title + " · " + current.reveal.year;
    $("b-legend").hidden = !spin;
    if (spin) legend($("b-legend"));
    $("btn-bingo-spin").hidden = !spin;
    $("b-progress").textContent = spin ? eligibleCount + " playing" : listen
      ? responseCount + " / " + eligibleCount + " locked in"
      : waitingCount ? waitingCount + " choosing on their phones" : "Round complete";
    $("b-caption").textContent = reveal ? "Total marks" : "Cards stay on phones";
    $("b-participants").replaceChildren();
    for (const p of players) {
      const row = seat(p);
      const status = !p.eligible ? "Watching" : spin ? p.marks + " ×" : listen
        ? (p.answered ? "✓ Locked" : "…") : (p.choosing ? "Picking" : p.lines ? "Bingo" :
          p.correct ? "✓" : p.correct === false ? "Miss" : "Time") + " · " + p.marks;
      row.append(el("span", status));
      row.classList.toggle("b-good", listen ? p.answered : !!p.correct);
      $("b-participants").append(row);
    }
    const next = $("btn-bingo-next");
    next.hidden = !reveal;
    next.disabled = !!waitingCount;
    next.textContent = waitingCount ? "Waiting for choices…" : players.some(p => p.lines) || game.remainingDeck < 2
      ? "See result →" : "Next round →";
  }

  function showJoin(message = "") {
    $("b-player").hidden = true;
    $("b-join").hidden = false;
    $("b-join-error").textContent = message;
  }

  async function join(code, name) {
    if (saving) return;
    $("b-entry").value = code;
    key = localStorage.getItem(phoneKey(code));
    if (key) {
      history.replaceState(null, "", "#bingo=" + code);
      $("b-join").hidden = true;
      return poll();
    }
    if (!name) return showJoin();
    saving = true;
    try {
      const res = await apiFetch("/session", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({op: "bingo_join", code, name}), signal: AbortSignal.timeout(12000)
      });
      key = res.token;
      localStorage.setItem(phoneKey(code), key);
      history.replaceState(null, "", "#bingo=" + code);
      requestWakeLock();
      receive(res.state);
      schedule();
    } catch (error) {
      showJoin(error.message);
    } finally {
      saving = false;
    }
  }

  function controller() {
    phone = true;
    $("b-phone").hidden = false;
    $("b-join").onsubmit = e => {
      e.preventDefault();
      join($("b-entry").value.trim().toUpperCase(), $("b-name").value.trim());
    };
    const code = location.hash.slice(7).toUpperCase();
    if (/^[A-Z0-9]{6}$/.test(code)) join(code);
    else showJoin();
  }

  function popup(cat) {
    if (lastPopup === game.round || !deadline || deadline <= performance.now()) return;
    lastPopup = game.round;
    $("b-type").className = "b-chip bingo-c-" + cat.color;
    $("b-type").textContent = symbols[cat.color] + " " + cat.name;
    $("b-prompt").textContent = cat.prompt;
    $("b-answer-error").textContent = "";
    const inputs = $("b-inputs");
    inputs.replaceChildren();
    const send = answer => act("bingo_answer", {answer});
    inputs.className = "b-inputs b-" + cat.kind;
    $("b-answer").onsubmit = e => e.preventDefault();
    if (cat.choices) {
      if (["artistChoice", "titleChoice"].includes(cat.family)) inputs.classList.add("b-names");
      for (const text of cat.choices) inputs.append(button(text, () => send(text)));
    } else {
      const input = el("input");
      input.id = "b-guess";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.setAttribute("autocorrect", "off");
      input.required = true;
      input.placeholder = cat.kind === "year" ? "YYYY" : cat.kind === "artist" ? "Artist or band" : "Song title";
      input.setAttribute("aria-label", input.placeholder);
      input.maxLength = cat.kind === "year" ? 4 : 160;
      if (cat.kind === "year") {
        input.inputMode = "numeric";
        input.pattern = "[0-9]{4}";
      }
      inputs.append(input, el("button", "Lock answer", "btn btn-gold"));
      $("b-answer").onsubmit = e => { e.preventDefault(); send(input.value.trim()); };
    }
    $("b-popup").showModal();
  }
  $("b-popup").oncancel = event => event.preventDefault();

  function renderCard(me, cat) {
    const grid = $("b-card");
    grid.replaceChildren();
    const won = new Set((me.winningLines || []).flat().map(pt => pt.join(",")));
    for (const row of me.board || []) {
      for (const cell of row) {
        const can = me.mayPlace && !cell.marked && cat.color === cell.color;
        const square = button(cell.marked ? "✕" : symbols[cell.color], () =>
          act("bingo_place", {row: cell.r, col: cell.c}), "bingo-cell bingo-c-" + cell.color);
        square.disabled = !can;
        square.classList.toggle("b-mark", cell.marked);
        square.classList.toggle("b-can", !!can);
        square.classList.toggle("b-win", won.has([cell.r, cell.c].join(",")));
        square.setAttribute("aria-label", "Row " + (cell.r + 1) + ", column " + (cell.c + 1) + ", "
          + cell.color + (cell.marked ? ", marked" : can ? ", tap to mark" : ""));
        grid.append(square);
      }
    }
    if (me.board) legend($("b-key"));
    else $("b-key").replaceChildren();
  }

  function renderPhone() {
    const {phase, players, round, current, me, tiebreak} = game;
    if (phase === "closed") {
      localStorage.removeItem(phoneKey(game.roomCode));
      stop();
      return showJoin("The host closed this room.");
    }
    const self = players.find(p => p.id === me.id);
    const cat = current.bingoCategory;
    const asking = phase === "bingo_listen" && self.eligible && !me.submitted;
    if (!asking && $("b-popup").open) $("b-popup").close();
    $("b-join").hidden = true;
    $("b-player").hidden = false;
    $("b-who").textContent = self.name;
    $("b-marks").textContent = me.board ? self.marks + " / 25 marked" : "Room " + game.roomCode;
    $("b-phone-round").textContent = round ? (tiebreak ? "Sudden death" : "Round " + round) : "In the lobby";
    $("b-bonus").replaceChildren();
    $("b-again").hidden = phase !== "finished";
    let msg, hint;
    if (phase === "bingo_lobby") {
      msg = "You’re in!";
      hint = settings() + " · " + players.length + " of 8 joined";
    } else if (phase === "finished") {
      msg = game.bingoSoloTest && game.deckEnded ? "Solo test ended without Bingo"
        : game.winnerId === me.id ? "You won!" : players.find(p => p.id === game.winnerId).name + " wins!";
      hint = "Game over · " + round + " rounds";
    } else if (!self.eligible) {
      msg = "Tie-break in progress";
      hint = "Watch the main screen for the winner.";
    } else if (phase === "bingo_spin") {
      msg = "Ready for the spin";
      hint = "Listen to the main screen. Answer here when the question pops up.";
    } else if (phase === "bingo_listen") {
      msg = me.submitted ? "Answer locked" : "Listen closely";
      hint = game.responseCount + " / " + game.eligibleCount + " answers in";
    } else {
      msg = me.mayPlace ? "Tap a glowing " + symbols[cat.color] : self.correct ? "Correct!" : me.submitted ? "Not quite" : "Time’s up";
      hint = (me.mayPlace ? "We’ll pick if time runs out. " : "") + "Answer · " + current.reveal.answer;
      if (cat.family === "closest" && me.answer) hint += " · " + Math.abs(+me.answer - +current.reveal.year) + " years off";
      if (me.answer && !self.correct) hint += " · You chose " + me.answer;
      if (me.erased) hint += " · Lost " + me.erased + " to a bonus";
      if (me.mayErase && !me.mayPlace) {
        msg = "Exact year! Erase one mark";
        const box = $("b-bonus");
        for (const p of players.filter(p => p.id !== me.id && p.marks)) {
          box.append(button(p.name, () => act("bingo_bonus", {targetPlayerId: p.id})));
        }
        box.append(button("Skip", () => act("bingo_bonus")));
      }
    }
    $("b-message").textContent = msg;
    $("b-hint").textContent = hint;
    renderCard(me, cat);
    if (asking) popup(cat);
  }

  return {host, controller, renderStage, closeRoom, stop};
};
