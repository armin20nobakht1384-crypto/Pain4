import test from 'node:test';
import assert from 'node:assert/strict';
import { NullAudio } from './audio';
import { BotController, NoopController, shouldRetargetDoor } from './bots';
import { GameEngine } from './engine';
import { GridNav } from './nav';
import type { GameCommand } from './types';

test('BotController is strictly decoupled and drives bots solely via dispatch commands', () => {
  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  const bots = new BotController(nav);

  const roster = GameEngine.buildRoster('survivor');
  engine.startMatch('survivor', roster);

  const recorded: Array<{ actorId: string; cmd: GameCommand }> = [];
  bots.update(0.05, engine, (actorId, cmd) => {
    recorded.push({ actorId, cmd });
    engine.dispatch(actorId, cmd);
  });

  // All 3 non-player survivors should have dispatched walkToRoom commands to claim rooms
  const claimCmds = recorded.filter((r) => r.cmd.type === 'walkToRoom');
  assert.equal(claimCmds.length, 3);
  assert.ok(
    claimCmds.every((r) => r.actorId !== engine.getPlayerSurvivor()!.id),
    'BotController must never dispatch commands for the human player',
  );
});

test('Engine functions cleanly when BotController is swapped for NoopController (multiplayer readiness)', () => {
  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  const noop = new NoopController();

  const roster = GameEngine.buildRoster('survivor');
  engine.startMatch('survivor', roster);

  const botStartX = engine.survivors[1].x;
  for (let i = 0; i < 20; i++) {
    noop.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));
    engine.update(0.05);
  }

  // Engine still advances timers and physics without bots touching anything
  assert.ok(engine.matchTimer < 210);
  assert.equal(engine.survivors[1].x, botStartX);
});

test('Monster bot retreats to summoning circle at low HP and activates dash heal', () => {
  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  const bots = new BotController(nav);

  const roster = GameEngine.buildRoster('survivor');
  engine.startMatch('survivor', roster);
  engine.phase = 'NIGHT';

  const m = engine.monster!;
  m.x = 280;
  m.y = 360;
  m.hp = Math.floor(m.maxHp * 0.25);

  const commands: GameCommand[] = [];
  bots.update(0.05, engine, (actorId, cmd) => {
    if (actorId === m.id) commands.push(cmd);
    engine.dispatch(actorId, cmd);
  });

  assert.ok(
    commands.some((c) => c.type === 'useSkill' && c.skill === 'dash'),
    'Low-HP monster bot should dispatch dash heal skill',
  );
  assert.ok(
    commands.some((c) => c.type === 'moveVec'),
    'Low-HP monster bot should pathfind back toward center summoning circle',
  );
});

test('Monster bot hisses, retreats briefly, and retargets fortified door after losing >34% max HP', () => {
  assert.equal(shouldRetargetDoor(520, 360, 520), false); // 30.8% loss
  assert.equal(shouldRetargetDoor(520, 335, 520), true); // 35.6% loss

  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  // Deterministic RNG < 0.72 so smart retargeting triggers reliably in test
  const bots = new BotController(nav, () => 0.1);

  const roster = GameEngine.buildRoster('survivor');
  engine.startMatch('survivor', roster);
  engine.phase = 'NIGHT';

  // Lock all 4 survivors safely inside their rooms so Night Hunter Aggression doesn't override door targeting
  for (let i = 0; i < engine.survivors.length; i++) {
    const s = engine.survivors[i];
    const rm = engine.rooms[i];
    rm.ownerId = s.id;
    s.roomId = rm.id;
    s.x = rm.bed.x;
    s.y = rm.bed.y;
    rm.doorLv = 2; // Fortified L3 Steel Door
    rm.doorMaxHp = 720;
    rm.doorHp = 720;
  }

  // Position Monster right outside Room 0 so it engages Room 0 first
  const m = engine.monster!;
  m.x = engine.rooms[0].door.outX;
  m.y = engine.rooms[0].door.outY;
  bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));

  // Deal >34% max HP damage (520 -> 320 = 38.5% loss) while engaging fortified Room 0
  m.hp = 320;

  const commands: GameCommand[] = [];
  // Advance past slow think interval (0.45s)
  bots.update(0.5, engine, (actorId, cmd) => {
    if (actorId === m.id) commands.push(cmd);
    engine.dispatch(actorId, cmd);
  });

  assert.ok(
    commands.some((c) => c.type === 'hiss'),
    'Monster bot should dispatch hiss command when taking >34% max HP damage on a fortified door',
  );
});

test('Monster bot hunts exposed survivors map-wide in Cursed Woods at NIGHT and commits to breaking weak L1/L2 doors', () => {
  const nav = new GridNav();
  const engine = new GameEngine(new NullAudio(), nav);
  const bots = new BotController(nav, () => 0.1);

  const roster = GameEngine.buildRoster('survivor');
  engine.startMatch('survivor', roster);
  engine.phase = 'NIGHT';

  // Lock bots in rooms, leave player roaming deep inside Cursed Woods (>900px away from center)
  for (let i = 1; i < engine.survivors.length; i++) {
    const s = engine.survivors[i];
    const rm = engine.rooms[i];
    rm.ownerId = s.id;
    s.roomId = rm.id;
    s.x = rm.bed.x;
    s.y = rm.bed.y;
  }
  const player = engine.getPlayerSurvivor()!;
  player.roomId = 0;
  engine.rooms[0].ownerId = player.id;
  player.x = 360;
  player.y = -320;

  const m = engine.monster!;
  m.x = 360;
  m.y = 640;

  const huntCmds: GameCommand[] = [];
  bots.update(0.05, engine, (actorId, cmd) => {
    if (actorId === m.id) huntCmds.push(cmd);
    engine.dispatch(actorId, cmd);
  });

  const moveCmd = huntCmds.find((c) => c.type === 'moveVec');
  assert.ok(moveCmd && moveCmd.type === 'moveVec', 'Monster bot must relentlessly pursue exposed woods survivor');
  assert.ok(moveCmd.dy < -0.5, 'Monster bot must head north toward Woods Gate to hunt survivor in Cursed Woods');

  // Now lock player safely inside weak L1 Room 0 (<65% door HP) -> Monster commits to breaking door instead of hissing away
  player.x = engine.rooms[0].bed.x;
  player.y = engine.rooms[0].bed.y;
  engine.rooms[0].doorLv = 0;
  engine.rooms[0].doorMaxHp = 220;
  engine.rooms[0].doorHp = 90;
  m.x = engine.rooms[0].door.outX;
  m.y = engine.rooms[0].door.outY;
  bots.reset();
  bots.update(0.05, engine, (id, cmd) => engine.dispatch(id, cmd));

  m.hp = 310; // >34% max HP loss, but weak door is nearly broken!
  const commitCmds: GameCommand[] = [];
  bots.update(0.5, engine, (actorId, cmd) => {
    if (actorId === m.id) commitCmds.push(cmd);
    engine.dispatch(actorId, cmd);
  });
  assert.equal(
    commitCmds.some((c) => c.type === 'hiss'),
    false,
    'Monster bot must commit to breaking a nearly broken weak L1/L2 door instead of retreating',
  );
});


