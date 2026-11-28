import { clock } from "./evidence.js";

// Chart colours come from the active theme (see --chart-* in theme.css).
function palette() {
  const css = getComputedStyle(document.documentElement);
  const v = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  return { text: v("--chart-text", "#6f6b63"), grid: v("--chart-grid", "#efece5"), accent: v("--chart-accent", "#c96442"), fill: v("--chart-fill", "#c964421c"), cursor: v("--chart-cursor", "#1f1e1d"), white: v("--chart-dot", "#ffffff") };
}

function surface(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  if (!width || !height) return null;
  const dpi = Math.min(2, window.devicePixelRatio || 1);
  const pixelWidth = Math.round(width * dpi), pixelHeight = Math.round(height * dpi);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpi, 0, 0, dpi, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.font = '11px "Segoe UI Variable Text", "Segoe UI", Roboto, sans-serif';
  return { ctx, width, height };
}

export function nearestPoint(points, target) {
  return points.reduce((best, point) => !best || Math.abs(point.time - target) < Math.abs(best.time - target) ? point : best, null);
}

export function drawRetention(canvas, rows, duration, current = null) {
  const colors = palette();
  const canvasSurface = surface(canvas);
  const data = (rows || []).filter((row) => Number.isFinite(row.time) && Number.isFinite(row.ratio));
  if (!canvasSurface || !duration || !data.length) return () => null;
  const { ctx, width, height } = canvasSurface;
  const l = 45, r = width - 14, top = 14, b = height - 31;
  const maxRatio = Math.max(1, Math.ceil(Math.max(...data.map((p) => p.ratio)) * 4) / 4);
  const x = (t) => l + (r - l) * Math.min(1, Math.max(0, t / duration));
  const y = (ratio) => b - (b - top) * ratio / maxRatio;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const ratio = maxRatio * i / 4;
    const at = y(ratio);
    ctx.strokeStyle = colors.grid;
    ctx.beginPath();
    ctx.moveTo(l, at);
    ctx.lineTo(r, at);
    ctx.stroke();
    ctx.textAlign = "right";
    ctx.fillStyle = colors.text;
    ctx.fillText(Math.round(ratio * 100) + "%", l - 8, at + 4);
  }
  ctx.textAlign = "center";
  for (let i = 0; i <= 4; i++) {
    ctx.fillText(clock(duration * i / 4), x(duration * i / 4), b + 21);
  }
  const gaps = [];
  let group = [data[0]];
  const distances = data.slice(1).map((p,i) => p.time - data[i].time).filter((d) => d > 0).sort((a,b) => a-b);
  const normal = distances[Math.floor(distances.length / 2)] || duration;
  for (const point of data.slice(1)) {
    if (point.time - group.at(-1).time > normal * 2.5) {
      gaps.push(group);
      group = [];
    }
    group.push(point);
  }
  gaps.push(group);
  for (const segment of gaps) {
    ctx.beginPath();
    ctx.moveTo(x(segment[0].time), b);
    for (const point of segment) ctx.lineTo(x(point.time), y(point.ratio));
    ctx.lineTo(x(segment.at(-1).time), b);
    ctx.closePath();
    ctx.fillStyle = colors.fill;
    ctx.fill();
    ctx.beginPath();
    segment.forEach((point, i) => i ? ctx.lineTo(x(point.time), y(point.ratio)) : ctx.moveTo(x(point.time), y(point.ratio)));
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 2.1;
    ctx.lineJoin = "round";
    ctx.stroke();
  }
  if (Number.isFinite(current)) {
    const selected = nearestPoint(data, current);
    ctx.beginPath();
    ctx.moveTo(x(current), top);
    ctx.lineTo(x(current), b);
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.cursor;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x(selected.time), y(selected.ratio), 4.4, 0, 2 * Math.PI);
    ctx.fillStyle = colors.accent;
    ctx.fill();
    ctx.strokeStyle = colors.white;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  return (clientX) => nearestPoint(data, (clientX - canvas.getBoundingClientRect().left - l) * duration / (r - l));
}

