import type { MatchEndResult, Role } from '../game/types';

export type AvatarId =
  | 'plague-mask'
  | 'lantern-scout'
  | 'cursed-skull'
  | 'night-stalker'
  | 'iron-warden'
  | 'blood-hood';

export const VALID_AVATAR_IDS: readonly AvatarId[] = [
  'plague-mask',
  'lantern-scout',
  'cursed-skull',
  'night-stalker',
  'iron-warden',
  'blood-hood',
] as const;

export interface LifetimeStats {
  matchesPlayed: number;
  wins: number;
  nightsSurvived: number;
  zombiesKilled: number;
  totalDamageDealt: number;
  bestSurvivalTime: number;
}

export interface PlayerProfile {
  version: 1;
  callsign: string;
  avatarId: AvatarId;
  xp: number;
  level: number;
  stats: LifetimeStats;
  updatedAt: number;
}

export interface XpBreakdownItem {
  id: 'nights' | 'damage' | 'zombies' | 'victory';
  label: string;
  detail: string;
  xp: number;
  accent?: 'crimson' | 'gold' | 'bone';
}

export interface MatchXpSummary {
  items: XpBreakdownItem[];
  totalXp: number;
  beforeLevel: number;
  beforeXp: number;
  beforeXpRequired: number;
  beforeRankTitle: string;
  afterLevel: number;
  afterXp: number;
  afterXpRequired: number;
  afterRankTitle: string;
  leveledUp: boolean;
  levelsGained: number;
  rankUnlocked: boolean;
}

export interface IAccountStorageAdapter {
  load(): string | null;
  save(serialized: string): void;
  clear(): void;
}

export const ACCOUNT_STORAGE_KEY = 'yna_survivor_account_v1';
export const SAVE_CODE_PREFIX = 'YNA1:';

export class LocalStorageAccountAdapter implements IAccountStorageAdapter {
  private readonly storageKey: string;

  constructor(storageKey: string = ACCOUNT_STORAGE_KEY) {
    this.storageKey = storageKey;
  }

  load(): string | null {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return null;
      return window.localStorage.getItem(this.storageKey);
    } catch {
      return null;
    }
  }

  save(serialized: string): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.setItem(this.storageKey, serialized);
    } catch {
      // Ignore quota / private mode failures without disrupting gameplay
    }
  }

  clear(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.removeItem(this.storageKey);
    } catch {
      // Ignore storage failures
    }
  }
}

export class MemoryAccountAdapter implements IAccountStorageAdapter {
  private value: string | null = null;

  load(): string | null {
    return this.value;
  }

  save(serialized: string): void {
    this.value = serialized;
  }

  clear(): void {
    this.value = null;
  }
}

export interface RankTier {
  minLevel: number;
  title: string;
}

export const RANK_TIERS: readonly RankTier[] = [
  { minLevel: 15, title: 'APEX SURVIVOR' },
  { minLevel: 10, title: 'CURSE BREAKER' },
  { minLevel: 6, title: 'GRAVE KEEPER' },
  { minLevel: 3, title: 'NIGHT WATCH' },
  { minLevel: 1, title: 'FRESH MEAT' },
] as const;

/**
 * Smooth exponential progression curve: round(100 * level^1.35) XP per level.
 */
export function getXpForNextLevel(level: number): number {
  const safeLv = Math.max(1, Math.floor(level));
  return Math.round(100 * Math.pow(safeLv, 1.35));
}

export function getRankTitle(level: number): string {
  const safeLv = Math.max(1, Math.floor(level));
  for (const tier of RANK_TIERS) {
    if (safeLv >= tier.minLevel) return tier.title;
  }
  return 'FRESH MEAT';
}

export function formatRankLabel(level: number): string {
  return `LV.${Math.max(1, Math.floor(level))} ${getRankTitle(level)}`;
}

