import * as T from 'three/webgpu';
import { PEDESTAL, WORKS, type PlayerId } from '../../../engine/layout';
import { displayStyle, type DisplayId } from '../catalog';
import { builders } from '../cabinet/Cabinet';
import { Laurels } from '../cabinet/Laurels';
import { Workshop, box, drum, ease, group, mesh, pi, repeat, rim, sides } from '../cabinet/Workshop';
import type { Position } from './position';

const HALF = pi / 2;
const drawing = (name: string) => {
  const map = new T.TextureLoader().load('/assets/modes/' + name + '.webp');
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
};

function metal(k: Workshop) {
  k.build();
  k.root.traverse(o => {
    if (o instanceof T.Mesh && !o.material.transparent) {
      o.receiveShadow = o.castShadow = true;
    }
  });
  return k.root;
}

/** One anonymous solid for all sealed cards. There is deliberately no portrait
 * on the reverse, nor a request to the character or portrait caches. */
export class Seals {
  private readonly shop = new Workshop('#176975', '#7feaff');
  private readonly print = drawing('sigillo');
  private readonly coin = drawing('medaglia');
  private readonly inlay = drawing('intarsio');
  private readonly stamp: T.Group;
  private readonly token: T.Group;
  private readonly coins: Array<{
    mesh: T.Group; age: number; height: number; yaw: number; medal: boolean;
  }> = [];
  private falling = false;

  constructor(private readonly root: T.Group) {
    const k = this.shop;
    const plate = (map: T.Texture) => k.keep(new T.MeshStandardMaterial({
      map, metalness: .37, roughness: .37, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: .33,
    }));
    const g = this.stamp = k.pivot();
    box(g,k.black,1,1.6,.126,0,0,0,.06);
    box(g,k.gold,.994,1.584,.098,0,0,0,.039);
    box(g,k.iron,.969,1.571,.128,0,0,0,.038);
    const face = plate(this.print);
    for (const s of sides) {
      mesh(g,face,new T.PlaneGeometry(.946,1.524),0,0,s*.065).rotation.y = s === 1 ? 0 : pi;
      for (const t of sides) box(g,k.lamp,.033,.242,.067,.486*s,.44*t,0,.01);
    }
    const token = this.token = k.pivot();
    drum(token,k.bronze,1,.26,0,0,0,1,48);
    for (const s of sides) {
      drum(token,k.bright,1.014,.055,0,s*.129,0,1.014,48);
      mesh(token,plate(this.coin),new T.CircleGeometry(.99,48),0,s*.16,0).rotation.x = -s*HALF;
    }
    repeat(40,a => {
      box(token,k.gold,.052,.17,.036,Math.sin(a),0,Math.cos(a),0).rotation.y = a;
    });
    metal(k);
  }

  cover() { return this.stamp.clone(); }

  /** One shared print. The replaceable surfaces own their own burnish, not
   * the texture, so changing the number of racks doesn't reload the image. */
  finish(k: Workshop) {
    const m = k.alloy('#fff5df',.39,.42);
    m.map = m.emissiveMap = this.inlay;
    m.emissive.set(k.light).lerp(new T.Color('#fff5e3'),.55).multiplyScalar(.52);
    return m;
  }

  /** Keep the two piles independent while the price dial moves. Only newly
   * added tokens fall. Lower coins keep their positions and their rotation. */
  read(stacks: Position['stacks'], medal: boolean, vertical: boolean) {
    const used = new Set<number>();
    const place = (id: number, x: number, y: number, z: number, r: number, yaw: number, delay: number) => {
      used.add(id);
      let c = this.coins[id];
      if (!c) {
        const mesh = this.token.clone();
        mesh.name = medal ? 'Medaglia della vittoria' : 'Gettone inciso';
        mesh.visible = false;
        this.root.add(mesh);
        c = this.coins[id] = { mesh, age:0, height:y, yaw, medal };
      }
      if (!c.mesh.visible) {
        this.falling = true;
        c.age = -delay;
      }
      c.height = y;
      c.yaw = yaw;
      c.mesh.visible = true;
      c.mesh.scale.setScalar(r);
      c.mesh.position.set(x,y,z);
      c.mesh.rotation.set(0,yaw,0,'YXZ');
    };
    if (medal) place(16,0,.303,WORKS.plaque.z,.613,vertical ? -HALF : 0,0);
    else if (stacks) for (const p of [0,1] as const) {
      for (let i=0;i<Math.min(8,stacks[p]);i++) {
        place(8*p+i,(p ? 1 : -1)*1.063+.011*Math.sin(i),.235+i*.105,WORKS.plaque.z,.324,i*.42,i*.036);
      }
    }
    this.coins.forEach((c,i) => { if (!used.has(i)) c.mesh.visible = false; });
  }

