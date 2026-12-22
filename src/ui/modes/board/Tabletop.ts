import * as T from 'three/webgpu';
import { formFactor } from '../../../engine/formFactor';
import { PEDESTAL, slotCenter, tablePan, type PlayerId } from '../../../engine/layout';
import type { SlotState } from '../../../engine/SceneManager';
import type { DirectorDeps, MatchDirector } from '../../../game/MatchDirector';
import type { Slab } from '../../../engine/SlabFactory';
import type { Team } from '../../../game/types';
import { slots, type Card } from '../../../game/modes/match';
import { isCalm } from '../../hud/motion';
import { hudOffset } from '../../hud/dom';
import { Pin, setView } from '../../instruments/kit';
import { CATALOG } from '../catalog';
import { cabinetCue } from '../cues';
import { Workshop } from '../cabinet/Workshop';
import { Caps } from './Caps';
import { Mechanism, rack, Seals, socket } from './Fittings';
import { centre, lens, panelType, players, rackCard, slotId, stand, stationX, well } from './layout';
import { Plates, type Piece, type Plate } from './Plates';
import { boardState, lifted, linksFor, type Position } from './position';
import type { Inspect } from './prints';

interface Grip {
  pointer: number;
  target: HTMLElement;
  piece?: Plate;
  x: number;
  y: number;
  moving: boolean;
  spin: boolean;
  hold?: number;
}
const HALF = Math.PI / 2;
const up = new T.Vector3(0,1,0);
const rackKey = (pos: Position,p: PlayerId) => {
  const s = pos.sides[p];
  return s.stand || s.keys || s.hand || s.badges ? panelType(s) : '';
};

/**
 * The modes run in SceneManager.scene, through the same rig, slab root, HUD
 * instruments and frame pipeline as a classic match. No second canvas or scene.
 * A decision is bound once. After each camera step Pin moves the native buttons
 * to the glass of this frame, including the moving hand and the sliding drawer.
 */
export class Tabletop {
  private readonly root = new T.Group();
  private readonly seals = new Seals(this.root);
  private readonly machine = new Mechanism();
  private readonly plates: Plates;
  private readonly sideKeys = new Caps();
  private readonly sideBase = new T.Group();
  private surface?: Workshop;
  private surfaceKey = '';
  private labels: Pin[] = [];
  private live = false;
  private filming = false;
  private dirty = false;
  private relink = false;
  private animateLinks = false;
  private transition = false;
  private size = '';
  private layout = '';
  private vertical = false;
  private now = 0;
  private reading?: number;
  private heading = '';
  private announcement = '';
  private surfaceAge = 0;
  private pos?: Position;
  private el?: HTMLElement;
  private grip?: Grip;
  private lit?: number;
  private hover?: string;
  private suppress?: HTMLElement;
  private readonly ray = new T.Raycaster();
  private readonly plane = new T.Plane(up,-.88);
  private readonly ndc = new T.Vector2();
  private readonly cursor = new T.Vector3();
  private readonly ro: ResizeObserver;
  private readonly bound = new AbortController();
  private readonly states: SlotState[][] = [[],[]];
  private readonly focusColor = new T.Color();

  constructor(private readonly d: DirectorDeps, private readonly director: MatchDirector,
    private readonly parent: HTMLElement, private readonly see: Inspect) {
    this.root.name = 'Apparati di gioco';
    this.root.add(this.machine.root,this.sideBase);
    d.sm.scene.add(this.root);
    this.plates = new Plates(d,director,this.seals);
    this.ro = new ResizeObserver(() => { this.size = ''; });
    const signal = this.bound.signal;
    parent.addEventListener('pointerover',e => { if (!this.grip && e.pointerType !== 'touch') this.point(e.target); },{signal});
    parent.addEventListener('pointerout',e => { if (!this.grip) this.point(e.relatedTarget); },{signal});
    parent.addEventListener('focusin',e => this.point(e.target),{signal});
    parent.addEventListener('focusout',e => this.point(e.relatedTarget),{signal});
    parent.addEventListener('pointerdown',e => this.grab(e),{signal});
    parent.addEventListener('pointermove',e => this.move(e),{signal});
    parent.addEventListener('pointerup',e => this.release(e),{signal});
    for (const type of ['pointercancel','lostpointercapture']) parent.addEventListener(type,() => this.cancel(),{signal});
    window.addEventListener('blur',() => this.cancel(),{signal});
    parent.addEventListener('click',e => {
      if (this.suppress && e.target instanceof Element && this.suppress.contains(e.target)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.suppress = undefined;
      }
    },{signal,capture:true});
    parent.addEventListener('contextmenu',e => {
      const c = this.onGlass(e.target);
      if (c) { e.preventDefault(); this.see(c); }
    },{signal});
  }

