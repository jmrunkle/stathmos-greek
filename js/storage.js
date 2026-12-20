/**
 * Stathmos — Multi-user profile persistence, localStorage isolation, and JSON import/export.
 */

import { DEFAULT_SETTINGS, createCard, createInitialCards } from "./srs.js";

export const PROFILES = [
  { id: "jason", name: "Jason" },
  { id: "serene", name: "Serene" }
];

export const STORAGE_PREFIX = "stathmos_v1_";
export const ACTIVE_PROFILE_KEY = `${STORAGE_PREFIX}active_profile`;
export const WELCOME_DISMISSED_KEY = `${STORAGE_PREFIX}welcomed`;
export const SCHEMA_VERSION = 1;

const VALID_FORMS = new Set(["paired", "upper", "lower", "final"]);
const VALID_STATES = new Set(["new", "learning", "split", "mastered"]);

export function getProfileStorageKey(profileId) {
  return `${STORAGE_PREFIX}${profileId}`;
}

export function getProfileMeta(profileId) {
  return PROFILES.find((p) => p.id === profileId) || PROFILES[0];
}

export function createDefaultStats() {
  return {
    totalReviews: 0,
    totalCorrect: 0,
    streakDays: 0,
    lastStudyDate: null,
    introducedToday: 0
  };
}

export function createDefaultProfile(profileId, letters) {
  const meta = getProfileMeta(profileId);
  return {
    version: SCHEMA_VERSION,
    profileId: meta.id,
    displayName: meta.name,
    settings: { ...DEFAULT_SETTINGS },
    stats: createDefaultStats(),
    cards: createInitialCards(letters)
  };
}

function normalizeCard(raw, fallbackId, lettersById) {
  if (!raw || typeof raw !== "object") return null;
  const id = typeof raw.id === "string" ? raw.id : fallbackId;
  const letterId = typeof raw.letterId === "string" ? raw.letterId : id.split(":")[0];
  if (!lettersById[letterId]) return null;
  const form = VALID_FORMS.has(raw.form) ? raw.form : (id.split(":")[1] || "paired");
  if (!VALID_FORMS.has(form)) return null;
  const state = VALID_STATES.has(raw.state) ? raw.state : "new";
  const intervalDays = Number.isFinite(raw.intervalDays) && raw.intervalDays >= 0 ? Math.round(raw.intervalDays) : 0;
  const ease = Number.isFinite(raw.ease) ? Math.min(4.0, Math.max(1.3, Number(raw.ease.toFixed(2)))) : 2.5;
  const dueDate = typeof raw.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.dueDate) ? raw.dueDate : null;
  const reps = Number.isFinite(raw.reps) && raw.reps >= 0 ? Math.round(raw.reps) : 0;
  const missCount = Number.isFinite(raw.missCount) && raw.missCount >= 0 ? Math.round(raw.missCount) : 0;

  return createCard({
    id,
    letterId,
    form,
    state,
    intervalDays,
    ease,
    dueDate,
    reps,
    missCount
  });
}

function normalizeSettings(rawSettings) {
  const s = rawSettings && typeof rawSettings === "object" ? rawSettings : {};
  const newCardsPerDay = Number.isFinite(Number(s.newCardsPerDay))
    ? Math.max(1, Math.min(32, Math.round(Number(s.newCardsPerDay))))
    : DEFAULT_SETTINGS.newCardsPerDay;
  return {
    showLetterNames: Boolean(s.showLetterNames),
    newCardsPerDay,
    unlockAllPorts: Boolean(s.unlockAllPorts)
  };
}

function normalizeStats(rawStats) {
  const st = rawStats && typeof rawStats === "object" ? rawStats : {};
  return {
    totalReviews: Number.isFinite(st.totalReviews) && st.totalReviews >= 0 ? Math.round(st.totalReviews) : 0,
    totalCorrect: Number.isFinite(st.totalCorrect) && st.totalCorrect >= 0 ? Math.round(st.totalCorrect) : 0,
    streakDays: Number.isFinite(st.streakDays) && st.streakDays >= 0 ? Math.round(st.streakDays) : 0,
    lastStudyDate: typeof st.lastStudyDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(st.lastStudyDate)
      ? st.lastStudyDate
      : null,
    introducedToday: Number.isFinite(st.introducedToday) && st.introducedToday >= 0 ? Math.round(st.introducedToday) : 0
  };
}

