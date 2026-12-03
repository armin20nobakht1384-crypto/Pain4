import { AssetManager } from './assets';
import { Config } from './config';
import {
  FOREST_ZONE_1_MAX_DEPTH,
  FOREST_ZONE_2_MAX_DEPTH,
  GameEngine,
} from './engine';
import { GridNav } from './nav';
import {
  drawBloodBaitVfx, drawCombatFX, drawHorrorScreenOverlays, drawMonsterAfterimages,
  drawMonsterAuras, drawMonsterFallbackPrepLabel, drawRoomOverlays, drawScoutViewfinder,
  drawSummoningCircleVfx, drawTurretMuzzleFlash, drawVirtualJoystick, isCircleInFrustum,
  isRectInFrustum, type CameraFrustum,
} from './rendererVfx';
import type { BuildingKind, CameraState, JoystickState, Survivor, Vec2 } from './types';
import { accountStorageService } from '../services/accountStorage';

export { isCircleInFrustum, isRectInFrustum, type CameraFrustum } from './rendererVfx';

export function getCameraFrustum(camX: number, camY: number, zoom: number, margin = 84): CameraFrustum {
  const hw = Config.VIEW_W / 2 / zoom + margin, hh = Config.VIEW_H / 2 / zoom + margin;
  return { minX: camX - hw, maxX: camX + hw, minY: camY - hh, maxY: camY + hh };
}
export function clampScoutZoom(zoom: number): number {
  return Math.max(Config.SCOUT_ZOOM_MIN, Math.min(Config.SCOUT_ZOOM_MAX, zoom));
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
    this.drawWoods(ctx, f);
    this.drawRooms(ctx, f);
    this.drawSupplyDropAndRuinLoot(ctx, f);
    this.drawZombies(ctx, f);
    this.engine.hellZone.renderEntities(ctx, f, this.engine.time, this.engine.monster);
    this.drawCharacters(ctx, f);
    drawCombatFX(ctx, this.engine.time, this.engine.rooms, this.engine.shockwaves, this.engine.slashArcs, this.engine.projectiles, this.engine.particlePool, this.engine.floats, f);
    if (this.engine.bloodBaitOrbs.length > 0 || (this.engine.bloodBait.roomId !== null && this.engine.bloodBait.timer > 0)) {
      drawBloodBaitVfx(ctx, this.engine.time, this.engine.rooms, this.engine.bloodBaitOrbs, this.engine.bloodBait, f);
    }
    ctx.restore();

    drawHorrorScreenOverlays(ctx, this.engine.mode, this.engine.phase, this.engine.phaseTimer, this.engine.time, this.engine.playerRole, this.engine.dangerIntensity, this.engine.doorThreatFlash, this.engine.nightfallAlert, null, null, this.engine.monster, pSurv, Boolean(pSurv && this.engine.inOwnRoom(pSurv)), this.engine.rooms, this.cam);
    this.drawBlackoutOverlay(ctx, pSurv, shkX, shkY);
    this.drawBloodMoonOverlay(ctx);
    if (this.cam.scoutMode || this.cam.eyeDragging) drawScoutViewfinder(ctx);
    if (this.joy.active) drawVirtualJoystick(ctx, this.joy);
    ctx.restore();
  }

  private drawFloorAndWalls(ctx: CanvasRenderingContext2D, f: CameraFrustum): void {
    const ww = Config.WOODS_MAX_X - Config.WOODS_MIN_X, wh = Config.WOODS_MAX_Y - Config.WOODS_MIN_Y;
    if (isRectInFrustum(Config.WOODS_MIN_X, Config.WOODS_MIN_Y, ww, wh, f)) {
      const z1Y = -FOREST_ZONE_1_MAX_DEPTH;
      const z2Y = -FOREST_ZONE_2_MAX_DEPTH;
      // Zone 3 (Deep), Zone 2 (Mid), Zone 1 (Near castle) flat geometric floor bands
      ctx.fillStyle = '#0c1410';
      ctx.fillRect(Config.WOODS_MIN_X, Config.WOODS_MIN_Y, ww, z2Y - Config.WOODS_MIN_Y);
      ctx.fillStyle = '#101b15';
      ctx.fillRect(Config.WOODS_MIN_X, z2Y, ww, z1Y - z2Y);
      ctx.fillStyle = '#14221a';
      ctx.fillRect(Config.WOODS_MIN_X, z1Y, ww, Config.WOODS_MAX_Y - z1Y);

      ctx.save();
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.28)';
      ctx.lineWidth = 1;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(Config.WOODS_MIN_X, z1Y);
      ctx.lineTo(Config.WOODS_MAX_X, z1Y);
      ctx.moveTo(Config.WOODS_MIN_X, z2Y);
      ctx.lineTo(Config.WOODS_MAX_X, z2Y);
      ctx.stroke();
      ctx.restore();

      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(134, 239, 172, 0.55)';
      ctx.fillText('ZONE 1 · NEAR', Config.WOODS_MIN_X + 12, z1Y + 14);
      ctx.fillStyle = 'rgba(94, 234, 212, 0.55)';
      ctx.fillText('ZONE 2 · MID', Config.WOODS_MIN_X + 12, z2Y + 14);
      ctx.fillStyle = 'rgba(192, 132, 252, 0.6)';
      ctx.fillText('ZONE 3 · DEEP', Config.WOODS_MIN_X + 12, Config.WOODS_MIN_Y + 18);
    }
    if (isRectInFrustum(0, 0, Config.WORLD_W, Config.WORLD_H, f)) {
      ctx.fillStyle = '#181c24';
      ctx.fillRect(0, 0, Config.WORLD_W, Config.WORLD_H);
      const T = Config.TILE;
      const c0 = Math.max(0, Math.floor(f.minX / T)), c1 = Math.min(Config.COLS - 1, Math.floor(f.maxX / T));
      const r0 = Math.max(0, Math.floor(f.minY / T)), r1 = Math.min(Config.ROWS - 1, Math.floor(f.maxY / T));
      ctx.fillStyle = '#334155';
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (this.nav.map[r][c] === 1) ctx.fillRect(c * T, r * T, T, T);
    }
    if (isRectInFrustum(Config.WOODS_MIN_X, -20, ww, 44, f)) {
      ctx.save(); ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 1; ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.moveTo(Config.WOODS_GATE_X - Config.WOODS_GATE_HALF_W, 0); ctx.lineTo(Config.WOODS_GATE_X + Config.WOODS_GATE_HALF_W, 0); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#4ade80'; ctx.font = 'bold 11px monospace'; ctx.textAlign = 'center'; ctx.fillText('WOODS', Config.WOODS_GATE_X, -8);
    }
  }

  private drawWoods(ctx: CanvasRenderingContext2D, f: CameraFrustum): void {
    const t = this.engine.time;
    for (const tr of this.engine.woodsTrees) {
      if (!isCircleInFrustum(tr.x, tr.y, tr.r + 16, f)) continue;
      ctx.strokeStyle = '#78350f'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(tr.x, tr.y + 4); ctx.lineTo(tr.x, tr.y - 16); ctx.stroke();
      ctx.lineWidth = 1; ctx.strokeStyle = '#22c55e';
      ctx.beginPath(); ctx.arc(tr.x, tr.y, tr.r, 0, 6.283); ctx.stroke();
    }
    ctx.lineWidth = 1;
    for (const c of this.engine.lootCrates) {
      if (c.opened || !isCircleInFrustum(c.x, c.y, 12, f)) continue;
      this.drawBox(ctx, c.x, c.y, 14, 14, c.kind === 'gold_stash' ? '#facc15' : c.kind === 'free_door' ? '#38bdf8' : '#4ade80', '#0f172a');
    }

    // Breakable Wooden & Silver Forest Crates (simple geometric shapes + hit bars)
    for (const fc of this.engine.forestCrates) {
      if (fc.broken || !isCircleInFrustum(fc.x, fc.y, fc.radius + 14, f)) continue;
      const isSilver = fc.tier === 'silver';
      const sz = isSilver ? 22 : 18;
      const half = sz * 0.5;
      const fillCol = fc.hitT > 0 ? '#ffffff' : isSilver ? '#cbd5e1' : '#92400e';
      const strokeCol = isSilver ? '#f8fafc' : '#f59e0b';
      ctx.lineWidth = isSilver ? 1.5 : 1;
      this.drawBox(ctx, fc.x, fc.y, sz, sz, fillCol, strokeCol);
      ctx.lineWidth = 1;

      if (isSilver) {
        // Inner cyan diamond emblem for Silver Crate
        ctx.fillStyle = fc.hitT > 0 ? '#38bdf8' : '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(fc.x, fc.y - 5);
        ctx.lineTo(fc.x + 5, fc.y);
        ctx.lineTo(fc.x, fc.y + 5);
        ctx.lineTo(fc.x - 5, fc.y);
        ctx.closePath();
        ctx.fill();
        this.drawHpBar(ctx, fc.x, fc.y - half - 7, 24, fc.hp / Math.max(1, fc.maxHp), '#38bdf8');
      } else {
        // Diagonal plank X-brace for Wooden Crate
        ctx.strokeStyle = fc.hitT > 0 ? '#92400e' : '#d97706';
        ctx.beginPath();
        ctx.moveTo(fc.x - half + 2, fc.y - half + 2);
        ctx.lineTo(fc.x + half - 2, fc.y + half - 2);
        ctx.moveTo(fc.x + half - 2, fc.y - half + 2);
        ctx.lineTo(fc.x - half + 2, fc.y + half - 2);
        ctx.stroke();
        if (fc.hp < fc.maxHp) {
          this.drawHpBar(ctx, fc.x, fc.y - half - 6, 18, fc.hp / Math.max(1, fc.maxHp), '#f59e0b');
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
    const pulse = 0.5 + 0.5 * Math.sin(this.engine.time * 10);
    for (let i = 0; i < zombies.length; i++) {
      const z = zombies[i];
      if (!z.alive || !isCircleInFrustum(z.x, z.y, z.radius + 10, f)) continue;
      const raid = raidMap.get(z.id);
      if (raid) {
        const r = z.radius;
        if (raid.attackingDoor) {
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = '#f43f5e';
          ctx.beginPath();
          ctx.arc(z.x, z.y, r + 3 + pulse * 3, 0, 6.283);
          ctx.stroke();
        }
        // Simple geometric hexagon primitive for Forest Raid Zombies
        ctx.fillStyle = z.hitT > 0 ? '#ffffff' : '#65a30d';
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(z.x, z.y - r);
        ctx.lineTo(z.x + r * 0.866, z.y - r * 0.5);
        ctx.lineTo(z.x + r * 0.866, z.y + r * 0.5);
        ctx.lineTo(z.x, z.y + r);
        ctx.lineTo(z.x - r * 0.866, z.y + r * 0.5);
        ctx.lineTo(z.x - r * 0.866, z.y - r * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.lineWidth = 1;
        this.drawHpBar(ctx, z.x, z.y - r - 7, 24, z.hp / Math.max(1, z.maxHp), '#f97316');
      } else {
        this.drawCircle(ctx, z.x, z.y, z.radius, z.hitT > 0 ? '#ffffff' : '#84cc16');
        this.drawHpBar(ctx, z.x, z.y - z.radius - 6, 22, z.hp / Math.max(1, z.maxHp), '#84cc16');
      }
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
      if (r.doorBroken) {
        ctx.strokeStyle = '#ef4444'; ctx.strokeRect(r.door.x - 4, r.door.y - 32, 8, 64);
      } else {
        const dCol = r.doorFlash > 0 ? '#ffffff' : r.repairActiveT > 0 ? '#22c55e' : r.ownerId ? '#cbd5e1' : '#64748b';
        this.drawBox(ctx, r.door.x, r.door.y, 10, 68, dCol, '#0f172a');
        this.drawHpBar(ctx, r.door.x, r.door.y - 42, 34, r.doorHp / Math.max(1, r.doorMaxHp), '#38bdf8');
      }
      for (const sl of r.slots) {
        const b = sl.building;
        if (!b) continue;
        const st = BLD_STYLE[b.kind];
        this.drawBox(ctx, sl.x, sl.y, 28, 28, st.col, '#0f172a', `${st.tag} L${b.lv + 1}`, '#0f172a');
        if (b.kind === 'turret') {
          ctx.strokeStyle = '#f8fafc'; ctx.beginPath(); ctx.moveTo(sl.x, sl.y); ctx.lineTo(sl.x + Math.cos(b.angle) * 16, sl.y + Math.sin(b.angle) * 16); ctx.stroke();
          if (b.muzzleT > 0) drawTurretMuzzleFlash(ctx, sl.x, sl.y, b.angle, Boolean(Config.TURRETS[b.lv]?.laser), b.muzzleT);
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
    const m = this.engine.monster;
    if (this.engine.mode !== 'PLAYING' || !m || m.blackoutT <= 0) return;

    if (this.engine.playerRole === 'survivor') {
      const hasNightOwl = accountStorageService.getProfile().equippedSurvivorPerk === 'night_owl';
      const flicker = Math.sin(this.engine.time * 19) * 2.5 + Math.sin(this.engine.time * 33) * 1.5;
      const worldR = (hasNightOwl ? 112 : 78) + flicker;
      const screenR = Math.max(24, worldR * this.cam.zoom);

      ctx.save();
      ctx.fillStyle = 'rgba(3,4,7,0.94)';
      ctx.beginPath();
      ctx.rect(0, 0, Config.VIEW_W, Config.VIEW_H);
      if (pSurv && pSurv.alive) {
        const px = (pSurv.x - this.cam.x + shkX) * this.cam.zoom + Config.VIEW_W / 2;
        const py = (pSurv.y - this.cam.y + shkY) * this.cam.zoom + Config.VIEW_H / 2;
        ctx.moveTo(px + screenR, py);
        ctx.arc(px, py, screenR, 0, 6.283, true);
      }
      ctx.fill('evenodd');

      if (pSurv && pSurv.alive) {
        const px = (pSurv.x - this.cam.x + shkX) * this.cam.zoom + Config.VIEW_W / 2;
        const py = (pSurv.y - this.cam.y + shkY) * this.cam.zoom + Config.VIEW_H / 2;
        ctx.strokeStyle = hasNightOwl ? 'rgba(56,189,248,0.28)' : 'rgba(168,85,247,0.24)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, py, screenR, 0, 6.283);
        ctx.stroke();
      }
      ctx.restore();
    } else {
      ctx.save();
      ctx.strokeStyle = 'rgba(225,29,72,0.42)';
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, Config.VIEW_W - 10, Config.VIEW_H - 10);
      ctx.strokeStyle = 'rgba(192,132,252,0.35)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(11, 11, Config.VIEW_W - 22, Config.VIEW_H - 22);
      ctx.restore();
    }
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

  private drawCharacters(ctx: CanvasRenderingContext2D, f: CameraFrustum): void {
    const t = this.engine.time;
    ctx.textAlign = 'center'; ctx.lineWidth = 1;
    for (const s of this.engine.survivors) {
      if (!s.alive || !isCircleInFrustum(s.x, s.y, s.radius + 26, f)) continue;
      this.drawCircle(ctx, s.x, s.y, s.radius, s.hitT > 0 ? '#ffffff' : s.isPlayer ? '#facc15' : '#38bdf8', '#0f172a');
      if (s.sirenT > 0) {
        const sirenR = s.radius + 7 + ((t * 3.0) % 1) * 18;
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#f43f5e';
        ctx.beginPath();
        ctx.arc(s.x, s.y, sirenR, 0, 6.283);
        ctx.stroke();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = '#fda4af';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.radius + 4, 0, 6.283);
        ctx.stroke();
        ctx.lineWidth = 1;
        ctx.fillStyle = '#fb7185';
        ctx.font = 'bold 9px monospace';
        ctx.fillText(s.stunT > 0 ? 'STUNNED!' : 'SIREN!', s.x, s.y - s.radius - 16);
      }
      ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 9px monospace';
      ctx.fillText(s.isSleeping ? `${s.name} Zzz` : s.name, s.x, s.y - s.radius - 6);
      if (s.hp < s.maxHp) this.drawHpBar(ctx, s.x, s.y + s.radius + 5, 24, s.hp / Math.max(1, s.maxHp), '#22c55e');
    }
    const m = this.engine.monster;
    const evo = m ? Math.max(0, m.evolutionStage || 0) : 0;
    const evoScale = 1 + evo * 0.08;
    if (!m || m.hp <= 0 || !isCircleInFrustum(m.x, m.y, m.radius * evoScale + 36, f)) return;
    drawMonsterAfterimages(ctx, m.afterimages);
    drawMonsterAuras(ctx, m, m.x, m.y, evoScale, this.engine.time, m.skills.dash.act > 0 ? 1 : 0);
    const r = m.radius * 1.2 * evoScale;
    const isPhantom = m.phantomStepT > 0;
    if (isPhantom) {
      ctx.globalAlpha = 0.55;
    }
    this.drawCircle(ctx, m.x, m.y, r, m.hitT > 0 ? '#ffffff' : '#ef4444', '#0f172a');
    if (isPhantom) {
      ctx.globalAlpha = 0.72;
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(m.x, m.y, r + 6, 0, 6.283);
      ctx.stroke();
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(m.x, m.y, r + 2.5, 0, 6.283);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1;
    } else if (evo > 0) {
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = Math.min(6, 1.5 + evo * 1.15);
      ctx.beginPath();
      ctx.arc(m.x, m.y, r + 3, 0, 6.283);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    ctx.fillStyle = '#fecaca'; ctx.font = 'bold 10px monospace'; ctx.fillText(`M L${m.lv + 1}`, m.x, m.y - r - 11);
    if (isPhantom) {
      ctx.fillStyle = '#22d3ee';
      ctx.font = 'bold 9px monospace';
      ctx.fillText('PHANTOM', m.x, m.y - r - 22);
    } else if (evo > 0) {
      ctx.fillStyle = '#fb7185';
      ctx.font = 'bold 9px monospace';
      ctx.fillText(`EVO ${evo}`, m.x, m.y - r - 22);
    }
    this.drawHpBar(ctx, m.x, m.y - r - 6, 36, m.hp / Math.max(1, m.maxHp), '#ef4444');
    if (this.engine.phase === 'PREP') { ctx.save(); ctx.translate(m.x, m.y); drawMonsterFallbackPrepLabel(ctx, this.engine.phaseTimer); ctx.restore(); }
  }

  private drawCircle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, stroke?: string): void {
    ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
  }

  private drawBox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, stroke: string, label?: string, labelCol?: string): void {
    ctx.fillStyle = fill; ctx.fillRect(x - w / 2, y - h / 2, w, h);
    ctx.strokeStyle = stroke; ctx.strokeRect(x - w / 2, y - h / 2, w, h);
    if (label && labelCol) { ctx.fillStyle = labelCol; ctx.fillText(label, x, y + 3); }
  }

  private drawHpBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, ratio: number, col: string): void {
    ctx.fillStyle = '#0f172a'; ctx.fillRect(x - w / 2, y, w, 3);
    ctx.fillStyle = col; ctx.fillRect(x - w / 2, y, w * Math.max(0, Math.min(1, ratio)), 3);
  }

  renderMinimap(mCtx: CanvasRenderingContext2D, w: number, h: number): void {
    const totalMaxY = Math.max(Config.TOTAL_MAX_Y, this.engine.hellZone.bounds.maxY);
    const sx = w / (Config.TOTAL_MAX_X - Config.TOTAL_MIN_X), sy = h / (totalMaxY - Config.TOTAL_MIN_Y);
    const mx = (wx: number) => (wx - Config.TOTAL_MIN_X) * sx, my = (wy: number) => (wy - Config.TOTAL_MIN_Y) * sy;
    mCtx.clearRect(0, 0, w, h);
    mCtx.fillStyle = '#131c16'; mCtx.fillRect(mx(Config.WOODS_MIN_X), my(Config.WOODS_MIN_Y), (Config.WOODS_MAX_X - Config.WOODS_MIN_X) * sx, (Config.WOODS_MAX_Y - Config.WOODS_MIN_Y) * sy);
    mCtx.fillStyle = '#181c24'; mCtx.fillRect(mx(0), my(0), Config.WORLD_W * sx, Config.WORLD_H * sy);
    this.engine.hellZone.renderMinimap(mCtx, mx, my, sx, sy);
    mCtx.fillStyle = '#4ade80'; mCtx.fillRect(mx(Config.WOODS_GATE_X - 72), my(-2), 144 * sx, 2);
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
