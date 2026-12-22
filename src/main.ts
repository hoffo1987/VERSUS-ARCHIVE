import './style.css';
import '@fontsource/syne/700.css';
import '@fontsource/syne/800.css';
import '@fontsource/oswald/500.css';
import '@fontsource/oswald/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';

import gsap from 'gsap';
import * as THREE from 'three/webgpu';
import { physics } from './engine/Physics';
import { FramePacer } from './engine/FramePacer';
import { RendererManager } from './engine/RendererManager';
import { SceneManager } from './engine/SceneManager';
import { SlabFactory, setSlabGlass, setSlabTessellation } from './engine/SlabFactory';
import { AudioManager } from './engine/AudioManager';
import { MusicManager } from './engine/MusicManager';
import { ensureFonts } from './engine/textures';
import { fitText, refit, refitAll } from './ui/hud/fit';
import { setSurfaceDetail } from './engine/materials';
import { preloadTableTextures } from './engine/tableTextures';
import { preloadSlabMaterials } from './engine/slabMaterials';
import { prepareSlabDetail } from './engine/slabPrepare';
import { SFX_MANIFEST } from './config/sfxManifest';
import { VFXManager } from './vfx/VFXManager';
import { EntranceDirector } from './vfx/EntranceDirector';
import { HUDController } from './ui/HUDController';
import { GALLERY_PROPS, MatchDirector } from './game/MatchDirector';
import { portraitSrc } from './data/portraitPaths';
import { OnlineSession } from './net/OnlineSession';
import { savedTableTicket } from './net/tableTicket';
import { installFormFactor } from './engine/formFactor';
import { installFullscreen } from './engine/fullscreen';
import { DEVICE } from './engine/device';
import { preferences } from './engine/preferences';
import { ShaderGate } from './engine/ShaderGate';
import { warmOverlayFonts } from './vfx/cutscene/overlay';
import { turnShadowDither } from './engine/shadows';

/**
 * VERSUS // ARCHIVE — boot.
 *   ?webgl              force the WebGL2 backend
 *   ?lab                FX lab (entrance choreographies)
 *   ?autoplay           CPU vs CPU full match (attract mode / headless flow test)
 *     &speed=3          global time scale for autoplay
 *     &skip             skip every entrance after a beat
 *   ?seed=1234          reproducible match deck
 *   ?q=low|medium|high|ultra   override the saved profile for this run
 *   ?room=K7Q2M         online invite link: opens the lobby with the room code filled in
 *   ?netbot             online test bot: the CPU plays this screen's seat (with &speed / &skip)
 *   ?device=phone|desktop  pin the device profile (render budget, 60 fps cap, caches: engine/device.ts)
 *   ?uncapped           handhelds: no 60 fps cap
 *   ?particles=simple   computers: particles on the CPU pools, as on handhelds (default: simulated on the GPU)
 *   ?flow=0             keep GPU particles, bypass the local velocity and temperature simulation
 *   ?physics=0          slabs without weight: hops and blows play as plain animations (engine/Physics.ts)
 */

