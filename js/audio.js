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
  let cancelPendingWait = null;
  let lastFallbackToastAt = new Map();

  function getAudioPath(letter) {
    return `${AUDIO_BASE_PATH}${letter.audioFile}?v=${AUDIO_VERSION}`;
  }

  function getNameAudioPath(letter) {
    return letter.nameAudioFile ? `${AUDIO_BASE_PATH}${letter.nameAudioFile}?v=${AUDIO_VERSION}` : null;
  }

  function getBlendAudioPath(blend) {
    return blend && blend.audioFile ? `${AUDIO_BASE_PATH}${blend.audioFile}?v=${AUDIO_VERSION}` : null;
  }

  function stop() {
    if (cancelPendingWait) {
      const cancel = cancelPendingWait;
      cancelPendingWait = null;
      cancel();
    }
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

  function loadAndPlayKey(cacheKey, filePath, letter, { forceToast = false, waitForEnd = false } = {}) {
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
      let audio = audioCache.get(cacheKey);

      const cleanup = () => {
        if (!audio) return;
        audio.removeEventListener("error", onError);
        audio.removeEventListener("ended", onEnded);
      };

      const finish = (result) => {
        if (settled) return;
        settled = true;
        if (cancelPendingWait === onCancel) {
          cancelPendingWait = null;
        }
        resolve(result);
      };

      const onCancel = () => {
        cleanup();
        finish({ ok: false, reason: "stopped" });
      };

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
        if (waitForEnd) {
          finish({ ok: true });
        }
      };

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
      if (waitForEnd) {
        cancelPendingWait = onCancel;
      }

      audio.addEventListener("error", onError, { once: true });
      audio.addEventListener("ended", onEnded, { once: true });

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise
          .then(() => {
            readyKeys.add(cacheKey);
            missingKeys.delete(cacheKey);
            if (!waitForEnd) {
              finish({ ok: true });
            }
          })
          .catch((err) => {
            cleanup();
            if (currentAudio === audio) currentAudio = null;
            if (settled) return;
            const isAutoplayBlock = err && err.name === "NotAllowedError";
            const isAbort = err && err.name === "AbortError";
            if (isAbort) {
              finish({ ok: false, reason: "stopped" });
            } else if (isAutoplayBlock) {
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
        if (!waitForEnd) {
          finish({ ok: true });
        }
      }
    });
  }

  function playLetter(letter) {
    return loadAndPlayKey(letter.id, getAudioPath(letter), letter, { forceToast: false, waitForEnd: false });
  }

  function playLetterUntilEnded(letter) {
    return loadAndPlayKey(letter.id, getAudioPath(letter), letter, { forceToast: false, waitForEnd: true });
  }

  function playLetterName(letter) {
    if (!letter.nameAudioFile) {
      return Promise.resolve({ ok: false, reason: "missing" });
    }
    return loadAndPlayKey(`name:${letter.id}`, getNameAudioPath(letter), letter, { forceToast: false, waitForEnd: false });
  }

  function playBlend(blend) {
    const blendPath = getBlendAudioPath(blend);
    if (!blendPath) {
      return Promise.resolve({ ok: false, reason: "missing" });
    }
    const fallbackMeta = {
      id: `blend:${blend.id}`,
      audioFile: blend.audioFile,
      phoneme: blend.phonemes || blend.guide || blend.greek
    };
    return loadAndPlayKey(`blend:${blend.id}`, blendPath, fallbackMeta, { forceToast: false, waitForEnd: false });
  }

  function testClip(letter) {
    missingKeys.delete(letter.id);
    audioCache.delete(letter.id);
    return loadAndPlayKey(letter.id, getAudioPath(letter), letter, { forceToast: false, waitForEnd: false });
  }

  function testNameClip(letter) {
    const key = `name:${letter.id}`;
    missingKeys.delete(key);
    audioCache.delete(key);
    return loadAndPlayKey(key, getNameAudioPath(letter), letter, { forceToast: false, waitForEnd: false });
  }

  function getStatus(letterId) {
    if (readyKeys.has(letterId)) return "ready";
    if (missingKeys.has(letterId)) return "missing";
    return "untested";
  }

  return {
    playLetter,
    playLetterUntilEnded,
    playLetterName,
    playBlend,
    testClip,
    testNameClip,
    getStatus,
    getAudioPath,
    getNameAudioPath,
    getBlendAudioPath,
    stop
  };
}
