/**
 * Stathmos — SRS Engine (SM-2 / Leitner Hybrid) & Paired-to-Split Promotion
 * Pure, deterministic ES module with zero DOM dependencies.
 */

export const PORTS = [
  {
    id: 1,
    name: "Athens",
    greekName: "ΑΘΗΝΑΙ",
    subtitle: "Vowels & Familiar Anchors",
    description: "Begin with clean Greek vowels and consonants that look and sound like old friends.",
    x: 110,
    y: 175,
    labelPos: "below",
    labelOffset: { x: 0, y: 42 }
  },
  {
    id: 2,
    name: "Corinth",
    greekName: "ΚΟΡΙΝΘΟΣ",
    subtitle: "False Friends",
    description: "Rewire Latin habits on Η, Ν, Ρ, Β, and Χ—letters that wear familiar disguises.",
    x: 280,
    y: 245,
    labelPos: "below",
    labelOffset: { x: 0, y: 42 }
  },
  {
    id: 3,
    name: "Ephesus",
    greekName: "ΕΦΕΣΟΣ",
    subtitle: "Soft & Flowing",
    description: "Sail east across the Aegean to master liquids, nasals, stops, and final sigma (ς).",
    x: 455,
    y: 155,
    labelPos: "above",
    labelOffset: { x: 0, y: -34 }
  },
  {
    id: 4,
    name: "Alexandria",
    greekName: "ΑΛΕΞΑΝΔΡΕΙΑ",
    subtitle: "Aspirated & Rare",
    description: "Unlock breathy consonants, hard gamma, rounded upsilon, and the wide-open omega.",
    x: 630,
    y: 255,
    labelPos: "below",
    labelOffset: { x: 0, y: 42 }
  },
  {
    id: 5,
    name: "Delphi",
    greekName: "ΔΕΛΦΟΙ",
    subtitle: "Double Consonants",
    description: "Master the three crisp double-consonant glyphs before the bonus diphthong crossing.",
    x: 805,
    y: 145,
    labelPos: "above",
    labelOffset: { x: 0, y: -34 }
  },
  {
    id: 6,
    name: "Patmos",
    greekName: "ΠΑΤΜΟΣ",
    subtitle: "Vowel Diphthongs",
    description: "Master the 8 Classical & Biblical Greek vowel combinations that form single blended sounds.",
    x: 970,
    y: 230,
    labelPos: "below",
    labelOffset: { x: 0, y: 42 }
  }
];

export const DEFAULT_SETTINGS = {
  showLetterNames: false,
  newCardsPerDay: 4,
  unlockAllPorts: false
};

export const MAX_INTERVAL_EARLY_REPS = 7;
export const MATURE_REPS_THRESHOLD = 5;
export const MAX_INTERVAL_DAYS = 30;

export function getTodayISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysISO(isoDate, days) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function createCard({ id, letterId, form, state = "new", intervalDays = 0, ease = 2.5, dueDate = null, reps = 0, missCount = 0 }) {
  return {
    id,
    letterId,
    form,
    state,
    intervalDays,
    ease,
    dueDate,
    reps,
    missCount
  };
}

export function createInitialCards(letters) {
  const cards = {};
  for (const letter of letters) {
    const id = `${letter.id}:paired`;
    cards[id] = createCard({
      id,
      letterId: letter.id,
      form: "paired",
      state: "new",
      intervalDays: 0,
      ease: 2.5,
      dueDate: null,
      reps: 0,
      missCount: 0
    });
  }
  return cards;
}

export function isEarlyReview(card, todayStr = getTodayISO()) {
  return Boolean(card && card.state !== "new" && card.dueDate && todayStr < card.dueDate);
}

export function computeNextInterval(card, grade, todayStr = getTodayISO()) {
  if (grade === "again") {
    return 0;
  }
  if (isEarlyReview(card, todayStr)) {
    return Math.min(MAX_INTERVAL_DAYS, Math.max(1, card.intervalDays));
  }
  let raw;
  if (grade === "hard") {
    raw = Math.max(1, Math.round(card.intervalDays * 1.2));
  } else if (card.reps === 0) {
    raw = 1;
  } else if (card.reps === 1) {
    raw = 3;
  } else {
    raw = Math.max(card.intervalDays + 1, Math.round(card.intervalDays * card.ease));
  }
  const nextReps = card.reps + 1;
  const cap = nextReps < MATURE_REPS_THRESHOLD ? MAX_INTERVAL_EARLY_REPS : MAX_INTERVAL_DAYS;
  return Math.min(cap, raw);
}

export function previewIntervals(card, todayStr = getTodayISO()) {
  return {
    again: 0,
    hard: computeNextInterval(card, "hard", todayStr),
    good: computeNextInterval(card, "good", todayStr),
    isEarly: isEarlyReview(card, todayStr)
  };
}

