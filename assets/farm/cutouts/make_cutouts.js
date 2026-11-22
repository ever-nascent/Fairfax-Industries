// Cuts the roam finds out of the wiki's in-game screenshots as transparent PNGs,
// by hand-traced outlines.
// The outline points are pixel coordinates in the original files.
// Run: node assets/farm/cutouts/make_cutouts.js
// It downloads the originals from deadlock.wiki and writes the cutouts next to this file.
// The Golden Statue needs no cutout: assets/farm/icons/golden-statue.png is already transparent.
// That file is the owl statue he supplied.
const fs = require('node:fs');
const path = require('node:path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const WIKI_URL = 'https://deadlock.wiki';
const HEADERS = { 'User-Agent': 'FairfaxBot/1.0' };

// pointCount points evenly spaced around a circle, as [x, y] pairs, for tracing a round outline.
// 6.283 stands in for two pi, so the traced outlines stay exactly as they were cut.
function circlePoints(centerX, centerY, radius, pointCount = 20) {
  return Array.from({ length: pointCount }, (_emptySlot, pointIndex) => {
    const angle = (pointIndex / pointCount) * 6.283;
    return [centerX + radius * Math.cos(angle), centerY + radius * Math.sin(angle)];
  });
}

// The box to crop to: around every polygon point, `pad` px wider on each side,
// kept inside the image.
function findCropBox(image, polygons, pad) {
  const allPoints = polygons.flat();
  const xCoordinates = allPoints.map((point) => point[0]);
  const yCoordinates = allPoints.map((point) => point[1]);
  const left = Math.max(0, Math.floor(Math.min(...xCoordinates)) - pad);
  const top = Math.max(0, Math.floor(Math.min(...yCoordinates)) - pad);
  const width = Math.min(image.width, Math.ceil(Math.max(...xCoordinates)) + pad) - left;
  const height = Math.min(image.height, Math.ceil(Math.max(...yCoordinates)) + pad) - top;
  return { left, top, width, height };
}

// A canvas the size of the crop box: opaque inside the polygons,
// clear outside them and in the holes.
// The polygon edges are eaten `shrink` px inward.
function drawMask(cropBox, polygons, holes, shrink) {
  const { left, top, width, height } = cropBox;
  const maskCanvas = createCanvas(width, height);
  const maskContext = maskCanvas.getContext('2d');
  // Starts a closed path through the polygon, moved into the crop box's own coordinates.
  const tracePolygon = (polygon) => {
    maskContext.beginPath();
    polygon.forEach(([x, y], pointIndex) => (
      pointIndex ? maskContext.lineTo(x - left, y - top) : maskContext.moveTo(x - left, y - top)
    ));
    maskContext.closePath();
  };
  for (const polygon of polygons) {
    tracePolygon(polygon);
    maskContext.fill();
  }
  maskContext.globalCompositeOperation = 'destination-out';
  maskContext.lineWidth = shrink * 2;
  for (const polygon of polygons) {
    tracePolygon(polygon);
    maskContext.stroke();
  }
  for (const hole of holes) {
    tracePolygon(hole);
    maskContext.fill();
  }
  return maskCanvas;
}

// PNG bytes of what is inside the polygons, minus the holes, cropped to them.
// The edge is soft and sits `shrink` px inside the traced outline.
async function cutOutPolygons(
  image,
  polygons,
  { holes = [], shrink = 0.5, pad = 3, blur = 0.8 } = {},
) {
  const cropBox = findCropBox(image, polygons, pad);
  const { left, top, width, height } = cropBox;
  const maskCanvas = drawMask(cropBox, polygons, holes, shrink);
  const cutoutCanvas = createCanvas(width, height);
  const cutoutContext = cutoutCanvas.getContext('2d');
  cutoutContext.filter = `blur(${blur}px)`;
  cutoutContext.drawImage(maskCanvas, 0, 0);
  cutoutContext.filter = 'none';
  cutoutContext.globalCompositeOperation = 'source-in';
  cutoutContext.drawImage(image, left, top, width, height, 0, 0, width, height);
  return cutoutCanvas.toBuffer('image/png');
}

const SIGN_OUTLINE = [
  [80, 302], [95, 290], [115, 283], [150, 276], [200, 270], [260, 265], [330, 268], [400, 279],
  [432, 277], [424, 300], [400, 325], [360, 350], [340, 366], [250, 376], [170, 378], [120, 350],
  [90, 325],
];
const CUTOUT_JOBS = {
  // the boxes are plain straight-edged outlines, like an angled square
  crate: {
    file: 'Fairfax_crates.png',
    shrink: 0,
    polys: [[[30, 237], [47, 229], [112, 224], [190, 234], [192, 352], [135, 375], [31, 358]]],
  },
  'tough-crate': {
    file: 'Tough_Crate.png',
    shrink: 0,
    polys: [[[128, 122], [190, 102], [262, 93], [388, 117], [388, 270], [262, 329], [141, 274]]],
  },
  'sinners-sacrifice': {
    file: "Sinner's_Sacrifice_machine.png",
    polys: [
      SIGN_OUTLINE,
      // the two lamps
      [...circlePoints(151, 261, 17), [151, 270], [158, 280], [145, 280]],
      circlePoints(344, 248, 19),
      // lamp stems
      [[145, 262], [158, 262], [162, 285], [142, 285]],
      [[336, 255], [352, 255], [350, 272], [338, 272]],
      // left oval sign
      [
        [64, 395], [70, 375], [95, 358], [125, 352], [160, 358],
        [168, 372], [160, 395], [135, 418], [100, 420], [72, 412],
      ],
      // right oval sign
      [
        [340, 360], [350, 350], [395, 340], [430, 347], [455, 362], [462, 380],
        [450, 400], [420, 414], [385, 415], [355, 402], [340, 382],
      ],
      // machine
      [
        [122, 426], [130, 418], [150, 415], [400, 416], [410, 423], [412, 470], [413, 700],
        [415, 740], [346, 742], [346, 825], [375, 830], [410, 840], [417, 860], [417, 900],
        [422, 940], [430, 1000], [442, 1060], [446, 1078], [436, 1086], [420, 1072], [405, 1030],
        [400, 1005], [350, 995], [250, 983], [160, 970], [148, 1000], [143, 1030], [130, 1040],
        [125, 1033], [122, 990], [120, 930], [122, 860], [126, 830], [125, 780], [127, 768],
        [160, 766], [160, 745], [128, 738], [121, 705], [120, 430],
      ],
      // lever
      [
        [450, 640], [466, 648], [467, 668], [458, 700], [462, 740], [462, 782], [440, 788],
        [378, 782], [340, 782], [340, 762], [430, 765], [440, 720], [440, 690], [447, 660],
      ],
    ],
    holes: [[[183, 383], [318, 374], [318, 416], [183, 416]]], // the gap between the sign posts
    shrink: 0.4,
  },
};

// The direct download URL of a file on deadlock.wiki, looked up through the wiki's API.
async function findWikiFileUrl(fileName) {
  const encodedTitle = encodeURIComponent(`File:${fileName}`);
  const queryUrl = `${WIKI_URL}/api.php?action=query&titles=${encodedTitle}&prop=imageinfo&iiprop=url&format=json`;
  const response = await fetch(queryUrl, { headers: HEADERS });
  const { query } = await response.json();
  return Object.values(query.pages)[0].imageinfo[0].url;
}

// Downloads an image and decodes it for drawing on a canvas.
async function downloadImage(url) {
  const response = await fetch(url, { headers: HEADERS });
  return loadImage(Buffer.from(await response.arrayBuffer()));
}

(async () => {
  for (const [cutoutName, job] of Object.entries(CUTOUT_JOBS)) {
    const { file: fileName, polys: polygons, holes, shrink } = job;
    const imageUrl = await findWikiFileUrl(fileName);
    const image = await downloadImage(imageUrl);
    const cutoutPng = await cutOutPolygons(image, polygons, { holes, shrink });
    fs.writeFileSync(path.join(__dirname, `${cutoutName}.png`), cutoutPng);
    console.log(`[ok] ${cutoutName}.png`);
  }
})();
