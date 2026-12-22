import * as T from 'three/webgpu';
import gsap from 'gsap';
import { isReducedMotion } from '../../engine/preferences';
import { renews } from '../../engine/Temporal';
import { drawIcon } from '../hud/glyphs';
import { Screen, displayMaterial, fitFace, face, PAPER, GOLD, SEAT_LIGHT } from './kit';
import { Assembly, clipped, moulding, rounded, slab } from './machining';
import { brass, graphite } from './finishes';
import { BoardWave } from './BoardWave';

/** Only information the entire room can read, in playing order. */
export interface Ticket {
  seat: number;
  name: string;
  amount: string;
  note?: string;
  side?: 0 | 1;
  mark?: 'crown' | 'blades' | 'check' | 'team';
  active?: boolean;
  out?: boolean;
  mine?: boolean;
  watching?: boolean;
}

const W = 14.5, H = .62, X = 3420, Y = 146;
const UP = 1.36;

/** The auxiliary score rail telescopes up from the existing backboard.
 * Its glass uses the same display pipeline as the two main seat panels. */
export class ScoreRail {
  readonly root = new T.Group();
  readonly glass = new T.Object3D();
  readonly height = H;
  width = W;
  private readonly wave = new BoardWave(new Screen(X,Y), new Screen(X,Y), W/H);
  private signature = '';

  constructor(parent: T.Group) {
    const frame = new Assembly();
    frame.add(slab(clipped(W+.52,H+.19,.115),.23,.035),graphite());
    frame.add(moulding(rounded(W+.115,H+.116,.064),.044,.025),brass());
    for (const sign of [-1,1]) {
      const x = sign*(W/2+.154);
      frame.screws([[x,-.168],[x,.168]],.042,graphite(),brass(),0,24);
      frame.add(slab(rounded(.42,.54,.04),.146,.025),graphite(),sign*W*.34,-.53,-.043);
      frame.add(slab(rounded(.21,.5,.04),.045,.017),brass(),sign*W*.34,-.48,-.018);
      for (let j=-1;j<2;j++) frame.add(slab(rounded(.115,.023,.009),.024,.004),brass(),x,.045*j,.006);
    }
    frame.into(this.root);
    const screen = displayMaterial(this.wave.content,this.wave.light);
    renews(screen,this.wave.renewed);
    this.glass.add(new T.Mesh(new T.PlaneGeometry(W,H),screen));
    this.glass.position.z = .006;
    this.root.add(this.glass);
    this.root.name = 'Segnapunti della stanza';
    this.root.position.set(0,.27,-.32);
    this.root.visible = false;
    parent.add(this.root);
  }

  update(entries?: Ticket[], animate = true) {
    const sig = entries?.length ? JSON.stringify(entries) : '';
    if (sig === this.signature) return;
    const wasOpen = !!this.signature;
    this.signature = sig;
    this.wave.cut();
    const calm = !animate || isReducedMotion();
    if (!entries?.length) {
      // A handover removes names immediately, before the next frame.
      this.root.visible = false;
      gsap.killTweensOf(this.root.position);
      return;
    }
    this.width = Math.min(W,Math.max(7.7,entries.length*2.9));
    this.root.scale.x = this.width/W;
    this.print(this.wave.next.ctx,entries);
    this.print(this.wave.nextSketch,entries);
    this.wave.next.commit();
    if (!wasOpen || calm) {
      this.wave.land();
      this.root.visible = true;
      if (calm) this.root.position.y = UP;
      else gsap.fromTo(this.root.position,{y:.25},{y:UP,duration:.58,ease:'back.out(1.13)',overwrite:true});
    } else {
      this.wave.play({kind:'local',tint:GOLD,fill:0,glow:.74,duration:.4},()=>{});
    }
  }

  private print(g: CanvasRenderingContext2D, entries: Ticket[]) {
    const wide = X*this.width/W;
    const width = wide/entries.length;
    const compact = width < 470;
    g.save();
    g.scale(X/wide,1);
    g.fillStyle = '#090a0d';
    g.fillRect(0,0,wide,Y);
    g.textBaseline = 'middle';
    entries.forEach((v,i) => {
      g.save();
      g.translate(width*i,0);
      const accent = v.side === undefined ? GOLD : SEAT_LIGHT[v.side];
      const dark = v.active && v.side === undefined;
      const ink = dark ? '#201a10' : PAPER;
      g.fillStyle = v.active ? v.side === undefined ? '#f0be65' : v.side ? '#173daf' : '#b32718' : v.watching ? '#26384f' : '#191c22';
      g.beginPath();
      g.roundRect(5,6,width-10,Y-12,9);
      g.fill();
      if (v.out) g.globalAlpha = .52;
      if (v.mine || v.watching || v.side !== undefined) {
        g.fillStyle = v.mine ? '#63e8cb' : v.watching ? '#b9dafe' : accent;
        g.fillRect(13,Y-12,width-26,9);
      }
      const right = width-22;
      const sub = [v.mine && 'TU',v.note].filter(Boolean).join('   ·   ');
      const icon = v.mark;
      const scale = compact ? 48 : 62;
      if (icon) drawIcon(g, icon,19,(Y-scale)/2,scale,dark ? ink : GOLD,2.1);
      const x = icon ? 31+scale : 22;
      let space = right-x;
      g.fillStyle = ink;
      if (v.amount) {
        g.textAlign = 'right';
        const max = space*.4;
        fitFace(g,v.amount,890,compact ? 67 : 80,49,max,'semi-expanded');
        g.fillText(v.amount,right,Y/2+3,max);
        space -= Math.min(g.measureText(v.amount).width,max) + 20;
      }
      g.textAlign = 'left';
      fitFace(g,v.name,800,compact ? 53 : sub ? 60 : 66,46,space,'semi-expanded');
      // Keep at least a legible half-height of ink. The full name also lives
      // on the projected target and on the two side panels.
      let label = v.name;
      if (g.measureText(label).width > space * 1.18) {
        const part = Array.from(label);
        while (part.length > 2 && g.measureText(part.join('')+'…').width > space * 1.18) part.pop();
        label = part.join('').trimEnd()+'…';
      }
      g.fillText(label,x,sub ? 52 : Y/2+3,space);
      if (sub) {
        g.fillStyle = dark ? '#4a3415' : v.mine ? '#92fce1' : '#d4cabb';
        face(g,740,compact ? 40 : 42,'normal',.026);
        g.fillText(sub,x,108,space);
      }
      g.restore();
    });
    g.restore();
  }
}
