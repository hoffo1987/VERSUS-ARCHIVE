import * as T from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/** The drawer, side keys and public indicators use the same three bevels.
 * The hardware costs three draws per tray regardless of player count. */
const MAX = 12;
const DARK = new T.Color('#1d232c');
const LOCKED = new T.Color('#323841');
const IVORY = new T.Color('#f5dfb9');
const GOLD = new T.Color('#f3b767');
const RIM = new T.Color('#cb9450');
const MINT = new T.Color('#12544d');
const BASE = new T.Color('#0d1016');
const SHINE = new T.Color('#ffdd91');

function layer(radius: number, height: number, metalness: number, roughness: number) {
  const shape = new RoundedBoxGeometry(1,height,1,2,radius);
  const material = new T.MeshStandardMaterial({ metalness,roughness });
  const result = new T.InstancedMesh(shape,material,MAX);
  result.frustumCulled = false;
  result.castShadow = result.receiveShadow = true;
  result.count = 0;
  result.setColorAt(0,IVORY);
  result.instanceMatrix.setUsage(T.DynamicDrawUsage);
  result.instanceColor!.setUsage(T.DynamicDrawUsage);
  return result;
}

interface Cap {
  el: HTMLElement;
  readOnly: boolean;
  x: number;
  z: number;
  w: number;
  d: number;
  color: T.Color;
  amount: number;
  hot: boolean;
}

export class Caps {
  private readonly root = new T.Group();
  private readonly base = layer(.028,.065,.63,.36);
  private readonly ring = layer(.026,.06,.69,.32);
  private readonly top = layer(.029,.069,.11,.44);
  private readonly stone = new T.Color();
  private readonly matrix = new T.Matrix4();
  private readonly keys: Cap[] = [];
  private readonly layers = [this.base,this.ring,this.top];

  constructor() {
    this.root.name = 'Tasti a corsa breve';
    this.root.add(...this.layers);
  }

  mount(parent: T.Group, print: HTMLElement, width: number, depth: number, drawer: boolean) {
    this.keys.length = 0;
    this.root.removeFromParent();
    const keys = print.querySelectorAll<HTMLElement>(drawer
      ? '.mt-keys > button,.mt-actions > button'
      : '.mt-choices > button,.mt-indicators > span');
    if (!keys.length || !print.offsetWidth || !print.offsetHeight) return;
    if (keys.length > MAX) throw Error('Tastiera oltre capienza');
    const sx = width / print.offsetWidth, sz = depth / print.offsetHeight;
    for (const [i,el] of keys.entries()) {
      // DOM layout is in local artwork pixels. Transformed screen bounds are
      // useless here, especially on the steep side of a moving keyboard.
      let left = 0, top = 0;
      for (let e: HTMLElement | null = el; e && e !== print; e = e.offsetParent as HTMLElement | null) {
        left += e.offsetLeft;
        top += e.offsetTop;
      }
      const w = el.offsetWidth*sx, d = el.offsetHeight*sz;
      const x = left*sx + w*.5 - width*.5, z = top*sz + d*.5 - depth*.5;
      const readOnly = !(el instanceof HTMLButtonElement);
      const color = el.matches(':disabled') ? LOCKED : el.classList.contains('mt-key') ? IVORY :
        el.classList.contains('mx-primary') ? GOLD : el.classList.contains('is-link') || el.dataset.ink==='good' ? MINT : DARK;
      this.keys.push({ el,x,z,w,d,color,readOnly,amount:0,hot:false });
      this.set(this.base,i,x,.018,z,w+.023,d+.024,BASE);
    }
    for (const mesh of this.layers) mesh.count = this.keys.length;
    this.stone.set(getComputedStyle(print).getPropertyValue('--tone').trim() || '#394854');
    parent.add(this.root);
    this.frame(0,true);
  }

  private set(layer: T.InstancedMesh,index:number,x:number,y:number,z:number,w:number,d:number, color:T.Color) {
    this.matrix.makeScale(w,1,d).setPosition(x,y,z);
    layer.setMatrixAt(index,this.matrix);
    layer.setColorAt(index,color);
    layer.instanceMatrix.needsUpdate = true;
    layer.instanceColor!.needsUpdate = true;
  }

  frame(dt: number, reset = false) {
    for (let i=0;i<this.keys.length;i++) {
      const c = this.keys[i]!, b = c.el;
      if (c.readOnly && !reset) continue;
      const disabled = b.matches(':disabled');
      const hot = !c.readOnly && !disabled && (b.classList.contains('is-aim') || b.matches(':hover,:focus-visible'));
      const target = disabled ? -.026 : b.matches(':active') ? -.055 : hot ? .028 : 0;
      if (!reset && hot === c.hot && target === c.amount) continue;
      c.hot = hot;
      c.amount = reset || Math.abs(target-c.amount) < .001 ? target : T.MathUtils.damp(c.amount,target,34,dt);
      const y = .085 + c.amount;
      this.set(this.ring,i,c.x,y-.026,c.z,c.w,c.d,disabled ? DARK : hot || c.color===MINT ? SHINE : RIM);
      this.set(this.top,i,c.x,y,c.z,c.w-.036,c.d-.038,!hot ? c.color : c.color === IVORY ? this.stone : IVORY);
      b.style.setProperty('--press',(-c.amount*82).toFixed(2)+'px');
    }
  }

  hide() {
    this.keys.length = 0;
    this.root.removeFromParent();
  }

  dispose() {
    this.hide();
    for (const mesh of this.layers) {
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
