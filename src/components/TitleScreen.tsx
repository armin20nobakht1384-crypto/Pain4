import React, { useCallback, useEffect, useState } from 'react';
import {
  CONTRACT_RARITIES,
  CURSED_CONTRACTS,
  isContractUnlocked,
  type CursedContract,
} from '../game/cursedContracts';
import {
  BLOOD_OFFERINGS,
  LOADOUT_CATALOG,
  NIGHTMARE_COSMETIC_MILESTONES,
  VICTORY_VAULT_ITEMS,
  getLoadoutItemById,
  getNightmareProgress,
  getWinStreakBounty,
  type CosmeticCategory,
  type LoadoutItemDef,
} from '../game/metaProgression';
import type { Role } from '../game/types';
import { accountStorageService, type PlayerProfile } from '../services/accountStorage';
import { ShieldIcon, SkullIcon } from './Icons';

type HubTab = 'play' | 'inventory' | 'vault';

interface RoleToggleProps {
  selectedRole: Role;
  onSelectRole: (role: Role) => void;
}

export function RoleToggle({ selectedRole, onSelectRole }: RoleToggleProps) {
  return (
    <div
      className="grid grid-cols-2 w-full bg-[#0d1424] border border-white/15 rounded-xl p-1 gap-1"
      role="group"
      aria-label="Select Role"
    >
      <button
        type="button"
        onClick={() => onSelectRole('survivor')}
        aria-pressed={selectedRole === 'survivor'}
        className={`flex items-center justify-center gap-1.5 min-h-[44px] py-2 px-2 rounded-lg text-xs font-extrabold tracking-wide whitespace-nowrap transition-transform active:scale-95 cursor-pointer ${
          selectedRole === 'survivor'
            ? 'bg-sky-600 text-white shadow-[0_4px_14px_rgba(14,165,233,0.45)]'
            : 'bg-transparent text-slate-400 hover:text-slate-200'
        }`}
      >
        <ShieldIcon className="w-4 h-4 shrink-0" />
        <span>SURVIVOR</span>
      </button>
      <button
        type="button"
        onClick={() => onSelectRole('monster')}
        aria-pressed={selectedRole === 'monster'}
        className={`flex items-center justify-center gap-1.5 min-h-[44px] py-2 px-2 rounded-lg text-xs font-extrabold tracking-wide whitespace-nowrap transition-transform active:scale-95 cursor-pointer ${
          selectedRole === 'monster'
            ? 'bg-rose-700 text-white shadow-[0_4px_14px_rgba(225,29,72,0.5)]'
            : 'bg-transparent text-slate-400 hover:text-slate-200'
        }`}
      >
        <SkullIcon className="w-4 h-4 shrink-0" />
        <span>MONSTER</span>
      </button>
    </div>
  );
}

const COSMETIC_CATEGORY_LABELS: Record<CosmeticCategory, string> = {
  doorSkin: 'Door Skin',
  bloodBaitTrail: 'Blood Bait Trail',
  monsterAura: 'Monster Aura',
  prestigeTag: 'Prestige Tag',
};

interface TitleScreenProps {
  selectedRole: Role;
  onSelectRole: (role: Role) => void;
  onPlay: () => void;
}

