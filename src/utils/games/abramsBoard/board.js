// Draws the whole board and renders the pictures the game sends.
const { createCanvas } = require('@napi-rs/canvas');
const { seeded, halftone, grain, grainAndVignette, jpeg } = require('../../art');
const { HEROES } = require('../../heroes');
const {
  H, MARKER, STRING, TYPED, TYPE_INK, W, aged, corkTexture, fit, folder, loadIcons, noShadow, photo, pin,
  place, polaroidFrame, shadow, tape,
} = require('./paper');
const { drawClutter, loadBoardArt } = require('./clutter');

// One board at (ox, oy). board: { left: suspect names still in, caseNo, clues: [[question, yes]], solved (the culprit,
// caught), culprit (the culprit, not caught), accused (a wrong pick), side (a duel's second board: 1) }.
async function drawBoard(g, ox, oy, board) {
  const art = await loadIcons();
  g.save();
  g.translate(ox, oy);
  g.drawImage(corkTexture(), 0, 0);
  const rnd = seeded(board.caseNo);
  const left = new Set(board.left);
  const ins = HEROES.map((h) => h.name).filter((n) => left.has(n));
  let outs = HEROES.map((h) => h.name).filter((n) => !left.has(n));
  const culprit = board.solved || board.culprit;
  // once it's over only the culprit (and a wrong pick) stay up; everyone else is filed under Cleared
  let show = ins;
  if (culprit) {
    show = board.accused && board.accused !== culprit ? [board.accused, culprit] : [culprit];
    outs = HEROES.map((h) => h.name).filter((n) => !show.includes(n));
  }

  // where everything goes, so the clutter can keep clear of it
  const caseBox = { x: 30, y: 26, w: 262, h: 92 };
  const whoBox = { x: W - 154, y: 26, w: 92, h: 110 };
  const folderH = outs.length ? 32 : 0;
  const two = outs.length > 20;
  const fy = H - 28 - folderH;
  const clearedBox = { x: 30, y: fy - (two ? 52 : 38), w: W - 60, h: folderH + (two ? 52 : 38) };
  const top = culprit ? 112 : 116;
  // a crowded board keeps a column on the right clear for the clutter
  const side = !culprit && board.clues?.length && show.length > 8 ? 108 : 0;
  const box = { x: 36, y: top, w: W - 72 - side, h: H - top - 26 - (outs.length ? folderH + 46 : 0) };
  const tiles = place(show, box, 1.22, show.length > 22 ? 5 : culprit ? 70 : 14, 120);
  // fixed boxes only (the same on every question), so clutter never moves; the Cleared folder is always reserved
  const reserved = { x: 30, y: H - 28 - 32 - 52, w: W - 60, h: 32 + 52 };
  drawClutter(g, board.caseNo + (board.side ?? 0) * 7919, board.clues ?? [], [caseBox, whoBox, reserved], await loadBoardArt());

  // the case folder
  g.save();
  g.translate(34, 44);
  g.rotate(-0.025);
  folder(g, 0, 0, 252, 70, { tab: { x: 10, w: 132, text: `CASE No. ${board.caseNo}` }, seed: 3 });
  g.fillStyle = TYPE_INK;
  g.textAlign = 'left';
  g.font = `15px ${TYPED}`;
  g.fillText('HOMICIDE  -  DET. ABRAMS', 12, 30);
  g.font = `14px ${TYPED}`;
  g.fillText(!culprit ? `SUSPECTS: ${ins.length} OF ${HEROES.length}` : board.solved ? 'STATUS: CLOSED' : 'STATUS: UNSOLVED', 12, 52);
  g.restore();
  pin(g, 270, 56, '#2a6fd6');

  // the WHO? card the strings run to, while the case is open
  const hub = [W - 108, 32];
  if (!culprit) {
    g.save();
    g.translate(W - 150, 30);
    g.rotate(0.05);
    polaroidFrame(g, 80, 98);
    g.fillStyle = '#1b1a20';
    g.fillRect(5, 5, 70, 70);
    g.fillStyle = '#3a3742';
    g.beginPath();
    g.arc(40, 34, 15, 0, 7);
    g.fill();
    g.beginPath();
    g.ellipse(40, 75, 28, 22, 0, Math.PI, 0);
    g.fill();
    aged(g, 5, 5, 70, 70);
    g.fillStyle = '#f4efe4';
    g.font = `30px ${MARKER}`;
    g.textAlign = 'center';
    g.fillText('?', 40, 50);
    g.fillStyle = '#2b1d12';
    g.font = `13px ${MARKER}`;
    g.fillText('WHO?', 40, 92);
    g.restore();
  }

  // the suspects
  for (const t of tiles) photo(g, art[t.name], { ...t, leak: rnd() < 0.25 ? rnd() : 0 }, (rnd() - 0.5) * 0.12);
  if (!culprit && ins.length <= 12) {
    g.save();
    g.strokeStyle = STRING;
    g.lineWidth = 2;
    Object.assign(g, { shadowColor: 'rgba(0,0,0,.4)', shadowOffsetY: 2, shadowBlur: 2 });
    for (const t of tiles) {
      const p = [t.x + t.s / 2, t.y + 4];
      g.beginPath();
      g.moveTo(...p);
      g.quadraticCurveTo((p[0] + hub[0]) / 2, Math.max(p[1], hub[1]) + 30, ...hub);
      g.stroke();
    }
    g.restore();
  }
  for (const t of tiles) pin(g, t.x + t.s / 2, t.y + 4);
  if (!culprit) pin(g, ...hub);
  if (culprit) {
    const label = (t, text, angle) => tape(g, t.x + t.s / 2, t.y + t.s * 1.22 + 6, text, angle);
    if (tiles.length === 2) {
      const [a, b] = tiles;
      g.save();
      g.strokeStyle = STRING;
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(a.x + a.s / 2, a.y + 4);
      g.quadraticCurveTo((a.x + b.x + b.s) / 2, a.y - 30, b.x + b.s / 2, b.y + 4);
      g.stroke();
      g.restore();
      pin(g, a.x + a.s / 2, a.y + 4);
      pin(g, b.x + b.s / 2, b.y + 4);
      label(a, 'YOUR PICK', 0.04);
      label(b, 'THE CULPRIT', -0.05);
    } else label(tiles[0], board.solved ? 'CAUGHT' : 'THE CULPRIT', -0.05);
  }

  // the Cleared folder: the ruled-out suspects' photos tucked into it, in grey
  if (outs.length) {
    const fx = 30;
    const fw = W - 60;
    folder(g, fx, fy - (two ? 44 : 30), fw, folderH + (two ? 44 : 30), { shade: 0.12, seed: 9 });
    const s = 32;
    const rows = two ? [outs.filter((_, i) => i % 2 === 0), outs.filter((_, i) => i % 2)] : [outs];
    rows.forEach((row, r) => {
      const step = Math.min(s + 6, (fw - 170 - s) / Math.max(1, row.length - 1));
      row.forEach((n, i) => {
        const x = fx + 150 + (r ? step / 2 : 0) + i * step;
        const y = fy - (two ? (r ? 24 : 42) : 26);
        g.save();
        g.translate(x + s / 2, y + s / 2);
        g.rotate((rnd() - 0.5) * 0.25);
        g.translate(-s / 2, -s / 2);
        shadow(g, 3, 0);
        g.fillStyle = '#ece6d8';
        g.fillRect(-2, -2, s + 4, s + 4);
        noShadow(g);
        g.filter = 'grayscale(1) brightness(.9)';
        if (art[n]) g.drawImage(art[n], 0, 0, s, s);
        g.filter = 'none';
        g.restore();
      });
    });
    folder(g, fx, fy, fw, folderH, { seed: 11 });
    g.save();
    g.translate(fx + 12, fy - (two ? 36 : 24));
    g.rotate(-0.03);
    shadow(g, 3, 0);
    g.fillStyle = '#f6f1e3';
    g.fillRect(0, 0, 124, 40);
    noShadow(g);
    g.fillStyle = TYPE_INK;
    g.textAlign = 'center';
    g.font = `16px ${TYPED}`;
    g.fillText('CLEARED', 62, 18);
    g.font = `13px ${TYPED}`;
    g.fillText(`${outs.length} SUSPECT${outs.length === 1 ? '' : 'S'}`, 62, 34);
    g.restore();
  }
  finish(g);
  g.restore();
}
// Deadlock's look over the whole board: comic halftone shade in the corners, a teal cast in the shadows,
// then the film grain and vignette every game picture ends with.
let grainTexture;
function finish(g) {
  // the corners only
  halftone(g, 0, 0, W, H, 6, (u, v) => Math.max(0, Math.hypot(u - 0.5, v - 0.5) * 1.6 - 0.74), 'rgba(12,8,4,.35)');
  g.save();
  g.globalCompositeOperation = 'soft-light';
  g.fillStyle = 'rgba(40,96,100,.35)';
  g.fillRect(0, 0, W, H);
  g.restore();
  grainTexture ??= grain(W, H, 11, 50);
  grainAndVignette(g, W, H, grainTexture, { grainAlpha: 0.45, inner: 200, outer: 420, dark: 0.45 });
}
// One case board, a PNG buffer.
async function renderBoard(board) {
  const c = createCanvas(W, H);
  await drawBoard(c.getContext('2d'), 0, 0, board);
  return jpeg(c);
}
// A duel: two boards side by side, each under its detective's name. boards: [{ detective,...board }, two of them].
async function renderDuel(boards) {
  const TOP = 40;
  const c = createCanvas(W * 2 + 20, H + TOP);
  const g = c.getContext('2d');
  g.fillStyle = '#1e1a16';
  g.fillRect(0, 0, c.width, c.height);
  for (const [i, b] of boards.entries()) {
    const ox = i * (W + 20);
    g.fillStyle = '#f3e9dc';
    g.textAlign = 'center';
    const label = `${b.detective.toUpperCase()}'S CASE`;
    fit(g, label, 'Radiance', 24, W - 40, 12);
    g.fillText(label, ox + W / 2, 29);
    await drawBoard(g, ox, TOP, { ...b, side: i }); // side: each detective's board gets its own clutter
  }
  return jpeg(c);
}

module.exports = { renderBoard, renderDuel };