  private get synergy() { return this.director.synergy; }
  get seated() { return this.plates.seated; }
  /** Cards are still on their way to their wells. */
  get docking() { return this.plates.dockingTeam; }
  /** (one that is still in the air in pieces cannot be nudged) */
  slabAt(p: PlayerId, i: number) {
    const plate = this.plates.get(slotId(p,i));
    return plate?.pouring ? undefined : plate?.slab;
  }

  get active() { return this.live; }
  get ready() { return this.live && !this.dirty && this.plates.ready; }
  set quick(on: boolean) { this.plates.quick = on; }
  get underPointer() { return this.hover ? this.plates.get(this.hover)?.piece.card : null; }

  /** Teammates' locks update the meters without resetting the local choice. */
  tally(pos: Position, fresh: HTMLElement) {
    const el = this.el;
    if (!this.live || !el?.isConnected || this.pos?.waiting || this.pos?.private) return false;
    for (const selector of ['.mt-strip','.mt-notes','.mt-seal','.mt-rail']) {
      const current = el.querySelector(selector);
      const next = fresh.querySelector(selector);
      if (current && next) current.replaceChildren(...next.childNodes);
    }
    const indicators = el.querySelector<HTMLElement>('[data-rack]:has(.mt-indicators)');
    if (indicators) this.mountKeys(indicators);
    this.pos = pos;
    this.setMachine();
    this.setReadings();
    return true;
  }

  async lift(card: Card, revealed: boolean) {
    const piece = this.plates.borrow(card,this.hover);
    if (piece) return piece;
    // The register can also lend us a card from an off-table formation.
    const slab = await this.d.factory.createReady(card);
    slab.setSealed(!revealed);
    slab.group.position.set(0,PEDESTAL.discTopY+.32,PEDESTAL.z);
    slab.group.rotation.x = -1.32;
    this.d.sm.slabRoot.add(slab.group);
    return {
      slab, revealed,
      putBack() { slab.group.removeFromParent(); slab.dispose(); },
    };
  }

  /** Keep the exact selection, drawer inputs and focus when returning from a replay. */
  bookmark() {
    const { pos, el } = this;
    return () => { if (pos && el) this.show(pos,el); };
  }

  private onGlass(target: EventTarget | null): Card | undefined {
    const key = target instanceof Element && target.closest<HTMLElement>('[data-pin]')?.dataset.pin;
    return key ? this.plates.get(key)?.piece.card ?? undefined : undefined;
  }

  show(pos: Position, el: HTMLElement) {
    this.cancel();
    this.ro.disconnect();
    this.el = el;
    this.filming = false;
    this.pos = pos;
    this.transition = !this.live;
    if (this.transition) {
      this.d.hud.formatBoard(boardState(pos));
      // Re-entry: begin decoding the public rails as soon as the log has
      // caught up, before we measure the HUD and place the 3D mounts.
      const visible = [
        ...pos.hand.map(item => item.card),
        ...pos.sides.flatMap(s => [s.stand?.card, ...(s.team ?? []), ...(s.hand?.map(item => item.card) ?? [])]),
      ].filter((c): c is Card => !!c);
      if (visible.length) void this.d.factory.preload(visible);
    }
    this.live = true;
    this.dirty = true;
    this.size = '';
    this.lit = this.hover = undefined;
    this.machine.over = false;
    this.ro.observe(el.querySelector('.mt-header')!);
    this.ro.observe(this.d.hud.consoleEl);
    const button = el.querySelector<HTMLButtonElement>('.mt-machine')!;
    button.onclick = () => {
      this.machine.engage(isCalm());
      const sound = cabinetCue[pos.device];
      this.d.audio.play(sound.key,{ volume:sound.volume,rate:sound.rate });
      if (!isCalm()) {
        this.d.sm.pedestal.kick(1.7,.64);
        this.d.sm.wave(0,PEDESTAL.z,CATALOG[pos.mode].accent,.6,4.7);
      }
    };
    if (pos.private) {
      this.plates.clear();
      this.synergy.clear();
      this.synergy.root.visible = false;
    }
  }