export function formatInterval(days) {
  if (days <= 0) return "Now";
  if (days === 1) return "1d";
  if (days >= 30) {
    const months = (days / 30).toFixed(days % 30 === 0 ? 0 : 1);
    return `${months}mo`;
  }
  return `${days}d`;
}

export function getExpectedSplitForms(letter) {
  return letter.final ? ["upper", "lower", "final"] : ["upper", "lower"];
}

export function reviewCard(cards, cardId, grade, lettersById, todayStr = getTodayISO()) {
  const existing = cards[cardId];
  if (!existing) {
    throw new Error(`Card not found: ${cardId}`);
  }
  const letter = lettersById[existing.letterId];
  if (!letter) {
    throw new Error(`Letter not found for card ${cardId}: ${existing.letterId}`);
  }

  const nextCards = { ...cards };
  const prevState = existing.state;
  const early = isEarlyReview(existing, todayStr);
  const intervalDays = computeNextInterval(existing, grade, todayStr);

  let nextEase = existing.ease;
  let nextReps = existing.reps;
  let nextMissCount = existing.missCount;
  let nextState = existing.state;
  let dueDate = todayStr;
  let requeue = false;
  let promoted = false;
  let newlyMastered = false;
  const spawnedIds = [];

  if (grade === "again") {
    nextEase = Math.max(1.3, Number((existing.ease - 0.2).toFixed(2)));
    nextReps = 0;
    nextMissCount = existing.missCount + 1;
    nextState = existing.form === "paired" ? "learning" : "split";
    dueDate = todayStr;
    requeue = true;
  } else if (early) {
    // Early practice before due date: push out by the same interval from today without inflating reps/interval
    dueDate = addDaysISO(todayStr, intervalDays);
  } else {
    if (grade === "hard") {
      nextEase = Math.max(1.3, Number((existing.ease - 0.1).toFixed(2)));
    }
    nextReps = existing.reps + 1;
    dueDate = addDaysISO(todayStr, intervalDays);

    if (existing.form === "paired") {
      if (intervalDays >= 3) {
        // Auto-Split Promotion: retire paired card and spawn independent form cards
        nextState = "split";
        promoted = true;
        const forms = getExpectedSplitForms(letter);
        const splitDue = addDaysISO(todayStr, 1);
        for (const form of forms) {
          const splitId = `${letter.id}:${form}`;
          spawnedIds.push(splitId);
          if (!nextCards[splitId]) {
            nextCards[splitId] = createCard({
              id: splitId,
              letterId: letter.id,
              form,
              state: "split",
              intervalDays: 1,
              ease: nextEase,
              dueDate: splitDue,
              reps: 1,
              missCount: 0
            });
          }
        }
      } else {
        nextState = "learning";
      }
    } else {
      // Independent Split card
      if (intervalDays >= 14) {
        nextState = "mastered";
        newlyMastered = prevState !== "mastered";
      } else {
        nextState = "split";
      }
    }
  }

  const updatedCard = {
    ...existing,
    state: nextState,
    intervalDays,
    ease: nextEase,
    dueDate,
    reps: nextReps,
    missCount: nextMissCount
  };
  nextCards[cardId] = updatedCard;

  return {
    cards: nextCards,
    updatedCard,
    promoted,
    spawnedIds,
    newlyMastered,
    requeue
  };
}

export function getLetterCards(cards, letter) {
  const result = [];
  const paired = cards[`${letter.id}:paired`];
  if (paired) result.push(paired);
  for (const form of getExpectedSplitForms(letter)) {
    const splitCard = cards[`${letter.id}:${form}`];
    if (splitCard) result.push(splitCard);
  }
  return result;
}

export function getLetterStatus(cards, letter) {
  const forms = getExpectedSplitForms(letter);
  const splitCards = forms.map((f) => cards[`${letter.id}:${f}`]).filter(Boolean);
  const paired = cards[`${letter.id}:paired`];

  if (splitCards.length === forms.length && splitCards.every((c) => c.state === "mastered")) {
    return "mastered";
  }
  if (splitCards.length > 0 || (paired && paired.state === "split")) {
    return "split";
  }
  if (paired && paired.state === "learning") {
    return "learning";
  }
  return "new";
}

export function getLetterMissCount(cards, letter) {
  return getLetterCards(cards, letter).reduce((sum, c) => sum + (c.missCount || 0), 0);
}

export function isLetterPairedReviewed(cards, letterId) {
  const paired = cards[`${letterId}:paired`];
  if (!paired) return false;
  return paired.reps >= 1 || paired.state === "split";
}

export function getUnlockedPorts(cards, letters, settings = DEFAULT_SETTINGS) {
  if (settings && settings.unlockAllPorts) {
    return PORTS.map((p) => p.id);
  }
  const unlocked = [1];
  for (let portId = 1; portId < PORTS.length; portId += 1) {
    const portLetters = letters.filter((l) => l.port === portId);
    const allReviewed = portLetters.length > 0 && portLetters.every((l) => isLetterPairedReviewed(cards, l.id));
    if (allReviewed) {
      unlocked.push(portId + 1);
    } else {
      break;
    }
  }
  return unlocked;
}

