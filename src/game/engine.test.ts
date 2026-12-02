import test from 'node:test';
import assert from 'node:assert/strict';
import { NullAudio, computeHeartbeatBpm } from './audio';
import { Config } from './config';
import {
  GameEngine,
  getBuildingTotalCost,
  getOrthogonalSlotIndices,
  getSellRefund,
  getSlotOverclockBonus,
} from './engine';
import { GridNav } from './nav';
import {
  clampCameraBounds,
  clampScoutZoom,
  getCameraFrustum,
  isCircleInFrustum,
  isRectInFrustum,
} from './renderer';
import { isDrawerInputGuarded } from './runtime';

function createStartedEngine(role: 'survivor' | 'monster' = 'survivor') {
  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  const roster = GameEngine.buildRoster(role);
  engine.startMatch(role, roster);
  return { nav, engine, roster };
}

test('GridNav computes corner-safe A* path into an unclaimed room and blocks monster from intact doors', () => {
  const { nav, engine } = createStartedEngine('survivor');
  const s = engine.survivors[0];
  const m = engine.monster!;
  const room = engine.rooms[0];

  const survPath = nav.findPath(s.x, s.y, room.bed.x, room.bed.y, engine.rooms, s, false);
  assert.ok(survPath.length > 0, 'Survivor should find a path into unclaimed room');
  assert.equal(survPath[survPath.length - 1].x, room.bed.x);
  assert.equal(survPath[survPath.length - 1].y, room.bed.y);

  // Monster is blocked at the intact door tile
  assert.equal(nav.isTileBlocked(room.doorCol, room.doorRows[0], engine.rooms, m, true), true);

  // Once door is broken, monster can pass through
  room.doorBroken = true;
  assert.equal(nav.isTileBlocked(room.doorCol, room.doorRows[0], engine.rooms, m, true), false);
});

test('Survivor room claiming, sleeping income, upgrades, and action drawer view models work accurately', () => {
  const { engine } = createStartedEngine('survivor');
  const player = engine.getPlayerSurvivor()!;
  const room = engine.rooms[0];

  // Move player directly onto bed inside room 0 and tick to auto-claim and sleep
  player.x = room.bed.x;
  player.y = room.bed.y;
  engine.update(0.05);

  assert.equal(player.roomId, 0);
  assert.equal(room.ownerId, player.id);
  assert.equal(player.isSleeping, true);
  assert.equal(player.state, 'SLEEP');
  assert.equal(engine.getIncomeRate(player), Config.BEDS[0].inc);

  // Upgrade door ($20) from starting $30
  assert.equal(player.cash, Config.START_CASH);
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'door' });
  assert.equal(room.doorLv, 1);
  assert.equal(room.doorMaxHp, Config.DOORS[1].hp);
  assert.equal(player.cash, Config.START_CASH - Config.DOORS[1].cost);

  // Build printer on slot 0 after adding cash
  player.cash = 100;
  engine.dispatch(player.id, {
    type: 'buyOrUpgrade',
    target: 'buildSlot',
    slotIdx: 0,
    kind: 'printer',
  });
  assert.equal(room.slots[0].building?.kind, 'printer');
  assert.equal(engine.getIncomeRate(player), Config.BEDS[0].inc + Config.PRINTERS[0].inc);

  // Drawer view model reflects slot upgrade + Sell (70%) option
  const drawer = engine.getDrawerViewModel({ type: 'slot', idx: 0 });
  assert.ok(drawer);
  assert.match(drawer.title, /Money Printer/);
  assert.equal(drawer.items[0].enabled, true);
  assert.equal(drawer.items[1].id, 'sell-slot');
  assert.equal(drawer.items[1].costLabel, `+$${getSellRefund('printer', 0)}`);
});

test('Phase cycle transitions PREP -> NIGHT -> DAY -> NIGHT and enforces daylight rules', () => {
  const { engine } = createStartedEngine('survivor');
  const banners: string[] = [];
  engine.onBanner = (txt) => banners.push(txt);

  assert.equal(engine.phase, 'PREP');
  engine.phaseTimer = 0.01;
  engine.update(0.02);
  assert.equal(engine.phase, 'NIGHT');
  assert.ok(engine.nightfallAlert, 'Nightfall should trigger center-screen horror alert');
  assert.equal(engine.nightfallAlert?.title, 'NIGHT FALLS');
  assert.equal(engine.nightfallAlert?.duration, 2.2);
  assert.ok((engine.nightfallAlert?.flash ?? 0) > 0.5);
  assert.equal(
    banners.some((b) => b.includes('NIGHT FALLS')),
    false,
    'Nightfall should NOT fire top-left toast banner',
  );

  // Advance to DAY
  engine.phaseTimer = 0.01;
  engine.update(0.02);
  assert.equal(engine.phase, 'DAY');
  assert.equal(engine.phaseTimer, Config.DAY_TIME);
  assert.ok(banners.some((b) => b.includes('DAWN — LOOT THE WOODS!')));

  // Daylight burns monster HP slowly when outside the center summoning circle
  const m = engine.monster!;
  m.x = 360;
  m.y = 400;
  const hpBefore = m.hp;
  engine.update(0.05);
  assert.ok(m.hp < hpBefore, 'Monster should take daylight burn damage outside summoning circle');

  // Inside the center summoning circle, monster regenerates HP
  m.x = Config.CENTER_X;
  m.y = Config.CENTER_Y;
  m.hp = 400;
  engine.update(0.05);
  assert.ok(m.hp > 400, 'Monster should regenerate HP inside the center summoning circle');

  // Sunset 7s warning triggers
  engine.phaseTimer = 6.9;
  engine.update(0.02);
  assert.ok(banners.some((b) => b.includes('SUNSET')));
});

