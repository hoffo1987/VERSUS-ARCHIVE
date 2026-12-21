import * as T from 'three/webgpu';
import type { Format } from '../../net/tableProtocol';
import { CATALOG } from '../modes/catalog';
import { builders } from '../modes/cabinet/builders';
import { Workshop, ease } from '../modes/cabinet/Workshop';
import type { Lights } from './finishes';
import type { Lamp, Model, ModelFrame } from './models';
import { CASTS } from './TitleLights';

/** An actual working model in the title cabinet. Only the drawer lamp and window lights reach it. */
export class RuleIcon implements Model {
  readonly group = new T.Group();
  readonly lamps: Lamp[];
  private readonly shop: Workshop;
  private readonly rotor = new T.Group();
  private time = 0;
  private stroke = 1;
  private scale = 1;
  private engaged = false;

  constructor(readonly id: Format, inside: Lights, home: Model) {
    const def = CATALOG[id];
    const k = this.shop = new Workshop(def.ink, def.accent);
    builders[id](k);
    k.build();
    k.step(0, 0, 1, 1);
    this.group.name = 'Miniatura · ' + def.name;
    this.lamps = home.lamps.map(({ light }, i) => ({ light, at: new T.Vector3(i ? .38 : -.32, .42, .16), power: .18 }));
    const finishes = new Map<T.MeshStandardMaterial, T.MeshStandardNodeMaterial>();
    const bounds = new T.Box3();
    k.root.updateMatrixWorld(true);
    k.root.traverse(o => {
      if (!(o instanceof T.Mesh) || o.material.transparent) return;
      const m = o.material;
      if (m instanceof T.MeshStandardMaterial) {
        let n = finishes.get(m);
        if (!n) {
          n = k.keep(new T.MeshStandardNodeMaterial({
            metalness: m.metalness * .86, roughness: Math.max(m.roughness, .29), map: m.map,
            alphaTest: m.alphaTest, side: m.side, envMapIntensity: .75,
          }));
          n.color = m.color;
          n.emissive = m.emissive;
          n.lightsNode = inside;
          finishes.set(m, n);
        }
        o.material = n;
        o.receiveShadow = true;
        o.castShadow = true;
        o.layers.enable(CASTS);
      }
      o.geometry.computeBoundingBox();
      bounds.union(o.geometry.boundingBox!.clone().applyMatrix4(o.matrixWorld));
    });
    const size = bounds.getSize(new T.Vector3());
    this.scale = Math.min(1.33 / size.x, .87 / size.y, .93 / size.z);
    const pivot = new T.Group();
    pivot.position.copy(bounds.getCenter(new T.Vector3())).negate();
    pivot.add(k.root);
    this.rotor.add(pivot);
    this.group.add(this.rotor);
  }

  step({ dt, hot, awake, press, pop, look }: ModelFrame): void {
    this.time += dt;
    if (hot > .28 && !this.engaged && dt) this.stroke = 0;
    this.engaged = hot > .28;
    this.stroke = dt ? Math.min(1, this.stroke + dt * .9) : 1;
    const reveal = dt ? ease(this.time * 3.2) : 1;
    this.rotor.scale.setScalar(this.scale * (.74 + reveal * .26) * (1 - press * .09));
    this.rotor.position.z = -.37;
    this.rotor.rotation.y = -.25 + Math.sin(this.time * 1.15) * .17 + pop * T.MathUtils.clamp(look?.x ?? 0, -.5, .5) * .72;
    this.rotor.rotation.x = .08 - pop * T.MathUtils.clamp(look?.y ?? 0, -.4, .4) * .28;
    for (const l of this.lamps) l.power = .25 + .16 * awake + .21 * hot;
    this.shop.step(this.time, Math.max(hot, .26 * awake), reveal, this.stroke);
  }

  dispose(): void { this.shop.dispose(); }
}
