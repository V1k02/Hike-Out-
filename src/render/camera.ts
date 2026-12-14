import { CAMERA } from '../config';
import { clamp, damp } from '../core/math';

/** Smooth-follow camera with velocity lookahead, speed zoom and shake. */
export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  baseZoom = 1;
  shake = 0;
  offX = 0;
  offY = 0;
  private lx = 0;
  private ly = 0;
  private t = 0;
  zoomMul = 1;

  resize(w: number, h: number) {
    const m = Math.min(w, h);
    // small phone screens get a closer view so the boat stays readable
    const view = m < 600 ? CAMERA.viewSize * 0.8 : CAMERA.viewSize;
    this.baseZoom = clamp(m / view, CAMERA.minZoom, CAMERA.maxZoom);
  }

  snap(x: number, y: number) {
    this.x = x; this.y = y; this.lx = 0; this.ly = 0;
    this.zoom = this.baseZoom * this.zoomMul;
  }

  update(dt: number, tx: number, ty: number, vx: number, vy: number, speedFrac: number) {
    this.t += dt;
    this.lx += (vx * CAMERA.lookahead - this.lx) * damp(1.4, dt);
    this.ly += (vy * CAMERA.lookahead - this.ly) * damp(1.4, dt);
    const gx = tx + this.lx, gy = ty + this.ly;
    this.x += (gx - this.x) * damp(CAMERA.follow, dt);
    this.y += (gy - this.y) * damp(CAMERA.follow, dt);
    const zTarget = this.baseZoom * this.zoomMul * (1 - CAMERA.speedZoomOut * clamp(speedFrac, 0, 1));
    this.zoom += (zTarget - this.zoom) * damp(1.2, dt);
    this.shake = Math.max(0, this.shake - CAMERA.shakeDecay * dt);
    const s = this.shake * this.shake * 14;
    this.offX = Math.sin(this.t * 47) * s + Math.sin(this.t * 31) * s * 0.5;
    this.offY = Math.cos(this.t * 43) * s + Math.sin(this.t * 27) * s * 0.5;
  }

  get viewX() { return this.x + this.offX; }
  get viewY() { return this.y + this.offY; }
}
