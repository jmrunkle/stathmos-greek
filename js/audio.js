/**
 * Stathmos — Graceful local .m4a Audio Manager
 * Loads clips lazily on demand, caches missing files for the session,
 * never throws or logs console errors when clips are absent.
 */

const AUDIO_BASE_PATH = "./assets/audio/";
const AUDIO_VERSION = "2";

export function createAudioManager({ onFallback = null } = {}) {
  const missingKeys = new Set();
  const readyKeys = new Set();
  const audioCache = new Map();
  let currentAudio = null;
  let lastFallbackToastAt = new Map();

  function getAudioPath(letter) {
    return `${AUDIO_BASE_PATH}${letter.audioFile}?v=${AUDIO_VERSION}`;
  }

  function getNameAudioPath(letter) {
    return letter.nameAudioFile ? `${AUDIO_BASE_PATH}${letter.nameAudioFile}?v=${AUDIO_VERSION}` : null;
  }

  function stop() {
    if (currentAudio) {
      try {
        currentAudio.pause();
        currentAudio.currentTime = 0;
      } catch {
        // ignore media pause errors
      }
      currentAudio = null;
    }
  }

  function notifyFallback(letter, cacheKey, reason, forceToast = false) {
    if (typeof onFallback !== "function") return;
    const now = Date.now();
    const last = lastFallbackToastAt.get(cacheKey) || 0;
    if (forceToast || now - last > 8000) {
      lastFallbackToastAt.set(cacheKey, now);
      onFallback(letter, reason);
    }
  }

  function loadAndPlayKey(cacheKey, filePath, letter, { forceToast = false } = {}) {
    stop();

    if (!filePath) {
      return Promise.resolve({ ok: false, reason: "unsupported" });
    }

    if (typeof Audio === "undefined") {
      missingKeys.add(cacheKey);
      notifyFallback(letter, cacheKey, "unsupported", forceToast);
      return Promise.resolve({ ok: false, reason: "unsupported" });
    }

    if (missingKeys.has(cacheKey)) {
      notifyFallback(letter, cacheKey, "missing", forceToast);
      return Promise.resolve({ ok: false, reason: "missing" });
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };

      let audio = audioCache.get(cacheKey);
      if (!audio) {
        audio = new Audio();
        audio.preload = "none";
        audio.src = filePath;
        audioCache.set(cacheKey, audio);
      } else {
        try {
          audio.currentTime = 0;
        } catch {
          // ignore if media not yet seekable
        }
      }

      currentAudio = audio;

      const onError = () => {
        cleanup();
        missingKeys.add(cacheKey);
        readyKeys.delete(cacheKey);
        audioCache.delete(cacheKey);
        if (currentAudio === audio) currentAudio = null;
        notifyFallback(letter, cacheKey, "missing", forceToast);
        finish({ ok: false, reason: "missing" });
      };

      const onEnded = () => {
        cleanup();
        if (currentAudio === audio) currentAudio = null;
      };

      const cleanup = () => {
        audio.removeEventListener("error", onError);
        audio.removeEventListener("ended", onEnded);
      };

      audio.addEventListener("error", onError, { once: true });
      audio.addEventListener("ended", onEnded, { once: true });

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise
          .then(() => {
            readyKeys.add(cacheKey);
            missingKeys.delete(cacheKey);
            finish({ ok: true });
          })
          .catch((err) => {
            cleanup();
            if (currentAudio === audio) currentAudio = null;
            const isAutoplayBlock = err && err.name === "NotAllowedError";
            if (isAutoplayBlock) {
              notifyFallback(letter, cacheKey, "autoplay", forceToast);
              finish({ ok: false, reason: "autoplay" });
            } else {
              missingKeys.add(cacheKey);
              readyKeys.delete(cacheKey);
              audioCache.delete(cacheKey);
              notifyFallback(letter, cacheKey, "missing", forceToast);
              finish({ ok: false, reason: "missing" });
            }
          });
      } else {
        readyKeys.add(cacheKey);
        finish({ ok: true });
      }
    });
  }

  function playLetter(letter) {
    return loadAndPlayKey(letter.id, getAudioPath(letter), letter, { forceToast: false });
  }

  function playLetterName(letter) {
    if (!letter.nameAudioFile) {
      return Promise.resolve({ ok: false, reason: "missing" });
    }
    return loadAndPlayKey(`name:${letter.id}`, getNameAudioPath(letter), letter, { forceToast: false });
  }

  function testClip(letter) {
    missingKeys.delete(letter.id);
    audioCache.delete(letter.id);
    return loadAndPlayKey(letter.id, getAudioPath(letter), letter, { forceToast: false });
  }

  function testNameClip(letter) {
    const key = `name:${letter.id}`;
    missingKeys.delete(key);
    audioCache.delete(key);
    return loadAndPlayKey(key, getNameAudioPath(letter), letter, { forceToast: false });
  }

  function getStatus(letterId) {
    if (readyKeys.has(letterId)) return "ready";
    if (missingKeys.has(letterId)) return "missing";
    return "untested";
  }

  return {
    playLetter,
    playLetterName,
    testClip,
    testNameClip,
    getStatus,
    getAudioPath,
    getNameAudioPath,
    stop
  };
}
