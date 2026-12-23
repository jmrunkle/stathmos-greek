/**
 * Stathmos — Exercise Modes & Interactive Blending Board
 * Pure selection helpers + accessible, touch- and keyboard-friendly DOM renderers.
 */

import { MASTERY_STREAK_TARGET, getLetterMissCount } from "./srs.js";

export const DRILL_MODES = [
  { id: "auto", label: "Auto-Rotate", shortLabel: "Auto", tag: "mastery" },
  { id: "sound-match", label: "Sound Match", shortLabel: "Sound Match", tag: "L→P" },
  { id: "dictation", label: "Dictation Tile", shortLabel: "Dictation", tag: "P→L" },
  { id: "sound-check", label: "Sound Check", shortLabel: "Sound Check", tag: "practice" },
  { id: "case-match", label: "Case Match", shortLabel: "Case Match", tag: "practice" },
  { id: "learn", label: "Learn / Review", shortLabel: "Learn", tag: "study" }
];

export function pickExerciseMode(card, selectedMode = "auto", turnIndex = 0, options = {}) {
  if (options && options.remediation) {
    return "learn";
  }
  if (selectedMode === "learn" || selectedMode === "sound-out") {
    return "learn";
  }
  if (selectedMode && selectedMode !== "auto") {
    return selectedMode;
  }
  if (!card || card.state === "new") {
    return "learn";
  }
  // Keep Sound Check and Case Match in Auto-Rotate as alternating practice-only warm-ups every 4th turn on unmastered cards
  if (card.state !== "mastered" && turnIndex > 0 && turnIndex % 4 === 3) {
    return Math.floor(turnIndex / 4) % 2 === 0 ? "sound-check" : "case-match";
  }
  if (card.state === "mastered") {
    return Math.abs((card.reps || 0) + turnIndex) % 2 === 0 ? "sound-match" : "dictation";
  }
  const l2p = card.streakL2P || 0;
  const p2l = card.streakP2L || 0;
  if (l2p >= MASTERY_STREAK_TARGET && p2l < MASTERY_STREAK_TARGET) return "dictation";
  if (p2l >= MASTERY_STREAK_TARGET && l2p < MASTERY_STREAK_TARGET) return "sound-match";
  if (l2p < p2l) return "sound-match";
  if (p2l < l2p) return "dictation";
  return Math.abs(turnIndex + (card.reps || 0)) % 2 === 0 ? "sound-match" : "dictation";
}

export function getGlyphForForm(letter, form) {
  if (form === "upper") return letter.upper;
  if (form === "lower") return letter.lower;
  if (form === "final") return letter.final || letter.lower;
  return letter.final ? `${letter.upper} ${letter.lower} ${letter.final}` : `${letter.upper} ${letter.lower}`;
}

export function getFormLabel(form) {
  if (form === "upper") return "Majuscule";
  if (form === "lower") return "Minuscule";
  if (form === "final") return "Final Form";
  return "Paired Forms";
}

function shuffle(arr, rng = Math.random) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function selectDistractors(targetLetter, poolLetters, cards = {}, count = 5, rng = Math.random) {
  const candidates = poolLetters.filter((l) => l.id !== targetLetter.id);
  const lookalikeSet = new Set(targetLetter.lookalikes || []);

  const weighted = candidates.map((letter) => {
    let weight = 1;
    if (lookalikeSet.has(letter.id)) weight += 5;
    weight += 2 * getLetterMissCount(cards, letter);
    return { letter, weight };
  });

  const picked = [];
  const remaining = [...weighted];

  while (picked.length < count && remaining.length > 0) {
    const totalWeight = remaining.reduce((sum, item) => sum + item.weight, 0);
    let roll = rng() * totalWeight;
    let chosenIdx = remaining.length - 1;
    for (let i = 0; i < remaining.length; i += 1) {
      roll -= remaining[i].weight;
      if (roll <= 0) {
        chosenIdx = i;
        break;
      }
    }
    picked.push(remaining[chosenIdx].letter);
    remaining.splice(chosenIdx, 1);
  }

  return picked;
}

function el(tag, className = "", attrs = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "text") node.textContent = v;
    else if (k === "html") node.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  return node;
}

function buildCueBlock(letter, showLetterNames, { showNote = true, audio = null } = {}) {
  const wrap = el("div", "drill-cue-block");
  wrap.appendChild(el("div", "phoneme-hero", { text: letter.phoneme }));
  wrap.appendChild(el("div", "cue-english", { text: letter.cue }));
  if (showLetterNames) {
    if (audio && letter.nameAudioFile) {
      wrap.appendChild(el("button", "letter-name-tag letter-name-btn", {
        type: "button",
        text: `${letter.name} · Play Name`,
        onClick: () => audio.playLetterName(letter)
      }));
    } else {
      wrap.appendChild(el("div", "letter-name-tag", { text: letter.name }));
    }
  }
  if (showNote && letter.note) {
    wrap.appendChild(el("p", "cue-note", { text: letter.note }));
  }
  return wrap;
}

function buildMissingAudioBadge(letter) {
  return el("div", "audio-fallback-badge", {
    role: "status",
    text: `Audio clip missing (assets/audio/${letter.audioFile}) — showing phoneme cue`
  });
}

