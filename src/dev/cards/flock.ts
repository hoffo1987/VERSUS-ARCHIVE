import { getCharacter } from '../../data/roster';
import type { Slab } from '../../engine/SlabFactory';
import { TITLE_SHOTS, TITLE_SHOTS_PORTRAIT, TITLE_SKIES, TitleAttract } from '../../game/attract';
import { wonTable } from '../../game/duelShots';
import { Flock } from '../../vfx/cards/Flock';
import { ARENA, victoryEasel } from '../../vfx/cards/formations';
import type { LabFunction } from '../cardsLab';

/**
 * The flock, one moment at a time, each seen from the lens that sees it in the game:
 *
 *   scene:roam[:shot[:seconds]]   the title, from its shot 1–5 (p1–p4 on a phone), `seconds` into it; `new` = as it arrives
 *   scene:trade[:shot]            the slab on show and the next one change places in the flock
 *   scene:pour[:shot]             the title gives way to the table and the flock goes down the pedestal
 *   scene:shuffle[:rarity]        the flourish between two draws
 *   scene:versus                  the opening of the showdown
 *   scene:portrait[@id][:side]    the victory
 *   scene:rest                    back to the archive
 */
export const lab: LabFunction = async (stage, args) => {
  const { sm, vfx } = stage;
  const flock = new Flock(vfx);
  await flock.load();
  if (!flock.ready) throw new Error('flock: its sheet did not come');
  const off = vfx.onUpdate((dt) => {
    flock.update(dt);
    // the lens focuses as it does in the game
    vfx.rm.setLens(sm.rig.focusDistance, dt, sm.rig.aperture);
  });
  const guests: Slab[] = [];
  const undo: (() => void)[] = [];
  const add = async (id: string): Promise<Slab> => {
    const c = getCharacter(id)!;
    await stage.factory.preload([c]);
    const slab = stage.factory.create(c);
    sm.slabRoot.add(slab.group);
    guests.push(slab);
    return slab;
  };
  const bare = (): void => {
    for (const s of stage.tableSlabs) s.group.visible = false;
    undo.push(() => {
      for (const s of stage.tableSlabs) s.group.visible = true;
    });
  };
  /** The title itself, held on one of its shots: goku on the pedestal, vergil next, the flock in its sky. */
  const title = async (name: string, seconds: number, arriving = false): Promise<TitleAttract> => {
    bare();
    const shot = name.startsWith('p') ? TITLE_SHOTS_PORTRAIT[Number(name.slice(1)) - 1]! : TITLE_SHOTS[Number(name) - 1]!;
    const pair = [getCharacter('vergil')!, getCharacter('goku')!];
    await stage.factory.preload(pair);
    const attract = new TitleAttract(sm, vfx, stage.factory);
    attract['bag'] = pair;
    attract.start();
    sm.rig.stopAttract();
    // by its name first: the title has an aperture of its own
    sm.rig.snap('title');
    sm.rig.snap(shot.from);
    void sm.rig.goTo(shot.to, { duration: shot.hold, ease: 'sine.inOut' });
    attract.flock = flock;
    attract.update(0);
    attract['sky'] = TITLE_SKIES.get(shot)!;
    let t = 0;
    undo.push(vfx.onUpdate((dt) => attract.update((t += dt))), () => attract.stop());
    attract.update(0);
    if (!arriving) for (let k = 0; k < 4 + seconds; k += 1 / 30) flock.update(1 / 30);
    while (!attract['slab']) await new Promise((done) => setTimeout(done, 20));
    return attract;
  };

  /** A moment after the scene has begun, so that one sees what it was before. */
  const soon = (run: () => void, delay = 0.1): void => {
    const fx = vfx.scope();
    undo.push(() => fx.dispose());
    fx.timeline().call(run, undefined, delay);
  };

  const [act = 'roam', a = '', b = ''] = args.split(':');
  const [verb, who = 'gojo-satoru'] = act.split('@') as [string, string | undefined];
  let duration = 2;
  if (verb === 'roam') {
    await title(a || '1', b === 'new' ? 0 : Number(b || 0), b === 'new');
    duration = 12;
  } else if (verb === 'trade') {
    const attract = await title(a || '1', 3);
    // once the first slab has done arriving; the title's own timer would have done it later
    soon(() => {
      attract['timer']?.kill();
      void attract['next'](false);
    }, 1);
    duration = 4;
  } else if (verb === 'pour') {
    const attract = await title(a || '1', 3);
    soon(() => {
      attract.stop();
      void sm.rig.goTo('idle', { duration: 1.6, ease: 'power3.inOut' });
      void flock.pour();
    });
  } else if (verb === 'shuffle') {
    sm.rig.snap('idle');
    void flock.shuffle({ flash: { rare: '#E8B57A', epic: '#C7A6E8', mythic: '#FFE7A8' }[a] });
  } else if (verb === 'versus') {
    sm.rig.cut('showdown', { pitch: -0.1, aim: [0, 0.9, 0], focus: [ARENA.x, ARENA.y, ARENA.z] });
    // the room as the showdown sets it
    sm.setAmbience(0.72, 0);
    sm.key.setIntensity(1.15, 0);
    undo.push(() => vfx.restoreEnv(0));
    void flock.versus();
    duration = 3.2;
  } else if (verb === 'portrait') {
    const side = a === 'left' ? -1 : 1;
    const champion = await add(who);
    champion.group.position.set(side * 2.2, 0.9, 1);
    champion.group.rotation.x = -0.9;
    const { aspect } = sm.rig.camera;
    sm.rig.cut('victory', wonTable(side, aspect));
    const easel = victoryEasel(side, aspect);
    if (easel) void flock.portrait(champion, easel);
    duration = 4;
  } else if (verb === 'rest') {
    const attract = await title('1', 3);
    soon(() => attract.stop());
    duration = 3;
  }
  return {
    duration,
    kind: `flock ${verb}`,
    dispose() {
      off();
      for (const f of undo) f();
      for (const s of guests) s.dispose();
      flock.dispose();
      sm.rig.level(0);
      vfx.rm.setLens(sm.rig.focusDistance, 10, 0);
    },
  };
};