export function sanitizeCallsign(raw: string, fallback?: string): string {
  const cleaned = raw
    .replace(/[^\w\s\-'.]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  if (cleaned.length >= 2) return cleaned;
  return fallback ?? generateDefaultCallsign();
}

export function generateDefaultCallsign(): string {
  const digits = Math.floor(1000 + Math.random() * 9000);
  return `Survivor_${digits}`;
}

export function createDefaultProfile(now: number = Date.now()): PlayerProfile {
  return {
    version: 1,
    callsign: generateDefaultCallsign(),
    avatarId: 'plague-mask',
    xp: 0,
    level: 1,
    stats: {
      matchesPlayed: 0,
      wins: 0,
      nightsSurvived: 0,
      zombiesKilled: 0,
      totalDamageDealt: 0,
      bestSurvivalTime: 0,
    },
    updatedAt: now,
  };
}

function clampNonNegInt(value: unknown, max = 1_000_000_000): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.floor(value)));
}

function normalizeLevelAndXp(levelInput: number, xpInput: number): { level: number; xp: number } {
  let level = Math.max(1, Math.min(999, Math.floor(levelInput)));
  let xp = Math.max(0, Math.floor(xpInput));
  let guard = 0;
  while (xp >= getXpForNextLevel(level) && level < 999 && guard < 1000) {
    xp -= getXpForNextLevel(level);
    level += 1;
    guard += 1;
  }
  return { level, xp };
}

export function validateAndNormalizeProfile(raw: unknown): PlayerProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (obj.version !== undefined && obj.version !== 1) return null;

  const avatarId: AvatarId =
    typeof obj.avatarId === 'string' &&
    (VALID_AVATAR_IDS as readonly string[]).includes(obj.avatarId)
      ? (obj.avatarId as AvatarId)
      : 'plague-mask';

  const rawCallsign = typeof obj.callsign === 'string' ? obj.callsign : '';
  const callsign = sanitizeCallsign(rawCallsign);

  const rawLevel =
    typeof obj.level === 'number' && Number.isFinite(obj.level) ? obj.level : 1;
  const rawXp = typeof obj.xp === 'number' && Number.isFinite(obj.xp) ? obj.xp : 0;
  const { level, xp } = normalizeLevelAndXp(rawLevel, rawXp);

  const s = (obj.stats && typeof obj.stats === 'object'
    ? obj.stats
    : {}) as Record<string, unknown>;

  const stats: LifetimeStats = {
    matchesPlayed: clampNonNegInt(s.matchesPlayed),
    wins: clampNonNegInt(s.wins),
    nightsSurvived: clampNonNegInt(s.nightsSurvived),
    zombiesKilled: clampNonNegInt(s.zombiesKilled),
    totalDamageDealt: clampNonNegInt(s.totalDamageDealt),
    bestSurvivalTime: clampNonNegInt(s.bestSurvivalTime),
  };

  if (stats.wins > stats.matchesPlayed) {
    stats.matchesPlayed = stats.wins;
  }

  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) && obj.updatedAt > 0
      ? Math.floor(obj.updatedAt)
      : Date.now();

  return {
    version: 1,
    callsign,
    avatarId,
    xp,
    level,
    stats,
    updatedAt,
  };
}

function toBase64Utf8(text: string): string {
  if (typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }
  return Buffer.from(text, 'utf-8').toString('base64');
}

