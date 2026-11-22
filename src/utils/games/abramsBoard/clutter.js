// The clutter on the board: one sticky note per clue, and one random item per question asked.
const path = require('node:path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { ASSETS, seeded } = require('../../art');
const { QUESTIONS } = require('../abramsCase');
const {
  H, MARKER, PEN, TYPED, W, aged, crinkle, fit, noShadow, pin, polaroidFrame, shadow,
} = require('./paper');

// ---- the clutter: one sticky note per clue, and one random item per question asked
// ------------------------------------
// Each draws itself in a box of its own size at (0, 0), already rotated and placed by drawClutter.

// the pastel cream / white / lavender of his tape-and-paper reference
const NOTE_COLORS = ['#f4ebd2', '#f1f1ef', '#e7e1ef', '#f3e9c9', '#efe6dc'];
const TAPE_COLORS = ['#9fb88f', '#d99a94', '#8fb8d0', '#c8a8d4', '#d9c27a']; // washi-tape pastels
// A strip of translucent tape centred on (x, y), turned by `angle`; `torn` ends are jagged, otherwise cut straight.
function noteTape(g, x, y, { color, angle, w, h, torn }) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  shadow(g, 2, 1);
  g.fillStyle = color;
  g.globalAlpha = 0.8;
  g.beginPath();
  g.moveTo(-w / 2, -h / 2);
  g.lineTo(w / 2, -h / 2);
  for (let i = 0; i <= 4; i++) g.lineTo(w / 2 - (torn && i % 2 ? 2.5 : 0), -h / 2 + (h * i) / 4);
  g.lineTo(-w / 2, h / 2);
  for (let i = 4; i >= 0; i--) g.lineTo(-w / 2 + (torn && i % 2 ? 2.5 : 0), -h / 2 + (h * i) / 4);
  g.closePath();
  g.fill();
  noShadow(g);
  g.fillStyle = 'rgba(255,255,255,.25)';
  g.fillRect(-w / 2 + 3, -h / 2, w - 6, h * 0.35);
  g.restore();
}
// Every note differs, like some flat, some with a hard folded-up bottom corner, some with a soft curled one,
// some with the bottom edge lifting a little; the tape across the top middle, over a corner, or off to one side, in any
// pastel, torn or cut straight, at its own angle.
const FOLDS = ['flat', 'hard', 'soft', 'lift'];
function stickyNote([q, yes], rnd) {
  const color = NOTE_COLORS[Math.floor(rnd() * NOTE_COLORS.length)];
  const fold = FOLDS[Math.floor(rnd() * FOLDS.length)];
  const right = rnd() < 0.5; // which side the fold / lift is on
  const size = 13 + rnd() * 9;
  const tape = {
    color: TAPE_COLORS[Math.floor(rnd() * TAPE_COLORS.length)],
    w: 28 + rnd() * 12,
    h: 11 + rnd() * 3,
    torn: rnd() < 0.5,
    ...[
      { x: 37, y: 3, angle: (rnd() - 0.5) * 0.3 }, // across the top middle
      { x: 37 + (rnd() - 0.5) * 30, y: 3, angle: (rnd() - 0.5) * 0.5 }, // off to one side
      { x: 8, y: 6, angle: -0.75 }, // diagonal over the top left
      { x: 66, y: 6, angle: 0.75 }, // diagonal over the top right
    ][Math.floor(rnd() * 4)],
  };
  return {
    w: 74, h: 66,
    draw(g, seed) {
      const W = 74;
      const H = 66;
      const cx = right ? W : 0;
      const ix = right ? -1 : 1;
      const h = [cx + ix * size, H]; // where the fold meets the bottom edge
      const v = [cx, H - size]; // and the side edge
      const soft = fold === 'soft';
      // the sheet's outline: a hard fold cuts the corner straight, a soft one along a curve (the bend), a
      // lift bows the bottom edge up
      const outline = () => {
        g.beginPath();
        if (fold === 'lift') {
          // the lower part of the sheet bends toward you. The far side curves in, the bottom edge sags
          // up in the middle and the near bottom corner flares out to a point, its side edge bowing a little (drawn
          // for the left, mirrored for the right)
          g.save();
          if (right) { g.translate(W, 0); g.scale(-1, 1); }
          g.moveTo(0, 0);
          g.lineTo(W, 0);
          g.lineTo(W, H * 0.55);
          g.quadraticCurveTo(W + 1, H * 0.88, W - 4, H);
          g.quadraticCurveTo(W * 0.5, H - 8, -3, H + 1);
          g.quadraticCurveTo(1.5, H * 0.7, 0, H * 0.3);
          g.restore();
          g.closePath();
          return;
        }
        g.moveTo(0, 0);
        g.lineTo(W, 0);
        if (fold === 'flat') {
          g.lineTo(W, H);
          g.lineTo(0, H);
        } else {
          const cut = (a, b) => (soft ? g.quadraticCurveTo(cx + ix * size * 0.3, H - size * 0.3, ...b) : g.lineTo(...b));
          if (right) {
            g.lineTo(...v);
            cut(v, h);
            g.lineTo(0, H);
          } else {
            g.lineTo(W, H);
            g.lineTo(...h);
            cut(h, v);
          }
        }
        g.closePath();
      };
      shadow(g, fold === 'lift' ? 6 : 4, fold === 'lift' ? 3 : 2);
      g.fillStyle = color;
      outline();
      g.fill();
      noShadow(g);
      g.save();
      outline();
      g.clip();
      // clean flat paper: only a soft light-to-dark wash, no creases
      const wash = g.createLinearGradient(0, 0, W * 0.4, H);
      wash.addColorStop(0, 'rgba(255,250,225,.22)');
      wash.addColorStop(1, 'rgba(70,60,50,.07)');
      g.fillStyle = wash;
      g.fillRect(0, 0, W, H);
      if (fold === 'hard' || soft) {
        // the paper bends up toward the fold: a shadow into the sheet (wider and fainter when soft)
        const sh = g.createLinearGradient(cx, H, cx + ix * size * (soft ? 3.4 : 2.2), H - size * (soft ? 3.4 : 2.2));
        sh.addColorStop(0, `rgba(60,50,40,${soft ? 0.16 : 0.26})`);
        sh.addColorStop(1, 'rgba(60,50,40,0)');
        g.fillStyle = sh;
        g.fillRect(0, 0, W, H);
      } else if (fold === 'lift') {
        // the bottom edge lifts: it catches the light, with the paper darkening just above it
        const lift = g.createLinearGradient(0, H - 16, 0, H);
        lift.addColorStop(0, 'rgba(60,50,40,0)');
        lift.addColorStop(0.55, 'rgba(60,50,40,.12)');
        lift.addColorStop(1, 'rgba(255,255,250,.35)');
        g.fillStyle = lift;
        g.fillRect(0, H - 16, W, 16);
      }
      g.restore();
      g.fillStyle = 'rgba(0,0,0,.07)';
      g.fillRect(0, 0, 74, 12);
      g.fillStyle = PEN;
      g.textAlign = 'center';
      fit(g, QUESTIONS[q].note, MARKER, 13, 66);
      g.fillText(QUESTIONS[q].note, 37, 30);
      g.font = `19px ${MARKER}`;
      g.fillStyle = PEN;
      g.fillText(yes ? 'YES' : 'NO', 37, 54);
      g.strokeStyle = g.fillStyle;
      g.lineWidth = 2;
      const tw = g.measureText(yes ? 'YES' : 'NO').width;
      g.beginPath();
      g.moveTo(37 - tw / 2 - 2, 58);
      g.lineTo(37 + tw / 2 + 4, 57);
      g.stroke();
      if (fold === 'hard' || soft) {
        // the folded-over flap: the back of the sheet, white fading into the paper, with its own shadow
        shadow(g, soft ? 6 : 4, soft ? 3 : 2);
        const back = g.createLinearGradient(cx + ix * size, H, cx, H - size);
        back.addColorStop(0, '#ffffff');
        back.addColorStop(1, color);
        g.fillStyle = back;
        g.beginPath();
        g.moveTo(...h);
        if (soft) {
          g.quadraticCurveTo(cx + ix * size * 0.3, H - size * 0.3, ...v); // the bend is round...
        } else g.lineTo(...v);
        g.lineTo(cx + ix * size, H - size); //... the folded tip stays pointed
        g.closePath();
        g.fill();
        noShadow(g);
      }
      // (the flap goes on after the writing, so a fold covers any words under it)
      noteTape(g, tape.x, tape.y, tape); // held up by tape, not a pin
    },
  };
}
// Deadlock pictures for the clutter (assets/abrams/board, from deadlock.wiki), loaded once.
const SCENES = [['subway.jpg', 'THE SUBWAY'], ['stronghold.jpg', 'THE STRONGHOLD'], ['archmother_base.jpg', 'SAPPHIRE BASE'], ['warehouse.jpg', 'FAIRFAX WAREHOUSE'], ['window.jpg', 'ACROSS THE STREET']];
let boardArt;
async function loadBoardArt() {
  if (boardArt) return boardArt;
  const dir = path.join(ASSETS, 'abrams', 'board');
  const load = (f) => loadImage(path.join(dir, f)).catch(() => null);
  boardArt = { scenes: [], map: await load('map.png'), logo: await load('fairfax_logo.png') };
  for (const [file, caption] of SCENES) boardArt.scenes.push({ image: await load(file), caption });
  return boardArt;
}
// A picture as newsprint: dark halftone dots, w x h.
function newsprint(image, w, h) {
  const src = createCanvas(w, h);
  const s = src.getContext('2d');
  s.filter = 'grayscale(1) contrast(1.2)';
  const k = Math.max(w / image.width, h / image.height);
  s.drawImage(image, (w - image.width * k) / 2, (h - image.height * k) / 2, image.width * k, image.height * k);
  const px = s.getImageData(0, 0, w, h).data;
  const c = createCanvas(w, h);
  const g = c.getContext('2d');
  g.fillStyle = '#25231f';
  const step = 2.4;
  for (let y = 0, row = 0; y < h; y += step, row++) {
    for (let x = row % 2 ? step / 2 : 0; x < w; x += step) {
      const r = (1 - px[(Math.floor(y) * w + Math.floor(x)) * 4] / 255) * step * 0.62;
      if (r > 0.15) {
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.fill();
      }
    }
  }
  return c;
}
// One inked fingerprint, w x h: ridges that whorl or loop round a core and flatten into arches at the base, the ink
// broken up and fading at the edge of the fingertip.
function fingerprint(w, h, rnd) {
  const S = 3; // drawn at three times the size, then scaled down
  const c = createCanvas(w * S, h * S);
  const g = c.getContext('2d');
  const img = g.createImageData(w * S, h * S);
  const cx = 0.5 + (rnd() - 0.5) * 0.16;
  const cy = 0.4 + (rnd() - 0.5) * 0.1;
  const tilt = rnd() * 6.3;
  const loop = 0.15 + rnd() * 0.35; // how far the ridges bend to one side (a loop) rather than circle round (a whorl)
  const period = 0.06 + rnd() * 0.01;
  const phase = Array.from({ length: 4 }, () => rnd() * 6.3);
  for (let y = 0; y < h * S; y++) {
    for (let x = 0; x < w * S; x++) {
      const u = x / (w * S);
      const v = y / (h * S);
      const ex = (u - 0.5) / 0.47;
      const ey = (v - 0.53) / 0.48;
      const edge = ex * ex + ey * ey;
      if (edge > 1) continue;
      const dx = u - cx;
      const dy = (v - cy) * 0.85;
      const a = Math.atan2(dy, dx);
      const whorl = Math.hypot(dx, dy) * (1 + loop * Math.cos(a - tilt)) + 0.01 * Math.sin(a * 3 + phase[0]);
      const arch = (v - cy) * 0.9 + 0.4 * dx * dx + 0.008 * Math.sin(u * 18 + phase[1]);
      const t = Math.min(1, Math.max(0, (v - cy - 0.1) / 0.28));
      const f = whorl * (1 - t) + (arch + 0.1) * t;
      const ridge = 0.5 + 0.5 * Math.cos((2 * Math.PI * f) / period);
      const breaks = 0.5 + 0.5 * Math.sin(x * 0.55 + phase[2]) * Math.sin(y * 0.43 + phase[3]) * Math.sin((x - y) * 0.19);
      const ink = Math.min(1, Math.max(0, (ridge - 0.42) * 3.2)) * (1 - edge ** 4) * (0.45 + 0.55 * breaks) * (0.75 + rnd() * 0.25);
      const i = (y * w * S + x) * 4;
      img.data[i] = 26;
      img.data[i + 1] = 28;
      img.data[i + 2] = 40;
      img.data[i + 3] = Math.round(ink * 240);
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}
const HEADLINES = ['BODY FOUND IN THE SUBWAY', 'WITNESS SAW NOTHING', 'SOULS VAULT ROBBED', 'CULT ACTIVITY ON THE RISE', 'SHRINE VANDALIZED', 'BLACKOUT IN THE CITY', 'NO SUSPECTS, SAYS PRECINCT', 'PATRONS STIR AGAIN'];
const NOTES = [['ALIBI?', 'check it'], ['MOTIVE?', '???'], ['WHERE WAS', 'SHE AT 2AM?'], ['CALL BACK', '555-0142'], ['WHO PAID', 'THE BRIBE?'], ['TRUST', 'NOBODY']];
const paper = (g, w, h, color, seed, blur = 4) => {
  shadow(g, blur, 2);
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  noShadow(g);
  crinkle(g, w, h, seed);
};
// Each takes (rnd, the board art) and returns { w, h, draw(g), pin }: drawn in its own w x h box at (0, 0),
// pinned at `pin`.
const ITEMS = [
  // a newspaper clipping with a halftone photo of a Deadlock scene
  (rnd, art) => {
    const headline = HEADLINES[Math.floor(rnd() * HEADLINES.length)];
    const scene = art.scenes[Math.floor(rnd() * art.scenes.length)];
    const edge = Array.from({ length: 32 }, () => rnd() * 3);
    return {
      w: 124, h: 92,
      draw(g, seed) {
        shadow(g, 4, 2);
        g.fillStyle = '#e2ddcf';
        g.beginPath();
        g.moveTo(0, edge[0]);
        for (let i = 0; i <= 15; i++) g.lineTo((124 * i) / 15, edge[i]);
        for (let i = 0; i <= 15; i++) g.lineTo(124 - (124 * i) / 15, 92 - edge[16 + i]);
        g.closePath();
        g.fill();
        noShadow(g);
        g.fillStyle = '#222';
        g.textAlign = 'left';
        g.font = `8px ${TYPED}`;
        g.fillText('THE CITY HERALD', 6, 13);
        g.fillRect(6, 16, 112, 1);
        fit(g, headline, 'Radiance', 12, 112);
        g.fillText(headline, 6, 30);
        if (scene.image) g.drawImage(newsprint(scene.image, 58, 44), 6, 36);
        g.fillStyle = 'rgba(40,40,40,.45)';
        for (let y = 38; y < 86; y += 5) g.fillRect(70, y, y > 80 ? 30 : 48, 2);
      },
      pin: [62, 7],
    };
  },
  // a torn-off piece of the city minimap with a pin in it
  (rnd, art) => {
    const sx = 30 + rnd() * 90;
    const sy = 30 + rnd() * 90;
    const edge = Array.from({ length: 20 }, () => rnd() * 4);
    const spot = [24 + rnd() * 50, 22 + rnd() * 40];
    return {
      w: 96, h: 82,
      draw(g, seed) {
        shadow(g, 4, 2);
        g.fillStyle = '#ece5d0';
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(96, 0);
        for (let i = 0; i <= 10; i++) g.lineTo(96 - edge[i], (82 * i) / 10);
        for (let i = 0; i <= 9; i++) g.lineTo(96 - (96 * i) / 9, 82 - edge[10 + i]);
        g.closePath();
        g.fill();
        noShadow(g);
        if (art.map) {
          g.save();
          g.clip();
          g.drawImage(art.map, sx, sy, 100, 86, 3, 3, 90, 77);
          crinkle(g, 96, 82, seed, 1.3);
          g.restore();
        }
      },
      pin: spot,
    };
  },
  // a diner receipt
  () => ({
    w: 46, h: 92,
    draw(g, seed) {
      paper(g, 46, 92, '#faf8f2', seed, 3);
      g.fillStyle = '#555';
      g.textAlign = 'center';
      g.font = `7px ${TYPED}`;
      g.fillText("SAL'S DINER", 23, 14);
      g.textAlign = 'left';
      [['COFFEE', '.50'], ['PIE', '.75'], ['COFFEE', '.50'], ['TIP', '.25']].forEach(([a, b], i) => {
        g.fillText(a, 4, 30 + i * 11);
        g.fillText(b, 32, 30 + i * 11);
      });
      g.fillText('2:14 AM', 4, 84);
    },
    pin: [23, 6],
  }),
  // a fingerprint card: two inked prints in ruled boxes
  (rnd) => {
    const prints = [fingerprint(34, 44, rnd), fingerprint(34, 44, rnd)];
    return {
      w: 100, h: 74,
      draw(g, seed) {
        paper(g, 100, 74, '#f6f2e6', seed);
        g.fillStyle = '#3a3a3a';
        g.textAlign = 'left';
        g.font = `7px ${TYPED}`;
        g.fillText('LATENT PRINTS', 6, 10);
        g.strokeStyle = 'rgba(40,40,60,.55)';
        g.lineWidth = 1.3;
        ['R. THUMB', 'R. INDEX'].forEach((label, i) => {
          const x = 6 + i * 46;
          g.strokeRect(x, 14, 42, 54);
          g.drawImage(prints[i], x + 4, 15, 34, 44);
          g.fillText(label, x + 3, 66);
        });
      },
      pin: [88, 6],
    };
  },
  // an index card in pen
  (rnd) => {
    const [a, b] = NOTES[Math.floor(rnd() * NOTES.length)];
    return {
      w: 92, h: 56,
      draw(g, seed) {
        paper(g, 92, 56, '#fbf8ef', seed);
        g.strokeStyle = '#e04b4b';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(0, 14);
        g.lineTo(92, 14);
        g.stroke();
        g.strokeStyle = '#9cc3e6';
        for (const y of [28, 42]) {
          g.beginPath();
          g.moveTo(0, y);
          g.lineTo(92, y);
          g.stroke();
        }
        g.fillStyle = PEN;
        g.textAlign = 'center';
        fit(g, a, MARKER, 14, 84);
        g.fillText(a, 46, 26);
        fit(g, b, MARKER, 13, 84);
        g.fillText(b, 46, 44);
      },
      pin: [46, 6],
    };
  },
  // a photo of a Deadlock scene
  (rnd, art) => {
    const scene = art.scenes[Math.floor(rnd() * art.scenes.length)];
    return {
      w: 84, h: 82,
      draw(g, seed) {
        polaroidFrame(g, 84, 82);
        if (scene.image) {
          const k = Math.max(76 / scene.image.width, 58 / scene.image.height);
          g.save();
          g.beginPath();
          g.rect(4, 4, 76, 58);
          g.clip();
          g.drawImage(scene.image, 42 - (scene.image.width * k) / 2, 33 - (scene.image.height * k) / 2, scene.image.width * k, scene.image.height * k);
          g.restore();
          aged(g, 4, 4, 76, 58, seed % 3 === 0 ? (seed % 2) + 0.4 : 0);
        }
        g.fillStyle = '#2b1d12';
        g.textAlign = 'center';
        fit(g, scene.caption, MARKER, 10, 76);
        g.fillText(scene.caption, 42, 76);
      },
      pin: [42, 4],
    };
  },
  // a Fairfax shipping manifest, one line highlighted
  (rnd, art) => {
    const lines = Array.from({ length: 7 }, () => 30 + rnd() * 32);
    return {
      w: 78, h: 96,
      draw(g, seed) {
        paper(g, 78, 96, '#f1ece0', seed);
        if (art.logo) g.drawImage(art.logo, 17, 6, 44, 24);
        g.fillStyle = '#333';
        g.textAlign = 'center';
        g.font = `7px ${TYPED}`;
        g.fillText('SHIPPING MANIFEST', 39, 40);
        g.fillStyle = 'rgba(232,200,40,.45)';
        g.fillRect(6, 58, 64, 6);
        g.fillStyle = 'rgba(40,40,40,.4)';
        lines.forEach((w, i) => g.fillRect(8, 48 + i * 6, w, 2));
      },
      pin: [39, 5],
    };
  },
  // a coffee ring on the cork (no pin)
  () => ({
    w: 64, h: 64,
    draw(g, seed) {
      g.strokeStyle = 'rgba(55,30,10,.35)';
      g.lineWidth = 5;
      g.beginPath();
      g.arc(32, 32, 26, 0.4, 5.9);
      g.stroke();
      g.lineWidth = 2;
      g.beginPath();
      g.arc(33, 31, 22, 2, 4.5);
      g.stroke();
    },
  }),
];
// seeded() with neighbouring seeds starts almost the same, so the clutter's seeds are mixed first.
const mixed = (n) => seeded(((Math.imul(n, 2654435761) >>> 0) % 2147483646) + 1);
const overlap = (a, b, m = 4) => a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;
const area = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
// The clutter for `clues` (one note per clue, one random item per clue), each in the first spot (of 80 random
// tries) that
// is clear of `taken` (the fixed boxes: folder, WHO? card, Cleared folder) and of the clutter before it; with
// no clear spot,
// the spot that covers the least. Placed oldest first and never looking at the photos (which change every
// question), so a
// piece stays where it was put. Drawn under the photos, so a crowded board hides some of it. Same case: same spots.
function drawClutter(g, caseNo, clues, taken, art) {
  const order = shuffle(ITEMS.map((_, i) => i), mixed(caseNo * 7 + 1));
  const pieces = [];
  clues.forEach((clue, k) => {
    pieces.push(stickyNote(clue, mixed(caseNo * 31 + k * 2 + 1)));
    pieces.push(ITEMS[order[k % order.length]](mixed(caseNo * 31 + k * 2 + 2), art));
  });
  const busy = [...taken];
  const spots = [];
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    const rnd = mixed(caseNo * 131 + i * 17 + 3);
    let best = null;
    for (let t = 0; t < 80; t++) {
      const r = { x: 28 + rnd() * (W - 56 - p.w), y: 28 + rnd() * (H - 56 - p.h), w: p.w, h: p.h };
      const cost = busy.reduce((sum, b) => sum + (overlap(r, b) ? area(r, b) + 1 : 0), 0);
      if (!best || cost < best.cost) best = { ...r, cost, angle: (rnd() - 0.5) * 0.3 };
      if (!cost) break;
    }
    busy.push(best);
    spots[i] = best;
  }
  for (const [i, p] of pieces.entries()) {
    const { x, y, angle } = spots[i];
    g.save();
    g.translate(x + p.w / 2, y + p.h / 2);
    g.rotate(angle);
    g.translate(-p.w / 2, -p.h / 2);
    p.draw(g, (caseNo * 7 + i * 131) % 100000);
    if (p.pin) pin(g, ...p.pin, ['#d62828', '#2a6fd6', '#e8c21c', '#2fa35a'][i % 4]);
    g.restore();
  }
}
// A seeded shuffle (random.js's takes a random-int function; this one a 0..1 one).
function shuffle(list, rnd) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

module.exports = { loadBoardArt, drawClutter };
