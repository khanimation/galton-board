import { BOARD, GaltonPhysics } from "./physics.js";
import { GaltonRenderer } from "./renderer.js";
import { MotionController } from "./motion.js";
import { BeadAudio } from "./audio.js";
import { DistributionHistory } from "./history.js";

// DOM elements
const boardStage = document.getElementById("boardStage");
const boardRig = document.getElementById("boardRig");
const boardCanvas = document.getElementById("boardCanvas");
const gravityStatus = document.getElementById("gravityStatus");
const gravityLabel = document.getElementById("gravityLabel");
const plumbArrow = document.getElementById("plumbArrow");
const hintToast = document.getElementById("hintToast");

const motionBtn = document.getElementById("motionBtn");
const motionBtnLabel = document.getElementById("motionBtnLabel");
const flipBtn = document.getElementById("flipBtn");
const flipBtnLabel = document.getElementById("flipBtnLabel");
const autoCycleBtn = document.getElementById("autoCycleBtn");
const autoCycleLabel = document.getElementById("autoCycleLabel");
const shakeBtn = document.getElementById("shakeBtn");
const tiltSlider = document.getElementById("tiltSlider");
const tiltReadout = document.getElementById("tiltReadout");

const historyBtn = document.getElementById("historyBtn");
const historyBtnLabel = document.getElementById("historyBtnLabel");
const historyDrawer = document.getElementById("historyDrawer");
const closeHistoryBtn = document.getElementById("closeHistoryBtn");
const historySubtitle = document.getElementById("historySubtitle");
const histTrials = document.getElementById("histTrials");
const histTotalBeads = document.getElementById("histTotalBeads");
const histMatch = document.getElementById("histMatch");
const cumulativeChart = document.getElementById("cumulativeChart");
const cumMeta = document.getElementById("cumMeta");
const trialList = document.getElementById("trialList");
const clearHistoryBtn = document.getElementById("clearHistoryBtn");

const soundBtn = document.getElementById("soundBtn");
const settingsBtn = document.getElementById("settingsBtn");
const settingsDrawer = document.getElementById("settingsDrawer");
const closeDrawerBtn = document.getElementById("closeDrawerBtn");

const statSettled = document.getElementById("statSettled");
const statMean = document.getElementById("statMean");
const statStd = document.getElementById("statStd");
const toggleCurve = document.getElementById("toggleCurve");
const togglePascal = document.getElementById("togglePascal");
const toggleGold = document.getElementById("toggleGold");
const toggleInvertAxis = document.getElementById("toggleInvertAxis");
const invertAxisRow = document.getElementById("invertAxisRow");
const resetBtn = document.getElementById("resetBtn");
const segBtns = Array.from(document.querySelectorAll(".seg-btn"));

// Core subsystems
const physics = new GaltonPhysics(520);
const renderer = new GaltonRenderer(boardCanvas);
const audio = new BeadAudio();
const history = new DistributionHistory(BOARD.binCount);

const urlParams = new URLSearchParams(window.location.search);

let toastTimer = null;
function showToast(message, durationMs = 3400) {
  hintToast.textContent = message;
  hintToast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    hintToast.hidden = true;
  }, durationMs);
}

const motion = new MotionController({
  onShake(ix, iy) {
    physics.applyImpulse(ix, iy);
  },
  onStateChange(info) {
    syncMotionUI();
    if (info?.toast) showToast(info.toast);
  },
});

const isTouchLikely =
  "ontouchstart" in window || navigator.maxTouchPoints > 0 || motion.isIOS;

function syncMotionUI() {
  const isSensor = motion.mode === "sensor";
  gravityStatus.classList.toggle("is-live", isSensor);
  invertAxisRow.hidden = !isSensor;

  if (isTouchLikely && motion.sensorSupported) {
    motionBtn.hidden = false;
    if (isSensor) {
      motionBtnLabel.textContent = "Phone tilt active";
      motionBtn.classList.remove("dock-btn-primary");
    } else {
      motionBtnLabel.textContent = "Enable phone tilt";
      motionBtn.classList.add("dock-btn-primary");
    }
  } else {
    motionBtn.hidden = true;
  }

  flipBtnLabel.textContent = motion.isUpsideDown ? "Flip upright" : "Flip upside down";
  if (!isSensor) {
    const rounded = Math.round(motion.targetAngleDeg);
    tiltSlider.value = String(rounded);
    tiltReadout.textContent = `${rounded}°`;
  }
}