function buildStreakMeter(card, activeDirection = null) {
  const wrap = el("div", "streak-meter");
  if (!card) return wrap;
  if (card.state === "mastered") {
    wrap.appendChild(el("span", "streak-pill streak-pill-mastered", {
      text: `★ Mastered · Maintenance (${card.intervalDays || 3}d)`
    }));
    return wrap;
  }

  const dirs = [
    { id: "l2p", label: "Sound", value: card.streakL2P || 0 },
    { id: "p2l", label: "Tile", value: card.streakP2L || 0 }
  ];

  for (const d of dirs) {
    const isActive = activeDirection === d.id;
    const isComplete = d.value >= MASTERY_STREAK_TARGET;
    const pill = el("div", `streak-pill ${isActive ? "is-active" : ""} ${isComplete ? "is-complete" : ""}`);
    pill.appendChild(el("span", "streak-label", { text: d.label }));
    const pips = el("span", "streak-pips", {
      "aria-label": `${d.label} streak ${d.value} of ${MASTERY_STREAK_TARGET}`
    });
    for (let i = 0; i < MASTERY_STREAK_TARGET; i += 1) {
      pips.appendChild(el("span", `streak-pip ${i < d.value ? "filled" : ""}`));
    }
    pill.appendChild(pips);
    pill.appendChild(el("span", "streak-count", { text: `${d.value}/${MASTERY_STREAK_TARGET}` }));
    wrap.appendChild(pill);
  }
  return wrap;
}

/**
 * Ungraded Learn / Intro / Miss-Remediation Card
 * Auto-plays audio and lets the learner study before continuing without self-grading.
 */
export function renderLearnCard(container, { card, letter, settings, audio, portName, onGrade, reason = "manual" }) {
  container.innerHTML = "";
  let destroyed = false;

  const isIntro = reason === "intro" || (reason === "manual" && card.state === "new");
  const isRemediation = reason === "remediation";

  const stage = el("section", "drill-card drill-learn");

  const meta = el("div", "drill-meta");
  meta.appendChild(el("span", "badge badge-mode", {
    text: isRemediation ? "Look & Listen" : isIntro ? "New Letter" : "Learn / Review"
  }));
  meta.appendChild(el("span", "badge badge-form", { text: getFormLabel(card.form) }));
  meta.appendChild(el("span", "badge badge-port", { text: portName }));
  meta.appendChild(el("span", "badge badge-practice", { text: "Study only" }));
  stage.appendChild(meta);

  const promptText = isRemediation
    ? "Let's pause and hear this one again before trying it in the drills."
    : isIntro
      ? "Meet this letter and listen to its sound. Then you'll practice it in the drills."
      : "Study the glyph and listen to its sound. This page does not change mastery streaks.";
  stage.appendChild(el("p", "drill-prompt", { text: promptText }));

  const glyphWrap = el("div", `glyph-display ${card.form === "paired" ? "glyph-paired" : "glyph-single"}`);
  glyphWrap.appendChild(el("span", "greek-glyph", { text: getGlyphForForm(letter, card.form) }));
  stage.appendChild(glyphWrap);

  const revealArea = el("div", "drill-reveal-area");
  revealArea.appendChild(buildCueBlock(letter, settings.showLetterNames, { audio }));

  const replayBtn = el("button", "btn btn-secondary btn-replay", {
    type: "button",
    text: "🔊 Replay Sound  [R]"
  });
  const fallbackSlot = el("div", "fallback-slot");

  const triggerAudio = async () => {
    if (destroyed) return;
    const res = await audio.playLetter(letter);
    if (destroyed) return;
    fallbackSlot.innerHTML = "";
    if (!res.ok && (res.reason === "missing" || res.reason === "unsupported")) {
      fallbackSlot.appendChild(buildMissingAudioBadge(letter));
    }
  };
  replayBtn.addEventListener("click", triggerAudio);
  revealArea.appendChild(replayBtn);
  revealArea.appendChild(fallbackSlot);
  stage.appendChild(revealArea);

  const continueLabel = isRemediation
    ? "Got It — Keep Going  [Space]"
    : isIntro
      ? "Got It — Practice  [Space]"
      : "Next Letter  [Space]";

  const actionArea = el("div", "drill-action-area");
  const continueBtn = el("button", "btn btn-terracotta btn-reveal-main", {
    type: "button",
    text: continueLabel,
    onClick: () => onGrade("learn")
  });
  actionArea.appendChild(continueBtn);
  stage.appendChild(actionArea);

  container.appendChild(stage);

  // Auto-play sound on mount
  triggerAudio();

  return {
    handleKey(e) {
      if (e.code === "Space" || e.key === "Enter") {
        e.preventDefault();
        onGrade("learn");
        return true;
      }
      if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        triggerAudio();
        return true;
      }
      return false;
    },
    cleanup() {
      destroyed = true;
      audio.stop();
    }
  };
}

export const renderSoundOutDrill = renderLearnCard;

/**
 * Mode 2b: Sound Match (Letter -> 3 Sequential Auto-Play Phoneme Cards)
 * Shows one Greek glyph, auto-plays 1 -> 2 -> 3 with active highlight,
 * and splits each card into Listen (replay) and Choose (submit).
 */
