import assert from 'node:assert/strict';
import test from 'node:test';
import { Config } from './config';
import {
  AI_MONSTER_BLOODLINES,
  DOOR_HITBOX_SAFETY_MARGIN,
  GameEngine,
  SURVIVOR_BASE_SPEED,
  selectAiMonsterBloodline,
} from './engine';
import { GridNav } from './nav';
import {
  MAX_SHADOW_OVERLAY_ALPHA,
  MAX_VISION_RADIUS_PX,
  MIN_VISION_RADIUS_PX,
  computeVisibilityOverlayParams,
} from './renderer';
import type { AudioPort } from './types';

const silentAudio: AudioPort = {
  unlock: () => {},
  play: () => {},
  toggleMute: () => true,
  isMuted: () => true,
  setPaused: () => {},
  setPhaseAtmosphere: () => {},
  updateProximity: () => {},
};

function createTestEngine() {
  const nav = new GridNav();
  const engine = new GameEngine(silentAudio, nav);
  engine.startMatch('survivor', GameEngine.buildRoster('survivor'));
  return engine;
}

test('Role Lock: player is always Survivor and Monster is 100% AI with valid Bloodline', () => {
  const nav = new GridNav();
  const engine = new GameEngine(silentAudio, nav);

  // Even if caller passes 'monster' and a monster-player roster, engine locks player to survivor
  engine.startMatch('monster', GameEngine.buildRoster('monster'));

  assert.equal(engine.playerRole, 'survivor');
  assert.ok(engine.monster, 'AI Monster must exist');
  assert.equal(engine.monster.isPlayer, false, 'Monster must never be player-controlled');

  const pSurv = engine.getPlayerSurvivor();
  assert.ok(pSurv, 'Human player must always control a Survivor');
  assert.equal(pSurv.isPlayer, true);

  assert.ok(
    AI_MONSTER_BLOODLINES.includes(engine.monsterRaceEngine.raceId),
    `Expected AI Monster bloodline in ${AI_MONSTER_BLOODLINES.join(', ')}, got ${engine.monsterRaceEngine.raceId}`,
  );

  // Deterministic bloodline selector covers all 3 Bloodlines
  assert.equal(selectAiMonsterBloodline(() => 0.05), 'blood_lycan');
  assert.equal(selectAiMonsterBloodline(() => 0.5), 'blood_weaver');
  assert.equal(selectAiMonsterBloodline(() => 0.95), 'doppelganger');
});

test('Visibility Safeguard: Night and Blackout overlays guarantee 80-110px personal vision radius and <=88% alpha', () => {
  // PREP / DAY without blackout -> inactive
  const dayParams = computeVisibilityOverlayParams(false, false, false, 1.0, 0);
  assert.equal(dayParams.active, false);

  // Check across zoom levels, time ticks, Night Owl perk, and both NIGHT and BLACKOUT modes
  for (const isBlackout of [false, true]) {
    for (const hasNightOwl of [false, true]) {
      for (const zoom of [0.7, 1.0, 1.25]) {
        for (const t of [0, 1.3, 4.7, 9.2]) {
          const vis = computeVisibilityOverlayParams(isBlackout, true, hasNightOwl, zoom, t);
          assert.equal(vis.active, true);
          assert.ok(
            vis.outerRadius >= MIN_VISION_RADIUS_PX && vis.outerRadius <= MAX_VISION_RADIUS_PX,
            `outerRadius ${vis.outerRadius} must stay within [${MIN_VISION_RADIUS_PX}, ${MAX_VISION_RADIUS_PX}]`,
          );
          assert.ok(
            vis.maxAlpha <= MAX_SHADOW_OVERLAY_ALPHA,
            `maxAlpha ${vis.maxAlpha} must never exceed ${MAX_SHADOW_OVERLAY_ALPHA}`,
          );
          assert.ok(vis.innerRadius < vis.outerRadius, 'Gradient must feather softly from inner to outer radius');
        }
      }
    }
  }
});

