/**
 * Stathmos — Main Application Controller
 * Manages app state, views (Map, Study, Blending, Settings), Harbor SVG map,
 * modals, keyboard shortcuts, and profile persistence.
 */

import {
  PORTS,
  addDaysISO,
  buildDailyQueue,
  getExpectedSplitForms,
  getLetterStatus,
  getMasterySummary,
  getPortProgress,
  getStreakTarget,
  getTodayISO,
  getUnlockReadiness,
  getUnlockedPorts,
  introduceCard,
  reviewCard
} from "./srs.js";
import {
  addProfile,
  deleteProfile,
  downloadProfileJSON,
  importAsNewProfileJSON,
  importProfileJSON,
  listProfiles,
  loadActiveProfileId,
  loadProfile,
  markWelcomeSeen,
  renameProfile,
  resetProfile,
  saveActiveProfileId,
  saveProfile
} from "./storage.js";
import { createAudioManager } from "./audio.js";
import {
  GRATICULE,
  LAND_PATH,
  MAP_VIEWBOX,
  PORT_GEO,
  SEA_LABELS,
  projectLatLon
} from "./map-data.js";
import {
  DRILL_MODES,
  pickExerciseMode,
  renderBlendingBoard,
  renderCaseMatchDrill,
  renderDictationDrill,
  renderLearnCard,
  renderSoundCheckDrill,
  renderSoundMatchDrill
} from "./drills.js";

const SVG_NS = "http://www.w3.org/2000/svg";

const state = {
  letters: [],
  lettersById: {},
  blends: [],
  profiles: [],
  activeProfileId: null,
  profile: null,
  profileMenuOpen: false,
  currentView: "map", // map | study | blending | settings
  selectedPortId: 1,
  selectedDrillMode: "auto",
  session: null,
  activeKeyHandler: null,
  activeDrillCleanup: null
};

const mainEl = document.getElementById("app-main");
const toastEl = document.getElementById("toast-region");
const modalRoot = document.getElementById("modal-root");
const profileMenuWrap = document.getElementById("profile-menu-wrap");

const audio = createAudioManager({
  onFallback(letter, reason) {
    if (reason === "missing") {
      showToast(`No clip found for ${letter.audioFile} — using phoneme cue ${letter.phoneme}.`, "warning");
    } else if (reason === "autoplay") {
      showToast("Tap Play Sound to hear the audio clip.", "warning");
    }
  }
});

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

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) node.setAttribute(k, String(v));
  }
  return node;
}

function showToast(message, variant = "info") {
  const toast = el("div", `toast ${variant === "warning" ? "toast-warning" : variant === "success" ? "toast-success" : ""}`, {
    text: message
  });
  toastEl.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transition = "opacity 0.25s ease";
    setTimeout(() => toast.remove(), 260);
  }, 3400);
}

function persist() {
  saveProfile(state.profile);
}

function renderProfileMenu() {
  if (!profileMenuWrap) return;
  profileMenuWrap.innerHTML = "";

  if (!state.profile) {
    const addTrigger = el("button", "profile-trigger", {
      type: "button",
      "aria-label": "Create your learner profile",
      onClick: () => {
        const input = document.getElementById("onboarding-name-input");
        if (input) {
          input.focus();
          input.select();
        } else {
          openAddProfileModal();
        }
      }
    });
    addTrigger.appendChild(el("span", "profile-trigger-name", { text: "+ Add Learner" }));
    profileMenuWrap.appendChild(addTrigger);
    return;
  }

  const activeName = state.profile.displayName;
  const trigger = el("button", "profile-trigger", {
    type: "button",
    "aria-haspopup": "menu",
    "aria-expanded": state.profileMenuOpen ? "true" : "false",
    "aria-label": `Current learner: ${activeName}. Click to switch or add learners.`,
    onClick: (e) => {
      e.stopPropagation();
      state.profileMenuOpen = !state.profileMenuOpen;
      renderProfileMenu();
    }
  });
  trigger.appendChild(el("span", "profile-trigger-name", { text: activeName }));
  trigger.appendChild(el("span", "profile-trigger-caret", { "aria-hidden": "true", text: "▾" }));
  profileMenuWrap.appendChild(trigger);

  if (state.profileMenuOpen) {
    const menu = el("div", "profile-dropdown", { role: "menu" });
    for (const p of state.profiles) {
      const isCurrent = p.id === state.activeProfileId;
      const item = el("button", `profile-dropdown-item ${isCurrent ? "active" : ""}`, {
        type: "button",
        role: "menuitemradio",
        "aria-checked": isCurrent ? "true" : "false",
        onClick: () => {
          state.profileMenuOpen = false;
          switchProfile(p.id);
        }
      });
      item.appendChild(el("span", "", { text: p.name }));
      if (isCurrent) {
        item.appendChild(el("span", "profile-check", { "aria-hidden": "true", text: "✓" }));
      }
      menu.appendChild(item);
    }

    menu.appendChild(el("div", "profile-dropdown-sep", { role: "separator" }));
    menu.appendChild(el("button", "profile-dropdown-item profile-dropdown-add", {
      type: "button",
      role: "menuitem",
      text: "+ Add Learner…",
      onClick: () => {
        state.profileMenuOpen = false;
        renderProfileMenu();
        openAddProfileModal();
      }
    }));
    menu.appendChild(el("button", "profile-dropdown-item profile-dropdown-manage", {
      type: "button",
      role: "menuitem",
      text: "Manage Profiles",
      onClick: () => {
        state.profileMenuOpen = false;
        navigate("settings");
      }
    }));
    profileMenuWrap.appendChild(menu);
  }
}

function syncHeaderUI() {
  const hasProfile = Boolean(state.profile);
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.disabled = !hasProfile;
    btn.classList.toggle("active", hasProfile && btn.dataset.view === state.currentView);
  });
  renderProfileMenu();
}

function cleanupActiveDrill() {
  if (typeof state.activeDrillCleanup === "function") {
    const fn = state.activeDrillCleanup;
    state.activeDrillCleanup = null;
    fn();
  }
  state.activeKeyHandler = null;
  audio.stop();
}

function switchProfile(profileId) {
  state.profileMenuOpen = false;
  if (profileId === state.activeProfileId && state.profile) {
    markWelcomeSeen();
    render();
    return;
  }
  cleanupActiveDrill();
  state.activeProfileId = profileId;
  saveActiveProfileId(profileId);
  state.profile = loadProfile(profileId, state.letters);
  state.session = null;
  markWelcomeSeen();

  const unlocked = getUnlockedPorts(
    state.profile.cards,
    state.letters,
    state.profile.settings,
    state.profile.unlockedPortMax
  );
  if (!unlocked.includes(state.selectedPortId)) {
    state.selectedPortId = unlocked[unlocked.length - 1] || 1;
  }

  showToast(`Switched to ${state.profile.displayName}'s voyage.`);
  render();
}

function formatUnlockHint(readiness) {
  if (!readiness.nextPort) return "";
  const nextName = readiness.nextPort.name;
  const need = readiness.neededToUnlock;
  const unstarted = readiness.unstartedUnlockedLetters || 0;
  const letterWord = unstarted === 1 ? "letter" : "letters";
  if (need > 0 && unstarted > 0) {
    return `Master ${need} more and start ${unstarted} remaining ${letterWord} to unlock ${nextName}`;
  }
  if (unstarted > 0) {
    return `Start the remaining ${unstarted} ${letterWord} on your unlocked ports to unlock ${nextName}`;
  }
  return `Master ${need} more to unlock ${nextName}`;
}

function unlockNextPort(portId) {
  const target = PORTS.find((p) => p.id === portId);
  if (!target) return;
  state.profile.unlockedPortMax = Math.max(state.profile.unlockedPortMax || 1, portId);
  state.profile.promptedUnlockPort = Math.max(state.profile.promptedUnlockPort || 1, portId);
  state.selectedPortId = portId;
  persist();
  showToast(`New harbor unlocked: ${target.name} (${target.subtitle})!`, "success");
  startStudySession({ portId, mode: state.selectedDrillMode, ignoreDailyNewCap: true });
}

function navigate(view) {
  if (!state.profile) {
    showToast("Create a learner profile first to begin.");
    return;
  }
  cleanupActiveDrill();
  state.currentView = view;
  if (window.location.hash !== `#${view}`) {
    history.replaceState(null, "", `#${view}`);
  }
  render();
}

function startStudySession({
  portId = null,
  mode = state.selectedDrillMode,
  practiceExtra = true,
  ignoreDailyNewCap = false,
  practiceMode = "auto"
} = {}) {
  const todayStr = getTodayISO();
  const built = buildDailyQueue(
    state.profile.cards,
    state.letters,
    state.profile.settings,
    state.profile.stats,
    todayStr,
    {
      portId,
      practiceExtra,
      ignoreDailyNewCap,
      practiceMode,
      unlockedPortMax: state.profile.unlockedPortMax
    }
  );

  state.selectedDrillMode = mode;
  state.session = {
    portId,
    mode,
    queue: built.queue.map((c) => c.id),
    initialCount: built.queue.length,
    completedCount: 0,
    correctCount: 0,
    missedCount: 0,
    turnIndex: 0,
    remediationCardId: null,
    promotedLetters: [],
    masteredLetters: [],
    isPracticeExtra: built.isPracticeExtra,
    isBeyondDailyGoal: built.isBeyondDailyGoal
  };

  navigate("study");
}

function touchStudyDay(todayStr) {
  const st = state.profile.stats;
  if (st.lastStudyDate !== todayStr) {
    const yesterday = addDaysISO(todayStr, -1);
    st.streakDays = st.lastStudyDate === yesterday ? (st.streakDays || 0) + 1 : 1;
    st.introducedToday = 0;
    st.lastStudyDate = todayStr;
  }
}

