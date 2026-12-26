// Galton Board 2D Rigid-Body Physics Engine
// Models the physical IFA.com Galton Board: Simple Edition
// - 12 rows of pointy-top hexagonal pegs (Pascal's triangle)
// - Bidirectional angled funnel + diagonal side guide walls so beads
//   flow cleanly down when upright AND drain smoothly back up when flipped upside down
// - 15 vertical collection bins with rounded-cap dividers aligned below Row 11

export const BOARD = {
  width: 350,
  height: 610,
  wallLeft: 19,
  wallRight: 331,
  wallTop: 10,
  wallBottom: 600,

  rows: 12,
  pegDx: 24,
  pegDy: 19.6,
  pegStartY: 174,
  pegRadius: 7.45, // Pointy-top hexagons with clean, jam-free channels both upright & inverted

  neckHalfWidth: 9.0, // ~14.0 clear throat (~2.6 bead diameters) — zero arching!
  neckTopY: 140,
  neckBottomY: 150,
  funnelWallStartY: 50,

  binCount: 13, // Exact 13 binomial slots (k = 0..12) aligned under 12 peg rows
  binTopY: 406,
  binDividerRadius: 2.15,

  beadRadius: 2.75,
};

// Precompute Pascal's triangle values for the 12 rows
export function buildPascalRow(row) {
  const vals = [1];
  for (let k = 1; k <= row; k++) {
    vals.push((vals[k - 1] * (row - k + 1)) / k);
  }
  return vals;
}

// Analytical SDF & outward normal for a pointy-top regular hexagon centered at (0,0)
// Circumradius R -> inradius r_in = R * cos(30°) = R * 0.8660254
const COS30 = 0.8660254037844386;
const SIN30 = 0.5;
const TAN30 = 0.5773502691896257;

// Unit normals of the 6 faces of a pointy-top hexagon (vertices at 90°, 30°, -30°, -90°, -150°, 150°)
// Face normals are at 0°, 60°, 120°, 180°, 240°, 300°
const HEX_NORMALS = [
  [1, 0],
  [0.5, COS30],
  [-0.5, COS30],
  [-1, 0],
  [-0.5, -COS30],
  [0.5, -COS30],
];

// Closest point on pointy-top hexagon of circumradius R to point (px, py)
// Returns { dist, nx, ny } where dist < 0 if inside, > 0 if outside
function hexDistanceAndNormal(px, py, R) {
  const rIn = R * COS30;
  // Symmetry: fold into first quadrant
  const sx = px < 0 ? -1 : 1;
  const sy = py < 0 ? -1 : 1;
  let ax = Math.abs(px);
  let ay = Math.abs(py);

  // In first quadrant, pointy-top hex has 2 relevant faces:
  // Face A: vertical right face x = rIn, for 0 <= y <= R/2
  // Face B: slanted upper-right face, normal (0.5, COS30), from (rIn, R/2) to (0, R)
  // Check Voronoi regions using dot products
  const dA = ax - rIn;
  const dB = 0.5 * ax + COS30 * ay - rIn;

  if (dA <= 0 && dB <= 0) {
    // Inside hexagon: push out along nearest face
    if (dA > dB) {
      return { dist: dA, nx: sx, ny: 0 };
    }
    return { dist: dB, nx: sx * 0.5, ny: sy * COS30 };
  }

  // Outside: project onto the two edges in first quadrant and take minimum distance
  // Edge 1: (rIn, 0) to (rIn, R * 0.5)
  const y1 = Math.min(ay, R * SIN30);
  const dx1 = ax - rIn;
  const dy1 = ay - y1;
  const distSq1 = dx1 * dx1 + dy1 * dy1;

  // Edge 2: (rIn, R * 0.5) to (0, R)
  // Direction vector from V1=(rIn, R/2) to V2=(0, R) is (-rIn, R/2), length = R
  const vx = ax - rIn;
  const vy = ay - R * SIN30;
  let t = (-COS30 * vx + SIN30 * vy) / R;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx2 = rIn * (1 - t);
  const cy2 = R * SIN30 + R * SIN30 * t;
  const dx2 = ax - cx2;
  const dy2 = ay - cy2;
  const distSq2 = dx2 * dx2 + dy2 * dy2;

  if (distSq1 <= distSq2) {
    const dist = Math.sqrt(distSq1);
    if (dist < 1e-6) {
      return { dist: 0, nx: sx, ny: 0 };
    }
    return { dist, nx: (dx1 / dist) * sx, ny: (dy1 / dist) * sy };
  } else {
    const dist = Math.sqrt(distSq2);
    if (dist < 1e-6) {
      return { dist: 0, nx: sx * 0.5, ny: sy * COS30 };
    }
    return { dist, nx: (dx2 / dist) * sx, ny: (dy2 / dist) * sy };
  }
}

