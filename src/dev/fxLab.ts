import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { RendererManager } from '../engine/RendererManager';
import { SceneManager } from '../engine/SceneManager';
import { SlabFactory, type Slab } from '../engine/SlabFactory';
import { AudioManager } from '../engine/AudioManager';
import { ensureFonts } from '../engine/textures';
import { slotCenter } from '../engine/layout';
import { SFX_MANIFEST } from '../config/sfxManifest';
import { ROSTER, getCharacter, type CharacterData, type EntranceArchetype } from '../data/roster';
import { VFXManager } from '../vfx/VFXManager';
import { EntranceDirector, type EntranceHandle } from '../vfx/EntranceDirector';
import { CINEMATIC_IDS } from '../vfx/mythicCinematics';

/**
 * FX LAB — developer stage for entrance choreographies.
 *
 *   ?lab                         interactive picker
 *   ?lab&id=gojo-satoru          autoplay a character (loops)
 *   ?lab&arch=slash              autoplay an archetype on a non-mythic character
 *   ?lab&cine=domain-void        autoplay a cinematic
 *   &step                        deterministic mode for headless capture:
 *                                window.__LAB.prepare(key) then await __LAB.stepTo(ms)
 *   &webgl                       force the WebGL2 backend (headless SwiftShader)
 */

interface LabApi {
  ready: Promise<void>;
  errors: string[];
  play(key: string): EntranceHandle | null;
  skip(): void;
  prepare(key: string): Promise<{ duration: number; kind: string }>;
  stepTo(ms: number): Promise<void>;
  keys(): string[];
}

function characterFor(key: string): CharacterData | undefined {
  if (key.startsWith('arch:')) {
    const a = key.slice(5) as EntranceArchetype;
    return ROSTER.find((c) => c.vfx.archetype === a && c.rarity !== 'mythic') ?? ROSTER.find((c) => c.vfx.archetype === a);
  }
  if (key.startsWith('cine:')) {
    const id = key.slice(5);
    return ROSTER.find((c) => c.vfx.mythicCinematicId === id);
  }
  return getCharacter(key);
}