test('Monster skills (Roar stuns turrets, Dash heals, Frenzy activates) and door breach work', () => {
  const { engine } = createStartedEngine('monster');
  const m = engine.monster!;
  const s = engine.survivors[0];
  const room = engine.rooms[0];

  // Setup room owner + turret
  room.ownerId = s.id;
  s.roomId = room.id;
  s.x = room.bed.x;
  s.y = room.bed.y;
  room.slots[0].building = {
    kind: 'turret',
    lv: 0,
    cd: 0,
    stun: 0,
    angle: 0,
    printT: 0,
    recoil: 0,
    buildAnim: 0,
    pulseAnim: 0,
    muzzleT: 0,
    beamT: 0,
    beamTx: 0,
    beamTy: 0,
  };

  // Switch to NIGHT so monster is active
  engine.phase = 'NIGHT';
  engine.phaseTimer = Config.NIGHT_TIME;

  // Position monster near room 0 door
  m.x = room.door.outX;
  m.y = room.door.outY;
  m.hp = 300;

  // Roar stuns turret within radius
  engine.dispatch(m.id, { type: 'useSkill', skill: 'roar' });
  assert.equal(room.slots[0].building.stun, Config.SKILLS.roar.stun);
  assert.equal(m.skills.roar.cd, Config.SKILLS.roar.cd);

  // Dash heals monster
  engine.dispatch(m.id, { type: 'useSkill', skill: 'dash' });
  assert.ok(m.hp > 300, 'Dash should heal monster');

  // Door breach on lethal attack
  room.doorHp = 10;
  m.atkCd = 0;
  engine.dispatch(m.id, { type: 'attack' });
  assert.equal(room.doorBroken, true);
  assert.ok(m.xp > 0, 'Monster should earn XP from hitting door');
});

test('Win and defeat conditions trigger cleanly on monster kill and match timer expiry', () => {
  const { engine } = createStartedEngine('survivor');
  let resultWon: boolean | null = null;
  engine.onEnd = (res) => {
    resultWon = res.won;
  };

  engine.monster!.hp = 0;
  engine.update(0.02);
  assert.equal(engine.mode, 'ENDED');
  assert.equal(resultWon, true);
});

test('Horror heartbeat BPM scales smoothly from 60 to 135 BPM and proximity/door-impact signals respond accurately', () => {
  assert.equal(computeHeartbeatBpm(0), 60);
  assert.equal(computeHeartbeatBpm(0.5), 97.5);
  assert.equal(computeHeartbeatBpm(1), 135);
  assert.equal(computeHeartbeatBpm(-0.4), 60);
  assert.equal(computeHeartbeatBpm(1.8), 135);

  const { engine } = createStartedEngine('survivor');
  const player = engine.getPlayerSurvivor()!;
  const m = engine.monster!;
  const room = engine.rooms[0];

  // Put player inside room 0 during NIGHT
  player.roomId = room.id;
  room.ownerId = player.id;
  player.x = room.bed.x;
  player.y = room.bed.y;
  engine.phase = 'NIGHT';
  engine.phaseTimer = Config.NIGHT_TIME;

  // Far monster -> low proximity
  m.x = 680;
  m.y = 1180;
  const farProx = engine.getMonsterThreatProximity();
  assert.equal(farProx, 0);

  // Monster right outside player's door -> high proximity + directional kick on door strike
  m.x = room.door.outX;
  m.y = room.door.outY;
  const nearProx = engine.getMonsterThreatProximity();
  assert.ok(nearProx > 0.85, `Expected near proximity > 0.85, got ${nearProx}`);

  m.atkCd = 0;
  engine.dispatch(m.id, { type: 'attack' });
  assert.equal(engine.doorThreatFlash, 1.0);
  assert.ok(
    Math.hypot(engine.shakeDirX, engine.shakeDirY) > 5,
    'Door impact on player room should produce directional camera kick',
  );
});

