import * as T from 'three/webgpu';
import type { DirectorDeps, MatchDirector } from '../../../game/MatchDirector';
import type { Slab } from '../../../engine/SlabFactory';
import type { Card } from '../../../game/modes/match';
import { PEDESTAL, PLAYER_COLORS, tablePan, type PlayerId } from '../../../engine/layout';
import { physics } from '../../../engine/Physics';
import { killSlabTweens } from '../../../game/tableFx';
import { flyCard, landCard } from '../../../vfx/cards/fly';
import { isCalm } from '../../hud/motion';
import type { Seals } from './Fittings';

export interface Pose {
  at: T.Vector3;
  q: T.Quaternion;
  size: number;
}
export interface Piece extends Pose {
  key: string;
  card: Card | null;
  packet?: boolean;
  well?: [PlayerId, number];
  hot?: boolean;
  dim?: boolean;
  publicScore?: boolean;
  hand?: boolean;
}

export function pose(x: number, y: number, z: number, size: number, pitch: number, yaw = 0, roll = 0): Pose {
  return {
    at: new T.Vector3(x,y,z), size,
    q: new T.Quaternion().setFromEuler(new T.Euler(pitch,yaw,roll,'YXZ')),
  };
}

interface Flight extends Pose {
  end: Piece;
  elapsed: number;
  length: number;
  height: number;
  landing: boolean;
  /** Turns about its long axis on the way. */
  turn?: number;
}

export interface Plate {
  group: T.Group;
  piece: Piece;
  slab?: Slab;
  cover?: T.Group;
  reveal?: number;
  opening?: boolean;
  flight?: Flight;
  /** The slab is on its way to its well, in pieces: the mount is already there. */
  pouring?: boolean;
  throw?: AbortController;
  hover: number;
  disposed: boolean;
}

/** A hand is dealt out of the iris of the pedestal, and what nobody chose goes back down it. */
const DEAL = { every: .055, length: .58, height: .85, size: .2 };
const RETURN = { length: .4, height: .5, size: .16 };

const spin = new T.Quaternion();
const angles = new T.Euler();
const align = new T.Vector3();
const along = new T.Vector3();

/** Each slab has exactly one owner, even while its portrait is being printed.
 * A decision reuses the other thirteen slabs. Moving a hand to a well changes
 * the destination, never the object or the texture. */
export class Plates {
  private live = new Map<string, Plate>();
  private readonly queue = new Map<Plate, { card: Card; start: number }>();
  private readonly rack = new Map<Card,Slab>();
  private printing = 0;
  private clock = 0;
  private lift?: Plate;
  private drag?: Plate;
  private dropped?: Plate;
  private pending = false;
  private aim = new T.Vector3();
  private held = new T.Vector3();
  private lean = 0;
  private docking = false;
  /** The short presentation: cards go straight to their wells. */
  quick = false;
  private leaving: Plate[] = [];
  private dealt = 0;

  constructor(private readonly d: DirectorDeps, private readonly director: MatchDirector, private readonly seals: Seals) {}

  get(key: string) { return this.live.get(key); }
  get dockingTeam() {
    for (const item of this.live.values()) if (item.piece.well && (item.flight || item.pouring || item.throw)) return true;
    return false;
  }
  get seated() {
    return [...this.live.values()].flatMap(item =>
      item.piece.well && item.slab && item.group.visible ? [item.slab] : []);
  }

  /** Transfer the exact slab under the camera into a facing or into a hand.
   * Keep the same portrait, gilt, prepared footer and material uniforms. */
  receive(card: Card, slab: Slab, key = 'entrance') {
    const old = this.live.get(key);
    if (old) this.remove(old);
    killSlabTweens(slab);
    const group = new T.Group();
    group.name = 'Lastra · ' + card.id;
    this.d.sm.slabRoot.add(group);
    if (slab.group.parent !== this.d.sm.slabRoot) this.d.sm.slabRoot.attach(slab.group);
    group.position.copy(slab.group.position);
    group.quaternion.copy(slab.group.quaternion);
    group.scale.copy(slab.group.scale);
    group.add(slab.group);
    slab.group.position.setScalar(0);
    slab.group.quaternion.identity();
    slab.group.scale.setScalar(1);
    slab.group.visible = true;
    slab.body.position.setScalar(0);
    slab.body.rotation.set(0,0,0);
    slab.body.scale.setScalar(1);
    slab.dim.value = 0;
    const piece = { card, key, at:group.position.clone(), q:group.quaternion.clone(), size:group.scale.x };
    this.live.set(key,{ group, piece, slab, hover:0, disposed:false });
    group.visible = false;
  }