  private setup() {
    const el = this.el!, pos = this.pos!, d = this.d;
    const w = innerWidth, height = innerHeight;
    const vertical = formFactor() === 'phone-portrait';
    const drawer = d.hud.hasDeck;
    const forward = pos.hand.length > 0;
    const socketNeeded = !pos.panel.focus && (forward || !!pos.stacks || !!(pos.win && !pos.seal));
    const topology = [vertical,drawer,pos.mode,socketNeeded,...players.map(p => rackKey(pos,p))].join(':');
    const changed = topology !== this.surfaceKey;
    this.vertical = vertical;
    el.toggleAttribute('data-drawer',drawer);
    el.toggleAttribute('data-upright',vertical);

    const strip = el.querySelector<HTMLElement>('.mt-strip');
    if (strip) {
      const hasOverflow = strip.scrollWidth > strip.clientWidth + 1;
      strip.tabIndex = hasOverflow ? 0 : -1;
      const current = strip.querySelector('[data-seat="'+strip.dataset.follow+'"]');
      if (current && hasOverflow) {
        const seat = current.getBoundingClientRect(), bar = strip.getBoundingClientRect();
        strip.scrollLeft += seat.left - bar.left + (seat.width-bar.width)/2;
      }
      const edges = () => {
        strip.toggleAttribute('data-before',strip.scrollLeft > 1);
        strip.toggleAttribute('data-after',strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1);
      };
      edges();
      strip.onscroll = hasOverflow ? edges : null;
      strip.onwheel = hasOverflow ? e => {
        if (e.deltaX || !e.deltaY || e.ctrlKey || e.shiftKey) return;
        const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? strip.clientWidth : 1;
        strip.scrollLeft += e.deltaY * unit;
        e.preventDefault();
      } : null;
    }
    const top = drawer ? 0 : el.querySelector<HTMLElement>('.mt-header')!.offsetHeight + 10;
    const bottom = drawer ? 0 : d.hud.consoleEl.offsetHeight + 11;
    const geometry = [vertical,drawer,w,height,top,bottom].join(':');
    this.size = [w,height].join(':');
    if (geometry !== this.layout || this.transition) {
      const view = lens(w,height,vertical,drawer,top,bottom);
      const rig = d.sm.rig;
      rig.handheld = rig.sway = rig.lensShift = 0;
      if (this.transition && !isCalm() && !vertical) void rig.goTo(view,{duration:.56});
      else rig.snap(view);
      this.layout = geometry;
    }
    if (!changed && !this.dirty) return;
    this.sideKeys.hide();
    if (changed) {
      this.surface?.dispose();
      this.surfaceKey = topology;
      const def = CATALOG[pos.mode];
      const k = this.surface = new Workshop(def.ink,def.accent);
      const finish = this.seals.finish(k);
      if (socketNeeded) socket(k,finish);
      for (const p of players) {
        const type = rackKey(pos,p);
        if (type) rack(k,p,type,vertical,finish);
      }
      k.build();
      k.root.traverse(o => {
        if (o instanceof T.Mesh && !o.material.transparent) o.receiveShadow = o.castShadow = true;
      });
      this.root.add(k.root);
      this.surfaceAge = 0;
    }
    this.root.visible = true;
    this.setMachine();
    this.loadPieces(changed && !this.dirty);
    if (this.dirty) {
      this.relink = true;
      this.animateLinks = !this.transition && pos.win === undefined && pos.mode !== 'auction';
      this.synergy.highlight(null,null);
    }
    this.setReadings();
    this.mountPins();
    this.dirty = false;
    this.transition = false;
    el.dataset.board = 'ready';
  }