export class GaltonPhysics {
  constructor(beadCount = 320) {
    this.beadCount = beadCount;
    this.pegs = [];
    this.segments = []; // Solid acrylic walls, funnel, diagonal baffles, bin dividers
    this.beads = []; // { x, y, vx, vy, isGold }

    // Gravity vector in board local coordinates (normalized * G)
    this.gravityMag = 1040;
    this.gx = 0;
    this.gy = this.gravityMag;

    // Extra shake impulse accumulator
    this.shakeX = 0;
    this.shakeY = 0;

    // Spatial hash grid
    this.cellSize = BOARD.beadRadius * 2.35;
    this.gridCols = Math.ceil(BOARD.width / this.cellSize) + 2;
    this.gridRows = Math.ceil(BOARD.height / this.cellSize) + 2;
    this.head = new Int32Array(this.gridCols * this.gridRows);
    this.next = new Int32Array(1024);

    // Per-frame audio telemetry
    this.frameImpactEnergy = 0;
    this.framePegHits = 0;

    // Cached distribution stats
    this.binCounts = new Int32Array(BOARD.binCount);
    this.settledCount = 0;
    this.meanBin = 0;
    this.stdDevBins = 0;

    this._buildGeometry();
    this.resetBeads(beadCount);
  }

  _buildGeometry() {
    const cx = BOARD.width / 2;
    this.pegs = [];
    this.segments = [];

    // 1. 12 rows of pointy-top hexagonal pegs
    for (let row = 0; row < BOARD.rows; row++) {
      const pascal = buildPascalRow(row);
      const y = BOARD.pegStartY + row * BOARD.pegDy;
      for (let col = 0; col <= row; col++) {
        const x = cx + (col - row / 2) * BOARD.pegDx;
        this.pegs.push({
          x,
          y,
          row,
          col,
          value: pascal[col],
          radius: BOARD.pegRadius,
        });
      }
    }

    // 2. Upper funnel walls (extended slightly past outer walls to seal corners)
    const neckL = cx - BOARD.neckHalfWidth;
    const neckR = cx + BOARD.neckHalfWidth;
    const wallR = 2.0;

    // Upper left & right funnel chutes
    this.segments.push({
      x1: BOARD.wallLeft - 4,
      y1: BOARD.funnelWallStartY - 2,
      x2: neckL,
      y2: BOARD.neckTopY,
      r: wallR,
      kind: "funnel",
    });
    this.segments.push({
      x1: BOARD.wallRight + 4,
      y1: BOARD.funnelWallStartY - 2,
      x2: neckR,
      y2: BOARD.neckTopY,
      r: wallR,
      kind: "funnel",
    });

    // Short vertical throat walls
    this.segments.push({
      x1: neckL,
      y1: BOARD.neckTopY,
      x2: neckL,
      y2: BOARD.neckBottomY,
      r: wallR,
      kind: "funnel",
    });
    this.segments.push({
      x1: neckR,
      y1: BOARD.neckTopY,
      x2: neckR,
      y2: BOARD.neckBottomY,
      r: wallR,
      kind: "funnel",
    });

    // 3. Lower diagonal guide walls (strictly sealing the hourglass sides!)
    const topHalfSpan = BOARD.neckHalfWidth;
    const botHalfSpan = (BOARD.wallRight - BOARD.wallLeft) / 2;
    this.segments.push({
      x1: cx - topHalfSpan,
      y1: BOARD.neckBottomY,
      x2: cx - botHalfSpan - 2,
      y2: BOARD.binTopY + 1,
      r: wallR,
      kind: "baffle",
    });
    this.segments.push({
      x1: cx + topHalfSpan,
      y1: BOARD.neckBottomY,
      x2: cx + botHalfSpan + 2,
      y2: BOARD.binTopY + 1,
      r: wallR,
      kind: "baffle",
    });

    // 4. 14 internal vertical bin dividers creating 15 bins
    const binW = (BOARD.wallRight - BOARD.wallLeft) / BOARD.binCount;
    for (let i = 1; i < BOARD.binCount; i++) {
      const x = BOARD.wallLeft + i * binW;
      this.segments.push({
        x1: x,
        y1: BOARD.binTopY,
        x2: x,
        y2: BOARD.wallBottom,
        r: BOARD.binDividerRadius,
        kind: "divider",
      });
    }
  }

