import { Config } from './config';
import { getOrthogonalSlotIndices, getSlotOverclockBonus } from './engine';
import { getNearestForestGate, isPointInForest } from './worldGeometry';
import type {
  BloodBaitOrb, BloodBaitState, BuildingKind, CameraState, DrawerTarget, FloatingText, GameMode, GamePhase,
  JoystickState, LootCrate, Monster, MonsterAfterimage, NightfallAlert, Particle, Projectile, Role, Room, Shockwave, SlashArc, Survivor, WoodsEmerald,
} from './types';

export interface CameraFrustum { minX: number; maxX: number; minY: number; maxY: number; }
export interface HorrorLightRig { lightScale: number; }
export const isCircleInFrustum = (x: number, y: number, r: number, f: CameraFrustum): boolean =>
  x + r >= f.minX && x - r <= f.maxX && y + r >= f.minY && y - r <= f.maxY;
export const isRectInFrustum = (x: number, y: number, w: number, h: number, f: CameraFrustum): boolean =>
  x + w >= f.minX && x <= f.maxX && y + h >= f.minY && y <= f.maxY;
export const createHorrorLightRig = (lightScale = 0.35): HorrorLightRig => ({ lightScale });
export const createViewportVignettes = (_ctx: CanvasRenderingContext2D): { vignetteGradient: CanvasGradient | null; dangerVignetteGradient: CanvasGradient | null } =>
  ({ vignetteGradient: null, dangerVignetteGradient: null });

export function drawScoutViewfinder(ctx: CanvasRenderingContext2D): void {
  const m = 14, len = 18, w = Config.VIEW_W, h = Config.VIEW_H;
  ctx.strokeStyle = '#f5b942'; ctx.lineWidth = 1; ctx.beginPath();
  ctx.moveTo(m, m + len); ctx.lineTo(m, m); ctx.lineTo(m + len, m);
  ctx.moveTo(w - m - len, m); ctx.lineTo(w - m, m); ctx.lineTo(w - m, m + len);
  ctx.moveTo(m, h - m - len); ctx.lineTo(m, h - m); ctx.lineTo(m + len, h - m);
  ctx.moveTo(w - m - len, h - m); ctx.lineTo(w - m, h - m); ctx.lineTo(w - m, h - m - len);
  ctx.stroke();
}

export function drawVirtualJoystick(ctx: CanvasRenderingContext2D, joy: JoystickState): void {
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(joy.sx, joy.sy, 38, 0, 6.283); ctx.stroke();
  ctx.beginPath(); ctx.arc(joy.cx, joy.cy, 15, 0, 6.283); ctx.stroke();
}

export function drawSummoningCircleVfx(ctx: CanvasRenderingContext2D, _t: number, _mode: GameMode, _phase: GamePhase, _pt: number, f: CameraFrustum): void {
  if (!isCircleInFrustum(Config.CENTER_X, Config.CENTER_Y, Config.CIRCLE_R, f)) return;
  ctx.strokeStyle = '#c084fc'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(Config.CENTER_X, Config.CENTER_Y, Config.CIRCLE_R - 4, 0, 6.283); ctx.stroke();
}

export function drawRoomOverlays(
  ctx: CanvasRenderingContext2D, rooms: readonly Room[], _t: number, mode: GameMode, playerRole: Role,
  pSurv: Survivor | null | undefined, selTarget: DrawerTarget | null, previewKind: BuildingKind | null, f: CameraFrustum,
): void {
  const pRid = pSurv ? pSurv.roomId : null, selIdx = selTarget?.type === 'slot' ? selTarget.idx : -1;
  ctx.lineWidth = 1;
  for (const r of rooms) {
    if (!isRectInFrustum(r.x, r.y, r.w, r.h, f)) continue;
    const isMine = r.id === pRid;
    const previewSet = new Set<number>(isMine && selIdx >= 0 && (previewKind === 'overclock' || r.slots[selIdx]?.building?.kind === 'overclock') ? getOrthogonalSlotIndices(selIdx) : []);
    for (let i = 0; i < r.slots.length; i++) {
      const sl = r.slots[i], sel = isMine && selIdx === i, syn = isMine && previewSet.has(i), boost = isMine ? getSlotOverclockBonus(r, i, true) : 0;
      if (!sl.building) {
        const s = isMine ? 18 : 14;
        ctx.strokeStyle = sel ? '#38bdf8' : syn || boost > 0 ? '#fde047' : isMine ? 'rgba(251,191,36,0.5)' : 'rgba(255,255,255,0.18)';
        ctx.strokeRect(sl.x - s, sl.y - s, s * 2, s * 2);
        if (isMine) { ctx.fillStyle = sel ? '#38bdf8' : '#cbd5e1'; ctx.font = '11px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(boost > 0 ? '+⚡' : '+', sl.x, sl.y); }
      } else if (sel || syn) { ctx.strokeStyle = syn ? '#fde047' : '#38bdf8'; ctx.strokeRect(sl.x - 19, sl.y - 19, 38, 38); }
    }
    if (mode === 'PLAYING' && playerRole === 'survivor' && pRid === null && r.ownerId === null) {
      ctx.strokeStyle = '#38bdf8'; ctx.strokeRect(r.x + 12, r.y + 12, r.w - 24, r.h - 24);
      ctx.fillStyle = '#e0f2fe'; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'center'; ctx.fillText('CLAIM ROOM', r.x + r.w / 2, r.y + r.h / 2);
    }
  }
}

export function drawTurretMuzzleFlash(ctx: CanvasRenderingContext2D, ox: number, oy: number, angle: number, laser: boolean, _muzzleT: number): void {
  ctx.strokeStyle = laser ? '#7dd3fc' : '#fde047'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + Math.cos(angle) * 20, oy + Math.sin(angle) * 20); ctx.stroke();
}

