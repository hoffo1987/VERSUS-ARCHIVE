import './style.css';
import '@fontsource/syne/700.css';
import '@fontsource/syne/800.css';
import '@fontsource/oswald/500.css';
import '@fontsource/oswald/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';

import * as THREE from 'three/webgpu';
import { RendererManager } from './engine/RendererManager';
import { SceneManager } from './engine/SceneManager';
import { SlabFactory, Slab, type SlabSpec } from './engine/SlabFactory';
import { AudioManager } from './engine/AudioManager';
import { ensureFonts, monogramPortrait } from './engine/textures';
import { slotCenter, pedestalAnchor, PLAYER_COLORS } from './engine/layout';
import { RARITY } from './config/rarity';

/**
 * PHASE 1 bootstrap — engine showcase: the Monolith Table, 14 slots,
 * the extraction pedestal and four sample slabs (one per rarity tier).
 */

const DEMO: SlabSpec[] = [
  {
    id: 'demo-common',
    name: 'Archivio Cult',
    series: 'Specimen // Alluminio anodizzato',
    medium: 'demo',
    rarity: 'common',
    stats: { pwr: 42, spd: 55, hax: 20, dur: 48, biq: 61, skl: 57, cap: 39 },
    vfx: { primaryColor: '#6E7681', secondaryColor: '#2A2D33' },
    imagePath: '',
  },
  {
    id: 'demo-rare',
    name: 'Archivio Rare',
    series: 'Specimen // Bronzo spazzolato',
    medium: 'demo',
    rarity: 'rare',
    stats: { pwr: 66, spd: 71, hax: 40, dur: 62, biq: 58, skl: 80, cap: 55 },
    vfx: { primaryColor: '#C07A3A', secondaryColor: '#3A2412' },
    imagePath: '',
  },
  {
    id: 'demo-epic',
    name: 'Archivio Epic',
    series: 'Specimen // Acciaio dicroico',
    medium: 'demo',
    rarity: 'epic',
    stats: { pwr: 81, spd: 84, hax: 77, dur: 70, biq: 74, skl: 79, cap: 72 },
    vfx: { primaryColor: '#4FA89A', secondaryColor: '#1B2E40' },
    imagePath: '',
  },
  {
    id: 'demo-mythic',
    name: 'Archivio Mythic',
    series: 'Specimen // Ossidiana Kintsugi',
    medium: 'demo',
    rarity: 'mythic',
    stats: { pwr: 98, spd: 93, hax: 96, dur: 90, biq: 88, skl: 91, cap: 97 },
    vfx: { primaryColor: '#E6B84C', secondaryColor: '#120E06' },
    imagePath: '',
  },
];

function bootCurtain(): { set(p: number, label: string): void; done(): void } {
  const hud = document.getElementById('hud')!;
  const el = document.createElement('div');
  el.className = 'boot-curtain fixed inset-0 z-50 flex flex-col items-center justify-center bg-graphite';
  el.innerHTML = `
    <div class="display text-[clamp(48px,8vw,120px)] text-paper">VERSUS</div>
    <div class="label-mono mt-3 text-paper-dim">// ARCHIVE — caveau in apertura</div>
    <div class="mt-10 w-[min(420px,60vw)] hairline-b"><div class="boot-bar" style="transform:scaleX(0)"></div></div>
    <div class="label-mono mt-3 text-paper-dim" data-label>init</div>`;
  hud.appendChild(el);
  const bar = el.querySelector<HTMLDivElement>('.boot-bar')!;
  const label = el.querySelector<HTMLDivElement>('[data-label]')!;
  return {
    set(p, l) {
      bar.style.transform = `scaleX(${p})`;
      label.textContent = l;
    },
    done() {
      el.classList.add('is-gone');
      setTimeout(() => el.remove(), 1000);
    },
  };
}

