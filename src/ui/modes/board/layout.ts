import * as T from 'three/webgpu';
import type { CameraPose } from '../../../engine/CameraRig';
import { slotCenter, type PlayerId } from '../../../engine/layout';
import { pose, type Piece } from './Plates';
import type { Position, Offer } from './position';

const HALF = Math.PI / 2;
export const players = [0,1] as const;
export const stationX = (p: PlayerId) => p ? 4.67 : -4.67;
export const slotId = (p: PlayerId,i: number) => 'well-' + p + '-' + i;
export const standId = (p: PlayerId) => 'stand-' + p;
export const offerId = (i: number, p?: PlayerId) => (p === undefined ? 'hand-' : 'rack-' + p + '-') + i;
export const panelType = (s: Position['sides'][number]) => s.stand ? 'stand' : s.hand ? 'rack' : 'keys';

/** Frame the entire playing surface and the drawer. The mobile UI follows
 * the classic portrait convention, with the vermilion seat at the bottom. */
export function lens(width: number, height: number, vertical: boolean, drawer: boolean, top: number, bottom: number): CameraPose {
  const ratio = width/height;
  if (drawer) {
    return { position:[0,11.38,10.6], target:[0,-.37,.16], fov:40.8, fit:1, aperture:.43 };
  }
  // Solve the two limiting rays to the usable rectangle instead of merely
  // changing FOV. A keyboard or a wrapped row can change its centre.
  const tilt = vertical ? 1.34 : 1.03;
  const distance = vertical ? 25 : 19;
  const near = vertical ? 7.81 : 2.62, far = vertical ? 7.96 : 2.86;
  const a = Math.atan2(near*Math.sin(tilt),distance-near*Math.cos(tilt));
  const b = Math.atan2(far*Math.sin(tilt),distance+far*Math.cos(tilt));
  const lo = T.MathUtils.clamp(2*top/height - 1,-1,-.12);
  const hi = T.MathUtils.clamp(1 - 2*bottom/height,.14,1);
  let low = 0, high = 2.8;
  for (let i=0; i<20; i++) {
    const k = .5*(low+high);
    if (Math.atan(hi*k) - Math.atan(lo*k) < a+b) low = k;
    else high = k;
  }
  const half = Math.max(high, (vertical ? 3.55 : 8.24)/((distance-near*Math.cos(tilt))*ratio));
  const theta = tilt + (a-b-Math.atan(lo*half)-Math.atan(hi*half))*.5;
  const y = distance*Math.sin(tilt);
  const z = distance*Math.cos(tilt);
  const offset = z - y/Math.tan(theta);
  return { position: vertical ? [-z,y,0] : [0,y,z], target: vertical ? [-offset,0,0] : [0,0,offset],
    fov: 2*T.MathUtils.radToDeg(Math.atan(half)), fit:0, aperture:.31 };
}

export function centre(o: Offer, i: number, n: number, v: boolean): Piece {
  const step = i - (n-1)/2;
  const gap = n === 2 ? (v ? 2.04 : 1.56) : (v ? 1.49 : 1.114);
  const size = n === 1 ? 1.5 : n === 2 ? (v ? 1.63 : 1.355) : (v ? 1.286 : .986);
  const y = (v ? 1.32 : 1.47) + (o.selected ? .146 : 0);
  const x = step*gap;
  // The hand fans left in portrait. This leaves a dedicated bearing to its
  // right for the working model, even with three market lots or raid choices.
  return { ...pose(v ? .15 : x, y, v ? x-(n===1 ? .21 : .88) : -.053 + Math.abs(step)*.033,
    size*(o.selected ? 1.062 : 1), v ? -1.32 : -.828, (v ? -HALF : 0) - step*.042, -step*.028),
    key: offerId(i), card:o.card, packet:o.packet, hot:o.selected, hand:true };
}

export function well(p: PlayerId, i: number, card: Piece['card'], pos: Position): Piece {
  const s = pos.sides[p], at = slotCenter(p,i);
  const hot = s.select?.marked?.includes(i) || pos.round === i;
  return {
    ...pose(at.x,at.y+(hot ? .128 : 0),at.z,1,-HALF),
    key:slotId(p,i), card, hot, dim:s.fallen === i || pos.round !== undefined && !hot,
    well:[p,i], publicScore:pos.win !== undefined,
  };
}

export function stand(p: PlayerId, o: Offer, pos: Position, vertical: boolean): Piece {
  const sign = p ? -1 : 1;
  const votes = pos.result?.votes?.length;
  const h = vertical ? 1.11 : 1.07;
  const z = votes ? -.26 : 0;
  return {
    ...pose(stationX(p)+(vertical ? .1 : 0),h,vertical ? 0 : z,
      vertical ? 2.095 : votes ? 1.68 : 1.94,
      vertical ? -1.32 : -.91, vertical ? -HALF : sign*.158,vertical ? 0 : sign*-.033),
    key:standId(p), card:o.card, hand:true, hot:pos.sides[p].winner, publicScore:!!pos.result && !pos.result.forfeit,
    dim:!!pos.result && pos.turn !== null && pos.turn !== p,
  };
}

/** A hand sits in one or two offset rails. All candidates have a separate
 * clear contact patch. The selected character is also raised at the centre. */
export function rackCard(p: PlayerId, o: Offer, i: number, count: number, v: boolean): Piece {
  const rows = count <= 3 ? 1 : count <= 8 ? 2 : 3;
  const cols = Math.ceil(count/rows);
  const row = Math.floor(i/cols);
  const n = Math.min(count-row*cols,cols);
  const span = v ? 4.12 : 5.16;
  const depth = v ? 4.94 : 4.02;
  const pitch = Math.min(span/n,1.565);
  const width = Math.min(1.33,pitch*.923,depth/(rows*1.76));
  const x = (i%cols-(n-1)/2)*pitch;
  const z = (row-(rows-1)/2)*(depth/rows)+.13;
  return {
    ...pose(stationX(p)+(v ? -z : x), .4 + (o.selected ? .162 : 0), v ? x : z, width, v ? -1.51 : -1.425, v ? -HALF : 0),
    key:offerId(i,p), card:o.card, hot:o.selected, publicScore:!!o.label,
  };
}
