import { AssetManager } from './assets';
import { AudioSynth } from './audio';
import { BotController } from './bots';
import { Config } from './config';
import { GameEngine } from './engine';
import { GridNav } from './nav';
import { Renderer25D } from './renderer';
import type {
  BannerTone,
  BuildingKind,
  DrawerTarget,
  EventFeedTone,
  GameCommand,
  HudSnapshot,
  IActorController,
  MatchEndResult,
  Role,
  RosterEntry,
} from './types';

export interface RuntimeCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onBanner: (text: string, tone: BannerTone) => void;
  onEventFeed: (text: string, tone: EventFeedTone) => void;
  onScoutChange: (active: boolean) => void;
  onMatchEnd: (result: MatchEndResult) => void;
  onPauseChange: (paused: boolean) => void;
}

export function isDrawerInputGuarded(
  openedAtMs: number,
  nowMs: number,
  guardMs: number = Config.DRAWER_INPUT_GUARD_MS,
): boolean {
  return openedAtMs > 0 && nowMs - openedAtMs < guardMs;
}

/**
 * Isolated 60fps Game Runtime.
 * Owns requestAnimationFrame, Canvas rendering, Minimap canvas rendering,
 * pointer/keyboard input, and delegates AI to an injected IActorController (BotController by default).
 * Never stores entity positions in React state; emits throttled HUD snapshots (~10Hz) and discrete events.
 */
export class GameRuntime {
  readonly assets: AssetManager;
  readonly audio: AudioSynth;
  readonly nav: GridNav;
  readonly engine: GameEngine;
  readonly renderer: Renderer25D;
  private actorController: IActorController;
  private readonly callbacks: RuntimeCallbacks;

  private minimapCanvas: HTMLCanvasElement | null = null;
  private rafId = 0;
  private lastTime = 0;
  private hudAcc = 0;
  private destroyed = false;
  private activeDrawerTarget: DrawerTarget | null = null;
  private drawerOpenedAtMs = 0;

  private readonly keys = new Set<string>();
  private readonly activePointers = new Map<number, { x: number; y: number }>();
  private pinchDist: number | null = null;
  private pinchMidX = 0;
  private pinchMidY = 0;
  private pointerId: number | null = null;
  private pointerMoved = false;
  private lastPanX = 0;
  private lastPanY = 0;

