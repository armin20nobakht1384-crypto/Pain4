import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CURSED_CONTRACTS,
  isContractUnlocked,
  type CursedContract,
} from '../game/cursedContracts';
import {
  BLACK_MARKET_GEAR_CATALOG,
  GACHA_CRATE_LIST,
  MENU_BLACK_MARKET_CONVERSION_LIST,
  NIGHTMARE_COSMETIC_MILESTONES,
  ROOM_UPGRADE_CATALOG,
  ROOM_UPGRADE_MAX_LEVEL,
  ROOM_UPGRADE_TIERS,
  SOUL_SHARD_IAP_PACKS,
  SOUL_SHARD_SKINS,
  getBlackMarketGearById,
  getDirectCardBloodKeyPrice,
  getNextRoomUpgradeInfo,
  mapContractRarityToCardRarity,
  type BlackMarketGearDef,
  type BlackMarketGearId,
  type BlackMarketGearSlot,
  type CardRarity,
  type CosmeticCategory,
  type EmeraldConversionId,
  type GachaCrateDef,
  type GachaCrateId,
  type GachaRollResult,
  type RoomUpgradeItemId,
} from '../game/metaProgression';
import { accountStorageService, type PlayerProfile } from '../services/accountStorage';

const RARITY_STYLES: Record<
  CardRarity,
  { label: string; color: string; border: string; bg: string }
> = {
  common: {
    label: 'COMMON',
    color: '#94a3b8',
    border: 'rgba(148, 163, 184, 0.35)',
    bg: 'rgba(148, 163, 184, 0.12)',
  },
  rare: {
    label: 'RARE',
    color: '#38bdf8',
    border: 'rgba(56, 189, 248, 0.5)',
    bg: 'rgba(56, 189, 248, 0.12)',
  },
  epic: {
    label: 'EPIC',
    color: '#c084fc',
    border: 'rgba(192, 132, 252, 0.55)',
    bg: 'rgba(192, 132, 252, 0.12)',
  },
  legendary: {
    label: 'LEGENDARY',
    color: '#f59e0b',
    border: 'rgba(245, 158, 11, 0.65)',
    bg: 'rgba(245, 158, 11, 0.14)',
  },
};

const SKIN_CATEGORY_LABELS: Record<Exclude<CosmeticCategory, 'prestigeTag'>, string> = {
  doorSkin: 'Door Skin',
  bloodBaitTrail: 'Bait Trail',
  monsterAura: 'Monster Aura',
};

// ============================================================================
// Minimalist Geometric Inline SVGs (Zero External Image Assets)
// ============================================================================

export function ShardGeomIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <polygon
        points="8,1 13.5,6.5 8,15 2.5,6.5"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M8 1V15M2.5 6.5H13.5" stroke="currentColor" strokeWidth="1" strokeOpacity="0.65" />
    </svg>
  );
}

export function KeyGeomIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <circle cx="5.5" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M8.7 8H14.5M12 8V10.5M14.2 8V10"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function EmeraldGeomIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <polygon
        points="5,1.5 11,1.5 14,5.5 14,10.5 11,14.5 5,14.5 2,10.5 2,5.5"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <polygon
        points="6.2,4.2 9.8,4.2 11.2,6.5 11.2,9.5 9.8,11.8 6.2,11.8 4.8,9.5 4.8,6.5"
        stroke="currentColor"
        strokeWidth="1"
        strokeOpacity="0.6"
      />
    </svg>
  );
}