  take(key: string, c: Card) {
    const item = this.live.get(key);
    if (!item) return;
    if (item.pouring) landCard(item.slab!);
    if (!item.slab || item.piece.card !== c) { item.group.visible = false; return; }
    this.live.delete(key);
    const slab = item.slab;
    this.uncover(item);
    this.d.sm.slabRoot.attach(slab.group);
    item.slab = undefined;
    this.remove(item);
    slab.dim.value = 0;
    slab.caseLight.value = .6;
    return slab;
  }

  /** Hand the real piece to InspectController, under the same unscaled root
   * used in classic play. Its own mount can finish travelling while it's up. */
  borrow(c: Card, preferred?: string) {
    const same = (v: Plate) => v.piece.card === c && v.group.visible && !!v.slab;
    const over = preferred && this.live.get(preferred);
    const source = over && same(over) ? over : [...this.live.values()].find(same);
    if (!source?.slab) return;
    const { slab,group } = source;
    landCard(slab);
    this.uncover(source);
    const origin = slab.group.position.clone(), rotation = slab.group.quaternion.clone(), size = slab.group.scale.clone();
    this.d.sm.slabRoot.attach(slab.group);
    slab.dim.value = 0;
    return {
      slab, revealed:!!source.piece.publicScore,
      putBack() {
        slab.group.removeFromParent();
        if (source.disposed) return;
        group.add(slab.group);
        slab.group.position.copy(origin);
        slab.group.quaternion.copy(rotation);
        slab.group.scale.copy(size);
      },
    };
  }
  get ready() {
    for (const item of this.live.values()) if (item.piece.card && (!item.slab || item.cover)) return false;
    return true;
  }

  private create(piece: Piece, packet?: Plate): Plate {
    const group = piece.card ? new T.Group() : this.seals.cover();
    group.name = 'Lastra · ' + (piece.card?.id ?? 'sigillata');
    this.d.sm.slabRoot.add(group);
    const item: Plate = { group, piece, hover: 0, disposed: false };
    const c = piece.card;
    if (c) {
      // Slow portrait loads never leave an empty mount, or expose a previous
      // player's face. Cards still in flight have their own physical reverse.
      if (packet) {
        // The sealed slab is now the reverse of the incoming card. Only the
        // committed move gives us its identity, so decoding starts here.
        item.piece = packet.piece;
        item.opening = true;
        packet.disposed = true;
        group.position.copy(packet.group.position);
        group.quaternion.copy(packet.group.quaternion);
        group.scale.copy(packet.group.scale);
        item.cover = packet.group;
        item.cover.position.set(0,0,0);
        item.cover.quaternion.identity();
        item.cover.scale.setScalar(1);
        item.cover.visible = true;
      } else item.cover = this.seals.cover();
      group.add(item.cover);
      const cached = this.rack.get(c);
      if (cached) {
        this.rack.delete(c);
        this.mount(item,cached,this.clock);
      } else this.queue.set(item,{card:c,start:this.clock});
    }
    if (!packet) {
      group.scale.setScalar(piece.size);
      group.position.copy(piece.at);
      group.quaternion.copy(piece.q);
    }
    return item;
  }

  /** WebGPU serialises precompiles. A seat can change twice while a single
   * portrait is decoding, so only submit work for mounts still on the table.
   * Deal the hand first. A full rail can never queue fourteen old compiles
   * ahead of the next lot, especially during reconnect or a fast replay. */
  private printNext() {
    if (!this.queue.size || this.printing >= 4) return;
    const jobs = [...this.queue].sort(([a],[b]) => Number(!!b.piece.hand) - Number(!!a.piece.hand));
    for (const [item, job] of jobs) {
      if (this.printing >= 4) break;
      this.queue.delete(item);
      this.printing++;
      void this.d.factory.createReady(job.card).then(slab => {
        if (item.disposed) { slab.dispose(); return; }
        this.mount(item,slab,job.start);
      }).catch(e => {
        if (!item.disposed) console.warn('[Tavolo] Impossibile preparare la lastra',e);
      }).finally(() => { this.printing--; });
    }
  }