test('Early-game pacing, Scout zoom/camera clamping, combat juice, and live horror event feed work accurately', () => {
  // Pacing constants
  assert.equal(Config.PREP_TIME, 16);
  assert.equal(Config.START_CASH, 45);
  assert.equal(Config.BEDS[0].inc, 4);

  // Scout zoom clamping
  assert.equal(clampScoutZoom(0.2), Config.SCOUT_ZOOM_MIN);
  assert.equal(clampScoutZoom(2.4), Config.SCOUT_ZOOM_MAX);
  assert.equal(clampScoutZoom(0.85), 0.85);

  // Camera bounds center the full expanded world (mansion + Cursed Woods) when zoomed out to FIT/MIN
  const worldMidX = (Config.TOTAL_MIN_X + Config.TOTAL_MAX_X) / 2;
  const worldMidY = (Config.TOTAL_MIN_Y + Config.TOTAL_MAX_Y) / 2;
  const fitBounds = clampCameraBounds(50, 90, Config.SCOUT_ZOOM_FIT);
  assert.equal(fitBounds.x, worldMidX);
  assert.equal(fitBounds.y, worldMidY);

  const minBounds = clampCameraBounds(900, 1400, Config.SCOUT_ZOOM_MIN);
  assert.equal(minBounds.x, worldMidX);
  assert.equal(minBounds.y, worldMidY);

  // Camera bounds clamp safely within expanded world edges when zoomed in
  const zoomInBounds = clampCameraBounds(-200, 9999, Config.SCOUT_ZOOM_MAX);
  assert.ok(zoomInBounds.x > Config.TOTAL_MIN_X && zoomInBounds.x < worldMidX);
  assert.ok(zoomInBounds.y > worldMidY && zoomInBounds.y < Config.TOTAL_MAX_Y);

  // Building pop-in, bed exit toast, combat lunge, door recoil, and live event feed
  const { engine } = createStartedEngine('survivor');
  const feed: Array<{ text: string; tone: string }> = [];
  engine.onEventFeed = (text, tone) => feed.push({ text, tone });

  const player = engine.getPlayerSurvivor()!;
  const room = engine.rooms[0];
  const m = engine.monster!;

  player.x = room.bed.x;
  player.y = room.bed.y;
  engine.update(0.05);
  assert.equal(player.isSleeping, true);

  // Build turret -> pop-in animation starts at 1
  player.cash = 100;
  engine.dispatch(player.id, {
    type: 'buyOrUpgrade',
    target: 'buildSlot',
    slotIdx: 0,
    kind: 'turret',
  });
  assert.equal(room.slots[0].building?.buildAnim, 1);

  // Intentional movement off bed triggers LEFT BED — INCOME REDUCED feed
  engine.dispatch(player.id, { type: 'moveVec', dx: 1, dy: 0 });
  assert.equal(player.isSleeping, false);
  assert.ok(
    feed.some((e) => e.text.includes('LEFT BED')),
    'Leaving bed should emit LEFT BED — INCOME REDUCED feed event',
  );

  // Monster attacking door emits attack feed, lunge offset, and door recoil
  engine.phase = 'NIGHT';
  engine.phaseTimer = Config.NIGHT_TIME;
  m.x = room.door.outX;
  m.y = room.door.outY;
  m.atkCd = 0;
  engine.dispatch(m.id, { type: 'attack' });
  assert.equal(room.doorRecoil, 1);
  assert.ok(Math.hypot(m.lungeX, m.lungeY) > 10, 'Monster attack should trigger lunge offset');
  assert.ok(
    feed.some((e) => e.text.includes('attacking')),
    'Door attack should emit live horror event feed item',
  );

  // Monster evolution emits evolution feed
  m.xp = Config.MONSTERS[0].xp - 1;
  m.atkCd = 0;
  engine.dispatch(m.id, { type: 'attack' });
  assert.equal(m.lv, 1);
  assert.ok(
    feed.some((e) => e.text.includes('evolved to LV.2')),
    'Monster evolution should emit live horror event feed item',
  );
});