function normalizeProfile(raw, profileId, letters) {
  const meta = getProfileMeta(profileId);
  const lettersById = Object.fromEntries(letters.map((l) => [l.id, l]));
  const baseCards = createInitialCards(letters);

  if (raw && raw.cards && typeof raw.cards === "object") {
    for (const [key, value] of Object.entries(raw.cards)) {
      const normalized = normalizeCard(value, key, lettersById);
      if (normalized) {
        baseCards[normalized.id] = normalized;
      }
    }
  }

  return {
    version: SCHEMA_VERSION,
    profileId: meta.id,
    displayName: meta.name,
    settings: normalizeSettings(raw?.settings),
    stats: normalizeStats(raw?.stats),
    cards: baseCards
  };
}

function getStorage(storageOverride) {
  if (storageOverride) return storageOverride;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadActiveProfileId(storageOverride) {
  const store = getStorage(storageOverride);
  if (!store) return PROFILES[0].id;
  try {
    const saved = store.getItem(ACTIVE_PROFILE_KEY);
    if (PROFILES.some((p) => p.id === saved)) {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return PROFILES[0].id;
}

export function saveActiveProfileId(profileId, storageOverride) {
  const store = getStorage(storageOverride);
  if (!store) return;
  try {
    store.setItem(ACTIVE_PROFILE_KEY, getProfileMeta(profileId).id);
  } catch {
    // ignore storage errors
  }
}

export function hasSeenWelcome(storageOverride) {
  const store = getStorage(storageOverride);
  if (!store) return true;
  try {
    return store.getItem(WELCOME_DISMISSED_KEY) === "1";
  } catch {
    return true;
  }
}

export function markWelcomeSeen(storageOverride) {
  const store = getStorage(storageOverride);
  if (!store) return;
  try {
    store.setItem(WELCOME_DISMISSED_KEY, "1");
  } catch {
    // ignore
  }
}

export function loadProfile(profileId, letters, storageOverride) {
  const store = getStorage(storageOverride);
  const key = getProfileStorageKey(getProfileMeta(profileId).id);
  if (!store) return createDefaultProfile(profileId, letters);
  try {
    const raw = store.getItem(key);
    if (!raw) {
      return createDefaultProfile(profileId, letters);
    }
    const parsed = JSON.parse(raw);
    return normalizeProfile(parsed, profileId, letters);
  } catch {
    return createDefaultProfile(profileId, letters);
  }
}

export function saveProfile(profile, storageOverride) {
  const store = getStorage(storageOverride);
  if (!store) return false;
  try {
    const key = getProfileStorageKey(profile.profileId);
    store.setItem(key, JSON.stringify({
      version: SCHEMA_VERSION,
      profileId: profile.profileId,
      displayName: profile.displayName,
      settings: profile.settings,
      stats: profile.stats,
      cards: profile.cards
    }));
    return true;
  } catch {
    return false;
  }
}

export function resetProfile(profileId, letters, storageOverride) {
  const fresh = createDefaultProfile(profileId, letters);
  saveProfile(fresh, storageOverride);
  return fresh;
}

export function exportProfileJSON(profile) {
  return JSON.stringify(
    {
      app: "stathmos-greek",
      version: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      profileId: profile.profileId,
      displayName: profile.displayName,
      settings: profile.settings,
      stats: profile.stats,
      cards: profile.cards
    },
    null,
    2
  );
}

export function downloadProfileJSON(profile) {
  const json = exportProfileJSON(profile);
  const datePart = new Date().toISOString().slice(0, 10);
  const filename = `stathmos-${profile.profileId}-${datePart}.json`;
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export function importProfileJSON(jsonText, targetProfileId, letters, storageOverride) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: "File is not valid JSON." };
  }

  if (!parsed || typeof parsed !== "object") {
    return { ok: false, error: "Backup file has an unexpected format." };
  }
  if (parsed.version !== SCHEMA_VERSION) {
    return { ok: false, error: `Unsupported backup version: ${parsed.version ?? "unknown"}.` };
  }
  if (!parsed.cards || typeof parsed.cards !== "object" || Array.isArray(parsed.cards)) {
    return { ok: false, error: "Backup file is missing card progress data." };
  }

  const normalized = normalizeProfile(parsed, targetProfileId, letters);
  saveProfile(normalized, storageOverride);
  return { ok: true, profile: normalized };
}