  private mount(item: Plate, slab: Slab, start: number) {
    item.slab = slab;
    slab.setSealed(!item.piece.publicScore);
    item.group.add(slab.group);
    if (isCalm() || !item.opening && (this.clock-start < .085 || !item.piece.hand)) this.uncover(item);
    else {
      slab.group.visible = false;
      item.reveal = 0;
    }
    if (!isCalm() && item.piece.hand) slab.sweep(.52,.92);
  }

  /** Only publicly placed cards can return to this rack. Keep one recently
   * viewed team between bids; a private hand never enters the rack. */
  private storePublic(card: Card, slab: Slab) {
    slab.group.removeFromParent();
    slab.group.position.setScalar(0);
    slab.group.quaternion.identity();
    slab.group.scale.setScalar(1);
    slab.group.visible = true;
    slab.body.position.setScalar(0);
    slab.body.rotation.set(0,0,0);
    slab.body.scale.setScalar(1);
    slab.dim.value = 0;
    this.rack.get(card)?.dispose();
    this.rack.delete(card);
    this.rack.set(card,slab);
    if (this.rack.size > 7) {
      const first = this.rack.keys().next().value!;
      this.rack.get(first)!.dispose();
      this.rack.delete(first);
    }
  }

  private clearRack() {
    for (const slab of this.rack.values()) slab.dispose();
    this.rack.clear();
  }

  private uncover(item: Plate) {
    item.cover?.removeFromParent();
    item.cover = undefined;
    item.opening = false;
    if (item.reveal !== undefined && item.slab) {
      item.slab.group.visible = true;
      item.slab.group.rotation.y = 0;
      item.reveal = undefined;
    }
  }

  private remove(item: Plate, rotate = false) {
    this.queue.delete(item);
    item.disposed = true;
    item.throw?.abort();
    physics.release(item.group);
    item.group.removeFromParent();
    if (item.slab) {
      landCard(item.slab);
      killSlabTweens(item.slab);
      if (rotate && item.piece.well && item.piece.card && item.slab.group.parent === item.group)
        this.storePublic(item.piece.card,item.slab);
      else item.slab.dispose();
    }
  }

  /** What nobody chose goes back where it came from. */
  private dismiss(item: Plate) {
    const { group: g } = item;
    const size = item.piece.size * RETURN.size;
    item.flight = {
      at: g.position.clone(), q: g.quaternion.clone(), size: g.scale.x,
      end: { ...item.piece, at: new T.Vector3(PEDESTAL.x,PEDESTAL.discTopY-.3,PEDESTAL.z), size },
      elapsed: 0, length: RETURN.length, height: RETURN.height, landing: false, turn: 1,
    };
    item.piece = item.flight.end;
    this.leaving.push(item);
    this.d.sm.pedestal.kick(4,.6);
  }

  /** A card comes apart the way its character would and pours into its well. It keeps low: the next hand is already up. */
  private pour(item: Plate, end: Piece): boolean {
    const { slab, group } = item;
    const { vfx, sm } = this.d;
    if (!slab || item.cover || !vfx || this.quick) return false;
    const [player,slot] = end.well!;
    sm.slabRoot.attach(slab.group);
    this.light(slab,end,0);
    this.d.factory.primeFooter(slab);
    sm.slots[player][slot]!.occupied = true;
    const home = () => {
      group.add(slab.group);
      slab.group.position.set(0,0,0);
      slab.group.quaternion.identity();
      slab.group.scale.setScalar(1);
    };
    let docked = false;
    const flight = flyCard(vfx,slab,player,slot,{
      mark: PLAYER_COLORS[player], near: true,
      onLand: () => {
        docked = true;
        if (!item.disposed && end.card) this.director.landed(slab,end.card,player,slot);
      },
      onRest: () => {
        item.pouring = false;
        physics.seat(slab.group);
        if (item.disposed) return;
        home();
        if (!docked) this.land(item,false);
      },
    });
    if (!flight) { home(); return false; }
    // (now, not with the leap: the table may raise the stage for the next hand in this very tick)
    sm.pedestal.launch(1);
    item.pouring = true;
    item.flight = undefined;
    return true;
  }

