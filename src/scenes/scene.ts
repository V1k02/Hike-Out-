import type { Application } from 'pixi.js';
import type { Input } from '../core/input';

export interface Scene {
  enter(): void;
  exit(): void;
  update(dt: number): void;
  resize(w: number, h: number): void;
}

/** Shared services + navigation handed to each scene. */
export interface Ctx {
  app: Application;
  input: Input;
  toTitle(): void;
  toMap(focusLevel?: string): void;
  toGame(levelId: string): void;
  /** Apply a graphics quality setting now. */
  setQuality(q: 'auto' | 'high' | 'low'): void;
}
