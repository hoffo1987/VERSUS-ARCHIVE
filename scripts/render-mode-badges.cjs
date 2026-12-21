#!/usr/bin/env node
/**
 * Photograph the game pieces for the small brass drawers. Run with the same
 * Chromium / Playwright setup as test-modes-ui. The shipped prints let a
 * phone show the whole drawer bank without constructing thirteen 3D scenes.
 * An alternate output directory can be passed for proofing.
 */
const { chromium } = require('playwright');
const path = require('node:path');
const fs = require('node:fs/promises');

async function gallery() {
  const { build } = await import('vite');
  const id = 'virtual:gallery-press';
  const built = await build({
    configFile: false,
    resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
    logLevel: 'error',
    build: { write: false, copyPublicDir: false, cssCodeSplit: false,
      rolldownOptions: { input: id, output: { codeSplitting: false } } },
    plugins: [{
      name: 'gallery-press',
      resolveId(k) { if (k === id) return '\0' + id; },
      load(k) {
        if (k === '\0' + id) return `
          import * as T from 'three/webgpu';
          import { Cabinet } from '/src/ui/modes/cabinet/Cabinet.ts';
          import { CATALOG } from '/src/ui/modes/catalog.ts';
          import { bakeStudio } from '/src/engine/studio.ts';
          import '@fontsource-variable/archivo';
          window.printRoom = { T, Cabinet, CATALOG, bakeStudio };
        `;
      },
    }],
  });
  const files = (Array.isArray(built) ? built[0] : built).output;
  const entry = files.find(f => f.type === 'chunk' && f.isEntry);
  const css = files.find(f => f.fileName.endsWith('.css'));
  const root = '<!doctype html><link rel="stylesheet" href="/' + css.fileName +
    '"><script type="module" src="/' + entry.fileName + '"></script>';
  return async route => {
    const file = files.find(f => '/' + f.fileName === new URL(route.request().url()).pathname);
    if (!file) return route.fulfill({ contentType: 'text/html', body: root });
    const contentType = file.type === 'chunk' ? 'text/javascript' :
      file.fileName.endsWith('.css') ? 'text/css' : 'font/woff2';
    return route.fulfill({ contentType, body: file.code ?? file.source });
  };
}

async function expose() {
  const { T, Cabinet, CATALOG, bakeStudio } = window.printRoom;
  await document.fonts.load('900 80px "Archivo Variable"');
  const renderer = new T.WebGPURenderer({ forceWebGL: true, antialias: true });
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  await renderer.init();
  const width = 236, height = 200;
  renderer.setSize(width, height);
  bakeStudio(new T.PMREMGenerator(renderer));
  const box = new Cabinet(true);
  box.set.root.visible = false;
  const backdrop = document.createElement('canvas');
  backdrop.width = width;
  backdrop.height = height;
  const g = backdrop.getContext('2d');
  const paper = new T.CanvasTexture(backdrop);
  paper.colorSpace = T.SRGBColorSpace;
  box.scene.background = paper;
  const results = {};
  // Framing and orientation for a stamp, rather than a full, rotating model.
  // zoom, eye level, rotation, animation time
  const pose = {
    box: [1.24, -.065, -.4, 1.1],
    market: [1.21, -.02, .22, .67],
    gift: [1.25, -.04, -.32, 1.8],
    allin: [1.36, -.18, -.25, 1.22],
    comeback: [1.22, -.16, .44, .54],
    bank: [1.29, -.14, -.46, 1.83],
    pairs: [1.23, .0, .16, 1.9],
    thrones: [1.11, .08, .36, 1.22],
    auction: [1.22, -.09, -.43, 1.41],
    king: [1.29, -.09, -.12, .98],
    raid: [1.23, .045, -.46, 1.89],
    puzzle: [1.26, -.04, -.31, 1.93],
    survival: [1.13, -.019, -.32, 1.6],
  };
  for (const [mode, { ink, accent }] of Object.entries(CATALOG)) {
    const [zoom, y, angle, time] = pose[mode];
    g.resetTransform();
    g.translate(width / 2, height * .47);
    const wash = g.createRadialGradient(0, 0, 0, 0, 0, 148);
    wash.addColorStop(0, '#fff3d4');
    wash.addColorStop(.11, accent);
    wash.addColorStop(.68, ink);
    wash.addColorStop(1, '#0f0b0c');
    g.fillStyle = wash;
    g.fillRect(-125, -125, 250, 250);
    g.fillStyle = '#fff7de21';
    for (let i = 0; i < 32; i++) {
      g.rotate(Math.PI / 16);
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(-8, 166);
      g.lineTo(8, 166);
      g.fill();
    }
    const contact = g.createRadialGradient(0, 0, 1, 0, 0, 111);
    contact.addColorStop(0, '#0b09077a');
    contact.addColorStop(1, '#06050300');
    g.translate(0, 79);
    g.scale(1, .2);
    g.fillStyle = contact;
    g.fillRect(-112, -112, 224, 224);
    paper.needsUpdate = true;

    box.select(mode);
    const frame = { width, height, span: height, x: width / 2, y: height / 2 };
    for (let i = 0; i < 14; i++) box.frame(frame, .07, false, 0, 0, false);
    box.time = time;
    box.frame(frame, 0, false, 0, 0, false);
    box.turntable.rotation.y = angle;
    box.camera.clearViewOffset();
    box.camera.aspect = width / height;
    box.camera.zoom = zoom;
    box.camera.lookAt(0, y, 0);
    box.camera.updateProjectionMatrix();
    renderer.render(box.scene, box.camera);
    results[mode] = renderer.domElement.toDataURL('image/webp', .904);
  }
  box.dispose();
  paper.dispose();
  renderer.dispose();
  return results;
}

async function main() {
  const output = path.resolve(process.argv[2] || 'public/assets/modes');
  const files = await gallery();
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.CHROME_CHANNEL }),
    args: ['--disable-background-networking', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  try {
    const page = await browser.newPage();
    await page.route('http://127.0.0.1:5379/**', files);
    await page.goto('http://127.0.0.1:5379/');
    const prints = await page.evaluate(expose);
    await fs.mkdir(output, { recursive: true });
    for (const [mode, uri] of Object.entries(prints)) {
      if (!uri.startsWith('data:image/webp;base64,')) throw Error('WebP non disponibile');
      const image = Buffer.from(uri.split(',')[1], 'base64');
      await fs.writeFile(path.join(output, mode + '.webp'), image);
      console.log(mode, image.length);
    }
  } finally { await browser.close(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
