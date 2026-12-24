/**
 * Stathmos — Multi-user configurable profile registry, localStorage isolation,
 * and JSON import/export.
 */

import {
  DEFAULT_SETTINGS,
  MAX_INTERVAL_DAYS,
  PORTS,
  addDaysISO,
  createCard,
  createInitialCards,
  getStreakTarget,
  getTodayISO
} from "./srs.js";

const LEGACY_PROFILE_KEYS = [
  { id: "jason", name: "Jason" },
  { id: "serene", name: "Serene" }
];

// Kept for backwards compatibility (empty on fresh browsers).
export const PROFILES = [];

export const STORAGE_PREFIX = "stathmos_v1_";
export const PROFILES_REGISTRY_KEY = `${STORAGE_PREFIX}profiles`;
export const ACTIVE_PROFILE_KEY = `${STORAGE_PREFIX}active_profile`;
export const WELCOME_DISMISSED_KEY = `${STORAGE_PREFIX}welcomed`;
export const SCHEMA_VERSION = 1;
export const MAX_PROFILE_NAME_LEN = 32;

const RESERVED_IDS = new Set(["active_profile", "welcomed", "profiles"]);
const VALID_FORMS = new Set(["paired", "upper", "lower", "final"]);
const VALID_STATES = new Set(["new", "learning", "split", "mastered"]);

export function getProfileStorageKey(profileId) {
  return `${STORAGE_PREFIX}${profileId}`;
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

function cleanDisplayName(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_PROFILE_NAME_LEN);
}

function makeSlug(name, existingIds) {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24) || "learner";

  let candidate = RESERVED_IDS.has(base) ? `${base}-1` : base;
  let counter = 2;
  while (existingIds.has(candidate) || RESERVED_IDS.has(candidate)) {
    candidate = `${base}-${counter}`;
    counter += 1;
  }
  return candidate;
}

