import './style.css';
import '@fontsource/syne/700.css';
import '@fontsource/syne/800.css';
import '@fontsource/oswald/500.css';
import '@fontsource/oswald/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';

import gsap from 'gsap';
import * as THREE from 'three/webgpu';
import { RendererManager } from './engine/RendererManager';
import { SceneManager } from './engine/SceneManager';
import { SlabFactory } from './engine/SlabFactory';
import { AudioManager } from './engine/AudioManager';
import { ensureFonts } from './engine/textures';
import { SFX_MANIFEST } from './config/sfxManifest';
import { VFXManager } from './vfx/VFXManager';
import { EntranceDirector } from './vfx/EntranceDirector';
import { HUDController } from './ui/HUDController';
import { MatchDirector } from './game/MatchDirector';

/**
 * VERSUS // ARCHIVE — boot.
 *   ?webgl              force the WebGL2 backend
 *   ?lab                FX lab (entrance choreographies)
 *   ?autoplay           CPU vs CPU full match (attract mode / headless flow test)
 *     &speed=3          global time scale for autoplay
 *     &skip             skip every entrance after a beat
 *   ?seed=1234          reproducible match deck
 */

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
    probe.errors.push(args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : String(a))).join(' '));
    origError(...args);
  };
  window.addEventListener('error', (e) => probe.errors.push(`window.error: ${e.message}`));
  window.addEventListener('unhandledrejection', (e) => probe.errors.push(`unhandled: ${String(e.reason)}`));

  const stage = document.getElementById('stage')!;
  const curtain = bootCurtain();
  curtain.set(0.08, 'tipografia');
  await ensureFonts();

  curtain.set(0.22, 'renderer');
  const rm = new RendererManager(stage);
  const backend = await rm.init();

  curtain.set(0.4, 'caveau');
  const sm = new SceneManager(rm.renderer, rm.size.width / rm.size.height);
  rm.setupPipeline(sm.scene, sm.rig.camera);
  rm.onResize((w, h) => sm.rig.setAspect(w / h));
  sm.rig.setAspect(rm.size.width / rm.size.height);

  curtain.set(0.55, 'effetti sonori');
  const audio = new AudioManager();
  audio.attachUnlock();
  await audio.load(SFX_MANIFEST, (done, total) => curtain.set(0.55 + 0.3 * (done / total), `effetti sonori ${done}/${total}`));

  curtain.set(0.9, 'archivio');
  const factory = new SlabFactory();
  const vfx = new VFXManager(rm, sm, audio);
  const entrance = new EntranceDirector(vfx);
  const hud = new HUDController(document.getElementById('hud')!, audio);
  const director = new MatchDirector({ rm, sm, vfx, audio, factory, entrance, hud });
  director.bindInput(rm.canvas);
  probe.director = director;
  probe.phases = director.phaseLog;

  const autoplay = params.has('autoplay');
  const speed = autoplay ? Math.max(0.25, Math.min(8, Number(params.get('speed') ?? '1') || 1)) : 1;
  director.demo = { speed, skip: autoplay && params.has('skip') };

  let last = performance.now();
  let t = 0;
  rm.setAnimationLoop((now) => {
    // the frame clock follows gsap's global time scale (autoplay demo speed)
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)) * gsap.globalTimeline.timeScale();
    last = now;
    t += dt;
    vfx.update(dt, t);
    director.update(dt, t);
    sm.update(dt, t);
    rm.render(sm.scene, sm.rig.camera);
  });

  curtain.set(1, backend === 'webgpu' ? 'pronto · webgpu' : 'pronto · webgl2');
  curtain.done();
  const seed = params.has('seed') ? Number(params.get('seed')) >>> 0 : undefined;
  if (autoplay) void director.startMatch('demo', { seed });
  else director.toTitle();
  probe.ready = true;

  (window as unknown as Record<string, unknown>).__VA = { rm, sm, vfx, factory, audio, director, entrance, hud, THREE, gsap, backend };
}

const entry = new URLSearchParams(location.search).has('lab') ? import('./dev/fxLab').then((m) => m.runLab()) : boot();
entry.catch((err) => {
  console.error(err);
  const hud = document.getElementById('hud');
  if (hud) hud.innerHTML = `<div class="fixed inset-0 grid place-items-center label-mono text-vermilion">Errore di avvio: ${String(err)}</div>`;
});