export async function runLab(): Promise<void> {
  const errors: string[] = [];
  const origError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    errors.push(args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : String(a))).join(' '));
    origError(...args);
  };
  window.addEventListener('error', (e) => errors.push(`window.error: ${e.message}`));
  window.addEventListener('unhandledrejection', (e) => errors.push(`unhandled: ${String(e.reason)}`));

  const params = new URLSearchParams(location.search);
  const stepMode = params.has('step');
  let resolveReady!: () => void;
  const api: LabApi = {
    ready: new Promise((r) => (resolveReady = r)),
    errors,
    play: () => null,
    skip: () => {},
    prepare: async () => ({ duration: 0, kind: '' }),
    stepTo: async () => {},
    keys: () => [],
  };
  (window as unknown as { __LAB: LabApi }).__LAB = api;

  await ensureFonts();
  const stage = document.getElementById('stage')!;
  const rm = new RendererManager(stage);
  await rm.init();
  const sm = new SceneManager(rm.renderer, rm.size.width / rm.size.height);
  rm.setupPipeline(sm.scene, sm.rig.camera);
  rm.onResize((w, h) => sm.rig.setAspect(w / h));
  const audio = new AudioManager();
  audio.attachUnlock();
  void audio.load(SFX_MANIFEST);
  const factory = new SlabFactory();
  const vfx = new VFXManager(rm, sm, audio);
  const director = new EntranceDirector(vfx);

  // a few slabs already on the table for context (and for "jolt" effects)
  const tableSlabs: Slab[] = [];
  const sample = ROSTER.filter((_, i) => i % 19 === 3).slice(0, 8);
  await factory.preload(sample);
  sample.forEach((c, i) => {
    const s = factory.create(c);
    const player = (i % 2) as 0 | 1;
    slotCenter(player, Math.floor(i / 2), s.group.position);
    s.group.rotation.x = -Math.PI / 2;
    sm.slabRoot.add(s.group);
    sm.slots[player][Math.floor(i / 2)]!.occupied = true;
    sm.slots[player][Math.floor(i / 2)]!.setState('filled');
    tableSlabs.push(s);
  });
  sm.rig.snap('reveal');
  sm.setTurn(0);

  let slab: Slab | null = null;
  let handle: EntranceHandle | null = null;
  const titleEl = document.createElement('div');
  titleEl.className = 'fixed left-1/2 top-[8vh] -translate-x-1/2 text-center pointer-events-none';
  document.getElementById('hud')!.appendChild(titleEl);

  const start = async (key: string): Promise<EntranceHandle | null> => {
    const c = characterFor(key);
    if (!c) {
      errors.push(`lab: unknown key ${key}`);
      return null;
    }
    handle?.skip();
    slab?.dispose();
    await factory.loadPortrait(c);
    slab = factory.create(c);
    handle = director.play({
      character: c,
      slab,
      tableSlabs,
      cameraAfter: 'reveal',
      onTitle: (card) => {
        titleEl.innerHTML = card
          ? `<div class="display text-[clamp(28px,4vw,56px)] text-paper">${card.title}</div><div class="label-mono mt-2 text-paper-dim">${card.subtitle}</div>`
          : '';
      },
    });
    label.textContent = `${c.name} · ${c.rarity.toUpperCase()} · ${handle.kind === 'mythic' ? handle.cinematic?.id : c.vfx.archetype} · ${handle.duration.toFixed(2)}s`;
    return handle;
  };

  // ── minimal picker UI ──
  const hud = document.getElementById('hud')!;
  const panel = document.createElement('div');
  panel.className = 'pointer-events-auto fixed left-4 top-4 z-10 flex flex-col gap-2 label-mono text-paper-dim';
  const keys = [
    ...(['slash', 'impact', 'glitch', 'flame', 'frost', 'shadow', 'cosmic', 'lightning', 'halftone', 'aura', 'stealth', 'mech'] as const).map((a) => `arch:${a}`),
    ...CINEMATIC_IDS.map((c) => `cine:${c}`),
  ];
  panel.innerHTML = `<div class="text-paper">FX LAB</div>
    <select data-k class="bg-graphite hairline px-2 py-1 text-paper">${keys.map((k) => `<option>${k}</option>`).join('')}${ROSTER.map((c) => `<option value="${c.id}">${c.name}</option>`).join('')}</select>
    <div class="flex gap-2"><button data-play class="hairline px-2 py-1">PLAY</button><button data-skip class="hairline px-2 py-1">SKIP</button></div>
    <div data-label></div>`;
  hud.appendChild(panel);
  const select = panel.querySelector<HTMLSelectElement>('[data-k]')!;
  const label = panel.querySelector<HTMLDivElement>('[data-label]')!;
  panel.querySelector('[data-play]')!.addEventListener('click', () => void start(select.value));
  panel.querySelector('[data-skip]')!.addEventListener('click', () => handle?.skip());
  rm.canvas.addEventListener('click', () => handle?.skip());

  api.play = (key) => {
    void start(key);
    return handle;
  };
  api.skip = () => handle?.skip();
  api.keys = () => keys;

  (window as unknown as Record<string, unknown>).__VA = { rm, sm, vfx, director, factory, audio, THREE, gsap };
  let t = 0;
  const frame = (dt: number) => {
    t += dt;
    vfx.update(dt, t);
    sm.update(dt, t);
    rm.render(sm.scene, sm.rig.camera);
  };

  if (stepMode) {
    // deterministic: gsap and the particle clock advance only through stepTo()
    gsap.ticker.remove(gsap.updateRoot);
    let simMs = 0;
    gsap.updateRoot(0);
    const advance = (ms: number) => {
      const step = 1000 / 60;
      while (simMs < ms) {
        const d = Math.min(step, ms - simMs);
        simMs += d;
        gsap.updateRoot(simMs / 1000);
        vfx.update(d / 1000, simMs / 1000);
        sm.update(d / 1000, simMs / 1000);
      }
    };
    let base = 0;
    api.prepare = async (key) => {
      const h = await start(key);
      base = simMs;
      // first render compiles every pipeline; keep it out of the timing
      rm.render(sm.scene, sm.rig.camera);
      return { duration: h?.duration ?? 0, kind: h?.kind ?? 'none' };
    };
    api.stepTo = async (ms) => {
      advance(base + ms);
      rm.render(sm.scene, sm.rig.camera);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    };
    // warm-up frame
    advance(16);
    rm.render(sm.scene, sm.rig.camera);
    resolveReady();
    return;
  }

  let last = performance.now();
  rm.setAnimationLoop((now) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    frame(dt);
  });
  resolveReady();

  const auto = params.get('id') ?? (params.get('arch') ? `arch:${params.get('arch')}` : params.get('cine') ? `cine:${params.get('cine')}` : null);
  if (auto) {
    select.value = auto;
    const loop = async () => {
      const h = await start(auto);
      if (h) await h.done;
      gsap.delayedCall(1.6, () => void loop());
    };
    void loop();
  }
}