  resetBeads(count = this.beadCount) {
    this.beadCount = count;
    if (this.next.length < count) {
      this.next = new Int32Array(count + 64);
    }

    const beads = [];
    const r = BOARD.beadRadius;
    const spacingX = r * 2.04;
    const spacingY = r * 1.82;
    const cx = BOARD.width / 2;

    // Pack beads cleanly & strictly ABOVE the upper funnel walls inside the top reservoir
    let placed = 0;
    const goldIndex = Math.floor(count * 0.35);

    for (let row = 0; row < 48 && placed < count; row++) {
      const y = BOARD.neckTopY - 8 - row * spacingY;
      if (y < BOARD.wallTop + r + 2) break;

      let minX = BOARD.wallLeft + r + 3;
      let maxX = BOARD.wallRight - r - 3;
      if (y > BOARD.funnelWallStartY - 4) {
        const t = Math.max(0, (y - BOARD.funnelWallStartY) / (BOARD.neckTopY - BOARD.funnelWallStartY));
        const wallOffset = t * (cx - BOARD.neckHalfWidth - BOARD.wallLeft);
        minX = BOARD.wallLeft + wallOffset + r + 6;
        maxX = BOARD.wallRight - wallOffset - r - 6;
      }

      const span = maxX - minX;
      if (span < spacingX) continue;
      const cols = Math.floor(span / spacingX) + 1;
      const startX = cx - ((cols - 1) * spacingX) / 2 + (row % 2 === 0 ? 0 : spacingX * 0.25);

      for (let c = 0; c < cols && placed < count; c++) {
        const bx = Math.max(minX, Math.min(maxX, startX + c * spacingX + (Math.random() - 0.5) * 0.6));
        beads.push({
          x: bx,
          y: y + (Math.random() - 0.5) * 0.5,
          vx: (Math.random() - 0.5) * 14,
          vy: (Math.random() - 0.5) * 8,
          isGold: placed === goldIndex,
        });
        placed++;
      }
    }

    // Safe upper-chamber fallback (strictly above funnelWallStartY so NO bead ever spawns in side cavities)
    while (placed < count) {
      const bx = BOARD.wallLeft + 10 + Math.random() * (BOARD.wallRight - BOARD.wallLeft - 20);
      const by = BOARD.wallTop + r + 3 + Math.random() * Math.max(6, BOARD.funnelWallStartY - BOARD.wallTop - r * 2 - 8);
      beads.push({
        x: bx,
        y: by,
        vx: (Math.random() - 0.5) * 15,
        vy: 0,
        isGold: placed === goldIndex,
      });
      placed++;
    }

    this.beads = beads;
    this._updateStats();
  }

  // Set normalized gravity vector (ux, uy) in board local coords (+x right, +y down)
  setGravity(ux, uy) {
    this.gx = ux * this.gravityMag;
    this.gy = uy * this.gravityMag;
  }

