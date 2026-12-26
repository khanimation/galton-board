// Historic Distribution Ledger & Law of Large Numbers Tracker
// Persists every completed Galton Board trial in localStorage and compares
// both individual runs and the cumulative all-time distribution against
// theoretical probability so you can see whether theory holds over time.

const STORAGE_KEY = "galton-board.history.v1";
const MAX_STORED_TRIALS = 150;

// Calibrated theoretical 13-bin discrete Gaussian/Binomial target probabilities
// Matching 12 rows of pegs (mean = bin 6, sigma ≈ 1.92 bins for physical 2D hex lattice)
export function getTheoreticalBinProbs(binCount = 13, sigmaBins = 1.92) {
  const center = (binCount - 1) / 2;
  const raw = [];
  let sum = 0;
  for (let i = 0; i < binCount; i++) {
    const z = (i - center) / sigmaBins;
    const p = Math.exp(-0.5 * z * z);
    raw.push(p);
    sum += p;
  }
  return raw.map((p) => p / sum);
}

// Compute goodness-of-fit % (1 - Total Variation Distance) in [0, 100]
// 100% = exact match with theoretical probabilities
export function computeTheoryMatchPct(binCounts, theoryProbs) {
  const total = binCounts.reduce((a, b) => a + b, 0);
  if (total <= 0) return 0;
  let tvd = 0;
  for (let i = 0; i < theoryProbs.length; i++) {
    const obsP = (binCounts[i] || 0) / total;
    tvd += Math.abs(obsP - theoryProbs[i]);
  }
  return Math.max(0, Math.min(100, (1 - 0.5 * tvd) * 100));
}

export function computeBinStats(binCounts) {
  const n = binCounts.length;
  const center = (n - 1) / 2;
  let total = 0;
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const c = binCounts[i] || 0;
    const x = i - center;
    total += c;
    sum += c * x;
    sumSq += c * x * x;
  }
  if (total === 0) return { total: 0, mean: 0, stdDev: 0 };
  const mean = sum / total;
  const variance = Math.max(0, sumSq / total - mean * mean);
  return { total, mean, stdDev: Math.sqrt(variance) };
}

export class DistributionHistory {
  constructor(binCount = 13) {
    this.binCount = binCount;
    this.theoryProbs = getTheoreticalBinProbs(binCount);
    this.totalTrials = 0;
    this.totalBeads = 0;
    this.cumulativeBins = new Array(binCount).fill(0);
    this.trials = []; // newest first
    this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.cumulativeBins) || parsed.cumulativeBins.length !== this.binCount) {
        return;
      }
      this.totalTrials = Number(parsed.totalTrials) || 0;
      this.totalBeads = Number(parsed.totalBeads) || 0;
      this.cumulativeBins = parsed.cumulativeBins.map((v) => Number(v) || 0);
      this.trials = Array.isArray(parsed.trials) ? parsed.trials.slice(0, MAX_STORED_TRIALS) : [];
    } catch {
      // ignore storage errors
    }
  }

  _save() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          totalTrials: this.totalTrials,
          totalBeads: this.totalBeads,
          cumulativeBins: this.cumulativeBins,
          trials: this.trials.slice(0, MAX_STORED_TRIALS),
        })
      );
    } catch {
      // ignore quota errors
    }
  }

  recordTrial(binCountsTyped) {
    const bins = Array.from(binCountsTyped);
    const { total, mean, stdDev } = computeBinStats(bins);
    if (total < 10) return null;

    this.totalTrials += 1;
    this.totalBeads += total;
    for (let i = 0; i < this.binCount; i++) {
      this.cumulativeBins[i] += bins[i] || 0;
    }

    const matchPct = computeTheoryMatchPct(bins, this.theoryProbs);
    const trial = {
      id: this.totalTrials,
      timestamp: Date.now(),
      totalBeads: total,
      bins,
      mean,
      stdDev,
      matchPct,
    };

    this.trials.unshift(trial);
    if (this.trials.length > MAX_STORED_TRIALS) {
      this.trials.length = MAX_STORED_TRIALS;
    }
    this._save();
    return trial;
  }

  getSummary() {
    const cumStats = computeBinStats(this.cumulativeBins);
    const cumMatchPct = computeTheoryMatchPct(this.cumulativeBins, this.theoryProbs);
    return {
      totalTrials: this.totalTrials,
      totalBeads: this.totalBeads,
      cumulativeBins: this.cumulativeBins,
      theoryProbs: this.theoryProbs,
      cumulativeMean: cumStats.mean,
      cumulativeStdDev: cumStats.stdDev,
      cumulativeMatchPct: cumMatchPct,
      trials: this.trials,
    };
  }

  clear() {
    this.totalTrials = 0;
    this.totalBeads = 0;
    this.cumulativeBins = new Array(this.binCount).fill(0);
    this.trials = [];
    this._save();
  }
}