function CrateGeomIcon({ crateId, color }: { crateId: GachaCrateId; color: string }) {
  if (crateId === 'wooden') {
    return (
      <svg viewBox="0 0 36 36" fill="none" className="w-9 h-9 shrink-0" aria-hidden="true">
        <rect x="4" y="8" width="28" height="22" rx="3" stroke={color} strokeWidth="2" fill={color} fillOpacity="0.12" />
        <path d="M4 15H32M11 8V30M25 8V30" stroke={color} strokeWidth="1.4" strokeOpacity="0.7" />
        <rect x="15" y="13" width="6" height="5" rx="1" fill={color} />
      </svg>
    );
  }
  if (crateId === 'iron') {
    return (
      <svg viewBox="0 0 36 36" fill="none" className="w-9 h-9 shrink-0" aria-hidden="true">
        <polygon
          points="7,6 29,6 33,12 33,28 29,31 7,31 3,28 3,12"
          stroke={color}
          strokeWidth="2"
          fill={color}
          fillOpacity="0.14"
        />
        <path d="M3 14H33M18 14V31" stroke={color} strokeWidth="1.5" strokeOpacity="0.7" />
        <polygon points="18,11 22,15 18,19 14,15" fill={color} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 36 36" fill="none" className="w-9 h-9 shrink-0" aria-hidden="true">
      <polygon
        points="18,3 32,11 32,26 18,33 4,26 4,11"
        stroke={color}
        strokeWidth="2"
        fill={color}
        fillOpacity="0.16"
      />
      <polygon points="18,9 26,18 18,27 10,18" stroke={color} strokeWidth="1.5" fill={color} fillOpacity="0.25" />
      <circle cx="18" cy="18" r="2.5" fill={color} />
    </svg>
  );
}

function RoomItemGeomIcon({ itemId, color }: { itemId: RoomUpgradeItemId; color: string }) {
  if (itemId === 'bed') {
    return (
      <svg viewBox="0 0 32 32" fill="none" className="w-8 h-8 shrink-0" aria-hidden="true">
        <rect x="3" y="14" width="26" height="10" rx="2" stroke={color} strokeWidth="1.8" fill={color} fillOpacity="0.14" />
        <rect x="6" y="10" width="8" height="4" rx="1" stroke={color} strokeWidth="1.5" />
        <path d="M5 24V27M27 24V27" stroke={color} strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 32 32" fill="none" className="w-8 h-8 shrink-0" aria-hidden="true">
      <rect x="7" y="4" width="18" height="24" rx="2" stroke={color} strokeWidth="1.8" fill={color} fillOpacity="0.14" />
      <path d="M7 11H25M7 21H25" stroke={color} strokeWidth="1.2" strokeOpacity="0.7" />
      <circle cx="21" cy="16" r="1.8" fill={color} />
    </svg>
  );
}

function GearGeomIcon({ gearId, color }: { gearId: BlackMarketGearId; color: string }) {
  if (gearId === 'speed_boots') {
    return (
      <svg viewBox="0 0 32 32" fill="none" className="w-7 h-7 shrink-0" aria-hidden="true">
        <path
          d="M9 6H17V17L25 20V25H7V18L9 6Z"
          stroke={color}
          strokeWidth="1.8"
          strokeLinejoin="round"
          fill={color}
          fillOpacity="0.15"
        />
        <path d="M4 11H7M3 15H6" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (gearId === 'armored_vest') {
    return (
      <svg viewBox="0 0 32 32" fill="none" className="w-7 h-7 shrink-0" aria-hidden="true">
        <path
          d="M10 5L13 8H19L22 5L26 9L24 14V26H8V14L6 9L10 5Z"
          stroke={color}
          strokeWidth="1.8"
          strokeLinejoin="round"
          fill={color}
          fillOpacity="0.15"
        />
        <path d="M12 14H20M12 19H20" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (gearId === 'shotgun') {
    return (
      <svg viewBox="0 0 32 32" fill="none" className="w-7 h-7 shrink-0" aria-hidden="true">
        <path
          d="M4 17H28V20H18L15 24H10L11 20H4V17Z"
          stroke={color}
          strokeWidth="1.8"
          strokeLinejoin="round"
          fill={color}
          fillOpacity="0.18"
        />
        <path d="M10 14H25" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 32 32" fill="none" className="w-7 h-7 shrink-0" aria-hidden="true">
      <path
        d="M3 15H29V18H21L22 24H18L17 18H11L9 23H5L6 18H3V15Z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinejoin="round"
        fill={color}
        fillOpacity="0.18"
      />
      <path d="M13 12H20" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

// ============================================================================
// Shared Notice Banner
// ============================================================================

function NoticeBanner({ message, onDismiss }: { message: string | null; onDismiss: () => void }) {
  if (!message) return null;
  return (
    <div
      role="status"
      className="px-3 py-2 rounded-lg bg-[#0f172a] border border-white/15 text-[11px] font-semibold text-amber-300 flex items-center justify-between gap-2"
    >
      <span className="truncate">{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        className="text-slate-400 hover:text-white text-[11px] font-bold shrink-0 cursor-pointer whitespace-nowrap"
      >
        Dismiss
      </button>
    </div>
  );
}

// ============================================================================
// 1. BLOOD KEY CRATE TAB (3 Crates + Open Animation/Popup + Direct Card Prices)
// ============================================================================

interface BloodKeyCratesTabProps {
  profile: PlayerProfile;
  onProfileChange: (next: PlayerProfile) => void;
}

export function BloodKeyCratesTab({ profile, onProfileChange }: BloodKeyCratesTabProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [openingCrate, setOpeningCrate] = useState<GachaCrateDef | null>(null);
  const [rollPhase, setRollPhase] = useState<'idle' | 'shaking' | 'revealed'>('idle');
  const [rollResult, setRollResult] = useState<GachaRollResult | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleOpenCrate = useCallback(
    (crate: GachaCrateDef) => {
      const res = accountStorageService.openGachaCrate(crate.id);
      if (!res.ok) {
        setNotice(res.error);
        return;
      }
      setNotice(null);
      onProfileChange(res.profile);
      setOpeningCrate(crate);
      setRollResult(res.result);
      setRollPhase('shaking');

      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      timerRef.current = window.setTimeout(
        () => {
          setRollPhase('revealed');
          timerRef.current = null;
        },
        reducedMotion ? 80 : 560,
      );
    },
    [onProfileChange],
  );

  const handleCloseModal = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setRollPhase('idle');
    setOpeningCrate(null);
    setRollResult(null);
  }, []);

  const handleDirectBuy = useCallback(
    (contract: CursedContract) => {
      const res = accountStorageService.buyCardWithBloodKeys(contract.id);
      if (!res.ok) {
        setNotice(res.error);
        return;
      }
      onProfileChange(res.profile);
      setNotice(`Unlocked ${contract.name} for ${res.price} Blood Keys.`);
    },
    [onProfileChange],
  );

  const ownedCount = CURSED_CONTRACTS.filter((c) =>
    isContractUnlocked(c, profile.unlockedContractIds),
  ).length;

  return (
    <div className="flex flex-col gap-4 pb-2">
      <NoticeBanner message={notice} onDismiss={() => setNotice(null)} />

      {/* Gacha Crates Section */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-extrabold tracking-wide text-white">Blood Key Crates</h2>
            <p className="text-[10px] text-slate-400">
              Duplicate cards auto-convert into 20–100 Soul Shards
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-300 tabular-nums shrink-0 whitespace-nowrap">
            <KeyGeomIcon className="w-3.5 h-3.5" />
            {profile.bloodKeys} Keys
          </span>
        </div>

        <div className="flex flex-col gap-2">
          {GACHA_CRATE_LIST.map((crate) => {
            const canAfford = profile.bloodKeys >= crate.bloodKeyCost;
            return (
              <div
                key={crate.id}
                style={{ borderColor: `${crate.accentColor}55` }}
                className="flex flex-col gap-2.5 p-3 rounded-xl bg-[#0c1324] border"
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CrateGeomIcon crateId={crate.id} color={crate.accentColor} />
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-white truncate">{crate.name}</div>
                      <div className="text-[10px] text-slate-400 leading-snug">
                        {crate.id === 'blood'
                          ? 'Guaranteed Rare+ Contract · Zero Commons'
                          : crate.id === 'iron'
                            ? 'Boosted Rare & Epic odds'
                            : 'Standard Cursed Contract crate'}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid={`open-crate-${crate.id}`}
                    disabled={!canAfford}
                    onClick={() => handleOpenCrate(crate)}
                    className={`shrink-0 min-h-[40px] px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap inline-flex items-center gap-1.5 transition-transform active:scale-95 ${
                      canAfford
                        ? 'bg-rose-600 hover:bg-rose-500 text-white cursor-pointer'
                        : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <KeyGeomIcon className="w-3 h-3" />
                    <span>OPEN · {crate.bloodKeyCost}</span>
                  </button>
                </div>

                {/* Drop-rate badges */}
                <div
                  className="grid grid-cols-4 gap-1.5 pt-2 border-t border-white/10 text-center tabular-nums"
                  aria-label={`${crate.name} drop rates`}
                >
                  {(['common', 'rare', 'epic', 'legendary'] as const).map((rarityKey) => {
                    const pct = crate.odds[rarityKey];
                    const style = RARITY_STYLES[rarityKey];
                    return (
                      <div
                        key={rarityKey}
                        style={{
                          borderColor: pct > 0 ? style.border : 'rgba(255,255,255,0.06)',
                          backgroundColor: pct > 0 ? style.bg : 'rgba(15,23,42,0.45)',
                        }}
                        className="rounded-md border px-1 py-1"
                      >
                        <div
                          style={{ color: pct > 0 ? style.color : '#475569' }}
                          className="text-[9px] font-extrabold tracking-wide leading-none"
                        >
                          {style.label}
                        </div>
                        <div
                          className={`mt-0.5 text-[11px] font-bold leading-none ${
                            pct > 0 ? 'text-white' : 'text-slate-600'
                          }`}
                        >
                          {pct}%
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Direct Card Purchase Catalog (100 / 150 / 200 Blood Keys) */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-extrabold tracking-wide text-white">Direct Card Vault</h2>
            <p className="text-[10px] text-slate-400">
              Rare 100 · Epic 150 · Legendary 200 Keys
            </p>
          </div>
          <span className="text-[11px] font-bold text-slate-400 tabular-nums whitespace-nowrap">
            {ownedCount}/{CURSED_CONTRACTS.length} Owned
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {CURSED_CONTRACTS.map((contract) => {
            const cardRarity = mapContractRarityToCardRarity(contract.rarity);
            const rarityStyle = RARITY_STYLES[cardRarity];
            const owned = isContractUnlocked(contract, profile.unlockedContractIds);
            const directPrice = getDirectCardBloodKeyPrice(contract.rarity);
            const canAfford = directPrice !== null && profile.bloodKeys >= directPrice;

            return (
              <div
                key={contract.id}
                style={{ borderColor: owned ? rarityStyle.border : 'rgba(255,255,255,0.1)' }}
                className="flex flex-col justify-between p-2.5 rounded-xl bg-[#0c1324] border"
              >
                <div>
                  <div
                    style={{ color: rarityStyle.color }}
                    className="text-[10px] font-extrabold tracking-wide"
                  >
                    {rarityStyle.label}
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
                  ) : directPrice !== null ? (
                    <button
                      type="button"
                      data-testid={`direct-buy-${contract.id}`}
                      disabled={!canAfford}
                      onClick={() => handleDirectBuy(contract)}
                      className={`w-full min-h-[36px] px-2 py-1 rounded-lg text-[10px] font-extrabold whitespace-nowrap inline-flex items-center justify-center gap-1 transition-transform active:scale-95 tabular-nums ${
                        canAfford
                          ? 'bg-rose-600 hover:bg-rose-500 text-white cursor-pointer'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      <KeyGeomIcon className="w-3 h-3" />
                      <span>BUY · {directPrice}</span>
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Crate Open Animation & Result Popup */}
      {rollPhase !== 'idle' && openingCrate && rollResult && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Crate Opening Result"
          data-testid="crate-result-modal"
          className="absolute inset-0 z-50 flex items-center justify-center bg-black/82 px-4"
        >
          <div className="w-full max-w-[330px] rounded-2xl bg-[#0a1020] border border-white/15 p-4 text-center shadow-2xl">
            {rollPhase === 'shaking' ? (
              <div className="py-6 flex flex-col items-center gap-3">
                <div
                  style={{ borderColor: openingCrate.accentColor }}
                  className="w-20 h-20 rounded-2xl border-2 bg-[#0f182e] flex items-center justify-center animate-bounce"
                >
                  <CrateGeomIcon crateId={openingCrate.id} color={openingCrate.accentColor} />
                </div>
                <div className="text-sm font-extrabold tracking-wide text-white">
                  Unlocking {openingCrate.name}...
                </div>
                <div className="text-[11px] text-slate-400">Breaking seal</div>
              </div>
            ) : (
              (() => {
                const rarityStyle = RARITY_STYLES[rollResult.rolledRarity];
                const canOpenAgain = profile.bloodKeys >= openingCrate.bloodKeyCost;
                return (
                  <div className="flex flex-col gap-3">
                    <div className="text-[10px] font-bold tracking-wider text-slate-400">
                      {openingCrate.name.toUpperCase()} RESULT
                    </div>

                    <div
                      style={{
                        borderColor: rarityStyle.border,
                        backgroundColor: rarityStyle.bg,
                      }}
                      className="rounded-xl border p-3.5 text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          style={{ color: rarityStyle.color }}
                          className="text-[11px] font-extrabold tracking-wider"
                        >
                          {rarityStyle.label}
                        </span>
                        <span
                          className={`text-[10px] font-extrabold tracking-wide ${
                            rollResult.isDuplicate ? 'text-amber-300' : 'text-emerald-300'
                          }`}
                        >
                          {rollResult.isDuplicate ? 'DUPLICATE' : 'NEW CARD'}
                        </span>
                      </div>

                      <div className="mt-1 text-base font-extrabold text-white">
                        {rollResult.card.name}
                      </div>

                      <div className="mt-2 flex flex-col gap-1 text-[11px]">
                        <span className="text-emerald-300 font-semibold">
                          + {rollResult.card.boonText}
                        </span>
                        <span className="text-rose-300 font-semibold">
                          - {rollResult.card.curseText}
                        </span>
                      </div>
                    </div>

                    {rollResult.isDuplicate ? (
                      <div className="rounded-xl bg-amber-500/12 border border-amber-400/40 px-3 py-2.5 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-amber-200">
                          Duplicate Refund
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-extrabold text-amber-300 tabular-nums whitespace-nowrap">
                          <ShardGeomIcon className="w-3.5 h-3.5" />+
                          {rollResult.duplicateSoulShards} Soul Shards
                        </span>
                      </div>
                    ) : (
                      <div className="rounded-xl bg-emerald-500/12 border border-emerald-400/40 px-3 py-2 text-[11px] font-bold text-emerald-300">
                        Added permanently to your Cursed Contracts deck.
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        disabled={!canOpenAgain}
                        onClick={() => handleOpenCrate(openingCrate)}
                        className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap inline-flex items-center justify-center gap-1 transition-transform active:scale-95 ${
                          canOpenAgain
                            ? 'bg-rose-600 hover:bg-rose-500 text-white cursor-pointer'
                            : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        <KeyGeomIcon className="w-3.5 h-3.5" />
                        <span>AGAIN · {openingCrate.bloodKeyCost}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCloseModal}
                        className="min-h-[42px] px-3 py-2 rounded-xl text-xs font-extrabold bg-slate-800 hover:bg-slate-700 text-white whitespace-nowrap cursor-pointer transition-transform active:scale-95"
                      >
                        COLLECT
                      </button>
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 2. SOUL SHARD UPGRADE TAB (Room Items w/ Lv Cap + Skins + Watch Ad Hook)
// ============================================================================

interface SoulShardUpgradesTabProps {
  profile: PlayerProfile;
  onProfileChange: (next: PlayerProfile) => void;
}

export function SoulShardUpgradesTab({ profile, onProfileChange }: SoulShardUpgradesTabProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [watchingAd, setWatchingAd] = useState(false);

  const adStatus = accountStorageService.getWatchAdShardsStatus();

  const handleWatchAd = useCallback(async () => {
    if (watchingAd) return;
    setWatchingAd(true);
    setNotice(null);
    try {
      const res = await accountStorageService.watchAdForSoulShards();
      if (res.ok) {
        onProfileChange(res.profile);
        setNotice(`+${res.shardsAwarded} Soul Shards claimed (${res.status.remaining} left today).`);
      } else {
        setNotice(res.error);
      }
    } finally {
      setWatchingAd(false);
    }
  }, [onProfileChange, watchingAd]);

  const handleUpgradeRoom = useCallback(
    (itemId: RoomUpgradeItemId) => {
      const res = accountStorageService.upgradeRoomItem(itemId);
      if (!res.ok) {
        setNotice(res.error);
        return;
      }
      onProfileChange(res.profile);
      setNotice(`Upgraded ${itemId === 'bed' ? 'Starting Bed' : 'Starting Door'} to Lv.${res.newLevel}.`);
    },
    [onProfileChange],
  );

  const handleBuySkin = useCallback(
    (skinId: string, skinName: string) => {
      const res = accountStorageService.buySkinWithSoulShards(skinId);
      if (!res.ok) {
        setNotice(res.error);
        return;
      }
      onProfileChange(res.profile);
      setNotice(`Unlocked ${skinName}.`);
    },
    [onProfileChange],
  );

  const handleEquipSkin = useCallback(
    (category: Exclude<CosmeticCategory, 'prestigeTag'>, skinId: string, equipped: boolean) => {
      const res = accountStorageService.equipCosmetic(category, equipped ? null : skinId);
      if (!res.ok) {
        setNotice(res.error);
        return;
      }
      onProfileChange(res.profile);
    },
    [onProfileChange],
  );

  const handleIapPack = useCallback((packId: string) => {
    const res = accountStorageService.purchaseSoulShardIapPlaceholder(packId);
    if (!res.ok) {
      setNotice(res.error);
    }
  }, []);

  return (
    <div className="flex flex-col gap-4 pb-2">
      <NoticeBanner message={notice} onDismiss={() => setNotice(null)} />

      {/* Watch Ad (+40 SS, 5/day) Hook */}
      <section className="p-3 rounded-xl bg-[#0c1324] border border-amber-500/35 flex items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="text-xs font-extrabold text-white">Free Soul Shards</div>
          <div className="mt-0.5 text-[10px] text-slate-400 tabular-nums">
            Watch Ad for +{adStatus.reward} SS · {adStatus.used}/{adStatus.limit} used today
          </div>
        </div>
        <button
          type="button"
          data-testid="watch-ad-shards-btn"
          disabled={watchingAd || adStatus.remaining <= 0}
          onClick={handleWatchAd}
          className={`shrink-0 min-h-[42px] px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap inline-flex items-center gap-1.5 transition-transform active:scale-95 tabular-nums ${
            watchingAd
              ? 'bg-amber-600/60 text-white cursor-wait'
              : adStatus.remaining > 0
                ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
          }`}
        >
          <ShardGeomIcon className="w-3.5 h-3.5" />
          <span>
            {watchingAd
              ? 'LOADING AD...'
              : adStatus.remaining > 0
                ? `+${adStatus.reward} SS (${adStatus.remaining}/5)`
                : 'MAX 5/5'}
          </span>
        </button>
      </section>

      {/* Permanent Starting Room Item Upgrades */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-extrabold tracking-wide text-white">
              Starting Room Upgrades
            </h2>
            <p className="text-[10px] text-slate-400">
              Capped by Player Level &amp; Max Lv.{ROOM_UPGRADE_MAX_LEVEL} in Menu
            </p>
          </div>
          <span className="text-[11px] font-bold text-sky-300 tabular-nums whitespace-nowrap">
            Player Lv.{profile.level}
          </span>
        </div>

        <div className="flex flex-col gap-2">
          {ROOM_UPGRADE_CATALOG.map((item) => {
            const currentLv = profile.roomUpgrades[item.id] ?? 1;
            const info = getNextRoomUpgradeInfo(currentLv, profile.level, profile.soulShards);

            return (
              <div
                key={item.id}
                className="flex flex-col gap-2.5 p-3 rounded-xl bg-[#0c1324] border border-white/10"
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <RoomItemGeomIcon itemId={item.id} color={item.accentColor} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-extrabold text-white truncate">
                          {item.name}
                        </span>
                        <span className="text-[11px] font-bold text-sky-300 tabular-nums whitespace-nowrap">
                          Lv.{currentLv}/{ROOM_UPGRADE_MAX_LEVEL}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 leading-snug">
                        {item.description}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 5-step geometric level bar */}
                <div className="grid grid-cols-5 gap-1" aria-label={`${item.name} level ${currentLv} of ${ROOM_UPGRADE_MAX_LEVEL}`}>
                  {[1, 2, 3, 4, 5].map((step) => (
                    <div
                      key={step}
                      style={{
                        backgroundColor: step <= currentLv ? item.accentColor : 'rgba(51,65,85,0.65)',
                      }}
                      className="h-1.5 rounded-sm"
                    />
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
                  {info.cappedByMaxLevel ? (
                    <span className="text-[11px] font-extrabold text-emerald-300">
                      MAX LEVEL {ROOM_UPGRADE_MAX_LEVEL} REACHED
                    </span>
                  ) : info.cappedByAccountLevel ? (
                    <span className="text-[11px] font-bold text-amber-300 tabular-nums">
                      Requires Player Lv {info.requiredAccountLevel}
                    </span>
                  ) : (
                    <span className="text-[10px] font-semibold text-slate-400 tabular-nums">
                      Next: Start at Lv.{info.nextLevel} (Req Lv.{info.requiredAccountLevel})
                    </span>
                  )}

                  {!info.cappedByMaxLevel && info.nextLevel !== null && info.shardCost !== null && (
                    <button
                      type="button"
                      data-testid={`upgrade-room-${item.id}`}
                      disabled={!info.canUpgrade}
                      onClick={() => handleUpgradeRoom(item.id)}
                      className={`shrink-0 min-h-[38px] px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap inline-flex items-center gap-1 transition-transform active:scale-95 tabular-nums ${
                        info.canUpgrade
                          ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {info.cappedByAccountLevel ? (
                        <span>LOCKED · LV {info.requiredAccountLevel}</span>
                      ) : (
                        <>
                          <ShardGeomIcon className="w-3 h-3" />
                          <span>UPGRADE · {info.shardCost}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Tier Cap Legend */}
        <div className="px-2.5 py-1.5 rounded-lg bg-[#090f1d] border border-white/10 text-[10px] text-slate-400 flex flex-wrap items-center justify-between gap-1 tabular-nums">
          {ROOM_UPGRADE_TIERS.map((tier) => (
            <span key={tier.targetLevel} className="whitespace-nowrap">
              Lv.{tier.targetLevel}: {tier.shardCost} SS (Lv {tier.requiredAccountLevel})
            </span>
          ))}
        </div>
      </section>

      {/* Soul Shard Skins Shop */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-extrabold tracking-wide text-white">Cosmetic Skins</h2>
            <p className="text-[10px] text-slate-400">
              Doors, Blood Bait Trails &amp; Monster Auras
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-300 tabular-nums whitespace-nowrap">
            <ShardGeomIcon className="w-3.5 h-3.5" />
            {profile.soulShards} SS
          </span>
        </div>

        <div className="flex flex-col gap-2">
          {SOUL_SHARD_SKINS.map((skin) => {
            const owned = profile.unlockedCosmeticIds.includes(skin.id);
            const equipped = profile.equippedCosmetics[skin.category] === skin.id;
            const canAfford = profile.soulShards >= skin.shardCost;

            return (
              <div
                key={skin.id}
                className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[#0c1324] border border-white/10"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div
                    style={{
                      borderColor: skin.accentColor,
                      backgroundColor: `${skin.accentColor}26`,
                    }}
                    className="w-8 h-8 rounded-lg border shrink-0 flex items-center justify-center"
                    aria-hidden="true"
                  >
                    <div
                      style={{ backgroundColor: skin.accentColor }}
                      className="w-3 h-3 rotate-45"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-slate-400">
                      {SKIN_CATEGORY_LABELS[skin.category]}
                    </div>
                    <div className="text-xs font-extrabold text-white truncate">{skin.name}</div>
                    <div className="text-[10px] text-slate-400 truncate">{skin.description}</div>
                  </div>
                </div>

                {owned ? (
                  <button
                    type="button"
                    onClick={() => handleEquipSkin(skin.category, skin.id, equipped)}
                    className={`shrink-0 min-h-[38px] px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap cursor-pointer transition-transform active:scale-95 ${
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
                    data-testid={`buy-skin-${skin.id}`}
                    disabled={!canAfford}
                    onClick={() => handleBuySkin(skin.id, skin.name)}
                    className={`shrink-0 min-h-[38px] px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap inline-flex items-center gap-1 transition-transform active:scale-95 tabular-nums ${
                      canAfford
                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                        : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <ShardGeomIcon className="w-3 h-3" />
                    <span>BUY · {skin.shardCost}</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Unlocked Level Milestone Skins (if any unlocked) */}
      {NIGHTMARE_COSMETIC_MILESTONES.some((m) => profile.unlockedCosmeticIds.includes(m.id)) && (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-[11px] font-bold text-slate-300">Earned Milestone Skins</h3>
          <div className="flex flex-col gap-1.5">
            {NIGHTMARE_COSMETIC_MILESTONES.filter((m) =>
              profile.unlockedCosmeticIds.includes(m.id),
            ).map((item) => {
              const equipped = profile.equippedCosmetics[item.category] === item.id;
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#090f1d] border border-white/10"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">{item.name}</div>
                    <div className="text-[10px] text-slate-400">
                      {SKIN_CATEGORY_LABELS[item.category]} · Unlocked
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleEquipSkin(item.category, item.id, equipped)}
                    className={`shrink-0 min-h-[34px] px-2.5 py-1 rounded-lg text-[10px] font-extrabold whitespace-nowrap cursor-pointer ${
                      equipped
                        ? 'bg-emerald-600 text-white'
                        : 'bg-sky-600 hover:bg-sky-500 text-white'
                    }`}
                  >
                    {equipped ? 'EQUIPPED' : 'EQUIP'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Soul Shard Store Packs (IAP Placeholder) */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold tracking-wide text-white">Shard Bundles</h2>
          <span className="text-[10px] text-slate-500">Store Preview</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {SOUL_SHARD_IAP_PACKS.map((pack) => (
            <button
              key={pack.id}
              type="button"
              onClick={() => handleIapPack(pack.id)}
              className="flex flex-col items-center justify-between p-2 rounded-xl bg-[#0c1324] border border-white/10 hover:border-amber-400/50 text-center cursor-pointer active:scale-95 transition-transform"
            >
              <span className="text-[10px] font-bold text-slate-400 leading-tight">{pack.name}</span>
              <span className="mt-1 inline-flex items-center gap-0.5 text-xs font-extrabold text-amber-300 tabular-nums">
                <ShardGeomIcon className="w-3 h-3" />
                {pack.shards}
              </span>
              <span className="mt-1 text-[10px] font-bold text-white tabular-nums">
                {pack.priceUsd}
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

// ============================================================================
// 3. MENU BLACK MARKET TAB (Emerald Exchange + Permanent 2-Slot Gear Shop)
// ============================================================================

interface MenuBlackMarketTabProps {
  profile: PlayerProfile;
  onProfileChange: (next: PlayerProfile) => void;
}

export function MenuBlackMarketTab({ profile, onProfileChange }: MenuBlackMarketTabProps) {
  const [notice, setNotice] = useState<string | null>(null);

  const equippedWeapon = profile.equippedGear.weapon
    ? getBlackMarketGearById(profile.equippedGear.weapon)
    : null;
  const equippedWearable = profile.equippedGear.wearable
    ? getBlackMarketGearById(profile.equippedGear.wearable)
    : null;

  const handleExchange = useCallback(
    (conversionId: EmeraldConversionId) => {
      const res = accountStorageService.convertEmeralds(conversionId, 1);
      if (!res.ok) {
        setNotice(res.error);
        return;
      }
      onProfileChange(res.profile);
      const rewardLabel =
        res.rewardType === 'soulShards'
          ? `${res.rewardAmount} Soul Shards`
          : res.rewardType === 'xp'
            ? `${res.rewardAmount} Account XP`
            : `${res.rewardAmount} Blood Key`;
      setNotice(`Exchanged ${res.emeraldsSpent}E for +${rewardLabel}.`);
    },
    [onProfileChange],
  );

  const handleBuyGear = useCallback(
    (gear: BlackMarketGearDef) => {
      const buyRes = accountStorageService.buyBlackMarketGear(gear.id);
      if (!buyRes.ok) {
        setNotice(buyRes.error);
        return;
      }
      // Auto-equip into its slot if currently empty for snappy UX
      if (buyRes.profile.equippedGear[gear.slot] === null) {
        const eqRes = accountStorageService.equipBlackMarketGear(gear.id);
        onProfileChange(eqRes.ok ? eqRes.profile : buyRes.profile);
        setNotice(`Purchased and equipped ${gear.name}.`);
      } else {
        onProfileChange(buyRes.profile);
        setNotice(`Purchased ${gear.name} for ${gear.emeraldCost} Emeralds.`);
      }
    },
    [onProfileChange],
  );

  const handleToggleEquipGear = useCallback(
    (gear: BlackMarketGearDef, isEquipped: boolean) => {
      if (isEquipped) {
        const res = accountStorageService.unequipBlackMarketGearSlot(gear.slot);
        onProfileChange(res.profile);
        setNotice(`Unequipped ${gear.name}.`);
        return;
      }
      const res = accountStorageService.equipBlackMarketGear(gear.id);
      if (!res.ok) {
        setNotice(res.error);
        return;
      }
      onProfileChange(res.profile);
      setNotice(`Equipped ${gear.name} in ${gear.slot === 'weapon' ? 'Weapon' : 'Wearable'} slot.`);
    },
    [onProfileChange],
  );

  const handleUnequipSlot = useCallback(
    (slot: BlackMarketGearSlot) => {
      const res = accountStorageService.unequipBlackMarketGearSlot(slot);
      onProfileChange(res.profile);
    },
    [onProfileChange],
  );

  const weapons = BLACK_MARKET_GEAR_CATALOG.filter((g) => g.slot === 'weapon');
  const wearables = BLACK_MARKET_GEAR_CATALOG.filter((g) => g.slot === 'wearable');

  const renderGearCard = (gear: BlackMarketGearDef) => {
    const owned = profile.unlockedGearIds.includes(gear.id);
    const equipped = profile.equippedGear[gear.slot] === gear.id;
    const canAfford = profile.emeralds >= gear.emeraldCost;

    return (
      <div
        key={gear.id}
        style={{
          borderColor: equipped
            ? 'rgba(16, 185, 129, 0.7)'
            : owned
              ? 'rgba(56, 189, 248, 0.35)'
              : 'rgba(255,255,255,0.1)',
        }}
        className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[#0c1324] border"
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            style={{ borderColor: `${gear.accentColor}66`, backgroundColor: `${gear.accentColor}1a` }}
            className="w-10 h-10 rounded-lg border shrink-0 flex items-center justify-center"
          >
            <GearGeomIcon gearId={gear.id} color={gear.accentColor} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-extrabold text-white truncate">{gear.name}</span>
              <span className="text-[9px] font-bold text-slate-400 whitespace-nowrap">
                · {gear.slot === 'weapon' ? 'Weapon' : 'Wearable'}
              </span>
            </div>
            <div className="text-[10px] text-slate-300 leading-snug">{gear.summary}</div>
          </div>
        </div>

        {owned ? (
          <button
            type="button"
            data-testid={`equip-gear-${gear.id}`}
            onClick={() => handleToggleEquipGear(gear, equipped)}
            className={`shrink-0 min-h-[38px] px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap cursor-pointer transition-transform active:scale-95 ${
              equipped
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-sky-600 hover:bg-sky-500 text-white'
            }`}
          >
            {equipped ? 'EQUIPPED' : 'EQUIP'}
          </button>
        ) : (
          <button
            type="button"
            data-testid={`buy-gear-${gear.id}`}
            disabled={!canAfford}
            onClick={() => handleBuyGear(gear)}
            className={`shrink-0 min-h-[38px] px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap inline-flex items-center gap-1 transition-transform active:scale-95 tabular-nums ${
              canAfford
                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
            }`}
          >
            <EmeraldGeomIcon className="w-3 h-3" />
            <span>BUY · {gear.emeraldCost}E</span>
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4 pb-2">
      <NoticeBanner message={notice} onDismiss={() => setNotice(null)} />

      {/* Emeralds Balance & Extraction Rule Banner */}
      <section className="p-3 rounded-xl bg-[#0c1324] border border-emerald-500/35 flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-extrabold text-white">Banked Emeralds</div>
          <div className="text-[10px] text-slate-400">
            Extracted on Victory only · Exclusive gear currency
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-base font-extrabold text-emerald-300 tabular-nums whitespace-nowrap">
          <EmeraldGeomIcon className="w-4 h-4" />
          {profile.emeralds}E
        </span>
      </section>

      {/* Emerald Exchange Buttons */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold tracking-wide text-white">Emerald Exchange</h2>
          <span className="text-[10px] text-slate-400">Instant Conversion</span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {MENU_BLACK_MARKET_CONVERSION_LIST.map((conv) => {
            const canAfford = profile.emeralds >= conv.emeraldCost;
            const rewardText =
              conv.rewardType === 'soulShards'
                ? `+${conv.rewardAmount} SS`
                : conv.rewardType === 'xp'
                  ? `+${conv.rewardAmount} XP`
                  : `+${conv.rewardAmount} Key`;
            const accentClass =
              conv.rewardType === 'soulShards'
                ? 'text-amber-300'
                : conv.rewardType === 'xp'
                  ? 'text-sky-300'
                  : 'text-rose-300';

            return (
              <button
                key={conv.id}
                type="button"
                data-testid={`exchange-${conv.id}`}
                disabled={!canAfford}
                onClick={() => handleExchange(conv.id)}
                className={`flex flex-col items-center justify-between gap-1.5 p-2.5 rounded-xl border text-center transition-transform active:scale-95 tabular-nums ${
                  canAfford
                    ? 'bg-[#0c1324] border-emerald-500/45 hover:border-emerald-400 cursor-pointer'
                    : 'bg-[#090e1a] border-white/10 opacity-55 cursor-not-allowed'
                }`}
              >
                <span className={`text-xs font-extrabold whitespace-nowrap ${accentClass}`}>
                  {rewardText}
                </span>
                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-300 whitespace-nowrap">
                  <EmeraldGeomIcon className="w-3 h-3" />
                  {conv.emeraldCost}E
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2-Slot Equipped Loadout Visualizer */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold tracking-wide text-white">
            Equipped Gear (2 Slots)
          </h2>
          <span className="text-[10px] text-slate-400">1 Weapon · 1 Wearable</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { slot: 'weapon', label: 'Weapon Slot', item: equippedWeapon },
              { slot: 'wearable', label: 'Wearable Slot', item: equippedWearable },
            ] as const
          ).map(({ slot, label, item }) => (
            <div
              key={slot}
              className={`p-2.5 rounded-xl border flex flex-col justify-between gap-2 min-h-[82px] ${
                item
                  ? 'bg-[#0e1a2b] border-emerald-500/50'
                  : 'bg-[#090f1d] border-dashed border-white/15'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold text-slate-400">{label}</span>
                {item && (
                  <button
                    type="button"
                    onClick={() => handleUnequipSlot(slot)}
                    className="text-[10px] font-bold text-slate-400 hover:text-rose-300 cursor-pointer whitespace-nowrap"
                  >
                    Remove
                  </button>
                )}
              </div>

              {item ? (
                <div className="flex items-center gap-2 min-w-0">
                  <GearGeomIcon gearId={item.id} color={item.accentColor} />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-white truncate">{item.name}</div>
                    <div className="text-[10px] text-emerald-300 truncate">{item.summary}</div>
                  </div>
                </div>
              ) : (
                <div className="text-[11px] font-semibold text-slate-500">Empty Slot</div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Permanent Character Gear Shop (Emeralds Only) */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold tracking-wide text-white">Permanent Weapons</h2>
          <span className="text-[10px] text-emerald-300 font-semibold">Emeralds Only</span>
        </div>
        <div className="flex flex-col gap-2">{weapons.map(renderGearCard)}</div>
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold tracking-wide text-white">Permanent Wearables</h2>
          <span className="text-[10px] text-emerald-300 font-semibold">Emeralds Only</span>
        </div>
        <div className="flex flex-col gap-2">{wearables.map(renderGearCard)}</div>
      </section>
    </div>
  );
}
