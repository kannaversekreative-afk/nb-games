import { findTeam } from '../../config/teams.js';
import { overall } from '../../players/ratings.js';

/** Small HTML helpers shared by the hub screens. */

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export const money = (m) => (m == null ? '—' : m >= 1 ? `$${m.toFixed(1)}M` : `$${Math.round(m * 1000)}K`);
export const pct = (v) => (Number.isFinite(v) ? (v * 100).toFixed(1) : '—');
export const one = (v) => (Number.isFinite(v) ? v.toFixed(1) : '—');
export const per = (s, k) => (s?.gp ? s[k] / s.gp : 0);
export const reb = (s) => (s ? s.oreb + s.dreb : 0);
export const height = (inches) => `${Math.floor(inches / 12)}'${inches % 12}"`;

export function ovrClass(ovr) {
  if (ovr >= 88) return 'ovr-elite';
  if (ovr >= 80) return 'ovr-star';
  if (ovr >= 72) return 'ovr-good';
  if (ovr >= 64) return 'ovr-avg';
  return 'ovr-low';
}

export const ovrBadge = (p) => {
  const o = overall(p);
  return `<span class="ovr ${ovrClass(o)}">${o}</span>`;
};

export const playerLink = (p) => (p ? `<button class="link" data-act="player" data-id="${p.id}">${esc(p.first)} ${esc(p.last)}</button>` : '—');

export function teamChip(id, { full = false } = {}) {
  const t = findTeam(id);
  return `<span class="chip" style="--team:${t.colors.primary}"><i></i>${esc(full ? `${t.city} ${t.name}` : t.abbr)}</span>`;
}

export const teamLink = (id, opts) => `<button class="link" data-act="team" data-id="${id}">${teamChip(id, opts)}</button>`;

export function table(head, rows, { cls = '' } = {}) {
  return `<div class="table-wrap"><table class="grid ${cls}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${head.length}" class="empty">Nothing here yet.</td></tr>`}</tbody></table></div>`;
}

export function bar(value, max = 99) {
  return `<span class="bar ${ovrClass(value)}"><i style="width:${Math.max(4, (value / max) * 100)}%"></i><b>${value}</b></span>`;
}

export const button = (label, act, { data = {}, cls = '', disabled = false } = {}) =>
  `<button class="btn ${cls}" data-act="${act}" ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')} ${disabled ? 'disabled' : ''}>${label}</button>`;

export const panel = (title, body, extra = '') => `<section class="panel"><header><h3>${title}</h3>${extra}</header>${body}</section>`;
