import { AssetManager } from './assets';
import { Config } from './config';
import {
  FOREST_ZONE_1_MAX_DEPTH,
  FOREST_ZONE_2_MAX_DEPTH,
  GameEngine,
  SHRINE_LIGHT_RADIUS,
} from './engine';
import { GridNav } from './nav';
import {
  drawBloodBaitVfx, drawHorrorScreenOverlays, drawMonsterAfterimages,
  drawMonsterAuras, drawMonsterFallbackPrepLabel, drawRoomOverlays, drawScoutViewfinder,
  drawSummoningCircleVfx, drawVirtualJoystick, isCircleInFrustum,
  isRectInFrustum, type CameraFrustum,
} from './rendererVfx';
import { computeDuskNightFactor } from './worldGeometry';
import type { BuildingKind, CameraState, FloorStyle, JoystickState, Monster, Room, Survivor, Vec2 } from './types';
import { accountStorageService } from '../services/accountStorage';

const DASH_8_8: number[] = [8, 8];
const DASH_6_6: number[] = [6, 6];
const DASH_NONE: number[] = [];
const TWO_PI = 6.2831853;

export { isCircleInFrustum, isRectInFrustum, type CameraFrustum } from './rendererVfx';

export function getCameraFrustum(camX: number, camY: number, zoom: number, margin = 84): CameraFrustum {
  const hw = Config.VIEW_W / 2 / zoom + margin, hh = Config.VIEW_H / 2 / zoom + margin;
  return { minX: camX - hw, maxX: camX + hw, minY: camY - hh, maxY: camY + hh };
}
export function clampScoutZoom(zoom: number): number {
  return Math.max(Config.SCOUT_ZOOM_MIN, Math.min(Config.SCOUT_ZOOM_MAX, zoom));
}
export const MAX_SHADOW_OVERLAY_ALPHA = 0.88;
export const MIN_VISION_RADIUS_PX = 80;
export const MAX_VISION_RADIUS_PX = 110;

export interface VisibilityOverlayParams {
  readonly active: boolean;
  readonly isBlackout: boolean;
  readonly innerRadius: number;
  readonly outerRadius: number;
  readonly maxAlpha: number;
  readonly rimColor: string;
}

/**
 * Pure, testable visibility safeguard for NIGHT and BLACKOUT overlays:
 * - Guarantees a personal vision radius of 80-110px around the player.
 * - Guarantees furthest shadow opacity NEVER exceeds 88% (0.88), preventing 100% blinding darkness.
 */
export function computeVisibilityOverlayParams(
  isBlackout: boolean,
  isNight: boolean,
  hasNightOwl: boolean,
  camZoom: number,
  time: number,
  duskFactor?: number,
): VisibilityOverlayParams {
  const effectiveNight = duskFactor !== undefined ? Math.max(0, Math.min(1, duskFactor)) : isNight ? 1 : 0;
  if (!isBlackout && effectiveNight <= 0.01) {
    return {
      active: false,
      isBlackout: false,
      innerRadius: 0,
      outerRadius: 0,
      maxAlpha: 0,
      rimColor: 'rgba(0,0,0,0)',
    };
  }
  const flicker = isBlackout ? Math.sin(time * 16) * 2.0 + Math.sin(time * 27) * 1.2 : 0;
  const baseRadius = isBlackout ? (hasNightOwl ? 106 : 92) : hasNightOwl ? 110 : 104;
  const scaled = (baseRadius + flicker) * Math.max(0.85, Math.min(1.15, camZoom));
  const outerRadius = Math.max(MIN_VISION_RADIUS_PX, Math.min(MAX_VISION_RADIUS_PX, scaled));
  const innerRadius = Math.max(36, outerRadius * 0.48);
  const nightAlpha = 0.52 * effectiveNight;
  const maxAlpha = Math.min(MAX_SHADOW_OVERLAY_ALPHA, isBlackout ? 0.86 : nightAlpha);
  const rimColor = isBlackout
    ? hasNightOwl
      ? 'rgba(56,189,248,0.24)'
      : 'rgba(168,85,247,0.22)'
    : 'rgba(148,163,184,0.12)';
  return {
    active: true,
    isBlackout,
    innerRadius,
    outerRadius,
    maxAlpha,
    rimColor,
  };
}

export function clampCameraBounds(x: number, y: number, zoom: number): Vec2 {
  const hw = Config.VIEW_W / 2 / zoom, hh = Config.VIEW_H / 2 / zoom;
  const totalW = Config.TOTAL_MAX_X - Config.TOTAL_MIN_X, totalH = Config.TOTAL_MAX_Y - Config.TOTAL_MIN_Y;
  return {
    x: hw * 2 >= totalW ? (Config.TOTAL_MIN_X + Config.TOTAL_MAX_X) * 0.5 : Math.max(Config.TOTAL_MIN_X + hw, Math.min(Config.TOTAL_MAX_X - hw, x)),
    y: hh * 2 >= totalH ? (Config.TOTAL_MIN_Y + Config.TOTAL_MAX_Y) * 0.5 : Math.max(Config.TOTAL_MIN_Y + hh, Math.min(Config.TOTAL_MAX_Y - hh, y)),
  };
}

const BLD_STYLE: Record<BuildingKind, { tag: string; col: string }> = {
  printer: { tag: 'PR', col: '#eab308' },
  turret: { tag: 'TR', col: '#38bdf8' },
  frost: { tag: 'FR', col: '#06b6d4' },
  drone: { tag: 'DR', col: '#22c55e' },
  overclock: { tag: 'OC', col: '#a855f7' },
};

/** Ultra-lightweight 60 FPS Greybox Prototype Renderer (zero images, shadows, caches, or gradients). */
export class Renderer25D {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  private readonly engine: GameEngine;
  private readonly nav: GridNav;

  cam: CameraState = {
    x: Config.CENTER_X, y: Config.CENTER_Y, zoom: Config.CAM_ZOOM, targetZoom: Config.CAM_ZOOM,
    scoutMode: false, eyeDragging: false, mapPanning: false, panVx: 0, panVy: 0,
  };
  joy: JoystickState = { active: false, sx: 0, sy: 0, cx: 0, cy: 0 };
  scaleX = 1;
  scaleY = 1;
  private readonly frustum: CameraFrustum = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  private readonly survAngles = new Float32Array(32);
  private readonly survAngleInit = new Uint8Array(32);
  private monsterHeading = 0;
  private lastSiegeHitCount = 0;
  private siegeShakeT = 0;