export function renderSoundMatchDrill(container, { card, letter, allLetters, cards, settings, audio, portName, onGrade }) {
  container.innerHTML = "";
  let resolved = false;
  let missedOnce = false;
  let destroyed = false;
  let seqId = 0;

  const distractors = selectDistractors(letter, allLetters, cards, 2);
  const options = shuffle([letter, ...distractors]);

  const stage = el("section", "drill-card drill-sound-match");

  const meta = el("div", "drill-meta");
  meta.appendChild(el("span", "badge badge-mode", { text: "Sound Match" }));
  meta.appendChild(el("span", "badge badge-form", { text: getFormLabel(card.form) }));
  meta.appendChild(el("span", "badge badge-port", { text: portName }));
  stage.appendChild(meta);

  stage.appendChild(buildStreakMeter(card, "l2p"));
  stage.appendChild(el("p", "drill-prompt", { text: "Listen to the 3 sounds and choose the one that matches this letter." }));

  const glyphWrap = el("div", `glyph-display ${card.form === "paired" ? "glyph-paired" : "glyph-single"}`);
  glyphWrap.appendChild(el("span", "greek-glyph", { text: getGlyphForForm(letter, card.form) }));
  stage.appendChild(glyphWrap);

  const replayBar = el("div", "dictation-audio-bar");
  const replayAllBtn = el("button", "btn btn-primary btn-audio-hero", {
    type: "button",
    text: "Replay All 3 Sounds  [Space]"
  });
  replayBar.appendChild(replayAllBtn);
  stage.appendChild(replayBar);

  const listEl = el("div", "sound-match-list");
  const cardEls = [];
  const chooseBtns = [];
  const listenBtns = [];
  const fallbackSlots = [];
  const feedbackSlot = el("div", "drill-feedback-slot");

  const clearPlaying = () => {
    for (const c of cardEls) c.classList.remove("is-playing");
  };

  const pauseMs = (ms, currentSeq) => new Promise((resolve) => {
    setTimeout(() => resolve(!destroyed && currentSeq === seqId), ms);
  });

  const playSingle = async (idx) => {
    if (destroyed) return;
    seqId += 1;
    const mySeq = seqId;
    clearPlaying();
    cardEls[idx].classList.add("is-playing");
    const opt = options[idx];
    const res = await audio.playLetterUntilEnded(opt);
    if (destroyed || mySeq !== seqId) return;
    cardEls[idx].classList.remove("is-playing");
    if (!res.ok && (res.reason === "missing" || res.reason === "unsupported")) {
      fallbackSlots[idx].textContent = `${opt.phoneme} (${opt.cue.split(" (")[0]})`;
      fallbackSlots[idx].hidden = false;
    }
  };

  const playSequence = async () => {
    if (destroyed) return;
    seqId += 1;
    const mySeq = seqId;
    clearPlaying();
    replayAllBtn.classList.remove("btn-pulse-attn");
    replayAllBtn.textContent = "Playing 1 → 2 → 3…";

    for (let i = 0; i < options.length; i += 1) {
      if (destroyed || mySeq !== seqId) return;
      clearPlaying();
      cardEls[i].classList.add("is-playing");
      const opt = options[i];
      const res = await audio.playLetterUntilEnded(opt);
      if (destroyed || mySeq !== seqId) return;

      if (res.reason === "stopped") {
        clearPlaying();
        replayAllBtn.textContent = "Replay All 3 Sounds  [Space]";
        return;
      }
      if (res.reason === "autoplay") {
        clearPlaying();
        replayAllBtn.textContent = "Play All 3 Sounds  [Space]";
        replayAllBtn.classList.add("btn-pulse-attn");
        return;
      }
      if (!res.ok) {
        fallbackSlots[i].textContent = `${opt.phoneme} (${opt.cue.split(" (")[0]})`;
        fallbackSlots[i].hidden = false;
      }
      cardEls[i].classList.remove("is-playing");
      if (i < options.length - 1) {
        const cont = await pauseMs(320, mySeq);
        if (!cont) return;
      }
    }

    if (!destroyed && mySeq === seqId) {
      clearPlaying();
      replayAllBtn.textContent = "Replay All 3 Sounds  [Space]";
    }
  };

  replayAllBtn.addEventListener("click", playSequence);

  const choose = (idx) => {
    if (resolved || destroyed) return;
    seqId += 1;
    audio.stop();
    clearPlaying();
    resolved = true;

    const opt = options[idx];
    for (const b of chooseBtns) b.disabled = true;

    if (opt.id === letter.id) {
      cardEls[idx].classList.add("tile-correct");
      feedbackSlot.innerHTML = "";
      const msg = el("div", "feedback-banner feedback-good");
      msg.appendChild(el("strong", "", { text: `Correct: ${letter.phoneme}` }));
      if (settings.showLetterNames) {
        msg.appendChild(el("span", "", { text: ` · ${letter.name}` }));
      }
      feedbackSlot.appendChild(msg);
      setTimeout(() => {
        if (!destroyed) onGrade("good");
      }, 680);
    } else {
      missedOnce = true;
      cardEls[idx].classList.add("tile-wrong");
      const rightIdx = options.findIndex((o) => o.id === letter.id);
      if (rightIdx >= 0) {
        cardEls[rightIdx].classList.add("tile-reveal-correct");
      }
      audio.playLetter(letter);

      feedbackSlot.innerHTML = "";
      const banner = el("div", "feedback-banner feedback-miss");
      banner.appendChild(el("div", "", {
        html: `Not quite — <strong>${getGlyphForForm(letter, card.form)}</strong> is Sound #${rightIdx + 1} (${letter.phoneme} ${letter.cue})${settings.showLetterNames ? ` · ${letter.name}` : ""}.`
      }));
      const contBtn = el("button", "btn btn-terracotta", {
        type: "button",
        text: "Continue (Re-queue)  [Enter]",
        onClick: () => onGrade("again")
      });
      feedbackSlot.appendChild(banner);
      feedbackSlot.appendChild(contBtn);
    }
  };

  options.forEach((opt, idx) => {
    const row = el("div", "sound-match-card");

    const listenBtn = el("button", "btn btn-secondary sound-listen-btn", {
      type: "button",
      "aria-label": `Listen to sound ${idx + 1}`,
      onClick: () => playSingle(idx)
    });
    listenBtn.appendChild(el("span", "sound-listen-icon", { "aria-hidden": "true", text: "🔊" }));
    listenBtn.appendChild(el("span", "sound-listen-label", { text: "Listen" }));

    const chooseBtn = el("button", "sound-choose-btn", {
      type: "button",
      "aria-label": `Choose sound ${idx + 1}`,
      onClick: () => choose(idx)
    });
    chooseBtn.appendChild(el("span", "sound-num-badge", { text: String(idx + 1) }));
    chooseBtn.appendChild(el("span", "sound-choose-text", { text: `Choose Sound ${idx + 1}` }));
    const fb = el("span", "sound-fallback-cue");
    fb.hidden = true;
    chooseBtn.appendChild(fb);
    chooseBtn.appendChild(el("span", "sound-key-hint", { text: `[${idx + 1}]` }));

    row.appendChild(listenBtn);
    row.appendChild(chooseBtn);
    cardEls.push(row);
    listenBtns.push(listenBtn);
    chooseBtns.push(chooseBtn);
    fallbackSlots.push(fb);
    listEl.appendChild(row);
  });

  stage.appendChild(listEl);
  stage.appendChild(feedbackSlot);
  container.appendChild(stage);

  // Auto-play 1 -> 2 -> 3 on mount
  playSequence();

  return {
    handleKey(e) {
      if (e.code === "Space" || e.key === "r" || e.key === "R") {
        e.preventDefault();
        if (resolved && missedOnce && e.code === "Space") {
          onGrade("again");
        } else {
          playSequence();
        }
        return true;
      }
      if (!resolved && /^[1-3]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (options[idx]) {
          e.preventDefault();
          choose(idx);
          return true;
        }
      }
      if (resolved && missedOnce && e.key === "Enter") {
        e.preventDefault();
        onGrade("again");
        return true;
      }
      return false;
    },
    cleanup() {
      destroyed = true;
      seqId += 1;
      audio.stop();
    }
  };
}