  private loadPieces(instant: boolean) {
    const pos = this.pos!, v = this.vertical;
    const pieces: Piece[] = [];
    for (const p of players) {
      const s = pos.sides[p];
      if (s.team?.length === 7) s.team.forEach((card,i) => {
        if (card && !lifted(pos,p,i)) pieces.push(well(p,i,card,pos));
      });
      if (s.stand) pieces.push(stand(p,s.stand,pos,v));
      if (s.hand) s.hand.forEach((o,i) => pieces.push(rackCard(p,o,i,s.hand!.length,v)));
    }
    pos.hand.forEach((o,i) => pieces.push(centre(o,i,pos.hand.length,v)));
    this.plates.set(pieces,instant,pos.pending,!!pos.browse,pos.mode === 'auction');
  }

  private setMachine() {
    const pos = this.pos!;
    this.reading = pos.meter;
    this.machine.set(pos,this.vertical);
    const medal = !!pos.win && !pos.seal && pos.sides.some(s => s.winner);
    this.seals.read(pos.stacks,medal,this.vertical,!!pos.panel.focus);
  }

  private setReadings() {
    const pos = this.pos!, { hud, sm } = this.d;
    // A single board transition per move. Announce the turn directly instead
    // of flashing a second, full-width title over the players and scores.
    const state = boardState(pos);
    const text = [CATALOG[pos.mode].name,pos.number,pos.actor,pos.panel.heading].filter(Boolean).join(' · ');
    hud.formatBoard(state,this.announcement !== text ? text : undefined);
    this.announcement = text;
    const c = pos.panel.focus?.vfx.primaryColor ?? CATALOG[pos.mode].accent;
    const label = (p: PlayerId) => {
      const side = pos.sides[p];
      return side.hand && side.rackTitle ? side.rackTitle : side.name;
    };
    const labels = [label(0),label(1)] as const;
    const personal = !pos.private && CATALOG[pos.mode].section === 'versus';
    const key = JSON.stringify([state,pos.turn,c,pos.hand.length,labels,hud.localSeat]);
    if (key !== this.heading || this.transition) {
      this.heading = key;
      sm.setSideLabels(labels,personal ? hud.localSeat : null,personal);
      sm.setTurn(pos.turn);
      for (const p of players) sm.setScore(p,Math.min(7,Math.max(0,pos.sides[p].score ?? 0)));
      sm.pedestal.setGlow('#'+this.focusColor.set(c).getHexString(),1.42,.47);
      sm.pedestal.present(!!pos.hand.length);
      if (pos.win) sm.scoreWave(pos.turn ?? 0,'#ffcb71');
    }
    for (const p of players) for (const i of slots) {
      const slot = sm.slots[p][i]!, s = pos.sides[p];
      const filled = s.team?.length === 7 && !!s.team[i] && !lifted(pos,p,i);
      if (!filled && slot.occupied) slot.release();
      if (this.transition && filled) slot.dock(0);
      slot.occupied = filled;
      const st: SlotState = s.select?.marked?.includes(i) || pos.round === i ? 'swapPick' :
        s.select?.allowed.includes(i) ? 'available' : filled ? 'filled' : !s.team ? 'idle' : 'locked';
      if (slot.state !== st) slot.setState(st);
      this.states[p]![i] = st;
    }
  }

