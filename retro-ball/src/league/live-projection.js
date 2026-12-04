/**
 * Live games use short quarters, so they have fewer possessions than a
 * 48-minute game. To keep season stats comparable with simulated games, a
 * live box score is projected to a full game's possessions (~99 per team
 * in 2024-25): attempts and counting stats scale, shooting percentages and
 * the winner stay exactly as played.
 */
const NBA_POSSESSIONS = 99.4;
const COUNTING = ['oreb', 'dreb', 'ast', 'stl', 'blk', 'to'];

export function projectLiveBox(box, possessionsPerTeam) {
  const f = Math.max(1, Math.min(5, NBA_POSSESSIONS / Math.max(1, possessionsPerTeam)));
  const sides = box.map((side) => {
    const players = side.players.map(({ id, line }) => ({ id, line: projectLine(line, f) }));
    return { ...side, factor: f, actualScore: side.score, score: Math.round(side.score * f), players };
  });
  // Make player points add up to the projected score (free throws absorb the rounding).
  for (const side of sides) {
    let residual = side.score - side.players.reduce((s, p) => s + p.line.pts, 0);
    const byPoints = side.players.filter((p) => p.line.gp).sort((a, b) => b.line.pts - a.line.pts);
    for (let i = 0; residual !== 0 && byPoints.length && i < 200; i++) {
      const p = byPoints[i % byPoints.length].line;
      if (residual > 0) {
        p.ftm++;
        p.fta = Math.max(p.fta, p.ftm);
        p.pts++;
        residual--;
      } else if (p.ftm > 0) {
        p.ftm--;
        p.pts--;
        residual++;
      }
    }
    // Nothing left to trim: the box is the truth, so the score follows it.
    side.score = side.players.reduce((sum, p) => sum + p.line.pts, 0);
  }
  // Projection must never change who won the game that was actually played.
  const [h, a] = sides;
  const winner = h.actualScore > a.actualScore ? h : a.actualScore > h.actualScore ? a : null;
  const loser = winner === h ? a : h;
  if (winner) {
    const top = winner.players.filter((p) => p.line.gp).sort((x, y) => y.line.pts - x.line.pts)[0];
    while (top && winner.score <= loser.score) {
      top.line.ftm++;
      top.line.fta = Math.max(top.line.fta, top.line.ftm);
      top.line.pts++;
      winner.score++;
    }
  }
  return sides;
}

function projectLine(line, f) {
  const l = { ...line };
  const scale = (attempts, made) => {
    const a = Math.round(attempts * f);
    const m = attempts > 0 ? Math.round(a * (made / attempts)) : 0;
    return [a, Math.min(a, m)];
  };
  [l.fga, l.fgm] = scale(line.fga, line.fgm);
  [l.tpa, l.tpm] = scale(line.tpa, line.tpm);
  l.tpa = Math.min(l.tpa, l.fga);
  l.tpm = Math.min(l.tpm, l.tpa, l.fgm);
  [l.fta, l.ftm] = scale(line.fta, line.ftm);
  for (const k of COUNTING) l[k] = Math.round(line[k] * f);
  l.pf = Math.min(6, Math.round(line.pf * f));
  l.pm = Math.round(line.pm * f);
  l.pts = 2 * (l.fgm - l.tpm) + 3 * l.tpm + l.ftm;
  return l;
}