  private target(item: Plate, end: Piece, fresh: boolean, immediate: boolean) {
    const { group: g, piece: last } = item;
    const different = end.key !== last.key || !end.at.equals(last.at) || end.size !== last.size || !end.q.equals(last.q);
    const wasDocked = last.well && end.well && last.key === end.key;
    if (item.pouring && (different || immediate)) {
      // sent elsewhere in mid-air: it goes on from where its pieces are, not from the well they were bound for
      const { position, quaternion, scale } = item.slab!.group;
      g.position.copy(position);
      g.quaternion.copy(quaternion);
      g.scale.copy(scale);
      landCard(item.slab!);
    }
    item.piece = end;
    item.slab?.setSealed(!end.publicScore);
    if (!fresh && !different && !immediate && item !== this.drag) return;
    item.throw?.abort();
    item.throw = undefined;
    physics.release(g);
    // (without motion whoever comes here has docked already)
    // the well it leaves opens, and so does the one it is bound for: the card it held has just gone
    if (!wasDocked && !fresh && !immediate) for (const well of [last.well, end.well]) if (well) this.d.sm.slots[well[0]][well[1]]!.release();
    // the teams change sides at every turn of an auction: they cross whole, all together
    const crossing = !!last.well && !!end.well && last.well[0] !== end.well[0];
    const landing = !fresh && !!end.well && !wasDocked;
    const dealt = fresh && !immediate && !end.well;
    if (fresh && !immediate) {
      if (end.well) {
        g.position.y += .41;
        g.rotation.z += .06;
      } else {
        g.position.set(PEDESTAL.x,PEDESTAL.discTopY-.1,PEDESTAL.z);
        g.scale.multiplyScalar(DEAL.size);
        g.visible = false;
      }
    }
    if (landing && !immediate && !crossing && this.pour(item,end)) {
      this.docking = true;
      return;
    }
    // where it cannot come apart it is thrown whole, as in the classic draft
    if (landing && !immediate && !crossing && item.slab && end.well && end.card && !item.opening) {
      this.uncover(item);
      const [p,i] = end.well;
      item.flight = undefined;
      const shot = item.throw = new AbortController();
      this.d.factory.primeFooter(item.slab);
      const anchor = this.d.sm.slots[p][i]!;
      anchor.occupied = true;
      anchor.flare(1.14, .37);
      void this.director.placeSlab(item.slab, end.card, p, i, g, shot.signal, last.well?.[1])
        .finally(() => { if (item.throw === shot) item.throw = undefined; });
      return;
    }
    const length = immediate ? 0 : dealt ? DEAL.length : fresh ? .4 : landing ? .55 : end.key === last.key ? .255 : .465;
    item.flight = {
      at: g.position.clone(), q: g.quaternion.clone(), size: g.scale.x, end,
      elapsed: dealt ? -DEAL.every*this.dealt++ : 0, length,
      height: landing ? 1.24 : dealt ? DEAL.height : fresh ? .18 : !end.well && end.hand ? .125 : .42,
      landing, turn: dealt ? 1 : 0,
    };
    if (dealt && this.dealt === 1) this.d.sm.pedestal.kick(5,.7);
    if (landing && !immediate && !this.docking) {
      this.docking = true;
      this.d.audio.play('card_whoosh', { volume: .36, pan: tablePan(g.position.x), panEnd: tablePan(end.at.x) });
      this.d.sm.pedestal.launch(1);
    }
    if (end.hot && !last.hot && !immediate) item.slab?.sweep(.55,1.05);
    if (!length) this.tick(item,0,true);
  }