/**
 * Mode 2c: Sound Check (Binary Yes / No Audio Verification)
 * Shows one Greek glyph, plays one sound (50% match, 50% lookalike), asks Yes / No.
 */
export function renderSoundCheckDrill(container, { card, letter, allLetters, cards, settings, audio, portName, onGrade }) {
  container.innerHTML = "";
  let resolved = false;
  let missedOnce = false;
  let destroyed = false;

  const isMatch = Math.random() < 0.5;
  const distractor = selectDistractors(letter, allLetters, cards, 1)[0];
  const playedLetter = isMatch || !distractor ? letter : distractor;
  const actualIsMatch = playedLetter.id === letter.id;

  const stage = el("section", "drill-card drill-sound-check");

  const meta = el("div", "drill-meta");
  meta.appendChild(el("span", "badge badge-mode", { text: "Sound Check" }));
  meta.appendChild(el("span", "badge badge-form", { text: getFormLabel(card.form) }));
  meta.appendChild(el("span", "badge badge-port", { text: portName }));
  meta.appendChild(el("span", "badge badge-practice", { text: "Just for practice" }));
  stage.appendChild(meta);

  stage.appendChild(el("p", "drill-prompt", { text: "Does this letter make this sound?" }));
  stage.appendChild(el("p", "practice-note", { text: "Just for practice — wins and misses here do not change mastery streaks." }));

  const glyphWrap = el("div", `glyph-display ${card.form === "paired" ? "glyph-paired" : "glyph-single"}`);
  glyphWrap.appendChild(el("span", "greek-glyph", { text: getGlyphForForm(letter, card.form) }));
  stage.appendChild(glyphWrap);

  const audioBar = el("div", "dictation-audio-bar");
  const playBtn = el("button", "btn btn-primary btn-audio-hero", {
    type: "button",
    text: "🔊 Replay Sound  [Space]"
  });
  audioBar.appendChild(playBtn);
  stage.appendChild(audioBar);

  const fallbackSlot = el("div", "dictation-cue-slot");
  stage.appendChild(fallbackSlot);

  const tryPlay = async () => {
    if (destroyed) return;
    playBtn.classList.add("is-playing-btn");
    const res = await audio.playLetterUntilEnded(playedLetter);
    if (destroyed) return;
    playBtn.classList.remove("is-playing-btn");
    if (!res.ok && (res.reason === "missing" || res.reason === "unsupported")) {
      fallbackSlot.innerHTML = "";
      fallbackSlot.appendChild(buildMissingAudioBadge(playedLetter));
      fallbackSlot.appendChild(buildCueBlock(playedLetter, false, { showNote: false }));
    }
  };
  playBtn.addEventListener("click", tryPlay);

  const actions = el("div", "grade-row sound-check-actions");
  const noBtn = el("button", "btn grade-btn sound-check-no", {
    type: "button",
    onClick: () => answer(false)
  });
  noBtn.appendChild(el("span", "grade-label", { text: "No" }));
  noBtn.appendChild(el("span", "grade-sub", { text: "Different sound  [1]" }));

  const yesBtn = el("button", "btn grade-btn sound-check-yes", {
    type: "button",
    onClick: () => answer(true)
  });
  yesBtn.appendChild(el("span", "grade-label", { text: "Yes" }));
  yesBtn.appendChild(el("span", "grade-sub", { text: "Matches  [2]" }));

  actions.appendChild(noBtn);
  actions.appendChild(yesBtn);
  stage.appendChild(actions);

  const feedbackSlot = el("div", "drill-feedback-slot");
  stage.appendChild(feedbackSlot);
  container.appendChild(stage);

  const answer = (userSaidYes) => {
    if (resolved || destroyed) return;
    resolved = true;
    noBtn.disabled = true;
    yesBtn.disabled = true;
    audio.stop();

    const correct = userSaidYes === actualIsMatch;
    const chosenBtn = userSaidYes ? yesBtn : noBtn;
    const otherBtn = userSaidYes ? noBtn : yesBtn;
    if (correct) {
      chosenBtn.classList.add("tile-correct");
      otherBtn.classList.add("tile-dim");
      feedbackSlot.innerHTML = "";
      const msg = el("div", "feedback-banner feedback-good");
      if (actualIsMatch) {
        msg.appendChild(el("strong", "", { text: `Yes — ${letter.phoneme}` }));
        if (settings.showLetterNames) msg.appendChild(el("span", "", { text: ` · ${letter.name}` }));
      } else {
        msg.appendChild(el("strong", "", {
          text: `Right! That played ${playedLetter.phoneme}; ${getGlyphForForm(letter, card.form)} is ${letter.phoneme}.`
        }));
      }
      feedbackSlot.appendChild(msg);
      setTimeout(() => {
        if (!destroyed) onGrade("good");
      }, 820);
    } else {
      missedOnce = true;
      chosenBtn.classList.add("tile-wrong");
      otherBtn.classList.add("tile-reveal-correct");
      audio.playLetter(letter);
      feedbackSlot.innerHTML = "";
      const banner = el("div", "feedback-banner feedback-miss");
      banner.appendChild(el("div", "", {
        html: actualIsMatch
          ? `That <strong>did</strong> match — <strong>${getGlyphForForm(letter, card.form)}</strong> is ${letter.phoneme} (${letter.cue}).`
          : `That played <strong>${playedLetter.phoneme}</strong>, not <strong>${getGlyphForForm(letter, card.form)}</strong> (${letter.phoneme} ${letter.cue}).`
      }));
      const contBtn = el("button", "btn btn-terracotta", {
        type: "button",
        text: "Continue  [Enter]",
        onClick: () => onGrade("again")
      });
      feedbackSlot.appendChild(banner);
      feedbackSlot.appendChild(contBtn);
    }
  };

  // Auto-play on mount
  tryPlay();

  return {
    handleKey(e) {
      if (e.code === "Space" || e.key === "r" || e.key === "R") {
        e.preventDefault();
        if (resolved && missedOnce && e.code === "Space") {
          onGrade("again");
        } else {
          tryPlay();
        }
        return true;
      }
      if (!resolved && e.key === "1") { e.preventDefault(); answer(false); return true; }
      if (!resolved && e.key === "2") { e.preventDefault(); answer(true); return true; }
      if (resolved && missedOnce && e.key === "Enter") {
        e.preventDefault();
        onGrade("again");
        return true;
      }
      return false;
    },
    cleanup() {
      destroyed = true;
      audio.stop();
    }
  };
}