// Bars for a daily series (revenue per day). Labels thin out so they never overlap.
export function drawBars(canvas, rows, format = (v) => String(v)) {
  const colors = palette();
  const canvasSurface = surface(canvas);
  const data = (rows || []).filter((row) => Number.isFinite(row.value));
  if (!canvasSurface || !data.length) return;
  const { ctx, width, height } = canvasSurface;
  const l = 62, r = width - 12, top = 14, b = height - 31;
  const max = Math.max(...data.map((d) => d.value), 0) || 1;
  const nice = (v) => { const p = 10 ** Math.floor(Math.log10(v)); return Math.ceil(v / p) * p; };
  const ceiling = nice(max);
  const y = (v) => b - (b - top) * v / ceiling;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const v = ceiling * i / 4, at = y(v);
    ctx.strokeStyle = colors.grid;
    ctx.beginPath(); ctx.moveTo(l, at); ctx.lineTo(r, at); ctx.stroke();
    ctx.textAlign = "right"; ctx.fillStyle = colors.text;
    ctx.fillText(format(v), l - 8, at + 4);
  }
  const slot = (r - l) / data.length;
  const bar = Math.max(1, Math.min(28, slot * 0.72));
  ctx.fillStyle = colors.accent;
  data.forEach((d, i) => {
    const x = l + slot * i + (slot - bar) / 2;
    const h = Math.max(d.value > 0 ? 1 : 0, b - y(d.value));
    ctx.fillRect(x, b - h, bar, h);
  });
  ctx.fillStyle = colors.text; ctx.textAlign = "center";
  const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor((r - l) / 70))));
  data.forEach((d, i) => {
    if (i % every && i !== data.length - 1) return;
    if (i !== data.length - 1 && data.length - 1 - i < every * 0.75) return;
    const when = new Date(String(d.label) + "T12:00:00");
    ctx.fillText(Number.isFinite(+when) ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(when) : String(d.label), l + slot * i + slot / 2, b + 19);
  });
}

// Up to five lines on one 0–100 scale (Google Trends interest over time).
export function drawLines(canvas, points, series) {
  const colors = palette();
  const canvasSurface = surface(canvas);
  if (!canvasSurface || !points.length) return;
  const { ctx, width, height } = canvasSurface;
  const css = getComputedStyle(document.documentElement);
  const lineColors = [colors.accent, css.getPropertyValue("--series-2").trim() || "#4f7fb8", css.getPropertyValue("--series-3").trim() || "#5f9a6a",
    css.getPropertyValue("--series-4").trim() || "#b48a2c", css.getPropertyValue("--series-5").trim() || "#8a62b5"];
  const l = 36, r = width - 12, top = 12, b = height - 30;
  const x = (i) => l + (r - l) * (points.length === 1 ? 0.5 : i / (points.length - 1));
  const y = (v) => b - (b - top) * Math.max(0, Math.min(100, v)) / 100;
  ctx.lineWidth = 1;
  for (const v of [0, 25, 50, 75, 100]) {
    ctx.strokeStyle = colors.grid; ctx.beginPath(); ctx.moveTo(l, y(v)); ctx.lineTo(r, y(v)); ctx.stroke();
    ctx.fillStyle = colors.text; ctx.textAlign = "right"; ctx.fillText(String(v), l - 8, y(v) + 4);
  }
  ctx.textAlign = "center";
  const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor((r - l) / 90))));
  points.forEach((p, i) => {
    const last = points.length - 1;
    if (i % every && i !== last) return;
    if (i !== last && last - i < every * 0.75) return; // keep the final label clear of the one before it
    const d = new Date(p.time);
    ctx.fillText(Number.isFinite(+d) ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", ...(points.length > 60 ? { year: "2-digit" } : {}) }).format(d) : "", x(i), b + 19);
  });
  for (let s = 0; s < series; s++) {
    ctx.beginPath();
    points.forEach((p, i) => { const v = p.values[s]; if (!Number.isFinite(v)) return; i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v)); });
    ctx.strokeStyle = lineColors[s % lineColors.length]; ctx.lineWidth = 2.2; ctx.lineJoin = "round"; ctx.stroke();
  }
  // The last point is often an unfinished period: mark it.
  if (points.at(-1)?.partial) {
    ctx.setLineDash([3, 3]); ctx.strokeStyle = colors.grid; ctx.beginPath(); ctx.moveTo(x(points.length - 2), top); ctx.lineTo(x(points.length - 2), b); ctx.stroke(); ctx.setLineDash([]);
  }
}
