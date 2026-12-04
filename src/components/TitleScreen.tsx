import React, { useCallback, useEffect, useState } from 'react';
import {
  BLOOD_OFFERINGS,
  ROOM_UPGRADE_MAX_LEVEL,
  getBlackMarketGearById,
  getWinStreakBounty,
} from '../game/metaProgression';
import type { Role } from '../game/types';
import {
  accountStorageService,
  getXpForNextLevel,
  type PlayerProfile,
} from '../services/accountStorage';
import { ShieldIcon, SkullIcon } from './Icons';
import {
  BloodKeyCratesTab,
  EmeraldGeomIcon,
  KeyGeomIcon,
  MenuBlackMarketTab,
  ShardGeomIcon,
  SoulShardUpgradesTab,
} from './MainMenuShopTabs';
import { MonsterMenuTheme } from '../monster/MonsterMenuTheme';

type HubTab = 'play' | 'crates' | 'upgrades' | 'market';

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

  useEffect(() => {
    setProfile(accountStorageService.getProfile());
  }, []);

  const xpRequired = getXpForNextLevel(profile.level);
  const xpPct = Math.min(100, Math.round((profile.xp / Math.max(1, xpRequired)) * 100));
  const offeringActive = profile.pendingBloodOffering === 'cursed_reroll_plus';
  const offeringCost = BLOOD_OFFERINGS.cursed_reroll_plus.bloodKeyCost;
  const canToggleOffering = offeringActive || profile.bloodKeys >= offeringCost;
  const bounty = getWinStreakBounty(profile.winStreak);

  const equippedWeapon = profile.equippedGear.weapon
    ? getBlackMarketGearById(profile.equippedGear.weapon)
    : null;
  const equippedWearable = profile.equippedGear.wearable
    ? getBlackMarketGearById(profile.equippedGear.wearable)
    : null;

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

  if (selectedRole === 'monster') {
    return (
      <MonsterMenuTheme
        profile={profile}
        onProfileChange={setProfile}
        selectedRole={selectedRole}
        onSelectRole={onSelectRole}
        onPlay={onPlay}
      />
    );
  }

  return (
    <div className="absolute inset-0 z-30 flex flex-col overflow-hidden bg-[#060910]/96 text-slate-100">
      {/* Persistent Top Profile & 3-Currency Header */}
      <header
        data-testid="title-meta-strip"
        className="shrink-0 w-full px-3.5 py-2.5 bg-[#090f1d] border-b border-white/10"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-1.5">
            <span className="truncate max-w-[92px] text-xs font-extrabold tracking-wide text-white">
              {profile.callsign}
            </span>
            <span className="text-[11px] font-bold text-sky-300 shrink-0 tabular-nums whitespace-nowrap">
              · LV.{profile.level}
            </span>
            {profile.winStreak > 0 && (
              <span className="text-[10px] font-extrabold text-orange-300 shrink-0 tabular-nums whitespace-nowrap">
                · {profile.winStreak}W{bounty.isBountyActive ? ' BOUNTY' : ''}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0 text-[11px] font-extrabold tabular-nums">
            <span
              title="Soul Shards"
              className="inline-flex items-center gap-1 text-amber-300 whitespace-nowrap"
            >
              <ShardGeomIcon className="w-3.5 h-3.5" />
              {profile.soulShards}
            </span>
            <span
              title="Blood Keys"
              className="inline-flex items-center gap-1 text-rose-300 whitespace-nowrap"
            >
              <KeyGeomIcon className="w-3.5 h-3.5" />
              {profile.bloodKeys}
            </span>
            <span
              title="Emeralds"
              className="inline-flex items-center gap-1 text-emerald-300 whitespace-nowrap"
            >
              <EmeraldGeomIcon className="w-3.5 h-3.5" />
              {profile.emeralds}
            </span>
          </div>
        </div>

        {/* Account Level XP Bar (governs Room Upgrade level caps) */}
        <div className="mt-1.5 flex items-center gap-2">
          <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-sky-400 transition-[width] duration-200"
              style={{ width: `${Math.max(4, xpPct)}%` }}
            />
          </div>
          <span className="text-[10px] font-mono-num text-slate-400 shrink-0 whitespace-nowrap">
            {profile.xp}/{xpRequired} XP
          </span>
        </div>
      </header>

      {/* Scrollable Hub Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 pt-3 pb-24">
        {activeTab === 'play' && (
          <div className="flex flex-col gap-3 min-h-full justify-between">
            <div className="flex flex-col gap-3">
              <div className="text-center pt-0.5">
                <h1 className="font-display text-3xl font-bold tracking-[0.09em] text-white leading-none">
                  YOU&apos;RE <span className="text-[#ff2a55]">NOT</span> ALONE
                </h1>
                <p className="mt-1 text-[11px] font-medium text-slate-400">
                  Fortify by night · Extract Emeralds on victory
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
                    <div className="mt-1.5 text-[10px] text-slate-500">Locked Sector</div>
                  </button>
                </div>

                {mapNotice && (
                  <p className="text-[11px] text-amber-300 font-medium">{mapNotice}</p>
                )}
              </section>

              {/* Quick Loadout & Starting Room Summary */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('upgrades')}
                  className="flex flex-col text-left p-2.5 rounded-xl bg-[#0c1324] border border-white/10 hover:border-amber-400/45 cursor-pointer active:scale-[0.98] transition-transform"
                >
                  <span className="text-[10px] font-bold text-amber-300">Room Start</span>
                  <span className="mt-0.5 text-[11px] font-extrabold text-white tabular-nums truncate">
                    Bed Lv.{profile.roomUpgrades.bed} · Door Lv.{profile.roomUpgrades.door}
                  </span>
                  <span className="mt-0.5 text-[10px] text-slate-400">
                    Max Lv.{ROOM_UPGRADE_MAX_LEVEL} in Upgrades
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('market')}
                  className="flex flex-col text-left p-2.5 rounded-xl bg-[#0c1324] border border-white/10 hover:border-emerald-400/45 cursor-pointer active:scale-[0.98] transition-transform"
                >
                  <span className="text-[10px] font-bold text-emerald-300">2-Slot Gear</span>
                  <span className="mt-0.5 text-[11px] font-extrabold text-white truncate">
                    {equippedWeapon ? equippedWeapon.name : 'No Weapon'}
                  </span>
                  <span className="mt-0.5 text-[10px] text-slate-400 truncate">
                    {equippedWearable ? equippedWearable.name : 'No Wearable'}
                  </span>
                </button>
              </div>
            </div>

            {/* Match Controls */}
            <div className="flex flex-col gap-2.5 pt-1">
              <RoleToggle selectedRole={selectedRole} onSelectRole={onSelectRole} />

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

        {activeTab === 'crates' && (
          <BloodKeyCratesTab profile={profile} onProfileChange={setProfile} />
        )}

        {activeTab === 'upgrades' && (
          <SoulShardUpgradesTab profile={profile} onProfileChange={setProfile} />
        )}

        {activeTab === 'market' && (
          <MenuBlackMarketTab profile={profile} onProfileChange={setProfile} />
        )}
      </div>

      {/* Fixed Bottom 4-Tab Navigation Bar */}
      <nav
        aria-label="Main Menu Tabs"
        className="shrink-0 grid grid-cols-4 border-t border-white/10 bg-[#080c16]"
      >
        {(
          [
            { id: 'play', label: 'PLAY', accent: 'bg-rose-500' },
            { id: 'crates', label: 'CRATES', accent: 'bg-rose-500' },
            { id: 'upgrades', label: 'UPGRADES', accent: 'bg-amber-400' },
            { id: 'market', label: 'MARKET', accent: 'bg-emerald-400' },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`menu-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[52px] py-2.5 px-1 text-[11px] font-extrabold tracking-wider whitespace-nowrap transition-colors cursor-pointer relative ${
                isActive
                  ? 'text-white bg-[#101829]'
                  : 'text-slate-400 hover:text-slate-200 bg-transparent'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className={`absolute top-0 left-3 right-3 h-0.5 ${tab.accent}`}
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