test('Door Hitboxes: all 4 rooms (especially bottom two doors) remain tappable, upgradable, and attackable with +15px margin', () => {
  assert.equal(DOOR_HITBOX_SAFETY_MARGIN, 15);
  const engine = createTestEngine();
  const player = engine.getPlayerSurvivor()!;

  // 1. Unclaimed player can tap directly on bottom two doors (Rooms 2 & 3) including +12px safety margin
  for (const roomId of [2, 3] as const) {
    const rm = engine.rooms[roomId];
    player.roomId = null;
    rm.ownerId = null;
    const tapClaim = engine.handleSurvivorTap(rm.door.x + 20 + 12, rm.door.y + 40 + 10);
    assert.equal(tapClaim.claimedRoom, true, `Tapping Room ${roomId} door edge (+margin) should walk to claim room`);
  }

  // 2. Owned player can tap top, center, bottom, and +14px outside margin of bottom two doors in PREP, NIGHT, and DAY
  for (const phase of ['PREP', 'NIGHT', 'DAY'] as const) {
    engine.phase = phase;
    for (const roomId of [0, 1, 2, 3] as const) {
      const rm = engine.rooms[roomId];
      player.roomId = roomId;
      rm.ownerId = player.id;
      player.cash = 500;
      rm.doorBroken = false;

      const testPoints = [
        { x: rm.door.x, y: rm.door.y }, // center
        { x: rm.door.x, y: rm.door.y - 40 - 12 }, // top edge + safety margin
        { x: rm.door.x, y: rm.door.y + 40 + 12 }, // bottom edge + safety margin
        { x: rm.door.x + 20 + 12, y: rm.door.y + 32 }, // right edge + safety margin
        { x: rm.door.x - 20 - 12, y: rm.door.y - 32 }, // left edge + safety margin
      ];

      for (const pt of testPoints) {
        const res = engine.handleSurvivorTap(pt.x, pt.y);
        assert.deepEqual(
          res.drawerTarget,
          { type: 'door' },
          `Room ${roomId} door tap at (${pt.x}, ${pt.y}) during ${phase} must open door drawer`,
        );
      }

      // Verify upgrade action executes cleanly on bottom doors
      const prevLv = rm.doorLv;
      if (prevLv < Config.DOORS.length - 1) {
        engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'door' });
        assert.equal(rm.doorLv, prevLv + 1, `Room ${roomId} door should upgrade cleanly during ${phase}`);
      }
    }
  }

  // 3. AI Monster can attack bottom two doors (Rooms 2 & 3) even when positioned near door corner (+margin)
  engine.phase = 'NIGHT';
  engine.phaseTimer = Config.NIGHT_TIME;
  const m = engine.monster!;

  for (const roomId of [2, 3] as const) {
    const rm = engine.rooms[roomId];
    rm.doorBroken = false;
    rm.doorHp = 300;
    rm.doorMaxHp = 300;
    m.x = rm.door.outX;
    m.y = rm.door.y + 38; // Near bottom edge of the 2-tile door
    m.atkCd = 0;
    m.atkPhase = 'idle';
    m.atkPhaseT = 0;

    // Step simulation through windup + cleave resolution
    for (let i = 0; i < 12; i++) {
      engine.update(0.04);
    }
    assert.ok(
      rm.doorHp < 300,
      `Monster attacking bottom Room ${roomId} door near corner must deal damage (hp=${rm.doorHp})`,
    );
  }
});

test('Pacing & Physics Softening: 15-20% slower speeds, smooth ease-out player damping, and intact Hell Zone', () => {
  // Verify ~15-20% speed reductions compared to original baselines (172, 164, 66)
  assert.ok(SURVIVOR_BASE_SPEED >= 137 && SURVIVOR_BASE_SPEED <= 147, `SURVIVOR_BASE_SPEED=${SURVIVOR_BASE_SPEED}`);
  assert.ok(Config.MONSTERS[0].spd >= 131 && Config.MONSTERS[0].spd <= 140, `Monster Lv1 spd=${Config.MONSTERS[0].spd}`);
  assert.ok(Config.WOODS_ZOMBIE_SPD >= 52 && Config.WOODS_ZOMBIE_SPD <= 57, `Woods zombie spd=${Config.WOODS_ZOMBIE_SPD}`);

  const engine = createTestEngine();
  const player = engine.getPlayerSurvivor()!;
  assert.equal(player.speed, SURVIVOR_BASE_SPEED);

  // Smooth ease-in when moving right
  engine.dispatch(player.id, { type: 'moveVec', dx: 1, dy: 0 });
  engine.update(0.03);
  const earlyVel = player.moveVelX ?? 0;
  assert.ok(earlyVel > 10 && earlyVel < SURVIVOR_BASE_SPEED, `Expected smooth ramp-up, got ${earlyVel}`);

  // Reach cruise speed
  for (let i = 0; i < 15; i++) engine.update(0.04);
  const cruiseVel = player.moveVelX ?? 0;
  assert.ok(cruiseVel > SURVIVOR_BASE_SPEED * 0.9, `Expected cruise speed near ${SURVIVOR_BASE_SPEED}, got ${cruiseVel}`);

  // Release joystick -> high-friction ease-out to zero (no endless sliding)
  engine.dispatch(player.id, { type: 'moveVec', dx: 0, dy: 0 });
  engine.update(0.05);
  const brakingVel = player.moveVelX ?? 0;
  assert.ok(brakingVel < cruiseVel * 0.65, `Expected crisp ease-out braking, got ${brakingVel} vs ${cruiseVel}`);

  for (let i = 0; i < 10; i++) engine.update(0.04);
  assert.equal(player.moveVelX, 0, 'Player velocity should come to a full damped stop cleanly');

  // Verify Hell Zone remains completely intact below the mansion
  assert.ok(engine.hellZone.bounds.minY >= Config.WORLD_H, 'Hell Zone must remain intact below mansion');
  assert.ok(engine.hellZone.bounds.maxY > engine.hellZone.bounds.minY + 200, 'Hell Zone arena height must remain intact');
});