/** The curtain is already on screen: it is part of index.html. */
function bootCurtain(): { el: HTMLElement; set(p: number, label: string): void; done(): void } {
  const el = document.querySelector<HTMLDivElement>('.boot-curtain')!;
  const bar = el.querySelector<HTMLDivElement>('.boot-bar')!;
  const label = el.querySelector<HTMLDivElement>('[data-label]')!;
  return {
    el,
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

/** Last-resort screen (boot failure, GPU device loss): the canvas is dead, say so plainly and offer a reload. */
function fatal(title: string, detail: string): void {
  const hud = document.getElementById('hud');
  if (!hud) return;
  const safe = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
  hud.innerHTML = `
    <div class="fixed inset-0 z-50 flex flex-col items-center justify-center bg-graphite px-8 text-center" style="pointer-events:auto">
      <div class="label-mono text-vermilion">${safe(title)}</div>
      <div class="label-mono mt-3 max-w-[640px] text-paper-dim">${safe(detail)}</div>
      <button class="label-mono mt-8 text-paper" style="border:1px solid currentColor;padding:8px 16px" onclick="location.reload()">ricarica</button>
    </div>`;
}

interface GameProbe {
  ready: boolean;
  errors: string[];
  phases: string[];
  director: MatchDirector | null;
}

async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const probe: GameProbe = { ready: false, errors: [], phases: [], director: null };
  (window as unknown as { __GAME: GameProbe }).__GAME = probe;
  const origError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    if (probe.errors.length < 200) probe.errors.push(args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : String(a))).join(' '));
    origError(...args);
  };
  window.addEventListener('error', (e) => probe.errors.push(`window.error: ${e.message}`));
  window.addEventListener('unhandledrejection', (e) => probe.errors.push(`unhandled: ${String(e.reason)}`));

  const stage = document.getElementById('stage')!;
  const curtain = bootCurtain();
  // Start the optional physics module early so the first collision is warm before the curtain lifts.
  void physics.load();
  curtain.set(0.08, 'tipografia');
  // These have no dependency on one another. Keep the scene construction barrier below.
  const fonts = ensureFonts().then(() => curtain.set(0.22, 'renderer'));
  const surfaces = Promise.all([preloadTableTextures(), preloadSlabMaterials()]);
  const rm = new RendererManager(stage);
  // Build the exact meshes for this profile on the same worker used by live
  // quality changes, alongside asset loading and vault shader compilation.
  const geometry = prepareSlabDetail(rm.ultra ? 'fine' : 'standard');
  const [backend] = await Promise.all([rm.init(), fonts]);
  // Let the desktop compositor see the canvas before the curtain fades.
  if (backend === 'webgpu' && !DEVICE.handheld && !rm.diag.has('coldcurtain')) curtain.el.classList.add('is-layered');
  // GPU reset / driver crash / context loss: keep three's bookkeeping, then tell the players instead of freezing
  const onLost = rm.renderer.onDeviceLost.bind(rm.renderer);
  rm.renderer.onDeviceLost = (info) => {
    onLost(info);
    fatal('GPU persa', `Il contesto grafico ${info.api} si è interrotto (driver, sospensione o memoria esaurita). Ricarica per riaprire il caveau.`);
  };

  // surface tier, fixed before any material is built: lite if pinned ?q=low, or on WebGL2 unless pinned ?q=high;
  // a boot in ULTRA always gets the full surfaces
  // handhelds too: the procedural grain of the big stone surfaces is fill rate a phone screen cannot show
  const liteSurface = rm.quality === 'low' ||
    (!rm.ultra && !(rm.isQualityPinned && rm.quality === 'high') && (rm.backend === 'webgl2' || DEVICE.handheld));
  setSurfaceDetail(liteSurface ? 'lite' : 'full');
  // the slabs' crystal bends what is behind its edge where a copy of the frame is cheap: WebGPU, under TRAA
  setSlabGlass(rm.backend === 'webgpu' && rm.temporal ? 'refract' : 'lite');

  // the table's PBR maps are decoded before the scene builds its materials: no surface ever shows unmapped
  curtain.set(0.3, 'materiali');
  const audio = new AudioManager();
  audio.attachUnlock();
  const music = new MusicManager(audio);
  let showAudio = false;
  const sounds = audio.load(SFX_MANIFEST, (done, total) => {
    if (showAudio) curtain.set(0.55 + 0.3 * (done / total), `effetti sonori ${done}/${total}`);
  });
  await surfaces;

  curtain.set(0.4, 'caveau');
  const sm = new SceneManager(rm.renderer, rm.size.width / rm.size.height);
  rm.setupPipeline(sm.scene, sm.rig.camera, sm.shaftLights);
  sm.setVolumetric(rm.volumetric);
  turnShadowDither(rm.temporal);
  rm.onResize((w, h) => sm.rig.setAspect(w / h));
  sm.rig.setAspect(rm.size.width / rm.size.height);

  curtain.set(0.55, 'effetti sonori');
  showAudio = true;
  await sounds;
  void music.init();
  curtain.set(0.9, 'archivio');
  const factory = new SlabFactory();
  const vfx = new VFXManager(rm, sm, audio, music);
  // effects build their meshes when they play: a shader seen for the first time is compiled off the frame
  // instead of freezing it (see ShaderGate)
  const gate = new ShaderGate({
    roots: [vfx.root, sm.fxRoot, sm.slabRoot],
    camera: sm.rig.camera,
    compile: (obj, cam) => rm.precompile(obj, sm.scene, cam, 'current', true),
  });
  vfx.onStageEffects = (objects) => gate.stage(objects);
  // preloading: portraits decode off-thread + upload when loaded; every slab is precompiled before it is shown
  factory.attachWarmup({
    reflections: !!sm.bounce,
    afterFrame: () => rm.afterFrame(),
    compile: (obj) => rm.precompile(obj, sm.scene, sm.rig.camera).then(() => gate.prime(obj)),
    upload: (tex) => {
      if (!rm.diag.has('noupload')) rm.renderer.initTexture(tex);
    },
  });
  // quality tier: fewer atmospheric layers and particles when the machine cannot hold the frame rate; ULTRA adds
  // larger shadow maps and the finely tessellated slab set (the render graph itself lives in the RendererManager)
  const updateDensity = (percent: number): void => {
    const tier = rm.quality;
    const density = tier === 'low' ? 0.6 : tier === 'medium' ? 0.75 : DEVICE.phone && tier === 'high' ? 0.8 : 1;
    vfx.density = density * percent / 100;
  };
  rm.onQuality((q) => {
    sm.setQuality(q, preferences.graphics.shadows);
    updateDensity(preferences.graphics.particles);
    setSlabTessellation(q === 'ultra' ? 'fine' : 'standard');
  });
  // ?gfxdiag=a,b — diagnostics for faults seen on one GPU only, each switch turns one suspect subsystem off:
  //   nocompile (no background shader compiles), nogate (ShaderGate off), noupload (no early portrait uploads),
  //   noshadow (shadow maps off), shadowsync (both side shadows redrawn every frame), nopost (no post chain),
  //   copyhistory (copy temporal history instead of swapping targets on desktop WebGPU),
  //   noprintwarm (leave the deck's compositor effects cold)
  //   every uncaptured WebGPU error is logged with its frame number
  if (rm.diag.size) {
    console.warn('[gfxdiag]', [...rm.diag].join(', '));
    if (rm.diag.has('nogate')) gate.enabled = false;
    if (rm.diag.has('noshadow')) rm.renderer.shadowMap.enabled = false;
    if (rm.diag.has('shadowsync')) (sm as unknown as { shadowEveryFrame: boolean }).shadowEveryFrame = true;
    const device = (rm.renderer.backend as unknown as { device?: GPUDevice }).device;
    device?.addEventListener('uncapturederror', (e) => console.warn('[gfxdiag] GPU error @frame', rm.renderer.info.frame, (e as GPUUncapturedErrorEvent).error.message));
  }
  const entrance = new EntranceDirector(vfx);
  const hud = new HUDController(document.getElementById('hud')!, audio, music);
  let framesDrawn = 0;
  // the HUD lays out from the camera's destination pose and drives the table's diegetic labels
  hud.attach({
    rig: sm.rig,
    table: sm,
    graphics: {
      backend: backend === 'webgpu' ? 'WebGPU' : 'WebGL 2',
      supportsBlur: rm.temporal && params.get('mblur') !== '0',
      get frames() { return framesDrawn; },
      get resolution() { return rm.sceneResolution; },
      async apply(next) {
        const wasUltra = rm.ultra;
        await rm.applyGraphics(next);
        updateDensity(next.particles);
        if (next.shadows !== preferences.graphics.shadows) sm.setShadows(rm.quality, next.shadows);
        if (wasUltra === rm.ultra || rm.sharedScenePass) return;
        // A graph with different attachments needs fresh effect shaders.
        gate.reset();
        gate.prime(sm.scene);
      },
    },
  });
  const director = new MatchDirector({ rm, sm, vfx, audio, music, factory, entrance, hud });
  director.bindInput(rm.canvas);
  probe.director = director;
  probe.phases = director.phaseLog;

  const autoplay = params.has('autoplay');
  director.netBot = params.has('netbot');
  const auto = autoplay || director.netBot;
  const speed = auto ? Math.max(0.25, Math.min(8, Number(params.get('speed') ?? '1') || 1)) : 1;
  director.demo = { speed, skip: auto && params.has('skip') };

  // Warm the vault and the archive specimens behind the curtain.
  // The desktop HUD uses the same projected prints at every scene scale.
  // A low-resolution WebGPU scene still pays for a cold first print.
  const warmPrints = !DEVICE.handheld && (backend === 'webgpu' || rm.quality !== 'low');
  const clearPrints = !rm.diag.has('noprintwarm') && warmPrints && GALLERY_PROPS[0]
    ? hud.warmPrints(curtain.el, portraitSrc(GALLERY_PROPS[0]))
    : undefined;
  curtain.set(0.93, 'shader');
  if (backend === 'webgpu' && !DEVICE.handheld) {
    // Share the shader-loading window. Never block the curtain on a
    // separate chunk, or start a character's timeline speculatively.
    void import('./vfx/entrances').then(m => m.prepareEntranceTextures())
      .catch(error => console.warn('[entrances] texture warm-up skipped', error));
    warmOverlayFonts();
  }
  const fxWarm = vfx.warmup();
  sm.scene.add(fxWarm);
  const warmPasses = backend === 'webgpu' && !DEVICE.handheld && !rm.diag.has('coldstage');
  const opening = warmPasses && !autoplay ? director.titleSpecimen() : null;
  const specimens = opening ? [opening, ...GALLERY_PROPS] : GALLERY_PROPS;
  if (opening) void factory.preload([opening]).catch(() => undefined);
  factory.primePrints(specimens);
  await Promise.all([geometry, rm.precompile(sm.scene, sm.scene, sm.rig.camera, 'current', true)]);
  gate.prime(sm.scene);
  const warmStage = await factory.warmup(specimens);
  // drawn only in the frames hidden by the curtain (warms the shadow-pass variants too), removed below
  const restoreCulling: THREE.Object3D[] = [];
  warmStage?.traverse((o) => {
    if (o.frustumCulled) {
      restoreCulling.push(o);
      o.frustumCulled = false;
    }
  });
  if (warmStage) sm.scene.add(warmStage);

  let last = performance.now();
  let t = 0;
  const pacer = new FramePacer();
  let wasCovered = false;
  rm.setAnimationLoop((now) => {
    const covered = !!director.formats?.coversTable;
    if (!pacer.ready(now, preferences.graphics.fps, covered ? director.formats!.frameInterval : 0)) return;
    // the frame clock follows gsap's global time scale (autoplay demo speed)
    const raw = now - last;
    const dt = Math.min(0.05, Math.max(0, raw / 1000)) * gsap.globalTimeline.timeScale();
    last = now;
    if (!covered && !wasCovered) rm.sample(raw);
    wasCovered = covered;
    t += dt;
    vfx.update(dt, t);
    director.update(dt, t);
    sm.update(dt, t);
    // after the camera rig: a held slab is placed relative to the lens of THIS frame
    director.inspect.update(dt);
    sm.updateBounce(dt);
    // the HUD's prints are laid on their 3D surfaces with the camera of THIS frame
    hud.pin(sm.rig.camera);
    // depth of field: focus on the slab held up to the lens, else on what the shot is about, with the shot's aperture
    const held = director.inspect.active;
    rm.setLens(held ? director.inspect.focusDistance : sm.rig.focusDistance, Math.min(0.1, raw / 1000), held ? 1.6 : sm.rig.aperture);
    gate.scan();
    if (warmPasses && framesDrawn === 0) rm.warmStage(sm.scene, sm.rig.camera);
    else if (!director.formats?.drawCabinet(now)) rm.render(sm.scene, sm.rig.camera);
    framesDrawn++;
  });

  // lift the curtain only once real frames (post chain, shadow maps) are on screen
  await new Promise<void>((resolve) => {
    const check = (): void => {
      // Leave two regular frames for the alternating side lights and SSR history.
      if (framesDrawn >= (warmPasses ? 3 : 2)) resolve();
      else requestAnimationFrame(check);
    };
    check();
  });
  // Two submitted frames can still be waiting for cold driver pipelines. Keep the title animation and
  // game clock from starting in that gap. Never wait for the GPU in the playing loop.
  const device = (rm.renderer.backend as unknown as { device?: GPUDevice }).device;
  if (backend === 'webgpu' && device) {
    curtain.set(0.98, 'primo fotogramma');
    await device.queue.onSubmittedWorkDone();
  }
  warmStage?.removeFromParent();
  warmStage?.clear();
  for (const o of restoreCulling) o.frustumCulled = true;
  fxWarm.removeFromParent();
  vfx.endWarmup();
  clearPrints?.();
  curtain.set(1, backend === 'webgpu' ? 'pronto · webgpu' : 'pronto · webgl2');
  curtain.done();
  const seed = params.has('seed') ? Number(params.get('seed')) >>> 0 : undefined;
  if (autoplay) void director.startMatch('demo', { seed });
  else {
    director.toTitle();
    // online: a reload of this tab goes back into its room; an invite link opens the lobby
    const ticket = OnlineSession.savedTicket();
    const room = params.get('room');
    const table = params.get('table');
    const saved = savedTableTicket();
    if (table !== null) void director.openFormats(saved?.room === table.toUpperCase() ? saved : table);
    else if (saved && room === null) void director.openFormats(saved);
    else if (ticket) director.resumeOnline(ticket);
    else if (room !== null) director.openOnline(room);
  }
  probe.ready = true;

  // the signatures (a fifth of the game's code) come now that nothing on the curtain waits for them
  void entrance.loadSignatures();
  // and so does the sheet with everybody on it: from then on the archive takes wing
  void vfx.flock?.load();

  // three's namespace only for the dev tools: handed out whole, it would keep all of three in the build
  (window as unknown as Record<string, unknown>).__VA = { rm, sm, vfx, factory, audio, music, director, entrance, hud, ...(import.meta.env.DEV ? { THREE } : {}), gsap, backend, fit: { fitText, refit, refitAll } };
}

// phones: `data-form` on <html> before the first HUD paint (docs/UI-DESIGN.md «Telefono»)
installFormFactor();
// handhelds: full screen on the first tap, the switch on the title and in the pause sheet (engine/fullscreen.ts)
installFullscreen();
const entry = new URLSearchParams(location.search).has('lab')
  ? import('./dev/fxLab').then((m) => {
      document.querySelector('.boot-curtain')?.remove();
      return m.runLab();
    })
  : boot();
entry.catch((err) => {
  console.error(err);
  fatal(
    'Errore di avvio',
    `${String(err)} — serve WebGPU o WebGL2 con accelerazione hardware (Chrome, Edge, Firefox o Safari recenti). Se WebGPU è instabile prova ?webgl.`,
  );
});
