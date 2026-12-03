import React, { useCallback, useMemo, useState } from 'react';
import { ShieldIcon, SkullIcon } from '../components/Icons';
import { EmeraldGeomIcon, KeyGeomIcon } from '../components/MainMenuShopTabs';
import type { Role } from '../game/types';
import { accountStorageService, type PlayerProfile } from '../services/accountStorage';
import {
  MONSTER_BLACK_MARKET_CATALOG,
  MONSTER_LEVEL_MILESTONES,
  MONSTER_SKINS,
  getMonsterLevelProgress,
  getMonsterSkinById,
  isRaceAbilityUnlocked,
  monsterProgressionService,
  type MonsterProgressionState,
  type MonsterSkinDefinition,
  type MonsterSkinId,
} from './monsterProgression';
import {
  MONSTER_RACES,
  getMonsterRaceById,
  type MonsterRaceAbilityDefinition,
  type MonsterRaceDefinition,
  type MonsterRaceId,
} from './monsterRaces';
import {
  MONSTER_CODEX_TIERS,
  getMonsterSkillsByTier,
  type MonsterSkillDefinition,
  type MonsterSkillTier,
} from './monsterSkills';

type MonsterHubTab = 'hunt' | 'codex' | 'market';
type CodexFilter = 'all' | Exclude<MonsterSkillTier, 'base'>;

interface MonsterMenuThemeProps {
  profile: PlayerProfile;
  onProfileChange: (next: PlayerProfile) => void;
  selectedRole: Role;
  onSelectRole: (role: Role) => void;
  onPlay: () => void;
}

function CrystalGeomIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <polygon
        points="8,1 14,6 11.5,15 4.5,15 2,6"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <polyline points="2,6 8,8.5 14,6" stroke="currentColor" strokeWidth="1.2" />
      <line x1="8" y1="1" x2="8" y2="15" stroke="currentColor" strokeWidth="1" opacity="0.65" />
    </svg>
  );
}

