// High-craft Canvas2D Renderer for the IFA.com Galton Board: Simple Edition
// Faithfully renders the clear acrylic body, beveled golden-amber base,
// etched Normal distribution formula, 12 rows of Pascal hexagonal pegs,
// metallic steel ball bearings, theoretical bell curve overlay, and tilt-reactive glass sheen.

import { BOARD } from "./physics.js";

// Outer visual framing in board logical coordinates
const FRAME = {
  padX: 28,
  padTop: 22,
  padBottom: 62, // room for the beveled golden stand & studio shadow
  acrylicMargin: 11,
  standHeight: 42,
};

export const CANVAS_LOGICAL = {
  width: BOARD.width + FRAME.padX * 2,
  height: BOARD.height + FRAME.padTop + FRAME.padBottom,
};

// Color palette for Pascal diagonals (subtle tinted acrylic rings like the IFA Simple Edition)
const DIAG_COLORS = [
  "#C78A18", // warm gold (edges)
  "#C97B2B", // amber ochre
  "#5D9B7E", // muted sage teal
  "#B96A4B", // warm terracotta
  "#4E86A8", // steel cerulean
  "#A97F36", // antique brass
  "#7B8D4E", // olive moss
];

function drawPointyHex(ctx, cx, cy, r) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 3;
    const x = cx + r * Math.cos(angle);
    const y = cy + r * Math.sin(angle);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

// Compute exact binomial probability P(X = k) for n trials, p = 0.5
function binomialProb(n, k) {
  let coeff = 1;
  for (let i = 1; i <= k; i++) {
    coeff = (coeff * (n - i + 1)) / i;
  }
  return coeff / Math.pow(2, n);
}