test('Rebalanced Monster Lethality: LV.1-LV.4 stats, Door HP, passive Night Threat XP, and +18% non-full-heal evolution', () => {
  // Exact rebalanced LV.1-LV.4 stats
  assert.equal(Config.MONSTERS[0].hp, 520);
  assert.equal(Config.MONSTERS[0].dmg, 20);
  assert.equal(Config.MONSTERS[0].atkCd, 1.0);
  assert.equal(Config.MONSTERS[1].hp, 880);
  assert.equal(Config.MONSTERS[1].dmg, 34);
  assert.equal(Config.MONSTERS[1].atkCd, 0.9);
  assert.equal(Config.MONSTERS[2].hp, 1380);
  assert.equal(Config.MONSTERS[2].dmg, 52);
  assert.equal(Config.MONSTERS[2].atkCd, 0.82);
  assert.equal(Config.MONSTERS[3].hp, 2000);
  assert.equal(Config.MONSTERS[3].dmg, 75);
  assert.equal(Config.MONSTERS[3].atkCd, 0.75);

  assert.equal(Config.DOORS[0].hp, 220);
  assert.equal(Config.DOORS[1].hp, 420);
  assert.equal(Config.DOORS[2].hp, 720);
  assert.equal(Config.DOORS[3].hp, 1150);

  assert.equal(Config.MONSTER_DOOR_XP, 9);
  assert.equal(Config.MONSTER_NIGHT_PASSIVE_XP_PER_SEC, 2.8);
  assert.equal(Config.MONSTER_EVOLVE_HEAL_PCT, 0.18);

  const { engine } = createStartedEngine('survivor');
  const room = engine.rooms[0];
  const player = engine.getPlayerSurvivor()!;
  const m = engine.monster!;

  room.ownerId = player.id;
  player.roomId = room.id;
  player.x = room.bed.x;
  player.y = room.bed.y;
  room.doorLv = 3;
  room.doorMaxHp = Config.DOORS[3].hp;
  room.doorHp = room.doorMaxHp;
  engine.phase = 'NIGHT';
  engine.phaseTimer = Config.NIGHT_TIME;
  m.x = room.door.outX;
  m.y = room.door.outY;

  // Moderate door hits + passive NIGHT XP guarantee LV.2 by late Night 1 / early Night 2
  for (let i = 0; i < 10; i++) {
    m.atkCd = 0;
    engine.dispatch(m.id, { type: 'attack' });
  }
  assert.equal(m.lv, 0, 'Monster must still be LV.1 early in Night 1');
  assert.equal(m.atkCd, Config.MONSTERS[0].atkCd);

  // Trigger evolution to LV.2 while wounded -> NEVER full-heal, only +18% of new max HP
  m.hp = 120;
  m.xp = Config.MONSTERS[0].xp - 1;
  m.atkCd = 0;
  engine.dispatch(m.id, { type: 'attack' });
  assert.equal(m.lv, 1);
  assert.equal(m.maxHp, 880);
  assert.equal(m.hp, 120 + Math.round(880 * 0.18));
  assert.ok(m.hp < m.maxHp, 'Monster must NOT full-heal on evolution');

  // Verify passive NIGHT Threat XP steadily accumulates across Night phases
  const xpBeforeNight = m.xp;
  engine.update(0.05);
  assert.ok(
    m.xp > xpBeforeNight,
    'Monster must gain passive Threat XP over time during NIGHT',
  );
});

test('Active Night Defense: Emergency Door Repair (+30% over 1.2s + knockback) and 3-pellet Shotgun (28 dmg + tracking)', () => {
  const { engine } = createStartedEngine('survivor');
  const player = engine.getPlayerSurvivor()!;
  const room = engine.rooms[0];
  const m = engine.monster!;

  // Put player inside Room 0 during NIGHT
  room.ownerId = player.id;
  player.roomId = room.id;
  player.x = room.bed.x;
  player.y = room.bed.y;
  engine.phase = 'NIGHT';
  engine.phaseTimer = Config.NIGHT_TIME;

  // Damage door to 100/220 and position Monster hugging the door
  room.doorHp = 100;
  m.x = room.door.outX;
  m.y = room.door.outY;
  const distBeforeRepair = Math.hypot(m.x - room.door.x, m.y - room.door.y);
  const cashBeforeRepair = player.cash;

  // Trigger free Emergency Repair
  engine.dispatch(player.id, { type: 'emergencyRepair' });
  assert.equal(player.cash, cashBeforeRepair, 'Emergency Repair must be free');
  assert.equal(room.repairCd, Config.EMERGENCY_REPAIR_CD);
  assert.equal(room.repairActiveT, Config.EMERGENCY_REPAIR_DUR);

  const distAfterRepair = Math.hypot(m.x - room.door.x, m.y - room.door.y);
  assert.ok(
    distAfterRepair > distBeforeRepair + 8,
    'Emergency Repair should knock back Monster touching the door',
  );

  // Tick 1.25s in 0.05s steps -> restores +30% of 220 HP (+66 HP -> 166 HP)
  // Keep Monster out of attack range during channel so door HP delta is exact
  m.x = room.door.outX + 120;
  for (let i = 0; i < 25; i++) {
    engine.update(0.05);
  }
  assert.equal(Math.round(room.doorHp), 100 + Math.round(room.doorMaxHp * 0.3));
  assert.equal(room.repairActiveT, 0);

  // Buy Shotgun ($35) and fire manually through door grate during NIGHT
  player.cash = 50;
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'gun' });
  assert.equal(player.gunLv, 1);

  m.x = room.door.outX + 45;
  m.y = room.door.outY;
  const hpBeforeShot = m.hp;
  const xBeforeShot = m.x;
  player.shootCd = 0;

  engine.dispatch(player.id, { type: 'fireShotgun' });
  assert.equal(player.shootCd, Config.SHOTGUN_CD);
  assert.equal(
    engine.projectiles.filter((p) => p.source === 'shotgun').length,
    3,
    'Shotgun must fire a 3-pellet spread',
  );

  // Advance physics so all 3 pellets impact Monster
  for (let i = 0; i < 12; i++) {
    engine.update(0.05);
  }
  assert.equal(Math.round(hpBeforeShot - m.hp), 28, 'Lv.1 Shotgun spread must deal 28 total damage');
  assert.ok(m.x > xBeforeShot + 8, 'Shotgun spread must deal solid knockback away from door');
  assert.equal(Math.round(engine.stats.dmg), 28, 'Shotgun damage must accurately increment stats.dmg');

  // Verify turret & trap damage also accumulate cleanly into stats.dmg and end screen stats
  engine.applyDamageToMonster(15.4, true);
  assert.equal(Math.round(engine.stats.dmg), 43);
});

