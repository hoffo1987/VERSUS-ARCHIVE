import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { physics } from '../engine/Physics';
import { RendererManager } from '../engine/RendererManager';
import { SceneManager } from '../engine/SceneManager';
import { SlabFactory, setSlabGlass, type Slab } from '../engine/SlabFactory';
import { AudioManager } from '../engine/AudioManager';
import { MusicManager } from '../engine/MusicManager';
import { ensureFonts } from '../engine/textures';
import { setSurfaceDetail } from '../engine/materials';
import { preloadTableTextures } from '../engine/tableTextures';
import { preloadSlabMaterials } from '../engine/slabMaterials';
import { slotCenter, pedestalAnchor } from '../engine/layout';
import { SFX_MANIFEST } from '../config/sfxManifest';
import { ROSTER, getCharacter, type CharacterData, type EntranceArchetype } from '../data/roster';
import { turnShadowDither } from '../engine/shadows';
import { VFXManager } from '../vfx/VFXManager';
import { shockwave } from '../vfx/meshFx';
import { volumeNoiseReady } from '../vfx/volume';
import { EntranceDirector, type EntranceHandle } from '../vfx/EntranceDirector';
import { CINEMATIC_IDS, loadCinematic } from '../vfx/mythicCinematics';
import { InspectController } from '../game/InspectController';
import { h } from '../ui/hud/dom';
import { letterboxTitle } from '../ui/hud/letterboxTitle';
import { isCardKey, playCards, type LabScene } from './cardsLab';

/**
 * FX LAB — developer stage for entrance choreographies.
 *
 *   ?lab                         interactive picker
 *   ?lab&id=gojo-satoru          autoplay a character (loops)
 *   ?lab&arch=slash              autoplay an archetype on a non-mythic character
 *   ?lab&cine=domain-void        autoplay a cinematic
 *   ?lab&card=flight:slash@guts:13   autoplay what a card does on the table (keys in cardsLab.ts)
 *   &clean                       hide the picker during playback (H toggles it, Esc skips)
 *   &step                        deterministic mode for headless capture:
 *                                window.__LAB.prepare(key) then await __LAB.stepTo(ms)
 *   &hz=30                       simulation rate in step mode (default 60)
 *   &webgl                       force the WebGL2 backend (headless SwiftShader)
 */

interface LabApi {
  ready: Promise<void>;
  errors: string[];
  play(key: string): EntranceHandle | null;
  skip(): void;
  prepare(key: string): Promise<{ duration: number; kind: string }>;
  stepTo(ms: number): Promise<void>;
  /** Simulation time in seconds, including the individual ticks within a seek. */
  clock?(): number;
  hz?: number;
  keys(): string[];
  /** A module loaded afresh for the next scene (a flight, a scene of its own), instead of the one in the page. */
  fresh?: Record<string, unknown> | null;
  /** Contract audit of the current entrance (call ≥ duration + 2.2 s after prepare). */
  audit(): LabAudit;
}

export interface LabAudit {
  finished: boolean;
  visible: boolean;
  /** slab.group distance / rotation error from the rest pose, |scale - 1| */
  posErr: number;
  rotErr: number;
  scaleErr: number;
  /** slab.body deviation from identity */
  bodyErr: number;
  /** leftovers: objects still parented under vfx.root / scene / slabRoot beyond the baseline */
  extraVfxChildren: number;
  extraSceneChildren: number;
  extraSlabRootChildren: number;
  /** per-frame hooks / hit-stop timelines still registered */
  extraUpdatables: number;
  extraSlowables: number;
  activeLights: number;
  /** max deviation of the slabs already on the table from where they started */
  tableErr: number;
  /** post uniforms not back to baseline (key: current value) */
  postDrift: Record<string, number>;
  problems: string[];
}