/**
 * Mode 2: Dictation Tile (Phoneme -> Letter)
 */
export function renderDictationDrill(container, { card, letter, allLetters, cards, settings, audio, portName, onGrade }) {
  container.innerHTML = "";
  let resolved = false;
  let missedOnce = false;
  let cueShown = false;

  const tileCount = allLetters.length >= 6 ? 6 : Math.max(4, allLetters.length);
  const distractors = selectDistractors(letter, allLetters, cards, tileCount - 1);
  const options = shuffle([letter, ...distractors]);

  const stage = el("section", "drill-card drill-dictation");

  const meta = el("div", "drill-meta");
  meta.appendChild(el("span", "badge badge-mode", { text: "Dictation Tile" }));
  meta.appendChild(el("span", "badge badge-form", { text: getFormLabel(card.form) }));
  meta.appendChild(el("span", "badge badge-port", { text: portName }));
  stage.appendChild(meta);

  stage.appendChild(buildStreakMeter(card, "p2l"));
  stage.appendChild(el("p", "drill-prompt", { text: "Listen to the sound and pick the matching Greek letter." }));

  const audioControls = el("div", "dictation-audio-bar");
  const playBtn = el("button", "btn btn-primary btn-audio-hero", {
    type: "button",
    text: "Play / Replay Sound  [Space]"
  });
  const cueToggleBtn = el("button", "btn btn-ghost btn-sm", {
    type: "button",
    text: "Show Cue"
  });
  audioControls.appendChild(playBtn);
  audioControls.appendChild(cueToggleBtn);
  stage.appendChild(audioControls);

  const cueSlot = el("div", "dictation-cue-slot");
  stage.appendChild(cueSlot);

  const renderCue = (missingAudio = false) => {
    cueSlot.innerHTML = "";
    if (missingAudio) {
      cueSlot.appendChild(buildMissingAudioBadge(letter));
    }
    cueSlot.appendChild(buildCueBlock(letter, false, { showNote: false }));
    cueShown = true;
    cueToggleBtn.hidden = true;
  };

  cueToggleBtn.addEventListener("click", () => renderCue(false));

  const tryPlay = async () => {
    const res = await audio.playLetter(letter);
    if (!res.ok) {
      renderCue(res.reason === "missing" || res.reason === "unsupported");
    }
  };
  playBtn.addEventListener("click", tryPlay);

  const grid = el("div", `tile-grid tile-grid-${options.length >= 6 ? "6" : "4"}`);
  const tileButtons = new Map();
  const feedbackSlot = el("div", "drill-feedback-slot");

  const choose = (optLetter) => {
    if (resolved) return;
    const btn = tileButtons.get(optLetter.id);

    if (optLetter.id === letter.id) {
      resolved = true;
      btn.classList.add("tile-correct");
      for (const b of tileButtons.values()) b.disabled = true;

      if (!missedOnce) {
        feedbackSlot.innerHTML = "";
        const msg = el("div", "feedback-banner feedback-good");
        msg.appendChild(el("strong", "", { text: `Exact match: ${letter.phoneme}` }));
        if (settings.showLetterNames) {
          msg.appendChild(el("span", "", { text: ` (${letter.name})` }));
        }
        feedbackSlot.appendChild(msg);
        setTimeout(() => onGrade("good"), 650);
      } else {
        onGrade("again");
      }
    } else {
      missedOnce = true;
      resolved = true;
      btn.classList.add("tile-wrong");
      const correctBtn = tileButtons.get(letter.id);
      if (correctBtn) correctBtn.classList.add("tile-reveal-correct");
      for (const b of tileButtons.values()) b.disabled = true;

      feedbackSlot.innerHTML = "";
      const banner = el("div", "feedback-banner feedback-miss");
      banner.appendChild(el("div", "", {
        html: `Not quite — that sound is <strong>${getGlyphForForm(letter, card.form)}</strong> (${letter.phoneme} ${letter.cue})${settings.showLetterNames ? ` · ${letter.name}` : ""}.`
      }));
      const contBtn = el("button", "btn btn-terracotta", {
        type: "button",
        text: "Continue (Re-queue)  [Enter]",
        onClick: () => onGrade("again")
      });
      feedbackSlot.appendChild(banner);
      feedbackSlot.appendChild(contBtn);
    }
  };

  options.forEach((optLetter, idx) => {
    const tile = el("button", "choice-tile", {
      type: "button",
      "aria-label": `Option ${idx + 1}`,
      onClick: () => choose(optLetter)
    });
    tile.appendChild(el("span", "tile-key", { text: String(idx + 1) }));
    const glyphText = card.form === "paired"
      ? `${optLetter.upper} ${optLetter.lower}`
      : getGlyphForForm(optLetter, card.form);
    tile.appendChild(el("span", `greek-glyph tile-glyph ${card.form === "paired" ? "tile-glyph-paired" : ""}`, { text: glyphText }));
    tileButtons.set(optLetter.id, tile);
    grid.appendChild(tile);
  });

  stage.appendChild(grid);
  stage.appendChild(feedbackSlot);
  container.appendChild(stage);

  // Auto-play on mount (falls back cleanly to cue display if missing or blocked)
  tryPlay();

  return {
    handleKey(e) {
      if (e.code === "Space" || e.key === "r" || e.key === "R") {
        e.preventDefault();
        tryPlay();
        return true;
      }
      if (!resolved && /^[1-6]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (options[idx]) {
          e.preventDefault();
          choose(options[idx]);
          return true;
        }
      }
      if (resolved && missedOnce && (e.key === "Enter" || e.code === "Space")) {
        e.preventDefault();
        onGrade("again");
        return true;
      }
      return false;
    }
  };
}

