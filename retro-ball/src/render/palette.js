/** Shared colours and type for the renderer (team colours come from config/teams.js). */
export const PALETTE = Object.freeze({
  sky: '#05060f',
  surround: '#0d0f1a',
  carpet: '#151827',
  line: '#fbf7ee',
  ballOrange: '#e0662a',
  ballDark: '#8a3512',
  ballSeam: '#2a1206',
  ballHighlight: '#ffc29a',
  rim: '#ff5a1f',
  rimDark: '#a8350d',
  net: '#f4f4f4',
  glass: 'rgba(200, 228, 255, 0.16)',
  glassEdge: '#f2f4f7',
  stanchion: '#1d2030',
  stanchionLight: '#3a3f58',
  pad: '#1c7ed6',
  marker: '#ffd43b',
  meterGreen: '#3ddc84',
  meterGreenGlow: '#9bffc8',
  meterWhite: '#ffffff',
  meterRed: '#ff4d4d',
  outline: 'rgba(8, 6, 14, 0.85)',
  debugHand: '#00e5ff',
  debugBody: '#ff4dd2',
  debugPath: '#ffe066',
});

/** Fonts (Google Fonts with system fallbacks, so it still looks right offline). */
export const FONT = Object.freeze({
  display: "'Barlow Condensed', 'Arial Narrow', 'Roboto Condensed', system-ui, sans-serif",
  ui: "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif",
});

/** Darken (amount < 0) or lighten (amount > 0) a #rrggbb colour. */
export function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.max(0, Math.min(255, Math.round(c + 255 * amount)));
  const r = f((n >> 16) & 255);
  const g = f((n >> 8) & 255);
  const b = f(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** #rrggbb + alpha → rgba() string. */
export function rgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** Perceived brightness 0–1 (picks readable text colours). */
export function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}