  // Apply a physical shake / tap impulse
  applyImpulse(ix, iy) {
    this.shakeX += ix;
    this.shakeY += iy;
    const beads = this.beads;
    for (let i = 0; i < beads.length; i++) {
      const b = beads[i];
      b.vx += ix + (Math.random() - 0.5) * 55;
      b.vy += iy + (Math.random() - 0.5) * 55;
    }
  }

  step(dt) {
    const clampedDt = Math.min(dt, 1 / 45);
    const substeps = 6;
    const h = clampedDt / substeps;

    this.frameImpactEnergy = 0;
    this.framePegHits = 0;

    // Gentle air drag + lateral velocity damping inside peg zone perpendicular to gravity
    // (models narrow acrylic sandwich damping runaway lateral skimming while keeping fall brisk at any angle!)
    const drag = Math.pow(0.992, h * 60);
    const perpPegDrag = Math.pow(0.86, h * 60);
    const gLen = Math.hypot(this.gx, this.gy);
    const ugx = gLen > 1 ? this.gx / gLen : 0;
    const ugy = gLen > 1 ? this.gy / gLen : 1;
    const pxDir = -ugy;
    const pyDir = ugx;

    const ax = this.gx + this.shakeX;
    const ay = this.gy + this.shakeY;
    this.shakeX *= 0.72;
    this.shakeY *= 0.72;

    const beads = this.beads;
    const n = beads.length;
    const r = BOARD.beadRadius;
    const maxSpeed = 680;
    const maxSpeedSq = maxSpeed * maxSpeed;

    for (let s = 0; s < substeps; s++) {
      // 1. Integrate velocity & position
      for (let i = 0; i < n; i++) {
        const b = beads[i];
        b.vx = (b.vx + ax * h) * drag;
        b.vy = (b.vy + ay * h) * drag;

        // Inside peg lattice, damp excess velocity perpendicular to gravity so each row is a clean 50/50 split
        if (gLen > 200 && b.y > BOARD.neckBottomY + 4 && b.y < BOARD.binTopY - 4) {
          const vPerp = b.vx * pxDir + b.vy * pyDir;
          const damped = vPerp * perpPegDrag;
          const delta = damped - vPerp;
          b.vx += delta * pxDir;
          b.vy += delta * pyDir;
        }

        const spdSq = b.vx * b.vx + b.vy * b.vy;
        if (spdSq > maxSpeedSq) {
          const inv = maxSpeed / Math.sqrt(spdSq);
          b.vx *= inv;
          b.vy *= inv;
        }

        b.x += b.vx * h;
        b.y += b.vy * h;
      }

      // 2. Bead-to-bead collisions via spatial hash (3 iterations for rigid incompressible stacks)
      this._solveBeadCollisions(3);

      // 3. Bead-to-hex-peg collisions
      this._solvePegCollisions();

      // 4. Bead-to-wall & segment collisions
      this._solveWallCollisions();
    }

    // Gentle settle damping for nearly stationary beads inside bins or reservoir,
    // plus tiny anti-arch nudge for beads stalled inside the funnel throat or peg maze
    const gravMagSq = this.gx * this.gx + this.gy * this.gy;
    const hasGravity = gravMagSq > 40000;
    for (let i = 0; i < n; i++) {
      const b = beads[i];
      const spdSq = b.vx * b.vx + b.vy * b.vy;
      if (hasGravity && b.y > BOARD.neckTopY - 26 && b.y < BOARD.binTopY - 4 && spdSq < 36) {
        // Break symmetric 2-bead granular arches cleanly in throat & peg lattice
        b.vx += (Math.random() - 0.5) * 28;
        b.vy += (this.gy >= 0 ? 1 : -1) * 14;
      } else if (spdSq < 18) {
        b.vx *= 0.86;
        b.vy *= 0.86;
      }
    }

    this._updateStats();
  }