  private resizeObserver: ResizeObserver | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    callbacks: RuntimeCallbacks,
    actorController?: IActorController,
  ) {
    this.callbacks = callbacks;
    this.assets = new AssetManager(true);
    this.audio = new AudioSynth();
    this.nav = new GridNav();
    this.engine = new GameEngine(this.audio, this.nav);
    this.actorController = actorController ?? new BotController(this.nav);
    this.renderer = new Renderer25D(canvas, this.engine, this.assets, this.nav);

    this.engine.onBanner = (text, tone) => this.callbacks.onBanner(text, tone);
    this.engine.onEventFeed = (text, tone) => this.callbacks.onEventFeed(text, tone);
    this.engine.onEnd = (result) => {
      this.setDrawerTarget(null);
      this.setScoutMode(false);
      this.emitHudNow();
      this.callbacks.onMatchEnd(result);
    };

    this.bindEvents();
    this.renderer.resize();
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  /**
   * Swap out the actor controller at runtime (e.g. BotController -> WebSocket multiplayer controller)
   * without touching the core engine.
   */
  setActorController(controller: IActorController): void {
    this.actorController = controller;
    this.actorController.reset();
  }

  attachMinimap(canvas: HTMLCanvasElement | null): void {
    this.minimapCanvas = canvas;
  }

  unlockAudio(): void {
    this.audio.unlock();
  }

  playClick(): void {
    this.audio.unlock();
    this.audio.play('click');
  }

  toggleMute(): boolean {
    this.audio.unlock();
    return this.audio.toggleMute();
  }

  setModeMatchmaking(): void {
    this.engine.mode = 'MATCHMAKING';
    this.audio.setPaused(false);
    this.audio.setPhaseAtmosphere('PREP', false);
    this.setDrawerTarget(null);
    this.setScoutMode(false);
  }

  setModeTitle(): void {
    this.engine.resetWorld();
    this.engine.mode = 'TITLE';
    this.audio.setPaused(false);
    this.audio.setPhaseAtmosphere('PREP', false);
    this.actorController.reset();
    this.setDrawerTarget(null);
    this.setScoutMode(false);
    this.clearInputs();
    this.callbacks.onPauseChange(false);
  }

  startMatch(playerRole: Role, roster?: RosterEntry[], startPhase?: 'PREP' | 'NIGHT'): void {
    const finalRoster = roster ?? GameEngine.buildRoster(playerRole);
    this.actorController.reset();
    this.setDrawerTarget(null);
    this.clearInputs();
    this.setScoutMode(false);
    this.engine.startMatch(playerRole, finalRoster);

    if (startPhase === 'NIGHT') {
      // Advance immediately across the PREP -> NIGHT boundary for deterministic verification
      this.engine.phaseTimer = 0.01;
    }

    const pl = this.engine.getPlayer();
    if (pl) {
      this.renderer.cam.x = pl.x;
      this.renderer.cam.y = pl.y;
      this.renderer.clampCam();
    }
    this.callbacks.onPauseChange(false);
    this.emitHudNow();
    if (startPhase !== 'NIGHT') {
      this.callbacks.onBanner(
        playerRole === 'survivor'
          ? 'TAP OR WALK INTO A ROOM TO CLAIM!'
          : 'CHARGING... HUNT BEGINS SOON!',
        'prep',
      );
    }
  }

  togglePause(): boolean {
    if (this.engine.mode === 'PLAYING') {
      this.engine.pause();
      this.clearInputs();
      this.callbacks.onPauseChange(true);
      this.emitHudNow();
      return true;
    }
    if (this.engine.mode === 'PAUSED') {
      this.engine.resume();
      this.lastTime = performance.now();
      this.callbacks.onPauseChange(false);
      this.emitHudNow();
      return false;
    }
    return false;
  }

  resume(): void {
    if (this.engine.mode === 'PAUSED') {
      this.engine.resume();
      this.lastTime = performance.now();
      this.callbacks.onPauseChange(false);
      this.emitHudNow();
    }
  }

  dispatchPlayer(cmd: GameCommand): void {
    const pl = this.engine.getPlayer();
    if (!pl) return;
    if (
      this.activeDrawerTarget !== null &&
      isDrawerInputGuarded(this.drawerOpenedAtMs, performance.now()) &&
      ((cmd.type === 'buyOrUpgrade' &&
        (cmd.target === 'buildSlot' || cmd.target === 'upgradeSlot')) ||
        cmd.type === 'sellSlot' ||
        cmd.type === 'repairBlackMarket' ||
        cmd.type === 'blackMarketTrade' ||
        cmd.type === 'throwBloodBait' ||
        cmd.type === 'mutateStructure')
    ) {
      return;
    }
    if (cmd.type === 'buyOrUpgrade' || cmd.type === 'sellSlot') {
      this.engine.previewBuildKind = null;
    }
    this.engine.dispatch(pl.id, cmd);
    this.emitHudNow();
  }

  setPreviewBuildKind(kind: BuildingKind | null): void {
    this.engine.previewBuildKind = kind;
  }

  private isSameDrawerTarget(a: DrawerTarget | null, b: DrawerTarget | null): boolean {
    if (a === b) return true;
    if (!a || !b || a.type !== b.type) return false;
    return a.type !== 'slot' || b.type !== 'slot' || a.idx === b.idx;
  }

  private setDrawerTarget(target: DrawerTarget | null): void {
    const changed = !this.isSameDrawerTarget(this.activeDrawerTarget, target);
    this.activeDrawerTarget = target;
    this.engine.selectedDrawerTarget = target;
    this.engine.previewBuildKind = null;
    if (target !== null && changed) {
      this.drawerOpenedAtMs = performance.now();
    } else if (target === null) {
      this.drawerOpenedAtMs = 0;
    }
  }

  closeDrawer(): void {
    if (this.activeDrawerTarget !== null) {
      this.setDrawerTarget(null);
      this.emitHudNow();
    }
  }

  setScoutMode(on: boolean): void {
    this.renderer.cam.scoutMode = on;
    if (!on) {
      this.renderer.cam.targetZoom = Config.CAM_ZOOM;
      this.renderer.cam.eyeDragging = false;
      this.renderer.cam.mapPanning = false;
      this.renderer.cam.panVx = 0;
      this.renderer.cam.panVy = 0;
      this.pinchDist = null;
    }
    this.callbacks.onScoutChange(on || this.renderer.cam.eyeDragging);
  }

  toggleScoutMode(): void {
    this.audio.unlock();
    this.audio.play('click');
    this.setScoutMode(!this.renderer.cam.scoutMode);
  }

  zoomScoutBy(delta: number): void {
    if (!this.renderer.cam.scoutMode) return;
    this.audio.unlock();
    this.audio.play('click');
    this.renderer.setScoutZoom(this.renderer.cam.targetZoom + delta);
  }

  fitScoutOverview(): void {
    if (!this.renderer.cam.scoutMode) return;
    this.audio.unlock();
    this.audio.play('click');
    this.renderer.fitScoutOverview();
  }

  setEyeDrag(dragging: boolean, normDx = 0, normDy = 0): void {
    this.renderer.cam.eyeDragging = dragging;
    if (dragging) {
      this.renderer.cam.panVx = Math.max(-1, Math.min(1, normDx)) * 540;
      this.renderer.cam.panVy = Math.max(-1, Math.min(1, normDy)) * 540;
      this.callbacks.onScoutChange(true);
    } else {
      this.renderer.cam.panVx = 0;
      this.renderer.cam.panVy = 0;
      this.callbacks.onScoutChange(this.renderer.cam.scoutMode);
    }
  }

  jumpToMinimap(normX: number, normY: number): void {
    if (this.engine.mode !== 'PLAYING') return;
    this.audio.play('click');
    this.renderer.cam.scoutMode = true;
    this.renderer.jumpCameraToNormalized(normX, normY);
    this.callbacks.onScoutChange(true);
  }

  emitHudNow(): void {
    this.callbacks.onHudUpdate(this.engine.getHudSnapshot(this.activeDrawerTarget));
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.rafId);
    this.unbindEvents();
  }

  private clearInputs(): void {
    this.keys.clear();
    this.activePointers.clear();
    this.pinchDist = null;
    this.pointerId = null;
    this.renderer.joy.active = false;
    this.renderer.cam.mapPanning = false;
    const pl = this.engine.getPlayer();
    if (pl && this.engine.mode === 'PLAYING') {
      this.engine.dispatch(pl.id, { type: 'moveVec', dx: 0, dy: 0 });
    }
  }

  private screenPos(clientX: number, clientY: number) {
    const r = this.renderer.canvas.getBoundingClientRect();
    return {
      x: ((clientX - r.left) / Math.max(1, r.width)) * Config.VIEW_W,
      y: ((clientY - r.top) / Math.max(1, r.height)) * Config.VIEW_H,
    };
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    this.audio.unlock();
    this.keys.add(e.code);

    if (this.engine.mode === 'PLAYING' || this.engine.mode === 'PAUSED') {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        this.togglePause();
        return;
      }
      if (this.engine.mode === 'PLAYING') {
        if (this.engine.playerRole === 'monster') {
          if (e.code === 'Space') {
            e.preventDefault();
            this.dispatchPlayer({ type: 'attack' });
          } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyQ') {
            e.preventDefault();
            this.dispatchPlayer({ type: 'dodge' });
          } else if (e.code === 'Digit1') {
            this.dispatchPlayer({ type: 'useSkill', skill: 'roar' });
          } else if (e.code === 'Digit2') {
            this.dispatchPlayer({ type: 'useSkill', skill: 'frenzy' });
          } else if (e.code === 'Digit3') {
            this.dispatchPlayer({ type: 'useSkill', skill: 'dash' });
          }
        } else if (e.code === 'KeyE') {
          this.toggleScoutMode();
        } else if (e.code === 'KeyR') {
          this.dispatchPlayer({ type: 'emergencyRepair' });
        } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'Space') {
          e.preventDefault();
          this.dispatchPlayer({ type: 'dodge' });
        } else if (e.code === 'KeyF') {
          e.preventDefault();
          this.dispatchPlayer({ type: 'fireShotgun' });
        }
      }
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private readonly onWindowBlur = () => {
    this.clearInputs();
  };

  private readonly onVisibilityChange = () => {
    if (document.hidden) {
      this.clearInputs();
    }
  };

  private readonly onWheel = (e: WheelEvent) => {
    if (this.engine.mode !== 'PLAYING' || !this.renderer.cam.scoutMode) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.14 : -0.14;
    this.renderer.setScoutZoom(this.renderer.cam.targetZoom + delta);
  };

  private readonly onPointerDown = (e: PointerEvent) => {
    if (this.engine.mode !== 'PLAYING') return;
    this.audio.unlock();
    const p = this.screenPos(e.clientX, e.clientY);
    this.activePointers.set(e.pointerId, p);

    // Two-finger pinch-to-zoom inside Scout Mode
    if (this.renderer.cam.scoutMode && this.activePointers.size >= 2) {
      const pts = Array.from(this.activePointers.values());
      this.pinchDist = Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      this.pinchMidX = (pts[0].x + pts[1].x) * 0.5;
      this.pinchMidY = (pts[0].y + pts[1].y) * 0.5;
      this.renderer.cam.mapPanning = false;
      this.renderer.joy.active = false;
      this.pointerMoved = true;
      return;
    }

    this.pointerId = e.pointerId;
    this.pointerMoved = false;
    if (this.renderer.cam.scoutMode) {
      this.renderer.cam.mapPanning = true;
      this.lastPanX = p.x;
      this.lastPanY = p.y;
      return;
    }
    this.renderer.joy = { active: true, sx: p.x, sy: p.y, cx: p.x, cy: p.y };
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    const p = this.screenPos(e.clientX, e.clientY);
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, p);
    }

    // Active two-finger pinch-to-zoom + midpoint pan in Scout Mode
    if (this.renderer.cam.scoutMode && this.activePointers.size >= 2 && this.pinchDist !== null) {
      const pts = Array.from(this.activePointers.values());
      const nextDist = Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const midX = (pts[0].x + pts[1].x) * 0.5;
      const midY = (pts[0].y + pts[1].y) * 0.5;
      const ratio = nextDist / this.pinchDist;
      this.renderer.setScoutZoom(this.renderer.cam.zoom * ratio, true);
      this.renderer.cam.x -= (midX - this.pinchMidX) / this.renderer.cam.zoom;
      this.renderer.cam.y -= (midY - this.pinchMidY) / this.renderer.cam.zoom;
      this.renderer.clampCam();
      this.pinchDist = nextDist;
      this.pinchMidX = midX;
      this.pinchMidY = midY;
      this.pointerMoved = true;
      return;
    }

    if (e.pointerId !== this.pointerId) return;
    if (this.renderer.cam.mapPanning) {
      const dx = p.x - this.lastPanX;
      const dy = p.y - this.lastPanY;
      if (Math.hypot(dx, dy) > 3) this.pointerMoved = true;
      this.renderer.cam.x -= dx / this.renderer.cam.zoom;
      this.renderer.cam.y -= dy / this.renderer.cam.zoom;
      this.renderer.clampCam();
      this.lastPanX = p.x;
      this.lastPanY = p.y;
      return;
    }
    if (!this.renderer.joy.active) return;
    const dx = p.x - this.renderer.joy.sx;
    const dy = p.y - this.renderer.joy.sy;
    const d = Math.hypot(dx, dy);

    // Prevent accidental micro-drags while tapping floor build slots from pulling a resting player off their bed
    const pSurv = this.engine.getPlayerSurvivor();
    const isRestingInBed = Boolean(pSurv && pSurv.isSleeping);
    const deadzone = isRestingInBed ? 26 : 6;
    const tapThreshold = isRestingInBed ? 16 : 10;

    if (d > tapThreshold) this.pointerMoved = true;
    const c = Math.min(d, 38);
    const a = Math.atan2(dy, dx);
    this.renderer.joy.cx = this.renderer.joy.sx + Math.cos(a) * c;
    this.renderer.joy.cy = this.renderer.joy.sy + Math.sin(a) * c;

    const pl = this.engine.getPlayer();
    if (pl && d > deadzone) {
      if (this.renderer.cam.scoutMode) this.setScoutMode(false);
      this.engine.dispatch(pl.id, { type: 'moveVec', dx: Math.cos(a), dy: Math.sin(a) });
    }
  };

  private readonly onPointerEnd = (e: PointerEvent) => {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) {
      this.pinchDist = null;
    }

    if (e.pointerId !== this.pointerId) return;
    const p = this.screenPos(e.clientX, e.clientY);
    this.renderer.cam.mapPanning = false;
    this.renderer.joy.active = false;
    this.pointerId = null;

    const pl = this.engine.getPlayer();
    if (pl) this.engine.dispatch(pl.id, { type: 'moveVec', dx: 0, dy: 0 });

    if (!this.pointerMoved && this.engine.mode === 'PLAYING' && this.engine.playerRole === 'survivor') {
      const w = this.renderer.screenToWorld(p.x, p.y);
      const res = this.engine.handleSurvivorTap(w.x, w.y);
      if (!res.claimedRoom) {
        if (res.drawerTarget !== null) {
          // Stop synthetic mobile click bleed-through so tapping a slot NEVER auto-builds a structure
          if (e.cancelable) e.preventDefault();
          e.stopPropagation();
          this.audio.play('click');
        }
        this.setDrawerTarget(res.drawerTarget);
        this.emitHudNow();
      }
    }
  };

  private readonly onResize = () => {
    this.renderer.resize();
  };

  private bindEvents(): void {
    const cvs = this.renderer.canvas;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    cvs.addEventListener('pointerdown', this.onPointerDown);
    cvs.addEventListener('pointermove', this.onPointerMove);
    cvs.addEventListener('pointerup', this.onPointerEnd);
    cvs.addEventListener('pointercancel', this.onPointerEnd);
    cvs.addEventListener('wheel', this.onWheel, { passive: false });

    if (typeof ResizeObserver !== 'undefined' && cvs.parentElement) {
      this.resizeObserver = new ResizeObserver(() => this.renderer.resize());
      this.resizeObserver.observe(cvs.parentElement);
    }
  }

  private unbindEvents(): void {
    const cvs = this.renderer.canvas;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    cvs.removeEventListener('pointerdown', this.onPointerDown);
    cvs.removeEventListener('pointermove', this.onPointerMove);
    cvs.removeEventListener('pointerup', this.onPointerEnd);
    cvs.removeEventListener('pointercancel', this.onPointerEnd);
    cvs.removeEventListener('wheel', this.onWheel);
    this.resizeObserver?.disconnect();
  }

  private readonly loop = (now: number) => {
    if (this.destroyed) return;
    const dt = Math.min((now - this.lastTime) / 1000, Config.MAX_DT);
    this.lastTime = now;

    if (this.engine.mode === 'PLAYING' && !this.renderer.joy.active) {
      const dx =
        (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
        (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
      const dy =
        (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) -
        (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0);
      const pl = this.engine.getPlayer();
      if (pl && (dx || dy)) {
        if (this.renderer.cam.scoutMode) this.setScoutMode(false);
        this.engine.dispatch(pl.id, { type: 'moveVec', dx, dy });
      } else if (pl && (!('path' in pl) || pl.path.length === 0)) {
        this.engine.dispatch(pl.id, { type: 'moveVec', dx: 0, dy: 0 });
      }
    }

    if (this.engine.mode === 'PLAYING') {
      this.actorController.update(dt, this.engine, (actorId, cmd) =>
        this.engine.dispatch(actorId, cmd),
      );
    }

    this.engine.update(dt);
    this.renderer.updateCam(dt);
    this.renderer.render();

    if (this.minimapCanvas && this.engine.mode === 'PLAYING') {
      const mCtx = this.minimapCanvas.getContext('2d');
      if (mCtx) {
        this.renderer.renderMinimap(mCtx, this.minimapCanvas.width, this.minimapCanvas.height);
      }
    }

    this.hudAcc += dt;
    if (this.hudAcc >= Config.HUD_SYNC_INTERVAL) {
      this.hudAcc = 0;
      if (this.engine.mode === 'PLAYING') {
        this.emitHudNow();
      }
    }

    this.rafId = requestAnimationFrame(this.loop);
  };
}