  step(dt: number, calm: boolean) {
    if (!this.falling) return;
    this.falling = false;
    for (const c of this.coins) {
      if (!c || !c.mesh.visible || c.age >= 1) continue;
      c.age = calm ? 1 : Math.min(1,c.age + dt*(c.medal ? 1.94 : 3.26));
      const t = Math.max(0,c.age);
      const air = Math.max(0,1-(t/.76)**2);
      const bounce = t > .76 ? Math.sin((t-.76)*pi/.24) : 0;
      c.mesh.position.y = c.height + air*(c.medal ? 1.82 : .96) + bounce*.048;
      c.mesh.rotation.set(.28*air,c.yaw - 1.46*(1-t),-.22*air,'YXZ');
      if (c.age < 1) this.falling = true;
    }
  }

  dispose() {
    this.shop.dispose();
    this.print.dispose();
    this.coin.dispose();
    this.inlay.dispose();
    this.coins.length = 0;
  }
}

/** Real interchangeable fittings. They sit above the travertine, hiding the
 * inactive wells. Teams always use the original wells and their moving jaws. */
export function rack(k: Workshop, p: PlayerId, type: 'stand' | 'keys' | 'rack', vertical: boolean, finish: T.Material) {
  const x = p === 0 ? -4.67 : 4.67;
  const outer = k.pivot(k.root,x,.052,0);
  const w = vertical ? 4.84 : 5.94, d = vertical ? 5.94 : 4.84;
  if (vertical) outer.rotation.y = -HALF;
  const g = group(outer);
  const bar = p ? k.blue : k.red;
  box(g,k.iron,w,.126,d,0,.063,0,.046);
  box(g,k.gold,w-.08,.052,d-.09,0,.138,0,.02);
  box(g,k.black,w-.12,.048,d-.133,0,.17,0,.022);
  box(g,k.lacquer,w-.256,.021,d-.258,0,.203,0,.01);
  const inlay = new T.PlaneGeometry(5.36,4.27);
  if (vertical) inlay.rotateZ(HALF);
  mesh(g,finish,inlay,0,.216,0).rotation.x = -HALF;
  for (const a of sides) {
    const sx = a*(w/2-.186);
    box(g,bar,.125,.043,d-.66,sx,.208,0);
    box(g,k.lamp,.026,.024,d-.93,sx,.226,0);
    for (const b of sides) {
      const sz = b*(d/2-.216);
      drum(g,k.gold,.083,.045,sx,.223,sz,.068,16);
      box(g,k.black,.082,.009,.018,sx,.246,sz,0).rotation.y = a*.59;
      for (let j=0; j<5; j++) box(g,k.bright,.028,.004,.094,sx-a*(.325+j*.072),.219,sz,0);
    }
    box(g,k.bronze,w-2.04,.012,.026,0,.218,a*(d/2-.224),0);
  }
  if (type !== 'stand') {
    // Brass rails keep an unchosen hand physically separate from the team.
    for (const a of sides) box(g,k.iron,w-.68,.025,.024,0,.23,a*(d/2-.394),0);
    return outer;
  }
  const pivot = group(g,0,.224,0);
  const r = 1.94;
  drum(pivot,k.iron,r,.064,0,.022,0,r-.04,64);
  rim(pivot,k.gold,r-.085,.027,.063);
  rim(pivot,k.bronze,r-.188,.014,.063);
  drum(pivot,k.black,r-.44,.070,0,.094,0,r-.48);
  rim(pivot,k.lamp,r-.502,.024,.138);
  rim(pivot,bar,r-.586,.076,.133);
  repeat(56,(a,i) => {
    const mark = group(pivot,0,0,0);
    mark.rotation.y = a;
    box(mark,i%7 ? k.gold : k.lamp,i%7 ? .023 : .056,.012,i%7 ? .086 : .176,0,.061,1.602,0);
  });
  for (const a of sides) {
    const arm = group(pivot,a*1.56,0,0);
    box(arm,k.black,.338,.22,.93,0,.11,0,.064);
    box(arm,k.gold,.306,.16,.69,0,.22,0,.049);
    box(arm,k.iron,.328,.13,.624,0,.286,0,.044);
    box(arm,k.lamp,.062,.015,.458,0,.35,0,.006);
  }
  return outer;
}

/** Cap the name drum only while the metering device sits at the front. The
 * rotating disc is independent of the two rails for the price counters. */
export function socket(k: Workshop, finish: T.Material) {
  const g = group(k.root,0,0,WORKS.plaque.z);
  box(g,k.black,2.88,.085,1.51,0,.088,0,.039);
  box(g,k.gold,2.8,.048,1.458,0,.124,0,.021);
  box(g,k.lacquer,2.755,.042,1.421,0,.143,0,.02);
  mesh(g,finish,new T.PlaneGeometry(2.68,1.34),0,.166,0).rotation.x = -HALF;
  drum(g,k.iron,.713,.036,0,.176,0,.684,64);
  rim(g,k.gold,.664,.024,.195);
  rim(g,k.lamp,.604,.012,.196);
  drum(g,k.lacquer,.571,.008,0,.196,0,.56,48);
  repeat(28,(a,i) => {
    const mark = group(g,0,.197,0);
    mark.rotation.y = a;
    box(mark,i%7 ? k.gold : k.lamp,i%7 ? .014 : .064,.018,.046,0,0,.63,0);
  });
  for (const s of sides) {
    for (let i=0;i<5;i++) box(g,i===2?k.lamp:k.bronze,.033,.016,.28-.07*Math.abs(2-i),s*(.87+.09*i),.171,0,0);
  }
}