  constructor(canvas: HTMLCanvasElement, engine: GameEngine, _assets: AssetManager, nav: GridNav) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize 2D rendering context');
    this.ctx = ctx;
    this.engine = engine;
    this.nav = nav;
  }

  resize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, Config.MAX_DPR);
    const w = Math.max(1, Math.round(rect.width * dpr)), h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.scaleX = this.canvas.width / Config.VIEW_W;
    this.scaleY = this.canvas.height / Config.VIEW_H;
  }

  clampCam(): void {
    const hw = Config.VIEW_W / 2 / this.cam.zoom;
    const hh = Config.VIEW_H / 2 / this.cam.zoom;
    const maxY = Math.max(Config.TOTAL_MAX_Y, this.engine.hellZone.bounds.maxY);
    const totalW = Config.TOTAL_MAX_X - Config.TOTAL_MIN_X;
    const totalH = maxY - Config.TOTAL_MIN_Y;
    this.cam.x =
      hw * 2 >= totalW
        ? (Config.TOTAL_MIN_X + Config.TOTAL_MAX_X) * 0.5
        : Math.max(Config.TOTAL_MIN_X + hw, Math.min(Config.TOTAL_MAX_X - hw, this.cam.x));
    this.cam.y =
      hh * 2 >= totalH
        ? (Config.TOTAL_MIN_Y + maxY) * 0.5
        : Math.max(Config.TOTAL_MIN_Y + hh, Math.min(maxY - hh, this.cam.y));
  }
  setScoutZoom(nextZoom: number, immediate = false): void {
    const z = clampScoutZoom(nextZoom);
    this.cam.targetZoom = z;
    if (immediate) this.cam.zoom = z;
    this.clampCam();
  }
  fitScoutOverview(): void {
    const maxY = Math.max(Config.TOTAL_MAX_Y, this.engine.hellZone.bounds.maxY);
    this.cam.targetZoom = Config.SCOUT_ZOOM_FIT;
    this.cam.x = (Config.TOTAL_MIN_X + Config.TOTAL_MAX_X) * 0.5;
    this.cam.y = (Config.TOTAL_MIN_Y + maxY) * 0.5;
    this.clampCam();
  }

  updateCam(dt: number): void {
    const desired = this.cam.scoutMode ? this.cam.targetZoom : Config.CAM_ZOOM;
    this.cam.zoom += (desired - this.cam.zoom) * (1 - Math.exp(-10 * dt));
    if (Math.abs(desired - this.cam.zoom) < 0.001) this.cam.zoom = desired;
    if (this.engine.mode === 'TITLE' || this.engine.mode === 'MATCHMAKING') {
      this.cam.x = Config.CENTER_X + Math.sin(this.engine.time * 0.35) * 45;
      this.cam.y = Config.CENTER_Y + Math.cos(this.engine.time * 0.28) * 65;
    } else if (this.cam.eyeDragging) {
      const z = Math.max(0.55, this.cam.zoom);
      this.cam.x += (this.cam.panVx / z) * dt;
      this.cam.y += (this.cam.panVy / z) * dt;
    } else if (!this.cam.scoutMode) {
      const target = this.engine.getPlayer();
      if (target) {
        const lerp = 1 - Math.exp(-7.5 * dt);
        this.cam.x += (target.x - this.cam.x) * lerp;
        this.cam.y += (target.y - this.cam.y) * lerp;
      }
    }
    if (this.siegeShakeT > 0) this.siegeShakeT = Math.max(0, this.siegeShakeT - dt);
    const m = this.engine.monster;
    if (m) {
      if (m.siegeHitCount !== this.lastSiegeHitCount) {
        if (m.siegeHitCount > 0 && m.siegeHitCount % 4 === 0 && m.evolutions.includes('siege_breaker')) {
          this.siegeShakeT = 0.35;
        }
        this.lastSiegeHitCount = m.siegeHitCount;
      }
    } else {
      this.lastSiegeHitCount = 0;
      this.siegeShakeT = 0;
    }
    this.clampCam();
  }

  screenToWorld(sx: number, sy: number): Vec2 {
    return { x: (sx - Config.VIEW_W / 2) / this.cam.zoom + this.cam.x, y: (sy - Config.VIEW_H / 2) / this.cam.zoom + this.cam.y };
  }
  jumpCameraToNormalized(nx: number, ny: number): void {
    const maxY = Math.max(Config.TOTAL_MAX_Y, this.engine.hellZone.bounds.maxY);
    this.cam.x = Config.TOTAL_MIN_X + nx * (Config.TOTAL_MAX_X - Config.TOTAL_MIN_X);
    this.cam.y = Config.TOTAL_MIN_Y + ny * (maxY - Config.TOTAL_MIN_Y);
    this.clampCam();
  }
  render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.scaleX, this.scaleY);
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 0, Config.VIEW_W, Config.VIEW_H);
    const siegeAmp = this.siegeShakeT > 0 ? 12 * (this.siegeShakeT / 0.35) : 0;
    const shkX =
      (this.engine.shake > 0.2 ? (Math.random() - 0.5) * this.engine.shake : 0) +
      (siegeAmp > 0 ? (Math.random() - 0.5) * siegeAmp : 0) +
      this.engine.shakeDirX;
    const shkY =
      (this.engine.shake > 0.2 ? (Math.random() - 0.5) * this.engine.shake : 0) +
      (siegeAmp > 0 ? (Math.random() - 0.5) * siegeAmp : 0) +
      this.engine.shakeDirY;
    const hw = Config.VIEW_W / 2 / this.cam.zoom + 88;
    const hh = Config.VIEW_H / 2 / this.cam.zoom + 88;
    const f = this.frustum;
    f.minX = this.cam.x - hw;
    f.maxX = this.cam.x + hw;
    f.minY = this.cam.y - hh;
    f.maxY = this.cam.y + hh;
    const pSurv = this.engine.getPlayerSurvivor();

    ctx.save();
    ctx.translate(Config.VIEW_W / 2, Config.VIEW_H / 2);
    ctx.scale(this.cam.zoom, this.cam.zoom);
    ctx.translate(-this.cam.x + shkX, -this.cam.y + shkY);
    this.drawFloorAndWalls(ctx, f);
    this.engine.hellZone.renderFloor(ctx, f, this.engine.time);
    drawSummoningCircleVfx(ctx, this.engine.time, this.engine.mode, this.engine.phase, this.engine.phaseTimer, f);
    drawRoomOverlays(ctx, this.engine.rooms, this.engine.time, this.engine.mode, this.engine.playerRole, pSurv, this.engine.selectedDrawerTarget, this.engine.previewBuildKind, f);
    this.drawDoorwayDangerZones(ctx, f);
    this.drawWoods(ctx, f);
    this.drawRooms(ctx, f);
    this.drawSupplyDropAndRuinLoot(ctx, f);
    this.drawZombies(ctx, f);
    this.engine.hellZone.renderEntities(ctx, f, this.engine.time, this.engine.monster);
    this.drawCharacters(ctx, f);
    this.drawEnhancedCombatFX(ctx, f);
    if (this.engine.bloodBaitOrbs.length > 0 || (this.engine.bloodBait.roomId !== null && this.engine.bloodBait.timer > 0)) {
      drawBloodBaitVfx(ctx, this.engine.time, this.engine.rooms, this.engine.bloodBaitOrbs, this.engine.bloodBait, f);
    }
    ctx.restore();

    drawHorrorScreenOverlays(ctx, this.engine.mode, this.engine.phase, this.engine.phaseTimer, this.engine.time, this.engine.playerRole, this.engine.dangerIntensity, this.engine.doorThreatFlash, this.engine.nightfallAlert, null, null, this.engine.monster, pSurv, Boolean(pSurv && this.engine.inOwnRoom(pSurv)), this.engine.rooms, this.cam);
    this.drawBlackoutOverlay(ctx, pSurv, shkX, shkY);
    this.drawBloodMoonOverlay(ctx);
    if (this.engine.perfectDodgeFlash > 0.01) {
      const pf = Math.min(1, this.engine.perfectDodgeFlash);
      const vw = Config.VIEW_W;
      const vh = Config.VIEW_H;
      const rim = 16 + pf * 18;
      ctx.save();
      ctx.globalAlpha = pf * 0.42;
      ctx.strokeStyle = this.engine.playerRole === 'monster' ? '#fbbf24' : '#38bdf8';
      ctx.lineWidth = rim;
      ctx.strokeRect(0, 0, vw, vh);
      ctx.globalAlpha = pf * 0.16;
      ctx.fillStyle = this.engine.playerRole === 'monster' ? '#fef08a' : '#bae6fd';
      ctx.fillRect(0, 0, vw, vh);
      ctx.restore();
    }
    if (this.cam.scoutMode || this.cam.eyeDragging) drawScoutViewfinder(ctx);
    if (this.joy.active) drawVirtualJoystick(ctx, this.joy);
    ctx.restore();
  }

  private drawFloorAndWalls(ctx: CanvasRenderingContext2D, f: CameraFrustum): void {
    const ww = Config.WOODS_MAX_X - Config.WOODS_MIN_X;
    const northH = Config.WOODS_MAX_Y - Config.WOODS_MIN_Y;
    const flankH = Config.WOODS_FLANK_MAX_Y;
    const westW = -Config.WOODS_MIN_X;
    const eastW = Config.WOODS_MAX_X - Config.WORLD_W;

    // 1. NORTH WING — Whispering Canopy (Balanced conifer lanes & deep emerald clearings)
    if (isRectInFrustum(Config.WOODS_MIN_X, Config.WOODS_MIN_Y, ww, northH, f)) {
      const z1Y = -FOREST_ZONE_1_MAX_DEPTH;
      const z2Y = -FOREST_ZONE_2_MAX_DEPTH;
      ctx.fillStyle = '#0c1510';
      ctx.fillRect(Config.WOODS_MIN_X, Config.WOODS_MIN_Y, ww, z2Y - Config.WOODS_MIN_Y);
      ctx.fillStyle = '#101d16';
      ctx.fillRect(Config.WOODS_MIN_X, z2Y, ww, z1Y - z2Y);
      ctx.fillStyle = '#15251c';
      ctx.fillRect(Config.WOODS_MIN_X, z1Y, ww, Config.WOODS_MAX_Y - z1Y);

      // Flagstone forest entry path out of North Gate
      ctx.fillStyle = 'rgba(148, 163, 184, 0.11)';
      ctx.fillRect(Config.WOODS_GATE_X - 42, -140, 84, 140);

      ctx.save();
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.24)';
      ctx.lineWidth = 1;
      ctx.setLineDash(DASH_8_8);
      ctx.beginPath();
      ctx.moveTo(Config.WOODS_MIN_X, z1Y);
      ctx.lineTo(Config.WOODS_MAX_X, z1Y);
      ctx.moveTo(Config.WOODS_MIN_X, z2Y);
      ctx.lineTo(Config.WOODS_MAX_X, z2Y);
      ctx.stroke();
      ctx.restore();

      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(134, 239, 172, 0.58)';
      ctx.fillText('N · WHISPERING CANOPY', 24, z1Y + 14);
      ctx.fillStyle = 'rgba(94, 234, 212, 0.55)';
      ctx.fillText('ZONE 2 · MID CANOPY', 24, z2Y + 14);
      ctx.fillStyle = 'rgba(192, 132, 252, 0.62)';
      ctx.fillText('ZONE 3 · DEEP CANOPY', 24, Config.WOODS_MIN_Y + 18);
    }

    // 2. WEST WING — Bramble Hollow (Tighter ambush lanes, mossy amber floor & higher crate clusters)
    if (isRectInFrustum(Config.WOODS_MIN_X, 0, westW, flankH, f)) {
      const z1X = -FOREST_ZONE_1_MAX_DEPTH;
      const z2X = -FOREST_ZONE_2_MAX_DEPTH;
      ctx.fillStyle = '#10140f';
      ctx.fillRect(Config.WOODS_MIN_X, 0, z2X - Config.WOODS_MIN_X, flankH);
      ctx.fillStyle = '#151c14';
      ctx.fillRect(z2X, 0, z1X - z2X, flankH);
      ctx.fillStyle = '#1a2318';
      ctx.fillRect(z1X, 0, 0 - z1X, flankH);

      // Stone approach trail from West Gate
      ctx.fillStyle = 'rgba(217, 119, 6, 0.11)';
      ctx.fillRect(-150, Config.WEST_GATE_Y - 38, 150, 76);

      ctx.save();
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.22)';
      ctx.lineWidth = 1;
      ctx.setLineDash(DASH_8_8);
      ctx.beginPath();
      ctx.moveTo(z1X, 0);
      ctx.lineTo(z1X, flankH);
      ctx.moveTo(z2X, 0);
      ctx.lineTo(z2X, flankH);
      ctx.stroke();
      ctx.restore();

      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(251, 191, 36, 0.58)';
      ctx.fillText('W · BRAMBLE HOLLOW', Config.WOODS_MIN_X + 14, 24);
    }

    // 3. EAST WING — Sunken Glade (Cool mist-slate meadow & open kiting stone ring)
    if (isRectInFrustum(Config.WORLD_W, 0, eastW, flankH, f)) {
      const z1X = Config.WORLD_W + FOREST_ZONE_1_MAX_DEPTH;
      const z2X = Config.WORLD_W + FOREST_ZONE_2_MAX_DEPTH;
      ctx.fillStyle = '#0d1920';
      ctx.fillRect(Config.WORLD_W, 0, z1X - Config.WORLD_W, flankH);
      ctx.fillStyle = '#0a141a';
      ctx.fillRect(z1X, 0, z2X - z1X, flankH);
      ctx.fillStyle = '#081016';
      ctx.fillRect(z2X, 0, Config.WOODS_MAX_X - z2X, flankH);

      // Stone approach trail from East Gate + open glade kiting stone ring landmark
      ctx.fillStyle = 'rgba(56, 189, 248, 0.10)';
      ctx.fillRect(Config.WORLD_W, Config.EAST_GATE_Y - 38, 150, 76);
      ctx.save();
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(Config.WORLD_W + 255, 560, 74, 0, TWO_PI);
      ctx.stroke();
      ctx.setLineDash(DASH_8_8);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(z1X, 0);
      ctx.lineTo(z1X, flankH);
      ctx.moveTo(z2X, 0);
      ctx.lineTo(z2X, flankH);
      ctx.stroke();
      ctx.restore();

      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(94, 234, 212, 0.62)';
      ctx.fillText('E · SUNKEN GLADE', Config.WORLD_W + 16, 24);
    }

    // Southern rocky cliff edges flanking the Mansion above the Hell Zone
    if (isRectInFrustum(Config.WOODS_MIN_X, flankH - 20, ww, 48, f)) {
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(Config.WOODS_MIN_X, flankH, westW, 20);
      ctx.fillRect(Config.WORLD_W, flankH, eastW, 20);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(Config.WOODS_MIN_X, flankH);
      ctx.lineTo(0, flankH);
      ctx.moveTo(Config.WORLD_W, flankH);
      ctx.lineTo(Config.WOODS_MAX_X, flankH);
      ctx.stroke();
    }

    // 4. MANSION INTERIOR (6 Distinct Rooms + Grand Cross Corridor)
    if (isRectInFrustum(0, 0, Config.WORLD_W, Config.WORLD_H, f)) {
      ctx.fillStyle = '#181c24';
      ctx.fillRect(0, 0, Config.WORLD_W, Config.WORLD_H);

      // Subtle distinct floor tint per room so all 6 rooms read uniquely
      const roomFloorFill: Record<FloorStyle, string> = {
        wood: '#211c18',
        checker: '#1c2029',
        slate: '#1a222b',
        velvet: '#241925',
        terra: '#241c1a',
        rug: '#192320',
      };
      for (const rm of this.engine.rooms) {
        if (!isRectInFrustum(rm.x, rm.y, rm.w, rm.h, f)) continue;
        ctx.fillStyle = roomFloorFill[rm.floor] ?? '#1e2430';
        ctx.fillRect(rm.x, rm.y, rm.w, rm.h);
      }

      // Highlight the Grand West-East Forest Corridor (rows 19..21)
      ctx.fillStyle = 'rgba(34, 197, 94, 0.05)';
      ctx.fillRect(0, 19 * Config.TILE, Config.WORLD_W, 3 * Config.TILE);

      const T = Config.TILE;
      const c0 = Math.max(0, Math.floor(f.minX / T)), c1 = Math.min(Config.COLS - 1, Math.floor(f.maxX / T));
      const r0 = Math.max(0, Math.floor(f.minY / T)), r1 = Math.min(Config.ROWS - 1, Math.floor(f.maxY / T));
      ctx.fillStyle = '#334155';
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (this.nav.map[r][c] === 1) ctx.fillRect(c * T, r * T, T, T);
    }

    // 5. ALL 3 FOREST GATES (North, West, East)
    ctx.save();
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2;
    ctx.setLineDash(DASH_6_6);
    // North Gate
    if (isRectInFrustum(Config.WOODS_GATE_X - 100, -30, 200, 60, f)) {
      ctx.beginPath();
      ctx.moveTo(Config.WOODS_GATE_X - Config.WOODS_GATE_HALF_W, 0);
      ctx.lineTo(Config.WOODS_GATE_X + Config.WOODS_GATE_HALF_W, 0);
      ctx.stroke();
      ctx.fillStyle = '#4ade80';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('▲ N · FOREST GATE', Config.WOODS_GATE_X, -9);
    }
    // West Gate
    if (isRectInFrustum(-40, Config.WEST_GATE_Y - 80, 90, 160, f)) {
      ctx.beginPath();
      ctx.moveTo(0, Config.WEST_GATE_Y - Config.SIDE_GATE_HALF_H);
      ctx.lineTo(0, Config.WEST_GATE_Y + Config.SIDE_GATE_HALF_H);
      ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'right';
      ctx.fillText('◀ W · BRAMBLE', -8, Config.WEST_GATE_Y + 3);
    }
    // East Gate
    if (isRectInFrustum(Config.WORLD_W - 50, Config.EAST_GATE_Y - 80, 90, 160, f)) {
      ctx.beginPath();
      ctx.moveTo(Config.WORLD_W, Config.EAST_GATE_Y - Config.SIDE_GATE_HALF_H);
      ctx.lineTo(Config.WORLD_W, Config.EAST_GATE_Y + Config.SIDE_GATE_HALF_H);
      ctx.stroke();
      ctx.fillStyle = '#5eead4';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'left';
      ctx.fillText('E · GLADE ▶', Config.WORLD_W + 8, Config.EAST_GATE_Y + 3);
    }
    ctx.restore();
  }

  private drawWoods(ctx: CanvasRenderingContext2D, f: CameraFrustum): void {
    const t = this.engine.time;

    // 0a. Expanding Procedural Sound & Aggro Ripples on the forest floor
    for (let i = 0; i < this.engine.noiseRipples.length; i++) {
      const rp = this.engine.noiseRipples[i];
      if (!isCircleInFrustum(rp.x, rp.y, rp.r + 12, f)) continue;
      ctx.save();
      const rpAlpha = rp.maxLife > 0 ? rp.life / rp.maxLife : 0;
      ctx.globalAlpha = Math.max(0, Math.min(0.62, rpAlpha * 0.65));
      ctx.strokeStyle = rp.col;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, TWO_PI);
      ctx.stroke();
      if (rp.r > 22) {
        ctx.globalAlpha *= 0.45;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r * 0.72, 0, TWO_PI);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 0b. 3 Interactive Forest Warding Brazier Shrines (North Canopy, West Bramble, East Glade)
    for (let i = 0; i < this.engine.forestShrines.length; i++) {
      const sh = this.engine.forestShrines[i];
      if (!isCircleInFrustum(sh.x, sh.y, SHRINE_LIGHT_RADIUS + 20, f)) continue;
      const isLit = sh.litT > 0;
      const isCooling = sh.cooldownT > 0;
      const pulse = 0.5 + 0.5 * Math.sin(t * 4.5 + i * 1.7);

      // Sanctuary perimeter ring when lit
      if (isLit) {
        ctx.save();
        ctx.strokeStyle = `rgba(251, 191, 36, ${(0.34 + pulse * 0.18).toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.setLineDash(DASH_8_8);
        ctx.beginPath();
        ctx.arc(sh.x, sh.y, SHRINE_LIGHT_RADIUS, 0, TWO_PI);
        ctx.stroke();
        ctx.fillStyle = 'rgba(251, 191, 36, 0.06)';
        ctx.beginPath();
        ctx.arc(sh.x, sh.y, SHRINE_LIGHT_RADIUS, 0, TWO_PI);
        ctx.fill();
        ctx.restore();
      } else if (!isCooling) {
        ctx.save();
        ctx.strokeStyle = `rgba(251, 191, 36, ${(0.28 + pulse * 0.25).toFixed(2)})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(sh.x, sh.y, sh.radius + 4 + pulse * 3, 0, TWO_PI);
        ctx.stroke();
        ctx.restore();
      }

      // Stone plinth & iron brazier bowl
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(sh.x, sh.y, 17, 0, TWO_PI);
      ctx.fill();
      ctx.strokeStyle = isLit ? '#fbbf24' : isCooling ? '#475569' : '#94a3b8';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = isLit ? '#f59e0b' : '#0f172a';
      ctx.beginPath();
      ctx.arc(sh.x, sh.y, 10, 0, TWO_PI);
      ctx.fill();

      if (isLit) {
        const flameR = 6.5 + pulse * 2.5;
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(sh.x, sh.y - 1, flameR, 0, TWO_PI);
        ctx.fill();
        ctx.fillStyle = '#fffbeb';
        ctx.beginPath();
        ctx.arc(sh.x, sh.y - 2, flameR * 0.45, 0, TWO_PI);
        ctx.fill();
      }

      // Channeling progress arc when survivor stands beside an unlit shrine
      if (!isLit && !isCooling && sh.channelT > 0.01) {
        const pct = Math.min(1, sh.channelT / Math.max(0.1, sh.channelDur));
        ctx.save();
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(sh.x, sh.y, sh.radius + 2, -Math.PI * 0.5, -Math.PI * 0.5 + pct * TWO_PI);
        ctx.stroke();
        ctx.restore();
      }

      ctx.font = 'bold 8px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = isLit ? '#fde047' : isCooling ? '#64748b' : '#fcd34d';
      const labelTxt = isLit
        ? `WARD ${Math.ceil(sh.litT)}s`
        : isCooling
          ? `COOL ${Math.ceil(sh.cooldownT)}s`
          : sh.channelT > 0.01
            ? 'IGNITING...'
            : 'WARD +$55';
      ctx.fillText(labelTxt, sh.x, sh.y + 28);
    }

    // 1. Wing-Styled Procedural Trees (North Conifer, West Bramble, East Silver-Birch)
    for (const tr of this.engine.woodsTrees) {
      if (!isCircleInFrustum(tr.x, tr.y, tr.r + 16, f)) continue;
      const canopyFill =
        tr.wing === 'west'
          ? 'rgba(63, 78, 30, 0.34)'
          : tr.wing === 'east'
            ? 'rgba(15, 76, 82, 0.34)'
            : 'rgba(20, 83, 45, 0.34)';
      const canopyStroke =
        tr.wing === 'west'
          ? '#a3a832'
          : tr.wing === 'east'
            ? '#2dd4bf'
            : '#22c55e';
      ctx.fillStyle = canopyFill;
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, tr.r, 0, TWO_PI);
      ctx.fill();
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(tr.x, tr.y + 4);
      ctx.lineTo(tr.x, tr.y - 16);
      ctx.stroke();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = canopyStroke;
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, tr.r, 0, TWO_PI);
      ctx.stroke();
    }
    ctx.lineWidth = 1;
    const cratePulse = 0.5 + 0.5 * Math.sin(t * 5.2);
    for (let i = 0; i < this.engine.lootCrates.length; i++) {
      const c = this.engine.lootCrates[i];
      if (c.opened || !isCircleInFrustum(c.x, c.y, 14, f)) continue;
      const trim = c.kind === 'gold_stash' ? '#facc15' : c.kind === 'free_door' ? '#38bdf8' : '#4ade80';
      ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
      ctx.fillRect(c.x - 7, c.y - 5, 16, 15);
      this.drawBox(ctx, c.x, c.y, 16, 14, '#1e293b', trim);
      ctx.fillStyle = trim;
      ctx.fillRect(c.x - 7, c.y - 1.5, 14, 2.5);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(c.x - 2, c.y - 3, 4, 5);
    }

    // Breakable Wooden & Silver Forest Crates (wood planks vs glowing silver trim)
    for (let i = 0; i < this.engine.forestCrates.length; i++) {
      const fc = this.engine.forestCrates[i];
      if (fc.broken || !isCircleInFrustum(fc.x, fc.y, fc.radius + 16, f)) continue;
      const isSilver = fc.tier === 'silver';
      const sz = isSilver ? 24 : 20;
      const half = sz * 0.5;
      const ratio = fc.hp / Math.max(1, fc.maxHp);
      const isHit = fc.hitT > 0;

      // Ground contact shadow
      ctx.fillStyle = 'rgba(2, 6, 23, 0.5)';
      ctx.fillRect(fc.x - half + 2, fc.y - half + 3, sz, sz);

      if (isSilver) {
        // Outer glowing silver-cyan trim halo
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = isHit ? '#ffffff' : 'rgba(56, 189, 248, 0.42)';
        ctx.strokeRect(fc.x - half - 1.5, fc.y - half - 1.5, sz + 3, sz + 3);

        // Armored silver casing + inner beveled steel plate
        ctx.fillStyle = isHit ? '#ffffff' : '#334155';
        ctx.fillRect(fc.x - half, fc.y - half, sz, sz);
        ctx.fillStyle = isHit ? '#e0f2fe' : '#94a3b8';
        ctx.fillRect(fc.x - half + 2.5, fc.y - half + 2.5, sz - 5, sz - 5);
        ctx.fillStyle = isHit ? '#ffffff' : '#475569';
        ctx.fillRect(fc.x - half + 4.5, fc.y - half + 4.5, sz - 9, sz - 9);

        // Crisp glowing silver trim border + corner chamfer clasps
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = isHit ? '#ffffff' : cratePulse > 0.5 ? '#f8fafc' : '#bae6fd';
        ctx.strokeRect(fc.x - half, fc.y - half, sz, sz);

        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(fc.x - half, fc.y - half, 4, 4);
        ctx.fillRect(fc.x + half - 4, fc.y - half, 4, 4);
        ctx.fillRect(fc.x - half, fc.y + half - 4, 4, 4);
        ctx.fillRect(fc.x + half - 4, fc.y + half - 4, 4, 4);

        // Glowing cyan core emblem
        const gemR = 4.6 + cratePulse * 0.9;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.32)';
        ctx.beginPath();
        ctx.arc(fc.x, fc.y, gemR + 2.4, 0, TWO_PI);
        ctx.fill();
        ctx.fillStyle = isHit ? '#ffffff' : '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(fc.x, fc.y - gemR);
        ctx.lineTo(fc.x + gemR, fc.y);
        ctx.lineTo(fc.x, fc.y + gemR);
        ctx.lineTo(fc.x - gemR, fc.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#f0f9ff';
        ctx.fillRect(fc.x - 1.3, fc.y - 1.3, 2.6, 2.6);

        ctx.lineWidth = 1;
        this.drawHpBar(ctx, fc.x, fc.y - half - 7, 26, ratio, '#38bdf8');
      } else {
        // Warm timber base + framed border
        ctx.fillStyle = isHit ? '#ffffff' : '#78350f';
        ctx.fillRect(fc.x - half, fc.y - half, sz, sz);

        // Distinct horizontal wood plank slats + subtle highlight bands
        ctx.fillStyle = isHit ? '#fef3c7' : '#92400e';
        ctx.fillRect(fc.x - half + 2, fc.y - half + 2, sz - 4, 4.5);
        ctx.fillRect(fc.x - half + 2, fc.y - 2.2, sz - 4, 4.5);
        ctx.fillRect(fc.x - half + 2, fc.y + half - 6.5, sz - 4, 4.5);

        ctx.strokeStyle = isHit ? '#b45309' : '#451a03';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(fc.x - half + 1, fc.y - 3.2);
        ctx.lineTo(fc.x + half - 1, fc.y - 3.2);
        ctx.moveTo(fc.x - half + 1, fc.y + 3.2);
        ctx.lineTo(fc.x + half - 1, fc.y + 3.2);
        ctx.stroke();

        // Diagonal timber cross-brace
        ctx.strokeStyle = isHit ? '#d97706' : '#b45309';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(fc.x - half + 3, fc.y - half + 3);
        ctx.lineTo(fc.x + half - 3, fc.y + half - 3);
        ctx.stroke();

        // Outer wood frame + 4 iron corner nails
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = isHit ? '#ffffff' : '#d97706';
        ctx.strokeRect(fc.x - half, fc.y - half, sz, sz);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(fc.x - half + 1.5, fc.y - half + 1.5, 2.2, 2.2);
        ctx.fillRect(fc.x + half - 3.7, fc.y - half + 1.5, 2.2, 2.2);
        ctx.fillRect(fc.x - half + 1.5, fc.y + half - 3.7, 2.2, 2.2);
        ctx.fillRect(fc.x + half - 3.7, fc.y + half - 3.7, 2.2, 2.2);

        // Fracture crack when damaged
        if (ratio < 0.72) {
          ctx.strokeStyle = '#1c1917';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(fc.x - 4, fc.y - 5);
          ctx.lineTo(fc.x + 1, fc.y);
          ctx.lineTo(fc.x - 2, fc.y + 5);
          ctx.stroke();
        }
        ctx.lineWidth = 1;
        if (fc.hp < fc.maxHp) {
          this.drawHpBar(ctx, fc.x, fc.y - half - 6, 20, ratio, '#f59e0b');
        }
      }
    }

    // Spilled Geometric Pickups (Cash rectangle, Soul Shard triangle, Emerald diamond)
    ctx.textAlign = 'center';
    ctx.font = 'bold 8px monospace';
    for (const pk of this.engine.forestPickups) {
      if (pk.collected || !isCircleInFrustum(pk.x, pk.y, 18, f)) continue;
      const bob = Math.sin(t * 6.5 + pk.id) * 1.4;
      const py = pk.y + bob;
      if (pk.kind === 'cash') {
        this.drawBox(ctx, pk.x, py, 12, 8, '#4ade80', '#fef08a');
        ctx.fillStyle = '#bbf7d0';
        ctx.fillText(`$${pk.amount}`, pk.x, py - 7);
      } else if (pk.kind === 'soul_shard') {
        ctx.fillStyle = '#a855f7';
        ctx.strokeStyle = '#f5d0fe';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pk.x, py - 7);
        ctx.lineTo(pk.x + 6, py + 5);
        ctx.lineTo(pk.x - 6, py + 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#e9d5ff';
        ctx.fillText(`+${pk.amount}SS`, pk.x, py - 9);
      } else {
        ctx.fillStyle = '#10b981';
        ctx.strokeStyle = '#a7f3d0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pk.x, py - 7);
        ctx.lineTo(pk.x + 6, py);
        ctx.lineTo(pk.x, py + 7);
        ctx.lineTo(pk.x - 6, py);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#6ee7b7';
        ctx.fillText(`+${pk.amount}E`, pk.x, py - 9);
      }
    }

    ctx.fillStyle = '#10b981';
    for (const em of this.engine.woodsEmeralds) {
      if (em.collected || !isCircleInFrustum(em.x, em.y, 10, f)) continue;
      ctx.beginPath(); ctx.moveTo(em.x, em.y - 7); ctx.lineTo(em.x + 6, em.y); ctx.lineTo(em.x, em.y + 7); ctx.lineTo(em.x - 6, em.y); ctx.closePath(); ctx.fill();
    }
  }

  private drawZombies(ctx: CanvasRenderingContext2D, f: CameraFrustum): void {
    const zombies = this.engine.zombies;
    const raidMap = this.engine.raidZombies;
    const t = this.engine.time;
    const pulse = 0.5 + 0.5 * Math.sin(t * 10);

    for (let i = 0; i < zombies.length; i++) {
      const z = zombies[i];
      if (!z.alive || !isCircleInFrustum(z.x, z.y, z.radius + 52, f)) continue;
      const raid = raidMap.get(z.id);
      const isRaid = Boolean(raid);
      const r = z.radius;
      const isWindup = z.atkPhase === 'windup';
      const isStrike = z.atkPhase === 'strike';
      const windupDur = Math.max(0.08, z.atkWindupDur ?? 0.44);
      const windupP = isWindup ? 1 - Math.max(0, Math.min(1, (z.atkPhaseT ?? 0) / windupDur)) : 0;
      const heading = isWindup || isStrike ? (z.atkHeading ?? z.aimAngle ?? (z.facing >= 0 ? 0 : Math.PI)) : (z.aimAngle ?? (z.facing >= 0 ? 0 : Math.PI));

      // 1. Readable Ground Smash Telegraph Cone during Wind-Up
      if (isWindup) {
        const coneR = 44;
        const halfSpread = 0.9;
        const flashSoon = windupP > 0.72;
        ctx.save();
        ctx.translate(z.x, z.y);
        // Outer danger perimeter
        ctx.fillStyle = flashSoon
          ? 'rgba(249, 115, 22, 0.24)'
          : 'rgba(217, 119, 6, 0.14)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, coneR, heading - halfSpread, heading + halfSpread);
        ctx.closePath();
        ctx.fill();

        // Filling inner impact wedge (fills outward to coneR right as blow lands!)
        ctx.fillStyle = flashSoon
          ? 'rgba(239, 68, 68, 0.44)'
          : 'rgba(245, 158, 11, 0.34)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, Math.max(6, coneR * windupP), heading - halfSpread, heading + halfSpread);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = flashSoon ? '#fef08a' : '#f59e0b';
        ctx.lineWidth = flashSoon ? 2.1 : 1.4;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, coneR, heading - halfSpread, heading + halfSpread);
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }

      const zx = z.x + (z.lungeX ?? 0) * 0.45;
      const zy = z.y + (z.lungeY ?? 0) * 0.45;
      const stride = Math.sin(z.walkPhase);
      const isHit = z.hitT > 0;
      const variant = z.weaponVariant ?? (isRaid ? 2 : 0);

      // Raid attacking-door urgency ring
      if (raid?.attackingDoor) {
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#f43f5e';
        ctx.beginPath();
        ctx.arc(zx, zy, r + 3 + pulse * 3, 0, TWO_PI);
        ctx.stroke();
        ctx.lineWidth = 1;
      }

      // 2. Procedural Top-Down Weaponized Zombie Silhouette
      ctx.save();
      ctx.translate(zx, zy);
      ctx.rotate(heading + stride * 0.08);

      // Ground contact shadow
      ctx.fillStyle = 'rgba(2, 6, 23, 0.48)';
      ctx.beginPath();
      ctx.ellipse(-1, 1.5, r * 0.92, r * 1.05, 0, 0, TWO_PI);
      ctx.fill();

      // Shambling feet
      const footOff = stride * 3.8;
      ctx.fillStyle = isHit ? '#ffffff' : '#1a2e05';
      ctx.beginPath();
      ctx.ellipse(footOff, -r * 0.42, 3.2, 2.1, 0, 0, TWO_PI);
      ctx.ellipse(-footOff, r * 0.42, 3.2, 2.1, 0, 0, TWO_PI);
      ctx.fill();

      // Hunched ragged shoulders & torso
      ctx.fillStyle = isHit ? '#ffffff' : isRaid ? '#3f6212' : '#4d7c0f';
      ctx.strokeStyle = isRaid ? '#fb7185' : '#090d16';
      ctx.lineWidth = isRaid ? 1.5 : 1.2;
      this.roundedRectPath(ctx, -r * 0.56, -r * 0.95, r * 1.02, r * 1.9, r * 0.42);
      ctx.fill();
      ctx.stroke();

      // Torn vest / crimson raid war-marks
      ctx.fillStyle = isHit ? '#ffe4e6' : isRaid ? '#7f1d1d' : '#365314';
      this.roundedRectPath(ctx, -r * 0.36, -r * 0.62, r * 0.64, r * 1.24, r * 0.25);
      ctx.fill();

      // Reaching left claw arm
      ctx.fillStyle = isHit ? '#ffffff' : '#65a30d';
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(r * 0.52, -r * 0.68, 4.4, 2.5, 0.25, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();

      // Right weapon arm + Wooden Club / Nailed Bat / Iron-Banded War Plank
      const weaponSwingAng = isWindup
        ? -0.95 - windupP * 0.72
        : isStrike
          ? 1.15
          : z.atkPhase === 'recover'
            ? 0.55
            : -0.25 + stride * 0.14;

      ctx.save();
      ctx.translate(r * 0.22, r * 0.68);
      ctx.rotate(weaponSwingAng);

      // Gripping undead hand
      ctx.fillStyle = isHit ? '#ffffff' : '#84cc16';
      ctx.beginPath();
      ctx.arc(3, 0, 3.0, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();

      if (variant === 2) {
        // Iron-Banded Splintered War Plank (heavy Raid / brute weapon)
        ctx.fillStyle = isHit ? '#ffffff' : '#92400e';
        ctx.strokeStyle = '#090d16';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(1, -2.4);
        ctx.lineTo(22, -3.8);
        ctx.lineTo(26, -1.2);
        ctx.lineTo(23.5, 1.2);
        ctx.lineTo(25.5, 3.6);
        ctx.lineTo(1, 2.4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Steel binding bands & protruding nails
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(10, -3.2, 2.8, 6.4);
        ctx.fillRect(17, -3.7, 2.8, 7.4);
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(19, -3.8);
        ctx.lineTo(21, -7.2);
        ctx.moveTo(14, 3.4);
        ctx.lineTo(15.5, 6.5);
        ctx.stroke();
      } else if (variant === 1) {
        // Nailed Wooden Baseball Bat
        ctx.fillStyle = isHit ? '#ffffff' : '#b45309';
        ctx.strokeStyle = '#090d16';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(0, -1.5);
        ctx.lineTo(19, -3.4);
        ctx.arc(20.5, 0, 3.4, -1.57, 1.57);
        ctx.lineTo(0, 1.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Glinting spikes near bat head
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(16, -3.0);
        ctx.lineTo(18, -6.4);
        ctx.moveTo(19.5, 3.2);
        ctx.lineTo(21.5, 6.4);
        ctx.stroke();
      } else {
        // Heavy Gnarled Wooden Club
        ctx.fillStyle = isHit ? '#ffffff' : '#78350f';
        ctx.strokeStyle = '#090d16';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(0, -1.8);
        ctx.lineTo(15, -3.8);
        ctx.lineTo(22, -2.5);
        ctx.lineTo(21, 2.8);
        ctx.lineTo(14, 3.8);
        ctx.lineTo(0, 1.8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#d97706';
        ctx.fillRect(11, -2.0, 7, 1.4);
      }

      // Windup glint spark on weapon tip right before strike
      if (isWindup && windupP > 0.55) {
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(21, 0, 2.6 + (windupP - 0.55) * 4.5, 0, TWO_PI);
        ctx.fill();
      }
      ctx.restore();

      // Zombie head + glowing sickly-yellow eyes
      ctx.fillStyle = isHit ? '#ffffff' : isRaid ? '#84cc16' : '#a3e635';
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(r * 0.14, 0, r * 0.56, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();

      // Dark unkempt hair / skull ridge
      ctx.fillStyle = isHit ? '#e2e8f0' : '#1a2e05';
      ctx.beginPath();
      ctx.arc(-r * 0.04, 0, r * 0.44, 1.4, 4.88);
      ctx.fill();

      // Glowing eyes (burn bright red-orange during windup!)
      ctx.fillStyle = isWindup ? '#ff1744' : isRaid ? '#fb7185' : '#fef08a';
      ctx.beginPath();
      ctx.arc(r * 0.46, -r * 0.2, isWindup ? 1.8 : 1.4, 0, TWO_PI);
      ctx.arc(r * 0.46, r * 0.2, isWindup ? 1.8 : 1.4, 0, TWO_PI);
      ctx.fill();

      ctx.restore();
      ctx.lineWidth = 1;
      this.drawHpBar(ctx, zx, zy - r - 8, isRaid ? 25 : 22, z.hp / Math.max(1, z.maxHp), isRaid ? '#f97316' : '#84cc16');
    }
  }

  private drawDoorwayDangerZones(ctx: CanvasRenderingContext2D, f: CameraFrustum): void {
    const rooms = this.engine.rooms;
    const t = this.engine.time;
    const pulse = 0.5 + 0.5 * Math.sin(t * 9.5);
    const dash = DASH_8_8;

    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      const alert = r.doorZoneAlert ?? 0;
      if (alert <= 0.03) continue;
      if (!isRectInFrustum(r.door.x - 84, r.door.y - 84, 168, 168, f)) continue;

      const isLeft = r.side === 'left';
      const x1 = isLeft ? r.door.x + 6 : Math.max(Config.CENTER_X + 22, r.door.x - 62);
      const x2 = isLeft ? Math.min(Config.CENTER_X - 22, r.door.x + 62) : r.door.x - 6;
      const zw = Math.max(12, x2 - x1);
      const zy = r.door.y - 54;
      const zh = 108;
      const locked = alert > 0.72;

      ctx.save();
      // Subtle floor kill-zone hazard wash strictly over this room's exterior doorway porch
      ctx.fillStyle = locked
        ? `rgba(225, 29, 72, ${(0.1 + pulse * 0.09).toFixed(3)})`
        : `rgba(245, 158, 11, ${(0.05 + alert * 0.08).toFixed(3)})`;
      ctx.fillRect(x1, zy, zw, zh);

      // Dashed outer caution perimeter (shape + motion affordance, not hue-only)
      ctx.strokeStyle = locked
        ? `rgba(251, 113, 133, ${(0.55 + pulse * 0.35).toFixed(3)})`
        : `rgba(251, 191, 36, ${(0.35 + alert * 0.35).toFixed(3)})`;
      ctx.lineWidth = locked ? 1.8 : 1.25;
      ctx.setLineDash(dash);
      ctx.lineDashOffset = -(t * (locked ? 24 : 12));
      ctx.strokeRect(x1, zy, zw, zh);
      ctx.setLineDash(DASH_NONE);

      // Directional hazard chevrons along the outer corridor boundary
      const edgeX = isLeft ? x2 - 4 : x1 + 4;
      const dir = isLeft ? -1 : 1;
      ctx.strokeStyle = locked ? '#fda4af' : '#fde047';
      ctx.globalAlpha = Math.min(0.9, 0.32 + alert * 0.55);
      ctx.lineWidth = 1.5;
      for (let c = -1; c <= 1; c++) {
        const cy = r.door.y + c * 28;
        ctx.beginPath();
        ctx.moveTo(edgeX - dir * 4, cy - 6);
        ctx.lineTo(edgeX + dir * 2, cy);
        ctx.lineTo(edgeX - dir * 4, cy + 6);
        ctx.stroke();
      }

      // Crisp corner brackets when Monster steps inside active kill-zone
      if (locked) {
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = '#ff1744';
        ctx.lineWidth = 2;
        const b = 9;
        ctx.beginPath();
        ctx.moveTo(x1, zy + b); ctx.lineTo(x1, zy); ctx.lineTo(x1 + b, zy);
        ctx.moveTo(x2 - b, zy); ctx.lineTo(x2, zy); ctx.lineTo(x2, zy + b);
        ctx.moveTo(x1, zy + zh - b); ctx.lineTo(x1, zy + zh); ctx.lineTo(x1 + b, zy + zh);
        ctx.moveTo(x2 - b, zy + zh); ctx.lineTo(x2, zy + zh); ctx.lineTo(x2, zy + zh - b);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawRooms(ctx: CanvasRenderingContext2D, f: CameraFrustum): void {
    ctx.lineWidth = 1; ctx.textAlign = 'center'; ctx.font = 'bold 9px monospace';
    const t = this.engine.time;
    const sparkJitter = Math.sin(t * 36) > 0 ? 1 : -1;
    for (const r of this.engine.rooms) {
      if (!isRectInFrustum(r.x - 24, r.y - 24, r.w + 48, r.h + 48, f)) continue;
      const isPowerCut = r.powerCutT > 0;
      this.drawBox(ctx, r.bed.x, r.bed.y, 44, 26, r.ownerId ? '#1e3a5f' : '#1e293b', '#94a3b8', `BED L${r.bedLv + 1}`, '#e2e8f0');
      const bm = r.blackMarketPos;
      this.drawBox(ctx, bm.x, bm.y, 28, 28, r.blackMarketRepaired ? '#6d28d9' : '#475569', r.blackMarketRepaired ? '#c4b5fd' : '#94a3b8', r.blackMarketRepaired ? 'MKT' : 'RUIN', '#f8fafc');
      this.drawProceduralDoor(ctx, r, t);
      for (const sl of r.slots) {
        const b = sl.building;
        if (!b) continue;
        const st = BLD_STYLE[b.kind];
        this.drawBox(ctx, sl.x, sl.y, 28, 28, st.col, '#0f172a', `${st.tag} L${b.lv + 1}`, '#0f172a');
        if (b.kind === 'turret') {
          const cosA = Math.cos(b.angle);
          const sinA = Math.sin(b.angle);
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 4.2;
          ctx.beginPath();
          ctx.moveTo(sl.x, sl.y);
          ctx.lineTo(sl.x + cosA * 17, sl.y + sinA * 17);
          ctx.stroke();
          ctx.strokeStyle = '#f8fafc';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sl.x, sl.y);
          ctx.lineTo(sl.x + cosA * 16, sl.y + sinA * 16);
          ctx.stroke();
          ctx.lineWidth = 1;
          if (b.muzzleT > 0) this.drawProceduralTurretMuzzle(ctx, sl.x + cosA * 17, sl.y + sinA * 17, b.angle, Boolean(Config.TURRETS[b.lv]?.laser), b.muzzleT);
        }
        if (isPowerCut && (b.kind === 'turret' || b.kind === 'printer')) {
          this.drawPowerCutX(ctx, sl.x, sl.y, 13, sparkJitter);
        }
      }
      if (isPowerCut) {
        this.drawPowerCutX(ctx, r.door.x, r.door.y, 14, sparkJitter);
        ctx.fillStyle = '#090d16';
        ctx.fillRect(r.door.x - 20, r.door.y - 57, 40, 11);
        ctx.strokeStyle = sparkJitter > 0 ? '#22d3ee' : '#fbbf24';
        ctx.strokeRect(r.door.x - 20, r.door.y - 57, 40, 11);
        ctx.fillStyle = sparkJitter > 0 ? '#22d3ee' : '#fde047';
        ctx.font = 'bold 8px monospace';
        ctx.fillText('NO PWR', r.door.x, r.door.y - 49);

        const rcx = r.x + r.w * 0.5;
        const rcy = r.y + r.h * 0.5;
        this.drawPowerCutX(ctx, rcx, rcy, 16, sparkJitter);
        ctx.fillStyle = sparkJitter > 0 ? '#fde047' : '#22d3ee';
        ctx.font = 'bold 9px monospace';
        ctx.fillText('NO PWR', rcx, rcy - 20);
      }
    }
    ctx.lineWidth = 1;
  }

  private drawPowerCutX(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, jitter: number): void {
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(x - r, y - r + jitter);
    ctx.lineTo(x + r, y + r - jitter);
    ctx.stroke();
    ctx.strokeStyle = '#22d3ee';
    ctx.beginPath();
    ctx.moveTo(x + r, y - r - jitter);
    ctx.lineTo(x - r, y + r + jitter);
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  private drawSupplyDropAndRuinLoot(ctx: CanvasRenderingContext2D, f: CameraFrustum): void {
    const t = this.engine.time;
    const pulse = 0.5 + 0.5 * Math.sin(t * 7.5);
    ctx.textAlign = 'center';

    // Trap Stalker fading crimson footprints
    if (this.engine.crimsonFootprints.length > 0) {
      for (const fp of this.engine.crimsonFootprints) {
        if (!isCircleInFrustum(fp.x, fp.y, 10, f)) continue;
        ctx.globalAlpha = Math.max(0.14, Math.min(1, fp.timer / 8));
        ctx.fillStyle = '#f43f5e';
        ctx.beginPath();
        ctx.arc(fp.x - 3, fp.y - 2, 2.2, 0, 6.283);
        ctx.arc(fp.x + 3, fp.y + 3, 2.0, 0, 6.283);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    const drop = this.engine.supplyDrop;
    if (drop && drop.active && isCircleInFrustum(drop.x, drop.y, 32, f)) {
      const outer = 22 + pulse * 6;
      ctx.lineWidth = 2;
      ctx.strokeStyle = pulse > 0.5 ? '#c084fc' : '#facc15';
      ctx.strokeRect(drop.x - outer / 2, drop.y - outer / 2, outer, outer);
      this.drawBox(ctx, drop.x, drop.y, 18, 18, pulse > 0.5 ? '#facc15' : '#a855f7', '#faf5ff');
      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(`DROP ${Math.max(1, Math.ceil(drop.timer))}s`, drop.x, drop.y - outer / 2 - 5);
    }

    // Mimic Crates (render identically to Cursed Supply Drop + periodic 1px twitch/glint telegraph)
    for (const crate of this.engine.mimicCrates) {
      if (!isCircleInFrustum(crate.x, crate.y, 32, f)) continue;
      const mPhase = (t + crate.id * 0.73) % 2.1;
      const twitch = mPhase < 0.14 ? (mPhase < 0.07 ? 1 : -1) : 0;
      const mx = crate.x + twitch;
      const outer = 22 + pulse * 6;
      ctx.lineWidth = 2;
      ctx.strokeStyle = pulse > 0.5 ? '#c084fc' : '#facc15';
      ctx.strokeRect(mx - outer / 2, crate.y - outer / 2, outer, outer);
      this.drawBox(ctx, mx, crate.y, 18, 18, pulse > 0.5 ? '#facc15' : '#a855f7', '#faf5ff');
      if (twitch !== 0) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(mx + 6, crate.y - 9);
        ctx.lineTo(mx + 9, crate.y - 9);
        ctx.lineTo(mx + 9, crate.y - 6);
        ctx.stroke();
      }
      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(`DROP ${Math.max(1, 15 - (Math.floor(t * 0.65 + crate.id * 3) % 14))}s`, mx, crate.y - outer / 2 - 5);
    }

    // Greed Fog corridor packs (bright pulsing gold/emerald diamonds)
    for (const pack of this.engine.greedPacks) {
      if (!isCircleInFrustum(pack.x, pack.y, 28, f)) continue;
      const dOut = 12 + pulse * 4;
      const dIn = 8.5;
      ctx.lineWidth = 2;
      ctx.strokeStyle = pulse > 0.5 ? '#fde047' : '#34d399';
      ctx.beginPath();
      ctx.moveTo(pack.x, pack.y - dOut);
      ctx.lineTo(pack.x + dOut, pack.y);
      ctx.lineTo(pack.x, pack.y + dOut);
      ctx.lineTo(pack.x - dOut, pack.y);
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = '#10b981';
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pack.x, pack.y - dIn);
      ctx.lineTo(pack.x + dIn, pack.y);
      ctx.lineTo(pack.x, pack.y + dIn);
      ctx.lineTo(pack.x - dIn, pack.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 9px monospace';
      ctx.fillText(`+$${pack.cash} +${pack.emeralds}E`, pack.x, pack.y - dOut - 4);
    }

    for (const pile of this.engine.ruinLoot) {
      if (!isCircleInFrustum(pile.x, pile.y, 26, f)) continue;
      const ringR = 11 + pulse * 3;
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(pile.x, pile.y, ringR, 0, 6.283);
      ctx.stroke();
      this.drawCircle(ctx, pile.x, pile.y, 7.5, '#facc15', '#22d3ee');
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 9px monospace';
      ctx.fillText(
        pile.emeralds > 0 ? `+$${pile.cash} +${pile.emeralds}E` : `+$${pile.cash}`,
        pile.x,
        pile.y - ringR - 4,
      );
    }
    const deathDrops = this.engine.deathEmeralds;
    for (let i = 0; i < deathDrops.length; i++) {
      const em = deathDrops[i];
      if (!isCircleInFrustum(em.x, em.y, 24, f)) continue;
      const dOut = 10 + pulse * 3;
      const dIn = 6.5;

      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#34d399';
      ctx.beginPath();
      ctx.moveTo(em.x, em.y - dOut);
      ctx.lineTo(em.x + dOut, em.y);
      ctx.lineTo(em.x, em.y + dOut);
      ctx.lineTo(em.x - dOut, em.y);
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = '#10b981';
      ctx.strokeStyle = '#d1fae5';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(em.x, em.y - dIn);
      ctx.lineTo(em.x + dIn, em.y);
      ctx.lineTo(em.x, em.y + dIn);
      ctx.lineTo(em.x - dIn, em.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#6ee7b7';
      ctx.font = 'bold 9px monospace';
      ctx.fillText(`+${em.amount}E`, em.x, em.y - dOut - 3);
    }
    ctx.lineWidth = 1;
  }

  private drawBlackoutOverlay(
    ctx: CanvasRenderingContext2D,
    pSurv: Survivor | null,
    shkX: number,
    shkY: number,
  ): void {
    if (this.engine.mode !== 'PLAYING') return;
    const m = this.engine.monster;
    const isBlackout = Boolean((m && m.blackoutT > 0) || this.engine.mapBlackoutTimer > 0);
    const duskFactor = computeDuskNightFactor(this.engine.phase, this.engine.phaseTimer);
    const isNight = this.engine.phase === 'NIGHT';
    const hasNightOwl = accountStorageService.getProfile().equippedSurvivorPerk === 'night_owl';
    const vis = computeVisibilityOverlayParams(
      isBlackout,
      isNight,
      hasNightOwl,
      this.cam.zoom,
      this.engine.time,
      duskFactor,
    );
    if (!vis.active) return;

    const px =
      pSurv && pSurv.alive
        ? (pSurv.x - this.cam.x + shkX) * this.cam.zoom + Config.VIEW_W / 2
        : Config.VIEW_W / 2;
    const py =
      pSurv && pSurv.alive
        ? (pSurv.y - this.cam.y + shkY) * this.cam.zoom + Config.VIEW_H / 2
        : Config.VIEW_H / 2;

    const maxEdgeDist = Math.max(
      vis.outerRadius + 64,
      Math.hypot(Math.max(px, Config.VIEW_W - px), Math.max(py, Config.VIEW_H - py)),
    );
    const innerStop = Math.max(0.02, Math.min(0.45, vis.innerRadius / maxEdgeDist));
    const outerStop = Math.max(innerStop + 0.06, Math.min(0.88, vis.outerRadius / maxEdgeDist));
    const midStop = innerStop + (outerStop - innerStop) * 0.55;
    const maxA = Math.min(MAX_SHADOW_OVERLAY_ALPHA, vis.maxAlpha);

    ctx.save();
    // Subtle personal vision illumination around the survivor so surrounding tiles/doors stay readable
    if (pSurv && pSurv.alive) {
      const glow = ctx.createRadialGradient(px, py, 0, px, py, vis.outerRadius);
      glow.addColorStop(0, vis.isBlackout ? 'rgba(226,232,240,0.11)' : 'rgba(226,232,240,0.06)');
      glow.addColorStop(0.65, vis.isBlackout ? 'rgba(148,163,184,0.04)' : 'rgba(148,163,184,0.02)');
      glow.addColorStop(1, 'rgba(148,163,184,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(px, py, vis.outerRadius, 0, TWO_PI);
      ctx.fill();
    }

    // Soft radial shadow overlay: 100% clear at player core, max 88% alpha in furthest shadows
    const grad = ctx.createRadialGradient(px, py, 0, px, py, maxEdgeDist);
    grad.addColorStop(0, 'rgba(3,5,10,0)');
    grad.addColorStop(innerStop, 'rgba(3,5,10,0)');
    grad.addColorStop(midStop, `rgba(3,5,10,${(maxA * 0.45).toFixed(3)})`);
    grad.addColorStop(outerStop, `rgba(3,5,10,${(maxA * 0.85).toFixed(3)})`);
    grad.addColorStop(1, `rgba(3,5,10,${maxA.toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, Config.VIEW_W, Config.VIEW_H);

    // Warm sanctuary illumination pools around lit Forest Warding Shrines cutting softly through night shadows
    for (let i = 0; i < this.engine.forestShrines.length; i++) {
      const sh = this.engine.forestShrines[i];
      if (sh.litT <= 0) continue;
      const sx = (sh.x - this.cam.x + shkX) * this.cam.zoom + Config.VIEW_W / 2;
      const sy = (sh.y - this.cam.y + shkY) * this.cam.zoom + Config.VIEW_H / 2;
      const sr = SHRINE_LIGHT_RADIUS * this.cam.zoom;
      if (sx + sr < 0 || sx - sr > Config.VIEW_W || sy + sr < 0 || sy - sr > Config.VIEW_H) continue;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const sGrad = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
      sGrad.addColorStop(0, 'rgba(251, 191, 36, 0.28)');
      sGrad.addColorStop(0.55, 'rgba(245, 158, 11, 0.12)');
      sGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
      ctx.fillStyle = sGrad;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, TWO_PI);
      ctx.fill();
      ctx.restore();
    }

    if (vis.isBlackout && pSurv && pSurv.alive) {
      ctx.strokeStyle = vis.rimColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, vis.outerRadius, 0, TWO_PI);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawBloodMoonOverlay(ctx: CanvasRenderingContext2D): void {
    if (this.engine.mode !== 'PLAYING' || this.engine.nightEvent?.id !== 'blood_moon') return;
    const pulse = 0.42 + 0.2 * Math.sin(this.engine.time * 6.0);
    ctx.fillStyle = 'rgba(159, 18, 57, 0.14)';
    ctx.fillRect(0, 0, Config.VIEW_W, Config.VIEW_H);
    ctx.strokeStyle = `rgba(244, 63, 94, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, Config.VIEW_W - 6, Config.VIEW_H - 6);
    ctx.strokeStyle = 'rgba(253, 164, 175, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(8, 8, Config.VIEW_W - 16, Config.VIEW_H - 16);
  }

  private drawProceduralDoor(ctx: CanvasRenderingContext2D, r: Room, t: number): void {
    const dx = r.door.x;
    const dy = r.door.y;
    const doorH = 68;
    const halfH = doorH * 0.5;

    if (r.doorBroken) {
      // Torn metallic bulkhead frame stubs + breached hazard threshold
      ctx.fillStyle = 'rgba(239, 68, 68, 0.14)';
      ctx.fillRect(dx - 7, dy - halfH, 14, doorH);
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 1.3;
      ctx.fillRect(dx - 8, dy - halfH, 16, 10);
      ctx.strokeRect(dx - 8, dy - halfH, 16, 10);
      ctx.fillRect(dx - 8, dy + halfH - 10, 16, 10);
      ctx.strokeRect(dx - 8, dy + halfH - 10, 16, 10);
      // Jagged snapped bars
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(dx - 3, dy - halfH + 10);
      ctx.lineTo(dx + 2, dy - halfH + 17);
      ctx.moveTo(dx + 3, dy + halfH - 10);
      ctx.lineTo(dx - 2, dy + halfH - 17);
      ctx.stroke();
      ctx.lineWidth = 1;
      return;
    }

    const ratio = Math.max(0, Math.min(1, r.doorHp / Math.max(1, r.doorMaxHp)));
    const recoilDir = r.side === 'left' ? -1 : 1;
    const stressPulse = r.doorStressPulse ?? 0;
    const recoilAmp = ratio < 0.25 ? 8.2 : ratio < 0.5 ? 6.4 : 4.6;
    const critJitter = ratio < 0.25 && stressPulse > 0.05 ? Math.sin(t * 68) * 1.4 * stressPulse : 0;
    const rx = dx + (r.doorRecoil > 0 ? recoilDir * r.doorRecoil * recoilAmp : 0) + critJitter;
    const ry = dy + (ratio < 0.25 && stressPulse > 0.05 ? Math.cos(t * 58) * 0.9 * stressPulse : 0);
    const slabW = r.doorLv >= 3 ? 17 : 15;
    const halfW = slabW * 0.5;
    const isHit = r.doorFlash > 0;
    const isRepair = r.repairActiveT > 0;

    // Tiered metallic bulkhead palette
    let bodyCol = '#475569';
    let plateCol = '#64748b';
    let trimCol = '#94a3b8';
    if (!r.ownerId) {
      bodyCol = '#334155';
      plateCol = '#475569';
      trimCol = '#64748b';
    } else if (r.doorLv === 0) {
      bodyCol = '#5c3317';
      plateCol = '#78350f';
      trimCol = '#94a3b8';
    } else if (r.doorLv === 1) {
      bodyCol = '#475569';
      plateCol = '#64748b';
      trimCol = '#cbd5e1';
    } else if (r.doorLv === 2) {
      bodyCol = '#334155';
      plateCol = '#94a3b8';
      trimCol = '#e2e8f0';
    } else if (r.doorLv === 3) {
      bodyCol = '#1e293b';
      plateCol = '#475569';
      trimCol = '#38bdf8';
    } else if (r.doorLv === 4) {
      bodyCol = '#1e1b4b';
      plateCol = '#3730a3';
      trimCol = '#a855f7';
    } else {
      bodyCol = '#27170a';
      plateCol = '#713f12';
      trimCol = '#facc15';
    }

    if (isHit) {
      bodyCol = '#ffffff';
      plateCol = '#f8fafc';
      trimCol = '#fef08a';
    } else if (isRepair) {
      trimCol = '#4ade80';
    }

    // Contact shadow & heavy top/bottom steel jamb mounts
    ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
    ctx.fillRect(rx - halfW + 2, ry - halfH + 2, slabW, doorH);

    // Stage 3 (<25%): pulsing crimson danger bleed seeping around buckling frame
    if (ratio < 0.25 && !isHit && !isRepair) {
      const critGlow = 0.22 + 0.18 * Math.sin(t * 14);
      ctx.fillStyle = `rgba(244, 63, 94, ${critGlow.toFixed(3)})`;
      ctx.fillRect(rx - halfW - 4, ry - halfH - 3, slabW + 8, doorH + 6);
    }

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(rx - halfW - 2, ry - halfH - 2, slabW + 4, 8);
    ctx.fillRect(rx - halfW - 2, ry + halfH - 6, slabW + 4, 8);

    // Thick reinforced door slab + inner beveled plate
    ctx.fillStyle = bodyCol;
    ctx.fillRect(rx - halfW, ry - halfH, slabW, doorH);
    ctx.fillStyle = plateCol;
    ctx.fillRect(rx - halfW + 2, ry - halfH + 4, slabW - 4, doorH - 8);

    // Metallic cross-braces & corner rivets
    ctx.fillStyle = isHit ? '#e2e8f0' : '#1e293b';
    ctx.fillRect(rx - halfW + 1, ry - 18, slabW - 2, 3);
    ctx.fillRect(rx - halfW + 1, ry + 15, slabW - 2, 3);

    ctx.fillStyle = trimCol;
    ctx.fillRect(rx - halfW + 1.5, ry - halfH + 5, 2, 2);
    ctx.fillRect(rx + halfW - 3.5, ry - halfH + 5, 2, 2);
    ctx.fillRect(rx - halfW + 1.5, ry + halfH - 7, 2, 2);
    ctx.fillRect(rx + halfW - 3.5, ry + halfH - 7, 2, 2);

    // Crisp outer reinforced rim (buckles red on Stage 3 critical damage)
    ctx.lineWidth = ratio < 0.25 ? 2.0 : 1.6;
    ctx.strokeStyle = isRepair ? '#22c55e' : ratio < 0.25 && !isHit ? '#fb7185' : trimCol;
    ctx.strokeRect(rx - halfW, ry - halfH, slabW, doorH);

    // 4-Stage Progressive Door Fracture & Scorch Damage Visuals
    if (!isHit) {
      // Stage 1 (75%-50%): Claw gouge marks & warm scorch scratches
      if (ratio < 0.75) {
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(rx - halfW + 2, ry - 14);
        ctx.lineTo(rx + halfW - 3, ry - 8);
        ctx.moveTo(rx - halfW + 3, ry - 9);
        ctx.lineTo(rx + halfW - 2, ry - 3);
        ctx.stroke();
      }
      // Stage 2 (50%-25%): Deep jagged structural fractures + glowing amber/red stress seam
      if (ratio < 0.5) {
        ctx.strokeStyle = '#090d16';
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.moveTo(rx - halfW + 1, ry - 10);
        ctx.lineTo(rx + 2, ry - 3);
        ctx.lineTo(rx - 3, ry + 5);
        ctx.lineTo(rx + halfW - 1, ry + 12);
        ctx.moveTo(rx + halfW - 1, ry - 20);
        ctx.lineTo(rx - 1, ry - 14);
        ctx.stroke();

        ctx.strokeStyle = ratio < 0.25 ? '#ff1744' : 'rgba(251, 146, 60, 0.85)';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(rx - halfW + 2, ry - 10);
        ctx.lineTo(rx + 2, ry - 3);
        ctx.lineTo(rx - 3, ry + 5);
        ctx.stroke();
      }
      // Stage 3 (<25% Critical Breach Imminent): Pulsing hot crimson fissures + sparking breach seams
      if (ratio < 0.25) {
        ctx.strokeStyle = '#090d16';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(rx - halfW + 1, ry + 18);
        ctx.lineTo(rx + 3, ry + 13);
        ctx.lineTo(rx - 2, ry + 24);
        ctx.stroke();

        ctx.strokeStyle = Math.sin(t * 18) > 0 ? '#fda4af' : '#f43f5e';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(rx - halfW + 1, ry + 18);
        ctx.lineTo(rx + 3, ry + 13);
        ctx.lineTo(rx + halfW - 1, ry + 12);
        ctx.stroke();
      }
    }

    // Crisp INTEGRATED vertical HP bar recessed right on the door spine
    const barW = 5;
    const barH = 44;
    const barX = rx - barW * 0.5;
    const barY = ry - barH * 0.5;
    const hpCol = isRepair
      ? '#4ade80'
      : ratio > 0.55
        ? '#38bdf8'
        : ratio > 0.25
          ? '#facc15'
          : (Math.sin(t * 16) > 0 ? '#ef4444' : '#fb7185');

    ctx.fillStyle = '#020617';
    ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
    const fillH = barH * ratio;
    ctx.fillStyle = hpCol;
    ctx.fillRect(barX, barY + (barH - fillH), barW, fillH);
    // Subtle specular highlight along integrated HP bar + 25% tick marks
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fillRect(barX, barY + (barH - fillH), 1.4, fillH);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.65)';
    ctx.fillRect(barX, barY + barH * 0.25, barW, 1);
    ctx.fillRect(barX, barY + barH * 0.5, barW, 1);
    ctx.fillRect(barX, barY + barH * 0.75, barW, 1);

    // Compact reinforced top cap HP bar + tier pip for scout-zoom clarity
    this.drawHpBar(ctx, rx, dy - halfH - 8, 30, ratio, hpCol);
    ctx.lineWidth = 1;
  }

  private drawProceduralTurretMuzzle(
    ctx: CanvasRenderingContext2D,
    mx: number,
    my: number,
    angle: number,
    laser: boolean,
    muzzleT: number,
  ): void {
    const k = Math.min(1, muzzleT / 0.1);
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(angle);
    ctx.fillStyle = laser ? 'rgba(56, 189, 248, 0.45)' : 'rgba(251, 146, 60, 0.45)';
    ctx.beginPath();
    ctx.arc(3, 0, 5.5 + k * 3.5, 0, TWO_PI);
    ctx.fill();

    ctx.fillStyle = laser ? '#38bdf8' : '#facc15';
    ctx.beginPath();
    ctx.moveTo(0, -3.5 * k - 1);
    ctx.lineTo(13 * k + 4, 0);
    ctx.lineTo(0, 3.5 * k + 1);
    ctx.lineTo(-2, 0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -1.7);
    ctx.lineTo(8 * k + 2, 0);
    ctx.lineTo(0, 1.7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawCharacters(ctx: CanvasRenderingContext2D, f: CameraFrustum): void {
    const t = this.engine.time;
    ctx.textAlign = 'center';
    ctx.lineWidth = 1;
    const survivors = this.engine.survivors;
    for (let i = 0; i < survivors.length; i++) {
      const s = survivors[i];
      if (!s.alive || !isCircleInFrustum(s.x, s.y, s.radius + 32, f)) continue;
      const ang = this.resolveSurvivorAngle(s, i);
      // Phantom dodge afterimage silhouettes (zero allocations)
      if (s.dodgeAfterimages && s.dodgeAfterimages.length > 0) {
        ctx.save();
        for (let ai = 0; ai < s.dodgeAfterimages.length; ai++) {
          const img = s.dodgeAfterimages[ai];
          ctx.globalAlpha = Math.max(0, img.a * 0.48);
          ctx.fillStyle = (s.perfectBuffT ?? 0) > 0 ? '#fde047' : '#38bdf8';
          ctx.beginPath();
          ctx.arc(img.x, img.y, s.radius * 0.88, 0, TWO_PI);
          ctx.fill();
        }
        ctx.restore();
      }
      this.drawProceduralSurvivor(ctx, s, ang);
      // Scared Human Bot Panic Tells: elastic "!" alert glyph + nervous sweat/tremor marks
      if (!s.isPlayer) {
        const alertT = s.panicAlertT ?? 0;
        if (alertT > 0) {
          const pop = Math.min(1, (0.85 - alertT) / 0.12);
          const bounceY = s.y - s.radius - 23 - Math.sin(pop * Math.PI) * 5;
          const isPanic = s.botMood === 'PANIC' || s.botMood === 'COWER';
          ctx.save();
          ctx.translate(s.x, bounceY);
          const sc = 0.8 + Math.min(0.35, pop * 0.35);
          ctx.scale(sc, sc);
          // High-contrast diamond warning glyph (shape + contrast, zero pills)
          ctx.fillStyle = isPanic ? '#e11d48' : '#f59e0b';
          ctx.strokeStyle = '#090d16';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(0, -8);
          ctx.lineTo(7, 0);
          ctx.lineTo(0, 8);
          ctx.lineTo(-7, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 10px monospace';
          ctx.fillText('!', 0, 3.5);
          ctx.restore();
        } else if (s.botMood === 'COWER' || s.botMood === 'PANIC') {
          // Subtle terrified sweat/tremor ticks near head when cowering or sprinting in panic
          const sweatPulse = (t * 4 + i) % 1;
          ctx.strokeStyle = s.botMood === 'COWER' ? '#7dd3fc' : '#fda4af';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(s.x + s.radius * 0.8, s.y - s.radius - 2 + sweatPulse * 4);
          ctx.lineTo(s.x + s.radius * 1.15, s.y - s.radius - 5 + sweatPulse * 4);
          ctx.moveTo(s.x - s.radius * 0.8, s.y - s.radius - 2 + sweatPulse * 4);
          ctx.lineTo(s.x - s.radius * 1.15, s.y - s.radius - 5 + sweatPulse * 4);
          ctx.stroke();
          ctx.lineWidth = 1;
        }
      }
      if (s.sirenT > 0) {
        const sirenR = s.radius + 7 + ((t * 3.0) % 1) * 18;
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#f43f5e';
        ctx.beginPath();
        ctx.arc(s.x, s.y, sirenR, 0, TWO_PI);
        ctx.stroke();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = '#fda4af';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.radius + 4, 0, TWO_PI);
        ctx.stroke();
        ctx.lineWidth = 1;
        ctx.fillStyle = '#fb7185';
        ctx.font = 'bold 9px monospace';
        ctx.fillText(s.stunT > 0 ? 'STUNNED!' : 'SIREN!', s.x, s.y - s.radius - 17);
      }
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 9px monospace';
      ctx.fillText(s.isSleeping ? `${s.name} Zzz` : s.name, s.x, s.y - s.radius - 7);
      if (s.hp < s.maxHp) this.drawHpBar(ctx, s.x, s.y + s.radius + 6, 26, s.hp / Math.max(1, s.maxHp), '#22c55e');
    }

    const m = this.engine.monster;
    const evo = m ? Math.max(0, m.evolutionStage || 0) : 0;
    const evoScale = 1 + evo * 0.08;
    if (!m || m.hp <= 0 || !isCircleInFrustum(m.x, m.y, m.radius * evoScale + 48, f)) return;

    const heading = this.resolveMonsterAngle(m);
    drawMonsterAfterimages(ctx, m.afterimages);
    drawMonsterAuras(ctx, m, m.x, m.y, evoScale, t, m.skills.dash.act > 0 ? 1 : 0);

    const r = m.radius * 1.22 * evoScale;
    const isPhantom = m.phantomStepT > 0;
    this.drawProceduralMonster(ctx, m, r, heading, evo, isPhantom, t);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#fecaca';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(`M L${m.lv + 1}`, m.x, m.y - r - 13);
    if (isPhantom) {
      ctx.fillStyle = '#22d3ee';
      ctx.font = 'bold 9px monospace';
      ctx.fillText('PHANTOM', m.x, m.y - r - 24);
    } else if (evo > 0) {
      ctx.fillStyle = '#fb7185';
      ctx.font = 'bold 9px monospace';
      ctx.fillText(`EVO ${evo}`, m.x, m.y - r - 24);
    }
    this.drawHpBar(ctx, m.x, m.y - r - 8, 38, m.hp / Math.max(1, m.maxHp), '#ef4444');
    if (this.engine.phase === 'PREP') {
      ctx.save();
      ctx.translate(m.x, m.y);
      drawMonsterFallbackPrepLabel(ctx, this.engine.phaseTimer);
      ctx.restore();
    }
  }

  private resolveSurvivorAngle(s: Survivor, idx: number): number {
    let target = this.survAngleInit[idx] ? this.survAngles[idx] : s.aimAngle;
    if (s.fireT > 0 || s.state === 'SHOOT' || s.state === 'AIM' || (!s.isPlayer && (s.glanceT ?? 0) > 0)) {
      target = s.aimAngle;
    } else if (!s.isPlayer && ((s.moveVelX ?? 0) * (s.moveVelX ?? 0) + (s.moveVelY ?? 0) * (s.moveVelY ?? 0) > 25)) {
      target = Math.atan2(s.moveVelY ?? 0, s.moveVelX ?? 0);
    } else if (s.vx * s.vx + s.vy * s.vy > 0.01) {
      target = Math.atan2(s.vy, s.vx);
    } else if (s.path.length > 0) {
      const wp = s.path[0];
      const dx = wp.x - s.x;
      const dy = wp.y - s.y;
      if (dx * dx + dy * dy > 4) target = Math.atan2(dy, dx);
    }
    if (idx < 32) {
      this.survAngles[idx] = target;
      this.survAngleInit[idx] = 1;
    }
    return target;
  }

  private resolveMonsterAngle(m: Monster): number {
    if (m.atkPhase === 'windup' && m.atkHeading !== undefined) {
      this.monsterHeading = m.atkHeading;
    } else if (m.lungeX * m.lungeX + m.lungeY * m.lungeY > 0.5) {
      this.monsterHeading = Math.atan2(m.lungeY, m.lungeX);
    } else if ((m.moveVelX ?? 0) * (m.moveVelX ?? 0) + (m.moveVelY ?? 0) * (m.moveVelY ?? 0) > 36) {
      this.monsterHeading = Math.atan2(m.moveVelY ?? 0, m.moveVelX ?? 0);
    } else if (m.vx * m.vx + m.vy * m.vy > 0.01) {
      this.monsterHeading = Math.atan2(m.vy, m.vx);
    } else if (this.engine.slashArcs.length > 0) {
      const last = this.engine.slashArcs[this.engine.slashArcs.length - 1];
      const dx = last.x - m.x;
      const dy = last.y - m.y;
      if (dx * dx + dy * dy < 3600) this.monsterHeading = last.ang;
    }
    return this.monsterHeading;
  }

  private drawProceduralSurvivor(ctx: CanvasRenderingContext2D, s: Survivor, ang: number): void {
    const r = s.radius;
    const isHit = s.hitT > 0;
    const stride = s.isSleeping ? 0 : Math.min(1, s.speedNorm) * Math.sin(s.walkPhase);
    const recoil = s.fireT > 0 ? Math.min(1, s.fireT / 0.16) * 2.8 : 0;
    const cowerTremble =
      !s.isPlayer && s.botMood === 'COWER'
        ? Math.sin(this.engine.time * 48 + s.x) * 1.15
        : !s.isPlayer && s.botMood === 'PANIC'
          ? Math.sin(this.engine.time * 32 + s.y) * 0.55
          : 0;

    ctx.save();
    ctx.translate(s.x + cowerTremble, s.y);

    // Dodge i-frame cyan shield ring & Perfect Dodge empowered counter-shot aura
    const hasIframe = (s.dodgeIframeT ?? 0) > 0;
    const hasPerfectBuff = (s.perfectBuffT ?? 0) > 0;
    if (hasPerfectBuff) {
      const pPulse = 0.5 + 0.5 * Math.sin(this.engine.time * 16);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, r + 5 + pPulse * 3, 0, TWO_PI);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.72)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(0, 0, r + 2.5, 0, TWO_PI);
      ctx.stroke();
    } else if (hasIframe) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r + 4.5, 0, TWO_PI);
      ctx.stroke();
    }

    ctx.rotate(ang);
    if (hasIframe) ctx.globalAlpha = 0.72;

    // Subtle ground contact shadow
    ctx.fillStyle = 'rgba(2, 6, 23, 0.48)';
    ctx.beginPath();
    ctx.ellipse(-1, 1.5, r * 0.92, r * 1.05, 0, 0, TWO_PI);
    ctx.fill();

    // Subtle walking foot bob underneath shoulders
    const footOff = stride * 4.4;
    ctx.fillStyle = isHit ? '#e2e8f0' : '#0f172a';
    ctx.beginPath();
    ctx.ellipse(footOff, -r * 0.44, 3.6, 2.3, 0, 0, TWO_PI);
    ctx.ellipse(-footOff, r * 0.44, 3.6, 2.3, 0, 0, TWO_PI);
    ctx.fill();
    ctx.fillStyle = isHit ? '#ffffff' : '#334155';
    ctx.beginPath();
    ctx.ellipse(footOff + 1.1, -r * 0.44, 1.7, 1.4, 0, 0, TWO_PI);
    ctx.ellipse(-footOff + 1.1, r * 0.44, 1.7, 1.4, 0, 0, TWO_PI);
    ctx.fill();

    // Distinct rounded shoulders / tactical torso
    const vestCol = isHit ? '#ffffff' : s.isPlayer ? '#1e293b' : '#0f2942';
    const shoulderCol = isHit ? '#ffffff' : s.isPlayer ? '#facc15' : '#38bdf8';
    const packCol = isHit ? '#e2e8f0' : s.isPlayer ? '#ca8a04' : '#0284c7';

    // Compact rear tactical pack
    ctx.fillStyle = packCol;
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 1.2;
    this.roundedRectPath(ctx, -r * 0.86, -r * 0.56, r * 0.46, r * 1.12, 2.5);
    ctx.fill();
    ctx.stroke();

    // Broad rounded shoulders
    ctx.fillStyle = shoulderCol;
    this.roundedRectPath(ctx, -r * 0.52, -r * 0.98, r * 0.96, r * 1.96, r * 0.46);
    ctx.fill();
    ctx.stroke();

    // Inner chest rig / tactical vest core
    ctx.fillStyle = vestCol;
    this.roundedRectPath(ctx, -r * 0.38, -r * 0.66, r * 0.72, r * 1.32, r * 0.3);
    ctx.fill();

    // Clearly visible held weapon & gripping hands (tiered by gunLv)
    const handCol = isHit ? '#ffffff' : '#e2b89b';
    const gloveCol = isHit ? '#ffffff' : '#1e293b';
    let muzzleX = r * 1.42 - recoil;
    let muzzleY = 2.6;

    if (s.gunLv <= 1) {
      // Tactical Pistol
      const gunX = r * 0.42 - recoil;
      muzzleX = gunX + (s.gunLv === 1 ? 12.5 : 10.5);
      muzzleY = 2.5;
      // Forward gripping arms/hands
      ctx.fillStyle = gloveCol;
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(gunX + 1.8, 3.6, 2.5, 0, TWO_PI);
      ctx.arc(gunX + 0.5, 0.8, 2.3, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();
      // Gun slide & barrel
      ctx.fillStyle = isHit ? '#ffffff' : '#1e293b';
      ctx.fillRect(gunX, muzzleY - 1.7, muzzleX - gunX, 3.4);
      ctx.fillStyle = s.gunLv === 1 ? '#cbd5e1' : '#94a3b8';
      ctx.fillRect(gunX + 1.2, muzzleY - 1.1, muzzleX - gunX - 2.2, 1.3);
      ctx.strokeStyle = '#020617';
      ctx.strokeRect(gunX, muzzleY - 1.7, muzzleX - gunX, 3.4);
    } else if (s.gunLv === 2) {
      // Chunky Shotgun (heavy receiver + walnut pump forend + wide barrel)
      const gunX = r * 0.16 - recoil;
      muzzleX = gunX + 17.5;
      muzzleY = 3.0;
      // Stock & heavy receiver
      ctx.fillStyle = isHit ? '#ffffff' : '#78350f';
      ctx.fillRect(gunX - 3.5, muzzleY - 1.8, 6.5, 3.6);
      ctx.fillStyle = isHit ? '#ffffff' : '#1e293b';
      ctx.fillRect(gunX + 2.5, muzzleY - 2.3, 15, 4.6);
      // Chunky amber pump forend
      ctx.fillStyle = isHit ? '#fef3c7' : '#d97706';
      ctx.fillRect(gunX + 8.5, muzzleY - 2.4, 5.2, 4.8);
      // Heavy steel bore highlight
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(gunX + 3.5, muzzleY - 0.8, 13.5, 1.5);
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 1;
      ctx.strokeRect(gunX + 2.5, muzzleY - 2.3, 15, 4.6);
      // Two gripping hands (trigger & pump)
      ctx.fillStyle = gloveCol;
      ctx.beginPath();
      ctx.arc(gunX + 3.2, muzzleY + 2.2, 2.5, 0, TWO_PI);
      ctx.arc(gunX + 10.6, muzzleY - 2.0, 2.4, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();
    } else {
      // Long Tactical Rifle / Energy Carbine (Lv 3+)
      const gunX = -r * 0.06 - recoil;
      muzzleX = gunX + 23.5;
      muzzleY = 2.8;
      const railAccent = s.gunLv >= 4 ? '#c084fc' : '#38bdf8';
      // Rifle stock + receiver + long extended barrel
      ctx.fillStyle = isHit ? '#ffffff' : '#0f172a';
      ctx.fillRect(gunX, muzzleY - 2.1, 14.5, 4.2);
      ctx.fillStyle = isHit ? '#ffffff' : '#334155';
      ctx.fillRect(gunX + 14, muzzleY - 1.35, 9.5, 2.7);
      // Muzzle brake tip
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(muzzleX - 2.5, muzzleY - 1.9, 2.6, 3.8);
      // Glowing tactical rail stripe
      ctx.fillStyle = isHit ? '#ffffff' : railAccent;
      ctx.fillRect(gunX + 4.5, muzzleY - 0.7, 9.2, 1.4);
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(gunX, muzzleY - 2.1, 14.5, 4.2);
      // Gripping hands
      ctx.fillStyle = gloveCol;
      ctx.beginPath();
      ctx.arc(gunX + 4.5, muzzleY + 2.2, 2.5, 0, TWO_PI);
      ctx.arc(gunX + 12.6, muzzleY - 1.9, 2.4, 0, TWO_PI);
      ctx.fill();
      ctx.stroke();
    }

    // Crisp muzzle flash right at barrel tip when shooting
    if (s.fireT > 0.03) {
      const fAmt = Math.min(1, s.fireT / 0.14);
      const flareLen = (s.gunLv === 2 ? 15 : s.gunLv >= 3 ? 17 : 12) * (0.65 + fAmt * 0.55);
      const flareW = (s.gunLv === 2 ? 7.5 : 5.2) * (0.7 + fAmt * 0.45);
      ctx.fillStyle = 'rgba(251, 146, 60, 0.36)';
      ctx.beginPath();
      ctx.arc(muzzleX + 3, muzzleY, flareW * 1.15, 0, TWO_PI);
      ctx.fill();
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.moveTo(muzzleX - 1, muzzleY - flareW * 0.42);
      ctx.lineTo(muzzleX + flareLen * 0.55, muzzleY - flareW * 0.9);
      ctx.lineTo(muzzleX + flareLen * 0.48, muzzleY - flareW * 0.25);
      ctx.lineTo(muzzleX + flareLen, muzzleY);
      ctx.lineTo(muzzleX + flareLen * 0.48, muzzleY + flareW * 0.25);
      ctx.lineTo(muzzleX + flareLen * 0.55, muzzleY + flareW * 0.9);
      ctx.lineTo(muzzleX - 1, muzzleY + flareW * 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(muzzleX, muzzleY - 1.8);
      ctx.lineTo(muzzleX + flareLen * 0.62, muzzleY);
      ctx.lineTo(muzzleX, muzzleY + 1.8);
      ctx.closePath();
      ctx.fill();
    }

    // Head with hair cap + forward tactical visor tint
    const headX = r * 0.08;
    const headR = r * 0.56;
    ctx.fillStyle = handCol;
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(headX, 0, headR, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();

    // Stylized hair / tactical helmet dome covering rear half
    ctx.fillStyle = isHit ? '#f8fafc' : s.isPlayer ? '#1c1917' : '#1e293b';
    ctx.beginPath();
    ctx.arc(headX, 0, headR - 0.4, 1.15, 5.13);
    ctx.closePath();
    ctx.fill();

    // Subtle crest accent on player helmet/hair for instant self-readability
    if (s.isPlayer && !isHit) {
      ctx.fillStyle = '#facc15';
      ctx.fillRect(headX - headR * 0.72, -1.2, headR * 0.85, 2.4);
    }

    // Crisp glowing forward visor strip
    ctx.strokeStyle = isHit ? '#ffffff' : s.isPlayer ? '#fef08a' : '#7dd3fc';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(headX + 0.4, 0, headR * 0.86, -0.66, 0.66);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(headX + headR * 0.56, -2.2, 1.8, 1.5);

    ctx.restore();
  }

  private drawProceduralMonster(
    ctx: CanvasRenderingContext2D,
    m: Monster,
    r: number,
    heading: number,
    evo: number,
    isPhantom: boolean,
    t: number,
  ): void {
    const raceId = this.engine.monsterRaceEngine.raceId;
    const isHit = m.hitT > 0;
    const pulse = 0.5 + 0.5 * Math.sin(t * 6.4);
    const isWindup = m.atkPhase === 'windup';
    const windupDur = Math.max(0.05, m.atkWindupDur ?? 0.14);
    const windupP = isWindup ? 1 - Math.max(0, Math.min(1, (m.atkPhaseT ?? 0) / windupDur)) : 0;
    const atkAmt = m.atkAnimT > 0 ? Math.min(1, m.atkAnimT / 0.28) : 0;
    const hasSiegeArmor = (m.siegeArmorT ?? 0) > 0;
    // Coil backward slightly during heavy windup, then slam forward on cleave lunge
    const coilBack = isWindup ? -6.2 * windupP : 0;
    const mx = m.x + m.lungeX * 0.45 + Math.cos(heading) * coilBack;
    const my = m.y + m.lungeY * 0.45 + Math.sin(heading) * coilBack;

    ctx.save();
    ctx.translate(mx, my);

    // 0. Readable Ground Claw Cleave Danger Cone when winding up against a Survivor!
    if (isWindup && m.atkTargetType === 'survivor') {
      const coneR = 66;
      const halfSpread = 0.96;
      const telegraphAng = m.atkHeading ?? heading;
      const flashSoon = windupP > 0.72;
      ctx.save();
      ctx.fillStyle = flashSoon
        ? 'rgba(244, 63, 94, 0.28)'
        : 'rgba(225, 29, 72, 0.14)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, coneR, telegraphAng - halfSpread, telegraphAng + halfSpread);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = flashSoon
        ? 'rgba(251, 113, 133, 0.46)'
        : 'rgba(244, 63, 94, 0.32)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, Math.max(10, coneR * windupP), telegraphAng - halfSpread, telegraphAng + halfSpread);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = flashSoon ? '#fff1f2' : '#fb7185';
      ctx.lineWidth = flashSoon ? 2.4 : 1.6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, coneR, telegraphAng - halfSpread, telegraphAng + halfSpread);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    // 0b. Monster Dodge i-frame & Perfect Dodge Empowered Counter Aura
    if ((m.perfectBuffT ?? 0) > 0) {
      const pPulse = 0.5 + 0.5 * Math.sin(t * 15);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.48 + pPulse * 4, 0, TWO_PI);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.32, 0, TWO_PI);
      ctx.stroke();
    } else if ((m.dodgeIframeT ?? 0) > 0) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.36, 0, TWO_PI);
      ctx.stroke();
    }

    // 1. Pulsing dark void aura underneath monster
    const auraR = r * (1.36 + pulse * 0.14 + evo * 0.04);
    ctx.fillStyle = 'rgba(6, 2, 10, 0.58)';
    ctx.beginPath();
    ctx.arc(0, 0, auraR, 0, TWO_PI);
    ctx.fill();

    const auraStroke =
      raceId === 'doppelganger'
        ? 'rgba(168, 85, 247, 0.42)'
        : raceId === 'blood_lycan'
          ? 'rgba(239, 68, 68, 0.45)'
          : 'rgba(225, 29, 72, 0.45)';
    ctx.strokeStyle = auraStroke;
    ctx.lineWidth = 2.2 + pulse * 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, auraR * 0.94, 0, TWO_PI);
    ctx.stroke();

    // Rotating dark energy aura tendrils
    const rotBase = t * (raceId === 'doppelganger' ? -2.2 : 1.8);
    ctx.strokeStyle = raceId === 'doppelganger' ? 'rgba(192, 132, 252, 0.45)' : 'rgba(244, 63, 94, 0.45)';
    ctx.lineWidth = 1.6;
    for (let k = 0; k < 4; k++) {
      const a0 = rotBase + k * 1.5708;
      ctx.beginPath();
      ctx.arc(0, 0, auraR * 1.04, a0, a0 + 0.72);
      ctx.stroke();
    }

    ctx.rotate(heading);
    if (isPhantom || (m.dodgeIframeT ?? 0) > 0) ctx.globalAlpha = isPhantom ? 0.56 : 0.72;

    // 2. Race-specific under-silhouette traits
    if (raceId === 'doppelganger') {
      // Eerie double-shadow outline (dual oscillating phantom echoes)
      const ox = Math.cos(t * 4.5) * 5.2;
      const oy = Math.sin(t * 5.8) * 5.2;
      ctx.save();
      ctx.globalAlpha = isPhantom ? 0.34 : 0.48;
      ctx.fillStyle = '#3b0764';
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 1.6;
      this.roundedRectPath(ctx, -r * 0.65 + ox, -r * 1.05 + oy, r * 1.22, r * 2.1, r * 0.45);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#4c0519';
      ctx.strokeStyle = '#f43f5e';
      this.roundedRectPath(ctx, -r * 0.65 - ox, -r * 1.05 - oy, r * 1.22, r * 2.1, r * 0.45);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (raceId === 'blood_weaver') {
      // 6 Animated articulated spider legs (3 left, 3 right)
      const legSpeed = m.vx * m.vx + m.vy * m.vy > 0.05 ? t * 14 : t * 4.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let side = -1; side <= 1; side += 2) {
        for (let l = 0; l < 3; l++) {
          const swing = Math.sin(legSpeed + l * 2.05 + (side > 0 ? 0 : 1.55)) * 4.6;
          const bx = (0.28 - l * 0.38) * r;
          const by = side * r * 0.55;
          const kneeX = bx + (0.24 - l * 0.22) * r + swing * 0.65;
          const kneeY = side * (r * 1.28 + (l === 1 ? 3 : 0));
          const tipX = kneeX + (0.48 - l * 0.44) * r + swing;
          const tipY = side * (r * 1.68 - l * 1.8);

          // Dark outer chitin segment
          ctx.strokeStyle = '#09040a';
          ctx.lineWidth = 4.4;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(kneeX, kneeY);
          ctx.lineTo(tipX, tipY);
          ctx.stroke();

          // Crimson chitin highlight + glowing claw tip
          ctx.strokeStyle = isHit ? '#ffffff' : '#9f1239';
          ctx.lineWidth = 2.1;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(kneeX, kneeY);
          ctx.lineTo(tipX, tipY);
          ctx.stroke();

          ctx.fillStyle = '#fb7185';
          ctx.beginPath();
          ctx.arc(tipX, tipY, 1.7, 0, TWO_PI);
          ctx.fill();
        }
      }
      ctx.lineCap = 'butt';
    }

    // 3. Forward sweeping clawed forelimbs (coil wide on windup, lunge aggressively on cleave)
    const clawReach = r * (0.86 - windupP * 0.24 + atkAmt * 0.52);
    const clawSpread = r * (0.88 + windupP * 0.34 - atkAmt * 0.28);
    ctx.strokeStyle = '#09040a';
    ctx.lineWidth = 5.4;
    ctx.beginPath();
    ctx.moveTo(r * 0.1, -r * 0.78);
    ctx.lineTo(clawReach, -clawSpread);
    ctx.moveTo(r * 0.1, r * 0.78);
    ctx.lineTo(clawReach, clawSpread);
    ctx.stroke();

    ctx.strokeStyle = isHit ? '#ffffff' : raceId === 'doppelganger' ? '#6b21a8' : '#991b1b';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(r * 0.1, -r * 0.78);
    ctx.lineTo(clawReach, -clawSpread);
    ctx.moveTo(r * 0.1, r * 0.78);
    ctx.lineTo(clawReach, clawSpread);
    ctx.stroke();

    // Sharp crimson claw blades at hand tips (+ bright anticipation glint during heavy windup!)
    ctx.fillStyle = isWindup ? '#ffffff' : '#fecdd3';
    for (let sgn = -1; sgn <= 1; sgn += 2) {
      const cy = sgn * clawSpread;
      ctx.beginPath();
      ctx.moveTo(clawReach - 1, cy - sgn * 2);
      ctx.lineTo(clawReach + (isWindup ? 8.5 : 6.5), cy - sgn * 0.6);
      ctx.lineTo(clawReach + 1.5, cy + sgn * 2.2);
      ctx.closePath();
      ctx.fill();
      if (isWindup) {
        const gR = 3.2 + windupP * 4.5;
        ctx.fillStyle = 'rgba(255, 23, 68, 0.55)';
        ctx.beginPath();
        ctx.arc(clawReach + 4, cy, gR, 0, TWO_PI);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
      }
    }

    // Coiled heavy claw anticipation crescent telegraph right in front of Monster during windup
    if (isWindup) {
      ctx.save();
      ctx.strokeStyle = `rgba(255, 23, 68, ${(0.45 + windupP * 0.5).toFixed(2)})`;
      ctx.lineWidth = 2.4 + windupP * 2.2;
      ctx.beginPath();
      ctx.arc(r * 0.35, 0, r * (1.28 - windupP * 0.16), -0.95, 0.95);
      ctx.stroke();
      ctx.strokeStyle = '#ffe4e6';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(r * 0.35, 0, r * (1.28 - windupP * 0.16), -0.55, 0.55);
      ctx.stroke();
      ctx.restore();
    }

    // Heavy Juggernaut Siege Armor glowing crimson-steel rim when actively besieging a door
    if (hasSiegeArmor && !isHit) {
      ctx.save();
      ctx.strokeStyle = `rgba(251, 113, 133, ${(0.35 + pulse * 0.28).toFixed(2)})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.12, -1.15, 1.15);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Broad armored / spiked shoulders & intimidating torso
    const bodyFill = isHit
      ? '#ffffff'
      : raceId === 'doppelganger'
        ? '#2e1065'
        : raceId === 'blood_lycan'
          ? '#450a0a'
          : '#3f0814';
    const armorFill = isHit
      ? '#ffe4e6'
      : raceId === 'doppelganger'
        ? '#581c87'
        : raceId === 'blood_lycan'
          ? '#7f1d1d'
          : '#881337';
    const spikeFill = isHit ? '#ffffff' : raceId === 'doppelganger' ? '#e879f9' : '#fda4af';

    // Blood Lycan fur tufts along shoulders & nape
    if (raceId === 'blood_lycan') {
      ctx.fillStyle = isHit ? '#ffffff' : '#7f1d1d';
      ctx.strokeStyle = '#09040a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.45, -r * 0.92);
      ctx.lineTo(-r * 0.95, -r * 1.15);
      ctx.lineTo(-r * 0.68, -r * 0.56);
      ctx.lineTo(-r * 1.12, -r * 0.42);
      ctx.lineTo(-r * 0.76, 0);
      ctx.lineTo(-r * 1.12, r * 0.42);
      ctx.lineTo(-r * 0.68, r * 0.56);
      ctx.lineTo(-r * 0.95, r * 1.15);
      ctx.lineTo(-r * 0.45, r * 0.92);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Main hulking torso silhouette
    ctx.fillStyle = bodyFill;
    ctx.strokeStyle = '#09040a';
    ctx.lineWidth = 1.8;
    this.roundedRectPath(ctx, -r * 0.72, -r * 1.02, r * 1.28, r * 2.04, r * 0.48);
    ctx.fill();
    ctx.stroke();

    // Armored shoulder pauldrons (left & right)
    ctx.fillStyle = armorFill;
    this.roundedRectPath(ctx, -r * 0.46, -r * 1.06, r * 0.88, r * 0.72, r * 0.28);
    ctx.fill();
    ctx.stroke();
    this.roundedRectPath(ctx, -r * 0.46, r * 0.34, r * 0.88, r * 0.72, r * 0.28);
    ctx.fill();
    ctx.stroke();

    // Sharp armored shoulder spikes jutting outward
    const spk = 5.5 + evo * 1.4;
    ctx.fillStyle = spikeFill;
    ctx.strokeStyle = '#09040a';
    ctx.lineWidth = 1;
    for (let sgn = -1; sgn <= 1; sgn += 2) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.04, sgn * r * 0.92);
      ctx.lineTo(r * 0.14, sgn * (r * 1.06 + spk));
      ctx.lineTo(r * 0.26, sgn * r * 0.86);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-r * 0.38, sgn * r * 0.88);
      ctx.lineTo(-r * 0.46, sgn * (r * 1.0 + spk * 0.82));
      ctx.lineTo(-r * 0.14, sgn * r * 0.92);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Dorsal spine armor ridge
    ctx.fillStyle = isHit ? '#ffffff' : '#be123c';
    ctx.beginPath();
    ctx.moveTo(-r * 0.62, 0);
    ctx.lineTo(-r * 0.2, -r * 0.26);
    ctx.lineTo(r * 0.12, 0);
    ctx.lineTo(-r * 0.2, r * 0.26);
    ctx.closePath();
    ctx.fill();

    // 5. Distinct predator head + race head details + glowing crimson eyes
    const headX = r * 0.34;
    const headR = r * 0.54;

    if (raceId === 'blood_lycan') {
      // Pointed wolf ears swept back
      ctx.fillStyle = isHit ? '#ffffff' : '#450a0a';
      ctx.strokeStyle = '#09040a';
      ctx.lineWidth = 1.3;
      for (let sgn = -1; sgn <= 1; sgn += 2) {
        ctx.beginPath();
        ctx.moveTo(headX - headR * 0.1, sgn * headR * 0.62);
        ctx.lineTo(headX - headR * 0.95, sgn * headR * 1.36);
        ctx.lineTo(headX + headR * 0.36, sgn * headR * 0.92);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      // Sharp elongated wolf snout protruding forward
      ctx.fillStyle = isHit ? '#ffffff' : '#7f1d1d';
      ctx.beginPath();
      ctx.moveTo(headX + headR * 0.2, -headR * 0.58);
      ctx.lineTo(headX + headR * 1.42, -headR * 0.24);
      ctx.lineTo(headX + headR * 1.56, 0);
      ctx.lineTo(headX + headR * 1.42, headR * 0.24);
      ctx.lineTo(headX + headR * 0.2, headR * 0.58);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Dark snout tip
      ctx.fillStyle = '#09040a';
      ctx.beginPath();
      ctx.arc(headX + headR * 1.44, 0, 2.1, 0, TWO_PI);
      ctx.fill();
    } else if (raceId === 'blood_weaver') {
      // Curved arachnid mandibles in front of head
      ctx.strokeStyle = '#fda4af';
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(headX + headR * 0.65, -headR * 0.45);
      ctx.lineTo(headX + headR * 1.28, -headR * 0.2);
      ctx.moveTo(headX + headR * 0.65, headR * 0.45);
      ctx.lineTo(headX + headR * 1.28, headR * 0.2);
      ctx.stroke();
    }

    // Core head cranium
    ctx.fillStyle = isHit ? '#ffffff' : raceId === 'doppelganger' ? '#1e1b4b' : '#2a060e';
    ctx.strokeStyle = raceId === 'doppelganger' ? '#c084fc' : '#09040a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(headX, 0, headR, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();

    // Glowing crimson eyes (extra arachnid eyes for Blood Weaver)
    const eyeX = headX + headR * 0.46;
    const eyeY = headR * 0.36;
    const eyeGlowR = 3.8 + pulse * 1.1 + atkAmt * 1.5;
    ctx.fillStyle = 'rgba(255, 24, 68, 0.48)';
    ctx.beginPath();
    ctx.arc(eyeX, -eyeY, eyeGlowR, 0, TWO_PI);
    ctx.arc(eyeX, eyeY, eyeGlowR, 0, TWO_PI);
    ctx.fill();

    ctx.fillStyle = '#ff1744';
    ctx.beginPath();
    ctx.arc(eyeX, -eyeY, 2.2, 0, TWO_PI);
    ctx.arc(eyeX, eyeY, 2.2, 0, TWO_PI);
    ctx.fill();

    ctx.fillStyle = '#fff1f2';
    ctx.beginPath();
    ctx.arc(eyeX + 0.5, -eyeY, 0.95, 0, TWO_PI);
    ctx.arc(eyeX + 0.5, eyeY, 0.95, 0, TWO_PI);
    ctx.fill();

    if (raceId === 'blood_weaver') {
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.arc(eyeX - 2.4, -eyeY * 1.48, 1.3, 0, TWO_PI);
      ctx.arc(eyeX - 2.4, eyeY * 1.48, 1.3, 0, TWO_PI);
      ctx.fill();
    }

    // Phantom step / Evolution outer ring indicator
    if (isPhantom) {
      ctx.globalAlpha = 0.78;
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, r + 6, 0, TWO_PI);
      ctx.stroke();
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, r + 2.5, 0, TWO_PI);
      ctx.stroke();
    } else if (evo > 0) {
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = Math.min(5, 1.5 + evo * 1.0);
      ctx.beginPath();
      ctx.arc(0, 0, r + 4, 0, TWO_PI);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawEnhancedCombatFX(ctx: CanvasRenderingContext2D, f: CameraFrustum): void {
    // 1. Frost / Repair drone beams + Turret Lock-On Sightlines (routed cleanly through door aperture)
    ctx.lineWidth = 1.5;
    const rooms = this.engine.rooms;
    const t = this.engine.time;
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      if (!isRectInFrustum(r.x - 240, r.y - 240, r.w + 480, r.h + 480, f)) continue;
      for (let j = 0; j < r.slots.length; j++) {
        const sl = r.slots[j];
        const b = sl.building;
        if (!b) continue;
        if (b.beamT > 0 && (b.kind === 'frost' || b.kind === 'drone')) {
          ctx.strokeStyle = b.kind === 'frost' ? 'rgba(56, 189, 248, 0.38)' : 'rgba(34, 211, 238, 0.38)';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(sl.x, sl.y - 6);
          ctx.lineTo(b.beamTx, b.beamTy);
          ctx.stroke();
          ctx.strokeStyle = b.kind === 'frost' ? '#7dd3fc' : '#67e8f9';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(sl.x, sl.y - 6);
          ctx.lineTo(b.beamTx, b.beamTy);
          ctx.stroke();
        } else if (b.kind === 'turret' && b.lockActive && (b.lockT ?? 0) > 0.02) {
          const lockMax = Math.max(0.05, b.lockMaxT ?? 0.32);
          const lockP = Math.min(1, (b.lockT ?? 0) / lockMax);
          const locked = lockP >= 0.99;
          const ltx = b.lockTx ?? r.door.outX;
          const lty = b.lockTy ?? r.door.outY;
          const mx = sl.x + Math.cos(b.angle) * 15;
          const my = sl.y + Math.sin(b.angle) * 15;
          const targetInRoom =
            ltx >= r.x && ltx <= r.x + r.w && lty >= r.y && lty <= r.y + r.h;

          ctx.save();
          // Outer soft laser glow routed cleanly through the room's own door aperture
          ctx.strokeStyle = locked
            ? 'rgba(244, 63, 94, 0.35)'
            : `rgba(251, 191, 36, ${(0.18 + lockP * 0.22).toFixed(2)})`;
          ctx.lineWidth = locked ? 3.2 : 2.2;
          ctx.beginPath();
          ctx.moveTo(mx, my);
          if (!targetInRoom) ctx.lineTo(r.door.x, r.door.y);
          ctx.lineTo(ltx, lty);
          ctx.stroke();

          // Crisp inner acquisition sightline (dashed while locking -> solid when locked!)
          ctx.strokeStyle = locked ? '#ff1744' : '#fde047';
          ctx.lineWidth = locked ? 1.3 : 1.05;
          if (!locked) {
            ctx.setLineDash(DASH_8_8);
            ctx.lineDashOffset = -(t * 42);
          }
          ctx.beginPath();
          ctx.moveTo(mx, my);
          if (!targetInRoom) ctx.lineTo(r.door.x, r.door.y);
          ctx.lineTo(ltx, lty);
          ctx.stroke();
          ctx.setLineDash(DASH_NONE);

          // Shrinking lock-on target reticle ring around target
          const retR = 24 - lockP * 11;
          ctx.strokeStyle = locked ? '#ff1744' : '#facc15';
          ctx.lineWidth = locked ? 1.7 : 1.25;
          ctx.globalAlpha = 0.55 + lockP * 0.4;
          ctx.beginPath();
          ctx.arc(ltx, lty, retR, 0, TWO_PI);
          ctx.stroke();

          if (locked) {
            ctx.fillStyle = '#fff1f2';
            ctx.beginPath();
            ctx.arc(ltx, lty, 2.2, 0, TWO_PI);
            ctx.fill();
          }
          ctx.restore();
        }
      }
    }

    // 2. Shockwaves
    const shockwaves = this.engine.shockwaves;
    for (let i = 0; i < shockwaves.length; i++) {
      const w = shockwaves[i];
      if (!isCircleInFrustum(w.x, w.y, w.maxR + 4, f)) continue;
      ctx.globalAlpha = Math.max(0.1, Math.min(1, w.a));
      ctx.strokeStyle = w.col;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.r, 0, TWO_PI);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 3. Styled Weapon Slash Arcs (Monster Claws, Demon Greatsword/Thrust, Zombie Clubs, Perfect Dodge!)
    const slashArcs = this.engine.slashArcs;
    ctx.lineCap = 'round';
    for (let i = 0; i < slashArcs.length; i++) {
      const s = slashArcs[i];
      const maxR = (s.radius ?? 30) + 28;
      if (!isCircleInFrustum(s.x, s.y, maxR, f)) continue;
      const p = 1 - Math.max(0, Math.min(1, s.life / Math.max(0.01, s.maxLife)));
      const fade = 1 - p * p;
      const kind = s.kind ?? 'claw';

      if (kind === 'thrust') {
        // Piercing Hell Demon Greatsword Thrust Spear-Streak
        const len = (s.radius ?? 56) * (0.65 + p * 0.55);
        const dirX = Math.cos(s.ang);
        const dirY = Math.sin(s.ang);
        const tailX = s.x - dirX * (len * 0.35);
        const tailY = s.y - dirY * (len * 0.35);
        const tipX = s.x + dirX * len;
        const tipY = s.y + dirY * len;

        ctx.globalAlpha = fade * 0.42;
        ctx.strokeStyle = s.col ?? '#f97316';
        ctx.lineWidth = 13 * (1 - p * 0.5);
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(tipX, tipY);
        ctx.stroke();

        ctx.globalAlpha = fade * 0.95;
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 5.5 * (1 - p * 0.45);
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(tipX, tipY);
        ctx.stroke();

        ctx.globalAlpha = fade;
        ctx.strokeStyle = '#fffbeb';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(tipX, tipY);
        ctx.stroke();
        continue;
      }

      const halfSpread = s.spread ?? 1.18;
      const startAng = s.ang - halfSpread + p * 0.58;
      const endAng = s.ang - halfSpread * 0.1 + Math.min(1, p * 1.9) * (halfSpread * 1.15);
      const baseR = (s.radius ?? 23) + p * 7;

      if (kind === 'sword') {
        // Wide Molten Demon Greatsword Cleave Trail
        ctx.globalAlpha = fade * 0.42;
        ctx.strokeStyle = s.col ?? '#ea580c';
        ctx.lineWidth = 13.5 * (1 - p * 0.42);
        ctx.beginPath();
        ctx.arc(s.x, s.y, baseR + 2, startAng, endAng);
        ctx.stroke();

        ctx.globalAlpha = fade * 0.95;
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 5.8 * (1 - p * 0.38);
        ctx.beginPath();
        ctx.arc(s.x, s.y, baseR + 4, startAng, endAng);
        ctx.stroke();

        ctx.globalAlpha = fade;
        ctx.strokeStyle = '#fffbeb';
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.arc(s.x, s.y, baseR + 5.5, Math.max(startAng, endAng - 0.65), endAng);
        ctx.stroke();
      } else if (kind === 'club') {
        // Chunky Amber-Brown Zombie Club / War Plank Smash Smear
        ctx.globalAlpha = fade * 0.42;
        ctx.strokeStyle = '#92400e';
        ctx.lineWidth = 11 * (1 - p * 0.45);
        ctx.beginPath();
        ctx.arc(s.x, s.y, baseR, startAng, endAng);
        ctx.stroke();

        ctx.globalAlpha = fade * 0.92;
        ctx.strokeStyle = s.col ?? '#f59e0b';
        ctx.lineWidth = 4.6 * (1 - p * 0.38);
        ctx.beginPath();
        ctx.arc(s.x, s.y, baseR + 2, startAng + 0.06, endAng);
        ctx.stroke();

        ctx.globalAlpha = fade * 0.9;
        ctx.strokeStyle = '#fef3c7';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(s.x, s.y, baseR + 3, Math.max(startAng, endAng - 0.5), endAng);
        ctx.stroke();
      } else if (kind === 'perfect') {
        // Electric Cyan-Gold Perfect Dodge Counter Crescent
        ctx.globalAlpha = fade * 0.45;
        ctx.strokeStyle = s.col ?? '#38bdf8';
        ctx.lineWidth = 11.5 * (1 - p * 0.4);
        ctx.beginPath();
        ctx.arc(s.x, s.y, baseR + 3, startAng, endAng);
        ctx.stroke();

        ctx.globalAlpha = fade * 0.96;
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 4.4 * (1 - p * 0.35);
        ctx.beginPath();
        ctx.arc(s.x, s.y, baseR + 6, startAng, endAng);
        ctx.stroke();

        ctx.globalAlpha = fade;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(s.x, s.y, baseR + 3, startAng + 0.08, endAng);
        ctx.stroke();
      } else {
        // Sweeping 3-Claw Red Slash Arcs (impactful animated monster strikes)
        ctx.globalAlpha = fade * 0.38;
        ctx.strokeStyle = '#e11d48';
        ctx.lineWidth = 9.5 * (1 - p * 0.45);
        ctx.beginPath();
        ctx.arc(s.x, s.y, baseR + 4, startAng, endAng);
        ctx.stroke();

        ctx.globalAlpha = fade * 0.94;
        ctx.strokeStyle = '#ff1744';
        ctx.lineWidth = 3.2 * (1 - p * 0.38);
        ctx.beginPath();
        ctx.arc(s.x, s.y, baseR + 9, startAng + 0.08, endAng - 0.06);
        ctx.stroke();

        ctx.lineWidth = 3.8 * (1 - p * 0.35);
        ctx.beginPath();
        ctx.arc(s.x, s.y, baseR + 3, startAng, endAng);
        ctx.stroke();

        ctx.lineWidth = 2.6 * (1 - p * 0.4);
        ctx.beginPath();
        ctx.arc(s.x, s.y, baseR - 3.5, startAng + 0.12, endAng - 0.1);
        ctx.stroke();

        ctx.globalAlpha = fade;
        ctx.strokeStyle = '#ffe4e6';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(s.x, s.y, baseR + 3.2, Math.max(startAng, endAng - 0.58), endAng);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // 4. Crisp Bullet Tracer Streaks (shotgun pellets, rifle rounds, lasers, turrets)
    const projectiles = this.engine.projectiles;
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      if (!isCircleInFrustum(p.x, p.y, 40, f)) continue;
      let dx = p.x - p.px;
      let dy = p.y - p.py;
      let dist = Math.hypot(dx, dy);
      if (dist < 0.1) {
        dx = p.tx - p.x;
        dy = p.ty - p.y;
        dist = Math.hypot(dx, dy);
      }
      const inv = dist > 0.001 ? 1 / dist : 0;
      const streakLen = p.laser ? 36 : p.source === 'shotgun' ? 28 : 22;
      const tailX = p.x - dx * inv * streakLen;
      const tailY = p.y - dy * inv * streakLen;
      const midX = p.x - dx * inv * (streakLen * 0.45);
      const midY = p.y - dy * inv * (streakLen * 0.45);
      const tracerCol = p.source === 'shotgun' ? '#fde047' : p.col;

      // Translucent glow envelope
      ctx.globalAlpha = 0.34;
      ctx.strokeStyle = tracerCol;
      ctx.lineWidth = p.laser ? 5.0 : p.source === 'shotgun' ? 4.2 : 3.2;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();

      // Main vivid tracer streak
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = tracerCol;
      ctx.lineWidth = p.laser ? 2.2 : 1.8;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();

      // Hot white leading core + bullet tip
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(midX, midY);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.laser ? 2.1 : 1.7, 0, TWO_PI);
      ctx.fill();
    }

    // 5. Crisp Directional Hit-Sparks (zero-allocation particlePool)
    const pool = this.engine.particlePool;
    for (let i = 0; i < pool.length; i++) {
      const pt = pool[i];
      if (!pt.active || !isCircleInFrustum(pt.x, pt.y, 14, f)) continue;
      const lifeRatio = Math.max(0, Math.min(1, pt.life / Math.max(0.01, pt.max)));
      const speedSq = pt.vx * pt.vx + pt.vy * pt.vy;
      ctx.globalAlpha = lifeRatio;

      if (speedSq > 900) {
        const tailX = pt.x - pt.vx * 0.036;
        const tailY = pt.y - pt.vy * 0.036;
        ctx.strokeStyle = pt.col;
        ctx.lineWidth = Math.max(1.4, pt.sz * 0.62 * lifeRatio);
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(pt.x - 0.9, pt.y - 0.9, 1.8, 1.8);
      } else {
        const sz = Math.max(1.4, pt.sz * lifeRatio);
        ctx.fillStyle = pt.col;
        ctx.fillRect(pt.x - sz * 0.5, pt.y - sz * 0.5, sz, sz);
      }
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = 'butt';
    ctx.lineWidth = 1;

    // 6. Floating combat numbers / alerts
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    const floats = this.engine.floats;
    for (let i = 0; i < floats.length; i++) {
      const fl = floats[i];
      if (!isCircleInFrustum(fl.x, fl.y, 48, f)) continue;
      ctx.fillStyle = fl.col;
      ctx.fillText(fl.txt, fl.x, fl.y);
    }
  }

  private roundedRectPath(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
  ): void {
    const rad = Math.min(radius, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  private drawCircle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, stroke?: string): void {
    ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, TWO_PI); ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
  }

  private drawBox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, stroke: string, label?: string, labelCol?: string): void {
    ctx.fillStyle = fill; ctx.fillRect(x - w / 2, y - h / 2, w, h);
    ctx.strokeStyle = stroke; ctx.strokeRect(x - w / 2, y - h / 2, w, h);
    if (label && labelCol) { ctx.fillStyle = labelCol; ctx.fillText(label, x, y + 3); }
  }

  private drawHpBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, ratio: number, col: string): void {
    ctx.fillStyle = '#090d16'; ctx.fillRect(x - w / 2 - 0.5, y - 0.5, w + 1, 4);
    ctx.fillStyle = col; ctx.fillRect(x - w / 2, y, w * Math.max(0, Math.min(1, ratio)), 3);
  }

  renderMinimap(mCtx: CanvasRenderingContext2D, w: number, h: number): void {
    const totalMaxY = Math.max(Config.TOTAL_MAX_Y, this.engine.hellZone.bounds.maxY);
    const sx = w / (Config.TOTAL_MAX_X - Config.TOTAL_MIN_X), sy = h / (totalMaxY - Config.TOTAL_MIN_Y);
    const mx = (wx: number) => (wx - Config.TOTAL_MIN_X) * sx, my = (wy: number) => (wy - Config.TOTAL_MIN_Y) * sy;
    mCtx.clearRect(0, 0, w, h);
    // 3-Sided Cursed Forest wings (North Canopy, West Bramble, East Glade)
    mCtx.fillStyle = '#132017';
    mCtx.fillRect(mx(Config.WOODS_MIN_X), my(Config.WOODS_MIN_Y), (Config.WOODS_MAX_X - Config.WOODS_MIN_X) * sx, (Config.WOODS_MAX_Y - Config.WOODS_MIN_Y) * sy);
    mCtx.fillStyle = '#181e14';
    mCtx.fillRect(mx(Config.WOODS_MIN_X), my(0), (0 - Config.WOODS_MIN_X) * sx, Config.WOODS_FLANK_MAX_Y * sy);
    mCtx.fillStyle = '#101d22';
    mCtx.fillRect(mx(Config.WORLD_W), my(0), (Config.WOODS_MAX_X - Config.WORLD_W) * sx, Config.WOODS_FLANK_MAX_Y * sy);
    // Mansion + South Hell Zone
    mCtx.fillStyle = '#181c24';
    mCtx.fillRect(mx(0), my(0), Config.WORLD_W * sx, Config.WORLD_H * sy);
    this.engine.hellZone.renderMinimap(mCtx, mx, my, sx, sy);
    // 3 Forest Gate bars (North, West, East)
    mCtx.fillStyle = '#4ade80';
    mCtx.fillRect(mx(Config.WOODS_GATE_X - 72), my(-2), 144 * sx, 2.2);
    mCtx.fillStyle = '#fbbf24';
    mCtx.fillRect(mx(-2), my(Config.WEST_GATE_Y - Config.SIDE_GATE_HALF_H), 2.2, Config.SIDE_GATE_HALF_H * 2 * sy);
    mCtx.fillStyle = '#5eead4';
    mCtx.fillRect(mx(Config.WORLD_W - 1), my(Config.EAST_GATE_Y - Config.SIDE_GATE_HALF_H), 2.2, Config.SIDE_GATE_HALF_H * 2 * sy);
    // Warding Brazier Shrines + subtle noise ripple rings
    for (const sh of this.engine.forestShrines) {
      mCtx.fillStyle = sh.litT > 0 ? '#fde047' : sh.cooldownT > 0 ? '#475569' : '#d97706';
      mCtx.beginPath();
      mCtx.arc(mx(sh.x), my(sh.y), sh.litT > 0 ? 2.8 : 2, 0, TWO_PI);
      mCtx.fill();
      if (sh.litT > 0) {
        mCtx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
        mCtx.lineWidth = 1;
        mCtx.beginPath();
        mCtx.arc(mx(sh.x), my(sh.y), Math.max(4, SHRINE_LIGHT_RADIUS * sx), 0, TWO_PI);
        mCtx.stroke();
      }
    }
    for (const rp of this.engine.noiseRipples) {
      mCtx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
      mCtx.lineWidth = 0.8;
      mCtx.beginPath();
      mCtx.arc(mx(rp.x), my(rp.y), Math.max(2, rp.r * sx), 0, TWO_PI);
      mCtx.stroke();
    }
    for (const c of this.engine.lootCrates) {
      if (c.opened) continue;
      mCtx.fillStyle = c.kind === 'gold_stash' ? '#facc15' : c.kind === 'free_door' ? '#38bdf8' : '#4ade80';
      mCtx.fillRect(mx(c.x) - 1.5, my(c.y) - 1.5, 3, 3);
    }
    for (const fc of this.engine.forestCrates) {
      if (fc.broken) continue;
      const isSilver = fc.tier === 'silver';
      mCtx.fillStyle = isSilver ? '#f8fafc' : '#d97706';
      mCtx.fillRect(mx(fc.x) - (isSilver ? 2 : 1.5), my(fc.y) - (isSilver ? 2 : 1.5), isSilver ? 4 : 3, isSilver ? 4 : 3);
    }
    for (const pk of this.engine.forestPickups) {
      if (pk.collected) continue;
      mCtx.fillStyle = pk.kind === 'soul_shard' ? '#a855f7' : pk.kind === 'emerald' ? '#10b981' : '#facc15';
      mCtx.fillRect(mx(pk.x) - 1, my(pk.y) - 1, 2, 2);
    }
    mCtx.fillStyle = '#10b981'; for (const em of this.engine.woodsEmeralds) if (!em.collected) mCtx.fillRect(mx(em.x) - 1.5, my(em.y) - 1.5, 3, 3);
    const miniZombies = this.engine.zombies;
    const miniRaid = this.engine.raidZombies;
    for (let i = 0; i < miniZombies.length; i++) {
      const z = miniZombies[i];
      if (!z.alive) continue;
      const isRaid = miniRaid.has(z.id);
      mCtx.fillStyle = isRaid ? '#f97316' : '#84cc16';
      const sz = isRaid ? 2.5 : 2;
      mCtx.fillRect(mx(z.x) - sz * 0.5, my(z.y) - sz * 0.5, sz, sz);
    }
    const pRoomId = this.engine.getPlayerSurvivor()?.roomId ?? null;
    mCtx.lineWidth = 1;
    for (const r of this.engine.rooms) {
      mCtx.strokeStyle = r.powerCutT > 0 ? '#22d3ee' : r.doorBroken ? '#ef4444' : r.id === pRoomId ? '#facc15' : '#475569';
      mCtx.strokeRect(mx(r.x), my(r.y), r.w * sx, r.h * sy);
    }
    if (this.engine.supplyDrop?.active) {
      mCtx.fillStyle = '#facc15';
      mCtx.fillRect(mx(this.engine.supplyDrop.x) - 2.5, my(this.engine.supplyDrop.y) - 2.5, 5, 5);
    }
    mCtx.fillStyle = '#fde047';
    for (const pack of this.engine.greedPacks) mCtx.fillRect(mx(pack.x) - 2, my(pack.y) - 2, 4, 4);
    mCtx.fillStyle = '#22d3ee';
    for (const pile of this.engine.ruinLoot) mCtx.fillRect(mx(pile.x) - 1.5, my(pile.y) - 1.5, 3, 3);
    mCtx.fillStyle = '#34d399';
    const dEmeralds = this.engine.deathEmeralds;
    for (let i = 0; i < dEmeralds.length; i++) {
      const em = dEmeralds[i];
      mCtx.fillRect(mx(em.x) - 1.5, my(em.y) - 1.5, 3, 3);
    }
    for (const s of this.engine.survivors) {
      if (!s.alive) continue;
      this.drawCircle(mCtx, mx(s.x), my(s.y), s.isPlayer ? 2.8 : 2, s.isPlayer ? '#facc15' : '#38bdf8');
      if (s.sirenT > 0) {
        mCtx.strokeStyle = '#f43f5e';
        mCtx.beginPath();
        mCtx.arc(mx(s.x), my(s.y), 4.5, 0, 6.283);
        mCtx.stroke();
      }
    }
    const mn = this.engine.monster;
    if (mn && mn.hp > 0) this.drawCircle(mCtx, mx(mn.x), my(mn.y), 3, mn.phantomStepT > 0 ? '#22d3ee' : '#ef4444');
    mCtx.strokeStyle = this.cam.scoutMode ? '#facc15' : 'rgba(255,255,255,0.65)';
    mCtx.strokeRect(mx(this.cam.x - Config.VIEW_W / 2 / this.cam.zoom), my(this.cam.y - Config.VIEW_H / 2 / this.cam.zoom), (Config.VIEW_W / this.cam.zoom) * sx, (Config.VIEW_H / this.cam.zoom) * sy);
  }
}