  private mountPins() {
    const el = this.el!, v = this.vertical, pos = this.pos!;
    this.labels = [];
    const pin = (element: HTMLElement, obj: T.Object3D, w: number, h: number, dw: number, dh: number, off = 0, plane: 'xy' | 'xz' = 'xy') => {
      element.style.width = dw + 'px';
      element.style.height = dh + 'px';
      element.style.transformOrigin = '0 0';
      this.labels.push(new Pin(element,obj,w,h,dw,dh,plane,off));
    };
    const anchor = (x: number,y: number,z: number,tilt = -HALF) => {
      const obj = new T.Object3D();
      obj.position.set(x,y,z);
      obj.rotation.set(tilt,v ? -HALF : 0,0,'YXZ');
      return obj;
    };
    for (const element of el.querySelectorAll<HTMLElement>('[data-pin]')) {
      const item = this.plates.get(element.dataset.pin!);
      if (element.hasAttribute('data-well')) {
        // A well stays interactive during flight. Its fixed footprint keeps the
        // new tap from tracking the slab as it arcs over another destination.
        const c = slotCenter(+element.dataset.side! as PlayerId,+element.dataset.well!);
        const obj = anchor(c.x,item ? .145 : .072,c.z);
        obj.rotation.y = 0;
        pin(element,obj,1.16,1.807,174,271);
      } else if (item) {
        const rack = item.piece.key.startsWith('rack-');
        pin(element,item.group,rack && v ? 1.12 : 1.04,1.66,166,266,.07);
      }
    }
    for (const side of el.querySelectorAll<HTMLElement>('[data-rack]')) {
      const p = Number(side.dataset.rack) as PlayerId;
      const w = v ? 4.33 : 5.42, depth = v ? 5.33 : 4.32;
      pin(side,anchor(stationX(p),.29,0),w,depth,v ? 540 : 675,v ? 664 : 540);
      if (pos.sides[p].keys?.length || side.querySelector('.mt-indicators')) this.mountKeys(side);
    }
    const cells = el.querySelector<HTMLElement>('.mt-rail');
    const rail = this.d.hud.roomRail;
    if (cells && rail) pin(cells, rail.glass,14.5,rail.height,1450,62,.008);
    const machine = el.querySelector<HTMLElement>('.mt-machine')!;
    machine.hidden = !this.machine.root.visible;
    if (!machine.hidden) {
      const {x,y,z} = this.machine.root.position;
      const scale = this.machine.root.scale.x;
      pin(machine,anchor(x,y,z,v ? -1.32 : -.83),scale*2.7,scale*2.55,256,240);
    }
    const seal = el.querySelector<HTMLElement>('.mt-seal');
    if (seal) pin(seal,anchor(0,.229,1.9,-1.32),v ? 1.43 : 2.42,v ? 2.52 : .59,v ? 165 : 306,v ? 288 : 76);
    const n = this.el!;
    n.querySelectorAll<HTMLElement>('.mt-hit').forEach(e => e.setAttribute('draggable','false'));
    if (pos.private) el.classList.add('is-private');
  }


  private mountKeys(side: HTMLElement) {
    const p = Number(side.dataset.rack) as PlayerId;
    this.sideBase.position.set(stationX(p),.281,0);
    this.sideBase.rotation.y = this.vertical ? -HALF : 0;
    this.sideKeys.mount(this.sideBase,side,this.vertical ? 4.33 : 5.42,this.vertical ? 5.33 : 4.32);
  }

  aim(slot: number | null): void {
    this.point(slot === null ? null : this.el?.querySelector('[data-slot="' + slot + '"]') ?? null);
  }