export function drawMonsterAfterimages(ctx: CanvasRenderingContext2D, afterimages: readonly MonsterAfterimage[]): void {
  ctx.strokeStyle = 'rgba(168,85,247,0.45)'; ctx.lineWidth = 1;
  for (const ai of afterimages) { ctx.beginPath(); ctx.ellipse(ai.x, ai.y - 16, 15, 20, 0, 0, 6.283); ctx.stroke(); }
}

export function drawMonsterAuras(ctx: CanvasRenderingContext2D, m: Monster, mx: number, my: number, sc: number, _t: number, charge: number): void {
  ctx.lineWidth = 1;
  if (m.slowT > 0) { ctx.strokeStyle = '#38bdf8'; ctx.beginPath(); ctx.ellipse(mx, my + 10, 26 * sc, 11 * sc, 0, 0, 6.283); ctx.stroke(); }
  if (m.skills.frenzy.act > 0 || charge > 0) { ctx.strokeStyle = m.skills.frenzy.act > 0 ? '#fb923c' : '#f43f5e'; ctx.beginPath(); ctx.arc(mx, my - 14, (32 + charge * 10) * sc, 0, 6.283); ctx.stroke(); }
}

export function drawMonsterSpritePrepLabel(ctx: CanvasRenderingContext2D, mx: number, my: number, sc: number, pt: number): void {
  const secs = Math.max(1, Math.ceil(pt));
  ctx.fillStyle = secs <= 5 ? '#ff4d6d' : '#fda4af'; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'center'; ctx.fillText(`FREE IN ${secs}s`, mx, my - 64 * sc);
}

export function drawMonsterFallbackPrepLabel(ctx: CanvasRenderingContext2D, pt: number): void {
  const secs = Math.max(1, Math.ceil(pt));
  ctx.fillStyle = secs <= 5 ? '#ff4d6d' : '#fda4af'; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'center'; ctx.fillText(`FREE IN ${secs}s`, 0, -44);
}

export function drawCombatFX(
  ctx: CanvasRenderingContext2D, _t: number, rooms: readonly Room[], shockwaves: readonly Shockwave[],
  slashArcs: readonly SlashArc[], projectiles: readonly Projectile[], _particles: readonly Particle[],
  floats: readonly FloatingText[], f: CameraFrustum,
): void {
  ctx.lineWidth = 1;
  for (const r of rooms) {
    if (!isRectInFrustum(r.x - 240, r.y - 240, r.w + 480, r.h + 480, f)) continue;
    for (const sl of r.slots) {
      const b = sl.building;
      if (!b || b.beamT <= 0 || (b.kind !== 'frost' && b.kind !== 'drone')) continue;
      ctx.strokeStyle = b.kind === 'frost' ? '#38bdf8' : '#22d3ee'; ctx.beginPath(); ctx.moveTo(sl.x, sl.y - 10); ctx.lineTo(b.beamTx, b.beamTy); ctx.stroke();
    }
  }
  for (const w of shockwaves) if (isCircleInFrustum(w.x, w.y, w.maxR, f)) { ctx.strokeStyle = w.col; ctx.beginPath(); ctx.arc(w.x, w.y, w.r, 0, 6.283); ctx.stroke(); }
  for (const s of slashArcs) if (isCircleInFrustum(s.x, s.y, 34, f)) { ctx.strokeStyle = '#ff2a55'; ctx.beginPath(); ctx.arc(s.x, s.y, 24, s.ang - 0.9, s.ang + 0.9); ctx.stroke(); }
  for (const p of projectiles) if (isCircleInFrustum(p.x, p.y, 20, f)) {
    ctx.strokeStyle = p.col; ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x, p.y); ctx.stroke();
    ctx.fillStyle = p.col; ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
  }
  ctx.font = 'bold 12px monospace'; ctx.textAlign = 'center';
  for (const fl of floats) if (isCircleInFrustum(fl.x, fl.y, 48, f)) { ctx.fillStyle = fl.col; ctx.fillText(fl.txt, fl.x, fl.y); }
}

