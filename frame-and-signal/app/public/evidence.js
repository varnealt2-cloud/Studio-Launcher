export function clock(value, full = false) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "—";
  const centis = Math.round(value * 100);
  const total = Math.floor(centis / 100);
  const m = Math.floor(total / 60), s = total % 60;
  const stamp = String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  return full ? stamp + "." + String(centis % 100).padStart(2, "0") : stamp;
}

function subtitleTime(value) {
  const m = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[.,](\d{2,3})$/.exec(value);
  if (!m) return null;
  return (+m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number("0." + m[4]);
}

export function readSubtitles(text) {
  const cues = [];
  for (const block of text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n[ \t]*\n/)) {
    const lines = block.split("\n");
    const signal = lines.findIndex((line) => line.includes("-->"));
    if (signal < 0) continue;
    const m = /^\s*(\S+)\s+-->\s+(\S+)/.exec(lines[signal]);
    if (!m) continue;
    const start = subtitleTime(m[1]), end = subtitleTime(m[2]);
    const words = lines.slice(signal + 1).join(" ").replace(/<[^>]*>/g, "").replace(/&(amp|lt|gt|quot|apos|nbsp);/g,
      (_, name) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " })[name]).trim();
    if (start !== null && end !== null && end > start && words) cues.push({ start, end, text: words.slice(0, 600) });
  }
  return cues.sort((a, b) => a.start - b.start);
}


function once(target, event, action) {
  return new Promise((resolve, reject) => {
    const clean = () => {
      clearTimeout(timer);
      target.removeEventListener(event, done);
      target.removeEventListener("error", failed);
    };
    const done = () => { clean(); resolve(); };
    const failed = () => { clean(); reject(new Error("This render could not be decoded. Try an H.264 MP4 or WebM file.")); };
    const timer = setTimeout(failed, 7500);
    target.addEventListener(event, done, { once: true });
    target.addEventListener("error", failed, { once: true });
    action();
  });
}

export async function scanOpening(source, maxSeconds = 15) {
  const movie = document.createElement("video");
  movie.muted = true;
  movie.preload = "auto";
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 36;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Frame scanning is unavailable in this browser.");
  const cuts = [];
  try {
    await once(movie, "loadeddata", () => { movie.src = source; });
    if (!Number.isFinite(movie.duration) || movie.duration <= 0) throw new Error("This render has no readable duration.");
    const end = Math.min(Math.max(0, movie.duration - 0.04), maxSeconds);
    let previous, last = -2;
    const deltas = [];
    for (let i = 0; i <= Math.floor(end * 4); i++) {
      const now = i / 4;
      if (i) await once(movie, "seeked", () => { movie.currentTime = now; });
      ctx.drawImage(movie, 0, 0, canvas.width, canvas.height);
      const frame = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      if (previous) {
        let sum = 0;
        for (let p = 0; p < frame.length; p += 4) {
          sum += Math.abs(frame[p] - previous[p]) + Math.abs(frame[p + 1] - previous[p + 1]) + Math.abs(frame[p + 2] - previous[p + 2]);
        }
        const delta = sum / ((frame.length / 4) * 3 * 255);
        const baseline = deltas.slice(-8).sort((a, b) => a - b);
        const median = baseline[Math.floor(baseline.length / 2)] || 0;
        if (delta > Math.max(0.115, median * 3.6 + 0.035) && now - last >= 0.5) {
          cuts.push(now);
          last = now;
        }
        deltas.push(delta);
      }
      previous = frame;
    }
    return { duration: movie.duration, cuts };
  } finally {
    movie.removeAttribute("src");
    movie.load();
  }
}