  private point(target: EventTarget | null) {
    if (!this.live || this.dirty || !this.pos || !this.el) return;
    const element = target instanceof Element && (this.el.contains(target) || this.d.hud.consoleEl.contains(target))
      ? target.closest<HTMLElement>('button') : null;
    const p = this.pos.turn;
    let key = element?.dataset.pin;
    const slot = element?.dataset.slot ?? element?.dataset.key;
    const i = slot !== undefined && p !== null && this.pos.sides[p].select?.allowed.includes(+slot) ? +slot : undefined;
    if (i !== undefined && p !== null) key = slotId(p,i);
    this.machine.over = !!element?.hasAttribute('data-device');
    if (i === this.lit && key === this.hover) return;
    if (p !== null && this.lit !== undefined) {
      this.d.sm.slots[p][this.lit]!.setState(this.states[p]![this.lit]!);
      this.el.querySelectorAll('.is-aim').forEach(e => e.classList.remove('is-aim'));
    }
    if (i !== this.lit) this.d.hud.previewSlot(i ?? null);
    this.lit = i;
    this.hover = key;
    const aim = i !== undefined && p !== null ? this.d.sm.slots[p][i] : undefined;
    const well = key && this.plates.get(key)?.piece.well;
    this.synergy.highlight(well ? well[0] : null,well ? well[1] : null);
    if (aim) {
      aim.setState('hover');
      for (const e of this.el.querySelectorAll('[data-key="' + i + '"],[data-slot="' + i + '"]')) e.classList.add('is-aim');
      this.d.audio.play('ui_hover',{ volume:.32,pan:tablePan(aim.center.x) });
    } else if (key) this.d.audio.play('ui_hover',{ volume:.24 });
    this.plates.point(key ? this.plates.get(key) : undefined, aim?.center);
  }

  private grab(e: PointerEvent) {
    this.suppress = undefined;
    if (!this.live || this.dirty || !e.isPrimary || e.button !== 0 || !this.el) return;
    const target = (e.target as Element).closest<HTMLElement>('.mt-hit');
    if (!target || !this.el.contains(target)) return;
    this.point(target);
    const spin = target.hasAttribute('data-device');
    const piece = this.plates.get(target.dataset.pin ?? '');
    if (!piece && !spin) return;
    const g: Grip = this.grip = { pointer:e.pointerId, x:e.clientX, y:e.clientY, piece, target, moving:false, spin };
    if (piece?.piece.card && e.pointerType !== 'mouse') {
      const c = piece.piece.card;
      g.hold = window.setTimeout(() => {
        if (this.grip !== g || g.moving) return;
        this.suppress = target;
        this.cancel();
        this.see(c);
      },510);
    }
    if (spin || target.hasAttribute('data-drag')) target.setPointerCapture?.(g.pointer);
  }