function handleCardGraded(cardId, grade, mode = "sound-match") {
  const todayStr = getTodayISO();
  const sess = state.session;
  if (!sess) return;

  // 1. Ungraded Learn / Intro / Miss-Remediation card
  if (mode === "learn") {
    const wasRemediation = sess.remediationCardId === cardId;
    const intro = introduceCard(state.profile.cards, cardId, todayStr);
    state.profile.cards = intro.cards;
    touchStudyDay(todayStr);

    if (wasRemediation) {
      sess.remediationCardId = null;
      persist();
      renderStudyView();
      return;
    }

    sess.queue.shift();
    sess.completedCount += 1;
    if (intro.wasNew) {
      state.profile.stats.introducedToday += 1;
      if (sess.mode !== "learn") {
        // Immediately queue the newly introduced letter for objective drilling in this session
        const insertAt = Math.min(3, sess.queue.length);
        sess.queue.splice(insertAt, 0, cardId);
        sess.initialCount += 1;
      }
    }
    persist();
    renderStudyView();
    return;
  }

  // 2. Practice-only drills (Sound Check, Case Match): never change mastery streaks
  if (mode === "sound-check" || mode === "case-match") {
    reviewCard(state.profile.cards, cardId, grade, state.lettersById, todayStr, { direction: "practice" });
    touchStudyDay(todayStr);
    sess.queue.shift();
    sess.completedCount += 1;
    sess.turnIndex = (sess.turnIndex || 0) + 1;
    persist();
    renderStudyView();
    return;
  }

  // 3. Objective mastery drills: Sound Match (L->P) and Dictation Tile (P->L)
  const direction = mode === "dictation" ? "p2l" : "l2p";
  const prevReadiness = getUnlockReadiness(
    state.profile.cards,
    state.letters,
    state.profile.settings,
    state.profile.unlockedPortMax
  );

  const result = reviewCard(state.profile.cards, cardId, grade, state.lettersById, todayStr, { direction });
  state.profile.cards = result.cards;

  touchStudyDay(todayStr);
  state.profile.stats.totalReviews += 1;
  if (grade !== "again") {
    state.profile.stats.totalCorrect += 1;
  }
  persist();

  const letter = state.lettersById[result.updatedCard.letterId];
  sess.queue.shift();
  sess.turnIndex = (sess.turnIndex || 0) + 1;

  if (result.requeue) {
    sess.missedCount += 1;
    const insertAt = Math.min(3, sess.queue.length);
    sess.queue.splice(insertAt, 0, cardId);
    if (result.needsRemediation) {
      sess.remediationCardId = cardId;
    }
  } else {
    sess.completedCount += 1;
    sess.correctCount += 1;
  }

  if (result.promoted) {
    // Drop any remaining queued copies of the retired paired card
    const beforeLen = sess.queue.length;
    sess.queue = sess.queue.filter((id) => id !== cardId);
    const removed = beforeLen - sess.queue.length;
    if (removed > 0) {
      sess.initialCount = Math.max(sess.completedCount, sess.initialCount - removed);
    }
    sess.promotedLetters.push(letter.name);
    const formsLabel = letter.final
      ? `${letter.upper}, ${letter.lower}, ${letter.final}`
      : `${letter.upper} & ${letter.lower}`;
    showToast(`${letter.name} paired mastery complete! Now practicing ${formsLabel} independently.`, "success");
  }

  if (result.newlyMastered) {
    sess.masteredLetters.push(letter.name);
    showToast(`${letter.name} (${result.updatedCard.form}) reached Mastered!`, "success");
  }

  const nextReadiness = getUnlockReadiness(
    state.profile.cards,
    state.letters,
    state.profile.settings,
    state.profile.unlockedPortMax
  );
  if (!prevReadiness.canUnlockNext && nextReadiness.canUnlockNext && nextReadiness.nextPort) {
    showToast(`${nextReadiness.nextPort.name} is ready to unlock! Finish this watch to set sail.`, "success");
  }

  renderStudyView();
}

function getBeaconColors(status) {
  if (status === "mastered") return { fill: "#1B7A68", stroke: "#125447", cls: "beacon-lit" };
  if (status === "split") return { fill: "#E0A82E", stroke: "#94680A", cls: "" };
  if (status === "learning") return { fill: "#C85A32", stroke: "#9B3F1F", cls: "" };
  return { fill: "#F6F2E9", stroke: "#8A8275", cls: "" };
}

function buildBeaconSVG(cx, cy, r, status, titleText = "") {
  const { fill, stroke, cls } = getBeaconColors(status);
  const g = svgEl("g", { class: cls ? `map-beacon ${cls}` : "map-beacon" });

  // Base empty parchment circle
  g.appendChild(svgEl("circle", { cx, cy, r, fill: "#F6F2E9" }));

  // Clockwise 1/3rd pie-wedge fill from 12 o'clock (-90 deg)
  if (status === "learning") {
    const x1 = Number((cx + r * 0.866025).toFixed(2));
    const y1 = Number((cy + r * 0.5).toFixed(2));
    g.appendChild(svgEl("path", {
      d: `M ${cx} ${cy} L ${cx} ${(cy - r).toFixed(2)} A ${r} ${r} 0 0 1 ${x1} ${y1} Z`,
      fill
    }));
  } else if (status === "split") {
    const x1 = Number((cx - r * 0.866025).toFixed(2));
    const y1 = Number((cy + r * 0.5).toFixed(2));
    g.appendChild(svgEl("path", {
      d: `M ${cx} ${cy} L ${cx} ${(cy - r).toFixed(2)} A ${r} ${r} 0 1 1 ${x1} ${y1} Z`,
      fill
    }));
  } else if (status === "mastered") {
    g.appendChild(svgEl("circle", { cx, cy, r, fill }));
  }

  // Crisp outer ring stroke
  g.appendChild(svgEl("circle", {
    cx,
    cy,
    r,
    fill: "none",
    stroke,
    "stroke-width": "1.25"
  }));

  if (titleText) {
    const title = svgEl("title");
    title.textContent = titleText;
    g.appendChild(title);
  }
  return g;
}

function buildLegendIconHTML(status) {
  const svg = svgEl("svg", {
    viewBox: "0 0 14 14",
    class: "legend-icon",
    "aria-hidden": "true"
  });
  svg.appendChild(buildBeaconSVG(7, 7, 5.4, status));
  return svg.outerHTML;
}

/* ---------- Harbor Route SVG Map (True-Scale Eastern Mediterranean) ---------- */

function nearestRectAnchor(cx, cy, w, h, tx, ty) {
  const halfW = w / 2;
  const halfH = h / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const scaleX = dx !== 0 ? halfW / Math.abs(dx) : Infinity;
  const scaleY = dy !== 0 ? halfH / Math.abs(dy) : Infinity;
  const t = Math.min(scaleX, scaleY);
  return {
    x: Number((cx + dx * t).toFixed(1)),
    y: Number((cy + dy * t).toFixed(1))
  };
}