/**
 * Mode 3: Case Match (Majuscule <-> Minuscule)
 * Pure visual wiring — no audio required.
 */
export function renderCaseMatchDrill(container, { card, letter, allLetters, cards, settings, portName, onGrade }) {
  container.innerHTML = "";
  let resolved = false;
  let missedOnce = false;

  // Determine prompt form and target opposite-case form
  let promptForm;
  let targetForm;
  if (card.form === "upper") {
    promptForm = "upper";
    targetForm = letter.final ? (Math.random() < 0.35 ? "final" : "lower") : "lower";
  } else if (card.form === "lower") {
    promptForm = "lower";
    targetForm = "upper";
  } else if (card.form === "final") {
    promptForm = "final";
    targetForm = "upper";
  } else {
    if (Math.random() < 0.5) {
      promptForm = "upper";
      targetForm = "lower";
    } else {
      promptForm = "lower";
      targetForm = "upper";
    }
  }

  const promptText = promptForm === "upper"
    ? "Select its matching lowercase (minuscule) partner."
    : promptForm === "final"
      ? "Select the uppercase (majuscule) partner for this final form."
      : "Select its matching uppercase (majuscule) partner.";

  const distractors = selectDistractors(letter, allLetters, cards, 3);
  const options = shuffle([letter, ...distractors]);

  const stage = el("section", "drill-card drill-case-match");

  const meta = el("div", "drill-meta");
  meta.appendChild(el("span", "badge badge-mode", { text: "Case Match" }));
  meta.appendChild(el("span", "badge badge-form", { text: `${getFormLabel(promptForm)} → ${getFormLabel(targetForm)}` }));
  meta.appendChild(el("span", "badge badge-port", { text: portName }));
  meta.appendChild(el("span", "badge badge-practice", { text: "Just for practice" }));
  stage.appendChild(meta);

  stage.appendChild(el("p", "drill-prompt", { text: promptText }));
  stage.appendChild(el("p", "practice-note", { text: "Just for practice — wins and misses here do not change mastery streaks." }));

  const glyphWrap = el("div", "glyph-display glyph-single");
  glyphWrap.appendChild(el("span", "greek-glyph", { text: getGlyphForForm(letter, promptForm) }));
  stage.appendChild(glyphWrap);

  const grid = el("div", "tile-grid tile-grid-4");
  const tileButtons = new Map();
  const feedbackSlot = el("div", "drill-feedback-slot");

  const choose = (optLetter) => {
    if (resolved) return;
    const btn = tileButtons.get(optLetter.id);

    if (optLetter.id === letter.id) {
      resolved = true;
      btn.classList.add("tile-correct");
      for (const b of tileButtons.values()) b.disabled = true;

      feedbackSlot.innerHTML = "";
      const msg = el("div", "feedback-banner feedback-good");
      msg.appendChild(el("strong", "", {
        text: `${getGlyphForForm(letter, promptForm)} ↔ ${getGlyphForForm(letter, targetForm)}  (${letter.phoneme})`
      }));
      if (settings.showLetterNames) {
        msg.appendChild(el("span", "", { text: ` · ${letter.name}` }));
      }
      feedbackSlot.appendChild(msg);
      setTimeout(() => onGrade("good"), 650);
    } else {
      missedOnce = true;
      resolved = true;
      btn.classList.add("tile-wrong");
      const correctBtn = tileButtons.get(letter.id);
      if (correctBtn) correctBtn.classList.add("tile-reveal-correct");
      for (const b of tileButtons.values()) b.disabled = true;

      feedbackSlot.innerHTML = "";
      const banner = el("div", "feedback-banner feedback-miss");
      banner.appendChild(el("div", "", {
        html: `Pair is <strong>${getGlyphForForm(letter, promptForm)} ↔ ${getGlyphForForm(letter, targetForm)}</strong> (${letter.phoneme})${settings.showLetterNames ? ` · ${letter.name}` : ""}.`
      }));
      const contBtn = el("button", "btn btn-terracotta", {
        type: "button",
        text: "Continue  [Enter]",
        onClick: () => onGrade("again")
      });
      feedbackSlot.appendChild(banner);
      feedbackSlot.appendChild(contBtn);
    }
  };

  options.forEach((optLetter, idx) => {
    const tile = el("button", "choice-tile", {
      type: "button",
      "aria-label": `Option ${idx + 1}`,
      onClick: () => choose(optLetter)
    });
    tile.appendChild(el("span", "tile-key", { text: String(idx + 1) }));
    const glyph = targetForm === "upper"
      ? optLetter.upper
      : targetForm === "final" && optLetter.final
        ? optLetter.final
        : optLetter.lower;
    tile.appendChild(el("span", "greek-glyph tile-glyph", { text: glyph }));
    tileButtons.set(optLetter.id, tile);
    grid.appendChild(tile);
  });

  stage.appendChild(grid);
  stage.appendChild(feedbackSlot);
  container.appendChild(stage);

  return {
    handleKey(e) {
      if (!resolved && /^[1-4]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (options[idx]) {
          e.preventDefault();
          choose(options[idx]);
          return true;
        }
      }
      if (resolved && missedOnce && (e.key === "Enter" || e.code === "Space")) {
        e.preventDefault();
        onGrade("again");
        return true;
      }
      return false;
    }
  };
}