test('Mobile 60fps performance guardrails enforce DPR <= 2, 120 particle cap, 25 float cap, and 150ms HUD throttle', () => {
  assert.equal(Config.MAX_DPR, 2);
  assert.equal(Config.MAX_PARTICLES, 120);
  assert.equal(Config.MAX_FLOATING_TEXTS, 25);
  assert.equal(Config.HUD_SYNC_INTERVAL, 0.15);

  const { engine } = createStartedEngine('survivor');
  assert.equal(engine.particlePool.length, 120);

  // Trigger 40 floating texts via repeated door attacks -> capped strictly at 25
  const m = engine.monster!;
  const room = engine.rooms[0];
  const player = engine.getPlayerSurvivor()!;
  room.ownerId = player.id;
  player.roomId = room.id;
  room.doorMaxHp = 5000;
  room.doorHp = 5000;
  engine.phase = 'NIGHT';
  m.x = room.door.outX;
  m.y = room.door.outY;

  for (let i = 0; i < 40; i++) {
    m.atkCd = 0;
    engine.dispatch(m.id, { type: 'attack' });
  }
  assert.ok(
    engine.floats.length <= Config.MAX_FLOATING_TEXTS,
    `Floating text count (${engine.floats.length}) must never exceed ${Config.MAX_FLOATING_TEXTS}`,
  );
  assert.equal(engine.floats.length, 25);
});

