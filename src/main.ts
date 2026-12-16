import './styles/main.css';
import { Application } from 'pixi.js';
import { audio } from './core/audio';
import { Input } from './core/input';
import { save } from './core/save';
import { levelById } from './levels';
import { VENUES } from './levels/venues';
import { GameScene } from './scenes/gameScene';
import { MapScene } from './scenes/mapScene';
import type { Ctx, Scene } from './scenes/scene';
import { TitleScene } from './scenes/titleScene';
import { h, uiRoot, wipeIn, wipeOut } from './ui/dom';

async function boot() {
  const app = new Application();
  const maxRes = Math.min(window.devicePixelRatio || 1, 2);
  let res = save.data.quality === 'low' ? Math.min(1, maxRes) : maxRes;
  await app.init({
    resizeTo: window,
    antialias: true,
    autoDensity: true,
    resolution: res,
    background: 0x1d7fa8,
    preference: 'webgl',
    powerPreference: 'high-performance',
  });
  document.getElementById('game')!.appendChild(app.canvas);
  // Make sure the UI font is ready before Pixi rasterises any text.
  await Promise.race([
    Promise.all([document.fonts.load('600 16px Fredoka'), document.fonts.load('700 16px Nunito')]),
    new Promise((r) => setTimeout(r, 1500)),
  ]);

  const input = new Input();
  audio.muted = save.data.muted;
  let scene: Scene | null = null;
  let switching = false;

  const go = async (make: () => Scene, color?: string) => {
    if (switching) return;
    switching = true;
    if (scene) await wipeIn(color);
    scene?.exit();
    scene = make();
    scene.enter();
    scene.resize(app.screen.width, app.screen.height);
    // let the first frame render before revealing
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await wipeOut();
    switching = false;
  };

  const venueBg = (id: string) => {
    const l = levelById(id);
    const p = l ? VENUES[l.venue].palette : VENUES.lake.palette;
    const c = (n: number) => '#' + n.toString(16).padStart(6, '0');
    return `radial-gradient(circle at 50% 40%, ${c(p.mid)}, ${c(p.deep)} 70%)`;
  };

  const ctx: Ctx = {
    app,
    input,
    toTitle: () => go(() => new TitleScene(ctx)),
    toMap: (focus?: string) => go(() => new MapScene(ctx, focus), 'radial-gradient(circle at 50% 40%, #f3ead3, #d8cfb4 70%)'),
    toGame: (id: string) => {
      const level = levelById(id);
      if (!level) return;
      go(() => new GameScene(ctx, level), venueBg(id));
    },
    setQuality: (q) => {
      save.set('quality', q);
      res = q === 'low' ? Math.min(1, maxRes) : maxRes;
      app.renderer.resize(app.screen.width, app.screen.height, res);
    },
  };

  app.renderer.on('resize', (w: number, hh: number) => scene?.resize(w, hh));

  // Frame loop + adaptive resolution (drops render resolution if frames are slow).
  let acc = 0, frames = 0, slowWindows = 0, cpu = 0;
  const fpsEl = new URLSearchParams(location.search).has('fps') ? h('div', { class: 'fps' }) : null;
  if (fpsEl) uiRoot().append(fpsEl);
  app.ticker.add((t) => {
    const dt = Math.min(0.1, t.deltaMS / 1000);
    const c0 = performance.now();
    scene?.update(dt);
    cpu += performance.now() - c0;
    input.endFrame();
    acc += t.deltaMS;
    frames++;
    if (acc > 2000) {
      const fps = (frames * 1000) / acc;
      if (fpsEl) fpsEl.textContent = `${fps.toFixed(0)} fps · update ${(cpu / frames).toFixed(2)} ms · res ${res.toFixed(2)}`;
      (window as unknown as Record<string, unknown>).__perf = { fps, updateMs: cpu / frames, res };
      if (save.data.quality === 'auto' && fps < 50 && res > 0.75 && !document.hidden) {
        slowWindows++;
        if (slowWindows >= 2) {
          res = Math.max(0.75, res - 0.25);
          app.renderer.resize(app.screen.width, app.screen.height, res);
          slowWindows = 0;
        }
      } else slowWindows = 0;
      acc = 0;
      frames = 0;
      cpu = 0;
    }
  });

  // Dev/debug hooks (used by automated screenshots)
  (window as unknown as Record<string, unknown>).__hike = { ctx, get scene() { return scene; }, save };

  const params = new URLSearchParams(location.search);
  const lv = params.get('level');
  if (lv && levelById(lv)) ctx.toGame(lv);
  else if (params.has('map')) ctx.toMap();
  else ctx.toTitle();
}

boot();
