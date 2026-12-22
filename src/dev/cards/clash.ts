import gsap from 'gsap';
import * as THREE from 'three/webgpu';
import { ROSTER, getCharacter, type EntranceArchetype } from '../../data/roster';
import { BOARD, FACE_YAW, duelAnchor, slotCenter, type PlayerId } from '../../engine/layout';
import type { Slab } from '../../engine/SlabFactory';
import { HANG, Showdown } from '../../game/Showdown';
import { approach } from '../../game/duelShots';
import { killSlabTweens } from '../../game/tableFx';
import type { SynergyEngine } from '../../game/SynergyEngine';
import type { HUDController } from '../../ui/HUDController';
import type { LabFunction } from '../cardsLab';

/**
 * The duel from the charge to the seats (the blow falls at 0.37 s), without its HUD: grey boxes stand for the counters
 * and the backboard.
 *
 *   scene:<archetype>[@<winner>[+<loser>]][:<level>[:<loser's player><slot>]]      e.g. scene:slash@guts+frieren:1:13
 *   scene:scar:<archetype>…      the same, then the table as the players see it
 *   scene:twice:<archetype>…     beaten twice: it rises with its first scar and goes home with another
 *   scene:quit<ms>:<archetype>…  the same, dropped half way
 *
 * A winner breaks it in the way of its own nature: with a name, the archetype of the key is not read.
 */
interface Inside {
  clash(pair: readonly [Slab, Slab], winner: PlayerId, level: 0 | 1 | 2): Promise<void>;
  settle(index: number, winner: PlayerId | null): Promise<void>;
  broken: unknown;
}

const wait = (seconds: number): Promise<void> => new Promise((r) => gsap.delayedCall(seconds, () => r()));

export const lab: LabFunction = async ({ sm, vfx, factory, tableSlabs }, args) => {
  const [, quit, then, head = 'slash', rest = ''] = /^(?:quit(\d+):|(scar|twice):)?([^:]*):?(.*)$/.exec(args) ?? [];
  const [by, who = ''] = head.split('@') as [EntranceArchetype, string?];
  const [levelArg = '0', seat = '12'] = rest.split(':');
  const level = Number(levelArg) as 0 | 1 | 2;
  const loser = Number(seat[0]) as PlayerId;
  const slot = Number(seat[1]);
  const winner = (1 - loser) as PlayerId;
  const [strong, weak] = who.split('+');
  const first = (strong && getCharacter(strong)) || ROSTER.find((c) => c.vfx.archetype === by && c.rarity !== 'mythic') || ROSTER[0]!;
  const second = (weak && getCharacter(weak)) || getCharacter('frieren')!;
  const people = loser === 0 ? [second, first] : [first, second];
  await factory.preload(people);

  const at = new THREE.Vector3();
  const pair = people.map((c) => {
    const slab = factory.create(c);
    sm.slabRoot.add(slab.group);
    return slab;
  }) as [Slab, Slab];
  const face = (): void => pair.forEach((slab, p) => {
    killSlabTweens(slab);
    duelAnchor(p as PlayerId, slab.group.position);
    slab.group.rotation.set(0, p ? -FACE_YAW : FACE_YAW, 0);
    slab.setDim(0, 0);
  });
  face();
  const hidden = tableSlabs.filter((s) => ([0, 1] as PlayerId[]).some((p) => s.group.position.distanceTo(slotCenter(p, slot, at)) < 0.3));
  for (const s of hidden) s.group.visible = false;

  const props = new THREE.Group();
  const grey = new THREE.MeshStandardNodeMaterial({ color: '#23272b', roughness: 0.6, metalness: 0.4 });
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, lean = 0): void => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), grey);
    mesh.position.set(x, y, z);
    mesh.rotation.x = lean;
    props.add(mesh);
  };
  for (const p of [0, 1] as PlayerId[]) box(1, 0.38, 0.1, duelAnchor(p, at).x, 0.39, 1);
  box(BOARD.W, BOARD.H, 0.1, 0, BOARD.y + BOARD.middle * Math.cos(BOARD.lean), BOARD.z - BOARD.middle * Math.sin(BOARD.lean) - 0.05, -BOARD.lean);
  sm.scene.add(props);

  const nothing = (): void => {};
  const hud = { boardStands: true, strikeBoard: nothing, hushWord: nothing } as unknown as HUDController;
  const rows: [(Slab | null)[], (Slab | null)[]] = [Array<Slab | null>(7).fill(null), Array<Slab | null>(7).fill(null)];
  for (const p of [0, 1] as PlayerId[]) rows[p][slot] = pair[p];
  const show = new Showdown(vfx, hud, {} as SynergyEngine, rows);
  const inside = show as unknown as Inside;

  sm.rig.snap('showdown');
  sm.setAmbience(level === 2 ? 0.35 : 0.72, 0);
  const look = vfx.scope();
  vfx.rm.setLens(sm.rig.focusDistance, 2, 1);
  look.onUpdate((dt) => vfx.rm.setLens(sm.rig.focusDistance, dt, sm.rig.aperture));
  let gone = false;
  const fight = async (): Promise<void> => {
    await inside.clash(pair, winner, level);
    if (gone) return;
    await wait(inside.broken ? HANG.after[level] : 0.4);
    if (gone) return;
    const home = inside.settle(slot, winner);
    gsap.delayedCall(HANG.home[level ? 1 : 0], () => {
      if (gone) return;
      if (then === 'scar') {
        void sm.rig.goTo('idle', { duration: 0.7 });
        sm.rig.level(0.7);
      } else sm.rig.frame(approach(1), { duration: 0.5, ease: 'sine.inOut' });
    });
    await home;
  };
  void fight().then(async () => {
    if (then !== 'twice' || gone) return;
    face();
    sm.rig.snap('showdown');
    await wait(0.4);
    if (!gone) await fight();
  });
  if (quit) gsap.delayedCall(Number(quit) / 1000, () => {
    gone = true;
    vfx.doubles?.clear();
    show.reset();
  });
  return {
    duration: then === 'twice' ? 8 : 4,
    kind: `${first.vfx.archetype}, ${inside.broken ? 'in pieces' : 'whole'}`,
    dispose() {
      gone = true;
      vfx.doubles?.clear();
      show.reset();
      look.dispose();
      sm.scene.remove(props);
      for (const m of props.children as THREE.Mesh[]) m.geometry.dispose();
      grey.dispose();
      for (const s of pair) s.dispose();
      for (const s of hidden) s.group.visible = true;
      for (const p of [0, 1] as PlayerId[]) {
        sm.slots[p][slot]!.setState(slot < 4 ? 'filled' : 'idle');
        if (slot > 3) sm.slots[p][slot]!.release();
      }
      sm.setAmbience(1, 0);
      sm.rig.snap('idle');
    },
  };
};