function buildHarborSVG(unlockedPorts) {
  const { width: W, height: H } = MAP_VIEWBOX;
  const svg = svgEl("svg", {
    viewBox: `0 0 ${W} ${H}`,
    class: "harbor-svg",
    role: "img",
    "aria-label": "True-scale Eastern Mediterranean map connecting Athens, Corinth, Ephesus, Alexandria, Delphi, and Patmos"
  });

  // Layer 1: Defs (sea gradient, coastline clipPath, soft filters)
  const defs = svgEl("defs");

  const seaGrad = svgEl("radialGradient", { id: "aegean-sea-grad", cx: "48%", cy: "38%", r: "70%" });
  seaGrad.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#E6F0F5" }));
  seaGrad.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#CFE0EA" }));
  defs.appendChild(seaGrad);

  const landClip = svgEl("clipPath", { id: "med-land-clip" });
  landClip.appendChild(svgEl("path", { d: LAND_PATH }));
  defs.appendChild(landClip);

  const haloFilter = svgEl("filter", {
    id: "label-halo-blur",
    x: "-30%",
    y: "-30%",
    width: "160%",
    height: "160%"
  });
  haloFilter.appendChild(svgEl("feGaussianBlur", { stdDeviation: "4.5" }));
  defs.appendChild(haloFilter);

  const regionSoft = svgEl("filter", {
    id: "region-soft-edge",
    x: "-20%",
    y: "-20%",
    width: "140%",
    height: "140%"
  });
  regionSoft.appendChild(svgEl("feGaussianBlur", { stdDeviation: "8" }));
  defs.appendChild(regionSoft);

  svg.appendChild(defs);

  // Layer 2: Sea background, graticule lines, compass rose, sea labels
  svg.appendChild(svgEl("rect", { x: 0, y: 0, width: W, height: H, fill: "url(#aegean-sea-grad)" }));

  const gratGroup = svgEl("g", { class: "map-graticule" });
  for (const lat of GRATICULE.lats) {
    gratGroup.appendChild(svgEl("line", {
      x1: 0, y1: lat.y, x2: W, y2: lat.y,
      stroke: "#9AB4C5", "stroke-width": "0.8", "stroke-dasharray": "4 6", opacity: "0.55"
    }));
    const t = svgEl("text", { x: 10, y: lat.y - 5, class: "graticule-label" });
    t.textContent = lat.label;
    gratGroup.appendChild(t);
  }
  for (const lon of GRATICULE.lons) {
    gratGroup.appendChild(svgEl("line", {
      x1: lon.x, y1: 0, x2: lon.x, y2: H,
      stroke: "#9AB4C5", "stroke-width": "0.8", "stroke-dasharray": "4 6", opacity: "0.55"
    }));
    const t = svgEl("text", { x: lon.x + 5, y: H - 10, class: "graticule-label" });
    t.textContent = lon.label;
    gratGroup.appendChild(t);
  }
  svg.appendChild(gratGroup);

  // Subtle compass rose in lower-left open Mediterranean
  const compass = svgEl("g", { transform: "translate(88, 560)", opacity: "0.55" });
  compass.appendChild(svgEl("circle", { cx: 0, cy: 0, r: 24, fill: "none", stroke: "#14365D", "stroke-width": "1" }));
  compass.appendChild(svgEl("circle", { cx: 0, cy: 0, r: 19, fill: "none", stroke: "#14365D", "stroke-width": "0.6", "stroke-dasharray": "2 3" }));
  compass.appendChild(svgEl("path", { d: "M 0 -29 L 4.5 -4.5 L 29 0 L 4.5 4.5 L 0 29 L -4.5 4.5 L -29 0 L -4.5 -4.5 Z", fill: "#14365D" }));
  const nLabel = svgEl("text", { x: 0, y: -34, "text-anchor": "middle", fill: "#14365D", "font-size": "10", "font-weight": "700", "font-family": "Gentium Plus, Noto Serif, serif" });
  nLabel.textContent = "N";
  compass.appendChild(nLabel);
  svg.appendChild(compass);

  // Sea labels
  for (const lbl of SEA_LABELS.filter((s) => s.cls.startsWith("sea"))) {
    const t = svgEl("text", {
      x: lbl.x,
      y: lbl.y,
      "text-anchor": "middle",
      class: lbl.cls
    });
    t.textContent = lbl.text;
    svg.appendChild(t);
  }

  // Layer 3: Real Natural Earth landmasses (muted limestone base for unexplored land)
  svg.appendChild(svgEl("path", {
    d: LAND_PATH,
    fill: "#EAE3D4",
    class: "map-land-base"
  }));

  // Layer 4: Progressive colored regions clipped strictly to real coastlines
  const regionsLayer = svgEl("g", { "clip-path": "url(#med-land-clip)" });
  const portStates = {};
  for (const port of PORTS) {
    const geo = PORT_GEO[port.id];
    const isUnlocked = unlockedPorts.includes(port.id);
    const isSelected = state.selectedPortId === port.id;
    const progress = getPortProgress(state.profile.cards, state.letters, port.id);
    const allMastered = progress.masteredCount === progress.total && progress.total > 0;
    const pin = projectLatLon(geo.lat, geo.lon);

    // Exploration ratio: distinct per-port watercolor tint; Split = amber, Mastered = emerald-teal
    const pairedRatio = progress.total > 0 ? progress.pairedReviewedCount / progress.total : 0;
    const splitRatio = progress.total > 0 ? (progress.splitCount + progress.masteredCount) / progress.total : 0;
    const tint = (geo.wash && geo.wash.tint) || "#C86D44";

    let regionFill = tint;
    let regionOpacity = 0;
    if (allMastered) {
      regionFill = "#1B7A68";
      regionOpacity = 0.64;
    } else if (isUnlocked) {
      if (splitRatio > 0) {
        regionFill = "#E0A82E";
        regionOpacity = 0.52 + splitRatio * 0.12;
      } else if (pairedRatio > 0) {
        regionFill = tint;
        regionOpacity = 0.48 + pairedRatio * 0.12;
      } else {
        regionFill = tint;
        regionOpacity = 0.38;
      }
    }

    portStates[port.id] = { geo, isUnlocked, isSelected, progress, allMastered, pin };

    if (regionOpacity > 0 && geo.wash) {
      const gradId = `region-grad-${port.id}`;
      const rGrad = svgEl("radialGradient", {
        id: gradId,
        cx: "50%",
        cy: "50%",
        r: "50%"
      });
      rGrad.appendChild(svgEl("stop", { offset: "0%", "stop-color": regionFill, "stop-opacity": "0.95" }));
      rGrad.appendChild(svgEl("stop", { offset: "48%", "stop-color": regionFill, "stop-opacity": "0.62" }));
      rGrad.appendChild(svgEl("stop", { offset: "100%", "stop-color": regionFill, "stop-opacity": "0" }));
      defs.appendChild(rGrad);

      const scale = isSelected ? 1.08 : 1;
      regionsLayer.appendChild(svgEl("ellipse", {
        cx: geo.wash.cx,
        cy: geo.wash.cy,
        rx: (geo.wash.rx * scale).toFixed(1),
        ry: (geo.wash.ry * scale).toFixed(1),
        fill: `url(#${gradId})`,
        opacity: regionOpacity.toFixed(2),
        class: `map-region ${isSelected ? "is-selected" : ""}`
      }));
    }
    if (allMastered) {
      const glowId = `emerald-glow-${port.id}`;
      const eGrad = svgEl("radialGradient", { id: glowId, cx: "50%", cy: "50%", r: "50%" });
      eGrad.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#1B7A68", "stop-opacity": "0.7" }));
      eGrad.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#1B7A68", "stop-opacity": "0" }));
      defs.appendChild(eGrad);

      regionsLayer.appendChild(svgEl("circle", {
        cx: pin.x,
        cy: pin.y,
        r: 36,
        fill: `url(#${glowId})`,
        class: "map-region"
      }));
    }
  }
  svg.appendChild(regionsLayer);

  // Layer 5: Razor-sharp coastline ink stroke on top of region washes
  svg.appendChild(svgEl("path", {
    d: LAND_PATH,
    fill: "none",
    stroke: "#B3A58C",
    "stroke-width": "1.15",
    "stroke-linejoin": "round"
  }));

  // Island labels on top of land
  for (const lbl of SEA_LABELS.filter((s) => s.cls === "island-label")) {
    const t = svgEl("text", {
      x: lbl.x,
      y: lbl.y,
      "text-anchor": "middle",
      class: lbl.cls
    });
    t.textContent = lbl.text;
    svg.appendChild(t);
  }

  // Layer 6: Curved dotted maritime sailing route between true geographic pins
  const routeLayer = svgEl("g", { class: "map-routes", "pointer-events": "none" });
  for (let i = 0; i < PORTS.length - 1; i += 1) {
    const a = portStates[PORTS[i].id].pin;
    const b = portStates[PORTS[i + 1].id].pin;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    // Gentle maritime curve perpendicular to segment (extra west arc for Ephesus -> Alexandria)
    const isEphesusToAlex = PORTS[i].id === 3 && PORTS[i + 1].id === 4;
    const bend = isEphesusToAlex ? 92 : Math.min(46, dist * 0.16);
    const nx = -dy / dist;
    const ny = dx / dist;
    const cx = Number((mx + nx * bend).toFixed(1));
    const cy = Number((my + ny * bend).toFixed(1));

    const nextUnlocked = unlockedPorts.includes(PORTS[i + 1].id);
    routeLayer.appendChild(svgEl("path", {
      d: `M ${a.x} ${a.y} Q ${cx} ${cy}, ${b.x} ${b.y}`,
      fill: "none",
      stroke: nextUnlocked ? "#14365D" : "#7F96A8",
      "stroke-width": nextUnlocked ? "2.4" : "1.7",
      "stroke-dasharray": nextUnlocked ? "6 5" : "4 6",
      "stroke-linecap": "round",
      opacity: nextUnlocked ? "0.9" : "0.7"
    }));
  }
  svg.appendChild(routeLayer);

  // Layer 7: Leader lines connecting true pins to frosted callout cards
  const CARD_W = 164;
  const CARD_H = 56;
  const leaderLayer = svgEl("g", { class: "map-leaders", "pointer-events": "none" });
  for (const port of PORTS) {
    const { geo, pin, isUnlocked, isSelected } = portStates[port.id];
    const anchor = nearestRectAnchor(geo.cx, geo.cy, CARD_W, CARD_H, pin.x, pin.y);
    leaderLayer.appendChild(svgEl("line", {
      x1: pin.x,
      y1: pin.y,
      x2: anchor.x,
      y2: anchor.y,
      stroke: isSelected ? "#C85A32" : isUnlocked ? "#14365D" : "#6D7E8C",
      "stroke-width": isSelected ? "1.8" : "1.2",
      "stroke-dasharray": isSelected ? "" : "2 2",
      opacity: isSelected ? "0.95" : "0.72"
    }));
  }
  svg.appendChild(leaderLayer);

  // Layer 8: Interactive port nodes (pin + frosted callout card with padlock icon & lanterns)
  for (const port of PORTS) {
    const { geo, isUnlocked, isSelected, progress, allMastered, pin } = portStates[port.id];

    const g = svgEl("g", {
      class: `port-node ${isSelected ? "is-selected" : ""}`,
      tabindex: "0",
      role: "button",
      "aria-label": `${port.name}, ${geo.region} (${port.subtitle}) — ${isUnlocked ? `${progress.masteredCount} of ${progress.total} mastered` : "Locked"}`
    });

    g.addEventListener("click", () => {
      state.selectedPortId = port.id;
      renderMapView();
    });
    g.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.code === "Space") {
        e.preventDefault();
        state.selectedPortId = port.id;
        renderMapView();
      }
    });

    // True geographic harbor pin
    if (isSelected) {
      g.appendChild(svgEl("circle", {
        cx: pin.x,
        cy: pin.y,
        r: 11,
        fill: "rgba(200, 90, 50, 0.22)",
        stroke: "#C85A32",
        "stroke-width": "1.6"
      }));
    }
    g.appendChild(svgEl("circle", {
      class: "map-pin",
      cx: pin.x,
      cy: pin.y,
      r: isSelected ? 6 : 5,
      fill: !isUnlocked ? "#7C8A96" : allMastered ? "#1B7A68" : isSelected ? "#C85A32" : "#14365D",
      stroke: "#FFFDF8",
      "stroke-width": "1.8"
    }));

    // Callout card position
    const cardX = geo.cx - CARD_W / 2;
    const cardY = geo.cy - CARD_H / 2;

    // Soft blurred white outer halo
    g.appendChild(svgEl("rect", {
      x: cardX - 4,
      y: cardY - 3,
      width: CARD_W + 8,
      height: CARD_H + 6,
      rx: 16,
      fill: "#FFFDF8",
      opacity: "0.9",
      filter: "url(#label-halo-blur)"
    }));
    // Frosted card pill
    g.appendChild(svgEl("rect", {
      class: "port-card-pill",
      x: cardX,
      y: cardY,
      width: CARD_W,
      height: CARD_H,
      rx: 13,
      fill: isSelected ? "rgba(255, 252, 245, 0.96)" : "rgba(255, 253, 248, 0.90)",
      stroke: isSelected ? "#C85A32" : allMastered ? "#2D6A4F" : "rgba(20, 54, 93, 0.16)",
      "stroke-width": isSelected ? "2.2" : "1.1"
    }));

    // Left medallion circle inside callout card
    const medX = cardX + 26;
    const medY = cardY + CARD_H / 2;
    g.appendChild(svgEl("circle", {
      class: "port-ring",
      cx: medX,
      cy: medY,
      r: 16,
      fill: !isUnlocked ? "#E4DFD4" : allMastered ? "#1B7A68" : "#FFFDF8",
      stroke: !isUnlocked ? "#9EA8B0" : allMastered ? "#125447" : isSelected ? "#C85A32" : "#14365D",
      "stroke-width": "2"
    }));

    if (isUnlocked) {
      const num = svgEl("text", {
        x: medX,
        y: medY + 5,
        "text-anchor": "middle",
        "font-family": "Gentium Plus, Noto Serif, serif",
        "font-size": "15",
        "font-weight": "700",
        fill: allMastered ? "#FFFDF8" : "#14365D"
      });
      num.textContent = String(port.id);
      g.appendChild(num);
    } else {
      // Crisp vector padlock icon
      const lockIcon = svgEl("g", {
        transform: `translate(${medX}, ${medY})`,
        "aria-hidden": "true"
      });
      lockIcon.appendChild(svgEl("path", {
        d: "M -4.2 -1.2 V -4.2 A 4.2 4.2 0 0 1 4.2 -4.2 V -1.2",
        fill: "none",
        stroke: "#556473",
        "stroke-width": "2",
        "stroke-linecap": "round"
      }));
      lockIcon.appendChild(svgEl("rect", {
        x: -6.2,
        y: -1.2,
        width: 12.4,
        height: 9.8,
        rx: 2.2,
        fill: "#556473"
      }));
      lockIcon.appendChild(svgEl("circle", {
        cx: 0,
        cy: 2.8,
        r: 1.3,
        fill: "#E4DFD4"
      }));
      lockIcon.appendChild(svgEl("rect", {
        x: -0.7,
        y: 3.5,
        width: 1.4,
        height: 2.6,
        rx: 0.7,
        fill: "#E4DFD4"
      }));
      g.appendChild(lockIcon);
    }

    // Right text stack
    const textX = cardX + 50;
    const nameText = svgEl("text", {
      x: textX,
      y: cardY + 20,
      "font-family": "Gentium Plus, Noto Serif, serif",
      "font-size": "15",
      "font-weight": "700",
      fill: isUnlocked ? "#14365D" : "#4A5968"
    });
    nameText.textContent = port.name;
    g.appendChild(nameText);

    const readinessForMap = getUnlockReadiness(
      state.profile.cards,
      state.letters,
      state.profile.settings,
      state.profile.unlockedPortMax
    );
    const isNextPort = Boolean(readinessForMap.nextPort && readinessForMap.nextPort.id === port.id);
    const subText = svgEl("text", {
      x: textX,
      y: cardY + 34,
      "font-family": "Inter, sans-serif",
      "font-size": "10",
      "font-weight": "600",
      fill: isUnlocked ? "#3E5063" : (isNextPort && readinessForMap.canUnlockNext ? "#9B3F1F" : "#556473")
    });
    subText.textContent = isUnlocked
      ? `${progress.masteredCount}/${progress.total} mastered`
      : isNextPort
        ? (readinessForMap.canUnlockNext
          ? "Ready to unlock!"
          : (readinessForMap.neededToUnlock === 0 && readinessForMap.unstartedUnlockedLetters > 0
            ? `Start ${readinessForMap.unstartedUnlockedLetters} new`
            : `Master ${readinessForMap.neededToUnlock} more`))
        : `Port ${port.id - 1} required`;
    g.appendChild(subText);

    // Progressive 1/3rd pie-wedge harbor beacons aligned along bottom of right column
    const count = progress.letters.length;
    const beaconR = 4.4;
    const spread = count > 1 ? Math.min(13.8, 96 / (count - 1)) : 0;
    const beaconY = cardY + 46;
    progress.letters.forEach((letter, idx) => {
      const status = getLetterStatus(state.profile.cards, letter);
      const bx = Number((textX + 5 + idx * spread).toFixed(2));
      const labelStatus = status === "learning" ? "paired (1/3)" : status === "split" ? "split (2/3)" : status === "mastered" ? "mastered (3/3)" : "unexplored (0/3)";
      const lantern = buildBeaconSVG(bx, beaconY, beaconR, status, `${letter.upper} ${letter.lower} (${letter.name}): ${labelStatus}`);
      g.appendChild(lantern);
    });

    svg.appendChild(g);
  }

  return svg;
}