export class GaltonRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: true });
    this.dpr = 1;
    this.scale = 1;

    // Pre-rendered bead sprites for blazing 60-120fps rendering
    this.steelSprite = null;
    this.goldSprite = null;
    this.spriteSize = 0;

    // Visual options
    this.options = {
      showCurve: true,
      showPascal: true,
      showGoldBead: true,
    };

    // Cached static background layer (acrylic body + pegs + etched markings)
    this.staticCanvas = document.createElement("canvas");
    this.staticCtx = this.staticCanvas.getContext("2d");
    this.staticDirty = true;
    this.cachedBeadCount = 320;
  }

  setOptions(partial) {
    Object.assign(this.options, partial);
    this.staticDirty = true;
  }

  resize(cssWidth, cssHeight) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const aspect = CANVAS_LOGICAL.width / CANVAS_LOGICAL.height;

    let drawW = cssWidth;
    let drawH = drawW / aspect;
    if (drawH > cssHeight) {
      drawH = cssHeight;
      drawW = drawH * aspect;
    }

    this.cssWidth = Math.max(180, Math.floor(drawW));
    this.cssHeight = Math.max(300, Math.floor(drawH));
    this.scale = this.cssWidth / CANVAS_LOGICAL.width;

    this.canvas.style.width = `${this.cssWidth}px`;
    this.canvas.style.height = `${this.cssHeight}px`;
    this.canvas.width = Math.round(this.cssWidth * this.dpr);
    this.canvas.height = Math.round(this.cssHeight * this.dpr);

    this.staticCanvas.width = this.canvas.width;
    this.staticCanvas.height = this.canvas.height;
    this.staticDirty = true;

    this._buildBeadSprites();
  }

  _buildBeadSprites() {
    const pxRadius = Math.max(4, Math.ceil(BOARD.beadRadius * this.scale * this.dpr));
    const pad = 2;
    const size = (pxRadius + pad) * 2;
    this.spriteSize = size;

    const makeSprite = (isGold) => {
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const g = c.getContext("2d");
      const cx = size / 2;
      const cy = size / 2;
      const r = pxRadius;

      // Subtle contact shadow
      g.save();
      g.beginPath();
      g.arc(cx + r * 0.12, cy + r * 0.16, r * 1.02, 0, Math.PI * 2);
      g.fillStyle = "rgba(28, 24, 18, 0.24)";
      g.fill();
      g.restore();

      // Spherical metallic radial gradient
      const grad = g.createRadialGradient(
        cx - r * 0.34,
        cy - r * 0.36,
        r * 0.08,
        cx,
        cy,
        r
      );
      if (isGold) {
        grad.addColorStop(0.0, "#FFF9D6");
        grad.addColorStop(0.28, "#F7CD5B");
        grad.addColorStop(0.65, "#C78714");
        grad.addColorStop(0.92, "#7C4D06");
        grad.addColorStop(1.0, "#5B3604");
      } else {
        grad.addColorStop(0.0, "#FFFFFF");
        grad.addColorStop(0.22, "#DCE0E6");
        grad.addColorStop(0.58, "#88909B");
        grad.addColorStop(0.86, "#4A5059");
        grad.addColorStop(1.0, "#2C3036");
      }

      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.fillStyle = grad;
      g.fill();

      // Tiny crisp specular highlight
      g.beginPath();
      g.arc(cx - r * 0.32, cy - r * 0.34, Math.max(1, r * 0.22), 0, Math.PI * 2);
      g.fillStyle = isGold ? "rgba(255, 255, 245, 0.92)" : "rgba(255, 255, 255, 0.94)";
      g.fill();

      // Soft bottom rim bounce light
      g.beginPath();
      g.arc(cx + r * 0.2, cy + r * 0.26, Math.max(1, r * 0.25), 0, Math.PI * 2);
      g.fillStyle = isGold ? "rgba(255, 224, 130, 0.28)" : "rgba(210, 220, 232, 0.24)";
      g.fill();

      return c;
    };

    this.steelSprite = makeSprite(false);
    this.goldSprite = makeSprite(true);
  }

  _rebuildStaticLayer(physics) {
    this.cachedBeadCount = physics.beadCount;
    this.staticDirty = false;

    const ctx = this.staticCtx;
    const totalScale = this.scale * this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.staticCanvas.width, this.staticCanvas.height);
    ctx.setTransform(totalScale, 0, 0, totalScale, FRAME.padX * totalScale, FRAME.padTop * totalScale);

    const m = FRAME.acrylicMargin;
    const caseX = -m;
    const caseY = -m;
    const caseW = BOARD.width + m * 2;
    const caseH = BOARD.height + m * 1.4;

    // 1. Soft studio drop shadow behind acrylic body
    ctx.save();
    ctx.shadowColor = "rgba(42, 34, 22, 0.17)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 12;
    roundRectPath(ctx, caseX, caseY, caseW, caseH, 14);
    ctx.fillStyle = "rgba(250, 249, 246, 0.88)";
    ctx.fill();
    ctx.restore();

    // 2. Acrylic backplate interior (crystal clear frosted-white studio look)
    const backGrad = ctx.createLinearGradient(caseX, caseY, caseX + caseW, caseY + caseH);
    backGrad.addColorStop(0, "rgba(255, 255, 255, 0.90)");
    backGrad.addColorStop(0.45, "rgba(248, 247, 244, 0.84)");
    backGrad.addColorStop(1, "rgba(241, 239, 234, 0.89)");
    roundRectPath(ctx, caseX, caseY, caseW, caseH, 14);
    ctx.fillStyle = backGrad;
    ctx.fill();

    // Inner recessed chamber background
    roundRectPath(
      ctx,
      BOARD.wallLeft - 2,
      BOARD.wallTop - 2,
      BOARD.wallRight - BOARD.wallLeft + 4,
      BOARD.wallBottom - BOARD.wallTop + 4,
      7
    );
    ctx.fillStyle = "rgba(244, 243, 239, 0.72)";
    ctx.fill();

    // 3. Subtle side ruler ticks (matching the etched millimeter/row rulers on the IFA board)
    ctx.save();
    ctx.strokeStyle = "rgba(182, 134, 48, 0.34)";
    ctx.lineWidth = 0.75;
    for (let y = BOARD.wallTop + 14; y <= BOARD.wallBottom - 10; y += 10) {
      const major = (y - BOARD.wallTop) % 50 === 14;
      const tick = major ? 5.5 : 3;
      ctx.beginPath();
      ctx.moveTo(BOARD.wallLeft - 1, y);
      ctx.lineTo(BOARD.wallLeft - 1 - tick, y);
      ctx.moveTo(BOARD.wallRight + 1, y);
      ctx.lineTo(BOARD.wallRight + 1 + tick, y);
      ctx.stroke();
    }
    ctx.restore();

    // 4. Etched mathematical formulas on the upper acrylic panel (like the Amazon photo!)
    this._drawEtchedMath(ctx);

    // 5. Internal clear acrylic walls: upper funnel, throat, diagonal baffles, vertical bin dividers
    ctx.save();
    ctx.lineCap = "round";
    for (const seg of physics.segments) {
      // Subtle translucent acrylic rib shadow
      ctx.strokeStyle = "rgba(155, 145, 128, 0.38)";
      ctx.lineWidth = seg.r * 2 + 1.2;
      ctx.beginPath();
      ctx.moveTo(seg.x1, seg.y1 + 0.7);
      ctx.lineTo(seg.x2, seg.y2 + 0.7);
      ctx.stroke();

      // Main frosted acrylic rib
      ctx.strokeStyle = seg.kind === "divider"
        ? "rgba(218, 214, 206, 0.92)"
        : "rgba(226, 223, 216, 0.95)";
      ctx.lineWidth = seg.r * 2;
      ctx.beginPath();
      ctx.moveTo(seg.x1, seg.y1);
      ctx.lineTo(seg.x2, seg.y2);
      ctx.stroke();

      // Bright acrylic top edge highlight
      ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
      ctx.lineWidth = Math.max(0.7, seg.r * 0.65);
      ctx.beginPath();
      ctx.moveTo(seg.x1 - 0.3, seg.y1 - 0.3);
      ctx.lineTo(seg.x2 - 0.3, seg.y2 - 0.3);
      ctx.stroke();
    }
    ctx.restore();

    // 6. 12 Rows of Pointy-Top Hexagonal Pegs with Pascal's Triangle numbers
    this._drawHexPegs(ctx, physics.pegs);

    // 7. Outer acrylic frame bevel strokes
    roundRectPath(ctx, caseX, caseY, caseW, caseH, 14);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = "rgba(194, 188, 178, 0.85)";
    ctx.stroke();

    roundRectPath(ctx, caseX + 1.6, caseY + 1.6, caseW - 3.2, caseH - 3.2, 12.5);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
    ctx.stroke();

    // Inner chamber crisp outline
    roundRectPath(
      ctx,
      BOARD.wallLeft - 1,
      BOARD.wallTop - 1,
      BOARD.wallRight - BOARD.wallLeft + 2,
      BOARD.wallBottom - BOARD.wallTop + 2,
      6
    );
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = "rgba(170, 162, 148, 0.55)";
    ctx.stroke();

    // 8. Golden-Amber Weighted Base Stand (IFA.com Simple Edition signature look)
    this._drawGoldenStand(ctx, caseX, caseY + caseH, caseW);
  }

  _drawEtchedMath(ctx) {
    ctx.save();
    ctx.fillStyle = "rgba(166, 114, 24, 0.72)";
    ctx.strokeStyle = "rgba(166, 114, 24, 0.65)";

    // Top-left: Normal distribution density formula etched in the clear triangle outside the funnel/baffle
    const fx = 24;
    const fy = 178;
    ctx.font = 'italic 600 9.5px Georgia, "Times New Roman", serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("f(x) =", fx, fy);

    // Fraction 1 / (σ√2π)
    ctx.font = '600 8.5px Georgia, "Times New Roman", serif';
    ctx.textAlign = "center";
    ctx.fillText("1", fx + 43, fy - 6.5);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(fx + 29, fy);
    ctx.lineTo(fx + 57, fy);
    ctx.stroke();
    ctx.fillText("σ√2π", fx + 43, fy + 7.5);

    // Exponential term e^(-½((x-μ)/σ)²)
    ctx.textAlign = "left";
    ctx.font = 'italic 600 10px Georgia, "Times New Roman", serif';
    ctx.fillText("e", fx + 61, fy);
    ctx.font = '500 6.5px Georgia, "Times New Roman", serif';
    ctx.fillText("−½((x−μ)/σ)²", fx + 66.5, fy - 5.5);

    // Subtle standard deviation percentages beneath the formula
    ctx.font = '500 7.4px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = "rgba(148, 108, 38, 0.56)";
    ctx.fillText("1σ 68.2% · 2σ 95.4%", fx, fy + 24);

    // Top-right: Binomial powers & Pascal sum identity
    const rx = BOARD.width - 24;
    const ry = 178;
    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(166, 114, 24, 0.72)";
    ctx.font = 'italic 600 9.2px Georgia, "Times New Roman", serif';
    ctx.fillText("Σ C(n, k) = 2ⁿ", rx, ry);
    ctx.font = '500 7.4px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = "rgba(148, 108, 38, 0.56)";
    ctx.fillText("12 rows · 4,096 paths", rx, ry + 16);

    // Subtle row index ticks along left & right pyramid margins
    ctx.font = '500 6.5px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = "rgba(155, 116, 46, 0.45)";
    for (let row = 0; row < BOARD.rows; row++) {
      const y = BOARD.pegStartY + row * BOARD.pegDy;
      ctx.textAlign = "left";
      ctx.fillText(String(row + 1), BOARD.wallLeft + 3, y);
      ctx.textAlign = "right";
      ctx.fillText(String(Math.pow(2, row)), BOARD.wallRight - 3, y);
    }

    ctx.restore();
  }

  _drawHexPegs(ctx, pegs) {
    ctx.save();
    for (const p of pegs) {
      // Subtle molded acrylic peg drop shadow
      drawPointyHex(ctx, p.x + 0.5, p.y + 1.0, p.radius + 0.3);
      ctx.fillStyle = "rgba(90, 74, 48, 0.14)";
      ctx.fill();

      // Diagonal color tint matching the playful Pascal diagonals on the IFA Simple Edition
      const diagIndex = Math.min(p.col, p.row - p.col) % DIAG_COLORS.length;
      const accent = DIAG_COLORS[diagIndex];

      // Acrylic hex body
      drawPointyHex(ctx, p.x, p.y, p.radius);
      const pegGrad = ctx.createLinearGradient(p.x - p.radius, p.y - p.radius, p.x + p.radius, p.y + p.radius);
      pegGrad.addColorStop(0, "rgba(255, 253, 248, 0.96)");
      pegGrad.addColorStop(1, "rgba(235, 229, 217, 0.94)");
      ctx.fillStyle = pegGrad;
      ctx.fill();

      ctx.lineWidth = 1.05;
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.72;
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Pascal's triangle number inside the hexagon
      if (this.options.showPascal) {
        const label = String(p.value);
        const fontSize = label.length >= 3 ? 4.4 : label.length === 2 ? 5.2 : 6.0;
        ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = accent;
        ctx.fillText(label, p.x, p.y + 0.35);
      }
    }
    ctx.restore();
  }

  _drawGoldenStand(ctx, caseX, bottomY, caseW) {
    const standH = FRAME.standHeight;
    const topY = bottomY - 5;
    const topFlare = 6;
    const bottomFlare = 16;

    ctx.save();
    // Studio shadow beneath the stand
    ctx.shadowColor = "rgba(38, 28, 12, 0.28)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 9;

    // Beveled trapezoid stand silhouette
    ctx.beginPath();
    ctx.moveTo(caseX - topFlare, topY + 3);
    ctx.quadraticCurveTo(caseX - topFlare, topY, caseX - topFlare + 6, topY);
    ctx.lineTo(caseX + caseW + topFlare - 6, topY);
    ctx.quadraticCurveTo(caseX + caseW + topFlare, topY, caseX + caseW + topFlare, topY + 3);
    ctx.lineTo(caseX + caseW + bottomFlare, topY + standH - 5);
    ctx.quadraticCurveTo(
      caseX + caseW + bottomFlare,
      topY + standH,
      caseX + caseW + bottomFlare - 7,
      topY + standH
    );
    ctx.lineTo(caseX - bottomFlare + 7, topY + standH);
    ctx.quadraticCurveTo(caseX - bottomFlare, topY + standH, caseX - bottomFlare, topY + standH - 5);
    ctx.closePath();

    const standGrad = ctx.createLinearGradient(0, topY, 0, topY + standH);
    standGrad.addColorStop(0.0, "#EDC04A");
    standGrad.addColorStop(0.14, "#DDA022");
    standGrad.addColorStop(0.62, "#C68410");
    standGrad.addColorStop(1.0, "#9E6408");
    ctx.fillStyle = standGrad;
    ctx.fill();
    ctx.restore();

    // Top bevel highlight lip
    ctx.save();
    ctx.strokeStyle = "rgba(255, 241, 186, 0.72)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(caseX - topFlare + 6, topY + 1.2);
    ctx.lineTo(caseX + caseW + topFlare - 6, topY + 1.2);
    ctx.stroke();

    // Subtle dark groove where the acrylic board slots into the stand
    ctx.strokeStyle = "rgba(92, 54, 4, 0.45)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(caseX + 4, topY + 3.5);
    ctx.lineTo(caseX + caseW - 4, topY + 3.5);
    ctx.stroke();

    // Engraved serif branding matching the physical IFA.com Galton Board stand
    const midX = BOARD.width / 2;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(255, 248, 224, 0.94)";
    ctx.font = 'italic 700 13.5px Georgia, "Times New Roman", serif';
    ctx.fillText("Galton Board", midX, topY + 18);

    ctx.fillStyle = "rgba(255, 244, 206, 0.78)";
    ctx.font = '500 7.2px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText("Simple Probability Demonstrator", midX, topY + 31);
    ctx.restore();
  }

  _drawBellCurveOverlay(ctx, beadCount) {
    if (!this.options.showCurve) return;

    const binW = (BOARD.wallRight - BOARD.wallLeft) / BOARD.binCount;
    const maxBinH = BOARD.wallBottom - BOARD.binTopY - 6;

    // Calibrated incompressible PBD stack height so 600 settled beads fill right up to the golden curve (~167px peak)
    const pxPerBead = 1.18;
    const sigmaBins = 1.7;
    const peakDensity = 1 / (sigmaBins * Math.sqrt(2 * Math.PI));
    const expectedPeakH = Math.min(maxBinH * 0.94, beadCount * peakDensity * pxPerBead);

    // Smooth continuous Gaussian curve N(μ = center, σ)
    const sigma = sigmaBins * binW;
    const cx = BOARD.width / 2;
    const baseY = BOARD.wallBottom - 2;

    ctx.save();
    // Soft translucent glow behind curve
    ctx.beginPath();
    const steps = 80;
    for (let i = 0; i <= steps; i++) {
      const x = BOARD.wallLeft + (i / steps) * (BOARD.wallRight - BOARD.wallLeft);
      const z = (x - cx) / sigma;
      const y = baseY - expectedPeakH * Math.exp(-0.5 * z * z);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }

    ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
    ctx.lineWidth = 3.6;
    ctx.lineCap = "round";
    ctx.stroke();

    ctx.strokeStyle = "rgba(205, 144, 24, 0.88)";
    ctx.lineWidth = 1.65;
    ctx.stroke();

    // Subtle σ vertical dashed reference lines at μ ± 1σ, μ ± 2σ
    ctx.setLineDash([2.5, 3]);
    ctx.strokeStyle = "rgba(186, 132, 26, 0.34)";
    ctx.lineWidth = 0.9;
    for (const mult of [-2, -1, 0, 1, 2]) {
      const sx = cx + mult * sigma;
      const curveY = baseY - expectedPeakH * Math.exp(-0.5 * mult * mult);
      ctx.beginPath();
      ctx.moveTo(sx, baseY);
      ctx.lineTo(sx, curveY);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawFrontAcrylicSheen(ctx, gxNorm, gyNorm) {
    const m = FRAME.acrylicMargin;
    const caseX = -m;
    const caseY = -m;
    const caseW = BOARD.width + m * 2;
    const caseH = BOARD.height + m * 1.4;

    ctx.save();
    roundRectPath(ctx, caseX + 2, caseY + 2, caseW - 4, caseH - 4, 12);
    ctx.clip();

    // Tilt-reactive diagonal specular reflection across the front glass pane
    const shift = gxNorm * 75 + (gyNorm - 1) * 28;
    const sheenGrad = ctx.createLinearGradient(
      caseX + shift - 80,
      caseY,
      caseX + caseW + shift + 80,
      caseY + caseH * 0.78
    );
    sheenGrad.addColorStop(0.0, "rgba(255, 255, 255, 0.0)");
    sheenGrad.addColorStop(0.32, "rgba(255, 255, 255, 0.0)");
    sheenGrad.addColorStop(0.42, "rgba(255, 255, 255, 0.24)");
    sheenGrad.addColorStop(0.47, "rgba(255, 255, 255, 0.07)");
    sheenGrad.addColorStop(0.54, "rgba(255, 255, 255, 0.14)");
    sheenGrad.addColorStop(0.62, "rgba(255, 255, 255, 0.0)");
    sheenGrad.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");

    ctx.fillStyle = sheenGrad;
    ctx.fillRect(caseX, caseY, caseW, caseH);

    // Subtle crisp acrylic edge rim light
    ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
    ctx.lineWidth = 1.4;
    roundRectPath(ctx, caseX + 3, caseY + 3, caseW - 6, caseH - 6, 11);
    ctx.stroke();

    ctx.restore();
  }

  render(physics, gxNorm, gyNorm) {
    if (this.staticDirty || this.cachedBeadCount !== physics.beadCount) {
      this._rebuildStaticLayer(physics);
    }

    const ctx = this.ctx;
    const totalScale = this.scale * this.dpr;

    // 1. Blit pre-rendered static acrylic board + pegs + golden stand
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.staticCanvas, 0, 0);

    // 2. Draw all metallic steel beads (+ golden tracker bead) inside the chamber
    const offsetX = FRAME.padX * totalScale;
    const offsetY = FRAME.padTop * totalScale;
    const halfSprite = this.spriteSize / 2;
    const steel = this.steelSprite;
    const gold = this.goldSprite;
    const showGold = this.options.showGoldBead;
    const beads = physics.beads;

    for (let i = 0; i < beads.length; i++) {
      const b = beads[i];
      const px = offsetX + b.x * totalScale - halfSprite;
      const py = offsetY + b.y * totalScale - halfSprite;
      ctx.drawImage(showGold && b.isGold ? gold : steel, px, py);
    }

    // 3. Draw per-bin live bead counts, theoretical bell curve & front acrylic glass sheen ON TOP of beads
    ctx.setTransform(totalScale, 0, 0, totalScale, offsetX, offsetY);
    this._drawBinCountLabels(ctx, physics.binCounts);
    this._drawBellCurveOverlay(ctx, physics.beadCount);
    this._drawFrontAcrylicSheen(ctx, gxNorm, gyNorm);
  }

  _drawBinCountLabels(ctx, binCounts) {
    if (!binCounts || binCounts.length === 0) return;
    const binW = (BOARD.wallRight - BOARD.wallLeft) / BOARD.binCount;
    const labelY = BOARD.wallBottom + 6.5;

    ctx.save();
    ctx.font = '700 6.8px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < BOARD.binCount; i++) {
      const count = binCounts[i] || 0;
      const cx = BOARD.wallLeft + (i + 0.5) * binW;
      ctx.fillStyle = count > 0 ? "rgba(92, 62, 14, 0.88)" : "rgba(138, 126, 108, 0.45)";
      ctx.fillText(String(count), cx, labelY);
    }
    ctx.restore();
  }
}