  /** `rotate`: public cards leaving the table wait in the rack. `kept`: whatever leaves the table belongs to somebody,
   * and nothing goes back to the archive (an auction). */
  set(pieces: Piece[], instant: boolean, pending = false, rotate = false, kept = false) {
    if (!rotate && this.rack.size) this.clearRack();
    this.pending = pending;
    this.docking = false;
    this.dealt = 0;
    const next = new Map<string,Plate>();
    const old = new Set(this.live.values());
    const same = (i: Plate, p: Piece) => i.piece.card === p.card;
    const bind = (p: Piece, item?: Plate) => {
      if (item) old.delete(item);
      const entry = item ?? this.create(p);
      next.set(p.key,entry);
      // who is still to be dealt shows itself when its turn comes
      entry.group.visible = true;
      this.target(entry,p,!item,instant || isCalm());
    };
    // Two cards can leave the pedestal at once. The known face already has
    // a matching mount. The only new face assigned to a well opens the seal.
    const packet = [...old].find(i => i.piece.packet);
    if (packet) {
      const known = new Set([...old].map(i => i.piece.card));
      const opening = pieces.find(p => p.well && p.card && !known.has(p.card));
      if (opening) {
        old.delete(packet);
        bind(opening,this.create(opening,packet));
      }
    }
    // Now reserve exact matches. A card can also appear on the central
    // spindle and in a comparison rack; never steal its stationary copy.
    for (const p of pieces) {
      const current = this.live.get(p.key);
      if (current && old.has(current) && same(current,p)) bind(p,current);
    }
    for (const p of pieces) {
      if (next.has(p.key)) continue;
      const candidates = [...old].filter(i => same(i,p));
      // The selected card may also have an enlarged copy on the pedestal.
      // Prefer the piece the player actually moved, even on a delayed turn.
      const match = candidates.find(i => i === (this.drag ?? this.dropped)) ??
        candidates.find(i => i.piece.key.startsWith('hand')) ?? candidates[0];
      bind(p,match);
    }
    // a card can be there twice, in the rack and enlarged: once it has its place the other copy is no longer needed
    const placed = new Set(pieces.flatMap(p => p.card && !p.key.startsWith('rack') ? [p.card] : []));
    for (const i of old) {
      const twin = !!i.piece.card && placed.has(i.piece.card);
      if (instant || kept || rotate || twin || isCalm() || i.piece.well || !i.group.visible) this.remove(i,rotate);
      else this.dismiss(i);
    }
    this.live = next;
    this.lift = this.drag = undefined;
    // The relay can take several frames to confirm a move. Keep the piece
    // at the drop point until the new owner or the cancellation arrives.
    if (!pending || this.dropped?.disposed) this.dropped = undefined;
    this.d.factory.trim(new Set([...pieces,...this.leaving.map(i => i.piece)].flatMap(p => p.card ? [p.card.imagePath] : [])));
  }

  point(item?: Plate, at?: T.Vector3) {
    this.lift = item;
    if (at) this.aim.copy(at);
    this.lean = at ? 1 : 0;
  }

  carry(item: Plate, v: T.Vector3) {
    if (item.pouring) landCard(item.slab!);
    this.drag = item;
    this.held.copy(v);
  }

  release(placed: boolean) {
    const item = this.drag;
    this.dropped = placed ? item : undefined;
    if (item) this.target(item,item.piece,false,isCalm());
    this.drag = undefined;
  }

  private land(item: Plate, animate: boolean) {
    const dest = item.piece.well;
    if (!dest) return;
    const [p,i] = dest;
    const { sm } = this.d;
    const col = item.piece.card!.vfx.primaryColor;
    sm.dock(p,i,col,animate ? .78 : 0);
    if (!animate) return;
    sm.slots[p][i]!.flare(1.48,.46);
    sm.rig.kick((p ? 1 : -1)*.025,.014,0);
    item.slab?.sweep(.65,.94);
    this.d.audio.play('card_place',{ volume: .34, rate: 1.08, pan: tablePan(item.piece.at.x) });
  }

  /** The light of the place a card is in, or bound for: the pieces in the air take it from the slab they stand in for. */
  private light(slab: Slab, p: Piece, h: number) {
    slab.caseLight.value = (p.hot ? 1.1 : .62) + .58*h;
    slab.dim.value = (p.dim ? .41 : 0) * (1-h);
  }