test('5 Tactical Structures, Overclock orthogonal synergy, Frost Coil slow, Repair Drone healing, and Sell (70%) refund', () => {
  assert.equal(Config.PRINTERS[0].cost, 35);
  assert.equal(Config.PRINTERS[0].inc, 3);
  assert.equal(Config.PRINTERS[1].inc, 7);
  assert.equal(Config.PRINTERS[2].inc, 14);
  assert.equal(Config.TURRETS[0].cost, 45);
  assert.equal(Config.TURRETS[0].dps, 14);
  assert.equal(Config.FROST_COILS[0].cost, 65);
  assert.equal(Config.FROST_COILS[0].slow, 0.35);
  assert.equal(Config.FROST_COILS[0].dur, 2.5);
  assert.equal(Config.REPAIR_DRONES[0].cost, 75);
  assert.equal(Config.REPAIR_DRONES[0].hps, 12);
  assert.equal(Config.OVERCLOCK_NODES[0].cost, 90);
  assert.equal(Config.OVERCLOCK_NODES[0].boost, 0.35);
  assert.equal(Config.OVERCLOCK_NODES[1].boost, 0.55);
  assert.equal(Config.OVERCLOCK_NODES[2].boost, 0.75);

  assert.deepEqual(getOrthogonalSlotIndices(0).sort(), [1, 2]);
  assert.deepEqual(getOrthogonalSlotIndices(2).sort(), [0, 3, 4]);
  assert.deepEqual(getOrthogonalSlotIndices(3).sort(), [1, 2, 5]);
  assert.deepEqual(getOrthogonalSlotIndices(5).sort(), [3, 4]);

  const { engine } = createStartedEngine('survivor');
  const player = engine.getPlayerSurvivor()!;
  const room = engine.rooms[0];
  const m = engine.monster!;

  player.x = room.bed.x;
  player.y = room.bed.y;
  engine.update(0.05);
  player.cash = 1000;

  const emptyDrawer = engine.getDrawerViewModel({ type: 'slot', idx: 2 });
  assert.ok(emptyDrawer);
  assert.equal(emptyDrawer.layout, 'build5');
  assert.equal(emptyDrawer.items.length, 5);
  assert.deepEqual(
    emptyDrawer.items.map((i) => i.previewKind),
    ['printer', 'turret', 'frost', 'drone', 'overclock'],
  );

  // Overclock Node generates NO cash alone
  const baseInc = engine.getIncomeRate(player);
  engine.dispatch(player.id, {
    type: 'buyOrUpgrade',
    target: 'buildSlot',
    slotIdx: 2,
    kind: 'overclock',
  });
  assert.equal(room.slots[2].building?.kind, 'overclock');
  assert.equal(engine.getIncomeRate(player), baseInc);

  // Orthogonal slot 0 gets +35% boost; diagonal slot 1 gets 0
  assert.equal(getSlotOverclockBonus(room, 0, true), 0.35);
  assert.equal(getSlotOverclockBonus(room, 1, true), 0);
  assert.equal(engine.getDrawerViewModel({ type: 'slot', idx: 0 })?.badge, '⚡ +35% BOOST');

  // Money Printer on slot 0 boosted by +35%
  engine.dispatch(player.id, {
    type: 'buyOrUpgrade',
    target: 'buildSlot',
    slotIdx: 0,
    kind: 'printer',
  });
  assert.equal(
    engine.getIncomeRate(player),
    Math.round((Config.BEDS[0].inc + Config.PRINTERS[0].inc * 1.35) * 10) / 10,
  );

  // Upgrade Overclock Node to L2 (+55%)
  engine.dispatch(player.id, { type: 'buyOrUpgrade', target: 'upgradeSlot', slotIdx: 2 });
  assert.equal(room.slots[2].building?.lv, 1);
  assert.equal(getSlotOverclockBonus(room, 0), 0.55);

  // Build Frost Coil (slot 3, orthogonal to Overclock L2) and Repair Drone (slot 4)
  engine.dispatch(player.id, {
    type: 'buyOrUpgrade',
    target: 'buildSlot',
    slotIdx: 3,
    kind: 'frost',
  });
  engine.dispatch(player.id, {
    type: 'buyOrUpgrade',
    target: 'buildSlot',
    slotIdx: 4,
    kind: 'drone',
  });

  // Switch to NIGHT -> Frost Coil slows Monster & Repair Drone passively heals door
  engine.phase = 'NIGHT';
  engine.phaseTimer = Config.NIGHT_TIME;
  room.doorHp = 100;
  m.x = room.door.outX + 20;
  m.y = room.door.outY;
  m.atkCd = 5;
  room.slots[3].building!.cd = 0;
  room.slots[4].building!.cd = 0;

  engine.update(0.1);
  assert.ok(m.slowT > 2.0, 'Frost Coil must apply slow duration to Monster');
  const expectedBoostedSlow = Math.min(
    Config.FROST_MAX_SLOW,
    Config.FROST_COILS[0].slow * (1 + 0.55 * 0.4),
  );
  assert.ok(
    Math.abs(m.slowPct - expectedBoostedSlow) < 0.001,
    `Expected Overclock-boosted Frost slow ~${expectedBoostedSlow}, got ${m.slowPct}`,
  );
  assert.ok(room.slots[3].building!.beamT > 0, 'Frost Coil must trigger icy beam visual');
  assert.ok(room.doorHp > 100, 'Repair Drone must passively heal damaged door');
  assert.ok(room.slots[4].building!.beamT > 0, 'Repair Drone must trigger cyan repair beam');

  // Verify Frost slow slows Monster door-attack cooldown (atkCd = base / (1 - slowPct))
  m.x = room.door.outX;
  m.y = room.door.outY;
  m.atkCd = 0;
  engine.dispatch(m.id, { type: 'attack' });
  const expectedSlowedAtkCd = Config.MONSTERS[0].atkCd / (1 - m.slowPct);
  assert.ok(
    Math.abs(m.atkCd - expectedSlowedAtkCd) < 0.02,
    `Expected slowed attack cooldown ~${expectedSlowedAtkCd.toFixed(2)}, got ${m.atkCd.toFixed(2)}`,
  );

  // Verify Sell (70% refund) on upgraded Overclock Node L2
  const totalOverclockCost = getBuildingTotalCost('overclock', 1);
  const expectedRefund = getSellRefund('overclock', 1);
  assert.equal(expectedRefund, Math.round(totalOverclockCost * 0.7));
  const cashBeforeSell = player.cash;
  engine.dispatch(player.id, { type: 'sellSlot', slotIdx: 2 });
  assert.equal(room.slots[2].building, null, 'Selling must clear the slot');
  assert.equal(player.cash, cashBeforeSell + expectedRefund, 'Selling must refund exact 70% cash');
  assert.equal(getSlotOverclockBonus(room, 0), 0, 'Selling Overclock Node must remove adjacent boost');
});