  _solveBeadCollisions(iterations) {
    const beads = this.beads;
    const n = beads.length;
    const r = BOARD.beadRadius;
    const minDist = r * 2;
    const minDistSq = minDist * minDist;
    const cellSize = this.cellSize;
    const cols = this.gridCols;
    const rows = this.gridRows;
    const head = this.head;
    const next = this.next;

    // Build spatial hash once per substep
    head.fill(-1);
    for (let i = 0; i < n; i++) {
      const b = beads[i];
      let cx = Math.floor(b.x / cellSize);
      let cy = Math.floor(b.y / cellSize);
      if (cx < 0) cx = 0;
      else if (cx >= cols) cx = cols - 1;
      if (cy < 0) cy = 0;
      else if (cy >= rows) cy = rows - 1;
      const cell = cy * cols + cx;
      next[i] = head[cell];
      head[cell] = i;
    }

    const restitution = 0.24;
    const posBias = 0.80;

    for (let iter = 0; iter < iterations; iter++) {
      for (let i = 0; i < n; i++) {
        const a = beads[i];
        let cx = Math.floor(a.x / cellSize);
        let cy = Math.floor(a.y / cellSize);
        if (cx < 0) cx = 0;
        else if (cx >= cols) cx = cols - 1;
        if (cy < 0) cy = 0;
        else if (cy >= rows) cy = rows - 1;

        const minY = cy > 0 ? cy - 1 : 0;
        const maxY = cy < rows - 1 ? cy + 1 : rows - 1;
        const minX = cx > 0 ? cx - 1 : 0;
        const maxX = cx < cols - 1 ? cx + 1 : cols - 1;

        for (let gy = minY; gy <= maxY; gy++) {
          const rowOffset = gy * cols;
          for (let gx = minX; gx <= maxX; gx++) {
            let j = head[rowOffset + gx];
            while (j !== -1) {
              if (j > i) {
                const b = beads[j];
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const dSq = dx * dx + dy * dy;
                if (dSq < minDistSq) {
                  let dist = Math.sqrt(dSq);
                  let nx, ny;
                  if (dist < 1e-5) {
                    const ang = (i * 1.618 + j) % 6.283;
                    nx = Math.cos(ang);
                    ny = Math.sin(ang);
                    dist = 0.001;
                  } else {
                    nx = dx / dist;
                    ny = dy / dist;
                  }

                  const overlap = (minDist - dist) * 0.5 * posBias;
                  a.x -= nx * overlap;
                  a.y -= ny * overlap;
                  b.x += nx * overlap;
                  b.y += ny * overlap;

                  // Velocity impulse (only on first iteration to avoid over-damping)
                  if (iter === 0) {
                    const rvx = b.vx - a.vx;
                    const rvy = b.vy - a.vy;
                    const vn = rvx * nx + rvy * ny;
                    if (vn < 0) {
                      const e = vn < -45 ? restitution : 0.05;
                      const imp = -(1 + e) * vn * 0.5;
                      a.vx -= imp * nx;
                      a.vy -= imp * ny;
                      b.vx += imp * nx;
                      b.vy += imp * ny;

                      // Subtle bead-bead friction
                      const tx = -ny;
                      const ty = nx;
                      const vt = rvx * tx + rvy * ty;
                      const fric = vt * 0.04;
                      a.vx += fric * tx;
                      a.vy += fric * ty;
                      b.vx -= fric * tx;
                      b.vy -= fric * ty;

                      if (-vn > 55) {
                        this.frameImpactEnergy += (-vn - 55) * 0.004;
                      }
                    }
                  }
                }
              }
              j = next[j];
            }
          }
        }
      }
    }
  }