/* ---------- Views ---------- */

function renderOnboardingView() {
  mainEl.innerHTML = "";
  state.activeKeyHandler = null;

  const card = el("section", "card onboarding-card");
  card.appendChild(el("div", "onboarding-greek greek-serif", { text: "ΣΤΑΘΜΟΣ" }));
  card.appendChild(el("h1", "onboarding-title", { text: "Welcome aboard Stathmos" }));
  card.appendChild(el("p", "onboarding-copy", {
    text: "Master the Classical and Biblical Greek alphabet and diphthongs across six Aegean ports. Enter your name to start your private voyage—progress saves locally on this device, and you can add more learners anytime."
  }));

  const form = el("form", "onboarding-form");
  const input = el("input", "text-input onboarding-input", {
    type: "text",
    id: "onboarding-name-input",
    name: "learnerName",
    maxlength: "32",
    placeholder: "Enter your name…",
    "aria-label": "Your learner name"
  });
  const submitBtn = el("button", "btn btn-terracotta onboarding-submit", {
    type: "submit",
    text: "Begin Voyage"
  });
  form.appendChild(input);
  form.appendChild(submitBtn);

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const res = addProfile(input.value, state.letters);
    if (!res.ok) {
      showToast(res.error, "warning");
      input.focus();
      return;
    }
    state.profiles = res.profiles;
    state.currentView = "map";
    switchProfile(res.profileMeta.id);
    showToast(`Welcome aboard, ${res.profileMeta.name}!`, "success");
  });
  card.appendChild(form);

  const altRow = el("div", "onboarding-alt");
  altRow.appendChild(el("span", "muted-text", { text: "Already have a Stathmos backup?" }));
  const fileInput = el("input", "", {
    type: "file",
    id: "onboarding-import-file",
    name: "onboardingImportFile",
    accept: ".json,application/json",
    hidden: true
  });
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    const text = await file.text();
    const res = importAsNewProfileJSON(text, state.letters);
    fileInput.value = "";
    if (!res.ok) {
      showToast(res.error, "warning");
      return;
    }
    state.profiles = res.profiles;
    state.currentView = "map";
    switchProfile(res.profileMeta.id);
    showToast(`Restored ${res.profileMeta.name}'s voyage!`, "success");
  });
  altRow.appendChild(fileInput);
  altRow.appendChild(el("button", "btn btn-ghost btn-sm", {
    type: "button",
    text: "Import Backup (JSON)",
    onClick: () => fileInput.click()
  }));
  card.appendChild(altRow);

  mainEl.appendChild(card);
  setTimeout(() => input.focus(), 20);
}

function buildStreakDirGroup(icon, value, target, label) {
  const isComplete = value >= target;
  const dir = el("span", `letter-streak-dir ${isComplete ? "is-complete" : ""}`, {
    title: `${label}: ${value}/${target}`,
    "aria-label": `${label}: ${value} of ${target}`
  });
  dir.appendChild(el("span", "letter-streak-icon", { "aria-hidden": "true", text: icon }));
  const pips = el("span", "streak-pips");
  for (let i = 0; i < target; i += 1) {
    pips.appendChild(el("span", `streak-pip ${i < value ? "filled" : ""}`));
  }
  dir.appendChild(pips);
  return dir;
}

function buildCardStreakRows(letter, status, cards) {
  const wrap = el("div", "letter-card-streaks");
  if (status === "learning") {
    const c = cards[`${letter.id}:paired`];
    if (!c) return null;
    const target = getStreakTarget(c);
    const row = el("div", "letter-streak-row is-paired");
    const dirs = el("div", "letter-streak-dirs");
    dirs.appendChild(buildStreakDirGroup("🔊", c.streakL2P || 0, target, "Sound Match (Letter → Sound)"));
    dirs.appendChild(buildStreakDirGroup("🔤", c.streakP2L || 0, target, "Dictation Tile (Sound → Letter)"));
    row.appendChild(dirs);
    wrap.appendChild(row);
    return wrap;
  }

  const forms = getExpectedSplitForms(letter);
  let hasAny = false;
  for (const f of forms) {
    const c = cards[`${letter.id}:${f}`];
    if (!c) continue;
    hasAny = true;
    const target = getStreakTarget(c);
    const isMastered = c.state === "mastered";
    const glyph = f === "upper" ? letter.upper : f === "lower" ? letter.lower : (letter.final || "ς");
    const l2p = isMastered ? target : (c.streakL2P || 0);
    const p2l = isMastered ? target : (c.streakP2L || 0);

    const row = el("div", `letter-streak-row ${isMastered ? "is-form-mastered" : ""}`);
    row.appendChild(el("span", "letter-streak-glyph", { text: glyph }));
    const dirs = el("div", "letter-streak-dirs");
    dirs.appendChild(buildStreakDirGroup("🔊", l2p, target, `${glyph} Sound Match (Letter → Sound)`));
    dirs.appendChild(buildStreakDirGroup("🔤", p2l, target, `${glyph} Dictation Tile (Sound → Letter)`));
    if (isMastered) {
      dirs.appendChild(el("span", "letter-streak-check", { "aria-label": "Mastered", text: "✓" }));
    }
    row.appendChild(dirs);
    wrap.appendChild(row);
  }
  return hasAny ? wrap : null;
}