syncMotionUI();

// === AUTO-CYCLE & AUTOMATIC TRIAL RECORDING ===
let autoCycleEnabled = urlParams.get("auto") === "1";
// Cycle state: 'falling' | 'holding' | 'draining'
let cyclePhase = "falling";
let phaseTimer = 0;
let calmTimer = 0;
let trialRecordedForRun = false;

function syncAutoCycleUI() {
  autoCycleBtn.setAttribute("aria-pressed", String(autoCycleEnabled));
  autoCycleLabel.textContent = autoCycleEnabled ? "Auto-cycle on" : "Auto-cycle";
}
syncAutoCycleUI();

// === HISTORY RENDERING ===
function renderHistoryUI() {
  const summary = history.getSummary();
  histTrials.textContent = String(summary.totalTrials);
  histTotalBeads.textContent = summary.totalBeads.toLocaleString();

  if (summary.totalTrials > 0) {
    histMatch.textContent = `${summary.cumulativeMatchPct.toFixed(1)}%`;
    historyBtnLabel.textContent = `${summary.totalTrials} ${summary.totalTrials === 1 ? "run" : "runs"} · ${summary.cumulativeMatchPct.toFixed(0)}%`;
    historySubtitle.textContent = `Aggregated across ${summary.totalTrials} ${summary.totalTrials === 1 ? "trial" : "trials"} (${summary.totalBeads.toLocaleString()} beads).`;
    const sign = summary.cumulativeMean >= 0 ? "+" : "";
    cumMeta.textContent = `Cumulative μ = ${sign}${summary.cumulativeMean.toFixed(2)} (theory 0.00) · σ = ${summary.cumulativeStdDev.toFixed(2)}`;
  } else {
    histMatch.textContent = "—";
    historyBtnLabel.textContent = "History";
    historySubtitle.textContent = "Complete a run to start recording trials.";
    cumMeta.textContent = "Cumulative μ = — · σ = —";
  }

  // Render cumulative bars vs. exact theoretical curve SVG
  const W = 320;
  const H = 118;
  const padL = 10;
  const padR = 10;
  const padT = 12;
  const padB = 20;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const bins = summary.cumulativeBins;
  const theory = summary.theoryProbs;
  const n = bins.length;
  const total = summary.totalBeads;
  const slotW = plotW / n;

  const obsProbs = bins.map((c) => (total > 0 ? c / total : 0));
  const maxP = Math.max(0.24, ...theory, ...obsProbs) * 1.12;

  let svgParts = [];
  // Baseline
  svgParts.push(`<line x1="${padL}" y1="${H - padB}" x2="${W - padR}" y2="${H - padB}" stroke="rgba(36,31,25,0.16)" stroke-width="1"/>`);

  // Observed cumulative bars + tiny bin labels
  for (let i = 0; i < n; i++) {
    const x = padL + i * slotW;
    const barW = slotW - 4;
    const h = (obsProbs[i] / maxP) * plotH;
    const y = H - padB - h;
    svgParts.push(
      `<rect x="${(x + 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" rx="2.5" fill="rgba(75,85,99,0.78)"/>`
    );
    const labelText = total > 0 ? `${Math.round(obsProbs[i] * 100)}` : String(i - 6);
    svgParts.push(
      `<text x="${(x + slotW / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="8" fill="rgba(108,99,86,0.85)">${labelText}</text>`
    );
  }

  // Theoretical normal bell curve polyline
  const pts = [];
  for (let i = 0; i < n; i++) {
    const cx = padL + (i + 0.5) * slotW;
    const cy = H - padB - (theory[i] / maxP) * plotH;
    pts.push(`${cx.toFixed(1)},${cy.toFixed(1)}`);
  }
  svgParts.push(
    `<polyline points="${pts.join(" ")}" fill="none" stroke="#C98A14" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`
  );
  for (let i = 0; i < n; i++) {
    const cx = padL + (i + 0.5) * slotW;
    const cy = H - padB - (theory[i] / maxP) * plotH;
    svgParts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="2.2" fill="#C98A14"/>`);
  }

  cumulativeChart.innerHTML = svgParts.join("");

  // Render recent trial log
  if (summary.trials.length === 0) {
    trialList.innerHTML = `<p class="empty-trials">No completed runs recorded yet.</p>`;
  } else {
    trialList.innerHTML = summary.trials
      .slice(0, 25)
      .map((t) => {
        const timeStr = new Date(t.timestamp).toLocaleTimeString([], {
          hour: "numeric",
          minute: "2-digit",
        });
        const maxBin = Math.max(1, ...t.bins);
        const bars = t.bins
          .map((c) => {
            const pct = Math.max(8, Math.round((c / maxBin) * 100));
            return `<i style="height:${pct}%"></i>`;
          })
          .join("");
        const sign = t.mean >= 0 ? "+" : "";
        return `<div class="trial-item">
          <div>
            <div class="trial-id">#${t.id}</div>
            <div class="trial-sub">${timeStr}</div>
          </div>
          <div class="trial-spark" aria-hidden="true">${bars}</div>
          <div class="trial-match">
            <div>${t.matchPct.toFixed(1)}%</div>
            <div class="trial-sub">μ ${sign}${t.mean.toFixed(2)} · σ ${t.stdDev.toFixed(2)}</div>
          </div>
        </div>`;
      })
      .join("");
  }
}

renderHistoryUI();

// Responsive sizing for the board stage
function handleResize() {
  const rect = boardStage.getBoundingClientRect();
  const availW = Math.max(220, rect.width - 12);
  const availH = Math.max(320, rect.height - 8);
  renderer.resize(availW, availH);
}

const resizeObserver = new ResizeObserver(handleResize);
resizeObserver.observe(boardStage);
handleResize();

// Drawer helpers
function setSettingsOpen(open) {
  settingsDrawer.hidden = !open;
  settingsBtn.setAttribute("aria-expanded", String(open));
  if (open) setHistoryOpen(false);
}

function setHistoryOpen(open) {
  historyDrawer.hidden = !open;
  historyBtn.setAttribute("aria-expanded", String(open));
  if (open) {
    setSettingsOpen(false);
    renderHistoryUI();
  }
}

// Button handlers
motionBtn.addEventListener("click", async () => {
  if (motion.mode === "sensor") {
    motion.disablePhoneSensors();
    showToast("Switched to manual flip controls.");
    return;
  }

  autoCycleEnabled = false;
  syncAutoCycleUI();
  const res = await motion.enablePhoneSensors();
  if (res.ok) {
    showToast("Phone tilt active — turn your phone upside down!");
  } else {
    showToast(res.reason, 4800);
  }
});

flipBtn.addEventListener("click", () => {
  autoCycleEnabled = false;
  syncAutoCycleUI();
  motion.flipUpsideDown();
  physics.applyImpulse((Math.random() - 0.5) * 18, motion.isUpsideDown ? -26 : 26);
});

autoCycleBtn.addEventListener("click", () => {
  autoCycleEnabled = !autoCycleEnabled;
  if (autoCycleEnabled) {
    if (motion.mode === "sensor") motion.disablePhoneSensors();
    cyclePhase = motion.isUpsideDown ? "draining" : "falling";
    phaseTimer = 0;
    calmTimer = 0;
    showToast("Auto-cycle active — every run is recorded, then the board flips automatically.");
  }
  syncAutoCycleUI();
});

shakeBtn.addEventListener("click", () => {
  const angle = Math.random() * Math.PI * 2;
  physics.applyImpulse(Math.cos(angle) * 115, Math.sin(angle) * 115 - 40);
});

tiltSlider.addEventListener("input", () => {
  autoCycleEnabled = false;
  syncAutoCycleUI();
  const deg = Number(tiltSlider.value);
  motion.setManualAngle(deg);
  tiltReadout.textContent = `${deg}°`;
});

soundBtn.addEventListener("click", async () => {
  const on = await audio.toggle();
  soundBtn.setAttribute("aria-pressed", String(on));
  soundBtn.title = on ? "Sound on" : "Sound off";
});

historyBtn.addEventListener("click", () => setHistoryOpen(historyDrawer.hidden));
closeHistoryBtn.addEventListener("click", () => setHistoryOpen(false));
clearHistoryBtn.addEventListener("click", () => {
  history.clear();
  renderHistoryUI();
  showToast("Historic distribution record cleared.");
});

settingsBtn.addEventListener("click", () => setSettingsOpen(settingsDrawer.hidden));
closeDrawerBtn.addEventListener("click", () => setSettingsOpen(false));

document.addEventListener("pointerdown", (e) => {
  if (
    !settingsDrawer.hidden &&
    !settingsDrawer.contains(e.target) &&
    !settingsBtn.contains(e.target)
  ) {
    setSettingsOpen(false);
  }
  if (
    !historyDrawer.hidden &&
    !historyDrawer.contains(e.target) &&
    !historyBtn.contains(e.target)
  ) {
    setHistoryOpen(false);
  }
});

// Options drawer bindings
toggleCurve.addEventListener("change", () => {
  renderer.setOptions({ showCurve: toggleCurve.checked });
});

togglePascal.addEventListener("change", () => {
  renderer.setOptions({ showPascal: togglePascal.checked });
});

toggleGold.addEventListener("change", () => {
  renderer.setOptions({ showGoldBead: toggleGold.checked });
});

toggleInvertAxis.addEventListener("change", () => {
  motion.setInvertSensorAxis(toggleInvertAxis.checked);
});

segBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    const count = Number(btn.dataset.count);
    segBtns.forEach((b) => b.classList.toggle("is-active", b === btn));
    physics.resetBeads(count);
    trialRecordedForRun = false;
    cyclePhase = "falling";
    phaseTimer = 0;
    calmTimer = 0;
    renderer.staticDirty = true;
  });
});

resetBtn.addEventListener("click", () => {
  if (motion.mode === "manual") {
    motion.setManualAngle(0);
  }
  physics.resetBeads(physics.beadCount);
  trialRecordedForRun = false;
  cyclePhase = "falling";
  phaseTimer = 0;
  calmTimer = 0;
  setSettingsOpen(false);
});

// Direct pointer-drag to tilt/rotate the board smoothly on desktop or manual mode
let dragActive = false;
let dragStartX = 0;
let dragStartAngle = 0;

boardCanvas.addEventListener("pointerdown", (e) => {
  if (motion.mode === "sensor") return;
  autoCycleEnabled = false;
  syncAutoCycleUI();
  dragActive = true;
  dragStartX = e.clientX;
  dragStartAngle = motion.targetAngleDeg;
  boardCanvas.setPointerCapture(e.pointerId);
});

boardCanvas.addEventListener("pointermove", (e) => {
  if (!dragActive) return;
  const dx = e.clientX - dragStartX;
  const next = Math.max(-180, Math.min(180, dragStartAngle + dx * 0.75));
  motion.setManualAngle(next);
});

const endDrag = () => {
  dragActive = false;
};
boardCanvas.addEventListener("pointerup", endDrag);
boardCanvas.addEventListener("pointercancel", endDrag);

// Keyboard shortcuts for desktop ergonomics
window.addEventListener("keydown", (e) => {
  if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "BUTTON")) return;
  if (e.code === "Space") {
    e.preventDefault();
    flipBtn.click();
  } else if (e.key === "ArrowLeft") {
    autoCycleEnabled = false;
    syncAutoCycleUI();
    motion.setManualAngle(Math.max(-180, motion.targetAngleDeg - 15));
  } else if (e.key === "ArrowRight") {
    autoCycleEnabled = false;
    syncAutoCycleUI();
    motion.setManualAngle(Math.min(180, motion.targetAngleDeg + 15));
  } else if (e.key === "r" || e.key === "R") {
    resetBtn.click();
  } else if (e.key === "t" || e.key === "T") {
    shakeBtn.click();
  }
});

function measureBeadFlowState() {
  const beads = physics.beads;
  const n = beads.length;
  let inReservoir = 0;
  let totalSpeed = 0;
  for (let i = 0; i < n; i++) {
    const b = beads[i];
    if (b.y < BOARD.neckTopY + 4) inReservoir++;
    totalSpeed += Math.hypot(b.vx, b.vy);
  }
  return {
    inReservoirRatio: inReservoir / n,
    inBinsRatio: physics.settledCount / n,
    avgSpeed: totalSpeed / n,
  };
}

// Main simulation + render loop
let lastTime = performance.now();
let uiFrameCounter = 0;

function tick(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  // 1. Update gravity & board rotation
  const state = motion.update(dt);
  physics.setGravity(state.gx, state.gy);

  // 2. Step 2D rigid-body physics
  physics.step(dt);

  // 3. Automatic trial recording (works for BOTH manual phone flips AND auto-cycle!)
  phaseTimer += dt;
  const flow = measureBeadFlowState();

  if (state.gy < -0.5 && flow.inReservoirRatio > 0.72) {
    // Re-armed once beads drain back into upper reservoir
    trialRecordedForRun = false;
  }

  if (state.gy > 0.65 && !trialRecordedForRun) {
    const settledEnough = flow.inBinsRatio >= 0.94 && flow.avgSpeed < 16;
    const timedOutSettled = flow.inBinsRatio >= 0.88 && phaseTimer > 14;
    if (settledEnough || timedOutSettled) {
      calmTimer += dt;
      if (calmTimer >= 1.2 || timedOutSettled) {
        const recorded = history.recordTrial(physics.binCounts);
        trialRecordedForRun = true;
        calmTimer = 0;
        if (recorded) {
          renderHistoryUI();
          showToast(
            `Trial #${recorded.id} recorded · ${recorded.matchPct.toFixed(1)}% match with theory`,
            2900
          );
        }
        if (autoCycleEnabled) {
          cyclePhase = "holding";
          phaseTimer = 0;
        }
      }
    } else {
      calmTimer = 0;
    }
  }

  // Auto-cycle state transitions
  if (autoCycleEnabled) {
    if (cyclePhase === "holding" && phaseTimer >= 3.2) {
      cyclePhase = "draining";
      phaseTimer = 0;
      motion.setManualAngle(180);
      physics.applyImpulse((Math.random() - 0.5) * 20, -28);
    } else if (cyclePhase === "draining") {
      const drained = flow.inReservoirRatio >= 0.94 && phaseTimer > 3.5;
      const drainTimeout = phaseTimer > 12.5;
      if (drained || drainTimeout) {
        cyclePhase = "falling";
        phaseTimer = 0;
        calmTimer = 0;
        trialRecordedForRun = false;
        motion.setManualAngle(0);
        physics.applyImpulse((Math.random() - 0.5) * 18, 24);
      }
    }
  }

  // 4. Visual board rotation
  const rad = (state.visualRotationDeg * Math.PI) / 180;
  const flipScale = motion.mode === "sensor" ? 1 : 1 - 0.1 * Math.abs(Math.sin(rad));
  boardRig.style.transform = `rotate(${state.visualRotationDeg.toFixed(2)}deg) scale(${flipScale.toFixed(3)})`;

  // 5. Render crisp acrylic board + metallic beads + live per-bin counts + glass reflection
  renderer.render(physics, state.gx, state.gy);

  // 6. Subtle synthesized metallic sound
  if (audio.enabled) {
    audio.triggerFrameImpacts(physics.frameImpactEnergy, physics.framePegHits);
  }

  // 7. Lightweight HUD & stats update (~10Hz)
  uiFrameCounter++;
  if (uiFrameCounter % 6 === 0) {
    const arrowDeg = -state.angleDeg;
    plumbArrow.setAttribute("transform", `rotate(${arrowDeg.toFixed(1)} 10 10)`);

    if (state.isFlat) {
      gravityLabel.textContent = "Flat";
    } else if (autoCycleEnabled) {
      gravityLabel.textContent =
        cyclePhase === "draining"
          ? "Auto · draining"
          : cyclePhase === "holding"
            ? `Auto · trial #${history.totalTrials} recorded`
            : "Auto · running";
    } else if (state.isUpsideDown) {
      gravityLabel.textContent = motion.mode === "sensor" ? "Upside down · live" : "Upside down";
    } else if (Math.abs(state.gx) > 0.35) {
      gravityLabel.textContent = state.gx > 0 ? "Tilted right" : "Tilted left";
    } else {
      gravityLabel.textContent = motion.mode === "sensor" ? "Upright · live" : "Upright";
    }

    statSettled.textContent = `${physics.settledCount} / ${physics.beadCount}`;
    if (physics.settledCount >= 5) {
      const sign = physics.meanBin >= 0 ? "+" : "";
      statMean.textContent = `${sign}${physics.meanBin.toFixed(2)}`;
      statStd.textContent = physics.stdDevBins.toFixed(2);
    } else {
      statMean.textContent = "—";
      statStd.textContent = "—";
    }
  }

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

if (isTouchLikely && motion.sensorSupported && !autoCycleEnabled) {
  showToast("Tap 'Enable phone tilt' to turn the board upside down with your phone.", 4200);
}