export function TitleScreen({ selectedRole, onSelectRole, onPlay }: TitleScreenProps) {
  const [profile, setProfile] = useState<PlayerProfile>(() =>
    accountStorageService.getProfile(),
  );
  const [activeTab, setActiveTab] = useState<HubTab>('play');
  const [mapNotice, setMapNotice] = useState<string | null>(null);
  const [hubNotice, setHubNotice] = useState<string | null>(null);

  useEffect(() => {
    setProfile(accountStorageService.getProfile());
  }, []);

  const nightmare = getNightmareProgress(profile.nightmareXp);
  const nightmarePct = Math.round(nightmare.progress01 * 100);
  const offeringActive = profile.pendingBloodOffering === 'cursed_reroll_plus';
  const offeringCost = BLOOD_OFFERINGS.cursed_reroll_plus.bloodKeyCost;
  const canToggleOffering = offeringActive || profile.bloodKeys >= offeringCost;
  const bounty = getWinStreakBounty(profile.winStreak);

  const equippedRoleItemId =
    selectedRole === 'survivor' ? profile.equippedSurvivorPerk : profile.equippedMonsterRelic;
  const equippedRoleItem = equippedRoleItemId ? getLoadoutItemById(equippedRoleItemId) : null;

  const handleToggleBloodOffering = useCallback(() => {
    const current = accountStorageService.getProfile();
    if (current.pendingBloodOffering === 'cursed_reroll_plus') {
      const refunded = accountStorageService.saveProfile({
        ...current,
        bloodKeys: current.bloodKeys + offeringCost,
        pendingBloodOffering: null,
      });
      setProfile(refunded);
      return;
    }

    const res = accountStorageService.activateBloodOffering('cursed_reroll_plus');
    if (res.ok) {
      setProfile(res.profile);
    }
  }, [offeringCost]);

  const handleUnlockContract = useCallback((contract: CursedContract) => {
    const current = accountStorageService.getProfile();
    if (isContractUnlocked(contract, current.unlockedContractIds)) return;

    if (contract.id === 'pact_of_the_abyss') {
      const res = accountStorageService.unlockVictoryVaultItem('vault_pact_of_the_abyss');
      if (res.ok) {
        setProfile(res.profile);
        setHubNotice(`${contract.name} unlocked.`);
      } else {
        setHubNotice(res.error);
      }
      return;
    }

    const currency = contract.unlockCurrency ?? 'soulShards';
    const cost = contract.unlockCost ?? 0;

    if (currency === 'bloodKeys') {
      if (current.bloodKeys < cost) {
        setHubNotice('Not enough Blood Keys.');
        return;
      }
      const next = accountStorageService.saveProfile({
        ...current,
        bloodKeys: current.bloodKeys - cost,
        unlockedContractIds: [...current.unlockedContractIds, contract.id],
      });
      setProfile(next);
      setHubNotice(`${contract.name} unlocked.`);
      return;
    }

    if (current.soulShards < cost) {
      setHubNotice('Not enough Soul Shards.');
      return;
    }
    const next = accountStorageService.saveProfile({
      ...current,
      soulShards: current.soulShards - cost,
      unlockedContractIds: [...current.unlockedContractIds, contract.id],
    });
    setProfile(next);
    setHubNotice(`${contract.name} unlocked.`);
  }, []);

  const handleLoadoutAction = useCallback((item: LoadoutItemDef, unlocked: boolean, equipped: boolean) => {
    if (!unlocked) {
      const res = accountStorageService.unlockLoadoutItem(item.id);
      if (!res.ok) {
        setHubNotice(res.error);
        return;
      }
      const equippedRes = accountStorageService.equipLoadoutItem(item.id);
      setProfile(equippedRes.ok ? equippedRes.profile : res.profile);
      setHubNotice(`${item.name} unlocked and equipped.`);
      return;
    }

    if (equipped) {
      const res =
        item.slot === 'survivorPerk'
          ? accountStorageService.equipSurvivorPerk(null)
          : accountStorageService.equipMonsterRelic(null);
      if (res.ok) {
        setProfile(res.profile);
        setHubNotice(`${item.name} unequipped.`);
      }
      return;
    }

    const res = accountStorageService.equipLoadoutItem(item.id);
    if (res.ok) {
      setProfile(res.profile);
      setHubNotice(`${item.name} equipped.`);
    } else {
      setHubNotice(res.error);
    }
  }, []);

  const handleEquipCosmetic = useCallback(
    (category: CosmeticCategory, cosmeticId: string, currentlyEquipped: boolean) => {
      const res = accountStorageService.equipCosmetic(
        category,
        currentlyEquipped ? null : cosmeticId,
      );
      if (res.ok) {
        setProfile(res.profile);
      } else {
        setHubNotice(res.error);
      }
    },
    [],
  );

  const handleUnlockPrestigeTag = useCallback((vaultItemId: string, targetId: string) => {
    const res = accountStorageService.unlockVictoryVaultItem(vaultItemId);
    if (!res.ok) {
      setHubNotice(res.error);
      return;
    }
    const equippedRes = accountStorageService.equipCosmetic('prestigeTag', targetId);
    setProfile(equippedRes.ok ? equippedRes.profile : res.profile);
    setHubNotice('Prestige tag unlocked and equipped.');
  }, []);

  const prestigeItems = VICTORY_VAULT_ITEMS.filter((item) => item.kind === 'prestige_tag');

  return (
    <div className="absolute inset-0 z-30 flex flex-col overflow-hidden bg-[#060910]/94 text-slate-100">
      {/* Persistent Top Profile Header */}
      <header
        data-testid="title-meta-strip"
        className="shrink-0 w-full px-3.5 py-2.5 bg-[#090f1d] border-b border-white/10"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2">
            <span className="truncate max-w-[105px] text-xs font-extrabold tracking-wide text-white">
              {profile.callsign}
            </span>
            <span className="text-[11px] font-bold text-slate-400 shrink-0 tabular-nums">
              · LV.{nightmare.level}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 text-[11px] font-bold tabular-nums">
            <span title="Soul Shards" className="text-amber-300 whitespace-nowrap">
              <span className="text-[10px] text-amber-400/80 mr-1">Shards</span>
              {profile.soulShards}
            </span>
            <span title="Blood Keys" className="text-rose-300 whitespace-nowrap">
              <span className="text-[10px] text-rose-400/80 mr-1">Keys</span>
              {profile.bloodKeys}
            </span>
            {profile.winStreak > 0 && (
              <span className="text-orange-300 whitespace-nowrap flex items-center gap-1">
                <span>🔥 {profile.winStreak}</span>
                {bounty.isBountyActive && (
                  <span className="px-1 py-0.5 rounded bg-rose-600 text-[9px] font-black text-white">
                    BOUNTY
                  </span>
                )}
              </span>
            )}
          </div>
        </div>

        {/* Compact Nightmare XP Progress Bar */}
        <div className="mt-1.5 flex items-center gap-2">
          <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-rose-500 transition-[width] duration-200"
              style={{ width: `${Math.max(4, nightmarePct)}%` }}
            />
          </div>
          <span className="text-[10px] font-mono-num text-slate-400 shrink-0 whitespace-nowrap">
            {nightmare.currentLevelXp}/{nightmare.xpForNextLevel} XP
          </span>
        </div>
      </header>

      {/* Scrollable Hub Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3">
        {activeTab === 'play' && (
          <div className="flex flex-col gap-3 min-h-full justify-between">
            {/* Compact Title & Map Selector */}
            <div className="flex flex-col gap-3">
              <div className="text-center pt-0.5">
                <h1 className="font-display text-3xl font-bold tracking-[0.09em] text-white leading-none">
                  YOU&apos;RE <span className="text-[#ff2a55]">NOT</span> ALONE
                </h1>
                <p className="mt-1 text-[11px] font-medium text-slate-400">
                  Fortify by night · Loot the woods · Survive until dawn
                </p>
              </div>

              {/* Map Selector */}
              <section aria-label="Map Selector" className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-300">
                  <span>Select Map</span>
                  <span className="text-slate-500 font-medium">1 Active Sector</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMapNotice(null)}
                    aria-pressed="true"
                    className="flex flex-col justify-between text-left p-2.5 rounded-xl bg-[#0d1729] border border-sky-500/70 min-h-[76px] cursor-pointer active:scale-[0.98] transition-transform"
                  >
                    <div>
                      <div className="text-[10px] font-bold text-sky-400">Selected</div>
                      <div className="mt-0.5 text-xs font-extrabold text-white leading-tight">
                        Mansion &amp; Cursed Woods
                      </div>
                    </div>
                    <div className="mt-1.5 text-[10px] text-slate-400">
                      4 Rooms · Loot Woods
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMapNotice('Abandoned Asylum unlocks in an upcoming update.')}
                    className="flex flex-col justify-between text-left p-2.5 rounded-xl bg-[#0b101b] border border-white/10 opacity-75 min-h-[76px] cursor-pointer active:scale-[0.98] transition-transform"
                  >
                    <div>
                      <div className="text-[10px] font-bold text-slate-500">Coming Soon</div>
                      <div className="mt-0.5 text-xs font-bold text-slate-300 leading-tight">
                        Abandoned Asylum
                      </div>
                    </div>
                    <div className="mt-1.5 text-[10px] text-slate-500">
                      Locked Sector
                    </div>
                  </button>
                </div>

                {mapNotice && (
                  <p className="text-[11px] text-amber-300 font-medium">{mapNotice}</p>
                )}
              </section>
            </div>

            {/* Match Controls */}
            <div className="flex flex-col gap-2.5 pt-1">
              <RoleToggle selectedRole={selectedRole} onSelectRole={onSelectRole} />

              {/* 1-Line Equipped Perk/Relic Readout */}
              <button
                type="button"
                onClick={() => {
                  setHubNotice(null);
                  setActiveTab('inventory');
                }}
                className="w-full flex items-center justify-between gap-2 px-3 min-h-[44px] py-2 rounded-xl bg-[#0d1424] border border-white/10 hover:border-white/25 text-left cursor-pointer active:scale-[0.99] transition-transform"
              >
                <span className="truncate text-[11px] font-semibold text-slate-300">
                  {selectedRole === 'survivor' ? 'Equipped Perk: ' : 'Equipped Relic: '}
                  <span className={equippedRoleItem ? 'text-white font-bold' : 'text-slate-500'}>
                    {equippedRoleItem ? equippedRoleItem.name : 'None'}
                  </span>
                </span>
                <span className="text-[11px] font-bold text-sky-400 shrink-0 whitespace-nowrap">
                  Change
                </span>
              </button>

              {/* Blood Offering Toggle */}
              <button
                type="button"
                data-testid="blood-offering-toggle"
                disabled={!canToggleOffering}
                aria-pressed={offeringActive}
                onClick={handleToggleBloodOffering}
                className={`w-full flex items-center justify-between gap-2 px-3 min-h-[44px] py-2 rounded-xl border text-[11px] font-bold tracking-wide transition-colors ${
                  offeringActive
                    ? 'bg-rose-950/90 border-rose-500 text-rose-100 cursor-pointer'
                    : canToggleOffering
                      ? 'bg-[#0d1424] border-rose-500/35 text-slate-200 hover:border-rose-400/70 cursor-pointer'
                      : 'bg-[#0b101c] border-white/10 text-slate-500 cursor-not-allowed opacity-65'
                }`}
              >
                <span className="truncate">
                  Blood Offering: Cursed Reroll+ (1 Blood Key)
                </span>
                <span
                  className={`shrink-0 text-[10px] font-extrabold whitespace-nowrap ${
                    offeringActive
                      ? 'text-rose-300'
                      : canToggleOffering
                        ? 'text-slate-300'
                        : 'text-slate-500'
                  }`}
                >
                  {offeringActive ? 'ACTIVE' : 'OFF'}
                </span>
              </button>

              {/* Primary PLAY CTA */}
              <button
                type="button"
                data-start="true"
                onClick={onPlay}
                className="w-full min-h-[54px] py-3.5 px-6 rounded-2xl font-display text-2xl font-bold tracking-[0.14em] text-white bg-[#d91e3b] hover:bg-[#eb2646] active:scale-[0.98] transition-transform cursor-pointer btn-play-pulse"
              >
                PLAY
              </button>

              <p className="text-[11px] font-medium text-slate-400 text-center whitespace-nowrap">
                4 Survivors vs 1 Monster · Drag / WASD · Tap Room
              </p>
            </div>
          </div>
        )}

        {activeTab === 'inventory' && (
          <div className="flex flex-col gap-4 pb-2">
            {hubNotice && (
              <div className="px-3 py-2 rounded-lg bg-[#0f172a] border border-white/15 text-[11px] font-semibold text-amber-300 flex items-center justify-between gap-2">
                <span className="truncate">{hubNotice}</span>
                <button
                  type="button"
                  onClick={() => setHubNotice(null)}
                  className="text-slate-400 hover:text-white text-xs font-bold shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* 1-Slot Loadout */}
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-extrabold tracking-wide text-white">
                  1-Slot Loadout
                </h2>
                <span className="text-[11px] text-slate-400">1 Survivor Perk · 1 Monster Relic</span>
              </div>

              <div className="flex flex-col gap-2">
                {LOADOUT_CATALOG.map((item) => {
                  const unlocked = profile.unlockedLoadoutIds.includes(item.id);
                  const equipped =
                    item.slot === 'survivorPerk'
                      ? profile.equippedSurvivorPerk === item.id
                      : profile.equippedMonsterRelic === item.id;
                  const canAfford = profile.soulShards >= item.shardCost;

                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[#0d1424] border border-white/10"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-bold text-slate-400">
                          {item.role === 'survivor' ? 'Survivor Perk' : 'Monster Relic'}
                        </div>
                        <div className="text-xs font-extrabold text-white truncate">
                          {item.name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400 leading-snug">
                          {item.summary}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={!unlocked && !canAfford}
                        onClick={() => handleLoadoutAction(item, unlocked, equipped)}
                        className={`shrink-0 min-h-[40px] px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap transition-transform active:scale-95 ${
                          equipped
                            ? 'bg-emerald-600 text-white cursor-pointer'
                            : unlocked
                              ? 'bg-sky-600 hover:bg-sky-500 text-white cursor-pointer'
                              : canAfford
                                ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        {equipped
                          ? 'EQUIPPED'
                          : unlocked
                            ? 'EQUIP'
                            : `UNLOCK · ${item.shardCost}`}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Cursed Contracts Deck */}
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-extrabold tracking-wide text-white">
                  Cursed Contracts Deck
                </h2>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {CURSED_CONTRACTS.filter((c) => isContractUnlocked(c, profile.unlockedContractIds)).length}
                  /{CURSED_CONTRACTS.length} Owned
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {CURSED_CONTRACTS.map((contract) => {
                  const rarity = CONTRACT_RARITIES[contract.rarity];
                  const owned = isContractUnlocked(contract, profile.unlockedContractIds);
                  const cost = contract.unlockCost ?? 0;
                  const isKeys = contract.unlockCurrency === 'bloodKeys';
                  const canAfford = isKeys
                    ? profile.bloodKeys >= cost
                    : profile.soulShards >= cost;

                  return (
                    <div
                      key={contract.id}
                      style={{ borderColor: owned ? `${rarity.accentColor}88` : 'rgba(255,255,255,0.1)' }}
                      className="flex flex-col justify-between p-2.5 rounded-xl bg-[#0d1424] border"
                    >
                      <div>
                        <div
                          style={{ color: rarity.accentColor }}
                          className="text-[10px] font-extrabold tracking-wide"
                        >
                          {rarity.label}
                        </div>
                        <div className="mt-0.5 text-xs font-extrabold text-white leading-tight">
                          {contract.name}
                        </div>
                        <div className="mt-1.5 flex flex-col gap-0.5 text-[10px] leading-snug">
                          <span className="text-emerald-400 font-semibold">+ {contract.boonText}</span>
                          <span className="text-rose-400 font-semibold">- {contract.curseText}</span>
                        </div>
                      </div>

                      <div className="mt-2 pt-1.5 border-t border-white/10">
                        {owned ? (
                          <div className="text-[10px] font-extrabold text-emerald-300 tracking-wide">
                            OWNED
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={!canAfford}
                            onClick={() => handleUnlockContract(contract)}
                            className={`w-full min-h-[36px] px-2 py-1 rounded-lg text-[10px] font-extrabold whitespace-nowrap transition-transform active:scale-95 ${
                              canAfford
                                ? isKeys
                                  ? 'bg-rose-600 hover:bg-rose-500 text-white cursor-pointer'
                                  : 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                            }`}
                          >
                            UNLOCK · {cost} {isKeys ? 'Keys' : 'Shards'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'vault' && (
          <div className="flex flex-col gap-4 pb-2">
            {hubNotice && (
              <div className="px-3 py-2 rounded-lg bg-[#0f172a] border border-white/15 text-[11px] font-semibold text-amber-300 flex items-center justify-between gap-2">
                <span className="truncate">{hubNotice}</span>
                <button
                  type="button"
                  onClick={() => setHubNotice(null)}
                  className="text-slate-400 hover:text-white text-xs font-bold shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Nightmare Level Overview */}
            <section className="p-3 rounded-xl bg-[#0d1424] border border-white/10">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-slate-400 font-medium">Nightmare Progression</div>
                  <div className="text-base font-extrabold text-white tabular-nums">
                    Level {nightmare.level}
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="text-xs font-bold text-rose-300">{nightmare.totalXp} Total XP</div>
                  <div className="text-[10px] text-slate-400">
                    {nightmare.xpForNextLevel - nightmare.currentLevelXp} XP to LV.{nightmare.level + 1}
                  </div>
                </div>
              </div>
              <div className="mt-2 h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-rose-500 transition-[width] duration-200"
                  style={{ width: `${Math.max(4, nightmarePct)}%` }}
                />
              </div>
            </section>

            {/* Nightmare XP Cosmetic Milestones */}
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-extrabold tracking-wide text-white">
                  Nightmare Milestones
                </h2>
                <span className="text-[11px] text-slate-400">Door · Trails · Auras</span>
              </div>

              <div className="flex flex-col gap-2">
                {NIGHTMARE_COSMETIC_MILESTONES.map((item) => {
                  const unlocked =
                    profile.unlockedCosmeticIds.includes(item.id) ||
                    nightmare.level >= item.unlockLevel;
                  const equipped = profile.equippedCosmetics[item.category] === item.id;

                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[#0d1424] border border-white/10"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span
                          style={{ backgroundColor: item.accentColor }}
                          className="w-3 h-8 rounded shrink-0"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold text-slate-400">
                            {COSMETIC_CATEGORY_LABELS[item.category]} · LV.{item.unlockLevel}
                          </div>
                          <div className="text-xs font-extrabold text-white truncate">
                            {item.name}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {item.description}
                          </div>
                        </div>
                      </div>

                      {unlocked ? (
                        <button
                          type="button"
                          onClick={() => handleEquipCosmetic(item.category, item.id, equipped)}
                          className={`shrink-0 min-h-[40px] px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap cursor-pointer transition-transform active:scale-95 ${
                            equipped
                              ? 'bg-emerald-600 text-white'
                              : 'bg-sky-600 hover:bg-sky-500 text-white'
                          }`}
                        >
                          {equipped ? 'EQUIPPED' : 'EQUIP'}
                        </button>
                      ) : (
                        <span className="shrink-0 text-[10px] font-bold text-slate-500 whitespace-nowrap">
                          LV.{item.unlockLevel}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Victory Vault Prestige Tags */}
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-extrabold tracking-wide text-white">
                  Victory Vault Tags
                </h2>
                <span className="text-[11px] text-rose-300 tabular-nums">
                  {profile.bloodKeys} Keys
                </span>
              </div>

              <div className="flex flex-col gap-2">
                {prestigeItems.map((item) => {
                  const unlocked = profile.unlockedCosmeticIds.includes(item.targetId);
                  const equipped = profile.equippedCosmetics.prestigeTag === item.targetId;
                  const canAfford = profile.bloodKeys >= item.bloodKeyCost;

                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[#0d1424] border border-white/10"
                    >
                      <div className="min-w-0 flex-1">
                        <div style={{ color: item.accentColor }} className="text-xs font-extrabold">
                          {item.name}
                        </div>
                        <div className="text-[10px] text-slate-400 leading-snug">
                          {item.description}
                        </div>
                      </div>

                      {unlocked ? (
                        <button
                          type="button"
                          onClick={() =>
                            handleEquipCosmetic('prestigeTag', item.targetId, equipped)
                          }
                          className={`shrink-0 min-h-[40px] px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap cursor-pointer transition-transform active:scale-95 ${
                            equipped
                              ? 'bg-emerald-600 text-white'
                              : 'bg-sky-600 hover:bg-sky-500 text-white'
                          }`}
                        >
                          {equipped ? 'EQUIPPED' : 'EQUIP'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => handleUnlockPrestigeTag(item.id, item.targetId)}
                          className={`shrink-0 min-h-[40px] px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap transition-transform active:scale-95 ${
                            canAfford
                              ? 'bg-rose-600 hover:bg-rose-500 text-white cursor-pointer'
                              : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          }`}
                        >
                          UNLOCK · {item.bloodKeyCost} Keys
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

      {/* Fixed Bottom 3-Tab Navigation Bar */}
      <nav
        aria-label="Main Menu Tabs"
        className="shrink-0 grid grid-cols-3 border-t border-white/10 bg-[#080c16]"
      >
        {(
          [
            { id: 'play', label: 'PLAY' },
            { id: 'inventory', label: 'INVENTORY' },
            { id: 'vault', label: 'VAULT' },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setHubNotice(null);
                setActiveTab(tab.id);
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[52px] py-2.5 px-2 text-xs font-extrabold tracking-wider whitespace-nowrap transition-colors cursor-pointer relative ${
                isActive
                  ? 'text-white bg-[#101829]'
                  : 'text-slate-400 hover:text-slate-200 bg-transparent'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-4 right-4 h-0.5 bg-rose-500"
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