function fromBase64Utf8(encoded: string): string {
  if (typeof atob === 'function') {
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(encoded, 'base64').toString('utf-8');
}

export function calculateMatchXp(result: MatchEndResult): {
  items: XpBreakdownItem[];
  totalXp: number;
} {
  const nights = Math.max(0, Math.floor(result.stats.nightsSurvived ?? 0));
  const dmg = Math.max(0, Math.round(result.stats.dmg ?? 0));
  const zombies = Math.max(0, Math.floor(result.stats.zombiesKilled ?? 0));
  const eliminations = Math.max(0, Math.floor(result.stats.kills ?? 0));
  const role: Role = result.role;

  const nightsXp = nights * 50;
  const dmgXp = dmg > 0 ? Math.max(5, Math.min(300, Math.round(dmg * 0.18))) : 0;
  const slayCount = role === 'monster' ? eliminations : zombies;
  const slayXp = role === 'monster' ? eliminations * 40 : zombies * 25;
  const victoryXp = result.won ? 125 : 0;

  const items: XpBreakdownItem[] = [
    {
      id: 'nights',
      label: 'Nights Survived',
      detail: nights === 1 ? '1 night' : `${nights} nights`,
      xp: nightsXp,
      accent: 'bone',
    },
    {
      id: 'damage',
      label: 'Damage Dealt',
      detail: `${dmg.toLocaleString()} dmg`,
      xp: dmgXp,
      accent: 'bone',
    },
    {
      id: 'zombies',
      label: role === 'monster' ? 'Prey Eliminated' : 'Zombies Slain',
      detail: `${slayCount} slain`,
      xp: slayXp,
      accent: 'crimson',
    },
    {
      id: 'victory',
      label: 'Victory Bonus',
      detail: result.won ? 'Survived' : 'Defeated',
      xp: victoryXp,
      accent: 'gold',
    },
  ];

  const totalXp = nightsXp + dmgXp + slayXp + victoryXp;
  return { items, totalXp };
}

export class AccountStorageService {
  private adapter: IAccountStorageAdapter;
  private cached: PlayerProfile | null = null;

  constructor(adapter: IAccountStorageAdapter = new LocalStorageAccountAdapter()) {
    this.adapter = adapter;
  }

  /**
   * Swap storage backend cleanly (e.g. LocalStorage -> Firebase/Supabase) without touching GameEngine or UI.
   */
  setAdapter(adapter: IAccountStorageAdapter): void {
    this.adapter = adapter;
    this.cached = null;
  }

  getProfile(): PlayerProfile {
    if (this.cached) return this.cached;
    const raw = this.adapter.load();
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        const valid = validateAndNormalizeProfile(parsed);
        if (valid) {
          this.cached = valid;
          return valid;
        }
      } catch {
        // Corrupted payload falls through to a fresh profile
      }
    }
    const created = createDefaultProfile();
    this.saveProfile(created);
    return created;
  }

  saveProfile(profile: PlayerProfile): PlayerProfile {
    const normalized = validateAndNormalizeProfile(profile) ?? createDefaultProfile();
    const stamped: PlayerProfile = {
      ...normalized,
      updatedAt: Date.now(),
    };
    this.cached = stamped;
    this.adapter.save(JSON.stringify(stamped));
    return stamped;
  }

  updateIdentity(patch: { callsign?: string; avatarId?: AvatarId }): PlayerProfile {
    const current = this.getProfile();
    const nextCallsign =
      patch.callsign !== undefined
        ? sanitizeCallsign(patch.callsign, current.callsign)
        : current.callsign;
    const nextAvatar =
      patch.avatarId && (VALID_AVATAR_IDS as readonly string[]).includes(patch.avatarId)
        ? patch.avatarId
        : current.avatarId;

    return this.saveProfile({
      ...current,
      callsign: nextCallsign,
      avatarId: nextAvatar,
    });
  }

  recordMatchResult(result: MatchEndResult): {
    profile: PlayerProfile;
    summary: MatchXpSummary;
  } {
    const current = this.getProfile();
    const beforeLevel = current.level;
    const beforeXp = current.xp;
    const beforeXpRequired = getXpForNextLevel(beforeLevel);
    const beforeRankTitle = getRankTitle(beforeLevel);

    const { items, totalXp } = calculateMatchXp(result);
    const { level: afterLevel, xp: afterXp } = normalizeLevelAndXp(
      beforeLevel,
      beforeXp + totalXp,
    );
    const afterXpRequired = getXpForNextLevel(afterLevel);
    const afterRankTitle = getRankTitle(afterLevel);

    const matchTimeSec = Math.max(0, Math.floor(result.stats.time ?? 0));
    const nights = Math.max(0, Math.floor(result.stats.nightsSurvived ?? 0));
    const zombies = Math.max(0, Math.floor(result.stats.zombiesKilled ?? 0));
    const dmg = Math.max(0, Math.round(result.stats.dmg ?? 0));

    const updated = this.saveProfile({
      ...current,
      level: afterLevel,
      xp: afterXp,
      stats: {
        matchesPlayed: current.stats.matchesPlayed + 1,
        wins: current.stats.wins + (result.won ? 1 : 0),
        nightsSurvived: current.stats.nightsSurvived + nights,
        zombiesKilled: current.stats.zombiesKilled + zombies,
        totalDamageDealt: current.stats.totalDamageDealt + dmg,
        bestSurvivalTime: Math.max(current.stats.bestSurvivalTime, matchTimeSec),
      },
    });

    const summary: MatchXpSummary = {
      items,
      totalXp,
      beforeLevel,
      beforeXp,
      beforeXpRequired,
      beforeRankTitle,
      afterLevel,
      afterXp,
      afterXpRequired,
      afterRankTitle,
      leveledUp: afterLevel > beforeLevel,
      levelsGained: Math.max(0, afterLevel - beforeLevel),
      rankUnlocked: afterRankTitle !== beforeRankTitle,
    };

    return { profile: updated, summary };
  }

  exportSaveCode(profile: PlayerProfile = this.getProfile()): string {
    const compact = {
      v: 1,
      c: profile.callsign,
      a: profile.avatarId,
      l: profile.level,
      x: profile.xp,
      s: [
        profile.stats.matchesPlayed,
        profile.stats.wins,
        profile.stats.nightsSurvived,
        profile.stats.zombiesKilled,
        profile.stats.totalDamageDealt,
        profile.stats.bestSurvivalTime,
      ],
    };
    return `${SAVE_CODE_PREFIX}${toBase64Utf8(JSON.stringify(compact))}`;
  }

  importSaveCode(
    rawCode: string,
  ): { ok: true; profile: PlayerProfile } | { ok: false; error: string } {
    const trimmed = rawCode.trim();
    if (!trimmed) {
      return { ok: false, error: 'Paste a save code first.' };
    }

    const payload = trimmed.startsWith(SAVE_CODE_PREFIX)
      ? trimmed.slice(SAVE_CODE_PREFIX.length)
      : trimmed;

    try {
      const jsonStr = fromBase64Utf8(payload);
      const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object') {
        return { ok: false, error: 'Invalid save code format.' };
      }

      // Support both compact export format and full profile JSON
      let candidate: unknown = parsed;
      if (parsed.v === 1 && Array.isArray(parsed.s) && parsed.s.length >= 6) {
        const s = parsed.s as unknown[];
        candidate = {
          version: 1,
          callsign: parsed.c,
          avatarId: parsed.a,
          level: parsed.l,
          xp: parsed.x,
          stats: {
            matchesPlayed: s[0],
            wins: s[1],
            nightsSurvived: s[2],
            zombiesKilled: s[3],
            totalDamageDealt: s[4],
            bestSurvivalTime: s[5],
          },
        };
      } else if (parsed.version !== 1 || typeof parsed.callsign !== 'string') {
        return { ok: false, error: 'Unrecognized save code.' };
      }

      const valid = validateAndNormalizeProfile(candidate);
      if (!valid) {
        return { ok: false, error: 'Save data could not be verified.' };
      }

      const saved = this.saveProfile(valid);
      return { ok: true, profile: saved };
    } catch {
      return { ok: false, error: 'Corrupted or invalid save code.' };
    }
  }
}

export const accountStorageService = new AccountStorageService();