  private tick(item: Plate, dt: number, calm: boolean) {
    const { group: g, piece: p, slab, flight: f } = item;
    const selected = this.lift === item || this.drag === item;
    if (item.reveal !== undefined && item.cover && slab) {
      item.reveal += dt;
      const duration = item.opening ? .47 : .31;
      if (calm || !item.opening && !p.hand || item.reveal >= duration) this.uncover(item);
      else {
        const k = T.MathUtils.smoothstep(item.reveal,0,duration);
        item.cover.rotation.y = -k*Math.PI;
        item.cover.visible = k < .5;
        slab.group.visible = !item.cover.visible;
        slab.group.rotation.y = (1-k)*Math.PI;
      }
    }
    item.hover = calm ? Number(selected) : T.MathUtils.damp(item.hover,Number(selected),15,dt);
    const h = item.hover;
    if (slab && (slab.group.parent === g || item.pouring)) this.light(slab,p,h);
    if (item.throw) return;
    if (this.drag === item || this.pending && this.dropped === item) {
      g.position.lerp(this.held,calm ? 1 : 1-Math.exp(-dt*38));
      g.scale.setScalar(T.MathUtils.damp(g.scale.x,1.09,21,dt));
      return;
    }
    if (f) {
      f.elapsed += dt;
      if (f.elapsed < 0 && !calm) return;
      g.visible = true;
      const u = calm || !f.length ? 1 : Math.min(1,f.elapsed/f.length);
      const k = f.landing ? T.MathUtils.smoothstep(u,0,.94) : 1-(1-u)**3;
      g.position.lerpVectors(f.at,p.at,k);
      const arc = 4*u*(1-u);
      g.position.y += f.height*arc;
      g.quaternion.slerpQuaternions(f.q,p.q,k);
      const bank = f.landing ? Math.sign(p.at.x-f.at.x)*-.23 : .045;
      g.quaternion.multiply(spin.setFromEuler(angles.set(.12*arc,bank*arc+(f.turn ?? 0)*(1-k)*Math.PI*2,bank*arc*.52)));
      g.scale.setScalar(T.MathUtils.lerp(f.size,p.size,k));
      if (u < 1) return;
      this.land(item,f.landing && !calm);
      item.flight = undefined;
    }
    g.position.copy(p.at);
    g.quaternion.copy(p.q);
    g.scale.setScalar(p.size);
    if (calm) return;
    if (p.hand) {
      g.position.y += Math.sin(this.clock*1.7+p.at.x)*.025;
      g.scale.multiplyScalar(1+h*.052);
      g.position.y += .074*h;
    } else g.position.y += .045*h;
    if ((p.hot || p.key === 'hand-0' && this.live.get('hand-1') === undefined) && this.lean && p.hand) {
      along.subVectors(this.aim,p.at);
      align.set(Math.min(.09,Math.max(-.09,-along.z*.03)),Math.atan2(along.x,10)*.24,-along.x*.01);
      g.quaternion.multiply(spin.setFromEuler(angles.set(align.x,align.y,align.z)));
      g.position.x += along.x*.024;
    }
  }

  frame(dt: number) {
    const calm = isCalm();
    this.clock += dt;
    this.printNext();
    for (const item of this.live.values()) this.tick(item,dt,calm);
    for (const item of this.leaving) this.tick(item,dt,calm);
    if (this.leaving.some(i => !i.flight)) this.gone(i => !i.flight);
  }

  private gone(over: (i: Plate) => boolean = () => true) {
    for (const item of this.leaving) if (over(item)) this.remove(item);
    this.leaving = this.leaving.filter(i => !i.disposed);
  }

  /** `land`: whoever is still in the air is put down at once. Otherwise they finish their flight. */
  visible(on: boolean, land = true) {
    if (!on) this.gone();
    for (const item of this.live.values()) {
      if (!on && land) {
        if (item.pouring) landCard(item.slab!);
        item.throw?.abort();
        item.throw = undefined;
      }
      item.group.visible = on;
    }
  }

  clear() {
    this.pending = false;
    this.gone();
    for (const item of this.live.values()) this.remove(item);
    this.live.clear();
    this.clearRack();
    this.drag = this.lift = this.dropped = undefined;
  }
}