async function boot(): Promise<void> {
  const stage = document.getElementById('stage')!;
  const curtain = bootCurtain();
  curtain.set(0.1, 'tipografia');
  await ensureFonts();

  curtain.set(0.3, 'renderer');
  const rm = new RendererManager(stage);
  const backend = await rm.init();

  curtain.set(0.55, 'caveau');
  const sm = new SceneManager(rm.renderer, rm.size.width / rm.size.height);
  rm.setupPipeline(sm.scene, sm.rig.camera);
  rm.onResize((w, h) => sm.rig.setAspect(w / h));

  const audio = new AudioManager();
  audio.attachUnlock();

  curtain.set(0.8, 'lastre');
  const factory = new SlabFactory();
  const slabs: Slab[] = [];
  DEMO.forEach((spec, i) => {
    const tex = monogramPortrait({ name: spec.name, primary: spec.vfx.primaryColor, secondary: spec.vfx.secondaryColor });
    const slab = new Slab(spec, tex);
    slab.fitPortrait(tex);
    const player = (i % 2) as 0 | 1;
    const p = slotCenter(player, i);
    slab.group.position.copy(p);
    slab.group.rotation.x = -Math.PI / 2;
    sm.slabRoot.add(slab.group);
    sm.slots[player][i]!.occupied = true;
    sm.slots[player][i]!.setState('filled');
    slabs.push(slab);
  });
  // pedestal specimen (mythic)
  const heroTex = monogramPortrait({ name: 'V A', primary: '#E6B84C', secondary: '#0A0806' });
  const hero = new Slab({ ...DEMO[3]!, id: 'demo-hero' }, heroTex);
  hero.fitPortrait(heroTex);
  pedestalAnchor(hero.group.position);
  hero.group.rotation.x = -0.12;
  sm.slabRoot.add(hero.group);
  slabs.push(hero);
  sm.pedestal.setGlow(RARITY.mythic.accent, 3);
  sm.key.setColor('#FFE2A8');
  sm.setScore(0, 3);
  sm.setScore(1, 2);
  sm.setTurn(0);
  sm.slots[0][4]!.setState('available');
  sm.slots[0][5]!.setState('available');

  // HUD (phase-1 diagnostic strip)
  const hud = document.getElementById('hud')!;
  const strip = document.createElement('div');
  strip.className = 'pointer-events-auto fixed left-6 top-5 flex items-center gap-4 label-mono text-paper-dim';
  strip.innerHTML = `<span class="text-paper">VERSUS // ARCHIVE</span><span class="hairline px-2 py-1">${backend.toUpperCase()}</span><button data-mute class="hairline px-2 py-1 hover:text-paper">SFX ON</button>`;
  hud.appendChild(strip);
  const muteBtn = strip.querySelector<HTMLButtonElement>('[data-mute]')!;
  audio.onChange(({ muted }) => (muteBtn.textContent = muted ? 'SFX OFF' : 'SFX ON'));
  muteBtn.addEventListener('click', () => audio.toggleMute());

  // slot hover picking
  const ndc = new THREE.Vector2(-10, -10);
  rm.canvas.addEventListener('pointermove', (e) => {
    const r = rm.canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  });
  let hovered: ReturnType<typeof sm.pickSlot> = null;

  sm.rig.goTo('idle', { duration: 2.6, ease: 'power3.inOut' });
  curtain.set(1, 'pronto');
  curtain.done();

  let last = performance.now();
  let t = 0;
  rm.setAnimationLoop((now) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    t += dt;
    const h = sm.pickSlot(ndc);
    if (h !== hovered) {
      if (hovered && hovered.state === 'hover') hovered.setState(hovered.occupied ? 'filled' : 'available');
      if (h && h.state === 'available') h.setState('hover');
      hovered = h;
    }
    hero.group.rotation.y = Math.sin(t * 0.6) * 0.18;
    hero.group.position.y = pedestalAnchor().y + Math.sin(t * 1.3) * 0.03;
    sm.update(dt, t);
    rm.render(sm.scene, sm.rig.camera);
  });

  // expose for quick inspection in the console
  (window as unknown as Record<string, unknown>).__VA = { rm, sm, factory, audio, slabs, PLAYER_COLORS };
}

const entry = new URLSearchParams(location.search).has('lab') ? import('./dev/fxLab').then((m) => m.runLab()) : boot();
entry.catch((err) => {
  console.error(err);
  const hud = document.getElementById('hud');
  if (hud) hud.innerHTML = `<div class="fixed inset-0 grid place-items-center label-mono text-vermilion">Errore di avvio: ${String(err)}</div>`;
});