export function getPortProgress(cards, letters, portId) {
  const portLetters = letters.filter((l) => l.port === portId);
  let newCount = 0;
  let learningCount = 0;
  let splitCount = 0;
  let masteredCount = 0;
  let pairedReviewedCount = 0;

  for (const letter of portLetters) {
    const status = getLetterStatus(cards, letter);
    if (status === "mastered") masteredCount += 1;
    else if (status === "split") splitCount += 1;
    else if (status === "learning") learningCount += 1;
    else newCount += 1;

    if (isLetterPairedReviewed(cards, letter.id)) {
      pairedReviewedCount += 1;
    }
  }

  return {
    total: portLetters.length,
    newCount,
    learningCount,
    splitCount,
    masteredCount,
    pairedReviewedCount,
    letters: portLetters
  };
}

export function getActiveCards(cards, lettersById, allowedPortIds) {
  const allowed = new Set(allowedPortIds);
  return Object.values(cards).filter((card) => {
    const letter = lettersById[card.letterId];
    if (!letter || !allowed.has(letter.port)) return false;
    // Retired paired cards are replaced by independent split cards
    if (card.form === "paired" && card.state === "split") return false;
    return true;
  });
}

export function buildDailyQueue(cards, letters, settings = DEFAULT_SETTINGS, stats = {}, todayStr = getTodayISO(), options = {}) {
  const lettersById = Object.fromEntries(letters.map((l) => [l.id, l]));
  const letterOrder = Object.fromEntries(letters.map((l, idx) => [l.id, idx]));
  const unlockedPorts = getUnlockedPorts(cards, letters, settings);

  const targetPorts = options.portId != null
    ? (unlockedPorts.includes(options.portId) ? [options.portId] : [])
    : unlockedPorts;

  const active = getActiveCards(cards, lettersById, targetPorts);

  const dueCards = active
    .filter((card) => card.state !== "new" && card.dueDate && card.dueDate <= todayStr)
    .sort((a, b) => {
      if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (b.missCount !== a.missCount) return b.missCount - a.missCount;
      const la = lettersById[a.letterId];
      const lb = lettersById[b.letterId];
      if (la.port !== lb.port) return la.port - lb.port;
      return letterOrder[a.letterId] - letterOrder[b.letterId];
    });

  const introducedToday = stats.lastStudyDate === todayStr ? (stats.introducedToday || 0) : 0;
  const maxNewCap = Math.max(24, letters.length);
  const maxNew = Math.max(1, Math.min(maxNewCap, Number(settings.newCardsPerDay) || DEFAULT_SETTINGS.newCardsPerDay));
  const newRemaining = Math.max(0, maxNew - introducedToday);

  const allNewCards = active
    .filter((card) => card.state === "new")
    .sort((a, b) => {
      const la = lettersById[a.letterId];
      const lb = lettersById[b.letterId];
      if (la.port !== lb.port) return la.port - lb.port;
      return letterOrder[a.letterId] - letterOrder[b.letterId];
    });

  const bypassCap = Boolean(options.ignoreDailyNewCap || options.portId != null);
  const newLimit = bypassCap
    ? (options.portId != null ? allNewCards.length : maxNew)
    : newRemaining;

  const newCards = allNewCards.slice(0, newLimit);
  let queue = [...dueCards, ...newCards];
  let isPracticeExtra = false;
  let isBeyondDailyGoal = newRemaining === 0 && newCards.length > 0;

  if (queue.length === 0 && options.practiceExtra) {
    if (options.practiceMode !== "review-only" && allNewCards.length > 0) {
      const batchLimit = options.portId != null ? allNewCards.length : maxNew;
      queue = allNewCards.slice(0, batchLimit);
      isBeyondDailyGoal = true;
    } else {
      const practiced = active
        .filter((card) => card.state !== "new")
        .sort((a, b) => {
          if (b.missCount !== a.missCount) return b.missCount - a.missCount;
          if (a.intervalDays !== b.intervalDays) return a.intervalDays - b.intervalDays;
          return letterOrder[a.letterId] - letterOrder[b.letterId];
        })
        .slice(0, 10);
      if (practiced.length > 0) {
        queue = practiced;
        isPracticeExtra = true;
      }
    }
  }

  return {
    queue,
    dueCount: dueCards.length,
    newCount: newCards.length,
    availableNewCount: allNewCards.length,
    isPracticeExtra,
    isBeyondDailyGoal
  };
}

export function getMasterySummary(cards, letters) {
  let mastered = 0;
  let split = 0;
  let learning = 0;
  let fresh = 0;

  for (const letter of letters) {
    const status = getLetterStatus(cards, letter);
    if (status === "mastered") mastered += 1;
    else if (status === "split") split += 1;
    else if (status === "learning") learning += 1;
    else fresh += 1;
  }

  return {
    total: letters.length,
    mastered,
    split,
    learning,
    newCount: fresh
  };
}