function renderMapView() {
  mainEl.innerHTML = "";
  const todayStr = getTodayISO();
  const readiness = getUnlockReadiness(
    state.profile.cards,
    state.letters,
    state.profile.settings,
    state.profile.unlockedPortMax
  );
  const unlockedPorts = readiness.unlockedPorts;
  const daily = buildDailyQueue(
    state.profile.cards,
    state.letters,
    state.profile.settings,
    state.profile.stats,
    todayStr,
    { unlockedPortMax: state.profile.unlockedPortMax }
  );
  const summary = getMasterySummary(state.profile.cards, state.letters);

  const dailyGoalMetWithMore = daily.queue.length === 0 && daily.availableNewCount > 0;
  const maxBatch = Math.max(1, Number(state.profile.settings.newCardsPerDay) || 4);
  const nextBatchSize = Math.min(maxBatch, daily.availableNewCount);

  // Daily Voyage Summary Card
  const hero = el("section", "card voyage-summary");
  const left = el("div");
  left.appendChild(el("div", "summary-greeting", { text: `${state.profile.displayName}'s Voyage Log` }));
  left.appendChild(el("h1", "summary-heading", {
    text: readiness.canUnlockNext && readiness.nextPort
      ? `${readiness.nextPort.name} is ready to unlock!`
      : daily.queue.length > 0
        ? "Ready for today's crossing?"
        : dailyGoalMetWithMore
          ? "Daily goal reached — keep going?"
          : "Today's watch is complete"
  }));

  const statsRow = el("div", "summary-stats");
  const statItems = [
    [String(daily.activeUnmasteredCount + daily.dueCount), "To Master"],
    [String(daily.queue.length > 0 ? daily.newCount : daily.availableNewCount), daily.queue.length > 0 ? "New Queued" : "New Ready"],
    [`${state.profile.stats.streakDays || 0}d`, "Streak"],
    [`${summary.mastered}/${summary.total}`, "Mastered"]
  ];
  for (const [val, label] of statItems) {
    const item = el("div", "stat-item");
    item.appendChild(el("span", "stat-num", { text: val }));
    item.appendChild(el("span", "stat-label", { text: label }));
    statsRow.appendChild(item);
  }
  left.appendChild(statsRow);

  const pct = Math.round((summary.mastered / Math.max(1, summary.total)) * 100);
  const track = el("div", "mastery-track");
  const fill = el("div", "mastery-fill");
  fill.style.width = `${pct}%`;
  track.appendChild(fill);
  left.appendChild(track);
  hero.appendChild(left);

  const right = el("div", "summary-cta");
  if (readiness.canUnlockNext && readiness.nextPort) {
    right.appendChild(el("button", "btn btn-terracotta btn-voyage-cta", {
      type: "button",
      text: `⚓ Unlock ${readiness.nextPort.name}`,
      onClick: () => unlockNextPort(readiness.nextPort.id)
    }));
    right.appendChild(el("span", "summary-cta-note", {
      text: `${readiness.masteredUnlockedLetters}/${readiness.totalUnlockedLetters} unlocked letters mastered`
    }));
    if (daily.queue.length > 0) {
      right.appendChild(el("button", "btn btn-secondary btn-sm", {
        type: "button",
        text: `Keep Reviewing (${daily.queue.length})`,
        onClick: () => startStudySession({ portId: null, mode: "auto", practiceExtra: true, practiceMode: "review-only" })
      }));
    }
  } else if (daily.queue.length > 0) {
    right.appendChild(el("button", "btn btn-voyage-cta", {
      type: "button",
      text: `Start Daily Voyage (${daily.queue.length})`,
      onClick: () => startStudySession({ portId: null, mode: "auto", practiceExtra: true })
    }));
    right.appendChild(el("span", "summary-cta-note", {
      text: readiness.nextPort
        ? formatUnlockHint(readiness)
        : `All ${PORTS.length} ports unlocked`
    }));
  } else if (dailyGoalMetWithMore) {
    right.appendChild(el("button", "btn btn-voyage-cta", {
      type: "button",
      text: `Learn Next Cards (${nextBatchSize})`,
      onClick: () => startStudySession({ portId: null, mode: "auto", ignoreDailyNewCap: true })
    }));
    right.appendChild(el("span", "summary-cta-note", {
      text: `Recommended ${maxBatch}/day goal met · ${daily.availableNewCount} new ready`
    }));
    right.appendChild(el("button", "btn btn-secondary btn-sm", {
      type: "button",
      text: "Review Learned Cards",
      onClick: () => startStudySession({ portId: null, mode: "auto", practiceExtra: true, practiceMode: "review-only" })
    }));
  } else {
    right.appendChild(el("button", "btn btn-voyage-cta", {
      type: "button",
      text: "Practice Extra Review",
      onClick: () => startStudySession({ portId: null, mode: "auto", practiceExtra: true, practiceMode: "review-only" })
    }));
    right.appendChild(el("span", "summary-cta-note", {
      text: `${unlockedPorts.length} of ${PORTS.length} ports unlocked`
    }));
  }
  hero.appendChild(right);
  mainEl.appendChild(hero);

  // Harbor Route Map Card
  const mapCard = el("section", "card map-card");
  const mapHeader = el("div", "map-header");
  mapHeader.appendChild(el("h2", "", { text: "The Aegean Voyage — Eastern Mediterranean" }));
  const legend = el("div", "map-legend");
  legend.innerHTML = `
    <span class="legend-item">${buildLegendIconHTML("new")}Unexplored</span>
    <span class="legend-item">${buildLegendIconHTML("learning")}Paired</span>
    <span class="legend-item">${buildLegendIconHTML("split")}Split</span>
    <span class="legend-item">${buildLegendIconHTML("mastered")}Mastered</span>
  `;
  mapHeader.appendChild(legend);
  mapCard.appendChild(mapHeader);

  const svgWrap = el("div", "map-svg-wrap");
  svgWrap.appendChild(buildHarborSVG(unlockedPorts));
  mapCard.appendChild(svgWrap);
  mainEl.appendChild(mapCard);

  // Port Inspector Card
  const port = PORTS.find((p) => p.id === state.selectedPortId) || PORTS[0];
  const portUnlocked = unlockedPorts.includes(port.id);
  const portProgress = getPortProgress(state.profile.cards, state.letters, port.id);

  const inspector = el("section", "card port-inspector");
  const head = el("div", "port-inspector-head");
  const titleWrap = el("div", "port-title-wrap");
  const h3 = el("h3");
  h3.textContent = `${port.id}. ${port.name}`;
  h3.appendChild(el("span", "port-greek-label", { text: port.greekName }));
  titleWrap.appendChild(h3);
  titleWrap.appendChild(el("div", "port-subtitle", { text: port.subtitle }));
  titleWrap.appendChild(el("p", "port-desc", { text: port.description }));
  head.appendChild(titleWrap);

  const portBadgeWrap = el("div");
  portBadgeWrap.appendChild(el("span", `badge ${portUnlocked ? "badge-interval" : "badge-form"}`, {
    text: portUnlocked
      ? `${portProgress.masteredCount}/${portProgress.total} Mastered`
      : `Locked`
  }));
  head.appendChild(portBadgeWrap);
  inspector.appendChild(head);

  const letterGrid = el("div", "letter-grid");
  for (const letter of portProgress.letters) {
    const status = getLetterStatus(state.profile.cards, letter);
    const lCard = el("div", `letter-card ${status === "mastered" ? "is-mastered" : ""}`);
    const top = el("div", "letter-card-top");
    top.appendChild(el("span", "letter-card-glyphs", {
      text: letter.final ? `${letter.upper} ${letter.lower} ${letter.final}` : `${letter.upper} ${letter.lower}`
    }));
    top.appendChild(el("span", `status-chip status-${status}`, { text: status === "learning" ? "paired" : status }));
    lCard.appendChild(top);

    const meta = el("div", "letter-card-meta");
    meta.appendChild(el("span", "letter-card-phoneme", { text: letter.phoneme }));
    meta.appendChild(el("span", "", {
      text: state.profile.settings.showLetterNames ? letter.name : letter.cue.split(" (")[0]
    }));
    lCard.appendChild(meta);

    if (status === "learning" || status === "split") {
      const streakRows = buildCardStreakRows(letter, status, state.profile.cards);
      if (streakRows) {
        lCard.appendChild(streakRows);
      }
    }
    letterGrid.appendChild(lCard);
  }
  inspector.appendChild(letterGrid);

  const actions = el("div", "port-actions");
  if (portUnlocked) {
    const unlockInfo = readiness.nextPort
      ? (readiness.canUnlockNext
        ? `${readiness.nextPort.name} is ready to unlock!`
        : `${readiness.masteredUnlockedLetters}/${readiness.totalUnlockedLetters} unlocked letters mastered · ${formatUnlockHint(readiness)}`)
      : `${portProgress.masteredCount}/${portProgress.total} mastered`;
    actions.appendChild(el("span", "muted-text", { text: unlockInfo }));

    const modeBtns = el("div", "mode-buttons");
    for (const m of DRILL_MODES) {
      const btnCls = m.id === "auto" ? "btn btn-primary btn-sm" : "btn btn-secondary btn-sm";
      modeBtns.appendChild(el("button", btnCls, {
        type: "button",
        text: m.id === "auto" ? `Drill ${port.name}` : m.shortLabel,
        onClick: () => startStudySession({ portId: port.id, mode: m.id, practiceExtra: true, ignoreDailyNewCap: true })
      }));
    }
    actions.appendChild(modeBtns);
  } else if (readiness.canUnlockNext && readiness.nextPort && readiness.nextPort.id === port.id) {
    actions.appendChild(el("div", "unlock-ready-banner", {
      text: `${readiness.masteredUnlockedLetters} of ${readiness.totalUnlockedLetters} unlocked letters are mastered — ${port.name} is ready to open!`
    }));
    actions.appendChild(el("button", "btn btn-terracotta", {
      type: "button",
      text: `⚓ Unlock & Sail to ${port.name}`,
      onClick: () => unlockNextPort(port.id)
    }));
  } else {
    const isImmediateNext = readiness.nextPort && readiness.nextPort.id === port.id;
    const ruleText = readiness.unlockMargin === 0
      ? "all"
      : `all but ${readiness.unlockMargin}`;
    const lockMsg = isImmediateNext
      ? (readiness.neededToUnlock === 0 && readiness.unstartedUnlockedLetters > 0
        ? `${formatUnlockHint(readiness)}, or enable "Unlock All Ports" in Settings.`
        : `Start every letter and master ${ruleText} currently unlocked letters (${readiness.masteredUnlockedLetters}/${readiness.totalUnlockedLetters} mastered — ${formatUnlockHint(readiness)}), or enable "Unlock All Ports" in Settings.`)
      : `Unlock previous islands first (${readiness.masteredUnlockedLetters}/${readiness.totalUnlockedLetters} unlocked letters mastered).`;
    actions.appendChild(el("div", "lock-banner", { text: lockMsg }));
  }
  inspector.appendChild(actions);
  mainEl.appendChild(inspector);
}

