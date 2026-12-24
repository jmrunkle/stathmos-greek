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
  unlockAllPorts: false,
  unlockMargin: 2
};

export const PAIRED_STREAK_TARGET = 3;
export const SPLIT_STREAK_TARGET = 2;
export const MASTERY_STREAK_TARGET = PAIRED_STREAK_TARGET;

export function getStreakTarget(cardOrForm) {
  const form = typeof cardOrForm === "string" ? cardOrForm : cardOrForm?.form;
  return form === "paired" ? PAIRED_STREAK_TARGET : SPLIT_STREAK_TARGET;
}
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

export function createCard({
  id,
  letterId,
  form,
  state = "new",
  intervalDays = 0,
  ease = 2.5,
  dueDate = null,
  reps = 0,
  missCount = 0,
  streakL2P = 0,
  streakP2L = 0,
  consecutiveMisses = 0
}) {
  return {
    id,
    letterId,
    form,
    state,
    intervalDays,
    ease,
    dueDate,
    reps,
    missCount,
    streakL2P,
    streakP2L,
    consecutiveMisses
  };
}

export function introduceCard(cards, cardId, todayStr = getTodayISO()) {
  const existing = cards[cardId];
  if (!existing) {
    throw new Error(`Card not found: ${cardId}`);
  }
  const wasNew = existing.state === "new";
  const nextCards = { ...cards };
  const updatedCard = {
    ...existing,
    state: wasNew ? "learning" : existing.state,
    dueDate: wasNew ? todayStr : existing.dueDate,
    consecutiveMisses: 0
  };
  nextCards[cardId] = updatedCard;
  return {
    cards: nextCards,
    updatedCard,
    wasNew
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

export function reviewCard(cards, cardId, grade, lettersById, todayStr = getTodayISO(), options = {}) {
  const existing = cards[cardId];
  if (!existing) {
    throw new Error(`Card not found: ${cardId}`);
  }
  const letter = lettersById[existing.letterId];
  if (!letter) {
    throw new Error(`Letter not found for card ${cardId}: ${existing.letterId}`);
  }

  const direction = options.direction || "l2p"; // "l2p" | "p2l" | "practice"
  if (direction === "practice") {
    return {
      cards,
      updatedCard: existing,
      promoted: false,
      spawnedIds: [],
      newlyMastered: false,
      requeue: false,
      needsRemediation: false,
      isPracticeOnly: true
    };
  }

  const nextCards = { ...cards };
  const prevState = existing.state;
  const early = isEarlyReview(existing, todayStr);

  let nextEase = existing.ease;
  let nextReps = existing.reps;
  let nextMissCount = existing.missCount;
  let nextConsecutiveMisses = existing.consecutiveMisses || 0;
  let nextStreakL2P = existing.streakL2P || 0;
  let nextStreakP2L = existing.streakP2L || 0;
  const target = getStreakTarget(existing);
  let nextIntervalDays = existing.intervalDays || 0;
  let nextState = existing.state;
  let dueDate = todayStr;
  let requeue = false;
  let needsRemediation = false;
  let promoted = false;
  let newlyMastered = false;
  const spawnedIds = [];

  if (grade === "again") {
    nextEase = Math.max(1.3, Number((existing.ease - 0.2).toFixed(2)));
    nextMissCount = existing.missCount + 1;
    nextConsecutiveMisses += 1;
    needsRemediation = nextConsecutiveMisses >= 2;
    requeue = true;
    dueDate = todayStr;

    if (prevState === "mastered") {
      // Maintenance miss: demote only the missed direction (2 passes to re-master) and return to split review
      const demotedStreak = Math.max(0, target - 2);
      if (direction === "p2l") {
        nextStreakP2L = Math.min(nextStreakP2L, demotedStreak);
      } else {
        nextStreakL2P = Math.min(nextStreakL2P, demotedStreak);
      }
      nextState = "split";
      nextIntervalDays = 3;
    } else {
      // Active mastery miss: reset only the missed direction to 0
      if (direction === "p2l") {
        nextStreakP2L = 0;
      } else {
        nextStreakL2P = 0;
      }
      nextState = existing.form === "paired" ? "learning" : "split";
      nextIntervalDays = 0;
    }
  } else {
    nextConsecutiveMisses = 0;
    nextReps = existing.reps + 1;

    if (prevState === "mastered") {
      // Maintenance pass: advance SRS interval (3 -> 7 -> 14 -> 30) unless early
      nextStreakL2P = target;
      nextStreakP2L = target;
      nextState = "mastered";
      if (early) {
        nextIntervalDays = Math.min(MAX_INTERVAL_DAYS, Math.max(1, existing.intervalDays || 3));
      } else if (existing.intervalDays < 3) {
        nextIntervalDays = 3;
      } else if (existing.intervalDays < 7) {
        nextIntervalDays = 7;
      } else if (existing.intervalDays < 14) {
        nextIntervalDays = 14;
      } else {
        nextIntervalDays = MAX_INTERVAL_DAYS;
      }
      dueDate = addDaysISO(todayStr, nextIntervalDays);
    } else {
      if (direction === "p2l") {
        nextStreakP2L = Math.min(target, nextStreakP2L + 1);
      } else {
        nextStreakL2P = Math.min(target, nextStreakL2P + 1);
      }

      if (existing.form === "paired") {
        if (nextStreakL2P >= target && nextStreakP2L >= target) {
          // Paired mastery reached -> retire paired card and spawn independent split cards
          nextState = "split";
          promoted = true;
          nextIntervalDays = 0;
          dueDate = todayStr;
          const forms = getExpectedSplitForms(letter);
          for (const form of forms) {
            const splitId = `${letter.id}:${form}`;
            spawnedIds.push(splitId);
            if (!nextCards[splitId]) {
              nextCards[splitId] = createCard({
                id: splitId,
                letterId: letter.id,
                form,
                state: "split",
                intervalDays: 0,
                ease: nextEase,
                dueDate: todayStr,
                reps: 0,
                missCount: 0,
                streakL2P: 0,
                streakP2L: 0,
                consecutiveMisses: 0
              });
            }
          }
        } else {
          nextState = "learning";
          nextIntervalDays = 0;
          dueDate = todayStr;
        }
      } else {
        // Independent Split card
        if (nextStreakL2P >= target && nextStreakP2L >= target) {
          nextState = "mastered";
          newlyMastered = true;
          nextIntervalDays = 3;
          dueDate = addDaysISO(todayStr, 3);
        } else {
          nextState = "split";
          nextIntervalDays = 0;
          dueDate = todayStr;
        }
      }
    }
  }

  const updatedCard = {
    ...existing,
    state: nextState,
    intervalDays: nextIntervalDays,
    ease: nextEase,
    dueDate,
    reps: nextReps,
    missCount: nextMissCount,
    streakL2P: nextStreakL2P,
    streakP2L: nextStreakP2L,
    consecutiveMisses: nextConsecutiveMisses
  };
  nextCards[cardId] = updatedCard;

  return {
    cards: nextCards,
    updatedCard,
    promoted,
    spawnedIds,
    newlyMastered,
    requeue,
    needsRemediation,
    isPracticeOnly: false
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

export function getUnlockedPorts(cards, letters, settings = DEFAULT_SETTINGS, unlockedPortMax = 1) {
  if (settings && settings.unlockAllPorts) {
    return PORTS.map((p) => p.id);
  }
  const maxPort = Math.max(1, Math.min(PORTS.length, Math.round(Number(unlockedPortMax) || 1)));
  const unlocked = [];
  for (let p = 1; p <= maxPort; p += 1) {
    unlocked.push(p);
  }
  return unlocked;
}

export function getUnlockReadiness(cards, letters, settings = DEFAULT_SETTINGS, unlockedPortMax = 1) {
  const unlockedPorts = getUnlockedPorts(cards, letters, settings, unlockedPortMax);
  const maxPort = unlockedPorts[unlockedPorts.length - 1] || 1;
  const nextPort = maxPort < PORTS.length ? PORTS.find((p) => p.id === maxPort + 1) || null : null;

  const unlockedSet = new Set(unlockedPorts);
  const unlockedLetters = letters.filter((l) => unlockedSet.has(l.port));
  let masteredUnlockedLetters = 0;
  let unstartedUnlockedLetters = 0;
  for (const letter of unlockedLetters) {
    const status = getLetterStatus(cards, letter);
    if (status === "mastered") {
      masteredUnlockedLetters += 1;
    } else if (status === "new") {
      unstartedUnlockedLetters += 1;
    }
  }
  const totalUnlockedLetters = unlockedLetters.length;
  const unmasteredUnlockedLetters = totalUnlockedLetters - masteredUnlockedLetters;
  const rawMargin = settings && Number.isFinite(Number(settings.unlockMargin))
    ? Number(settings.unlockMargin)
    : DEFAULT_SETTINGS.unlockMargin;
  const unlockMargin = Math.max(0, Math.min(2, Math.round(rawMargin)));
  const neededToUnlock = Math.max(0, unmasteredUnlockedLetters - unlockMargin);
  const canUnlockNext = Boolean(
    nextPort &&
    !(settings && settings.unlockAllPorts) &&
    unstartedUnlockedLetters === 0 &&
    unmasteredUnlockedLetters <= unlockMargin
  );

  return {
    unlockedPorts,
    nextPort,
    totalUnlockedLetters,
    masteredUnlockedLetters,
    unmasteredUnlockedLetters,
    unstartedUnlockedLetters,
    unlockMargin,
    neededToUnlock,
    canUnlockNext
  };
}

export function interleaveQueue(cardList) {
  if (!Array.isArray(cardList) || cardList.length <= 2) {
    return Array.isArray(cardList) ? [...cardList] : [];
  }
  const remaining = [...cardList];
  const result = [];
  while (remaining.length > 0) {
    const prevLetterId = result.length > 0 ? result[result.length - 1].letterId : null;
    let pickIdx = 0;
    if (prevLetterId) {
      const altIdx = remaining.findIndex((c) => c.letterId !== prevLetterId);
      if (altIdx !== -1) pickIdx = altIdx;
    }
    result.push(remaining.splice(pickIdx, 1)[0]);
  }
  return result;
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
  const unlockedPorts = getUnlockedPorts(cards, letters, settings, options.unlockedPortMax);

  const targetPorts = options.portId != null
    ? (unlockedPorts.includes(options.portId) ? [options.portId] : [])
    : unlockedPorts;

  const active = getActiveCards(cards, lettersById, targetPorts);

  const sortByMasteryNeed = (a, b) => {
    const sumA = (a.streakL2P || 0) + (a.streakP2L || 0);
    const sumB = (b.streakL2P || 0) + (b.streakP2L || 0);
    if (sumA !== sumB) return sumA - sumB;
    if (b.missCount !== a.missCount) return b.missCount - a.missCount;
    const la = lettersById[a.letterId];
    const lb = lettersById[b.letterId];
    if (la.port !== lb.port) return la.port - lb.port;
    return letterOrder[a.letterId] - letterOrder[b.letterId];
  };

  const dueMastered = active
    .filter((card) => card.state === "mastered" && card.dueDate && card.dueDate <= todayStr)
    .sort((a, b) => {
      if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (b.missCount !== a.missCount) return b.missCount - a.missCount;
      const la = lettersById[a.letterId];
      const lb = lettersById[b.letterId];
      if (la.port !== lb.port) return la.port - lb.port;
      return letterOrder[a.letterId] - letterOrder[b.letterId];
    });

  const activeUnmastered = active
    .filter((card) => card.state === "learning" || card.state === "split")
    .sort(sortByMasteryNeed);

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

  const padWithActive = (base, pool, targetLen = 10) => {
    const out = [...base];
    if (pool.length === 0 || out.length >= targetLen) return out;
    const copyCounts = new Map();
    for (const c of out) copyCounts.set(c.id, (copyCounts.get(c.id) || 0) + 1);
    let progressed = true;
    while (out.length < targetLen && progressed) {
      progressed = false;
      for (const c of pool) {
        if (out.length >= targetLen) break;
        const cnt = copyCounts.get(c.id) || 0;
        if (cnt < 2) {
          out.push(c);
          copyCounts.set(c.id, cnt + 1);
          progressed = true;
        }
      }
    }
    return out;
  };

  let queue = [];
  let newCards = [];
  let isPracticeExtra = false;
  let isBeyondDailyGoal = false;

  if (options.practiceMode === "review-only") {
    const baseReview = [...dueMastered.slice(0, 6), ...activeUnmastered.slice(0, 10)];
    if (activeUnmastered.length > 0) {
      queue = interleaveQueue(padWithActive(baseReview, activeUnmastered, 10));
      isPracticeExtra = dueMastered.length === 0;
    } else if (dueMastered.length > 0) {
      queue = interleaveQueue(dueMastered.slice(0, 10));
    } else {
      const practiced = active
        .filter((card) => card.state === "mastered")
        .sort((a, b) => {
          const da = a.dueDate || "9999-12-31";
          const db = b.dueDate || "9999-12-31";
          if (da !== db) return da.localeCompare(db);
          if (b.missCount !== a.missCount) return b.missCount - a.missCount;
          return letterOrder[a.letterId] - letterOrder[b.letterId];
        })
        .slice(0, 10);
      if (practiced.length > 0) {
        queue = interleaveQueue(practiced);
        isPracticeExtra = true;
      }
    }
  } else {
    const bypassCap = Boolean(options.ignoreDailyNewCap || options.portId != null);
    const shouldIncludeNew = bypassCap || newRemaining > 0 || activeUnmastered.length === 0;
    const newLimit = bypassCap
      ? (options.portId != null ? allNewCards.length : maxNew)
      : (newRemaining > 0 ? newRemaining : (activeUnmastered.length === 0 ? maxNew : 0));

    newCards = shouldIncludeNew ? allNewCards.slice(0, newLimit) : [];
    isBeyondDailyGoal = newRemaining === 0 && newCards.length > 0;

    const reviewCore = [...dueMastered.slice(0, 6), ...activeUnmastered.slice(0, 10)];
    const reviewPart = (newCards.length === 0 && activeUnmastered.length > 0 && reviewCore.length < 8)
      ? padWithActive(reviewCore, activeUnmastered, 10)
      : reviewCore;

    queue = [...newCards, ...interleaveQueue(reviewPart)];

    if (queue.length === 0 && options.practiceExtra) {
      if (allNewCards.length > 0) {
        const batchLimit = options.portId != null ? allNewCards.length : maxNew;
        newCards = allNewCards.slice(0, batchLimit);
        queue = [...newCards];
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
          queue = interleaveQueue(practiced);
          isPracticeExtra = true;
        }
      }
    }
  }

  return {
    queue,
    dueCount: dueMastered.length,
    activeUnmasteredCount: activeUnmastered.length,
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
