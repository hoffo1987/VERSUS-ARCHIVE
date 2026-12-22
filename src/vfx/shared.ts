import * as THREE from 'three/webgpu';
import { texture, uniform } from 'three/tsl';
import { renews } from '../engine/Temporal';

/**
 * One program for all the effects of a kind.
 *
 * three (r187) signs a program with the identity of every node it is made of. Two rings built by the same lines of
 * code are two programs to it: the second is put together again on the processor, off the frame so as not to freeze it
 * (`ShaderGate`), and on a busy computer it is ready when the blow it belonged to is long over.
 *
 * So the graph of a kind is built once. Every effect still has a material of its own, but that only carries the
 * numbers: what changes from one effect to the next (colour, progress, strength...) is read from the material about to
 * be drawn. One of each kind is drawn at boot and kept (`VFXManager.stageKit`): from then on an effect shows in the
 * very frame it is asked for.
 *
 * What is not a value has to be the same for the whole kind: a branch in the code, a count of steps.
 */

export type Value = number | THREE.Color | THREE.Vector2 | THREE.Vector3 | THREE.Texture;

/** One value of one effect: set it, tween it. */
export interface Knob<T extends Value = number> {
  value: T;
}

type Knobs<T> = { [K in keyof T]: T[K] extends Value ? Knob<T[K]> : never };

/** The same values as the shader reads them (a texture is read somewhere: a function of where). */
type Own<T> = {
  [K in keyof T]: T[K] extends number
    ? THREE.UniformNode<'float', number>
    : T[K] extends THREE.Color
      ? THREE.UniformNode<'color', THREE.Color>
      : T[K] extends THREE.Vector2
        ? THREE.UniformNode<'vec2', THREE.Vector2>
        : T[K] extends THREE.Vector3
          ? THREE.UniformNode<'vec3', THREE.Vector3>
          : (at: THREE.Node<'vec2'>) => THREE.TextureNode;
};

type Graph = Partial<Pick<THREE.MeshBasicNodeMaterial, 'colorNode' | 'opacityNode' | 'positionNode' | 'outputNode'>> & {
  /** How much of what it shows is new at every frame (`renews`). */
  renewed?: THREE.Node<'float'>;
};
type Given<T> = { [K in keyof T]: T[K] | (T[K] extends Value ? Knob<T[K]> : never) };

const carried = new WeakMap<THREE.Material, Record<string, Knob<Value>>>();

const isKnob = (v: Value | Knob<Value>): v is Knob<Value> => typeof v === 'object' && 'value' in v;

/** `name` as the material that is being drawn has it. */
function own(name: string, like: Value): unknown {
  const read = (frame: { material: THREE.Material | null }): unknown => (frame.material ? carried.get(frame.material)?.[name]?.value : undefined);
  if (typeof like === 'number') return uniform(0).onObjectUpdate(read);
  if ((like as THREE.Texture).isTexture) return (at: THREE.Node<'vec2'>) => texture(like as THREE.Texture, at).onObjectUpdate(read);
  return uniform((like as THREE.Color).clone()).onObjectUpdate(read);
}

/**
 * A kind of effect. `draw` builds its graph, once, out of the values that change; what comes back dresses a new
 * material with it and gives those values to turn. A knob given instead of a value is shared: several materials then
 * follow the same one.
 */
export function shared<T extends object>(draw: (own: Own<T>) => Graph): (material: THREE.NodeMaterial, values: Given<T>) => Knobs<T> {
  let graph: Graph | undefined;
  return (material, values) => {
    const knobs: Record<string, Knob<Value>> = {};
    for (const [name, v] of Object.entries(values) as [string, Value | Knob<Value>][]) knobs[name] = isKnob(v) ? v : { value: v };
    carried.set(material, knobs);
    graph ??= draw(Object.fromEntries(Object.entries(knobs).map(([name, k]) => [name, own(name, k.value)])) as Own<T>);
    const { renewed, ...nodes } = graph;
    Object.assign(material, nodes);
    if (renewed) renews(material, renewed);
    return knobs as Knobs<T>;
  };
}
