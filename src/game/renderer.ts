import { AssetManager } from './assets';
import { Config } from './config';
import { GameEngine, getSlotOverclockBonus } from './engine';
import { GridNav } from './nav';
import {
  createHorrorLightRig,
  createViewportVignettes,
  drawBloodBaitVfx,
  drawCombatFX,
  drawHorrorLighting,
  drawHorrorScreenOverlays,
  drawMonsterAfterimages,
  drawMonsterAuras,
  drawMonsterFallbackPrepLabel,
  drawMonsterSpritePrepLabel,
  drawRoomOverlays,
  drawScoutViewfinder,
  drawSummoningCircleVfx,
  drawTurretMuzzleFlash,
  drawVirtualJoystick,
  isCircleInFrustum,
  isRectInFrustum,
  type CameraFrustum,
  type HorrorLightRig,
} from './rendererVfx';
import type {
  CameraState,
  JoystickState,
  LootCrate,
  Monster,
  Room,
  RoomSlot,
  Survivor,
  Vec2,
  WoodlandZombie,
  WoodsEmerald,
  WoodsTree,
} from './types';

export { isCircleInFrustum, isRectInFrustum, type CameraFrustum } from './rendererVfx';

export function getCameraFrustum(
  camX: number,
  camY: number,
  zoom: number,
  margin = 84,
): CameraFrustum {
  const hw = Config.VIEW_W / 2 / zoom + margin;
  const hh = Config.VIEW_H / 2 / zoom + margin;
  return {
    minX: camX - hw,
    maxX: camX + hw,
    minY: camY - hh,
    maxY: camY + hh,
  };
}

export function clampScoutZoom(zoom: number): number {
  return Math.max(Config.SCOUT_ZOOM_MIN, Math.min(Config.SCOUT_ZOOM_MAX, zoom));
}

export function clampCameraBounds(x: number, y: number, zoom: number): Vec2 {
  const hw = Config.VIEW_W / 2 / zoom;
  const hh = Config.VIEW_H / 2 / zoom;
  const totalW = Config.TOTAL_MAX_X - Config.TOTAL_MIN_X;
  const totalH = Config.TOTAL_MAX_Y - Config.TOTAL_MIN_Y;
  const midX = (Config.TOTAL_MIN_X + Config.TOTAL_MAX_X) * 0.5;
  const midY = (Config.TOTAL_MIN_Y + Config.TOTAL_MAX_Y) * 0.5;

  const cx =
    hw * 2 >= totalW
      ? midX
      : Math.max(Config.TOTAL_MIN_X + hw, Math.min(Config.TOTAL_MAX_X - hw, x));
  const cy =
    hh * 2 >= totalH
      ? midY
      : Math.max(Config.TOTAL_MIN_Y + hh, Math.min(Config.TOTAL_MAX_Y - hh, y));
  return { x: cx, y: cy };
}

const FOREST_MIN_X = -360;
const FOREST_MAX_X = 1080;
const FOREST_MIN_Y = -760;
const FOREST_MAX_Y = 1640;
const FOREST_W = FOREST_MAX_X - FOREST_MIN_X;
const FOREST_H = FOREST_MAX_Y - FOREST_MIN_Y;
const FOREST_CACHE_SCALE = 0.5;

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pure 2.5D Canvas Renderer + Camera Controller + Live Minimap Renderer.
 * Loads sprites from AssetManager (public/assets/) with full 60fps procedural Canvas fallback.
 */
export class Renderer25D {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  private readonly engine: GameEngine;
  private readonly assets: AssetManager;
  private readonly nav: GridNav;

  cam: CameraState = {
    x: Config.CENTER_X,
    y: Config.CENTER_Y,
    zoom: Config.CAM_ZOOM,
    targetZoom: Config.CAM_ZOOM,
    scoutMode: false,
    eyeDragging: false,
    mapPanning: false,
    panVx: 0,
    panVy: 0,
  };

  joy: JoystickState = { active: false, sx: 0, sy: 0, cx: 0, cy: 0 };
  scaleX = 1;
  scaleY = 1;
  private vignetteGradient: CanvasGradient | null = null;
  private dangerVignetteGradient: CanvasGradient | null = null;
  private readonly lightRig: HorrorLightRig;
  private ambientDarkness = 0.4;
  private woodsWorldCache: HTMLCanvasElement | null = null;
  private woodsCacheAssetVersion = -1;
  private woodsMistCache: HTMLCanvasElement | null = null;
  private readonly perimeterTrees: WoodsTree[];
  private readonly survivorMotion = new Map<string, { lastY: number; facingBack: boolean }>();
  private readonly monsterMotion: { lastY: number; facingBack: boolean } = {
    lastY: Config.CENTER_Y,
    facingBack: false,
  };

  constructor(
    canvas: HTMLCanvasElement,
    engine: GameEngine,
    assets: AssetManager,
    nav: GridNav,
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize 2D rendering context');
    this.ctx = ctx;
    this.engine = engine;
    this.assets = assets;
    this.nav = nav;

    const vignettes = createViewportVignettes(ctx);
    this.vignetteGradient = vignettes.vignetteGradient;
    this.dangerVignetteGradient = vignettes.dangerVignetteGradient;
    this.lightRig = createHorrorLightRig(0.35);
    this.perimeterTrees = this.createPerimeterTrees();
    this.woodsMistCache = this.createWoodsMistCache();
    this.ensureWoodsWorldCache();
  }