/**
 * Mode 4: Blending Board (Continuous Decoding)
 */
export function renderBlendingBoard(container, { blends, unlockedPorts, lettersById, audio, onReturnToMap }) {
  container.innerHTML = "";

  const available = blends.filter((b) => unlockedPorts.includes(b.minPort));
  if (unlockedPorts.length < 2 || available.length === 0) {
    const locked = el("section", "card empty-state-card");
    locked.appendChild(el("h2", "", { text: "Blending Board Unlocks at Port 2" }));
    locked.appendChild(el("p", "", {
      text: "Master enough letters in Athens (Port 1) to unlock Corinth and open the continuous decoding board. You can also toggle Unlock All Ports in Settings."
    }));
    locked.appendChild(el("button", "btn btn-primary", {
      type: "button",
      text: "Return to Harbor Map",
      onClick: onReturnToMap
    }));
    container.appendChild(locked);
    return { handleKey: () => false };
  }

  let lengthFilter = "all"; // all | 2 | 3
  let portFilter = "all";   // all | 1..5
  let index = 0;
  let blendValue = 0; // 0 = separated, 100 = blended
  let hintOpen = false;
  let filteredList = [...available];

  const wrap = el("section", "blending-view");
  const layout = el("div", "study-layout");
  const sidebar = el("aside", "study-sidebar");
  const stage = el("div", "study-stage");

  sidebar.appendChild(el("button", "btn btn-ghost btn-sm study-back-btn", {
    type: "button",
    text: "← Back to Map",
    onClick: onReturnToMap
  }));

  const titleGroup = el("div", "study-sidebar-section");
  titleGroup.appendChild(el("h1", "study-sidebar-title", { text: "Blending Board" }));
  titleGroup.appendChild(el("p", "study-sidebar-note", {
    text: "Tap letters to hear sounds, then slide together left-to-right."
  }));
  sidebar.appendChild(titleGroup);

  const lengthSection = el("div", "study-sidebar-section");
  lengthSection.appendChild(el("div", "study-sidebar-heading", { text: "Syllable Length" }));
  const lengthGroup = el("div", "pill-group blend-length-group");

  const portSection = el("div", "study-sidebar-section");
  portSection.appendChild(el("label", "study-sidebar-heading", {
    for: "blend-port-filter",
    text: "Port"
  }));
  const portSelect = el("select", "select-input", {
    id: "blend-port-filter",
    name: "blendPortFilter",
    "aria-label": "Filter by port"
  });
  portSelect.appendChild(el("option", "", { value: "all", text: "All Unlocked Ports" }));
  for (const p of unlockedPorts) {
    portSelect.appendChild(el("option", "", { value: String(p), text: `Port ${p} only` }));
  }

  const lengthBtns = {};
  for (const [val, label] of [["all", "All"], ["2", "2 Letters"], ["3", "3 Letters"]]) {
    const btn = el("button", "pill-btn", {
      type: "button",
      text: label,
      onClick: () => {
        lengthFilter = val;
        index = 0;
        applyFilters();
      }
    });
    lengthBtns[val] = btn;
    lengthGroup.appendChild(btn);
  }
  portSelect.addEventListener("change", () => {
    portFilter = portSelect.value;
    index = 0;
    applyFilters();
  });

  lengthSection.appendChild(lengthGroup);
  portSection.appendChild(portSelect);
  sidebar.appendChild(lengthSection);
  sidebar.appendChild(portSection);

  const boardCard = el("div", "card blending-card");
  stage.appendChild(boardCard);
  layout.appendChild(sidebar);
  layout.appendChild(stage);
  wrap.appendChild(layout);
  container.appendChild(wrap);

  function applyFilters() {
    for (const [val, btn] of Object.entries(lengthBtns)) {
      btn.classList.toggle("active", val === lengthFilter);
    }
    filteredList = available.filter((b) => {
      if (lengthFilter !== "all" && b.glyphs.length !== Number(lengthFilter)) return false;
      if (portFilter !== "all" && b.minPort !== Number(portFilter)) return false;
      return true;
    });
    if (index >= filteredList.length) index = 0;
    hintOpen = false;
    blendValue = 0;
    renderCurrent();
  }

  function renderCurrent() {
    boardCard.innerHTML = "";
    if (filteredList.length === 0) {
      boardCard.appendChild(el("p", "muted-text", { text: "No syllables match this filter yet. Try another port or length." }));
      return;
    }

    const item = filteredList[index];
    const topRow = el("div", "drill-meta");
    topRow.appendChild(el("span", "badge badge-port", { text: `Port ${item.minPort}` }));
    topRow.appendChild(el("span", "badge badge-form", { text: `${item.glyphs.length} Letters` }));
    topRow.appendChild(el("span", "badge badge-interval", { text: `${index + 1} / ${filteredList.length}` }));
    boardCard.appendChild(topRow);

    const tileStage = el("div", "blend-stage");
    const tileTrack = el("div", "blend-track");
    const updateGap = () => {
      const gapPx = Math.round(44 - (blendValue / 100) * 42);
      tileTrack.style.setProperty("--blend-gap", `${gapPx}px`);
      const merged = blendValue >= 75;
      tileTrack.classList.toggle("is-blended", merged);
      const blendShortcut = item.audioFile ? "[B]" : "[Space]";
      toggleBtn.textContent = merged ? `Separate Tiles  ${blendShortcut}` : `Blend Together  ${blendShortcut}`;
    };

    const letterFeedback = el("div", "blend-letter-readout", {
      text: "Tap any tile to hear its phoneme"
    });

    item.glyphs.forEach((glyph, i) => {
      const letterId = item.letters[i];
      const letterObj = lettersById[letterId];
      const tile = el("button", "blend-tile", {
        type: "button",
        onClick: async () => {
          tile.classList.remove("tile-pulse");
          void tile.offsetWidth;
          tile.classList.add("tile-pulse");
          if (letterObj) {
            const res = await audio.playLetter(letterObj);
            letterFeedback.textContent = res.ok
              ? `${glyph}  →  ${letterObj.phoneme}`
              : `${glyph}  →  ${letterObj.phoneme} (${letterObj.cue}) — audio missing`;
          }
        }
      });
      tile.appendChild(el("span", "greek-glyph", { text: glyph }));
      if (letterId === "sigma" && glyph === "ς") {
        tile.appendChild(el("span", "blend-tile-tag", { text: "final" }));
      }
      tileTrack.appendChild(tile);
    });

    tileStage.appendChild(tileTrack);
    boardCard.appendChild(tileStage);
    boardCard.appendChild(letterFeedback);

    // Slider & Blend/Separate button
    const sliderRow = el("div", "blend-slider-row");
    sliderRow.appendChild(el("span", "slider-end", { text: "Apart" }));
    const slider = el("input", "blend-slider", {
      type: "range",
      id: "blend-slider",
      name: "blendSlider",
      min: "0",
      max: "100",
      value: String(blendValue),
      "aria-label": "Slide letters together to blend"
    });
    sliderRow.appendChild(slider);
    sliderRow.appendChild(el("span", "slider-end", { text: "Blended" }));
    boardCard.appendChild(sliderRow);

    const toggleBtn = el("button", "btn btn-secondary", { type: "button" });
    toggleBtn.addEventListener("click", () => {
      blendValue = blendValue >= 75 ? 0 : 100;
      slider.value = String(blendValue);
      updateGap();
    });
    slider.addEventListener("input", () => {
      blendValue = Number(slider.value);
      updateGap();
    });
    updateGap();

    // Pronunciation Hint
    const hintSlot = el("div", "blend-hint-slot");
    const revealHintBtn = el("button", "btn btn-primary", {
      type: "button",
      text: hintOpen ? "Hide Pronunciation Hint" : "Reveal Pronunciation Hint"
    });
    const renderHint = () => {
      hintSlot.innerHTML = "";
      if (hintOpen) {
        const box = el("div", "blend-hint-box");
        box.appendChild(el("div", "blend-guide", { text: item.guide }));
        box.appendChild(el("div", "blend-phonemes", { text: item.phonemes }));
        box.appendChild(el("div", "cue-note", { text: item.hint }));
        hintSlot.appendChild(box);
      }
      revealHintBtn.textContent = hintOpen ? "Hide Pronunciation Hint" : "Reveal Pronunciation Hint";
    };
    revealHintBtn.addEventListener("click", () => {
      hintOpen = !hintOpen;
      renderHint();
    });
    renderHint();

    const controlsRow = el("div", "blend-controls-row");
    if (item.audioFile) {
      const playBlendBtn = el("button", "btn btn-terracotta", {
        type: "button",
        text: "🔊 Play Syllable  [Space]",
        onClick: async () => {
          const res = await audio.playBlend(item);
          if (res.ok) {
            letterFeedback.textContent = `${item.greek}  →  ${item.guide} (${item.phonemes})`;
          } else {
            letterFeedback.textContent = `${item.greek}  →  ${item.guide} (${item.phonemes}) — audio missing`;
          }
        }
      });
      controlsRow.appendChild(playBlendBtn);
    }
    controlsRow.appendChild(toggleBtn);
    controlsRow.appendChild(revealHintBtn);
    boardCard.appendChild(controlsRow);
    boardCard.appendChild(hintSlot);

    // Navigation
    const navRow = el("div", "blend-nav-row");
    navRow.appendChild(el("button", "btn btn-ghost", {
      type: "button",
      text: "← Previous",
      onClick: () => {
        index = (index - 1 + filteredList.length) % filteredList.length;
        hintOpen = false;
        blendValue = 0;
        renderCurrent();
      }
    }));
    navRow.appendChild(el("button", "btn btn-ghost", {
      type: "button",
      text: "Shuffle",
      onClick: () => {
        filteredList = shuffle(filteredList);
        index = 0;
        hintOpen = false;
        blendValue = 0;
        renderCurrent();
      }
    }));
    navRow.appendChild(el("button", "btn btn-ghost", {
      type: "button",
      text: "Next →",
      onClick: () => {
        index = (index + 1) % filteredList.length;
        hintOpen = false;
        blendValue = 0;
        renderCurrent();
      }
    }));
    boardCard.appendChild(navRow);
  }

  applyFilters();

  return {
    handleKey(e) {
      if (filteredList.length === 0) return false;
      const current = filteredList[index];
      const toggleBlend = () => {
        blendValue = blendValue >= 75 ? 0 : 100;
        const slider = boardCard.querySelector(".blend-slider");
        if (slider) {
          slider.value = String(blendValue);
          slider.dispatchEvent(new Event("input"));
        }
      };
      if (e.code === "Space") {
        e.preventDefault();
        if (current && current.audioFile) {
          audio.playBlend(current);
        } else {
          toggleBlend();
        }
        return true;
      }
      if (e.key === "b" || e.key === "B") {
        e.preventDefault();
        toggleBlend();
        return true;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        index = (index + 1) % filteredList.length;
        hintOpen = false;
        blendValue = 0;
        renderCurrent();
        return true;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        index = (index - 1 + filteredList.length) % filteredList.length;
        hintOpen = false;
        blendValue = 0;
        renderCurrent();
        return true;
      }
      return false;
    }
  };
}