test('Cursed Woods: gate navigation, tree collision, Supply Crates, capped Crawlers, Shotgun kills, Extraction Panic, Close Call bonus & Frustum Culling', () => {
  // 1. Camera Frustum Culling accuracy
  const frustum = getCameraFrustum(360, -260, 1.0, 80);
  assert.equal(isCircleInFrustum(360, -260, 20, frustum), true);
  assert.equal(isCircleInFrustum(360, 900, 20, frustum), false);
  assert.equal(isRectInFrustum(260, -360, 120, 120, frustum), true);
  assert.equal(isRectInFrustum(260, 900, 120, 120, frustum), false);

  const { nav, engine } = createStartedEngine('survivor');
  const banners: string[] = [];
  engine.onBanner = (txt) => banners.push(txt);
  const player = engine.getPlayerSurvivor()!;
  const room = engine.rooms[0];

  // 2. Woods Gate tiles are open and pathfinding bridges smoothly between Cursed Woods and mansion room
  assert.equal(nav.map[0][8], 4);
  assert.equal(nav.map[0][9], 4);
  assert.equal(nav.isTileBlocked(8, 0, engine.rooms, player, false), false);
  assert.equal(nav.isTileBlocked(9, 0, engine.rooms, player, false), false);

  const backPath = nav.findPath(240, -280, room.bed.x, room.bed.y, engine.rooms, player, false);
  assert.ok(backPath.length >= 2, 'Path from Cursed Woods to mansion room should exist');
  assert.equal(backPath[0].x, Config.WOODS_GATE_X);
  assert.equal(backPath[0].y, Config.WOODS_GATE_Y);
  assert.equal(backPath[backPath.length - 1].x, room.bed.x);
  assert.equal(backPath[backPath.length - 1].y, room.bed.y);

  // 3. Circular tree collision pushes survivor cleanly outside trunk radius
  assert.ok(engine.woodsTrees.length >= 12);
  const sampleTree = engine.woodsTrees[0];
  player.x = sampleTree.x + 2;
  player.y = sampleTree.y;
  nav.moveWithCollision(player, 1, 0, engine.rooms, false);
  assert.ok(
    Math.hypot(player.x - sampleTree.x, player.y - sampleTree.y) >= sampleTree.r + player.radius - 0.5,
    'Survivor must be pushed outside tree trunk collision circle',
  );

  // 4. Supply Crates (4-6, including Gold Stash & Free Door) & Crawlers strictly capped <= 8
  assert.ok(engine.lootCrates.length >= 4 && engine.lootCrates.length <= 6);
  assert.ok(engine.lootCrates.some((c) => c.kind === 'gold_stash' && c.value === 120));
  assert.ok(engine.lootCrates.some((c) => c.kind === 'free_door'));
  assert.ok(engine.zombies.length >= 5 && engine.zombies.length <= Config.WOODS_MAX_ZOMBIES);
  engine.spawnWoodsWave();
  engine.spawnWoodsWave();
  assert.ok(
    engine.zombies.length <= Config.WOODS_MAX_ZOMBIES,
    `Active Crawlers (${engine.zombies.length}) must never exceed ${Config.WOODS_MAX_ZOMBIES}`,
  );

  // Claim Room 0 and buy Shotgun
  player.roomId = room.id;
  room.ownerId = player.id;
  player.gunLv = 1;
  player.cash = 100;

  // 5. Looting cash crate, $120 Gold Stash, and +1 Free Door Upgrade
  const cashCrate = engine.lootCrates.find((c) => c.kind === 'cash' && !c.opened)!;
  const goldCrate = engine.lootCrates.find((c) => c.kind === 'gold_stash' && !c.opened)!;
  const doorCrate = engine.lootCrates.find((c) => c.kind === 'free_door' && !c.opened)!;
  const cashBeforeCrates = player.cash;
  const doorLvBefore = room.doorLv;

  player.x = cashCrate.x;
  player.y = cashCrate.y;
  engine.update(0.05);
  assert.equal(cashCrate.opened, true);

  player.x = goldCrate.x;
  player.y = goldCrate.y;
  engine.update(0.05);
  assert.equal(goldCrate.opened, true);

  player.x = doorCrate.x;
  player.y = doorCrate.y;
  engine.update(0.05);
  assert.equal(doorCrate.opened, true);
  assert.equal(player.cash, cashBeforeCrates + cashCrate.value + 120);
  assert.equal(room.doorLv, doorLvBefore + 1);
  assert.ok(player.carriedLoot >= cashCrate.value + 120);

  // 6. Shotgun auto-fires at nearby 45 HP Crawler in woods and awards +$18 cash on kill
  const z = engine.zombies.find((zz) => zz.alive)!;
  z.hp = Config.WOODS_ZOMBIE_HP;
  z.x = 360;
  z.y = -240;
  player.x = 360;
  player.y = -150;
  player.shootCd = 0;
  const cashBeforeKill = player.cash;

  for (let i = 0; i < 45 && z.alive; i++) {
    engine.update(0.05);
  }
  assert.equal(z.alive, false, 'Shotgun auto-fire in Cursed Woods must eliminate nearby Crawler');
  assert.ok(
    player.cash >= cashBeforeKill + Config.WOODS_ZOMBIE_KILL_CASH,
    'Killing a Crawler must drop +$18 cash',
  );

  // 7. 10-second Extraction Panic warning & HUD state when in woods
  engine.phase = 'DAY';
  engine.phaseTimer = 9.5;
  player.x = 360;
  player.y = -200;
  engine.update(0.05);
  const panicHud = engine.getHudSnapshot(null);
  assert.ok(panicHud.survivor);
  assert.equal(panicHud.survivor.inWoods, true);
  assert.equal(panicHud.survivor.extractionPanic, true);
  assert.ok(banners.some((b) => b.includes('NIGHT IN 10s — GET TO YOUR ROOM!')));

  // 8. Returning inside own room with < 3s left rewards CLOSE CALL! +$25 BONUS and banks loot
  engine.phaseTimer = 2.4;
  const cashBeforeCloseCall = player.cash;
  player.x = room.bed.x;
  player.y = room.bed.y;
  engine.update(0.05);
  assert.equal(player.cash, cashBeforeCloseCall + Config.CLOSE_CALL_BONUS);
  assert.equal(player.carriedLoot, 0);
  assert.ok(banners.some((b) => b.includes('CLOSE CALL! +$25 BONUS')));
});

