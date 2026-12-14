// Trend analysis for both Google Trends relative-interest series and Google
// Ads monthly search history. The two are never mixed: relative interest is
// 0-100 within a request, while Ads history is absolute monthly searches.

export const TREND_DIRECTIONS = ["rising", "falling", "stable", "insufficient_data"];

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_INDEX = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

function average(values) {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function normalizePoint(point) {
  const rawDate = point?.date ?? point?.period;
  const value = Number(point?.value);
  const date = rawDate instanceof Date ? rawDate : new Date(rawDate);
  if (!Number.isFinite(value) || value < 0 || !Number.isFinite(date.getTime())) return null;
  return { date, value };
}

function slopeOf(points) {
  const n = points.length;
  if (n < 2) return 0;
  const meanX = (n - 1) / 2;
  const meanY = average(points.map((point) => point.value));
  let numerator = 0;
  let denominator = 0;
  for (let index = 0; index < n; index += 1) {
    const dx = index - meanX;
    numerator += dx * (points[index].value - meanY);
    denominator += dx * dx;
  }
  return denominator === 0 ? 0 : numerator / denominator;
}

function seasonalityOf(points) {
  const byMonth = new Map();
  for (const point of points) {
    const month = point.date.getUTCMonth();
    if (!byMonth.has(month)) byMonth.set(month, []);
    byMonth.get(month).push(point.value);
  }
  if (byMonth.size < 6) {
    return {
      state: "insufficient_data",
      label: null,
      strengthPct: null,
      peakMonth: null,
      troughMonth: null,
      monthlyAverages: [],
      notice: "Seasonality needs at least six distinct calendar months of observations.",
    };
  }
  const monthlyAverages = [...byMonth.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([month, values]) => ({
      month: month + 1,
      label: MONTH_LABELS[month],
      average: Math.round(average(values) * 100) / 100,
    }));
  const peak = monthlyAverages.reduce((best, entry) => (entry.average > best.average ? entry : best), monthlyAverages[0]);
  const trough = monthlyAverages.reduce((best, entry) => (entry.average < best.average ? entry : best), monthlyAverages[0]);
  const strengthPct = peak.average > 0 ? Math.round(((peak.average - trough.average) / peak.average) * 100) : 0;
  return {
    state: "ok",
    label: strengthPct >= 40 ? "high" : strengthPct >= 20 ? "moderate" : "low",
    strengthPct,
    peakMonth: peak,
    troughMonth: trough,
    monthlyAverages,
    notice: "Seasonality compares calendar-month averages. It describes shape, not absolute demand.",
  };
}

export function analyzeTrendSeries(points, { valueKind = "relative_interest", minPoints = 3 } = {}) {
  const usable = (Array.isArray(points) ? points : [])
    .map(normalizePoint)
    .filter(Boolean)
    .sort((a, b) => a.date - b.date);

  if (usable.length < minPoints) {
    return {
      state: "insufficient_data",
      direction: "insufficient_data",
      changePct: null,
      slopePerPeriod: null,
      average: null,
      latest: null,
      peak: null,
      trough: null,
      sampleSize: usable.length,
      confidence: "none",
      valueKind,
      relative: valueKind === "relative_interest",
      seasonality: { state: "insufficient_data", label: null },
      notice: `Trend direction needs at least ${minPoints} observations. Nothing was inferred from ${usable.length}.`,
    };
  }

  const values = usable.map((point) => point.value);
  const split = Math.max(1, Math.floor(usable.length / 2));
  const firstAvg = average(values.slice(0, split));
  const secondAvg = average(values.slice(split));
  const changePct = firstAvg > 0 ? Math.round(((secondAvg - firstAvg) / firstAvg) * 1000) / 10 : null;
  const slope = slopeOf(usable);
  let direction;
  if (changePct !== null) {
    direction = changePct >= 10 ? "rising" : changePct <= -10 ? "falling" : "stable";
  } else {
    direction = slope > 0 ? "rising" : slope < 0 ? "falling" : "stable";
  }

  const highest = usable.reduce((best, point) => (point.value > best.value ? point : best), usable[0]);
  const lowest = usable.reduce((best, point) => (point.value < best.value ? point : best), usable[0]);
  const magnitude = Math.abs(changePct ?? 0);
  const confidence = usable.length >= 24 && magnitude >= 10 ? "high" : usable.length >= 8 ? "medium" : "low";

  return {
    state: "ok",
    direction,
    changePct,
    slopePerPeriod: Math.round(slope * 1000) / 1000,
    average: Math.round(average(values) * 100) / 100,
    latest: { date: usable[usable.length - 1].date.toISOString(), value: usable[usable.length - 1].value },
    peak: { date: highest.date.toISOString(), value: highest.value },
    trough: { date: lowest.date.toISOString(), value: lowest.value },
    sampleSize: usable.length,
    confidence,
    valueKind,
    relative: valueKind === "relative_interest",
    seasonality: seasonalityOf(usable),
    notice: valueKind === "relative_interest"
      ? "Direction is calculated from Google Trends relative interest (0–100), not monthly search volume."
      : "Direction is calculated from Google Ads monthly search history (absolute searches).",
  };
}

export function monthlyVolumesToPoints(monthlySearchVolumes) {
  if (!Array.isArray(monthlySearchVolumes)) return [];
  return monthlySearchVolumes
    .map((entry) => {
      const month = MONTH_INDEX[String(entry?.month || "").trim().toLowerCase()];
      const year = Number(entry?.year);
      const value = Number(entry?.searches);
      if (month === undefined || !Number.isFinite(year) || !Number.isFinite(value)) return null;
      return { date: new Date(Date.UTC(year, month, 1)), value };
    })
    .filter(Boolean)
    .sort((a, b) => a.date - b.date);
}

export function analyzeMonthlyVolumeTrend(monthlySearchVolumes) {
  return analyzeTrendSeries(monthlyVolumesToPoints(monthlySearchVolumes), { valueKind: "search_volume" });
}

export function trendDirectionLabel(direction) {
  return {
    rising: "Rising",
    falling: "Falling",
    stable: "Stable",
    insufficient_data: "Insufficient data",
  }[direction] || "Insufficient data";
}