function renderStudyView() {
  cleanupActiveDrill();
  mainEl.innerHTML = "";

  if (!state.session) {
    const todayStr = getTodayISO();
    const built = buildDailyQueue(
      state.profile.cards,
      state.letters,
      state.profile.settings,
      state.profile.stats,
      todayStr,
      { practiceExtra: true, unlockedPortMax: state.profile.unlockedPortMax }
    );
    state.session = {
      portId: null,
      mode: state.selectedDrillMode,
      queue: built.queue.map((c) => c.id),
      initialCount: built.queue.length,
      completedCount: 0,
      correctCount: 0,
      missedCount: 0,
      turnIndex: 0,
      remediationCardId: null,
      promotedLetters: [],
      masteredLetters: [],
      isPracticeExtra: built.isPracticeExtra
    };
  }

  const sess = state.session;
  const portMeta = sess.portId ? PORTS.find((p) => p.id === sess.portId) : null;

  const layout = el("div", "study-layout");
  const sidebar = el("aside", "study-sidebar");
  const stage = el("div", "study-stage");

  sidebar.appendChild(el("button", "btn btn-ghost btn-sm study-back-btn", {
    type: "button",
    text: "← Back to Map",
    onClick: () => {
      state.session = null;
      navigate("map");
    }
  }));

  const progressWrap = el("div", "session-progress-wrap");
  const totalTarget = Math.max(1, sess.initialCount);
  const donePct = Math.min(100, Math.round((sess.completedCount / totalTarget) * 100));
  const labelRow = el("div", "session-progress-label");
  labelRow.appendChild(el("span", "", {
    text: portMeta ? `${portMeta.name} Drill` : (sess.isPracticeExtra ? "Extra Practice" : "Daily Voyage")
  }));
  labelRow.appendChild(el("span", "", {
    text: `${sess.completedCount} / ${sess.initialCount} cleared`
  }));
  progressWrap.appendChild(labelRow);
  const pbar = el("div", "progress-bar");
  const pfill = el("div", "progress-bar-fill");
  pfill.style.width = `${donePct}%`;
  pbar.appendChild(pfill);
  progressWrap.appendChild(pbar);
  sidebar.appendChild(progressWrap);

  // Mode selector pills
  const modeSection = el("div", "study-sidebar-section");
  modeSection.appendChild(el("div", "study-sidebar-heading", { text: "Drill Mode" }));
  const modeBar = el("div", "drill-mode-bar");
  for (const m of DRILL_MODES) {
    const btn = el("button", `pill-btn mode-pill-btn ${sess.mode === m.id ? "active" : ""}`, {
      type: "button",
      onClick: () => {
        sess.mode = m.id;
        sess.remediationCardId = null;
        state.selectedDrillMode = m.id;
        renderStudyView();
      }
    });
    btn.appendChild(el("span", "", { text: m.label }));
    if (m.tag && m.id !== "auto") {
      btn.appendChild(el("span", "mode-pill-tag", { text: m.tag }));
    }
    modeBar.appendChild(btn);
  }
  modeSection.appendChild(modeBar);
  sidebar.appendChild(modeSection);

  layout.appendChild(sidebar);
  layout.appendChild(stage);
  mainEl.appendChild(layout);

  // Session complete or empty
  if (sess.queue.length === 0) {
    const done = el("section", "card empty-state-card");
    done.appendChild(el("h2", "", {
      text: sess.initialCount > 0 ? "Harbor Watch Complete" : "All Caught Up for Today"
    }));
    done.appendChild(el("p", "", {
      text: sess.initialCount > 0
        ? `Strong work, ${state.profile.displayName}. Every card in this queue has been reviewed and scheduled.`
        : "There are no due or new cards remaining right now. Sail back to the map or run an extra practice pass."
    }));

    if (sess.initialCount > 0) {
      const stats = el("div", "complete-stats");
      const pairs = [
        [String(sess.completedCount), "Cleared"],
        [String(sess.missedCount), "Re-queued"],
        [String(sess.promotedLetters.length), "Split Promoted"]
      ];
      for (const [v, l] of pairs) {
        const box = el("div", "complete-stat");
        box.appendChild(el("strong", "", { text: v }));
        box.appendChild(el("span", "", { text: l }));
        stats.appendChild(box);
      }
      done.appendChild(stats);
    }

    const readiness = getUnlockReadiness(
      state.profile.cards,
      state.letters,
      state.profile.settings,
      state.profile.unlockedPortMax
    );
    const nextAvailable = buildDailyQueue(
      state.profile.cards,
      state.letters,
      state.profile.settings,
      state.profile.stats,
      getTodayISO(),
      { ignoreDailyNewCap: true, unlockedPortMax: state.profile.unlockedPortMax }
    );
    const maxBatch = Math.max(1, Number(state.profile.settings.newCardsPerDay) || 4);

    const promoteUnlockOnce = Boolean(
      readiness.canUnlockNext &&
      readiness.nextPort &&
      (state.profile.promptedUnlockPort || 1) < readiness.nextPort.id
    );
    const allUnlockedMastered = Boolean(
      readiness.canUnlockNext &&
      readiness.nextPort &&
      readiness.unmasteredUnlockedLetters === 0
    );
    if (promoteUnlockOnce) {
      state.profile.promptedUnlockPort = readiness.nextPort.id;
      persist();
    }

    if (readiness.nextPort) {
      const progressNoteText = (promoteUnlockOnce || allUnlockedMastered)
        ? `All set! ${readiness.masteredUnlockedLetters} of ${readiness.totalUnlockedLetters} unlocked letters mastered — ${readiness.nextPort.name} is ready to unlock.`
        : readiness.canUnlockNext
          ? `Island mastery: ${readiness.masteredUnlockedLetters} / ${readiness.totalUnlockedLetters} unlocked letters mastered · ${readiness.nextPort.name} can be unlocked anytime from the Harbor Map.`
          : `Island mastery: ${readiness.masteredUnlockedLetters} / ${readiness.totalUnlockedLetters} unlocked letters mastered. ${formatUnlockHint(readiness)}.`;
      const progressNote = el("p", "unlock-progress-note", { text: progressNoteText });
      done.appendChild(progressNote);
    }

    const completeActions = [];
    if (promoteUnlockOnce || allUnlockedMastered) {
      completeActions.push({
        label: `⚓ Unlock & Sail to ${readiness.nextPort.name}`,
        cls: "btn btn-terracotta",
        run: () => unlockNextPort(readiness.nextPort.id)
      });
      completeActions.push({
        label: allUnlockedMastered ? "Practice Review Round" : "Keep Reviewing Current Letters",
        cls: "btn btn-secondary",
        run: () => startStudySession({ portId: sess.portId, mode: sess.mode, practiceExtra: true, practiceMode: "review-only" })
      });
    } else if (nextAvailable.activeUnmasteredCount === 0 && nextAvailable.availableNewCount > 0) {
      const nextCount = Math.min(maxBatch, nextAvailable.availableNewCount);
      completeActions.push({
        label: `Introduce Next ${nextCount} New`,
        cls: "btn btn-terracotta",
        run: () => startStudySession({ portId: null, mode: sess.mode, ignoreDailyNewCap: true })
      });
      if (nextAvailable.dueCount > 0) {
        completeActions.push({
          label: "Continue Mastering Current Letters",
          cls: "btn btn-secondary",
          run: () => startStudySession({ portId: sess.portId, mode: sess.mode, practiceExtra: true, practiceMode: "review-only" })
        });
      }
    } else if (nextAvailable.activeUnmasteredCount > 0 || nextAvailable.dueCount > 0) {
      completeActions.push({
        label: "Continue Mastering Current Letters",
        cls: "btn btn-terracotta",
        run: () => startStudySession({ portId: sess.portId, mode: sess.mode, practiceExtra: true, practiceMode: "review-only" })
      });
      if (nextAvailable.availableNewCount > 0) {
        const nextCount = Math.min(maxBatch, nextAvailable.availableNewCount);
        completeActions.push({
          label: `Introduce Next ${nextCount} New`,
          cls: "btn btn-secondary",
          run: () => startStudySession({ portId: null, mode: sess.mode, ignoreDailyNewCap: true })
        });
      }
    } else {
      completeActions.push({
        label: "Practice Review Round",
        cls: "btn btn-terracotta",
        run: () => startStudySession({ portId: sess.portId, mode: sess.mode, practiceExtra: true, practiceMode: "review-only" })
      });
    }
    completeActions.push({
      label: "Back to Harbor Map",
      cls: "btn btn-primary",
      run: () => {
        state.session = null;
        navigate("map");
      }
    });

    const btns = el("div", "welcome-actions");
    btns.style.justifyContent = "center";
    completeActions.forEach((action, idx) => {
      btns.appendChild(el("button", action.cls, {
        type: "button",
        text: `${action.label}  [${idx + 1}]`,
        onClick: action.run
      }));
    });
    done.appendChild(btns);

    done.appendChild(el("p", "muted-text", {
      text: `Keyboard: 1–${completeActions.length} to choose · Enter / Space for ${completeActions[0].label} · Esc for Map`
    }));
    done.lastElementChild.style.marginTop = "14px";
    done.lastElementChild.style.marginBottom = "0";
    done.lastElementChild.style.fontSize = "0.82rem";

    state.activeKeyHandler = (e) => {
      if (/^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (completeActions[idx]) {
          e.preventDefault();
          completeActions[idx].run();
          return true;
        }
      }
      if (e.key === "Enter" || e.code === "Space") {
        e.preventDefault();
        completeActions[0].run();
        return true;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        state.session = null;
        navigate("map");
        return true;
      }
      return false;
    };

    stage.appendChild(done);
    return;
  }

  const isRemediation = Boolean(sess.remediationCardId && state.profile.cards[sess.remediationCardId]);
  const cardId = isRemediation ? sess.remediationCardId : sess.queue[0];
  const card = state.profile.cards[cardId];
  const letter = card ? state.lettersById[card.letterId] : null;
  if (!card || !letter) {
    if (isRemediation) sess.remediationCardId = null;
    else sess.queue.shift();
    renderStudyView();
    return;
  }

  const letterPort = PORTS.find((p) => p.id === letter.port) || PORTS[0];
  const unlockedPorts = getUnlockedPorts(
    state.profile.cards,
    state.letters,
    state.profile.settings,
    state.profile.unlockedPortMax
  );
  const targetKind = letter.kind || "letter";
  const sameKindAll = state.letters.filter((l) => (l.kind || "letter") === targetKind);
  const sameKindUnlocked = sameKindAll.filter((l) => unlockedPorts.includes(l.port));
  const poolForDrills = sameKindUnlocked.length >= 6 ? sameKindUnlocked : sameKindAll;
  const mode = pickExerciseMode(card, sess.mode, sess.turnIndex || 0, { remediation: isRemediation });

  const stageHost = el("div");
  stage.appendChild(stageHost);

  const onGrade = (grade) => handleCardGraded(cardId, grade, mode);
  const params = {
    card,
    letter,
    allLetters: poolForDrills,
    cards: state.profile.cards,
    settings: state.profile.settings,
    audio,
    portName: letterPort.name,
    onGrade,
    reason: isRemediation ? "remediation" : (card.state === "new" ? "intro" : "manual")
  };

  let controller;
  if (mode === "sound-match") {
    controller = renderSoundMatchDrill(stageHost, params);
  } else if (mode === "sound-check") {
    controller = renderSoundCheckDrill(stageHost, params);
  } else if (mode === "dictation") {
    controller = renderDictationDrill(stageHost, params);
  } else if (mode === "case-match") {
    controller = renderCaseMatchDrill(stageHost, params);
  } else {
    controller = renderLearnCard(stageHost, params);
  }
  state.activeKeyHandler = controller.handleKey;
  state.activeDrillCleanup = typeof controller.cleanup === "function" ? controller.cleanup : null;
}

function renderBlendingView() {
  mainEl.innerHTML = "";
  const unlockedPorts = getUnlockedPorts(
    state.profile.cards,
    state.letters,
    state.profile.settings,
    state.profile.unlockedPortMax
  );
  const controller = renderBlendingBoard(mainEl, {
    blends: state.blends,
    unlockedPorts,
    lettersById: state.lettersById,
    audio,
    onReturnToMap: () => navigate("map")
  });
  state.activeKeyHandler = controller.handleKey;
}