async function characterFor(key: string): Promise<CharacterData | undefined> {
  if (key.startsWith('arch:')) {
    const a = key.slice(5) as EntranceArchetype;
    return ROSTER.find((c) => c.vfx.archetype === a && c.rarity !== 'mythic') ?? ROSTER.find((c) => c.vfx.archetype === a);
  }
  if (key.startsWith('cine:')) {
    const [id, who] = key.slice(5).split('@');
    if (who) return getCharacter(who);
    return ROSTER.find((c) => c.vfx.mythicCinematicId === id) ?? getCharacter((await loadCinematic(id!))?.owner ?? '');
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
    audit: () => {
      throw new Error('lab not ready');
    },
  };
  (window as unknown as { __LAB: LabApi }).__LAB = api;

  await ensureFonts();
  const stage = document.getElementById('stage')!;
  const rm = new RendererManager(stage);
  await rm.init();
  // surface tier, fixed before any material is built: lite if pinned ?q=low, or on WebGL2 unless pinned ?q=high
  setSurfaceDetail((rm.isQualityPinned ? rm.quality === 'low' : rm.backend === 'webgl2') ? 'lite' : 'full');
  // the slabs' crystal bends what is behind its edge where a copy of the frame is cheap: WebGPU, under TRAA
  setSlabGlass(rm.backend === 'webgpu' && rm.temporal ? 'refract' : 'lite');
  await Promise.all([preloadTableTextures(), preloadSlabMaterials()]);
  const sm = new SceneManager(rm.renderer, rm.size.width / rm.size.height);
  rm.setupPipeline(sm.scene, sm.rig.camera, sm.shaftLights);
  sm.setVolumetric(rm.volumetric);
  turnShadowDither(rm.temporal);
  rm.onResize((w, h) => sm.rig.setAspect(w / h));
  const audio = new AudioManager();
  audio.attachUnlock();
  const music = params.has('nomusic') ? null : new MusicManager(audio);
  void audio.load(SFX_MANIFEST);
  void music?.init();
  await physics.load();
  const factory = new SlabFactory();
  const vfx = new VFXManager(rm, sm, audio, music);
  // Frame-by-frame captures still expose every original cue to the offline editor.
  const director = new EntranceDirector(vfx, !stepMode);
  const inspect = new InspectController(sm, rm.canvas, audio, (on) => rm.setFocus(on));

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

  // baselines for the contract audit
  const tableBase = tableSlabs.map((s) => ({ p: s.group.position.clone(), r: s.group.rotation.clone(), b: s.body.position.clone() }));
  const internals = vfx as unknown as { updatables: Set<unknown>; slowables: Map<unknown, boolean> };
  const base0 = {
    vfx: vfx.root.children.length,
    scene: sm.scene.children.length,
    slabRoot: sm.slabRoot.children.length,
    updatables: internals.updatables.size,
    slowables: internals.slowables.size,
  };
  const restPos = pedestalAnchor();

  let slab: Slab | null = null;
  let handle: EntranceHandle | null = null;
  let tableReady: Promise<void> | undefined;
  let request = 0;
  let scene: LabScene | null = null;
  const titleEl = document.createElement('div');
  document.getElementById('hud')!.appendChild(titleEl);

  const skip = () => {
    request++;
    director.discardPrepared();
    handle?.skip();
  };

  const startCards = async (key: string): Promise<LabScene | null> => {
    skip();
    scene?.dispose();
    slab?.dispose();
    slab = handle = null;
    scene = await playCards(key, { sm, vfx, factory, tableSlabs, fresh: api.fresh ?? null });
    if (!scene) errors.push(`lab: unknown key ${key}`);
    else label.textContent = `${key} · ${scene.kind} · ${scene.duration.toFixed(2)}s`;
    return scene;
  };

  const start = async (key: string): Promise<EntranceHandle | null> => {
    const serial = ++request;
    const c = await characterFor(key);
    if (serial !== request) return null;
    if (!c) {
      errors.push(`lab: unknown key ${key}`);
      return null;
    }
    director.discardPrepared();
    handle?.skip();
    slab?.dispose();
    slab = null;
    const cinematicId = key.startsWith('cine:') ? key.slice(5).split('@')[0] : undefined;
    const solar = (cinematicId ?? c.vfx.mythicCinematicId) === 'golden-void';
    // The full game warms the whole table at boot. In live playback the
    // reverse angle and return can reveal meshes outside the initial frustum.
    if (solar && !stepMode) {
      tableReady ??= rm.precompile(sm.scene, sm.scene, sm.rig.camera)
        .catch((error) => console.warn('[lab] table warm-up', error));
    }
    await Promise.all([
      factory.loadPortrait(c),
      director.load(c, cinematicId),
      tableReady,
      solar && !stepMode ? director.prepare(c, cinematicId) : undefined,
    ]);
    if (solar && !stepMode) await rm.afterCompiles();
    if (serial !== request) return null;
    slab = factory.create(c);
    handle = director.play({
      character: c,
      slab,
      tableSlabs,
      signature: !params.has('nosig') && !key.startsWith('arch:'),
      cinematicId,
      cameraAfter: 'reveal',
      onTitle: (card) => {
        titleEl.replaceChildren();
        if (!card || card.pending) return;
        if (card.titleLayout === 'letterbox') {
          titleEl.className = '';
          titleEl.appendChild(letterboxTitle(card));
          return;
        }
        titleEl.className = 'fixed left-1/2 top-[8vh] -translate-x-1/2 text-center pointer-events-none';
        titleEl.append(
          h('div', 'display text-[clamp(28px,4vw,56px)] text-paper', null, card.title),
          h('div', 'label-mono mt-2 text-paper-dim', null, card.subtitle),
        );
      },
    });
    const sequence = handle.cinematic?.id ?? (handle.kind === 'personal' ? 'PERSONALE' : c.vfx.archetype);
    label.textContent = `${c.name} · ${c.rarity.toUpperCase()} · ${sequence} · ${handle.duration.toFixed(2)}s`;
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
  panel.querySelector('[data-skip]')!.addEventListener('click', skip);
  if (params.has('clean')) {
    panel.style.display = 'none';
    // A tap on the picture can unlock audio without cutting the scene.
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') skip();
      if (event.key.toLowerCase() === 'h' && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey) {
        panel.style.display = panel.style.display ? '' : 'none';
      }
    });
  } else rm.canvas.addEventListener('click', skip);

  api.play = (key) => {
    void (isCardKey(key) ? startCards(key) : start(key));
    return handle;
  };
  api.skip = skip;
  api.keys = () => keys;
  api.audit = () => {
    const problems: string[] = [];
    const s = slab;
    const g = s?.group;
    const posErr = g ? g.position.distanceTo(restPos) : -1;
    const rotErr = g ? Math.abs(g.rotation.x + 0.12) + Math.abs(g.rotation.y) + Math.abs(g.rotation.z) : -1;
    const scaleErr = g ? Math.abs(g.scale.x - 1) + Math.abs(g.scale.y - 1) + Math.abs(g.scale.z - 1) : -1;
    const b = s?.body;
    const bodyErr = b
      ? b.position.length() + Math.abs(b.rotation.x) + Math.abs(b.rotation.y) + Math.abs(b.rotation.z) +
        Math.abs(b.scale.x - 1) + Math.abs(b.scale.y - 1) + Math.abs(b.scale.z - 1)
      : -1;
    let tableErr = 0;
    tableSlabs.forEach((t, i) => {
      const o = tableBase[i]!;
      const e = t.group.position.distanceTo(o.p) + t.body.position.distanceTo(o.b) +
        Math.abs(t.group.rotation.x - o.r.x) + Math.abs(t.group.rotation.y - o.r.y) + Math.abs(t.group.rotation.z - o.r.z);
      tableErr = Math.max(tableErr, e);
    });
    const postDrift: Record<string, number> = {};
    for (const [k, v] of Object.entries(vfx.baseline.post)) {
      const cur = (rm.post as unknown as Record<string, { value: number }>)[k]!.value;
      if (Math.abs(cur - v) > 0.02) postDrift[k] = +cur.toFixed(3);
    }
    const a: LabAudit = {
      finished: handle?.finished ?? false,
      visible: !!g?.visible && !!b?.visible,
      posErr: +posErr.toFixed(4),
      rotErr: +rotErr.toFixed(4),
      scaleErr: +scaleErr.toFixed(4),
      bodyErr: +bodyErr.toFixed(4),
      extraVfxChildren: vfx.root.children.length - base0.vfx,
      extraSceneChildren: sm.scene.children.length - base0.scene,
      extraSlabRootChildren: sm.slabRoot.children.length - base0.slabRoot - (g?.parent === sm.slabRoot ? 1 : 0),
      extraUpdatables: internals.updatables.size - base0.updatables,
      extraSlowables: internals.slowables.size - base0.slowables,
      activeLights: vfx.lights.lights.filter((l) => l.intensity > 0.01).length,
      tableErr: +tableErr.toFixed(4),
      postDrift,
      problems,
    };
    if (!a.finished) problems.push('entrance not finished');
    if (!a.visible) problems.push('slab not visible at the end');
    if (a.posErr > 0.002 || a.rotErr > 0.003 || a.scaleErr > 0.003) problems.push('slab.group not at rest pose');
    if (a.bodyErr > 0.003) problems.push('slab.body not at identity');
    if (a.extraVfxChildren || a.extraSceneChildren || a.extraSlabRootChildren) problems.push('leftover objects in the scene');
    if (a.extraUpdatables > 0) problems.push('leftover per-frame hooks');
    if (a.extraSlowables > 0) problems.push('leftover hit-stop timelines');
    if (a.activeLights) problems.push('pool lights still lit');
    if (a.tableErr > 0.003) problems.push('table slabs not restored');
    if (Object.keys(postDrift).length) problems.push('post uniforms not restored');
    return a;
  };

  (window as unknown as Record<string, unknown>).__VA = { rm, sm, vfx, director, factory, audio, ...(import.meta.env.DEV ? { THREE } : {}), gsap, inspect };
  let t = 0;
  const frame = (dt: number) => {
    t += dt;
    vfx.update(dt, t);
    sm.update(dt, t);
    inspect.update(dt);
    sm.updateBounce(dt);
    rm.render(sm.scene, sm.rig.camera);
  };

  if (stepMode) {
    // deterministic: gsap and the particle clock advance only through stepTo()
    gsap.ticker.remove(gsap.updateRoot);
    let simMs = 0;
    api.clock = () => simMs / 1000;
    const hz = Number(params.get('hz'));
    api.hz = Number.isInteger(hz) && hz >= 24 && hz <= 240 ? hz : 60;
    const step = 1000 / api.hz;
    gsap.updateRoot(0);
    const advance = (ms: number) => {
      while (simMs < ms) {
        const d = Math.min(step, ms - simMs);
        simMs += d;
        gsap.updateRoot(simMs / 1000);
        vfx.update(d / 1000, simMs / 1000);
        sm.update(d / 1000, simMs / 1000);
        inspect.update(d / 1000);
        sm.updateBounce(d / 1000);
      }
    };
    let base = 0;
    api.prepare = async (key) => {
      const h = isCardKey(key) ? await startCards(key) : await start(key);
      base = simMs;
      // first render compiles every pipeline; keep it out of the timing
      rm.render(sm.scene, sm.rig.camera);
      return { duration: h?.duration ?? 0, kind: h?.kind ?? 'none' };
    };
    api.stepTo = async (ms) => {
      // Motion vectors span the whole interval between draws, including
      // the internal 60 Hz simulation steps. Only feed synthetic timings
      // to a pinned tier, so a long seek cannot downgrade the capture.
      if (rm.isQualityPinned) rm.sample(Math.max(1000 / 240, base + ms - simMs));
      advance(base + ms);
      rm.render(sm.scene, sm.rig.camera);
      // A seek can create several shaders at once. Let the submitted image
      // reach the canvas before a screenshot reads the previous frame.
      if (rm.backend === 'webgpu') await rm.afterFrame();
      else await new Promise((r) => requestAnimationFrame(() => r(null)));
    };
    // warm-up frame; the volumes' noise is baked in a worker: wait for it, or the first frames have no fire
    advance(16);
    rm.render(sm.scene, sm.rig.camera);
    await volumeNoiseReady();
    resolveReady();
    return;
  }

  // Prime the universal landing effect in the actual table pass. Its
  // first use otherwise stalls the first live return to the pedestal.
  vfx.sim?.warm();
  const ring = shockwave(sm.scene, sm.rig.camera, [0, -50, 0], { delay: 3600, intensity: 0 });
  try {
    rm.render(sm.scene, sm.rig.camera);
  } finally {
    ring.dispose();
  }
  let last = performance.now();
  rm.setAnimationLoop((now) => {
    rm.sample(now - last);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    frame(dt);
  });
  resolveReady();

  const card = params.get('card');
  if (card) {
    const loop = async () => {
      const played = await startCards(card);
      gsap.delayedCall((played?.duration ?? 0) + 1.4, () => void loop());
    };
    void loop();
  }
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
