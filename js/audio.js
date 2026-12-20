/**
 * Stathmos — Graceful local .m4a Audio Manager
 * Loads clips lazily on demand, caches missing files for the session,
 * never throws or logs console errors when ./assets/audio/ is empty.
 */

const AUDIO_BASE_PATH = "./assets/audio/";

export function createAudioManager({ onFallback = null } = {}) {
  const missingIds = new Set();
  const readyIds = new Set();
  const audioCache = new Map();
  let currentAudio = null;
  let lastFallbackToastAt = new Map();

  function getAudioPath(letter) {
    return `${AUDIO_BASE_PATH}${letter.audioFile}`;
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

  function notifyFallback(letter, reason, forceToast = false) {
    if (typeof onFallback !== "function") return;
    const now = Date.now();
    const last = lastFallbackToastAt.get(letter.id) || 0;
    if (forceToast || now - last > 8000) {
      lastFallbackToastAt.set(letter.id, now);
      onFallback(letter, reason);
    }
  }

  function loadAndPlay(letter, { forceToast = false } = {}) {
    stop();

    if (typeof Audio === "undefined") {
      missingIds.add(letter.id);
      notifyFallback(letter, "unsupported", forceToast);
      return Promise.resolve({ ok: false, reason: "unsupported" });
    }

    if (missingIds.has(letter.id)) {
      notifyFallback(letter, "missing", forceToast);
      return Promise.resolve({ ok: false, reason: "missing" });
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };

      let audio = audioCache.get(letter.id);
      if (!audio) {
        audio = new Audio();
        audio.preload = "none";
        audio.src = getAudioPath(letter);
        audioCache.set(letter.id, audio);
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
        missingIds.add(letter.id);
        readyIds.delete(letter.id);
        audioCache.delete(letter.id);
        if (currentAudio === audio) currentAudio = null;
        notifyFallback(letter, "missing", forceToast);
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
            readyIds.add(letter.id);
            missingIds.delete(letter.id);
            finish({ ok: true });
          })
          .catch((err) => {
            cleanup();
            if (currentAudio === audio) currentAudio = null;
            const isAutoplayBlock = err && err.name === "NotAllowedError";
            if (isAutoplayBlock) {
              notifyFallback(letter, "autoplay", forceToast);
              finish({ ok: false, reason: "autoplay" });
            } else {
              missingIds.add(letter.id);
              readyIds.delete(letter.id);
              audioCache.delete(letter.id);
              notifyFallback(letter, "missing", forceToast);
              finish({ ok: false, reason: "missing" });
            }
          });
      } else {
        readyIds.add(letter.id);
        finish({ ok: true });
      }
    });
  }

  function playLetter(letter) {
    return loadAndPlay(letter, { forceToast: false });
  }

  function testClip(letter) {
    // Clear cached failure so a user who just added the .m4a can re-verify immediately
    missingIds.delete(letter.id);
    audioCache.delete(letter.id);
    return loadAndPlay(letter, { forceToast: false });
  }

  function getStatus(letterId) {
    if (readyIds.has(letterId)) return "ready";
    if (missingIds.has(letterId)) return "missing";
    return "untested";
  }

  return {
    playLetter,
    testClip,
    getStatus,
    getAudioPath,
    stop
  };
}