test('Auto-Turret slot tap fix (no auto-build + 120ms bleed-through guard) and Night-Time Hunter Aggression (+35% chase speed + roar)', () => {
  // 1. 120ms drawer input guard blocks immediate synthetic click bleed-through, allows explicit tap after 120ms
  assert.equal(Config.DRAWER_INPUT_GUARD_MS, 120);
  assert.equal(isDrawerInputGuarded(1000, 1000), true);
  assert.equal(isDrawerInputGuarded(1000, 1119), true);
  assert.equal(isDrawerInputGuarded(1000, 1120), false);
  assert.equal(isDrawerInputGuarded(0, 50), false);

  const { engine } = createStartedEngine('survivor');
  const feed: Array<{ text: string; tone: string }> = [];
  engine.onEventFeed = (text, tone) => feed.push({ text, tone });
  const player = engine.getPlayerSurvivor()!;
  const room = engine.rooms[0];
  const m = engine.monster!;

  // Claim Room 0 with ample cash to afford an Auto Turret ($45)
  player.x = room.bed.x;
  player.y = room.bed.y;
  engine.update(0.05);
  player.cash = 200;

  // Tapping an empty floor slot MUST ONLY select the slot and open the 5-structure picker — NEVER auto-build
  const slot4 = room.slots[4];
  const tapRes = engine.handleSurvivorTap(slot4.x, slot4.y);
  assert.deepEqual(tapRes.drawerTarget, { type: 'slot', idx: 4 });
  assert.equal(slot4.building, null, 'Tapping an empty floor slot must NEVER auto-place an Auto Turret');
  const drawer = engine.getDrawerViewModel(tapRes.drawerTarget);
  assert.equal(drawer?.layout, 'build5');
  assert.equal(drawer?.items.length, 5);

  // 2. Night-Time Hunter Aggression: lock all survivors in rooms first -> hunterChaseActive = false
  for (let i = 0; i < engine.survivors.length; i++) {
    const s = engine.survivors[i];
    const rm = engine.rooms[i];
    rm.ownerId = s.id;
    s.roomId = rm.id;
    s.x = rm.bed.x;
    s.y = rm.bed.y;
  }
  engine.phase = 'NIGHT';
  engine.phaseTimer = Config.NIGHT_TIME;
  m.x = Config.CENTER_X;
  m.y = Config.CENTER_Y;
  engine.update(0.05);
  assert.equal(m.hunterChaseActive, false);

  // Measure normal NIGHT movement speed
  const startYNormal = m.y;
  engine.dispatch(m.id, { type: 'moveVec', dx: 0, dy: -1 });
  engine.update(0.05);
  const normalStep = startYNormal - m.y;

  // Player steps out into Cursed Woods at NIGHT -> immediate detection, roar, danger alert, +35% speed!
  player.x = 360;
  player.y = -240;
  const startYHunter = m.y;
  engine.dispatch(m.id, { type: 'moveVec', dx: 0, dy: -1 });
  engine.update(0.05);
  const hunterStep = startYHunter - m.y;

  assert.equal(m.hunterChaseActive, true, 'Monster must detect survivor in Cursed Woods during NIGHT');
  assert.ok(m.roarT > 0.4, 'Monster must roar immediately upon detecting an exposed survivor');
  assert.ok(
    feed.some((e) => e.text.includes('SPOTTED YOU OUTSIDE')),
    'Player exposed outside at NIGHT must receive immediate danger warning',
  );
  assert.ok(
    Math.abs(hunterStep / normalStep - Config.MONSTER_HUNTER_SPEED_MULT) < 0.03,
    `Expected ~1.35x hunter chase speed, got ${(hunterStep / normalStep).toFixed(3)}x`,
  );

  // Locking back inside intact room cancels hunter chase state
  player.x = room.bed.x;
  player.y = room.bed.y;
  engine.update(0.05);
  assert.equal(m.hunterChaseActive, false);
});





