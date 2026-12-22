import * as THREE from 'three/webgpu';
import { PRESENT_SCALE, presentationPose, slotCenter, tablePan, type PlayerId } from '../engine/layout';
import type { SceneManager } from '../engine/SceneManager';
import type { Slab, SlabFactory } from '../engine/SlabFactory';
import { ROSTER, getCharacter, type CharacterData, type EntranceArchetype } from '../data/roster';
import { flyToSlot, landingFx } from '../game/tableFx';
import { flyCard } from '../vfx/cards/fly';
import { flightOf, useFlight } from '../vfx/cards/flights';
import type { Flight } from '../vfx/cards/flights/kit';
import type { VFXManager } from '../vfx/VFXManager';

/**
 * The FX LAB's keys for what cards do outside their entrance:
 *
 *   flight:<archetype>[@<character>][:<player><slot>]   a placement (e.g. flight:slash@guts:13)
 *   twin:<character>[:<camera pose>]                    a slab next to its double, whole and still
 */
export interface LabStage {
  sm: SceneManager;
  vfx: VFXManager;
  factory: SlabFactory;
  tableSlabs: readonly Slab[];
  /** A module loaded afresh: `flight` keys fly its flight, `scene` keys play its `lab` function. */
  fresh: Record<string, unknown> | null;
}

/** A scene a module brings along for the lab: `scene:<anything>` with the module hot-loaded. */
export type LabFunction = (lab: LabStage, args: string) => Promise<LabScene> | LabScene;

export interface LabScene {
  duration: number;
  kind: string;
  dispose(): void;
}

const PLAYER = ['#E83828', '#1D5BFF'] as const;

export const isCardKey = (key: string): boolean => /^(flight|twin|scene|duel|swap|reroll|flock|breakout):?/.test(key);

function cast(a: EntranceArchetype, who?: string): CharacterData {
  return (who && getCharacter(who)) || ROSTER.find((c) => c.vfx.archetype === a && c.rarity !== 'mythic') || ROSTER[0]!;
}

export async function playCards(key: string, lab: LabStage): Promise<LabScene | null> {
  const { sm, vfx, factory } = lab;
  const [verb, rest = ''] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  if (verb === 'twin') {
    const [who = 'guts', pose = 'gallery'] = rest.split(':');
    const c = getCharacter(who) ?? ROSTER[0]!;
    await factory.preload([c]);
    const pair = [factory.create(c), factory.create(c)] as const;
    const flat = pose === 'idle';
    pair.forEach((slab, i) => {
      sm.slabRoot.add(slab.group);
      if (flat) {
        slotCenter(1, 1 + i, slab.group.position);
        slab.group.rotation.x = -Math.PI / 2;
      } else {
        slab.group.position.set(i ? 0.62 : -0.62, 1.45, pose === 'showdown' ? 0.5 : -0.4);
        slab.group.rotation.set(-0.06, i ? -0.2 : 0.2, 0);
      }
    });
    if (flat) for (const s of lab.tableSlabs) s.group.visible = false;
    sm.rig.snap(pose as 'gallery');
    const fx = vfx.scope();
    vfx.doubles?.take(fx)?.dress(pair[1], { kind: 'tiles', cols: 3, rows: 5 });
    return {
      duration: 1,
      kind: 'twin',
      dispose() {
        vfx.doubles?.clear();
        for (const s of pair) s.dispose();
        for (const s of lab.tableSlabs) s.group.visible = true;
      },
    };
  }
  if (verb === 'scene') {
    const play = lab.fresh?.lab as LabFunction | undefined;
    return play ? play(lab, rest) : null;
  }
  if (verb === 'flight') {
    const own = Object.values(lab.fresh ?? {}).find((v): v is Flight => !!v && typeof (v as Flight).pose === 'function');
    useFlight(own ?? null);
    const [head = 'slash', seat = '12'] = rest.split(':');
    const [name, who] = head.split('@') as [EntranceArchetype, string | undefined];
    const c = cast(name, who);
    const player = Number(seat[0]) as PlayerId;
    const slot = Number(seat[1]);
    await factory.preload([c]);
    const slab = factory.create(c);
    sm.slabRoot.add(slab.group);
    sm.rig.snap('idle');
    const pose = presentationPose(false);
    slab.group.position.set(pose.x, pose.y, pose.z);
    slab.group.rotation.set(pose.rx, pose.ry, pose.rz);
    slab.group.scale.setScalar(PRESENT_SCALE);
    sm.pedestal.present(true);
    const mark = c.rarity === 'mythic' ? '#E6B84C' : PLAYER[player];
    const at = slotCenter(player, slot, new THREE.Vector3());
    // whatever already sits there makes room
    const guest = lab.tableSlabs.find((s) => s.group.position.distanceTo(at) < 0.3);
    if (guest) guest.group.visible = false;
    const land = (): void => landingFx(vfx, player, slot, mark, 1.1);
    const launch = (): void => {
      vfx.audio.play('card_whoosh', { volume: 0.5, panEnd: tablePan(at.x) });
      sm.pedestal.launch(1);
    };
    const flown = flyCard(vfx, slab, player, slot, { as: name, mark, onLand: land, onLaunch: launch });
    if (!flown) void flyToSlot(slab, player, slot, { flip: 1, catch: true, windup: 0.15, duration: 0.66, onLand: land, onLaunch: launch });
    return {
      duration: flightOf(name).seconds,
      kind: flown ? `flight ${name}` : 'whole',
      dispose() {
        vfx.doubles?.clear();
        slab.dispose();
        if (guest) guest.group.visible = true;
        sm.pedestal.present(false);
      },
    };
  }
  return null;
}