export function drawBloodBaitVfx(ctx: CanvasRenderingContext2D, _t: number, rooms: readonly Room[], orbs: readonly BloodBaitOrb[], bait: BloodBaitState, f: CameraFrustum): void {
  ctx.lineWidth = 1;
  if (bait.roomId !== null && bait.timer > 0) {
    const rm = rooms[bait.roomId];
    if (rm && isRectInFrustum(rm.x, rm.y, rm.w, rm.h, f)) {
      ctx.strokeStyle = '#f43f5e'; ctx.strokeRect(rm.x - 2, rm.y - 2, rm.w + 4, rm.h + 4);
      ctx.fillStyle = '#ffe4e6'; ctx.font = 'bold 10px monospace'; ctx.textAlign = 'center'; ctx.fillText(`BAIT ${Math.ceil(bait.timer)}s`, rm.x + rm.w / 2, rm.y + rm.h / 2);
    }
  }
  for (const orb of orbs) {
    const oy = orb.y - Math.sin(Math.min(1, orb.t / Math.max(0.05, orb.duration)) * Math.PI) * 95;
    if (isCircleInFrustum(orb.x, oy, 20, f)) { ctx.strokeStyle = '#fb7185'; ctx.beginPath(); ctx.arc(orb.x, oy, 6, 0, 6.283); ctx.stroke(); }
  }
}

export function drawHorrorLighting(
  _ctx: CanvasRenderingContext2D, _rig: HorrorLightRig, _cam: CameraState, _f: CameraFrustum, _sx: number, _sy: number,
  _t: number, _phase: GamePhase, _dark: number, _rooms: readonly Room[], _crates: readonly LootCrate[], _emeralds: readonly WoodsEmerald[],
  _survs: readonly Survivor[], _projs: readonly Projectile[], _m: Monster | null, _hasSprite: boolean,
): void {}

export function drawHorrorScreenOverlays(
  ctx: CanvasRenderingContext2D, mode: GameMode, phase: GamePhase, phaseTimer: number, _t: number, playerRole: Role,
  _danger: number, _doorFlash: number, alert: NightfallAlert | null, _vig: CanvasGradient | null, _dVig: CanvasGradient | null,
  _m: Monster | null, pSurv: Survivor | null, inOwnRoom: boolean, rooms: readonly Room[], cam: CameraState,
): void {
  if (alert && alert.timer > 0) { ctx.fillStyle = '#fff1f2'; ctx.font = 'bold 20px monospace'; ctx.textAlign = 'center'; ctx.fillText(alert.title, Config.VIEW_W / 2, Config.VIEW_H * 0.36); }
  if (mode !== 'PLAYING' || playerRole !== 'survivor' || !pSurv?.alive || pSurv.roomId === null || inOwnRoom) return;
  const rm = rooms[pSurv.roomId], isPanic = (phase === 'PREP' || phase === 'DAY') && phaseTimer <= Config.EXTRACTION_PANIC_SEC;
  const inForest = isPointInForest(pSurv.x, pSurv.y);
  if (!rm || (!isPanic && pSurv.carriedLoot <= 0 && !inForest)) return;
  const gate = inForest ? getNearestForestGate(pSurv.x, pSurv.y) : null;
  const targetX = gate ? gate.x : rm.door.x;
  const targetY = gate ? gate.y : rm.door.y;
  const ang = Math.atan2(targetY - pSurv.y, targetX - pSurv.x);
  ctx.save(); ctx.translate((pSurv.x - cam.x) * cam.zoom + Config.VIEW_W / 2 + Math.cos(ang) * 30, (pSurv.y - cam.y) * cam.zoom + Config.VIEW_H / 2 - 10 + Math.sin(ang) * 30);
  ctx.rotate(ang); ctx.strokeStyle = isPanic ? '#fb7185' : '#fde047'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-5, -5); ctx.lineTo(-5, 5); ctx.closePath(); ctx.stroke(); ctx.restore();
}
