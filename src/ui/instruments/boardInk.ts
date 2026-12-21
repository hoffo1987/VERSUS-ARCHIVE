const TAU = 2 * Math.PI;
let scroll: HTMLCanvasElement | undefined;

/** A single engraved die for both seats. Only the paper, edge and lamp
 * change between the two impressions. The repeating cuts are made once,
 * never in the counter's update path. */
function die() {
  const page = document.createElement('canvas');
  page.width = 1060;
  page.height = 340;
  // Both the full display and BoardWave’s CPU change mask sample this page.
  // A GPU-backed die would make the first mask read wait for the GPU queue.
  const g = page.getContext('2d', { willReadFrequently: true })!;
  g.lineWidth = 1.15;
  for (let k = 0; k < 23; k++) {
    g.beginPath();
    for (let i = 0; i <= 160; i++) {
      const t = i / 160;
      const x = t * page.width;
      const y = 52 + k * 6.7 + 53 * Math.sin(TAU * (t * 1.5 + 0.1) + k * 0.092)
        + 19 * Math.sin(TAU * (3 * t + 0.24));
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.strokeStyle = k % 2 ? 'rgba(255,230,197,0.12)' : 'rgba(11,2,7,0.18)';
    g.stroke();
  }
  g.translate(790, 145);
  const centre = g.createRadialGradient(0, 0, 3, 0, 0, 214);
  centre.addColorStop(0, 'rgba(8,3,7,0.46)');
  centre.addColorStop(0.43, 'rgba(8,3,7,0.16)');
  centre.addColorStop(1, 'rgba(8,3,7,0)');
  g.fillStyle = centre;
  g.fillRect(-214, -214, 428, 428);

  for (const sign of [-1, 1]) {
    g.strokeStyle = sign > 0 ? 'rgba(255,220,165,0.33)' : 'rgba(25,4,0,0.32)';
    const n = 66;
    for (let j = 0; j < n; j++) {
      g.rotate(TAU / n);
      g.beginPath();
      g.moveTo(0, -17);
      g.bezierCurveTo(sign * 13, -89, sign * 118, -173, sign * 35, -196);
      g.bezierCurveTo(sign * 2, -198, -sign * 6, -83, 0, -17);
      g.stroke();
    }
  }
  for (const r of [12, 17, 200, 206]) {
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.strokeStyle = 'rgba(255,220,174,0.37)';
    g.stroke();
  }
  return page;
}

export function printSeat(
  g: CanvasRenderingContext2D, x: number, y: number, width: number, height: number,
  side: 0 | 1, active: boolean, duel: boolean,
) {
  g.save();
  g.beginPath();
  g.roundRect(x, y, width, height, 30);
  g.clip();
  g.translate(x + side * width, y);
  g.scale(side ? -1 : 1, 1);
  const pattern = scroll ??= die();
  g.globalAlpha = active ? 1 : 0.34;
  if (duel) {
    // Clear the field behind the large score. Keep the seal by the lamp.
    g.save();
    g.translate(width, 0);
    g.scale(-1, 1);
    g.drawImage(pattern, width - pattern.width, 0);
    g.restore();
  } else g.drawImage(pattern, 0, 0);

  const edge = active ? 'rgba(255,223,167,0.8)' : 'rgba(234,216,185,0.62)';
  const left = active ? 10 : 30;
  g.strokeStyle = edge;
  g.lineWidth = 2.4;
  g.beginPath();
  g.roundRect(left, 10, width - left - 10, height - 20, 23);
  g.stroke();
  g.lineWidth = 1.7;
  g.beginPath();
  g.roundRect(left + 6, 16, width - left - 22, height - 32, 18);
  g.strokeStyle = 'rgba(255,220,164,0.36)';
  g.stroke();
  g.strokeStyle = edge;
  for (const u of [left + 10, width - 20]) for (const v of [20, height - 20]) {
    g.beginPath();
    g.arc(u, v, 14, 0, TAU);
    g.stroke();
  }
  g.restore();
}

/** A centred pointer for the draw taking place. The seven-cell score
 * strip shares the same pitches but can omit the pointer in the duel. */
export function printTrack(
  g: CanvasRenderingContext2D, cx: number, y: number, w: number, count: number, gap: number, active: number,
) {
  const pitch = (w + gap) / count;
  const x = cx - (w + gap) / 2;
  g.save();
  g.fillStyle = '#957342';
  g.fillRect(x, y - 11, w + gap, 2.5);
  for (let i = 0; i <= count; i++) {
    const m = x + i * pitch;
    g.fillStyle = '#CCA76C';
    g.fillRect(m - 1.8, y - 24, 3.6, 15);
    if (i === count) break;
    for (let j = 1; j < 8; j++) {
      const dh = j === 4 ? 11 : j % 2 === 0 ? 8 : 5;
      g.fillStyle = j === 4 ? '#C49D62' : '#917957';
      g.fillRect(m + pitch * j / 8 - 1, y - 10 - dh, 1.9, dh);
    }
    if (active === i) {
      const a = m + pitch / 2;
      g.beginPath();
      g.moveTo(a, y - 4);
      g.lineTo(a - 13, y - 28);
      g.lineTo(a + 13, y - 28);
      g.closePath();
      g.fillStyle = '#FFE0A6';
      g.fill();
    }
  }
  g.restore();
}
