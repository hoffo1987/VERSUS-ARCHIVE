import { weaveHair, type HairPlan } from './hairGeometry';

self.onmessage = ({ data }: MessageEvent<HairPlan>) => {
  const mesh = weaveHair(data);
  const arrays = Object.values(mesh.attrs).map(a => a.array.buffer);
  self.postMessage(mesh, { transfer: [...arrays, mesh.triangles.buffer] });
};