  _solvePegCollisions() {
    const beads = this.beads;
    const pegs = this.pegs;
    const r = BOARD.beadRadius;
    const pegR = BOARD.pegRadius;
    const broadR = pegR + r + 1.5;
    const broadRSq = broadR * broadR;
    const minY = BOARD.pegStartY - broadR - 4;
    const maxY = BOARD.pegStartY + (BOARD.rows - 1) * BOARD.pegDy + broadR + 4;

    const restitution = 0.18;

    for (let i = 0; i < beads.length; i++) {
      const b = beads[i];
      if (b.y < minY || b.y > maxY) continue;

      // Narrow row band check (at most 2 rows)
      const approxRow = Math.round((b.y - BOARD.pegStartY) / BOARD.pegDy);
      const rStart = Math.max(0, approxRow - 1);
      const rEnd = Math.min(BOARD.rows - 1, approxRow + 1);

      for (let row = rStart; row <= rEnd; row++) {
        // First peg index in this row = row * (row + 1) / 2
        const firstIdx = (row * (row + 1)) >> 1;
        for (let col = 0; col <= row; col++) {
          const p = pegs[firstIdx + col];
          const dx = b.x - p.x;
          const dy = b.y - p.y;
          if (dx * dx + dy * dy > broadRSq) continue;

          const { dist, nx, ny } = hexDistanceAndNormal(dx, dy, pegR);
          if (dist < r) {
            const pen = r - dist;
            b.x += nx * pen;
            b.y += ny * pen;

            const vn = b.vx * nx + b.vy * ny;
            if (vn < 0) {
              const e = vn < -30 ? restitution : 0.08;
              b.vx -= (1 + e) * vn * nx;
              b.vy -= (1 + e) * vn * ny;

              // Symmetrical apex split + lateral momentum reset on real peg impacts (not gentle sliding!)
              if (Math.abs(nx) < 0.24) {
                const kick = (Math.random() < 0.5 ? -1 : 1) * (18 + Math.random() * 14);
                b.vx = b.vx * 0.25 + kick;
              } else if (vn < -22) {
                // Only damp lateral bounce velocity on actual impacts so sliding off hex faces stays brisk
                b.vx *= 0.48;
                b.vx += (Math.random() - 0.5) * 14;
              }

              if (-vn > 35) {
                this.framePegHits++;
                this.frameImpactEnergy += (-vn - 35) * 0.015;
              }
            }
          }
        }
      }
    }
  }