function saveProfilesRegistry(list, storageOverride) {
  const store = getStorage(storageOverride);
  if (!store) return false;
  try {
    store.setItem(PROFILES_REGISTRY_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function listProfiles(storageOverride) {
  const store = getStorage(storageOverride);
  if (!store) return [];

  try {
    const raw = store.getItem(PROFILES_REGISTRY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const seen = new Set();
        const cleaned = [];
        for (const item of parsed) {
          if (!item || typeof item !== "object") continue;
          const id = typeof item.id === "string" ? item.id.trim() : "";
          const name = cleanDisplayName(item.name);
          if (!id || !name || RESERVED_IDS.has(id) || seen.has(id)) continue;
          seen.add(id);
          cleaned.push({ id, name });
        }
        return cleaned;
      }
    }
  } catch {
    // fall through to legacy migration check
  }

  // Seamlessly migrate only legacy profiles that actually exist in localStorage
  const migrated = [];
  for (const legacy of LEGACY_PROFILE_KEYS) {
    try {
      if (store.getItem(getProfileStorageKey(legacy.id))) {
        migrated.push({ id: legacy.id, name: legacy.name });
      }
    } catch {
      // ignore storage errors
    }
  }
  if (migrated.length > 0) {
    saveProfilesRegistry(migrated, store);
  }
  return migrated;
}

export function getProfileMeta(profileId, storageOverride) {
  const list = listProfiles(storageOverride);
  if (list.length === 0) return null;
  return list.find((p) => p.id === profileId) || list[0];
}

export function addProfile(displayName, letters, storageOverride) {
  const name = cleanDisplayName(displayName);
  if (!name) {
    return { ok: false, error: "Please enter a learner name." };
  }

  const list = listProfiles(storageOverride);
  const existingIds = new Set(list.map((p) => p.id));
  const id = makeSlug(name, existingIds);
  const profileMeta = { id, name };

  const nextList = [...list, profileMeta];
  saveProfilesRegistry(nextList, storageOverride);

  const profile = createDefaultProfile(id, letters, storageOverride);
  profile.displayName = name;
  saveProfile(profile, storageOverride);

  if (list.length === 0) {
    saveActiveProfileId(id, storageOverride);
  }

  return { ok: true, profileMeta, profile, profiles: nextList };
}

export function renameProfile(profileId, newName, letters, storageOverride) {
  const name = cleanDisplayName(newName);
  if (!name) {
    return { ok: false, error: "Please enter a learner name." };
  }

  const list = listProfiles(storageOverride);
  const idx = list.findIndex((p) => p.id === profileId);
  if (idx === -1) {
    return { ok: false, error: "Profile not found." };
  }

  const updatedMeta = { id: profileId, name };
  const nextList = list.map((p, i) => (i === idx ? updatedMeta : p));
  saveProfilesRegistry(nextList, storageOverride);

  const store = getStorage(storageOverride);
  if (store) {
    try {
      const existingRaw = store.getItem(getProfileStorageKey(profileId));
      if (existingRaw) {
        const parsed = JSON.parse(existingRaw);
        parsed.displayName = name;
        store.setItem(getProfileStorageKey(profileId), JSON.stringify(parsed));
      } else if (letters) {
        const created = createDefaultProfile(profileId, letters, storageOverride);
        created.displayName = name;
        saveProfile(created, storageOverride);
      }
    } catch {
      // registry update already saved
    }
  }

  return { ok: true, profileMeta: updatedMeta, profiles: nextList };
}

export function deleteProfile(profileId, storageOverride) {
  const list = listProfiles(storageOverride);
  if (list.length <= 1) {
    return { ok: false, error: "At least one learner profile is required." };
  }

  const exists = list.some((p) => p.id === profileId);
  if (!exists) {
    return { ok: false, error: "Profile not found." };
  }

  const nextList = list.filter((p) => p.id !== profileId);
  saveProfilesRegistry(nextList, storageOverride);

  const store = getStorage(storageOverride);
  if (store) {
    try {
      store.removeItem(getProfileStorageKey(profileId));
    } catch {
      // ignore storage errors
    }
  }

  const currentActive = loadActiveProfileId(storageOverride);
  const nextActiveId = currentActive === profileId || !nextList.some((p) => p.id === currentActive)
    ? nextList[0].id
    : currentActive;
  saveActiveProfileId(nextActiveId, storageOverride);

  return { ok: true, nextActiveId, profiles: nextList };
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

export function createDefaultProfile(profileId, letters, storageOverride) {
  const meta = getProfileMeta(profileId, storageOverride);
  return {
    version: SCHEMA_VERSION,
    profileId: meta.id,
    displayName: meta.name,
    unlockedPortMax: 1,
    promptedUnlockPort: 1,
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
  const rawInterval = Number.isFinite(raw.intervalDays) && raw.intervalDays >= 0 ? Math.round(raw.intervalDays) : 0;
  const intervalDays = Math.min(MAX_INTERVAL_DAYS, rawInterval);
  const ease = Number.isFinite(raw.ease) ? Math.min(4.0, Math.max(1.3, Number(raw.ease.toFixed(2)))) : 2.5;
  const maxDue = addDaysISO(getTodayISO(), MAX_INTERVAL_DAYS);
  const rawDue = typeof raw.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.dueDate) ? raw.dueDate : null;
  const dueDate = rawDue && rawDue > maxDue ? maxDue : rawDue;
  const reps = Number.isFinite(raw.reps) && raw.reps >= 0 ? Math.round(raw.reps) : 0;
  const missCount = Number.isFinite(raw.missCount) && raw.missCount >= 0 ? Math.round(raw.missCount) : 0;
  const migratedMastered = state === "mastered" || (form === "paired" && state === "split");
  const streakTarget = getStreakTarget(form);
  const clampStreak = (v) => (Number.isFinite(v) && v >= 0
    ? Math.min(streakTarget, Math.round(v))
    : (migratedMastered ? streakTarget : 0));
  const streakL2P = clampStreak(raw.streakL2P);
  const streakP2L = clampStreak(raw.streakP2L);
  const consecutiveMisses = Number.isFinite(raw.consecutiveMisses) && raw.consecutiveMisses >= 0
    ? Math.round(raw.consecutiveMisses)
    : 0;

  return createCard({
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
  });
}

function normalizeSettings(rawSettings) {
  const s = rawSettings && typeof rawSettings === "object" ? rawSettings : {};
  const newCardsPerDay = Number.isFinite(Number(s.newCardsPerDay))
    ? Math.max(1, Math.min(32, Math.round(Number(s.newCardsPerDay))))
    : DEFAULT_SETTINGS.newCardsPerDay;
  const unlockMargin = s.unlockMargin !== undefined && Number.isFinite(Number(s.unlockMargin))
    ? Math.max(0, Math.min(2, Math.round(Number(s.unlockMargin))))
    : DEFAULT_SETTINGS.unlockMargin;
  return {
    showLetterNames: Boolean(s.showLetterNames),
    newCardsPerDay,
    unlockAllPorts: Boolean(s.unlockAllPorts),
    unlockMargin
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

function normalizeProfile(raw, profileId, letters, storageOverride) {
  const meta = getProfileMeta(profileId, storageOverride);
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

  let unlockedPortMax = 1;
  if (raw && Number.isFinite(Number(raw.unlockedPortMax))) {
    unlockedPortMax = Math.max(1, Math.min(PORTS.length, Math.round(Number(raw.unlockedPortMax))));
  } else {
    // Legacy migration: infer highest unlocked port from reviewed cards
    for (const card of Object.values(baseCards)) {
      if (card.state !== "new" && lettersById[card.letterId]) {
        unlockedPortMax = Math.max(unlockedPortMax, lettersById[card.letterId].port);
      }
    }
  }
  const promptedUnlockPort = raw && Number.isFinite(Number(raw.promptedUnlockPort))
    ? Math.max(unlockedPortMax, Math.min(PORTS.length, Math.round(Number(raw.promptedUnlockPort))))
    : unlockedPortMax;

  return {
    version: SCHEMA_VERSION,
    profileId: meta.id,
    displayName: meta.name,
    unlockedPortMax,
    promptedUnlockPort,
    settings: normalizeSettings(raw?.settings),
    stats: normalizeStats(raw?.stats),
    cards: baseCards
  };
}

export function loadActiveProfileId(storageOverride) {
  const list = listProfiles(storageOverride);
  if (list.length === 0) return null;
  const store = getStorage(storageOverride);
  if (!store) return list[0].id;
  try {
    const saved = store.getItem(ACTIVE_PROFILE_KEY);
    if (list.some((p) => p.id === saved)) {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return list[0].id;
}

export function saveActiveProfileId(profileId, storageOverride) {
  const store = getStorage(storageOverride);
  if (!store) return;
  try {
    const meta = getProfileMeta(profileId, storageOverride);
    if (!meta) return;
    store.setItem(ACTIVE_PROFILE_KEY, meta.id);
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
  const meta = getProfileMeta(profileId, storageOverride);
  if (!meta) return null;
  const store = getStorage(storageOverride);
  const key = getProfileStorageKey(meta.id);
  if (!store) return createDefaultProfile(meta.id, letters, storageOverride);
  try {
    const raw = store.getItem(key);
    if (!raw) {
      return createDefaultProfile(meta.id, letters, storageOverride);
    }
    const parsed = JSON.parse(raw);
    return normalizeProfile(parsed, meta.id, letters, storageOverride);
  } catch {
    return createDefaultProfile(meta.id, letters, storageOverride);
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
      unlockedPortMax: profile.unlockedPortMax,
      promptedUnlockPort: profile.promptedUnlockPort,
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
  const fresh = createDefaultProfile(profileId, letters, storageOverride);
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
      unlockedPortMax: profile.unlockedPortMax,
      promptedUnlockPort: profile.promptedUnlockPort,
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

  const normalized = normalizeProfile(parsed, targetProfileId, letters, storageOverride);
  saveProfile(normalized, storageOverride);
  return { ok: true, profile: normalized };
}

export function importAsNewProfileJSON(jsonText, letters, storageOverride) {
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

  const desiredName = cleanDisplayName(parsed.displayName || parsed.profileId || "Learner") || "Learner";
  const created = addProfile(desiredName, letters, storageOverride);
  if (!created.ok) return created;

  const normalized = normalizeProfile(parsed, created.profileMeta.id, letters, storageOverride);
  saveProfile(normalized, storageOverride);
  saveActiveProfileId(created.profileMeta.id, storageOverride);

  return {
    ok: true,
    profileMeta: created.profileMeta,
    profile: normalized,
    profiles: created.profiles
  };
}