function renderSettingsView() {
  mainEl.innerHTML = "";
  state.activeKeyHandler = null;

  mainEl.appendChild(el("h1", "view-title", { text: "Settings & Voyage Tools" }));
  mainEl.appendChild(el("p", "view-subtitle", {
    text: `Configuring ${state.profile.displayName}'s profile (stored locally under stathmos_v1_${state.profile.profileId}).`
  }));

  const grid = el("div", "settings-grid");

  // Pedagogy & Study Settings
  const studyCard = el("section", "card settings-section");
  studyCard.appendChild(el("h2", "", { text: "Study Preferences" }));

  // Toggle: Show Letter Names
  const rowNames = el("div", "setting-row");
  const namesInfo = el("div");
  namesInfo.appendChild(el("div", "setting-label", { text: "Show Letter Names" }));
  namesInfo.appendChild(el("div", "setting-help", { text: "Off by default during drills to keep focus on the phoneme sound." }));
  const namesSwitch = el("label", "switch");
  const namesInput = el("input", "", {
    type: "checkbox",
    id: "setting-show-names",
    name: "showLetterNames",
    checked: state.profile.settings.showLetterNames,
    "aria-label": "Show Letter Names"
  });
  namesInput.addEventListener("change", () => {
    state.profile.settings.showLetterNames = namesInput.checked;
    persist();
    showToast(`Letter names ${namesInput.checked ? "shown" : "hidden"} during drills.`);
  });
  namesSwitch.appendChild(namesInput);
  namesSwitch.appendChild(el("span", "switch-slider"));
  rowNames.appendChild(namesInfo);
  rowNames.appendChild(namesSwitch);
  studyCard.appendChild(rowNames);

  // Toggle: Unlock All Ports
  const rowUnlock = el("div", "setting-row");
  const unlockInfo = el("div");
  unlockInfo.appendChild(el("div", "setting-label", { text: "Unlock All Ports" }));
  unlockInfo.appendChild(el("div", "setting-help", { text: "Override sequential harbor progression and open Blending Board immediately." }));
  const unlockSwitch = el("label", "switch");
  const unlockInput = el("input", "", {
    type: "checkbox",
    id: "setting-unlock-all",
    name: "unlockAllPorts",
    checked: state.profile.settings.unlockAllPorts,
    "aria-label": "Unlock All Ports"
  });
  unlockInput.addEventListener("change", () => {
    state.profile.settings.unlockAllPorts = unlockInput.checked;
    persist();
    showToast(unlockInput.checked ? `All ${PORTS.length} ports unlocked.` : "Sequential harbor progression restored.");
  });
  unlockSwitch.appendChild(unlockInput);
  unlockSwitch.appendChild(el("span", "switch-slider"));
  rowUnlock.appendChild(unlockInfo);
  rowUnlock.appendChild(unlockSwitch);
  studyCard.appendChild(rowUnlock);

  // Input: Recommended New Cards / Day
  const rowNew = el("div", "setting-row");
  const newInfo = el("div");
  newInfo.appendChild(el("div", "setting-label", { text: "Recommended New Cards / Day" }));
  newInfo.appendChild(el("div", "setting-help", { text: "Daily goal & session batch size (default 4). Recommendation only—you can always keep learning past your goal." }));
  const newInput = el("input", "num-input", {
    type: "number",
    id: "setting-new-per-day",
    name: "newCardsPerDay",
    min: "1",
    max: String(state.letters.length),
    value: String(state.profile.settings.newCardsPerDay),
    "aria-label": "Recommended New Cards Per Day"
  });
  newInput.addEventListener("change", () => {
    const val = Math.max(1, Math.min(state.letters.length, Math.round(Number(newInput.value) || 4)));
    newInput.value = String(val);
    state.profile.settings.newCardsPerDay = val;
    persist();
    showToast(`Recommended daily goal set to ${val} new cards.`);
  });
  rowNew.appendChild(newInfo);
  rowNew.appendChild(newInput);
  studyCard.appendChild(rowNew);

  // Select: Next Island Unlock Requirement
  const rowMargin = el("div", "setting-row");
  const marginInfo = el("div");
  marginInfo.appendChild(el("div", "setting-label", { text: "Next Island Unlock Rule" }));
  marginInfo.appendChild(el("div", "setting-help", { text: "How many unlocked letters (across all islands) must be mastered before the next island opens." }));
  const marginSelect = el("select", "select-input", {
    id: "setting-unlock-margin",
    name: "unlockMargin",
    "aria-label": "Next Island Unlock Rule"
  });
  for (const [val, label] of [["2", "All but 2 mastered"], ["1", "All but 1 mastered"], ["0", "All mastered"]]) {
    const opt = el("option", "", { value: val, text: label });
    if (String(state.profile.settings.unlockMargin ?? 2) === val) opt.selected = true;
    marginSelect.appendChild(opt);
  }
  marginSelect.addEventListener("change", () => {
    state.profile.settings.unlockMargin = Number(marginSelect.value);
    persist();
    showToast(`Unlock rule updated to ${marginSelect.options[marginSelect.selectedIndex].text.toLowerCase()}.`);
  });
  rowMargin.appendChild(marginInfo);
  rowMargin.appendChild(marginSelect);
  studyCard.appendChild(rowMargin);
  grid.appendChild(studyCard);

  // Audio & Profile Backup Card
  const toolsCard = el("section", "card settings-section");
  toolsCard.appendChild(el("h2", "", { text: "Audio & Backup" }));

  const audioRow = el("div", "setting-row");
  const audioInfo = el("div");
  audioInfo.appendChild(el("div", "setting-label", { text: "Audio Test & Mapping" }));
  audioInfo.appendChild(el("div", "setting-help", { text: "Verify each letter's local .m4a file inside ./assets/audio/." }));
  audioRow.appendChild(audioInfo);
  audioRow.appendChild(el("button", "btn btn-secondary btn-sm", {
    type: "button",
    text: "Open Modal",
    onClick: openAudioModal
  }));
  toolsCard.appendChild(audioRow);

  const backupRow = el("div", "setting-row");
  const backupInfo = el("div");
  backupInfo.appendChild(el("div", "setting-label", { text: "Export / Import Progress" }));
  backupInfo.appendChild(el("div", "setting-help", { text: "Back up JSON progress or sync between laptop and phone." }));
  backupRow.appendChild(backupInfo);
  toolsCard.appendChild(backupRow);

  const fileInput = el("input", "", {
    type: "file",
    id: "import-progress-file",
    name: "importProgressFile",
    accept: ".json,application/json",
    hidden: true
  });
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    const text = await file.text();
    const res = importProfileJSON(text, state.activeProfileId, state.letters);
    fileInput.value = "";
    if (res.ok) {
      state.profile = res.profile;
      state.session = null;
      showToast(`Imported progress into ${state.profile.displayName}'s profile.`, "success");
      renderSettingsView();
    } else {
      showToast(res.error, "warning");
    }
  });
  toolsCard.appendChild(fileInput);

  const btnRow = el("div", "settings-btn-row");
  btnRow.appendChild(el("button", "btn btn-primary btn-sm", {
    type: "button",
    text: "Export Progress (JSON)",
    onClick: () => {
      const filename = downloadProfileJSON(state.profile);
      showToast(`Downloaded ${filename}.`, "success");
    }
  }));
  btnRow.appendChild(el("button", "btn btn-secondary btn-sm", {
    type: "button",
    text: "Import Progress (JSON)",
    onClick: () => fileInput.click()
  }));
  toolsCard.appendChild(btnRow);

  const resetRow = el("div", "setting-row");
  resetRow.style.marginTop = "10px";
  const resetInfo = el("div");
  resetInfo.appendChild(el("div", "setting-label", { text: `Reset ${state.profile.displayName}'s Profile` }));
  resetInfo.appendChild(el("div", "setting-help", { text: `Clear all review history and return all ${state.letters.length} items to New.` }));
  resetRow.appendChild(resetInfo);
  resetRow.appendChild(el("button", "btn btn-danger btn-sm", {
    type: "button",
    text: "Reset Profile",
    onClick: openResetModal
  }));
  toolsCard.appendChild(resetRow);

  grid.appendChild(toolsCard);

  // Learner Profiles Management Card
  const profilesCard = el("section", "card settings-section settings-span-2");
  profilesCard.appendChild(el("h2", "", { text: "Learner Profiles" }));
  profilesCard.appendChild(el("p", "setting-help", {
    text: "Add profiles for family members or friends—each learner keeps their own progress, streak, and settings on this device."
  }));

  const profileListEl = el("div", "profile-manage-list");
  const canDelete = state.profiles.length > 1;
  for (const p of state.profiles) {
    const isActive = p.id === state.activeProfileId;
    const row = el("div", `profile-manage-row ${isActive ? "is-active" : ""}`);

    const info = el("div", "profile-manage-info");
    const nameLine = el("div", "profile-manage-name");
    nameLine.appendChild(el("span", "", { text: p.name }));
    if (isActive) {
      nameLine.appendChild(el("span", "badge badge-port", { text: "Active" }));
    }
    info.appendChild(nameLine);
    info.appendChild(el("div", "profile-manage-key", { text: `stathmos_v1_${p.id}` }));
    row.appendChild(info);

    const rowBtns = el("div", "profile-manage-actions");
    if (!isActive) {
      rowBtns.appendChild(el("button", "btn btn-primary btn-sm", {
        type: "button",
        text: "Switch",
        onClick: () => switchProfile(p.id)
      }));
    }
    rowBtns.appendChild(el("button", "btn btn-secondary btn-sm", {
      type: "button",
      text: "Rename",
      onClick: () => openRenameProfileModal(p)
    }));
    rowBtns.appendChild(el("button", "btn btn-danger btn-sm", {
      type: "button",
      text: "Delete",
      disabled: !canDelete,
      title: canDelete ? `Delete ${p.name}` : "At least one profile is required",
      onClick: () => openDeleteProfileModal(p)
    }));
    row.appendChild(rowBtns);
    profileListEl.appendChild(row);
  }
  profilesCard.appendChild(profileListEl);

  const addForm = el("form", "add-profile-form");
  const addInput = el("input", "text-input", {
    type: "text",
    id: "add-learner-input",
    name: "newLearnerName",
    maxlength: "32",
    placeholder: "New learner name (e.g., Sam, Hannah)…",
    "aria-label": "New learner name"
  });
  const addBtn = el("button", "btn btn-terracotta btn-sm", {
    type: "submit",
    text: "+ Add Learner"
  });
  addForm.appendChild(addInput);
  addForm.appendChild(addBtn);
  addForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const res = addProfile(addInput.value, state.letters);
    if (!res.ok) {
      showToast(res.error, "warning");
      return;
    }
    state.profiles = res.profiles;
    addInput.value = "";
    switchProfile(res.profileMeta.id);
    showToast(`Created profile for ${res.profileMeta.name}!`, "success");
  });
  profilesCard.appendChild(addForm);

  grid.appendChild(profilesCard);
  mainEl.appendChild(grid);
}

/* ---------- Modals ---------- */

function closeModal() {
  audio.stop();
  modalRoot.hidden = true;
  modalRoot.innerHTML = "";
}

