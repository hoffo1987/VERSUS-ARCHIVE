/**
 * Input modality → `html[data-input="keyboard" | "pointer" | "touch"]`, from the last input event.
 * Key caps and «Spazio» hints exist only under `keyboard`; everywhere else the HUD reads as a touch/mouse UI.
 * A stray mouse nudge (< 6 px) never flips a keyboard player back to pointer.
 */
export type InputModality = 'keyboard' | 'pointer' | 'touch';

let installed = false;
let ox = -1;
let oy = -1;
let current: InputModality = 'pointer';
const listeners = new Set<(m: InputModality) => void>();

function set(m: InputModality): void {
  if (m === current && document.documentElement.dataset.input === m) return;
  current = m;
  document.documentElement.dataset.input = m;
  for (const cb of [...listeners]) cb(m);
}

const NAV_KEYS = new Set(['Tab', 'Enter', ' ', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

export function installInputModality(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  set(coarse ? 'touch' : 'pointer');

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // typing a name or a room code is not "playing with the keyboard"
      const t = e.target as HTMLElement | null;
      if (t instanceof HTMLInputElement && t.type !== 'range' && !NAV_KEYS.has(e.key)) return;
      ox = -1;
      set('keyboard');
    },
    true,
  );
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      if (current !== 'keyboard') {
        if (current !== 'pointer') set('pointer');
        return;
      }
      if (ox < 0) {
        ox = e.clientX;
        oy = e.clientY;
        return;
      }
      if (Math.abs(e.clientX - ox) + Math.abs(e.clientY - oy) > 6) {
        ox = -1;
        set('pointer');
      }
    },
    { passive: true, capture: true },
  );
  window.addEventListener(
    'pointerdown',
    (e) => {
      ox = -1;
      set(e.pointerType === 'touch' ? 'touch' : 'pointer');
    },
    { passive: true, capture: true },
  );
}

export function inputModality(): InputModality {
  return current;
}

export function onInputModality(cb: (m: InputModality) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