/** The game's original drawer accepts a new plate, leaving the telescopic
 * runners, shutters, hinge, lighting and closing spring in the native rig. */
export function adapter(k: Workshop) {
  const g = k.root;
  g.name = 'Consolle delle modalità';
  box(g,k.black,15.92,.17,1.83,0,.046,.986,.052);
  box(g,k.gold,15.81,.06,1.766,0,.136,.984,.026);
  box(g,k.iron,15.75,.064,1.71,0,.168,.984,.022);
  box(g,k.black,15.54,.021,1.58,0,.203,.984,.01);
  for (const s of sides) {
    box(g,k.tone,.084,.023,1.238,7.815*s,.217,.984,.01);
    box(g,k.lamp,.035,.01,1.094,7.815*s,.232,.984,0);
    for (let i=0;i<11;i++) box(g,k.gold,.048,.01,.024,7.815*s,.233,.54+.09*i,0);
  }
  return metal(k);
}

/** A miniature becomes a participating machine on the table. The forward
 * socket frees the spindle for dealing, the main bearing takes the trophy. */
export class Mechanism {
  readonly root = new T.Group();
  private specimen?: Workshop;
  private id?: DisplayId;
  private rotor = new T.Group();
  private laurels?: Laurels;
  private hover = 0;
  private age = 0;
  private motion = 1;
  private time = 0;
  private target = 0;
  private angle = 0;
  private beat?: number;
  private reading?: number;
  private socket = new T.Vector3();
  private size = 0;
  private pan = 0;
  active = false;
  over = false;

  constructor() {
    this.root.add(this.rotor);
    this.root.name = 'Innesto del piedistallo';
  }

  set(pos: Position, vertical: boolean) {
    const large = pos.hand.length === 0;
    const id = pos.device;
    const def = displayStyle(id);
    if (id !== this.id) {
      this.specimen?.dispose();
      const k = this.specimen = new Workshop(def.ink,def.accent);
      builders[id](k);
      this.rotor.add(metal(k));
      this.id = id;
      this.age = this.angle = this.target = 0;
    }
    if (this.beat !== pos.beat || this.reading !== pos.meter) this.motion = 0;
    this.beat = pos.beat;
    this.reading = pos.meter;
    this.specimen!.result = pos.meter ?? null;
    this.specimen!.boss = pos.boss ?? null;
    if (pos.win) {
      if (!this.laurels) {
        this.laurels = new Laurels();
        this.root.add(this.laurels.root);
      }
      if (!this.laurels.root.visible) this.laurels.reset();
      this.laurels.root.visible = true;
    } else if (this.laurels) this.laurels.root.visible = false;
    this.size = large ? (pos.win ? .78 : .84) : vertical && pos.hand.length>1 ? .444 : .52;
    this.pan = vertical ? -HALF : 0;
    this.socket.set(0, large ? PEDESTAL.discTopY+.02 : .208, large ? PEDESTAL.z :
      WORKS.plaque.z + (vertical && pos.hand.length>1 ? .117 : 0));
    this.root.position.copy(this.socket);
    this.root.position.y += 1.203*this.size;
    this.root.scale.setScalar(this.size);
    this.root.rotation.y = this.pan;
    this.rotor.rotation.y = -.22;
  }

  engage(calm: boolean) { this.motion = 0; this.target += calm ? HALF : pi*2; }

  rotate(amount: number) { this.target += amount; }

  step(dt: number, calm: boolean) {
    if (!this.specimen || !this.root.visible) return;
    if (!calm) this.time += dt;
    this.age = calm ? 1 : Math.min(1,this.age + dt*2.6);
    this.motion = calm ? 1 : Math.min(1,this.motion + dt*1.32);
    this.hover = T.MathUtils.damp(this.hover,this.over || this.active ? 1 : 0,10,dt);
    this.angle = calm ? this.target : T.MathUtils.damp(this.angle,this.target,this.active ? 27 : 6,dt);
    this.rotor.rotation.y = this.angle - .22 + Math.sin(this.time*.63)*.12;
    this.root.scale.setScalar(this.size * (.72 + ease(this.age)*.28));
    this.specimen.step(this.time,this.hover,ease(this.age),this.motion);
    if (this.laurels?.root.visible) this.laurels.frame(dt,calm);
  }

  dispose() {
    this.specimen?.dispose();
    this.laurels?.dispose();
    this.root.removeFromParent();
  }
}