  _solveWallCollisions() {
    const beads = this.beads;
    const segs = this.segments;
    const r = BOARD.beadRadius;
    const leftBound = BOARD.wallLeft + r;
    const rightBound = BOARD.wallRight - r;
    const topBound = BOARD.wallTop + r;
    const bottomBound = BOARD.wallBottom - r;
    const cxBoard = BOARD.width / 2;
    const halfSpan = (BOARD.wallRight - BOARD.wallLeft) / 2;
    const funnelRun = halfSpan - BOARD.neckHalfWidth;
    const funnelRise = BOARD.neckTopY - BOARD.funnelWallStartY;
    const baffleRise = BOARD.binTopY - BOARD.neckBottomY;
    const padWall = r + 2.0;

    for (let i = 0; i < beads.length; i++) {
      const b = beads[i];

      // Outer rectangular acrylic chamber
      if (b.x < leftBound) {
        b.x = leftBound;
        if (b.vx < 0) b.vx = -b.vx * 0.3;
      } else if (b.x > rightBound) {
        b.x = rightBound;
        if (b.vx > 0) b.vx = -b.vx * 0.3;
      }

      if (b.y < topBound) {
        b.y = topBound;
        if (b.vy < 0) b.vy = -b.vy * 0.28;
      } else if (b.y > bottomBound) {
        b.y = bottomBound;
        if (b.vy > 0) {
          if (b.vy > 60) this.frameImpactEnergy += (b.vy - 60) * 0.008;
          b.vy = -b.vy * 0.22;
          b.vx *= 0.92;
        }
      }

      // Solid hourglass side-wedge exclusion:
      // Guarantees NO bead can ever enter or get trapped in the left/right triangular acrylic side cavities!
      if (b.y > BOARD.funnelWallStartY && b.y < BOARD.binTopY) {
        let allowedHalf;
        if (b.y <= BOARD.neckTopY) {
          const t = (b.y - BOARD.funnelWallStartY) / funnelRise;
          allowedHalf = halfSpan - t * funnelRun - padWall;
        } else if (b.y <= BOARD.neckBottomY) {
          allowedHalf = BOARD.neckHalfWidth - padWall;
        } else {
          const t = (b.y - BOARD.neckBottomY) / baffleRise;
          allowedHalf = BOARD.neckHalfWidth + t * funnelRun - padWall;
        }
        const minAllowedX = cxBoard - Math.max(0, allowedHalf);
        const maxAllowedX = cxBoard + Math.max(0, allowedHalf);
        if (b.x < minAllowedX) {
          b.x = minAllowedX;
          if (b.vx < 0) b.vx = -b.vx * 0.2;
        } else if (b.x > maxAllowedX) {
          b.x = maxAllowedX;
          if (b.vx > 0) b.vx = -b.vx * 0.2;
        }
      }

      // Internal capsule segments (funnel, diagonal baffles, bin dividers)
      for (let s = 0; s < segs.length; s++) {
        const seg = segs[s];
        const minR = r + seg.r;

        // Fast AABB reject
        const minSx = (seg.x1 < seg.x2 ? seg.x1 : seg.x2) - minR;
        if (b.x < minSx) continue;
        const maxSx = (seg.x1 > seg.x2 ? seg.x1 : seg.x2) + minR;
        if (b.x > maxSx) continue;
        const minSy = (seg.y1 < seg.y2 ? seg.y1 : seg.y2) - minR;
        if (b.y < minSy) continue;
        const maxSy = (seg.y1 > seg.y2 ? seg.y1 : seg.y2) + minR;
        if (b.y > maxSy) continue;

        const abx = seg.x2 - seg.x1;
        const aby = seg.y2 - seg.y1;
        const apx = b.x - seg.x1;
        const apy = b.y - seg.y1;
        const abLenSq = abx * abx + aby * aby;
        let t = abLenSq > 1e-6 ? (apx * abx + apy * aby) / abLenSq : 0;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;

        const cx = seg.x1 + abx * t;
        const cy = seg.y1 + aby * t;
        const dx = b.x - cx;
        const dy = b.y - cy;
        const dSq = dx * dx + dy * dy;

        if (dSq < minR * minR) {
          const dist = Math.sqrt(dSq);
          let nx, ny;
          if (dist < 1e-5) {
            nx = 0;
            ny = -1;
          } else {
            nx = dx / dist;
            ny = dy / dist;
          }

          const pen = minR - dist;
          b.x += nx * pen;
          b.y += ny * pen;

          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            const e = seg.kind === "divider" ? 0.2 : 0.25;
            b.vx -= (1 + e) * vn * nx;
            b.vy -= (1 + e) * vn * ny;

            // Low friction along acrylic walls so beads slide briskly down funnels & baffles
            const tx = -ny;
            const ty = nx;
            const vt = b.vx * tx + b.vy * ty;
            b.vx -= vt * 0.025 * tx;
            b.vy -= vt * 0.025 * ty;

            // Prevent balancing dead-center on a rounded bin divider cap
            if (seg.kind === "divider" && t <= 0.01 && Math.abs(nx) < 0.2) {
              b.vx += (Math.random() < 0.5 ? -1 : 1) * 14;
            }
          }
        }
      }
    }
  }

  _updateStats() {
    const counts = this.binCounts;
    counts.fill(0);
    const binW = (BOARD.wallRight - BOARD.wallLeft) / BOARD.binCount;
    let total = 0;
    let sum = 0;
    let sumSq = 0;
    const centerIdx = (BOARD.binCount - 1) / 2;

    for (let i = 0; i < this.beads.length; i++) {
      const b = this.beads[i];
      if (b.y > BOARD.binTopY + 8) {
        let idx = Math.floor((b.x - BOARD.wallLeft) / binW);
        if (idx < 0) idx = 0;
        else if (idx >= BOARD.binCount) idx = BOARD.binCount - 1;
        counts[idx]++;
        const centered = idx - centerIdx;
        total++;
        sum += centered;
        sumSq += centered * centered;
      }
    }

    this.settledCount = total;
    if (total > 0) {
      const mean = sum / total;
      const variance = Math.max(0, sumSq / total - mean * mean);
      this.meanBin = mean;
      this.stdDevBins = Math.sqrt(variance);
    } else {
      this.meanBin = 0;
      this.stdDevBins = 0;
    }
  }
}