function SkillTierSigil({ tier }: { tier: MonsterSkillTier }) {
  if (tier === 'legendary') {
    return (
      <svg viewBox="0 0 20 20" fill="none" className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true">
        <polygon
          points="10,1.5 12.6,6.8 18.5,7.4 14,11.3 15.2,17.2 10,14.2 4.8,17.2 6,11.3 1.5,7.4 7.4,6.8"
          fill="currentColor"
          fillOpacity="0.22"
          stroke="currentColor"
          strokeWidth="1.4"
        />
      </svg>
    );
  }
  if (tier === 'rare') {
    return (
      <svg viewBox="0 0 20 20" fill="none" className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true">
        <polygon
          points="10,2 17.5,10 10,18 2.5,10"
          fill="currentColor"
          fillOpacity="0.24"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <polygon points="10,6 13.5,10 10,14 6.5,10" fill="currentColor" />
      </svg>
    );
  }
  if (tier === 'common') {
    return (
      <svg viewBox="0 0 20 20" fill="none" className="w-4 h-4 text-orange-300 shrink-0" aria-hidden="true">
        <polygon
          points="10,2.5 17,6.5 17,13.5 10,17.5 3,13.5 3,6.5"
          fill="currentColor"
          fillOpacity="0.2"
          stroke="currentColor"
          strokeWidth="1.4"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" fill="none" className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true">
      <polygon
        points="10,2 18,16 2,16"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.4"
      />
    </svg>
  );
}

function MonsterSkinSigil({ skin }: { skin: MonsterSkinDefinition }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      className="w-9 h-9 shrink-0"
      style={{ filter: `drop-shadow(0 0 8px ${skin.glowColor})` }}
      aria-hidden="true"
    >
      {/* Horns */}
      <polygon points="7,12 11,4 14,11" fill={skin.accentColor} />
      <polygon points="29,12 25,4 22,11" fill={skin.accentColor} />
      {/* Geometric Predator Core */}
      <polygon
        points="18,6 28,14 25,29 18,33 11,29 8,14"
        fill={skin.bodyColor}
        stroke={skin.accentColor}
        strokeWidth="1.8"
      />
      {/* Glowing Slit Eyes */}
      <polygon points="12,17 16,18.5 13,20" fill={skin.accentColor} />
      <polygon points="24,17 20,18.5 23,20" fill={skin.accentColor} />
      {/* Jaw Fang Line */}
      <polyline
        points="14,25 16,23.5 18,25.5 20,23.5 22,25"
        stroke={skin.accentColor}
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function LockGeomIcon({ className = 'w-3 h-3' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <rect
        x="3"
        y="7"
        width="10"
        height="7.5"
        rx="1.5"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function MonsterRaceSigil({
  race,
  className = 'w-7 h-7',
}: {
  race: MonsterRaceDefinition;
  className?: string;
}) {
  if (race.iconPath) {
    return (
      <img
        src={race.iconPath}
        alt=""
        aria-hidden="true"
        className={`${className} object-contain shrink-0`}
      />
    );
  }

  if (race.id === 'blood_weaver') {
    return (
      <svg
        viewBox="0 0 32 32"
        fill="none"
        className={`${className} shrink-0`}
        style={{ filter: `drop-shadow(0 0 6px ${race.glowColor})` }}
        aria-hidden="true"
      >
        <polygon
          points="16,3 27,10 27,22 16,29 5,22 5,10"
          fill={race.primaryColor}
          fillOpacity="0.4"
          stroke={race.accentColor}
          strokeWidth="1.5"
        />
        <line x1="16" y1="3" x2="16" y2="29" stroke={race.accentColor} strokeWidth="1" opacity="0.65" />
        <line x1="5" y1="10" x2="27" y2="22" stroke={race.accentColor} strokeWidth="1" opacity="0.65" />
        <line x1="27" y1="10" x2="5" y2="22" stroke={race.accentColor} strokeWidth="1" opacity="0.65" />
        <polygon points="16,10 20.5,16 16,22 11.5,16" fill={race.accentColor} />
        <circle cx="14.5" cy="15" r="1.1" fill="#090406" />
        <circle cx="17.5" cy="15" r="1.1" fill="#090406" />
      </svg>
    );
  }

  if (race.id === 'doppelganger') {
    return (
      <svg
        viewBox="0 0 32 32"
        fill="none"
        className={`${className} shrink-0`}
        style={{ filter: `drop-shadow(0 0 6px ${race.glowColor})` }}
        aria-hidden="true"
      >
        <polygon
          points="16,3 27,16 16,29 5,16"
          fill={race.primaryColor}
          fillOpacity="0.55"
          stroke={race.accentColor}
          strokeWidth="1.6"
        />
        <line x1="16" y1="3" x2="16" y2="29" stroke="#e9d5ff" strokeWidth="1.2" strokeDasharray="2 2" />
        <polygon points="10.5,14 14.2,15.5 11.2,17.5" fill="#e9d5ff" />
        <polygon points="21.5,14 17.8,15.5 20.8,17.5" fill={race.accentColor} />
        <polyline points="11.5,21 16,23 20.5,21" stroke={race.accentColor} strokeWidth="1.3" />
      </svg>
    );
  }

  // Default: blood_lycan
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={`${className} shrink-0`}
      style={{ filter: `drop-shadow(0 0 6px ${race.glowColor})` }}
      aria-hidden="true"
    >
      <polygon points="6,13 9.5,4 13.5,11" fill={race.accentColor} />
      <polygon points="26,13 22.5,4 18.5,11" fill={race.accentColor} />
      <polygon
        points="16,7 25,14 22,26 16,29 10,26 7,14"
        fill={race.primaryColor}
        stroke={race.accentColor}
        strokeWidth="1.6"
      />
      <polygon points="11,16 14.5,17.5 11.8,19" fill="#fed7aa" />
      <polygon points="21,16 17.5,17.5 20.2,19" fill="#fed7aa" />
      <polyline points="12,23 14.5,21 16,24 17.5,21 20,23" stroke={race.accentColor} strokeWidth="1.4" />
    </svg>
  );
}

function RaceAbilityRow({
  ability,
  unlocked,
}: {
  ability: MonsterRaceAbilityDefinition;
  unlocked: boolean;
}) {
  return (
    <div
      data-testid={`monster-race-ability-${ability.id}`}
      className={`p-2 rounded-lg border transition-colors ${
        unlocked
          ? 'bg-[#17090e] border-red-900/65'
          : 'bg-[#100609]/85 border-red-950/75 opacity-75'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="w-2.5 h-2.5 rotate-45 shrink-0 border"
            style={{
              backgroundColor: unlocked ? ability.accentColor : 'transparent',
              borderColor: unlocked ? ability.accentColor : '#6b7280',
            }}
            aria-hidden="true"
          />
          <span className="text-[11px] font-extrabold text-[#fff1f0] truncate">
            {ability.name}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 text-[9.5px] font-extrabold font-mono-num tabular-nums">
          <span className="text-fuchsia-300">{ability.manaCost}M</span>
          <span className="text-rose-200/70">{ability.cooldownSec}s</span>
        </div>
      </div>

      <p className="mt-1 text-[10px] leading-snug text-stone-300">{ability.description}</p>

      <div className="mt-1.5 flex items-center justify-between text-[9.5px] font-bold">
        <span className="text-rose-300/70">Slot {ability.slotIndex + 1}</span>
        {unlocked ? (
          <span className="text-emerald-300 tracking-wide">Unlocked</span>
        ) : (
          <span className="inline-flex items-center gap-1 text-amber-300/90">
            <LockGeomIcon className="w-3 h-3 shrink-0" />
            Unlocks at Monster Lv {ability.unlockLevel}
          </span>
        )}
      </div>
    </div>
  );
}

const TIER_LABEL: Record<MonsterSkillTier, { heading: string; costLabel: string; accentText: string; borderCls: string }> = {
  base: {
    heading: 'Base Innate Skills',
    costLabel: '0 Slots · Always Active',
    accentText: 'text-red-300',
    borderCls: 'border-red-900/60',
  },
  common: {
    heading: 'Common Mutations',
    costLabel: '1 Crystal',
    accentText: 'text-orange-300',
    borderCls: 'border-orange-900/55',
  },
  rare: {
    heading: 'Rare Nightmare Arts',
    costLabel: '2 Crystals',
    accentText: 'text-rose-300',
    borderCls: 'border-rose-800/65',
  },
  legendary: {
    heading: 'Legendary Cataclysms',
    costLabel: '4 Crystals',
    accentText: 'text-amber-300',
    borderCls: 'border-amber-700/60',
  },
};

function SkillCodexRow({ skill }: { skill: MonsterSkillDefinition }) {
  const tierMeta = TIER_LABEL[skill.tier];
  const metaParts: string[] = [
    skill.type === 'active' ? 'Active' : 'Passive',
    skill.cooldownSec > 0 ? `${skill.cooldownSec}s CD` : 'Always On',
    skill.crystalCost > 0
      ? `${skill.crystalCost} ${skill.crystalCost === 1 ? 'Crystal' : 'Crystals'}`
      : '0 Slots',
  ];

  return (
    <div
      data-testid={`monster-skill-${skill.id}`}
      className={`p-2.5 rounded-xl bg-[#13080b] border ${tierMeta.borderCls}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <SkillTierSigil tier={skill.tier} />
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-[#fceeed] leading-tight truncate">
              {skill.name}
            </div>
            <div className="mt-0.5 text-[10px] font-semibold text-rose-200/70 tabular-nums">
              {metaParts.join(' · ')}
            </div>
          </div>
        </div>
        {skill.crystalCost > 0 && (
          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-rose-300 tabular-nums shrink-0">
            <CrystalGeomIcon className="w-3 h-3" />
            {skill.crystalCost}
          </span>
        )}
      </div>
      <p className="mt-1.5 text-[11px] leading-snug text-stone-300">{skill.description}</p>
    </div>
  );
}

export function MonsterMenuTheme({
  profile,
  onProfileChange,
  selectedRole,
  onSelectRole,
  onPlay,
}: MonsterMenuThemeProps) {
  const [monsterState, setMonsterState] = useState<MonsterProgressionState>(() =>
    monsterProgressionService.getState(),
  );
  const [activeTab, setActiveTab] = useState<MonsterHubTab>('hunt');
  const [codexFilter, setCodexFilter] = useState<CodexFilter>('all');
  const [mapNotice, setMapNotice] = useState<string | null>(null);
  const [marketFeedback, setMarketFeedback] = useState<{ text: string; tone: 'ok' | 'err' } | null>(
    null,
  );

  const progress = useMemo(
    () => getMonsterLevelProgress(monsterState.nightmareXp),
    [monsterState.nightmareXp],
  );
  const equippedSkin = useMemo(
    () => getMonsterSkinById(monsterState.equippedSkinId) ?? MONSTER_SKINS[0],
    [monsterState.equippedSkinId],
  );
  const allRaces = useMemo(() => Object.values(MONSTER_RACES), []);
  const selectedRace = useMemo(
    () => getMonsterRaceById(monsterState.selectedRaceId),
    [monsterState.selectedRaceId],
  );

  const handleSelectRace = useCallback((raceId: MonsterRaceId) => {
    const res = monsterProgressionService.selectRace(raceId);
    if (res.ok) {
      setMonsterState(res.state);
    }
  }, []);

  const baseSkills = useMemo(() => getMonsterSkillsByTier('base'), []);
  const groupedCodexTiers = useMemo(() => {
    const tiers = codexFilter === 'all' ? MONSTER_CODEX_TIERS : [codexFilter];
    return tiers.map((tier) => ({
      tier,
      skills: getMonsterSkillsByTier(tier),
    }));
  }, [codexFilter]);

  const xpPacks = useMemo(
    () => MONSTER_BLACK_MARKET_CATALOG.filter((item) => item.category === 'nightmare_xp'),
    [],
  );
  const keyOffers = useMemo(
    () => MONSTER_BLACK_MARKET_CATALOG.filter((item) => item.category === 'blood_keys'),
    [],
  );

  const handlePurchaseMarketItem = useCallback(
    (itemId: string) => {
      const currentProfile = accountStorageService.getProfile();
      const res = monsterProgressionService.purchaseBlackMarketItem(itemId, currentProfile.emeralds);
      if (!res.ok) {
        setMarketFeedback({ text: res.reason ?? 'Purchase failed.', tone: 'err' });
        return;
      }

      const updatedProfile = accountStorageService.saveProfile({
        ...currentProfile,
        emeralds: Math.max(0, currentProfile.emeralds - res.emeraldCost),
        bloodKeys: currentProfile.bloodKeys + res.bloodKeysGranted,
      });
      onProfileChange(updatedProfile);
      setMonsterState(res.state);

      if (res.nightmareXpGranted > 0) {
        setMarketFeedback({
          text: `Absorbed +${res.nightmareXpGranted} Nightmare XP (-${res.emeraldCost} Emeralds).`,
          tone: 'ok',
        });
      } else if (res.bloodKeysGranted > 0) {
        setMarketFeedback({
          text: `Forged +${res.bloodKeysGranted} Blood Key${res.bloodKeysGranted === 1 ? '' : 's'} (-${res.emeraldCost} Emeralds).`,
          tone: 'ok',
        });
      } else if (res.skinUnlockedId) {
        const skin = getMonsterSkinById(res.skinUnlockedId);
        setMarketFeedback({
          text: `Unlocked & equipped ${skin?.name ?? 'Monster Skin'} (-${res.emeraldCost} Emeralds).`,
          tone: 'ok',
        });
      }
    },
    [onProfileChange],
  );

  const handleEquipSkin = useCallback((skinId: MonsterSkinId) => {
    const res = monsterProgressionService.equipSkin(skinId);
    if (res.ok) {
      setMonsterState(res.state);
      const skin = getMonsterSkinById(skinId);
      setMarketFeedback({
        text: `Equipped ${skin?.name ?? 'Skin'}.`,
        tone: 'ok',
      });
    }
  }, []);

  return (
    <div
      data-testid="monster-menu-theme"
      className="absolute inset-0 z-30 flex flex-col overflow-hidden text-[#f9ecea] bg-[#090406] bg-[radial-gradient(ellipse_at_top,_rgba(153,27,27,0.28)_0%,_rgba(15,5,8,0.96)_58%,_rgba(7,3,5,1)_100%)]"
    >
      {/* Persistent Infernal Profile & Nightmare XP Header */}
      <header
        data-testid="monster-meta-strip"
        className="shrink-0 w-full px-3.5 py-2.5 bg-[#120609]/95 border-b border-red-900/65 shadow-[0_6px_22px_rgba(127,29,29,0.28)]"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-1.5">
            <span className="truncate max-w-[92px] text-xs font-extrabold tracking-wide text-[#fff1f0]">
              {profile.callsign}
            </span>
            <span className="text-[11px] font-extrabold text-red-400 shrink-0 tabular-nums whitespace-nowrap">
              · LV.{progress.level}
            </span>
            <span className="text-[10px] font-bold text-orange-300/90 truncate whitespace-nowrap">
              · {progress.rankTitle}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 text-[11px] font-extrabold tabular-nums">
            <span
              title="Emeralds looted from killed survivors"
              className="inline-flex items-center gap-1 text-emerald-300 whitespace-nowrap"
            >
              <EmeraldGeomIcon className="w-3.5 h-3.5" />
              {profile.emeralds}
            </span>
            <span
              title="Blood Keys"
              className="inline-flex items-center gap-1 text-rose-300 whitespace-nowrap"
            >
              <KeyGeomIcon className="w-3.5 h-3.5" />
              {profile.bloodKeys}
            </span>
          </div>
        </div>

        {/* Nightmare XP Bar (Monster Matches Only) */}
        <div className="mt-1.5 flex items-center gap-2">
          <div className="flex-1 h-1.5 rounded-full bg-[#240b10] overflow-hidden border border-red-950/80">
            <div
              className="h-full bg-gradient-to-r from-red-700 via-rose-500 to-orange-400 transition-[width] duration-200"
              style={{ width: `${Math.max(4, progress.progressPct)}%` }}
            />
          </div>
          <span className="text-[10px] font-mono-num text-rose-200/80 shrink-0 whitespace-nowrap">
            {progress.isMaxLevel
              ? 'MAX NIGHTMARE'
              : `${progress.xpIntoLevel}/${progress.xpForNextLevel} NXP`}
          </span>
        </div>
      </header>

      {/* Scrollable Infernal Hub Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3">
        {activeTab === 'hunt' && (
          <div className="flex flex-col gap-3 min-h-full justify-between">
            <div className="flex flex-col gap-3">
              {/* Infernal Title */}
              <div className="text-center pt-0.5">
                <h1 className="font-display text-3xl font-bold tracking-[0.12em] text-[#fff1f0] leading-none drop-shadow-[0_0_14px_rgba(220,38,38,0.55)]">
                  YOU&apos;RE <span className="text-[#ff2442]">NOT</span> ALONE
                </h1>
                <p className="mt-1 text-[11px] font-semibold tracking-wide text-rose-300/80">
                  Monster Domain · Breach doors · Devour survivor Emeralds
                </p>
              </div>

              {/* Nightmare Progression Panel */}
              <section
                aria-label="Nightmare Progression Panel"
                data-testid="nightmare-progression-panel"
                className="p-3 rounded-xl bg-[#14070a]/95 border border-red-800/65 shadow-[0_0_20px_rgba(153,27,27,0.2)]"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-extrabold tracking-wider text-red-400">
                      Nightmare Progression
                    </div>
                    <div className="mt-0.5 text-sm font-extrabold text-white tabular-nums">
                      Monster Level {progress.level} / {progress.maxLevel} · {progress.rankTitle}
                    </div>
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    <div className="text-[11px] font-extrabold text-amber-300">
                      +{progress.rarityUpgradeBonusPct}% Rarity
                    </div>
                    <div className="text-[10px] text-rose-200/70">Upgrade Bonus</div>
                  </div>
                </div>

                {/* Nightmare XP Meter */}
                <div className="mt-2.5">
                  <div className="flex items-center justify-between text-[10px] font-bold text-rose-200/80 tabular-nums">
                    <span>Nightmare XP (Monster Matches)</span>
                    <span>
                      {progress.isMaxLevel
                        ? `${progress.totalXp} Total NXP`
                        : `${progress.xpIntoLevel} / ${progress.xpForNextLevel} NXP`}
                    </span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-[#240a0f] overflow-hidden border border-red-900/70">
                    <div
                      className="h-full bg-gradient-to-r from-red-700 via-rose-500 to-amber-400 transition-[width] duration-200"
                      style={{ width: `${Math.max(4, progress.progressPct)}%` }}
                    />
                  </div>
                </div>

                {/* Unlocked In-Match Skill Slots (2–5) */}
                <div className="mt-3 pt-2.5 border-t border-red-950/90 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-bold text-stone-200 tabular-nums">
                      In-Match Skill Slots: {progress.skillSlotCap} / 5
                    </div>
                    <div className="mt-0.5 text-[10px] text-rose-300/75">
                      {progress.nextUnlockSummary ?? 'Maximum Monster mastery reached'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0" aria-label={`${progress.skillSlotCap} of 5 skill slots unlocked`}>
                    {[1, 2, 3, 4, 5].map((slotNum) => {
                      const unlocked = slotNum <= progress.skillSlotCap;
                      return (
                        <span
                          key={slotNum}
                          className={`w-3.5 h-3.5 rotate-45 block border ${
                            unlocked
                              ? 'bg-red-600 border-orange-300 shadow-[0_0_8px_rgba(239,68,68,0.65)]'
                              : 'bg-[#1c0b0f] border-red-950'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* Dark-Infernal Geometric Monster Race Selector */}
              <section
                aria-label="Monster Race Selector"
                data-testid="monster-race-selector"
                className="p-3 rounded-xl bg-[#14070a]/95 border border-red-800/65 shadow-[0_0_20px_rgba(153,27,27,0.18)] flex flex-col gap-2.5"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <div className="text-[10.5px] font-extrabold tracking-wider text-rose-400">
                      Monster Bloodline
                    </div>
                    <div className="text-xs font-extrabold text-white leading-tight">
                      {selectedRace.name} · <span className="text-rose-300/85">{selectedRace.title}</span>
                    </div>
                  </div>
                  <span className="text-[10px] font-extrabold font-mono-num text-fuchsia-300 shrink-0">
                    100 MANA
                  </span>
                </div>

                {/* Dynamic Race Cards from MONSTER_RACES */}
                <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Select Monster Race">
                  {allRaces.map((race) => {
                    const isSelected = race.id === selectedRace.id;
                    return (
                      <button
                        key={race.id}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        data-testid={`monster-race-card-${race.id}`}
                        onClick={() => handleSelectRace(race.id)}
                        style={{
                          borderColor: isSelected ? race.accentColor : 'rgba(127, 29, 29, 0.55)',
                          boxShadow: isSelected ? `0 0 14px ${race.glowColor}` : 'none',
                        }}
                        className={`flex flex-col items-center text-center gap-1 p-2 rounded-xl border transition-transform active:scale-[0.97] cursor-pointer ${
                          isSelected ? 'bg-[#210a11]' : 'bg-[#100508] hover:bg-[#19080d]'
                        }`}
                      >
                        <MonsterRaceSigil race={race} className="w-7 h-7" />
                        <span className="text-[10px] font-extrabold text-white leading-tight line-clamp-2">
                          {race.name}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <p className="text-[10.5px] leading-snug text-rose-100/80">
                  {selectedRace.description}
                </p>

                {/* Selected Race's 3 Abilities with Mana, CD, Description & Lock Status */}
                <div className="flex flex-col gap-1.5">
                  {selectedRace.abilities.map((ability) => (
                    <RaceAbilityRow
                      key={ability.id}
                      ability={ability}
                      unlocked={isRaceAbilityUnlocked(selectedRace.id, ability.slotIndex, progress.level)}
                    />
                  ))}
                </div>
              </section>

              {/* Quick Skin & Codex Shortcuts */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('market')}
                  className="flex items-center gap-2 text-left p-2.5 rounded-xl bg-[#13070a] border border-red-900/55 hover:border-orange-500/60 cursor-pointer active:scale-[0.98] transition-transform"
                >
                  <MonsterSkinSigil skin={equippedSkin} />
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-orange-300">Active Form</div>
                    <div className="text-[11px] font-extrabold text-white truncate">
                      {equippedSkin.name}
                    </div>
                    <div className="text-[10px] text-rose-200/70">
                      {monsterState.unlockedSkinIds.length}/{MONSTER_SKINS.length} Skins
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('codex')}
                  className="flex flex-col justify-between text-left p-2.5 rounded-xl bg-[#13070a] border border-red-900/55 hover:border-rose-500/60 cursor-pointer active:scale-[0.98] transition-transform"
                >
                  <span className="text-[10px] font-bold text-rose-400">Skill Codex</span>
                  <span className="mt-0.5 text-[11px] font-extrabold text-white">
                    {progress.skillSlotCap} Draft Slots Ready
                  </span>
                  <span className="mt-0.5 text-[10px] text-rose-200/70">
                    Base + Common / Rare / Leg
                  </span>
                </button>
              </div>

              {/* Hunting Ground Selector */}
              <section aria-label="Hunting Ground Selector" className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-rose-100/90">
                  <span>Hunting Ground</span>
                  <span className="text-rose-300/65 font-medium">1 Active Sector</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMapNotice(null)}
                    aria-pressed="true"
                    className="flex flex-col justify-between text-left p-2.5 rounded-xl bg-[#17080c] border border-red-600/80 min-h-[70px] cursor-pointer active:scale-[0.98] transition-transform"
                  >
                    <div>
                      <div className="text-[10px] font-bold text-red-400">Selected</div>
                      <div className="mt-0.5 text-xs font-extrabold text-white leading-tight">
                        Mansion &amp; Cursed Woods
                      </div>
                    </div>
                    <div className="mt-1 text-[10px] text-rose-200/70">4 Prey · Blood Crystals</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMapNotice('Abandoned Asylum unlocks in an upcoming update.')}
                    className="flex flex-col justify-between text-left p-2.5 rounded-xl bg-[#0f0609] border border-red-950/70 opacity-75 min-h-[70px] cursor-pointer active:scale-[0.98] transition-transform"
                  >
                    <div>
                      <div className="text-[10px] font-bold text-stone-500">Coming Soon</div>
                      <div className="mt-0.5 text-xs font-bold text-stone-300 leading-tight">
                        Abandoned Asylum
                      </div>
                    </div>
                    <div className="mt-1 text-[10px] text-stone-500">Locked Sector</div>
                  </button>
                </div>
                {mapNotice && <p className="text-[11px] text-amber-300 font-medium">{mapNotice}</p>}
              </section>
            </div>

            {/* Role Toggle & Pulsing Blood-Red Primary PLAY CTA */}
            <div className="flex flex-col gap-2.5 pt-1">
              <div
                className="grid grid-cols-2 w-full bg-[#14070a] border border-red-900/60 rounded-xl p-1 gap-1"
                role="group"
                aria-label="Select Role"
              >
                <button
                  type="button"
                  onClick={() => onSelectRole('survivor')}
                  aria-pressed={selectedRole === 'survivor'}
                  className="flex items-center justify-center gap-1.5 min-h-[44px] py-2 px-2 rounded-lg text-xs font-extrabold tracking-wide whitespace-nowrap text-stone-300 hover:text-white bg-transparent transition-transform active:scale-95 cursor-pointer"
                >
                  <ShieldIcon className="w-4 h-4 shrink-0" />
                  <span>SURVIVOR</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectRole('monster')}
                  aria-pressed={selectedRole === 'monster'}
                  className="flex items-center justify-center gap-1.5 min-h-[44px] py-2 px-2 rounded-lg text-xs font-extrabold tracking-wide whitespace-nowrap bg-red-700 text-white shadow-[0_0_16px_rgba(220,38,38,0.55)] transition-transform active:scale-95 cursor-pointer"
                >
                  <SkullIcon className="w-4 h-4 shrink-0" />
                  <span>MONSTER</span>
                </button>
              </div>

              <button
                type="button"
                data-start="true"
                onClick={onPlay}
                className="w-full min-h-[54px] py-3.5 px-6 rounded-2xl font-display text-2xl font-bold tracking-[0.16em] text-white bg-gradient-to-r from-[#991b1b] via-[#dc2626] to-[#b91c1c] hover:from-[#b91c1c] hover:to-[#ef4444] border border-red-400/50 shadow-[0_0_24px_rgba(220,38,38,0.45)] active:scale-[0.98] transition-transform cursor-pointer btn-play-pulse"
              >
                PLAY
              </button>

              <p className="text-[11px] font-medium text-rose-200/70 text-center whitespace-nowrap">
                1 Monster vs 4 Survivors · Harvest Crystals · Claim Emeralds
              </p>
            </div>
          </div>
        )}

        {activeTab === 'codex' && (
          <div className="flex flex-col gap-3 pb-2" data-testid="monster-skill-codex">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-bold tracking-[0.08em] text-white">
                  Monster Skill Codex
                </h2>
                <p className="text-[11px] text-rose-200/75">
                  Unlocked Cap: {progress.skillSlotCap} Slots · +{progress.rarityUpgradeBonusPct}% Rarity Upgrade
                </p>
              </div>
            </div>

            {/* Interactive Tier Filter Controls */}
            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#14070a] border border-red-900/55">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'common', label: 'Common' },
                  { id: 'rare', label: 'Rare' },
                  { id: 'legendary', label: 'Legend' },
                ] as const
              ).map((opt) => {
                const active = codexFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCodexFilter(opt.id)}
                    className={`min-h-[38px] py-1.5 px-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-red-800 text-white'
                        : 'text-rose-200/70 hover:text-white bg-transparent'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Base Abilities (0 Slots) */}
            {codexFilter === 'all' && (
              <section className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span className={TIER_LABEL.base.accentText}>{TIER_LABEL.base.heading}</span>
                  <span className="text-rose-200/65">{TIER_LABEL.base.costLabel}</span>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {baseSkills.map((skill) => (
                    <SkillCodexRow key={skill.id} skill={skill} />
                  ))}
                </div>
              </section>
            )}

            {/* Dynamic Tier Sections from MONSTER_SKILLS */}
            {groupedCodexTiers.map(({ tier, skills }) => {
              const meta = TIER_LABEL[tier];
              return (
                <section key={tier} className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span className={meta.accentText}>
                      {meta.heading} ({skills.length})
                    </span>
                    <span className="text-rose-200/65">{meta.costLabel}</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {skills.map((skill) => (
                      <SkillCodexRow key={skill.id} skill={skill} />
                    ))}
                  </div>
                </section>
              );
            })}

            {/* Slot Unlock Milestones Reference */}
            <section className="p-2.5 rounded-xl bg-[#120609] border border-red-950/90">
              <div className="text-[11px] font-extrabold text-rose-300">
                Nightmare Level Milestones
              </div>
              <div className="mt-1.5 flex flex-col gap-1 text-[11px] tabular-nums">
                {MONSTER_LEVEL_MILESTONES.map((m) => {
                  const reached = progress.level >= m.minLevel;
                  return (
                    <div
                      key={m.minLevel}
                      className={`flex items-center justify-between ${
                        reached ? 'text-white font-bold' : 'text-stone-400'
                      }`}
                    >
                      <span>
                        Lv.{m.minLevel}–{m.maxLevel} · {m.title}
                      </span>
                      <span>
                        {m.skillSlotCap} Slots · +{m.rarityUpgradeBonusPct}% Rarity
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'market' && (
          <div className="flex flex-col gap-3 pb-2" data-testid="monster-black-market">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-bold tracking-[0.08em] text-white">
                  Monster Black Market
                </h2>
                <p className="text-[11px] text-rose-200/75">
                  Spend Emeralds looted from fallen survivors
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-300 tabular-nums shrink-0">
                <EmeraldGeomIcon className="w-3.5 h-3.5" />
                {profile.emeralds}
              </span>
            </div>

            {marketFeedback && (
              <div
                role="status"
                className={`px-3 py-2 rounded-xl border text-[11px] font-bold ${
                  marketFeedback.tone === 'ok'
                    ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-200'
                    : 'bg-red-950/75 border-red-700/70 text-red-200'
                }`}
              >
                {marketFeedback.text}
              </div>
            )}

            {/* Nightmare XP Packs */}
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-red-300">
                <span>Nightmare XP Packs</span>
                <span className="text-rose-200/65 tabular-nums">
                  Lv.{progress.level} ({progress.skillSlotCap} Slots)
                </span>
              </div>
              <div className="flex flex-col gap-2">
                {xpPacks.map((item) => {
                  const canAfford = profile.emeralds >= item.emeraldCost;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#14070a] border border-red-900/55"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-white">{item.name}</div>
                        <div className="text-[11px] text-rose-200/75">
                          +{item.nightmareXpAmount} Nightmare XP
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => handlePurchaseMarketItem(item.id)}
                        className={`min-h-[40px] px-3 py-2 rounded-lg text-[11px] font-extrabold tabular-nums whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-transform active:scale-95 ${
                          canAfford
                            ? 'bg-red-700 hover:bg-red-600 text-white cursor-pointer'
                            : 'bg-[#1c0c10] text-stone-500 border border-red-950 cursor-not-allowed'
                        }`}
                      >
                        <EmeraldGeomIcon className="w-3 h-3" />
                        {item.emeraldCost}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Blood Keys */}
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-rose-300">
                <span>Blood Key Exchange</span>
                <span className="text-rose-200/65 tabular-nums">{profile.bloodKeys} Owned</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {keyOffers.map((item) => {
                  const canAfford = profile.emeralds >= item.emeraldCost;
                  return (
                    <div
                      key={item.id}
                      className="flex flex-col justify-between gap-2 p-2.5 rounded-xl bg-[#14070a] border border-red-900/55"
                    >
                      <div>
                        <div className="text-xs font-extrabold text-white">{item.name}</div>
                        <div className="mt-0.5 text-[10px] text-rose-200/70">
                          {item.description}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => handlePurchaseMarketItem(item.id)}
                        className={`w-full min-h-[40px] px-2.5 py-2 rounded-lg text-[11px] font-extrabold tabular-nums whitespace-nowrap inline-flex items-center justify-center gap-1 transition-transform active:scale-95 ${
                          canAfford
                            ? 'bg-rose-700 hover:bg-rose-600 text-white cursor-pointer'
                            : 'bg-[#1c0c10] text-stone-500 border border-red-950 cursor-not-allowed'
                        }`}
                      >
                        <EmeraldGeomIcon className="w-3 h-3" />
                        Buy · {item.emeraldCost}E
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Monster Skins */}
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-amber-300">
                <span>Monster Skins</span>
                <span className="text-rose-200/65 tabular-nums">
                  {monsterState.unlockedSkinIds.length}/{MONSTER_SKINS.length} Unlocked
                </span>
              </div>
              <div className="flex flex-col gap-2">
                {MONSTER_SKINS.map((skin) => {
                  const owned = monsterState.unlockedSkinIds.includes(skin.id);
                  const equipped = monsterState.equippedSkinId === skin.id;
                  const canAfford = profile.emeralds >= skin.emeraldCost;
                  return (
                    <div
                      key={skin.id}
                      className={`flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[#14070a] border ${
                        equipped ? 'border-amber-500/75' : 'border-red-900/55'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <MonsterSkinSigil skin={skin} />
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-white truncate">
                            {skin.name}
                          </div>
                          <div className="mt-0.5 text-[10px] text-stone-300 leading-snug">
                            {skin.description}
                          </div>
                        </div>
                      </div>

                      {equipped ? (
                        <span className="text-[11px] font-extrabold text-amber-300 px-2 whitespace-nowrap shrink-0">
                          Equipped
                        </span>
                      ) : owned ? (
                        <button
                          type="button"
                          onClick={() => handleEquipSkin(skin.id)}
                          className="min-h-[40px] px-3 py-2 rounded-lg text-[11px] font-extrabold bg-[#261015] hover:bg-[#35151d] border border-red-700/60 text-white whitespace-nowrap shrink-0 cursor-pointer active:scale-95 transition-transform"
                        >
                          Equip
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => handlePurchaseMarketItem(`monster_skin_${skin.id}`)}
                          className={`min-h-[40px] px-3 py-2 rounded-lg text-[11px] font-extrabold tabular-nums whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition-transform active:scale-95 ${
                            canAfford
                              ? 'bg-amber-600 hover:bg-amber-500 text-[#14070a] cursor-pointer'
                              : 'bg-[#1c0c10] text-stone-500 border border-red-950 cursor-not-allowed'
                          }`}
                        >
                          <EmeraldGeomIcon className="w-3 h-3" />
                          {skin.emeraldCost}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Infernal Monster-Specific Bottom Navigation Bar */}
      <nav
        aria-label="Monster Menu Tabs"
        className="shrink-0 grid grid-cols-3 border-t border-red-900/65 bg-[#0e0508]"
      >
        {(
          [
            { id: 'hunt', label: 'HUNT', accent: 'bg-red-500' },
            { id: 'codex', label: 'CODEX', accent: 'bg-orange-400' },
            { id: 'market', label: 'MARKET', accent: 'bg-emerald-400' },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`monster-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[52px] py-2.5 px-2 text-[11px] font-extrabold tracking-wider whitespace-nowrap transition-colors cursor-pointer relative ${
                isActive
                  ? 'text-white bg-[#1a090e]'
                  : 'text-rose-200/65 hover:text-white bg-transparent'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className={`absolute top-0 left-4 right-4 h-0.5 ${tab.accent}`}
                />
              )}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