  private move(e: PointerEvent) {
    const g = this.grip;
    if (!g || g.pointer !== e.pointerId || !this.pos) return;
    const dx = e.clientX-g.x;
    if (!g.moving && Math.hypot(dx,e.clientY-g.y) < 7) return;
    clearTimeout(g.hold);
    if (!g.spin && !g.target.hasAttribute('data-drag')) return;
    g.moving = true;
    if (g.spin) {
      this.machine.active = true;
      this.machine.rotate(dx*.024);
      g.x = e.clientX;
      return;
    }
    const p = this.pos.turn;
    if (p === null || !g.piece) return;
    this.ndc.set(e.clientX/innerWidth*2-1,1-e.clientY/innerHeight*2);
    this.ray.setFromCamera(this.ndc,this.d.sm.rig.camera);
    const point = this.ray.ray.intersectPlane(this.plane,this.cursor);
    if (!point) return;
    this.plates.carry(g.piece,point);
    g.target.classList.add('is-held');
    const candidate = this.d.sm.pickSlot(this.ndc);
    const key = document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-key]');
    const match = candidate?.player === p ? this.el?.querySelector('[data-slot="'+candidate.index+'"]') : null;
    this.point(key ?? match ?? null);
  }

  private release(e: PointerEvent) {
    const g = this.grip;
    if (!g || g.pointer !== e.pointerId || !this.pos) return;
    const { turn:p, sides } = this.pos;
    const dest = this.lit;
    const action = p === null ? undefined : sides[p].select;
    const source = g.target.dataset.drag;
    if (g.moving) this.suppress = g.target;
    const legal = g.moving && !g.spin && !!action && dest !== undefined && action.allowed.includes(dest);
    this.cancel(legal && !!action.drop);
    if (!legal) return;
    if (action.pair && source && +source !== dest) action.pair(+source,dest);
    else if (action.drop) action.choose(dest,source ? +source : undefined);
  }

  private cancel(placed = false) {
    const g = this.grip;
    if (!g) return;
    this.grip = undefined;
    clearTimeout(g.hold);
    if (g.target.hasPointerCapture?.(g.pointer)) g.target.releasePointerCapture(g.pointer);
    g.target.classList.remove('is-held');
    this.plates.release(placed);
    this.machine.active = false;
    this.point(null);
  }

  frame(now: number) {
    const dt = this.now ? Math.max(0,Math.min(.06,(now-this.now)/1000)) : .016;
    this.now = now;
    if (this.filming) { this.plates.frame(dt); return; }
    if (!this.live || !this.el) return;
    if (this.dirty || this.size !== innerWidth+':'+innerHeight) this.setup();
    this.plates.frame(dt);
    if (this.relink && !this.plates.dockingTeam) {
      this.relink = false;
      const pos = this.pos!;
      this.synergy.root.visible = !pos.private;
      for (const p of players) {
        const fresh = this.synergy.sync(p,linksFor(pos.sides[p]),this.animateLinks && !isCalm());
        if (fresh.length && this.animateLinks) this.d.hud.synergyFormed(p,fresh);
      }
    }
    if (this.pos?.meter !== this.reading) this.setMachine();
    this.machine.step(dt,isCalm());
    this.seals.step(dt,isCalm());
    this.sideKeys.frame(dt);
    if (this.surface && this.surfaceAge < 1) {
      this.surfaceAge = isCalm() ? 1 : Math.min(1,this.surfaceAge+dt*2.5);
      this.surface.root.position.y = .19*(1-this.surfaceAge)**2;
    }
    setView(this.d.sm.rig.camera);
    const {x,y} = hudOffset(this.parent);
    if (this.pos?.room) this.d.hud.roomRail?.root.updateWorldMatrix(true,false);
    for (const pin of this.labels) pin.place(x,y);
  }

  suspend(keepTeams = false) {
    this.cancel();
    this.ro.disconnect();
    this.filming = false;
    this.live = false;
    this.relink = false;
    this.synergy.highlight(null,null);
    if (!keepTeams) this.synergy.clear();
    this.root.visible = false;
    this.plates.visible(false,!keepTeams);
    this.heading = '';
    this.announcement = '';
    const sm = this.d.sm;
    sm.pedestal.present(false);
    for (const row of sm.slots) for (const slot of row) {
      if (slot.occupied) { slot.release(); slot.occupied = false; }
      slot.setState('idle');
    }
    sm.resetScore();
    sm.setTurn(null);
  }

  /** The player's last placement lands before the camera follows the next
   * entrance. Leave both teams in their wells behind the close-up. */
  background(teams: Team[]) {
    this.suspend(true);
    if (!this.pos || !teams.length) return;
    const pieces: Piece[] = [];
    for (const p of players) {
      const team = teams[p];
      this.synergy.sync(p,linksFor({ name:'',team }),false);
      if (team?.length !== 7) continue;
      team.forEach((card,i) => {
        if (!card) return;
        const c = slotCenter(p,i);
        const piece = well(p,i,card,this.pos!);
        piece.hot = piece.dim = piece.publicScore = false;
        piece.at.copy(c);
        pieces.push(piece);
        const slot = this.d.sm.slots[p][i]!;
        slot.occupied = true;
        slot.setState('filled');
        // (whoever is still on the way closes the jaws on landing)
        if (this.plates.get(slotId(p,i))?.piece.card === card) slot.dock(0);
      });
    }
    this.plates.set(pieces,false);
    this.filming = true;
  }

  /** Direct hand-off at both ends of a shot. The played slab becomes the
   * duellist and returns to its well after the camera withdraws. */
  take(p: PlayerId, i: number, card: Card) { return this.plates.take(slotId(p,i),card); }
  receive(card: Card, slab: Slab, well?: [PlayerId, number]) {
    this.plates.receive(card, slab, well && slotId(...well));
  }

  dispose() {
    this.suspend();
    this.synergy.root.visible = true;
    this.d.sm.setSideLabels(null);
    this.bound.abort();
    this.labels = [];
    this.plates.clear();
    this.seals.dispose();
    this.machine.dispose();
    this.sideKeys.dispose();
    this.surface?.dispose();
    this.root.removeFromParent();
  }
}