  resize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, Config.MAX_DPR);
    const nextW = Math.max(1, Math.round(rect.width * dpr));
    const nextH = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== nextW || this.canvas.height !== nextH) {
      this.canvas.width = nextW;
      this.canvas.height = nextH;
    }
    this.scaleX = this.canvas.width / Config.VIEW_W;
    this.scaleY = this.canvas.height / Config.VIEW_H;
  }

  clampCam(): void {
    const clamped = clampCameraBounds(this.cam.x, this.cam.y, this.cam.zoom);
    this.cam.x = clamped.x;
    this.cam.y = clamped.y;
  }

  setScoutZoom(nextZoom: number, immediate = false): void {
    const clamped = clampScoutZoom(nextZoom);
    this.cam.targetZoom = clamped;
    if (immediate) this.cam.zoom = clamped;
    this.clampCam();
  }

  fitScoutOverview(): void {
    this.cam.targetZoom = Config.SCOUT_ZOOM_FIT;
    this.cam.x = (Config.TOTAL_MIN_X + Config.TOTAL_MAX_X) * 0.5;
    this.cam.y = (Config.TOTAL_MIN_Y + Config.TOTAL_MAX_Y) * 0.5;
    this.clampCam();
  }

  updateCam(dt: number): void {
    // Smooth zoom interpolation inside pure 60fps Canvas loop
    const desiredZoom = this.cam.scoutMode ? this.cam.targetZoom : Config.CAM_ZOOM;
    const zoomLerp = 1 - Math.exp(-10 * dt);
    this.cam.zoom += (desiredZoom - this.cam.zoom) * zoomLerp;
    if (Math.abs(desiredZoom - this.cam.zoom) < 0.001) {
      this.cam.zoom = desiredZoom;
    }

    // Smooth 1.2s ambient darkness transition (PREP ~40%, NIGHT ~72%, DAY ~10%)
    const targetDarkness =
      this.engine.mode === 'TITLE' || this.engine.mode === 'MATCHMAKING'
        ? 0.42
        : this.engine.phase === 'NIGHT'
          ? 0.72
          : this.engine.phase === 'DAY'
            ? 0.1
            : 0.4;
    const maxStep = (0.32 / 1.2) * dt;
    const diff = targetDarkness - this.ambientDarkness;
    if (Math.abs(diff) <= maxStep) {
      this.ambientDarkness = targetDarkness;
    } else {
      this.ambientDarkness += Math.sign(diff) * maxStep;
    }

    if (this.engine.mode === 'TITLE' || this.engine.mode === 'MATCHMAKING') {
      // Gentle atmospheric orbit around the glowing summoning circle on Title screen
      this.cam.x = Config.CENTER_X + Math.sin(this.engine.time * 0.35) * 45;
      this.cam.y = Config.CENTER_Y + Math.cos(this.engine.time * 0.28) * 65;
      this.clampCam();
      return;
    }

    if (this.cam.eyeDragging) {
      this.cam.x += (this.cam.panVx / Math.max(0.55, this.cam.zoom)) * dt;
      this.cam.y += (this.cam.panVy / Math.max(0.55, this.cam.zoom)) * dt;
      this.clampCam();
      return;
    }
    if (this.cam.scoutMode) {
      this.clampCam();
      return;
    }
    const target = this.engine.getPlayer();
    if (target) {
      const lerp = 1 - Math.exp(-7.5 * dt);
      this.cam.x += (target.x - this.cam.x) * lerp;
      this.cam.y += (target.y - this.cam.y) * lerp;
      this.clampCam();
    }
  }

  screenToWorld(sx: number, sy: number): Vec2 {
    return {
      x: (sx - Config.VIEW_W / 2) / this.cam.zoom + this.cam.x,
      y: (sy - Config.VIEW_H / 2) / this.cam.zoom + this.cam.y,
    };
  }

  jumpCameraToNormalized(nx: number, ny: number): void {
    this.cam.x = Config.TOTAL_MIN_X + nx * (Config.TOTAL_MAX_X - Config.TOTAL_MIN_X);
    this.cam.y = Config.TOTAL_MIN_Y + ny * (Config.TOTAL_MAX_Y - Config.TOTAL_MIN_Y);
    this.clampCam();
  }

  render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.scaleX, this.scaleY);

    ctx.fillStyle = '#06080f';
    ctx.fillRect(0, 0, Config.VIEW_W, Config.VIEW_H);

    // Camera Transform (combines rumble shake + directional impact kick)
    const shkX =
      (this.engine.shake > 0.2 ? (Math.random() - 0.5) * this.engine.shake : 0) +
      this.engine.shakeDirX;
    const shkY =
      (this.engine.shake > 0.2 ? (Math.random() - 0.5) * this.engine.shake : 0) +
      this.engine.shakeDirY;

    // Camera Frustum for 60fps mobile culling (only render visible tiles, trees, crates, zombies, lights)
    const frustum = getCameraFrustum(this.cam.x, this.cam.y, this.cam.zoom, 88);

    ctx.save();
    ctx.translate(Config.VIEW_W / 2, Config.VIEW_H / 2);
    ctx.scale(this.cam.zoom, this.cam.zoom);
    ctx.translate(-this.cam.x + shkX, -this.cam.y + shkY);

    this.drawMap(ctx, frustum);
    drawRoomOverlays(
      ctx,
      this.engine.rooms,
      this.engine.time,
      this.engine.mode,
      this.engine.playerRole,
      this.engine.getPlayerSurvivor(),
      this.engine.selectedDrawerTarget,
      this.engine.previewBuildKind,
      frustum,
    );
    this.drawEntitiesYSorted(ctx, frustum);
    this.drawSurroundingWoodsMist(ctx, frustum);
    drawCombatFX(
      ctx,
      this.engine.time,
      this.engine.rooms,
      this.engine.shockwaves,
      this.engine.slashArcs,
      this.engine.projectiles,
      this.engine.particlePool,
      this.engine.floats,
      frustum,
    );

    ctx.restore();

    // Dynamic 2.5D Horror Lighting composite layer + shadow-piercing glows (frustum-culled)
    drawHorrorLighting(
      ctx,
      this.lightRig,
      this.cam,
      frustum,
      shkX,
      shkY,
      this.engine.time,
      this.engine.phase,
      this.ambientDarkness,
      this.engine.rooms,
      this.engine.lootCrates,
      this.engine.woodsEmeralds,
      this.engine.survivors,
      this.engine.projectiles,
      this.engine.monster,
      Boolean(this.assets.hasMonsterAnims() || this.assets.sheets.monster),
    );

    // Blood Bait Orb arcing projectiles & active baited-room target ring (world-space above darkness)
    if (
      this.engine.bloodBaitOrbs.length > 0 ||
      (this.engine.bloodBait.roomId !== null && this.engine.bloodBait.timer > 0)
    ) {
      ctx.save();
      ctx.translate(Config.VIEW_W / 2, Config.VIEW_H / 2);
      ctx.scale(this.cam.zoom, this.cam.zoom);
      ctx.translate(-this.cam.x + shkX, -this.cam.y + shkY);
      drawBloodBaitVfx(
        ctx,
        this.engine.time,
        this.engine.rooms,
        this.engine.bloodBaitOrbs,
        this.engine.bloodBait,
        frustum,
      );
      ctx.restore();
    }

    // Screen-space Day tint, permanent vignette, pulsing NIGHT crimson danger vignette & directional arrows
    const pSurv = this.engine.getPlayerSurvivor();
    drawHorrorScreenOverlays(
      ctx,
      this.engine.mode,
      this.engine.phase,
      this.engine.phaseTimer,
      this.engine.time,
      this.engine.playerRole,
      this.engine.dangerIntensity,
      this.engine.doorThreatFlash,
      this.engine.nightfallAlert,
      this.vignetteGradient,
      this.dangerVignetteGradient,
      this.engine.monster,
      pSurv,
      Boolean(pSurv && this.engine.inOwnRoom(pSurv)),
      this.engine.rooms,
      this.cam,
    );

    // Scout Mode subtle viewfinder corners
    if (this.cam.scoutMode || this.cam.eyeDragging) {
      drawScoutViewfinder(ctx);
    }

    // Virtual Joystick
    if (this.joy.active) {
      drawVirtualJoystick(ctx, this.joy);
    }

    ctx.restore();
  }

  /**
   * Direct Canvas rendering for the React Minimap component so entity coordinates
   * NEVER trigger React useState re-renders.
   */
  renderMinimap(mCtx: CanvasRenderingContext2D, w: number, h: number): void {
    const totalW = Config.TOTAL_MAX_X - Config.TOTAL_MIN_X;
    const totalH = Config.TOTAL_MAX_Y - Config.TOTAL_MIN_Y;
    const sx = w / totalW;
    const sy = h / totalH;
    const mx = (wx: number) => (wx - Config.TOTAL_MIN_X) * sx;
    const my = (wy: number) => (wy - Config.TOTAL_MIN_Y) * sy;

    mCtx.clearRect(0, 0, w, h);
    mCtx.fillStyle = '#080d16';
    mCtx.fillRect(0, 0, w, h);

    // North Cursed Woods yard on Minimap
    mCtx.fillStyle = '#0d1e17';
    mCtx.fillRect(
      mx(Config.WOODS_MIN_X),
      my(Config.WOODS_MIN_Y),
      (Config.WOODS_MAX_X - Config.WOODS_MIN_X) * sx,
      (Config.WOODS_MAX_Y - Config.WOODS_MIN_Y) * sy,
    );
    mCtx.strokeStyle = 'rgba(52, 211, 153, 0.28)';
    mCtx.lineWidth = 1;
    mCtx.beginPath();
    mCtx.moveTo(0, my(0));
    mCtx.lineTo(w, my(0));
    mCtx.stroke();

    // Mansion footprint backdrop
    mCtx.fillStyle = '#0d1322';
    mCtx.fillRect(mx(0), my(0), Config.WORLD_W * sx, Config.WORLD_H * sy);

    // Central cross corridors (including open north Woods Gate)
    mCtx.fillStyle = '#182235';
    mCtx.fillRect(mx(7 * Config.TILE), my(0), 4 * Config.TILE * sx, 31 * Config.TILE * sy);
    mCtx.fillRect(mx(Config.TILE), my(14 * Config.TILE), 16 * Config.TILE * sx, 4 * Config.TILE * sy);

    // Glowing Woods Gate marker
    mCtx.fillStyle = '#34d399';
    mCtx.fillRect(mx(Config.WOODS_GATE_X - 72), my(-4), 144 * sx, 3);

    // Unopened Supply Crates in Cursed Woods
    for (const c of this.engine.lootCrates) {
      if (c.opened) continue;
      mCtx.fillStyle =
        c.kind === 'gold_stash' ? '#facc15' : c.kind === 'free_door' ? '#38bdf8' : '#4ade80';
      mCtx.fillRect(mx(c.x) - 1.5, my(c.y) - 1.5, 3, 3);
    }

    // Glowing Cursed Emeralds in deeper Cursed Woods
    mCtx.fillStyle = '#34d399';
    for (const em of this.engine.woodsEmeralds) {
      if (em.collected) continue;
      const ex = mx(em.x);
      const ey = my(em.y);
      mCtx.beginPath();
      mCtx.moveTo(ex, ey - 2.6);
      mCtx.lineTo(ex + 2.2, ey);
      mCtx.lineTo(ex, ey + 2.6);
      mCtx.lineTo(ex - 2.2, ey);
      mCtx.closePath();
      mCtx.fill();
    }

    // Active Woodland Zombies
    mCtx.fillStyle = 'rgba(163, 230, 53, 0.72)';
    for (const z of this.engine.zombies) {
      if (!z.alive) continue;
      mCtx.fillRect(mx(z.x) - 1, my(z.y) - 1, 2, 2);
    }

    const playerSurv = this.engine.getPlayerSurvivor();
    const myRoomId = playerSurv ? playerSurv.roomId : null;

    // 4 Rooms
    for (const r of this.engine.rooms) {
      if (r.doorBroken) {
        mCtx.fillStyle = 'rgba(225, 29, 72, 0.35)';
      } else if (r.id === myRoomId) {
        mCtx.fillStyle = 'rgba(56, 189, 248, 0.32)';
      } else if (r.ownerId !== null) {
        mCtx.fillStyle = 'rgba(148, 163, 184, 0.22)';
      } else {
        mCtx.fillStyle = 'rgba(74, 222, 128, 0.16)';
      }
      mCtx.fillRect(mx(r.x), my(r.y), r.w * sx, r.h * sy);

      mCtx.strokeStyle =
        r.doorBroken
          ? '#f43f5e'
          : r.id === myRoomId
            ? '#38bdf8'
            : 'rgba(148, 163, 184, 0.45)';
      mCtx.lineWidth = 1;
      mCtx.strokeRect(mx(r.x) + 0.5, my(r.y) + 0.5, r.w * sx - 1, r.h * sy - 1);

      if (!r.doorBroken) {
        mCtx.fillStyle = this.engine.phase === 'DAY' ? '#facc15' : '#cbd5e1';
        mCtx.fillRect(mx(r.door.x) - 1.5, my(r.door.y) - 2.5, 3, 5);
      }
    }

    // Center summoning circle
    mCtx.strokeStyle = 'rgba(192, 132, 252, 0.7)';
    mCtx.lineWidth = 1;
    mCtx.beginPath();
    mCtx.arc(mx(Config.CENTER_X), my(Config.CENTER_Y), Config.CIRCLE_R * sx, 0, 6.283);
    mCtx.stroke();

    // Survivors
    for (const s of this.engine.survivors) {
      if (!s.alive) continue;
      mCtx.fillStyle = s.isPlayer ? '#fde047' : s.color;
      mCtx.beginPath();
      mCtx.arc(mx(s.x), my(s.y), s.isPlayer ? 3.0 : 2.1, 0, 6.283);
      mCtx.fill();
    }

    // Monster
    const mn = this.engine.monster;
    if (mn && mn.hp > 0) {
      const pulse = 3.0 + Math.sin(this.engine.time * 7) * 0.8;
      mCtx.fillStyle = 'rgba(244, 63, 94, 0.38)';
      mCtx.beginPath();
      mCtx.arc(mx(mn.x), my(mn.y), pulse + 1.8, 0, 6.283);
      mCtx.fill();

      mCtx.fillStyle = '#ff2a55';
      mCtx.beginPath();
      mCtx.arc(mx(mn.x), my(mn.y), 3.0, 0, 6.283);
      mCtx.fill();
    }

    // Camera viewport box
    const vw = (Config.VIEW_W / this.cam.zoom) * sx;
    const vh = (Config.VIEW_H / this.cam.zoom) * sy;
    const vx = mx(this.cam.x - Config.VIEW_W / 2 / this.cam.zoom);
    const vy = my(this.cam.y - Config.VIEW_H / 2 / this.cam.zoom);
    mCtx.strokeStyle = this.cam.scoutMode ? '#facc15' : 'rgba(255, 255, 255, 0.65)';
    mCtx.lineWidth = this.cam.scoutMode ? 1.5 : 1;
    mCtx.strokeRect(vx, vy, vw, vh);
  }

  private drawMap(ctx: CanvasRenderingContext2D, frustum: CameraFrustum): void {
    // 1. Pre-baked Dark HD-2D surrounding forest ground, paths, fence & baked props (frustum-cropped!)
    if (isRectInFrustum(FOREST_MIN_X, FOREST_MIN_Y, FOREST_W, FOREST_H, frustum)) {
      this.drawCursedWoodsGround(ctx, frustum);
    }

    // 2. Mansion floor & walls (frustum-culled!)
    if (isRectInFrustum(0, 0, Config.WORLD_W, Config.WORLD_H, frustum)) {
      if (this.assets.map) {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(this.assets.map, 0, 0, Config.WORLD_W, Config.WORLD_H);
        ctx.restore();
      } else {
        const T = Config.TILE;
        ctx.fillStyle = '#141c2b';
        ctx.fillRect(0, 0, Config.WORLD_W, Config.WORLD_H);

        const minCol = Math.max(0, Math.floor(frustum.minX / T));
        const maxCol = Math.min(Config.COLS, Math.ceil(frustum.maxX / T));
        const minRow = Math.max(0, Math.floor(frustum.minY / T));
        const maxRow = Math.min(Config.ROWS, Math.ceil(frustum.maxY / T));

        ctx.strokeStyle = 'rgba(255,255,255,0.045)';
        ctx.lineWidth = 1;
        for (let c = minCol; c <= maxCol; c++) {
          const x = c * T;
          ctx.beginPath();
          ctx.moveTo(x, minRow * T);
          ctx.lineTo(x, maxRow * T);
          ctx.stroke();
        }
        for (let r = minRow; r <= maxRow; r++) {
          const y = r * T;
          ctx.beginPath();
          ctx.moveTo(minCol * T, y);
          ctx.lineTo(maxCol * T, y);
          ctx.stroke();
        }

        for (const r of this.engine.rooms) {
          if (!isRectInFrustum(r.x, r.y, r.w, r.h, frustum)) continue;
          if (r.floor === 'wood') {
            ctx.fillStyle = '#3f2b1d';
            ctx.fillRect(r.x, r.y, r.w, r.h);
            ctx.strokeStyle = 'rgba(0,0,0,0.28)';
            for (let y = r.y; y < r.y + r.h; y += 16) {
              ctx.beginPath();
              ctx.moveTo(r.x, y);
              ctx.lineTo(r.x + r.w, y);
              ctx.stroke();
            }
          } else if (r.floor === 'checker') {
            const sz = 20;
            for (let y = r.y; y < r.y + r.h; y += sz) {
              for (let x = r.x; x < r.x + r.w; x += sz) {
                const odd = (Math.floor((x - r.x) / sz) + Math.floor((y - r.y) / sz)) % 2 === 0;
                ctx.fillStyle = odd ? '#3e3932' : '#282520';
                ctx.fillRect(x, y, sz, sz);
              }
            }
          } else if (r.floor === 'terra') {
            ctx.fillStyle = '#462823';
            ctx.fillRect(r.x, r.y, r.w, r.h);
            ctx.strokeStyle = 'rgba(0,0,0,0.26)';
            for (let y = r.y; y < r.y + r.h; y += 24) {
              ctx.beginPath();
              ctx.moveTo(r.x, y);
              ctx.lineTo(r.x + r.w, y);
              ctx.stroke();
            }
            for (let x = r.x; x < r.x + r.w; x += 24) {
              ctx.beginPath();
              ctx.moveTo(x, r.y);
              ctx.lineTo(x, r.y + r.h);
              ctx.stroke();
            }
          } else {
            ctx.fillStyle = '#2f3328';
            ctx.fillRect(r.x, r.y, r.w, r.h);
            ctx.fillStyle = '#45302a';
            ctx.fillRect(r.x + 24, r.y + 40, r.w - 48, r.h - 80);
            ctx.strokeStyle = 'rgba(217,119,6,0.25)';
            ctx.lineWidth = 2;
            ctx.strokeRect(r.x + 30, r.y + 46, r.w - 60, r.h - 92);
          }
        }

        const wallMinR = Math.max(0, minRow);
        const wallMaxR = Math.min(Config.ROWS - 1, maxRow);
        const wallMinC = Math.max(0, minCol);
        const wallMaxC = Math.min(Config.COLS - 1, maxCol);
        for (let row = wallMinR; row <= wallMaxR; row++) {
          for (let col = wallMinC; col <= wallMaxC; col++) {
            if (this.nav.map[row][col] !== 1) continue;
            const wx = col * T;
            const wy = row * T;
            ctx.fillStyle = '#2b374b';
            ctx.fillRect(wx, wy, T, T - 10);
            ctx.fillStyle = '#172030';
            ctx.fillRect(wx, wy + T - 10, T, 10);
            ctx.fillStyle = 'rgba(255,255,255,0.06)';
            ctx.fillRect(wx, wy, T, 3);
          }
        }
      }

      // Draw clearly marked WOODS GATE archway opening over the north corridor wall (cols 8..9, row 0)
      if (isCircleInFrustum(Config.WOODS_GATE_X, Config.WOODS_GATE_Y, 95, frustum)) {
        this.drawWoodsGate(ctx);
      }
    }

    // Center Summoning Ritual Circle pulse glow (frustum-culled!)
    drawSummoningCircleVfx(
      ctx,
      this.engine.time,
      this.engine.mode,
      this.engine.phase,
      this.engine.phaseTimer,
      frustum,
    );
  }

  private createPerimeterTrees(): WoodsTree[] {
    const rng = createSeededRng(41793);
    const out: WoodsTree[] = [];
    let nextId = 1000;

    const addCluster = (
      xMin: number,
      xMax: number,
      yMin: number,
      yMax: number,
      stepX: number,
      stepY: number,
    ) => {
      for (let y = yMin; y <= yMax; y += stepY) {
        for (let x = xMin; x <= xMax; x += stepX) {
          const tx = Math.round(x + (rng() - 0.5) * stepX * 0.65);
          const ty = Math.round(y + (rng() - 0.5) * stepY * 0.65);
          // Keep clear of playable mansion & playable Cursed Woods interior
          if (tx > -18 && tx < Config.WORLD_W + 18 && ty > -12 && ty < Config.WORLD_H + 18) {
            continue;
          }
          if (
            tx > Config.WOODS_MIN_X - 6 &&
            tx < Config.WOODS_MAX_X + 6 &&
            ty > Config.WOODS_MIN_Y - 8 &&
            ty <= 6
          ) {
            continue;
          }
          out.push({
            id: nextId++,
            x: tx,
            y: ty,
            r: 14 + Math.floor(rng() * 5),
            canopyR: 33 + Math.floor(rng() * 14),
            variant: Math.floor(rng() * 4),
          });
        }
      }
    };

    // Far North deep pine canopy beyond playable woods (y < -565)
    addCluster(FOREST_MIN_X + 24, FOREST_MAX_X - 24, FOREST_MIN_Y + 34, -578, 74, 68);
    // West decorative forest flank (x < -15 outside mansion, x < WOODS_MIN_X outside woods)
    addCluster(FOREST_MIN_X + 24, -28, -565, Config.WORLD_H + 40, 72, 74);
    // East decorative forest flank (x > 735 outside mansion, x > WOODS_MAX_X outside woods)
    addCluster(Config.WORLD_W + 28, FOREST_MAX_X - 24, -565, Config.WORLD_H + 40, 72, 74);
    // South decorative forest perimeter below mansion (y > 1295)
    addCluster(FOREST_MIN_X + 24, FOREST_MAX_X - 24, Config.WORLD_H + 34, FOREST_MAX_Y - 24, 76, 72);

    return out;
  }

  private createWoodsMistCache(): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const sz = 256;
    const cvs = document.createElement('canvas');
    cvs.width = sz;
    cvs.height = sz;
    const mCtx = cvs.getContext('2d');
    if (!mCtx) return null;

    // Seamless low-res drifting mist wisps baked once (zero ctx.shadowBlur)
    const puffs: ReadonlyArray<readonly [number, number, number, number, number]> = [
      [48, 54, 72, 34, 0.72],
      [172, 46, 84, 38, 0.65],
      [114, 132, 92, 42, 0.8],
      [226, 152, 68, 32, 0.62],
      [34, 198, 78, 36, 0.68],
      [158, 224, 86, 36, 0.74],
    ];
    for (const [px, py, rx, ry, strength] of puffs) {
      for (const ox of [-sz, 0, sz]) {
        for (const oy of [-sz, 0, sz]) {
          const cx = px + ox;
          const cy = py + oy;
          if (cx + rx < 0 || cx - rx > sz || cy + ry < 0 || cy - ry > sz) continue;
          mCtx.save();
          mCtx.translate(cx, cy);
          mCtx.scale(1, ry / rx);
          const g = mCtx.createRadialGradient(0, 0, 4, 0, 0, rx);
          g.addColorStop(0, `rgba(148, 175, 196, ${strength.toFixed(2)})`);
          g.addColorStop(0.55, `rgba(148, 175, 196, ${(strength * 0.42).toFixed(2)})`);
          g.addColorStop(1, 'rgba(148, 175, 196, 0)');
          mCtx.fillStyle = g;
          mCtx.beginPath();
          mCtx.arc(0, 0, rx, 0, 6.283);
          mCtx.fill();
          mCtx.restore();
        }
      }
    }
    return cvs;
  }

  private ensureWoodsWorldCache(): void {
    if (this.woodsWorldCache && this.woodsCacheAssetVersion === this.assets.version) return;
    if (typeof document === 'undefined') return;

    if (!this.woodsWorldCache) {
      const cvs = document.createElement('canvas');
      cvs.width = Math.round(FOREST_W * FOREST_CACHE_SCALE);
      cvs.height = Math.round(FOREST_H * FOREST_CACHE_SCALE);
      this.woodsWorldCache = cvs;
    }

    const wCtx = this.woodsWorldCache.getContext('2d');
    if (!wCtx) return;
    this.woodsCacheAssetVersion = this.assets.version;

    wCtx.save();
    wCtx.setTransform(1, 0, 0, 1, 0, 0);
    wCtx.clearRect(0, 0, this.woodsWorldCache.width, this.woodsWorldCache.height);
    wCtx.scale(FOREST_CACHE_SCALE, FOREST_CACHE_SCALE);
    wCtx.translate(-FOREST_MIN_X, -FOREST_MIN_Y);
    wCtx.imageSmoothingEnabled = false;

    // 1. Base dark mossy forest floor across entire surrounding apron (-360..1080, -760..1640)
    wCtx.fillStyle = '#091114';
    wCtx.fillRect(FOREST_MIN_X, FOREST_MIN_Y, FOREST_W, FOREST_H);

    const groundTile = this.assets.woodsGround;
    if (groundTile) {
      const tileSize = 180;
      for (let ty = FOREST_MIN_Y; ty < FOREST_MAX_Y; ty += tileSize) {
        for (let tx = FOREST_MIN_X; tx < FOREST_MAX_X; tx += tileSize) {
          // Skip tiles completely hidden beneath the mansion interior
          if (
            tx >= 0 &&
            tx + tileSize <= Config.WORLD_W &&
            ty >= 0 &&
            ty + tileSize <= Config.WORLD_H
          ) {
            continue;
          }
          wCtx.drawImage(groundTile, tx, ty, tileSize, tileSize);
        }
      }
    } else {
      // Dark mossy procedural fallback patches
      const patches: ReadonlyArray<readonly [number, number, number, number, string]> = [
        [110, -140, 120, 64, '#0f1c18'],
        [360, -180, 145, 76, '#11201a'],
        [605, -150, 115, 62, '#0e1b16'],
        [165, -420, 130, 74, '#11221b'],
        [560, -420, 130, 74, '#11221b'],
        [360, -370, 125, 65, '#0d1a16'],
        [-160, 260, 140, 180, '#0c1714'],
        [880, 320, 140, 180, '#0c1714'],
        [360, 1450, 240, 110, '#0c1714'],
      ];
      for (const [px, py, rx, ry, col] of patches) {
        wCtx.fillStyle = col;
        wCtx.beginPath();
        wCtx.ellipse(px, py, rx, ry, 0, 0, 6.283);
        wCtx.fill();
      }
    }

    // Subtle dark grounding shadow hugging the outer mansion perimeter walls
    wCtx.strokeStyle = 'rgba(2, 5, 10, 0.72)';
    wCtx.lineWidth = 22;
    wCtx.strokeRect(-4, -4, Config.WORLD_W + 8, Config.WORLD_H + 8);

    // 2. Subtle worn muddy footpaths inside North playable Cursed Woods
    wCtx.save();
    wCtx.lineCap = 'round';
    wCtx.lineJoin = 'round';
    wCtx.strokeStyle = 'rgba(24, 21, 17, 0.62)';
    wCtx.lineWidth = 42;
    wCtx.beginPath();
    wCtx.moveTo(Config.WOODS_GATE_X, 8);
    wCtx.lineTo(Config.WOODS_GATE_X, -195);
    wCtx.moveTo(Config.WOODS_GATE_X, -88);
    wCtx.lineTo(220, -110);
    wCtx.lineTo(135, -435);
    wCtx.moveTo(Config.WOODS_GATE_X, -88);
    wCtx.lineTo(505, -115);
    wCtx.lineTo(585, -435);
    wCtx.stroke();

    wCtx.strokeStyle = 'rgba(46, 40, 32, 0.4)';
    wCtx.lineWidth = 20;
    wCtx.stroke();
    wCtx.restore();

    // 3. Dark weathered timber/iron perimeter fence along the playable Cursed Woods boundary
    const wx0 = Config.WOODS_MIN_X;
    const wy0 = Config.WOODS_MIN_Y;
    const ww = Config.WOODS_MAX_X - Config.WOODS_MIN_X;
    const wh = Config.WOODS_MAX_Y - Config.WOODS_MIN_Y;
    wCtx.save();
    wCtx.strokeStyle = '#151b22';
    wCtx.lineWidth = 5;
    wCtx.strokeRect(wx0 + 4, wy0 + 4, ww - 8, wh - 4);
    wCtx.strokeStyle = '#2c3642';
    wCtx.lineWidth = 1.6;
    wCtx.strokeRect(wx0 + 4, wy0 + 4, ww - 8, wh - 4);
    // South flank fence segments connecting woods side rails to mansion north corners
    wCtx.beginPath();
    wCtx.moveTo(wx0 + 4, -2);
    wCtx.lineTo(0, -2);
    wCtx.moveTo(Config.WORLD_W, -2);
    wCtx.lineTo(Config.WOODS_MAX_X - 4, -2);
    wCtx.stroke();
    // Weathered fence posts around playable woods border
    wCtx.fillStyle = '#1f2833';
    for (let x = wx0 + 8; x <= Config.WOODS_MAX_X - 8; x += 64) {
      wCtx.fillRect(x - 3, wy0 + 1, 6, 8);
    }
    for (let y = wy0 + 48; y <= -20; y += 64) {
      wCtx.fillRect(wx0 + 1, y - 3, 8, 6);
      wCtx.fillRect(Config.WOODS_MAX_X - 9, y - 3, 8, 6);
    }
    wCtx.restore();

    // 4. Deterministically scatter baked environmental props (rocks & foliage) with contact shadows
    const rocks = (this.assets.woodsRocks ?? []).filter(
      (s): s is HTMLCanvasElement => s !== null,
    );
    const foliage = (this.assets.woodsFoliage ?? []).filter(
      (s): s is HTMLCanvasElement => s !== null,
    );

    if (rocks.length > 0 || foliage.length > 0) {
      const rng = createSeededRng(88421);
      const drawBakedProp = (
        sprite: HTMLCanvasElement,
        px: number,
        py: number,
        targetH: number,
        flipX: boolean,
      ) => {
        const dw = Math.max(8, Math.round(targetH * (sprite.width / sprite.height)));
        const dh = Math.max(8, Math.round(targetH));
        // Grounded dark elliptical contact shadow
        wCtx.fillStyle = 'rgba(2, 5, 10, 0.48)';
        wCtx.beginPath();
        wCtx.ellipse(px, py + 2, dw * 0.42, Math.max(4, dh * 0.17), 0, 0, 6.283);
        wCtx.fill();

        wCtx.save();
        wCtx.translate(px, py);
        if (flipX) wCtx.scale(-1, 1);
        wCtx.imageSmoothingEnabled = false;
        wCtx.drawImage(sprite, -dw / 2, -dh + 4, dw, dh);
        wCtx.restore();
      };

      const lootAvoid: ReadonlyArray<readonly [number, number]> = [
        [220, -110],
        [505, -115],
        [360, -195],
        [135, -435],
        [585, -435],
        [240, -315],
        [480, -315],
        [360, -370],
        [185, -470],
        [535, -470],
        [360, -510],
      ];

      const scatterZone = (
        xMin: number,
        xMax: number,
        yMin: number,
        yMax: number,
        count: number,
        rockChance: number,
        isPlayableWoods: boolean,
      ) => {
        for (let i = 0; i < count; i++) {
          const px = xMin + rng() * (xMax - xMin);
          const py = yMin + rng() * (yMax - yMin);
          // Never draw inside the mansion interior
          if (px > -12 && px < Config.WORLD_W + 12 && py > -12 && py < Config.WORLD_H + 12) {
            continue;
          }
          if (isPlayableWoods) {
            // Keep center Woods Gate corridor clear
            if (px > 272 && px < 448 && py > -135 && py < 20) continue;
            // Keep loot crate & emerald clearings clean
            let nearLoot = false;
            for (const [lx, ly] of lootAvoid) {
              if (Math.hypot(px - lx, py - ly) < 46) {
                nearLoot = true;
                break;
              }
            }
            if (nearLoot) continue;
          }

          const pickRock = rocks.length > 0 && (foliage.length === 0 || rng() < rockChance);
          if (pickRock) {
            const sp = rocks[Math.floor(rng() * rocks.length)];
            drawBakedProp(sp, px, py, 24 + rng() * 18, rng() < 0.5);
          } else if (foliage.length > 0) {
            const sp = foliage[Math.floor(rng() * foliage.length)];
            drawBakedProp(sp, px, py, 20 + rng() * 16, rng() < 0.5);
          }
        }
      };

      // Playable North woods edges & clearings fringe (avoiding center gate corridor)
      scatterZone(Config.WOODS_MIN_X + 14, 240, Config.WOODS_MIN_Y + 18, -28, 22, 0.32, true);
      scatterZone(480, Config.WOODS_MAX_X - 14, Config.WOODS_MIN_Y + 18, -28, 22, 0.32, true);
      scatterZone(120, 600, Config.WOODS_MIN_Y + 18, -240, 16, 0.28, true);

      // Dense decorative outer West, East, South & far North flanks around mansion walls
      scatterZone(FOREST_MIN_X + 18, -22, -550, Config.WORLD_H + 40, 58, 0.36, false);
      scatterZone(Config.WORLD_W + 22, FOREST_MAX_X - 18, -550, Config.WORLD_H + 40, 58, 0.36, false);
      scatterZone(FOREST_MIN_X + 20, FOREST_MAX_X - 20, Config.WORLD_H + 22, FOREST_MAX_Y - 22, 46, 0.38, false);
      scatterZone(FOREST_MIN_X + 20, FOREST_MAX_X - 20, FOREST_MIN_Y + 20, Config.WOODS_MIN_Y - 12, 34, 0.36, false);
    }

    wCtx.restore();
  }

  private drawCursedWoodsGround(ctx: CanvasRenderingContext2D, frustum: CameraFrustum): void {
    this.ensureWoodsWorldCache();
    if (!this.woodsWorldCache) {
      ctx.fillStyle = '#091114';
      ctx.fillRect(FOREST_MIN_X, FOREST_MIN_Y, FOREST_W, FOREST_H);
      return;
    }

    const visMinX = Math.max(FOREST_MIN_X, Math.floor(frustum.minX));
    const visMinY = Math.max(FOREST_MIN_Y, Math.floor(frustum.minY));
    const visMaxX = Math.min(FOREST_MAX_X, Math.ceil(frustum.maxX));
    const visMaxY = Math.min(FOREST_MAX_Y, Math.ceil(frustum.maxY));
    if (visMaxX <= visMinX || visMaxY <= visMinY) return;

    const sx = (visMinX - FOREST_MIN_X) * FOREST_CACHE_SCALE;
    const sy = (visMinY - FOREST_MIN_Y) * FOREST_CACHE_SCALE;
    const sw = (visMaxX - visMinX) * FOREST_CACHE_SCALE;
    const sh = (visMaxY - visMinY) * FOREST_CACHE_SCALE;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      this.woodsWorldCache,
      sx,
      sy,
      sw,
      sh,
      visMinX,
      visMinY,
      visMaxX - visMinX,
      visMaxY - visMinY,
    );
    ctx.restore();
  }

  private drawSurroundingWoodsMist(ctx: CanvasRenderingContext2D, frustum: CameraFrustum): void {
    const mist = this.woodsMistCache;
    if (!mist) return;
    if (!isRectInFrustum(FOREST_MIN_X, FOREST_MIN_Y, FOREST_W, FOREST_H, frustum)) return;

    const visMinX = Math.max(FOREST_MIN_X, frustum.minX);
    const visMinY = Math.max(FOREST_MIN_Y, frustum.minY);
    const visMaxX = Math.min(FOREST_MAX_X, frustum.maxX);
    const visMaxY = Math.min(FOREST_MAX_Y, frustum.maxY);
    if (visMaxX <= visMinX || visMaxY <= visMinY) return;

    const t = this.engine.time;
    ctx.save();
    // Clip strictly outside the mansion walls (0..WORLD_W, 0..WORLD_H)
    ctx.beginPath();
    ctx.rect(FOREST_MIN_X, FOREST_MIN_Y, FOREST_W, FOREST_H);
    ctx.rect(0, 0, Config.WORLD_W, Config.WORLD_H);
    ctx.clip('evenodd');

    const drawMistLayer = (tileW: number, tileH: number, vx: number, vy: number, alpha: number) => {
      const ox = (((t * vx) % tileW) + tileW) % tileW;
      const oy = (((t * vy) % tileH) + tileH) % tileH;
      const startX = Math.floor((visMinX - ox) / tileW) * tileW + ox;
      const startY = Math.floor((visMinY - oy) / tileH) * tileH + oy;
      ctx.globalAlpha = alpha;
      for (let y = startY; y < visMaxY; y += tileH) {
        for (let x = startX; x < visMaxX; x += tileW) {
          ctx.drawImage(mist, x, y, tileW, tileH);
        }
      }
    };

    // 2 slow-scrolling low-res pre-baked mist layers (zero ctx.shadowBlur)
    drawMistLayer(360, 280, 9.5, 3.2, 0.09);
    drawMistLayer(480, 360, -6.0, 2.0, 0.06);

    ctx.restore();
  }

  private drawWoodsGate(ctx: CanvasRenderingContext2D): void {
    const gx = Config.WOODS_GATE_X;
    const t = this.engine.time;
    const flickerL = 0.84 + 0.1 * Math.sin(t * 7.8) + 0.06 * Math.sin(t * 17.3);
    const flickerR = 0.84 + 0.1 * Math.sin(t * 8.4 + 1.9) + 0.06 * Math.sin(t * 19.1 + 0.7);

    ctx.save();

    // 1. Grounded gothic stone threshold seamlessly bridging cols 7..10, row 0
    ctx.fillStyle = '#151b23';
    ctx.fillRect(gx - 72, -10, 144, 52);

    // Subtle recessed stone flagstone courses & mortar seams
    ctx.fillStyle = '#1d2530';
    ctx.fillRect(gx - 66, -6, 132, 44);
    ctx.fillStyle = '#252f3d';
    ctx.fillRect(gx - 64, -4, 40, 16);
    ctx.fillRect(gx - 20, -4, 42, 16);
    ctx.fillRect(gx + 26, -4, 38, 16);
    ctx.fillRect(gx - 64, 16, 30, 18);
    ctx.fillRect(gx - 30, 16, 48, 18);
    ctx.fillRect(gx + 22, 16, 42, 18);

    // Crisp dark mortar lines + subtle weathered stone top edge
    ctx.strokeStyle = '#0b0f16';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(gx - 66, -6, 132, 44);
    ctx.beginPath();
    ctx.moveTo(gx - 66, 14);
    ctx.lineTo(gx + 66, 14);
    ctx.moveTo(gx - 22, -6);
    ctx.lineTo(gx - 22, 14);
    ctx.moveTo(gx + 24, -6);
    ctx.lineTo(gx + 24, 14);
    ctx.moveTo(gx - 32, 14);
    ctx.lineTo(gx - 32, 38);
    ctx.moveTo(gx + 20, 14);
    ctx.lineTo(gx + 20, 38);
    ctx.stroke();

    // Subtle stone threshold highlight lip & corner moss patches
    ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.fillRect(gx - 64, -5, 128, 2);
    ctx.fillStyle = '#334132';
    ctx.fillRect(gx - 65, -6, 10, 5);
    ctx.fillRect(gx + 55, -6, 10, 5);
    ctx.fillStyle = '#445441';
    ctx.fillRect(gx - 63, -5, 6, 3);
    ctx.fillRect(gx + 57, -5, 6, 3);

    // 2. Twin gothic stone gate pillars with mossy caps & warm amber iron sconces
    for (const side of [-1, 1] as const) {
      const px = gx + side * 72;
      const flk = side < 0 ? flickerL : flickerR;

      // Ground contact shadow
      ctx.fillStyle = 'rgba(4, 6, 10, 0.56)';
      ctx.fillRect(px - 12, 34, 24, 8);

      // Ashlar stone pillar shaft
      ctx.fillStyle = '#242d39';
      ctx.strokeStyle = '#090c12';
      ctx.lineWidth = 2;
      ctx.fillRect(px - 11, -14, 22, 52);
      ctx.strokeRect(px - 11, -14, 22, 52);

      // Lower shaded stone face & horizontal masonry joints
      ctx.fillStyle = '#181f29';
      ctx.fillRect(px - 10, 18, 20, 19);
      ctx.strokeStyle = '#0e131b';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(px - 10, 4);
      ctx.lineTo(px + 10, 4);
      ctx.moveTo(px - 10, 20);
      ctx.lineTo(px + 10, 20);
      ctx.stroke();

      // Beveled mossy stone pillar cap
      ctx.fillStyle = '#343f4d';
      ctx.strokeStyle = '#090c12';
      ctx.lineWidth = 1.6;
      ctx.fillRect(px - 13, -18, 26, 9);
      ctx.strokeRect(px - 13, -18, 26, 9);
      ctx.fillStyle = 'rgba(203, 213, 225, 0.14)';
      ctx.fillRect(px - 12, -17, 24, 2);

      // Subtle weathered moss flecks on pillar cap
      ctx.fillStyle = '#3c4b39';
      ctx.fillRect(px - 10, -17, 7, 4);
      ctx.fillRect(px + 3, -15, 7, 4);
      ctx.fillStyle = '#51634b';
      ctx.fillRect(px - 9, -16, 4, 2);
      ctx.fillRect(px + 5, -14, 4, 2);

      // Wrought-iron sconce bracket & tiny warm amber flame (zero ctx.shadowBlur)
      const sx = px - side * 1;
      const sy = 10;
      ctx.fillStyle = '#11161f';
      ctx.strokeStyle = '#07090d';
      ctx.lineWidth = 1.2;
      ctx.fillRect(sx - 4, sy + 2, 8, 5);
      ctx.strokeRect(sx - 4, sy + 2, 8, 5);
      ctx.fillStyle = '#2d3748';
      ctx.fillRect(sx - 5, sy + 1, 10, 2);

      // Soft warm amber light rings (layered translucent circles, no shadowBlur)
      ctx.fillStyle = `rgba(245, 158, 11, ${(0.14 * flk).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy - 1, 13, 0, 6.283);
      ctx.fill();
      ctx.fillStyle = `rgba(245, 158, 11, ${(0.28 * flk).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy - 1, 7.2, 0, 6.283);
      ctx.fill();

      // Tiny amber flame & warm parchment-gold core
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(sx, sy - 1, 3.3 * flk, 0, 6.283);
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.arc(sx, sy - 1.5, 1.65 * flk, 0, 6.283);
      ctx.fill();
    }

    // 3. Dark weathered iron archway lintel & corner gusset brackets
    ctx.fillStyle = '#141922';
    ctx.strokeStyle = '#080b10';
    ctx.lineWidth = 1.8;
    ctx.fillRect(gx - 80, -25, 160, 11);
    ctx.strokeRect(gx - 80, -25, 160, 11);

    // Subtle weathered iron bevel & corner gothic arch brackets
    ctx.fillStyle = '#2b3442';
    ctx.fillRect(gx - 78, -24, 156, 2);
    ctx.fillStyle = '#19202b';
    for (const side of [-1, 1] as const) {
      const bx = gx + side * 61;
      ctx.beginPath();
      ctx.moveTo(bx, -14);
      ctx.lineTo(bx - side * 12, -14);
      ctx.lineTo(bx, -3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Subtle wrought-iron finial spikes along lintel top
    ctx.fillStyle = '#1e2633';
    for (let i = -3; i <= 3; i++) {
      if (Math.abs(i) <= 1) continue;
      const fx = gx + i * 20;
      ctx.beginPath();
      ctx.moveTo(fx - 3, -25);
      ctx.lineTo(fx, -31);
      ctx.lineTo(fx + 3, -25);
      ctx.closePath();
      ctx.fill();
    }

    // 4. Minimal weathered iron/slate nameplate: CURSED WOODS
    ctx.fillStyle = '#121720';
    ctx.strokeStyle = '#333d4b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(gx - 54, -42, 108, 17, 3);
    ctx.fill();
    ctx.stroke();

    // Inner dark iron trim & tiny corner rivets
    ctx.strokeStyle = '#070a0f';
    ctx.lineWidth = 1;
    ctx.strokeRect(gx - 52, -40, 104, 13);
    ctx.fillStyle = '#475569';
    ctx.fillRect(gx - 50, -35, 2, 2);
    ctx.fillRect(gx + 48, -35, 2, 2);

    ctx.font = '800 9px "Oswald", "Space Grotesk", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#07090e';
    ctx.lineWidth = 2.6;
    ctx.strokeText('CURSED WOODS', gx, -33.2);
    ctx.fillStyle = '#d6cfc2';
    ctx.fillText('CURSED WOODS', gx, -33.2);

    ctx.restore();
  }


  private drawEntitiesYSorted(ctx: CanvasRenderingContext2D, frustum: CameraFrustum): void {
    const list: Array<{ y: number; fn: () => void }> = [];

    // Playable Cursed Woods trees (frustum-culled!)
    for (let i = 0; i < this.engine.woodsTrees.length; i++) {
      const tr = this.engine.woodsTrees[i];
      if (!isCircleInFrustum(tr.x, tr.y - tr.canopyR * 0.9, tr.canopyR * 1.65, frustum)) continue;
      list.push({ y: tr.y, fn: () => this.drawWoodsTree(ctx, tr) });
    }

    // Purely decorative outer perimeter forest trees (West/East/South/far North, zero collision, frustum-culled!)
    for (let i = 0; i < this.perimeterTrees.length; i++) {
      const tr = this.perimeterTrees[i];
      if (!isCircleInFrustum(tr.x, tr.y - tr.canopyR * 0.9, tr.canopyR * 1.65, frustum)) continue;
      list.push({ y: tr.y, fn: () => this.drawWoodsTree(ctx, tr) });
    }

    // Glowing Supply Crates (frustum-culled!)
    for (let i = 0; i < this.engine.lootCrates.length; i++) {
      const c = this.engine.lootCrates[i];
      if (c.opened && c.openAnim <= 0) continue;
      if (!isCircleInFrustum(c.x, c.y, 44, frustum)) continue;
      list.push({ y: c.y, fn: () => this.drawLootCrate(ctx, c) });
    }

    // Glowing Cursed Emeralds (frustum-culled!)
    for (let i = 0; i < this.engine.woodsEmeralds.length; i++) {
      const em = this.engine.woodsEmeralds[i];
      if (em.collected && em.collectAnim <= 0) continue;
      if (!isCircleInFrustum(em.x, em.y, 40, frustum)) continue;
      list.push({ y: em.y, fn: () => this.drawWoodsEmerald(ctx, em) });
    }

    // Woodland Zombies / Crawlers (frustum-culled!)
    for (let i = 0; i < this.engine.zombies.length; i++) {
      const z = this.engine.zombies[i];
      if (!z.alive) continue;
      if (!isCircleInFrustum(z.x, z.y, 34, frustum)) continue;
      list.push({ y: z.y + 2, fn: () => this.drawWoodlandZombie(ctx, z) });
    }

    // Mansion rooms (frustum-culled!)
    for (const r of this.engine.rooms) {
      if (!isRectInFrustum(r.x - 45, r.y - 45, r.w + 90, r.h + 90, frustum)) continue;
      list.push({ y: r.bed.y, fn: () => this.drawBed(ctx, r) });
      list.push({ y: r.blackMarketPos.y, fn: () => this.drawBlackMarket(ctx, r) });
      list.push({ y: r.door.y + 20, fn: () => this.drawDoor(ctx, r) });
      for (let i = 0; i < r.slots.length; i++) {
        const sl = r.slots[i];
        if (sl.building) list.push({ y: sl.y, fn: () => this.drawBuilding(ctx, sl, r, i) });
      }
    }

    for (const s of this.engine.survivors) {
      if (s.alive && isCircleInFrustum(s.x, s.y - 16, 46, frustum)) {
        list.push({ y: s.y + 4, fn: () => this.drawSurvivor(ctx, s) });
      }
    }

    if (this.engine.monster && this.engine.monster.hp > 0) {
      const m = this.engine.monster;
      if (isCircleInFrustum(m.x, m.y - 24, 62, frustum)) {
        list.push({ y: m.y + 6, fn: () => this.drawMonster(ctx, m) });
      }
    }

    list.sort((a, b) => a.y - b.y);
    for (const item of list) item.fn();
  }

  private drawWoodsTree(ctx: CanvasRenderingContext2D, tr: WoodsTree): void {
    const { x, y, r, canopyR, variant } = tr;
    const t = this.engine.time;
    const swayRot = Math.sin(t * 1.4 + tr.id * 1.7) * 0.022;

    ctx.save();
    // Grounded dark contact shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath();
    ctx.ellipse(x + 2, y + 6, canopyR * 0.72, r * 0.68, 0, 0, 6.283);
    ctx.fill();

    const treeSprites = this.assets.trees;
    const sprite =
      treeSprites && treeSprites.length > 0 ? treeSprites[variant % treeSprites.length] : null;
    if (sprite) {
      const targetH = Math.round(canopyR * 2.55);
      const targetW = Math.round(targetH * (sprite.width / sprite.height));
      ctx.translate(x, y + 8);
      ctx.rotate(swayRot);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sprite, -targetW / 2, -targetH, targetW, targetH);
      ctx.restore();
      return;
    }

    // Jagged Dark HD-2D pine fallback when sprite sheet is not yet loaded
    ctx.translate(x, y + 6);
    ctx.rotate(swayRot);

    ctx.fillStyle = '#201815';
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-r * 0.42, 0);
    ctx.lineTo(-r * 0.24, -26);
    ctx.lineTo(r * 0.24, -26);
    ctx.lineTo(r * 0.44, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const baseCols = ['#0e2120', '#112523', '#132429', '#162321'];
    const hiCols = ['#1b3a36', '#1e3e39', '#203b43', '#223632'];
    const c1 = baseCols[variant % baseCols.length];
    const c2 = hiCols[variant % hiCols.length];
    const hTot = Math.round(canopyR * 2.25);

    for (let tier = 0; tier < 3; tier++) {
      const ty = -18 - tier * (hTot * 0.24);
      const halfW = canopyR * (0.95 - tier * 0.22);
      const peakY = ty - hTot * (0.42 - tier * 0.04);

      ctx.fillStyle = tier === 2 ? c2 : c1;
      ctx.strokeStyle = '#060a0d';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, peakY);
      ctx.lineTo(-halfW, ty);
      ctx.lineTo(-halfW * 0.48, ty - 4);
      ctx.lineTo(0, ty + 3);
      ctx.lineTo(halfW * 0.48, ty - 4);
      ctx.lineTo(halfW, ty);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawLootCrate(ctx: CanvasRenderingContext2D, c: LootCrate): void {
    const t = this.engine.time;
    const gleam = 0.5 + 0.5 * Math.sin(t * 3.4 + c.pulseSeed);
    const isGold = c.kind === 'gold_stash';
    const isDoor = c.kind === 'free_door';
    const labelCol = isGold ? '#e5c67a' : isDoor ? '#a8c7dc' : '#c9c2b2';
    const bodyCol = isGold ? '#5c3c16' : isDoor ? '#1b2c3b' : '#3a2d20';
    const trimCol = isGold ? '#c9a452' : isDoor ? '#6b8ba3' : '#73614a';
    const alpha = c.opened ? Math.max(0, c.openAnim) : 1;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Grounded dark contact shadow (no cartoon/neon floor ellipse ring)
    ctx.fillStyle = 'rgba(2, 5, 10, 0.56)';
    ctx.beginPath();
    ctx.ellipse(c.x, c.y + 6, 15, 6.2, 0, 0, 6.283);
    ctx.fill();

    const rise = c.opened ? -10 * (1 - c.openAnim) : 0;
    const lootSprites = this.assets.woodsLoot;
    const spriteIdx = isGold ? 1 : isDoor ? 2 : 0;
    const sprite =
      lootSprites && lootSprites.length >= 3 ? lootSprites[spriteIdx] : null;

    if (sprite) {
      const dh = 30;
      const dw = Math.round(dh * (sprite.width / sprite.height));
      ctx.translate(c.x, c.y + 7 + rise);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sprite, -dw / 2, -dh, dw, dh);

      // Subtle muted specular gleam on unopened crates
      if (!c.opened && gleam > 0.65) {
        const gAlpha = (gleam - 0.65) / 0.35;
        const gx = -dw * 0.18;
        const gy = -dh * 0.72;
        const gs = 2.6 + gAlpha * 2.2;
        ctx.strokeStyle = isGold
          ? `rgba(253, 230, 138, ${(0.55 * gAlpha).toFixed(2)})`
          : `rgba(226, 232, 240, ${(0.45 * gAlpha).toFixed(2)})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(gx - gs, gy);
        ctx.lineTo(gx + gs, gy);
        ctx.moveTo(gx, gy - gs);
        ctx.lineTo(gx, gy + gs);
        ctx.stroke();
      }

      if (!c.opened) {
        ctx.font = '800 8px "Oswald", "Space Grotesk", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(4, 7, 12, 0.94)';
        ctx.lineWidth = 2.6;
        const tag = isGold ? `GOLD $${c.value}` : isDoor ? 'FREE DOOR +1' : `LOOT $${c.value}`;
        ctx.strokeText(tag, 0, -dh - 5);
        ctx.fillStyle = labelCol;
        ctx.fillText(tag, 0, -dh - 5);
      }
      ctx.restore();
      return;
    }

    // Grounded Dark HD-2D fallback crate
    ctx.translate(c.x, c.y + rise);
    ctx.fillStyle = bodyCol;
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 1.8;
    ctx.fillRect(-13, -15, 26, 20);
    ctx.strokeRect(-13, -15, 26, 20);

    ctx.strokeStyle = trimCol;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-10.5, -12.5, 21, 15);
    ctx.beginPath();
    ctx.moveTo(-10, -5);
    ctx.lineTo(10, -5);
    ctx.stroke();

    ctx.fillStyle = labelCol;
    ctx.fillRect(-3, -8, 6, 5);

    if (!c.opened) {
      ctx.font = '800 8px "Oswald", "Space Grotesk", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(4, 7, 12, 0.94)';
      ctx.lineWidth = 2.6;
      const tag = isGold ? `GOLD $${c.value}` : isDoor ? 'FREE DOOR +1' : `LOOT $${c.value}`;
      ctx.strokeText(tag, 0, -21);
      ctx.fillStyle = labelCol;
      ctx.fillText(tag, 0, -21);
    }
    ctx.restore();
  }

  private drawWoodsEmerald(ctx: CanvasRenderingContext2D, em: WoodsEmerald): void {
    const t = this.engine.time;
    const pulse = 0.5 + 0.5 * Math.sin(t * 4.2 + em.pulseSeed);
    const alpha = em.collected ? Math.max(0, em.collectAnim) : 1;
    const rise = em.collected ? -16 * (1 - em.collectAnim) : Math.sin(t * 3.6 + em.pulseSeed) * 2.2;

    ctx.save();
    // Subtle localized deep-emerald ground reflection (toned down from neon ring)
    ctx.globalAlpha = alpha * (0.14 + 0.08 * pulse);
    ctx.fillStyle = '#0f766e';
    ctx.beginPath();
    ctx.ellipse(em.x, em.y + 6, 12.5, 5.2, 0, 0, 6.283);
    ctx.fill();

    // Grounded dark contact shadow
    ctx.globalAlpha = alpha * 0.58;
    ctx.fillStyle = '#020617';
    ctx.beginPath();
    ctx.ellipse(em.x, em.y + 7, 9.5, 4.2, 0, 0, 6.283);
    ctx.fill();

    ctx.globalAlpha = alpha;
    const lootSprites = this.assets.woodsLoot;
    const sprite = lootSprites && lootSprites.length >= 4 ? lootSprites[3] : null;

    if (sprite) {
      const dh = 28;
      const dw = Math.round(dh * (sprite.width / sprite.height));
      ctx.translate(em.x, em.y + 6 + rise);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sprite, -dw / 2, -dh, dw, dh);

      if (!em.collected) {
        const glint = 1.8 + pulse * 1.4;
        ctx.strokeStyle = `rgba(209, 250, 229, ${(0.5 + 0.35 * pulse).toFixed(2)})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(-1 - glint, -dh + 6);
        ctx.lineTo(-1 + glint, -dh + 6);
        ctx.moveTo(-1, -dh + 6 - glint);
        ctx.lineTo(-1, -dh + 6 + glint);
        ctx.stroke();

        ctx.font = '800 8px "Oswald", "Space Grotesk", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(4, 7, 12, 0.94)';
        ctx.lineWidth = 2.6;
        ctx.strokeText('EMERALD', 0, -dh - 5);
        ctx.fillStyle = '#86d9b8';
        ctx.fillText('EMERALD', 0, -dh - 5);
      }
      ctx.restore();
      return;
    }

    // Faceted emerald fallback
    const scale = em.collected ? 1 + (1 - em.collectAnim) * 0.45 : 0.96 + pulse * 0.08;
    ctx.translate(em.x, em.y - 10 + rise);
    ctx.scale(scale, scale);

    ctx.fillStyle = '#059669';
    ctx.strokeStyle = '#022c22';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(9.5, 0);
    ctx.lineTo(0, 12);
    ctx.lineTo(-9.5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.moveTo(0, -11.5);
    ctx.lineTo(-8, 0);
    ctx.lineTo(0, -1.5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#a7f3d0';
    ctx.beginPath();
    ctx.moveTo(0, -11.5);
    ctx.lineTo(4.2, -3.5);
    ctx.lineTo(0, -1.5);
    ctx.lineTo(-4.2, -3.5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#047857';
    ctx.beginPath();
    ctx.moveTo(0, 10.5);
    ctx.lineTo(8, 0);
    ctx.lineTo(0, -1.5);
    ctx.closePath();
    ctx.fill();

    if (!em.collected) {
      ctx.font = '800 8px "Oswald", "Space Grotesk", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(4, 7, 12, 0.94)';
      ctx.lineWidth = 2.6;
      ctx.strokeText('EMERALD', 0, -18);
      ctx.fillStyle = '#86d9b8';
      ctx.fillText('EMERALD', 0, -18);
    }
    ctx.restore();
  }

  private drawBlackMarket(ctx: CanvasRenderingContext2D, r: Room): void {
    const { x, y } = r.blackMarketPos;
    const t = this.engine.time;
    const pSurv = this.engine.getPlayerSurvivor();
    const isPlayerRoom = Boolean(pSurv && pSurv.roomId === r.id);
    const isSelected =
      isPlayerRoom &&
      this.engine.selectedDrawerTarget !== null &&
      this.engine.selectedDrawerTarget.type === 'blackMarket';
    const pulse = 0.55 + 0.45 * Math.sin(t * 4.2 + r.id * 1.5);

    ctx.save();
    // Selection ring when tapped
    if (isSelected) {
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(x, y + 6, 26 + pulse * 2.5, 16 + pulse * 1.5, 0, 0, 6.283);
      ctx.stroke();
    }

    if (!r.blackMarketRepaired) {
      // Ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.beginPath();
      ctx.ellipse(x, y + 8, 21, 10, 0, 0, 6.283);
      ctx.fill();

      // Cracked dark stone rubble base
      ctx.fillStyle = '#1f2937';
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(x - 18, y + 7);
      ctx.lineTo(x - 14, y - 6);
      ctx.lineTo(x - 4, y - 12);
      ctx.lineTo(x + 8, y - 10);
      ctx.lineTo(x + 17, y - 2);
      ctx.lineTo(x + 19, y + 8);
      ctx.lineTo(x + 4, y + 11);
      ctx.lineTo(x - 10, y + 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Secondary shattered dark stone chunks
      ctx.fillStyle = '#111827';
      ctx.beginPath();
      ctx.moveTo(x - 11, y + 4);
      ctx.lineTo(x - 6, y - 8);
      ctx.lineTo(x + 5, y - 5);
      ctx.lineTo(x + 2, y + 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(x + 4, y + 5);
      ctx.lineTo(x + 9, y - 4);
      ctx.lineTo(x + 16, y + 1);
      ctx.lineTo(x + 12, y + 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Faint green glowing occult cracks seeping through rubble
      ctx.strokeStyle = `rgba(52, 211, 153, ${(0.35 + 0.45 * pulse).toFixed(2)})`;
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x - 8, y + 3);
      ctx.lineTo(x - 2, y - 3);
      ctx.lineTo(x + 5, y - 1);
      ctx.moveTo(x - 2, y - 3);
      ctx.lineTo(x + 1, y - 9);
      ctx.moveTo(x + 4, y + 6);
      ctx.lineTo(x + 9, y + 1);
      ctx.stroke();

      // Tiny crisp tag: RUIN $120
      ctx.font = '900 8px "Space Grotesk", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,0.92)';
      ctx.lineWidth = 2.6;
      const tag = `RUIN $${Config.BLACK_MARKET_REPAIR_COST}`;
      ctx.strokeText(tag, x, y + 21);
      ctx.fillStyle = isPlayerRoom ? '#6ee7b7' : '#94a3b8';
      ctx.fillText(tag, x, y + 21);
    } else {
      // Repaired Occult Green/Obsidian Black Market Terminal
      // Pulsing green ritual rune ring on floor
      ctx.strokeStyle = `rgba(52, 211, 153, ${(0.42 + 0.35 * pulse).toFixed(2)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(x, y + 7, 22, 10.5, 0, 0, 6.283);
      ctx.stroke();

      // Ground contact shadow
      ctx.fillStyle = 'rgba(0,0,0,0.56)';
      ctx.beginPath();
      ctx.ellipse(x, y + 8, 17, 7.5, 0, 0, 6.283);
      ctx.fill();

      // Obsidian stepped plinth
      ctx.fillStyle = '#090f18';
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(x - 15, y - 2, 30, 11, 3);
      ctx.fill();
      ctx.stroke();

      // Tall obsidian monolith console body
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(x - 12, y - 22, 24, 22, 4);
      ctx.fill();
      ctx.stroke();

      // Glowing emerald occult display screen
      ctx.fillStyle = '#064e3b';
      ctx.fillRect(x - 8.5, y - 18.5, 17, 11);
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x - 8.5, y - 18.5, 17, 11);

      // Animated emerald glyph bars on terminal screen
      ctx.fillStyle = `rgba(110, 231, 183, ${(0.72 + 0.28 * pulse).toFixed(2)})`;
      ctx.fillRect(x - 6, y - 16, 8, 2);
      ctx.fillRect(x - 6, y - 12.5, 12, 2);
      ctx.fillRect(x + 3.5, y - 16, 2.5, 2);

      // Hovering emerald diamond sigil above terminal
      const hoverY = y - 29 + Math.sin(t * 4.5 + r.id) * 2.2;
      ctx.fillStyle = '#34d399';
      ctx.strokeStyle = '#022c22';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, hoverY - 5.5);
      ctx.lineTo(x + 4.5, hoverY);
      ctx.lineTo(x, hoverY + 5.5);
      ctx.lineTo(x - 4.5, hoverY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#a7f3d0';
      ctx.beginPath();
      ctx.moveTo(x, hoverY - 4.5);
      ctx.lineTo(x - 3, hoverY);
      ctx.lineTo(x, hoverY - 0.5);
      ctx.closePath();
      ctx.fill();

      // Crisp tag: MARKET
      ctx.font = '900 8.5px "Space Grotesk", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,0.92)';
      ctx.lineWidth = 2.6;
      ctx.strokeText('MARKET', x, y + 21);
      ctx.fillStyle = '#34d399';
      ctx.fillText('MARKET', x, y + 21);
    }
    ctx.restore();
  }

  private drawWoodlandZombie(ctx: CanvasRenderingContext2D, z: WoodlandZombie): void {
    const bob = Math.abs(Math.sin(z.walkPhase)) * 3.0;
    const sway = Math.sin(z.walkPhase) * 0.14;

    ctx.save();
    // Grounded shadow
    ctx.fillStyle = 'rgba(0,0,0,0.46)';
    ctx.beginPath();
    ctx.ellipse(z.x, z.y + 6, 12, 5.5, 0, 0, 6.283);
    ctx.fill();

    ctx.translate(z.x, z.y - bob);
    ctx.rotate(sway);
    ctx.scale(z.facing, 1);

    // Hunched mossy crawler silhouette
    ctx.fillStyle = z.hitT > 0 ? '#ffffff' : '#2d4534';
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(-1, -8, 10, 8, -0.2, 0, 6.283);
    ctx.fill();
    ctx.stroke();

    // Reaching pale claw arms
    ctx.strokeStyle = z.hitT > 0 ? '#ffffff' : '#527359';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(4, -9);
    ctx.lineTo(13, -7 + Math.sin(z.walkPhase * 1.4) * 2.5);
    ctx.moveTo(3, -5);
    ctx.lineTo(11, -2 - Math.sin(z.walkPhase * 1.4) * 2.5);
    ctx.stroke();

    // Skull head + glowing sickly lime eyes
    ctx.fillStyle = z.hitT > 0 ? '#ffffff' : '#6b8c6e';
    ctx.beginPath();
    ctx.arc(4, -14, 6.2, 0, 6.283);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#bef264';
    ctx.beginPath();
    ctx.arc(6.5, -14.5, 1.5, 0, 6.283);
    ctx.fill();
    ctx.restore();

    // Compact HP bar when damaged
    if (z.hp < z.maxHp) {
      const pct = Math.max(0, z.hp / z.maxHp);
      ctx.fillStyle = 'rgba(0,0,0,0.78)';
      ctx.fillRect(z.x - 13, z.y - 28, 26, 4);
      ctx.fillStyle = '#84cc16';
      ctx.fillRect(z.x - 12, z.y - 27, 24 * pct, 2);
    }
  }

  private drawSpriteTransformed(
    frame: HTMLCanvasElement | null | undefined,
    x: number,
    y: number,
    targetH: number,
    scaleX: number,
    scaleY: number,
    rot: number,
    flash: boolean,
    filter?: string,
  ): boolean {
    if (!frame) return false;
    const dh = targetH;
    const dw = dh * (frame.width / frame.height);
    const ctx = this.ctx;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(x, y);
    if (rot !== 0) ctx.rotate(rot);
    ctx.scale(scaleX, scaleY);
    if (flash) {
      ctx.filter = 'brightness(2.35) contrast(1.1)';
    } else if (filter) {
      ctx.filter = filter;
    }
    ctx.drawImage(frame, -dw / 2, -dh, dw, dh);
    ctx.restore();
    return true;
  }

  private drawBed(ctx: CanvasRenderingContext2D, r: Room): void {
    const { x, y } = r.bed;
    const owner =
      r.ownerId !== null ? this.engine.survivors.find((s) => s.id === r.ownerId && s.alive) : null;
    const occupantResting = Boolean(owner && owner.isSleeping);
    const isPlayerBed = Boolean(owner && owner.isPlayer);
    const isSelected =
      isPlayerBed &&
      this.engine.selectedDrawerTarget !== null &&
      this.engine.selectedDrawerTarget.type === 'bed';

    // Subtle grounded glowing ring when claimed / resting in bed
    if (occupantResting || isSelected) {
      const pulse = 0.65 + 0.35 * Math.sin(this.engine.time * 3.6);
      ctx.save();
      ctx.strokeStyle = isSelected
        ? 'rgba(253, 224, 71, 0.9)'
        : isPlayerBed
          ? `rgba(250, 204, 21, ${(0.55 * pulse).toFixed(2)})`
          : `rgba(56, 189, 248, ${(0.35 * pulse).toFixed(2)})`;
      ctx.lineWidth = isSelected ? 2.6 : 2;
      ctx.beginPath();
      ctx.ellipse(x, y + 6, 30 + pulse * 3, 22 + pulse * 2, 0, 0, 6.283);
      ctx.stroke();

      if (isPlayerBed && occupantResting) {
        ctx.fillStyle = `rgba(250, 204, 21, ${(0.1 * pulse).toFixed(3)})`;
        ctx.fill();
      }
      ctx.restore();
    }

    const sheet = this.assets.sheets.props;
    if (
      sheet &&
      this.drawSpriteTransformed(sheet[r.bedLv >= 3 ? 1 : 0], x, y + 22, 66, 1, 1, 0, false)
    ) {
      if (r.ownerId !== null) {
        ctx.fillStyle = isPlayerBed ? '#fde047' : '#7dd3fc';
        ctx.font = '800 9.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.lineWidth = 2.6;
        const label = occupantResting && isPlayerBed ? `BED L${r.bedLv + 1} • +$${Config.BEDS[r.bedLv].inc}/s` : `BED L${r.bedLv + 1}`;
        ctx.strokeText(label, x, y + 32);
        ctx.fillText(label, x, y + 32);
      }
      return;
    }

    const steel = r.bedLv >= 3;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x - 24, y - 12, 50, 32);
    ctx.fillStyle = steel ? '#475569' : '#78350f';
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 2;
    ctx.fillRect(x - 24, y - 16, 48, 32);
    ctx.strokeRect(x - 24, y - 16, 48, 32);
    ctx.fillStyle = steel ? '#0f172a' : '#9a3412';
    ctx.fillRect(x - 20, y - 12, 30, 24);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(x + 10, y - 10, 10, 20);
    if (r.ownerId !== null) {
      ctx.fillStyle = isPlayerBed ? '#fde047' : '#7dd3fc';
      ctx.font = '800 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`BED L${r.bedLv + 1}`, x, y + 28);
    }
    ctx.restore();
  }

  private drawDoor(ctx: CanvasRenderingContext2D, r: Room): void {
    if (r.doorBroken) return;
    const recoilX = r.doorRecoil > 0 ? Math.sin(this.engine.time * 62) * r.doorRecoil * 4.5 : 0;
    const x = r.door.x + recoilX;
    const y = r.door.y;
    const openShift = r.doorOpenAmt * 22;
    const sheet = this.assets.sheets.props;
    if (
      sheet &&
      this.drawSpriteTransformed(
        sheet[r.doorLv >= 3 ? 5 : 4],
        x,
        y + 36 - openShift,
        76,
        1 + r.doorRecoil * 0.06,
        1 - r.doorRecoil * 0.04,
        0,
        r.doorFlash > 0,
      )
    ) {
      if (this.engine.phase === 'DAY') {
        ctx.save();
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
        ctx.lineWidth = 3;
        ctx.strokeRect(x - 16, y - 38, 32, 76);
        ctx.restore();
      }
      this.drawDoorBar(ctx, r);
      return;
    }

    ctx.save();
    ctx.fillStyle =
      r.doorFlash > 0
        ? '#ffffff'
        : r.doorLv === 0
          ? '#854d0e'
          : r.doorLv < 3
            ? '#64748b'
            : '#1e293b';
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 2.2;
    ctx.fillRect(x - 7, y - 36 - openShift, 14, 72);
    ctx.strokeRect(x - 7, y - 36 - openShift, 14, 72);
    if (r.doorLv >= 3) {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(x - 4, y - 24 - openShift, 8, 6);
      ctx.fillRect(x - 4, y + 18 - openShift, 8, 6);
    }
    if (this.engine.phase === 'DAY') {
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
      ctx.lineWidth = 3;
      ctx.strokeRect(x - 10, y - 38, 20, 76);
    }
    ctx.restore();
    this.drawDoorBar(ctx, r);
  }

  private drawDoorBar(ctx: CanvasRenderingContext2D, r: Room): void {
    if (r.ownerId !== null && (r.doorHp < r.doorMaxHp || r.doorLv > 0)) {
      const pct = Math.max(0, r.doorHp / r.doorMaxHp);
      ctx.fillStyle = 'rgba(0,0,0,0.8)';
      ctx.fillRect(r.door.x - 20, r.door.y - 48, 40, 6);
      ctx.fillStyle = pct > 0.4 ? '#38bdf8' : '#f43f5e';
      ctx.fillRect(r.door.x - 19, r.door.y - 47, 38 * pct, 4);
    }
  }

  private drawBuilding(
    ctx: CanvasRenderingContext2D,
    sl: RoomSlot,
    room: Room,
    slotIdx: number,
  ): void {
    const b = sl.building;
    if (!b) return;
    const { x, y } = sl;
    const t = this.engine.time;
    const sheet = this.assets.sheets.props;
    const boostBonus = getSlotOverclockBonus(room, slotIdx);

    const popScale =
      b.buildAnim > 0 ? 1 + Math.sin(b.buildAnim * Math.PI) * 0.3 - b.buildAnim * 0.28 : 1;
    const thumpX =
      (b.kind === 'printer' || b.kind === 'overclock') && b.pulseAnim > 0
        ? 1 + b.pulseAnim * 0.12
        : 1;
    const thumpY =
      (b.kind === 'printer' || b.kind === 'overclock') && b.pulseAnim > 0
        ? 1 - b.pulseAnim * 0.1
        : 1;
    const recoilScale = b.kind === 'turret' && b.recoil > 0 ? 1 - b.recoil * 0.08 : 1;
    const sx = popScale * thumpX * recoilScale;
    const sy = popScale * thumpY;

    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.44)';
    ctx.beginPath();
    ctx.ellipse(x, y + 12, 17 * popScale, 7.5 * popScale, 0, 0, 6.283);
    ctx.fill();

    if (boostBonus > 0) {
      const bp = 0.65 + 0.35 * Math.sin(t * 6.5 + slotIdx);
      ctx.strokeStyle = `rgba(250, 204, 21, ${(0.58 + 0.32 * bp).toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x, y + 12, (19.5 + bp * 1.6) * popScale, (9 + bp * 0.8) * popScale, 0, 0, 6.283);
      ctx.stroke();
    }
    ctx.restore();

    const drawBoostBadge = () => {
      if (boostBonus <= 0) return;
      const bp = 0.85 + 0.15 * Math.sin(t * 7.5 + slotIdx);
      ctx.save();
      ctx.translate(x + 15, y - 16);
      ctx.scale(bp, bp);
      ctx.fillStyle = '#422006';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, 7.2, 0, 6.283);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.font = '900 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⚡', 0, 0.5);
      ctx.restore();
    };

    if (sheet && (b.kind === 'printer' || b.kind === 'turret')) {
      const idx =
        b.kind === 'printer' ? (b.lv >= 2 ? 3 : 2) : Config.TURRETS[b.lv].laser ? 7 : 6;
      const turretFacing =
        b.kind === 'turret' ? (Math.cos(b.angle) < 0 ? -1 : 1) : 1;
      const turretTilt =
        b.kind === 'turret' ? Math.sin(b.angle) * 0.18 * turretFacing : 0;

      if (
        this.drawSpriteTransformed(
          sheet[idx],
          x,
          y + 16,
          46,
          sx * turretFacing,
          sy,
          turretTilt,
          b.muzzleT > 0.06,
        )
      ) {
        if (b.kind === 'turret' && b.muzzleT > 0) {
          drawTurretMuzzleFlash(ctx, x, y - 8, b.angle, Config.TURRETS[b.lv].laser, b.muzzleT);
        }
        if (b.kind === 'turret' && b.stun > 0) {
          ctx.save();
          ctx.strokeStyle = '#f43f5e';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(x, y, 18, 0, 6.283);
          ctx.stroke();
          ctx.restore();
        }
        drawBoostBadge();
        ctx.fillStyle = boostBonus > 0 ? '#fef08a' : '#fff';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`L${b.lv + 1}`, x, y + 25);
        return;
      }
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sx, sy);

    if (b.kind === 'printer') {
      ctx.fillStyle = b.lv >= 2 ? '#ca8a04' : '#15803d';
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 2;
      ctx.fillRect(-14, -14, 28, 24);
      ctx.strokeRect(-14, -14, 28, 24);
      ctx.fillStyle = '#4ade80';
      ctx.fillRect(-9, -9, 18, 6);
      ctx.fillStyle = '#052e16';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('$', 0, 6);
    } else if (b.kind === 'turret') {
      const laser = Config.TURRETS[b.lv].laser;
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 13, 0, 6.283);
      ctx.fill();
      ctx.stroke();
      ctx.save();
      ctx.translate(0, -2);
      ctx.rotate(b.angle);
      const rec = b.recoil * 4;
      ctx.fillStyle = laser ? '#38bdf8' : '#94a3b8';
      ctx.fillRect(-rec, -4, 18, 8);
      ctx.strokeRect(-rec, -4, 18, 8);
      ctx.restore();
      if (b.muzzleT > 0) {
        drawTurretMuzzleFlash(ctx, 0, -2, b.angle, laser, b.muzzleT);
      }
      if (b.stun > 0) {
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, 17, 0, 6.283);
        ctx.stroke();
      }
    } else if (b.kind === 'frost') {
      const cryoPulse = 0.72 + 0.28 * Math.sin(t * 5.4 + slotIdx);
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3 - Math.PI / 6;
        const rx = Math.cos(a) * 14;
        const ry = Math.sin(a) * 11 + 3;
        if (k === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 1, 10, 4.5, 0, 0, 6.283);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, -6, 7.5, 3.5, 0, 0, 6.283);
      ctx.stroke();

      ctx.fillStyle = b.beamT > 0 ? '#e0f2fe' : '#38bdf8';
      ctx.strokeStyle = '#082f49';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -22);
      ctx.lineTo(7, -8);
      ctx.lineTo(0, -2);
      ctx.lineTo(-7, -8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = `rgba(224, 242, 254, ${(0.65 + 0.35 * cryoPulse).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(0, -11, 2.8, 0, 6.283);
      ctx.fill();

      if (b.stun > 0) {
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, -2, 17, 0, 6.283);
        ctx.stroke();
      }
    } else if (b.kind === 'drone') {
      const hover = Math.sin(t * 5.2 + slotIdx * 1.4) * 3.2;
      const spin = t * 18;

      ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, 8, 12, 5.5, 0, 0, 6.283);
      ctx.stroke();

      ctx.translate(0, -8 + hover);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-15, -2);
      ctx.lineTo(15, -2);
      ctx.stroke();

      for (const side of [-1, 1]) {
        const rx = side * 14;
        const bladeW = 6.5 * Math.abs(Math.cos(spin + side));
        ctx.strokeStyle = '#bae6fd';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(rx - bladeW, -5);
        ctx.lineTo(rx + bladeW, -5);
        ctx.stroke();
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(rx, -3, 2, 0, 6.283);
        ctx.fill();
      }

      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(-10, -8, 20, 14, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = b.beamT > 0 ? '#cffafe' : '#22d3ee';
      ctx.beginPath();
      ctx.arc(0, -1, 4.2, 0, 6.283);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-1, -2, 1.5, 0, 6.283);
      ctx.fill();
    } else if (b.kind === 'overclock') {
      const pulse = 0.72 + 0.28 * Math.sin(t * 6.0 + slotIdx);
      ctx.save();
      ctx.rotate(t * 1.4);
      ctx.strokeStyle = `rgba(250, 204, 21, ${(0.55 + 0.35 * pulse).toFixed(2)})`;
      ctx.lineWidth = 2;
      for (let k = 0; k < 3; k++) {
        const a0 = (k * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(0, -2, 15.5, a0, a0 + 1.15);
        ctx.stroke();
      }
      ctx.restore();

      ctx.fillStyle = '#422006';
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        const rx = Math.cos(a) * 12.5;
        const ry = Math.sin(a) * 12.5 - 2;
        if (k === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = `rgba(254, 240, 138, ${(0.75 + 0.25 * pulse).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(0, -2, 6.2, 0, 6.283);
      ctx.fill();

      ctx.fillStyle = '#451a03';
      ctx.beginPath();
      ctx.moveTo(1.5, -7.5);
      ctx.lineTo(-3.5, -1);
      ctx.lineTo(0.2, -1);
      ctx.lineTo(-1.5, 4);
      ctx.lineTo(3.5, -2.5);
      ctx.lineTo(-0.2, -2.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    drawBoostBadge();
    ctx.fillStyle = b.kind === 'overclock' || boostBonus > 0 ? '#fef08a' : '#fff';
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`L${b.lv + 1}`, x, y + 23);
  }


  private drawSurvivor(ctx: CanvasRenderingContext2D, s: Survivor): void {
    const t = this.engine.time;
    const isWalking = s.state === 'WALK';
    const isSleeping = s.state === 'SLEEP';

    // Lightweight per-survivor Y-delta tracking (zero changes to engine.ts or types.ts)
    let motion = this.survivorMotion.get(s.id);
    if (!motion) {
      motion = { lastY: s.y, facingBack: false };
      this.survivorMotion.set(s.id, motion);
    }
    const dy = s.y - motion.lastY;
    motion.lastY = s.y;
    if (isWalking) {
      if (dy < -0.35 || (Math.abs(dy) < 0.01 && s.vy < -10)) {
        motion.facingBack = true;
      } else if (dy > 0.35 || (Math.abs(dy) < 0.01 && s.vy > 10)) {
        motion.facingBack = false;
      }
    } else {
      motion.facingBack = false;
    }

    // Grounded Dark HD-2D contact shadow + subtle muted ring ONLY for player
    const bounce = isWalking ? Math.abs(Math.sin(s.walkPhase)) * 3.4 * s.speedNorm : 0;
    const stretchWave = isWalking ? Math.sin(s.walkPhase * 2) * 0.04 * s.speedNorm : 0;
    const idleBreath = !isWalking && !isSleeping ? Math.sin(t * 2.8 + s.x * 0.03) * 0.022 : 0;
    const swayTilt = isWalking ? Math.sin(s.walkPhase) * 0.055 * s.speedNorm : 0;
    const smoothFace =
      Math.abs(s.facingSmooth) < 0.25 ? (s.facingSmooth >= 0 ? 0.25 : -0.25) : s.facingSmooth;
    const scaleX = (1 + stretchWave - idleBreath * 0.35) * smoothFace;
    const scaleY = 1 - stretchWave + idleBreath;

    ctx.save();

    // Tucked-in horizontal sleeping visual on top of the bed (never standing upright on bed)
    if (isSleeping) {
      const breathRise = Math.sin(t * 2.2 + s.x * 0.02) * 1.1;
      const headSprite =
        this.assets.survivorAnims.frontWalk[0] ?? this.assets.sheets.survivor?.[0] ?? null;

      ctx.save();
      ctx.translate(s.x, s.y + 1);

      // Subtle grounded shadow tucked onto mattress
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.beginPath();
      ctx.ellipse(0, 5, 19, 8.5, 0, 0, 6.283);
      ctx.fill();

      // Upper character head resting on the pillow (clipped cleanly above blanket line)
      if (headSprite) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(1, -13, 19, 22, 6);
        ctx.clip();
        ctx.translate(7, -1 + breathRise * 0.35);
        ctx.rotate(Math.PI * 0.44);
        ctx.imageSmoothingEnabled = false;
        const dh = 46;
        const dw = dh * (headSprite.width / headSprite.height);
        ctx.drawImage(headSprite, -dw / 2, -dh * 0.22, dw, dh);
        ctx.restore();
      } else {
        ctx.fillStyle = '#d6b499';
        ctx.strokeStyle = '#090d16';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(10, -2, 6.2, 0, 6.283);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#3b2419';
        ctx.beginPath();
        ctx.arc(11.5, -3.5, 5.5, -Math.PI * 0.75, Math.PI * 0.55);
        ctx.fill();
      }

      // Dark weathered gothic quilt/blanket draped neatly over sleeping body
      ctx.fillStyle = '#1f2937';
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(-18, -9 - breathRise * 0.4, 24, 17 + breathRise * 0.5, 5);
      ctx.fill();
      ctx.stroke();

      // Subtle folded blanket cuff & dark quilting seams
      ctx.fillStyle = '#334155';
      ctx.fillRect(2, -8 - breathRise * 0.35, 4.5, 15 + breathRise * 0.4);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.65)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-14, -2);
      ctx.lineTo(1, -2);
      ctx.moveTo(-14, 3);
      ctx.lineTo(1, 3);
      ctx.stroke();

      ctx.restore();

      // Subtle Zzz floating sleep indicator
      const zOff = (t * 12) % 13;
      const zAlpha = 0.85 - (zOff / 13) * 0.45;
      ctx.fillStyle = `rgba(186, 230, 253, ${zAlpha.toFixed(2)})`;
      ctx.font = '800 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.lineWidth = 2.4;
      ctx.strokeText('Zzz', s.x + 14, s.y - 14 - zOff);
      ctx.fillText('Zzz', s.x + 14, s.y - 14 - zOff);

      this.drawSurvivorTag(ctx, s);
      ctx.restore();
      return;
    }

    // Grounded dark HD-2D contact shadow beneath feet
    const shadowScale = 1 - bounce * 0.032;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.56)';
    ctx.beginPath();
    ctx.ellipse(s.x, s.y + 9, 15 * shadowScale, 6 * shadowScale, 0, 0, 6.283);
    ctx.fill();

    // Subtle low-alpha muted indicator ring ONLY for the human player
    if (s.isPlayer) {
      ctx.strokeStyle = 'rgba(218, 200, 150, 0.3)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(s.x, s.y + 9, 16.5 * shadowScale, 6.8 * shadowScale, 0, 0, 6.283);
      ctx.stroke();
    }

    // 1. Multi-sheet crisp Dark HD-2D Survivor sprites (default facing: RIGHT)
    if (this.assets.hasSurvivorAnims()) {
      const anims = this.assets.survivorAnims;
      const useBack = isWalking && motion.facingBack && anims.backWalk.length > 0;
      const pool = useBack
        ? anims.backWalk
        : anims.frontWalk.length > 0
          ? anims.frontWalk
          : anims.backWalk;

      if (pool.length > 0) {
        const frameIdx = isWalking
          ? ((Math.floor(s.walkPhase * 1.15) % pool.length) + pool.length) % pool.length
          : 0;
        const frame = pool[frameIdx] ?? pool[0];
        const refH = anims.frontWalk[0]?.height || pool[0].height || frame.height;
        const heightRatio = Math.max(0.86, Math.min(1.14, frame.height / Math.max(1, refH)));
        const shootRecoilX = s.state === 'SHOOT' ? -s.facing * 2.2 : 0;

        if (
          this.drawSpriteTransformed(
            frame,
            s.x + shootRecoilX,
            s.y + 11 - bounce,
            60 * heightRatio,
            scaleX,
            scaleY,
            swayTilt,
            s.hitT > 0,
          )
        ) {
          this.drawSurvivorTag(ctx, s);
          ctx.restore();
          return;
        }
      }
    }

    // 2. Fallback to legacy 4x2 survivor sprite sheet
    const sheet = this.assets.sheets.survivor;
    if (sheet) {
      let fIdx = 0;
      if (s.state === 'HURT') fIdx = 6;
      else if (s.state === 'SHOOT') fIdx = 5;
      else if (s.state === 'AIM') fIdx = 4;
      else if (isWalking) fIdx = Math.floor(s.walkPhase * 0.5) % 2 === 0 ? 1 : 2;
      else if (s.gunLv > 0) fIdx = 7;

      if (
        this.drawSpriteTransformed(
          sheet[fIdx] || sheet[0],
          s.x,
          s.y + 10 - bounce,
          64,
          scaleX,
          scaleY,
          swayTilt,
          s.hitT > 0,
        )
      ) {
        this.drawSurvivorTag(ctx, s);
        ctx.restore();
        return;
      }
    }

    // 3. Articulated 60fps Procedural Survivor Fallback
    const swing = isWalking ? Math.sin(s.walkPhase) * 6 : 0;
    const bob = isWalking ? bounce : Math.sin(t * 3) * 0.8;

    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(swayTilt);
    ctx.scale(1 + stretchWave, 1 - stretchWave + idleBreath);

    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(-7, -2 + swing * 0.5, 6, 10, 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(1, -2 - swing * 0.5, 6, 10, 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#713f12';
    ctx.beginPath();
    ctx.roundRect(-s.facing * 11 - 4, -20 - bob, 8, 15, 3);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = s.hitT > 0 ? '#ffffff' : s.color;
    ctx.beginPath();
    ctx.roundRect(-10, -22 - bob, 20, 20, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#451a03';
    ctx.fillRect(-7, -19 - bob, 14, 13);

    ctx.fillStyle = s.hitT > 0 ? '#ffffff' : '#fde68a';
    ctx.beginPath();
    ctx.arc(0, -27 - bob, 8, 0, 6.283);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(s.facing * 2 - 1, -28 - bob, 2.5, 2.5);

    if (s.gunLv > 0) {
      ctx.fillStyle = '#334155';
      ctx.fillRect(s.facing > 0 ? 4 : -22, -14 - bob, 18, 4.5);
      if (s.state === 'SHOOT') {
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(s.facing * 24, -12 - bob, 6, 0, 6.283);
        ctx.fill();
      }
    }
    ctx.restore();

    this.drawSurvivorTag(ctx, s);
    ctx.restore();
  }

  private drawSurvivorTag(ctx: CanvasRenderingContext2D, s: Survivor): void {
    const label = s.isPlayer ? 'YOU' : s.name;
    const ty = s.state === 'SLEEP' ? s.y - 26 : s.y - 58;
    ctx.font = '800 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
    ctx.lineWidth = 3;
    ctx.strokeText(label, s.x, ty);
    ctx.fillStyle = s.isPlayer ? '#fde047' : '#e2e8f0';
    ctx.fillText(label, s.x, ty);
  }

  private drawMonster(ctx: CanvasRenderingContext2D, m: Monster): void {
    const t = this.engine.time;
    drawMonsterAfterimages(ctx, m.afterimages);

    // Track vertical travel so Monster seamlessly uses 3/4 back stalk frames when moving upward
    const dy = m.y - this.monsterMotion.lastY;
    this.monsterMotion.lastY = m.y;
    if (m.state === 'WALK') {
      if (dy < -0.35 || (Math.abs(dy) < 0.01 && m.vy < -10)) {
        this.monsterMotion.facingBack = true;
      } else if (dy > 0.35 || (Math.abs(dy) < 0.01 && m.vy > 10)) {
        this.monsterMotion.facingBack = false;
      }
    } else {
      this.monsterMotion.facingBack = false;
    }

    const sc = 1 + m.lv * 0.075;
    const isPrep = this.engine.phase === 'PREP';
    const isDayBurn = this.engine.phase === 'DAY';
    const chargeIntensity =
      isPrep && this.engine.phaseTimer <= 5 ? 1 - this.engine.phaseTimer / 5 : 0;
    const prepJitterX = chargeIntensity > 0 ? Math.sin(t * 58) * chargeIntensity * 3.5 : 0;
    const prepJitterY = chargeIntensity > 0 ? Math.cos(t * 47) * chargeIntensity * 2.0 : 0;

    const mx = m.x + m.lungeX + prepJitterX;
    const my = m.y + m.lungeY + prepJitterY;
    const isWalking = m.state === 'WALK';
    const isAttacking = m.state === 'ATTACK' || m.atkAnimT > 0;
    const isRoaring = m.state === 'ROAR' || m.roarT > 0;
    const isDashing = m.state === 'DASH';

    const bounce = isWalking
      ? Math.abs(Math.sin(m.walkPhase)) * 4.4
      : isDashing
        ? Math.abs(Math.sin(t * 16)) * 5.2
        : 0;
    const breath = isPrep
      ? Math.sin(t * (3.6 + chargeIntensity * 8)) * (0.042 + chargeIntensity * 0.036)
      : !isWalking && !isDashing && !isAttacking
        ? Math.sin(t * 3.2) * 0.028
        : 0;
    const atkPunch = m.atkAnimT > 0 ? 1 + (m.atkAnimT / 0.28) * 0.1 : 1;
    const prowlLean = isDashing
      ? m.facing * 0.14
      : isWalking
        ? m.facing * 0.065
        : m.atkAnimT > 0
          ? m.facing * 0.09
          : 0;
    // All 3 Monster sprite sheets face RIGHT (+1) by default -> scaleX matches smoothFace directly
    const smoothFace =
      Math.abs(m.facingSmooth) < 0.25 ? (m.facingSmooth >= 0 ? 0.25 : -0.25) : m.facingSmooth;

    ctx.save();
    // Grounded dark elliptical contact shadow beneath Monster feet
    ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
    ctx.beginPath();
    ctx.ellipse(mx, my + 10, (24 - bounce * 0.35) * sc, 9.6 * sc, 0, 0, 6.283);
    ctx.fill();

    drawMonsterAuras(ctx, m, mx, my, sc, t, chargeIntensity);

    // 1. Multi-sheet crisp Dark HD-2D Monster animations
    if (this.assets.hasMonsterAnims()) {
      const anims = this.assets.monsterAnims;
      let frame: HTMLCanvasElement | undefined;

      if (isRoaring && anims.roar.length > 0) {
        // Open-jaw glowing red-ribcage roar frame
        frame = anims.roar[0];
      } else if (isAttacking && anims.attack.length > 0) {
        // Brief raised-claw windup into sweeping red claw-slash arc
        if (anims.attack.length >= 2) {
          frame = m.atkAnimT > 0.21 ? anims.attack[0] : anims.attack[1];
        } else {
          frame = anims.attack[0];
        }
      } else if (isDashing && anims.walk.length > 0) {
        // Aggressive sprinting run frame(s)
        const dashIdx = Math.floor(t * 14) % anims.walk.length;
        frame = anims.walk[dashIdx] ?? anims.walk[2] ?? anims.walk[0];
      } else if (isWalking) {
        const walkPool =
          this.monsterMotion.facingBack && anims.walkBack.length > 0
            ? anims.walkBack
            : anims.walk.length > 0
              ? anims.walk
              : anims.walkBack;
        if (walkPool.length > 0) {
          const wIdx =
            ((Math.floor(m.walkPhase * 1.15) % walkPool.length) + walkPool.length) %
            walkPool.length;
          frame = walkPool[wIdx] ?? walkPool[0];
        }
      } else {
        // PREP / IDLE / HURT -> idle frame with subtle breathing
        frame = anims.idle[0] ?? anims.walk[0] ?? anims.walkBack[0] ?? anims.roar[0];
      }

      if (frame) {
        const refH = anims.walk[0]?.height || anims.idle[0]?.height || frame.height;
        const heightRatio = Math.max(0.55, Math.min(1.24, frame.height / Math.max(1, refH)));
        const targetH = 84 * sc * heightRatio;
        // Subtle warm-amber/crimson tint during DAY sunlight burn without breaking silhouette
        const dayFilter =
          isDayBurn && m.hitT <= 0
            ? Math.sin(t * 12) > 0
              ? 'sepia(0.45) saturate(2.2) hue-rotate(-24deg) brightness(1.12)'
              : 'sepia(0.32) saturate(1.85) hue-rotate(-14deg) brightness(1.04)'
            : undefined;

        if (
          this.drawSpriteTransformed(
            frame,
            mx,
            my + 13 - bounce,
            targetH,
            smoothFace * (1 - breath * 0.35) * atkPunch,
            (1 + breath) * atkPunch,
            prowlLean,
            m.hitT > 0,
            dayFilter,
          )
        ) {
          if (isPrep) {
            drawMonsterSpritePrepLabel(ctx, mx, my, sc, this.engine.phaseTimer);
          }
          ctx.restore();
          return;
        }
      }
    }

    // 2. Fallback to legacy 4x2 monster sprite sheet
    const sheet = this.assets.sheets.monster;
    if (sheet) {
      let fIdx = 0;
      if (m.hitT > 0 || isDayBurn) fIdx = 7;
      else if (isRoaring) fIdx = 5;
      else if (isDashing) fIdx = 6;
      else if (isAttacking) fIdx = 4;
      else if (isWalking) fIdx = Math.floor(m.walkPhase * 0.5) % 2 === 0 ? 1 : 2;
      if (
        this.drawSpriteTransformed(
          sheet[fIdx] || sheet[0],
          mx,
          my + 12 - bounce,
          82 * sc,
          smoothFace * (1 - breath * 0.4) * atkPunch,
          (1 + breath) * atkPunch,
          prowlLean,
          m.hitT > 0,
        )
      ) {
        if (isPrep) {
          drawMonsterSpritePrepLabel(ctx, mx, my, sc, this.engine.phaseTimer);
        }
        ctx.restore();
        return;
      }
    }

    // 3. Articulated 60fps Procedural Monster Fallback
    ctx.translate(mx, my);
    ctx.rotate(prowlLean);
    ctx.scale(sc * atkPunch, sc * (1 + breath) * atkPunch);
    const bob = isWalking ? bounce : Math.sin(t * 4) * 1.2;
    const swing = isWalking ? Math.sin(m.walkPhase) * 6 : 0;

    ctx.fillStyle = '#cbd5e1';
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 5 - 2, -28 - bob);
      ctx.lineTo(i * 5, -36 - bob);
      ctx.lineTo(i * 5 + 2, -28 - bob);
      ctx.fill();
    }

    ctx.fillStyle = m.hitT > 0 ? '#ffffff' : '#18181b';
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(-16, -30 - bob, 32, 30, 10);
    ctx.fill();
    ctx.stroke();

    const slashOff = m.state === 'ATTACK' ? 9 : 0;
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.arc(-16 + swing * 0.4, -8 - bob - slashOff, 6, 0, 6.283);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(16 - swing * 0.4, -8 - bob + slashOff, 6, 0, 6.283);
    ctx.fill();

    ctx.fillStyle = '#ff2a55';
    ctx.beginPath();
    ctx.arc(m.facing * 4 - 4, -20 - bob, 3, 0, 6.283);
    ctx.arc(m.facing * 4 + 4, -20 - bob, 3, 0, 6.283);
    ctx.fill();

    if (isPrep) {
      drawMonsterFallbackPrepLabel(ctx, this.engine.phaseTimer);
    }
    ctx.restore();
  }
}