function openAudioModal() {
  modalRoot.innerHTML = "";
  modalRoot.hidden = false;

  const dialog = el("div", "modal-dialog", { role: "dialog", "aria-modal": "true", "aria-label": "Audio Test and Mapping" });
  const header = el("div", "modal-header");
  header.appendChild(el("h3", "", { text: "Audio Test & File Mapping" }));
  header.appendChild(el("button", "btn btn-ghost btn-sm", { type: "button", text: "Close", onClick: closeModal }));
  dialog.appendChild(header);

  const body = el("div", "modal-body");
  body.appendChild(el("p", "muted-text", {
    text: "Phoneme clips live in ./assets/audio/ (and ./assets/audio/diphthongs/). Separated letter-name clips live in ./assets/audio/names/."
  }));

  const table = el("table", "audio-table");
  table.innerHTML = "<thead><tr><th>Letter</th><th>Phoneme</th><th>Expected File</th><th>Status</th><th>Action</th></tr></thead>";
  const tbody = el("tbody");
  const statusCells = new Map();

  const updateCell = (letterId) => {
    const td = statusCells.get(letterId);
    if (!td) return;
    const status = audio.getStatus(letterId);
    td.className = `audio-status-${status}`;
    td.textContent = status === "ready" ? "Ready" : status === "missing" ? "Missing" : "Untested";
  };

  for (const letter of state.letters) {
    const tr = el("tr");
    tr.appendChild(el("td", "greek-serif", {
      text: `${letter.final ? `${letter.upper} ${letter.lower} ${letter.final}` : `${letter.upper} ${letter.lower}`}  ${letter.name}`
    }));
    tr.appendChild(el("td", "", { text: letter.phoneme }));
    tr.appendChild(el("td", "", { text: letter.audioFile }));
    const tdStatus = el("td");
    statusCells.set(letter.id, tdStatus);
    updateCell(letter.id);
    tr.appendChild(tdStatus);
    const tdAct = el("td");
    const actWrap = el("div", "audio-action-group");
    actWrap.appendChild(el("button", "btn btn-secondary btn-sm", {
      type: "button",
      text: "Phoneme",
      onClick: async () => {
        await audio.testClip(letter);
        updateCell(letter.id);
      }
    }));
    if (letter.nameAudioFile) {
      actWrap.appendChild(el("button", "btn btn-ghost btn-sm", {
        type: "button",
        text: "Name",
        onClick: async () => {
          await audio.testNameClip(letter);
        }
      }));
    }
    tdAct.appendChild(actWrap);
    tr.appendChild(tdAct);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  body.appendChild(table);
  dialog.appendChild(body);

  const footer = el("div", "modal-footer");
  footer.appendChild(el("button", "btn btn-secondary btn-sm", {
    type: "button",
    text: "Check All Files",
    onClick: async () => {
      for (const letter of state.letters) {
        const phRes = await fetch(`./assets/audio/${letter.audioFile}`, { method: "HEAD" }).catch(() => null);
        let nameOk = true;
        if (letter.nameAudioFile) {
          const nRes = await fetch(`./assets/audio/${letter.nameAudioFile}`, { method: "HEAD" }).catch(() => null);
          nameOk = Boolean(nRes && nRes.ok);
        }
        const td = statusCells.get(letter.id);
        if (td) {
          if (phRes && phRes.ok && nameOk) {
            td.className = "audio-status-ready";
            td.textContent = letter.nameAudioFile ? "Found (both)" : "Found";
          } else if (phRes && phRes.ok) {
            td.className = "audio-status-untested";
            td.textContent = "Phoneme only";
          } else {
            td.className = "audio-status-missing";
            td.textContent = "Missing";
          }
        }
      }
    }
  }));
  footer.appendChild(el("button", "btn btn-primary btn-sm", { type: "button", text: "Done", onClick: closeModal }));
  dialog.appendChild(footer);

  modalRoot.appendChild(dialog);
}

function openAddProfileModal() {
  modalRoot.innerHTML = "";
  modalRoot.hidden = false;

  const dialog = el("div", "modal-dialog modal-dialog-sm", { role: "dialog", "aria-modal": "true", "aria-label": "Add Learner Profile" });
  const header = el("div", "modal-header");
  header.appendChild(el("h3", "", { text: "Add Learner Profile" }));
  dialog.appendChild(header);

  const form = el("form");
  const body = el("div", "modal-body");
  body.appendChild(el("p", "muted-text", {
    text: "Create a separate voyage for a child, spouse, or friend. Progress is saved locally under its own key."
  }));
  const input = el("input", "text-input modal-text-input", {
    type: "text",
    id: "modal-add-learner-input",
    name: "learnerName",
    maxlength: "32",
    placeholder: "Learner name",
    "aria-label": "Learner name"
  });
  body.appendChild(input);
  form.appendChild(body);

  const footer = el("div", "modal-footer");
  footer.appendChild(el("button", "btn btn-secondary btn-sm", { type: "button", text: "Cancel", onClick: closeModal }));
  footer.appendChild(el("button", "btn btn-terracotta btn-sm", { type: "submit", text: "Create & Switch" }));
  form.appendChild(footer);

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const res = addProfile(input.value, state.letters);
    if (!res.ok) {
      showToast(res.error, "warning");
      input.focus();
      return;
    }
    state.profiles = res.profiles;
    closeModal();
    switchProfile(res.profileMeta.id);
    showToast(`Welcome aboard, ${res.profileMeta.name}!`, "success");
  });

  dialog.appendChild(form);
  modalRoot.appendChild(dialog);
  setTimeout(() => input.focus(), 20);
}

function openRenameProfileModal(profileMeta) {
  modalRoot.innerHTML = "";
  modalRoot.hidden = false;

  const dialog = el("div", "modal-dialog modal-dialog-sm", { role: "dialog", "aria-modal": "true", "aria-label": "Rename Learner Profile" });
  const header = el("div", "modal-header");
  header.appendChild(el("h3", "", { text: `Rename ${profileMeta.name}` }));
  dialog.appendChild(header);

  const form = el("form");
  const body = el("div", "modal-body");
  const input = el("input", "text-input modal-text-input", {
    type: "text",
    id: "modal-rename-learner-input",
    name: "renameLearnerName",
    maxlength: "32",
    value: profileMeta.name,
    "aria-label": "New learner name"
  });
  body.appendChild(input);
  form.appendChild(body);

  const footer = el("div", "modal-footer");
  footer.appendChild(el("button", "btn btn-secondary btn-sm", { type: "button", text: "Cancel", onClick: closeModal }));
  footer.appendChild(el("button", "btn btn-primary btn-sm", { type: "submit", text: "Save Name" }));
  form.appendChild(footer);

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const res = renameProfile(profileMeta.id, input.value, state.letters);
    if (!res.ok) {
      showToast(res.error, "warning");
      input.focus();
      return;
    }
    state.profiles = res.profiles;
    if (state.profile && state.profile.profileId === profileMeta.id) {
      state.profile.displayName = res.profileMeta.name;
    }
    closeModal();
    showToast(`Renamed profile to ${res.profileMeta.name}.`, "success");
    render();
  });

  dialog.appendChild(form);
  modalRoot.appendChild(dialog);
  setTimeout(() => { input.focus(); input.select(); }, 20);
}

function openDeleteProfileModal(profileMeta) {
  modalRoot.innerHTML = "";
  modalRoot.hidden = false;

  const dialog = el("div", "modal-dialog modal-dialog-sm", { role: "dialog", "aria-modal": "true", "aria-label": "Delete Learner Profile" });
  const header = el("div", "modal-header");
  header.appendChild(el("h3", "", { text: `Delete ${profileMeta.name}?` }));
  dialog.appendChild(header);

  const body = el("div", "modal-body");
  body.appendChild(el("p", "", {
    text: `This will permanently remove ${profileMeta.name}'s profile and all saved progress from this device. Export a JSON backup first if you want to keep it.`
  }));
  dialog.appendChild(body);

  const footer = el("div", "modal-footer");
  footer.appendChild(el("button", "btn btn-secondary btn-sm", { type: "button", text: "Cancel", onClick: closeModal }));
  footer.appendChild(el("button", "btn btn-danger btn-sm", {
    type: "button",
    text: "Delete Profile",
    onClick: () => {
      const res = deleteProfile(profileMeta.id);
      closeModal();
      if (!res.ok) {
        showToast(res.error, "warning");
        return;
      }
      state.profiles = res.profiles;
      state.activeProfileId = res.nextActiveId;
      state.profile = loadProfile(res.nextActiveId, state.letters);
      state.session = null;
      showToast(`Deleted ${profileMeta.name}'s profile.`);
      render();
    }
  }));
  dialog.appendChild(footer);
  modalRoot.appendChild(dialog);
}

function openResetModal() {
  modalRoot.innerHTML = "";
  modalRoot.hidden = false;

  const dialog = el("div", "modal-dialog modal-dialog-sm", { role: "dialog", "aria-modal": "true", "aria-label": "Confirm Profile Reset" });
  const header = el("div", "modal-header");
  header.appendChild(el("h3", "", { text: `Reset ${state.profile.displayName}?` }));
  dialog.appendChild(header);

  const body = el("div", "modal-body");
  body.appendChild(el("p", "", {
    text: `This will permanently clear all SRS review progress, streaks, and settings for ${state.profile.displayName} on this device. Consider exporting a JSON backup first.`
  }));
  dialog.appendChild(body);

  const footer = el("div", "modal-footer");
  footer.appendChild(el("button", "btn btn-secondary btn-sm", { type: "button", text: "Cancel", onClick: closeModal }));
  footer.appendChild(el("button", "btn btn-danger btn-sm", {
    type: "button",
    text: "Yes, Reset Profile",
    onClick: () => {
      state.profile = resetProfile(state.activeProfileId, state.letters);
      state.session = null;
      state.selectedPortId = 1;
      closeModal();
      showToast(`${state.profile.displayName}'s profile has been reset.`);
      renderSettingsView();
    }
  }));
  dialog.appendChild(footer);
  modalRoot.appendChild(dialog);
}

/* ---------- Main Render & Bootstrap ---------- */

function render() {
  syncHeaderUI();
  if (!state.profile) {
    renderOnboardingView();
    return;
  }
  if (state.currentView === "study") {
    renderStudyView();
  } else if (state.currentView === "blending") {
    renderBlendingView();
  } else if (state.currentView === "settings") {
    renderSettingsView();
  } else {
    renderMapView();
  }
}

async function init() {
  try {
    const [alphaRes, blendsRes] = await Promise.all([
      fetch("./data/alphabet.json"),
      fetch("./data/blends.json")
    ]);
    if (!alphaRes.ok || !blendsRes.ok) {
      throw new Error("Unable to load alphabet or blends data.");
    }
    state.letters = await alphaRes.json();
    state.lettersById = Object.fromEntries(state.letters.map((l) => [l.id, l]));
    state.blends = await blendsRes.json();
  } catch (err) {
    mainEl.innerHTML = "";
    const errCard = el("section", "card empty-state-card");
    errCard.appendChild(el("h2", "", { text: "Could not load app data" }));
    errCard.appendChild(el("p", "", {
      text: "Serve this folder over HTTP (e.g., npx serve or python -m http.server) so the browser can load ./data/alphabet.json and ./data/blends.json."
    }));
    mainEl.appendChild(errCard);
    return;
  }

  state.profiles = listProfiles();
  if (state.profiles.length > 0) {
    state.activeProfileId = loadActiveProfileId();
    state.profile = loadProfile(state.activeProfileId, state.letters);
  } else {
    state.activeProfileId = null;
    state.profile = null;
  }

  const initialHash = window.location.hash.replace("#", "");
  if (["map", "study", "blending", "settings"].includes(initialHash)) {
    state.currentView = initialHash;
  }

  document.getElementById("brand-home").addEventListener("click", (e) => {
    e.preventDefault();
    navigate("map");
  });

  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => navigate(btn.dataset.view));
  });

  document.addEventListener("click", (e) => {
    if (state.profileMenuOpen && profileMenuWrap && !profileMenuWrap.contains(e.target)) {
      state.profileMenuOpen = false;
      renderProfileMenu();
    }
  });

  modalRoot.addEventListener("click", (e) => {
    if (e.target === modalRoot) closeModal();
  });

  document.addEventListener("keydown", (e) => {
    if (!modalRoot.hidden) {
      if (e.key === "Escape") closeModal();
      return;
    }
    if (state.profileMenuOpen && e.key === "Escape") {
      state.profileMenuOpen = false;
      renderProfileMenu();
      return;
    }
    const tag = document.activeElement ? document.activeElement.tagName : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (state.activeKeyHandler) {
      state.activeKeyHandler(e);
    }
  });

  render();
}

init();
