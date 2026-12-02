import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, Lock, Upload, X } from 'lucide-react';
import {
  CONTRACT_RARITIES,
  CURSED_CONTRACTS,
  isContractUnlocked,
  type CursedContract,
} from '../game/cursedContracts';
import {
  LOADOUT_CATALOG,
  NIGHTMARE_COSMETIC_MILESTONES,
  VICTORY_VAULT_ITEMS,
  getNightmareProgress,
  type CosmeticCategory,
} from '../game/metaProgression';
import {
  accountStorageService,
  getRankTitle,
  getXpForNextLevel,
  type AvatarId,
  type PlayerProfile,
} from '../services/accountStorage';
import { HORROR_AVATARS, HorrorAvatar } from './HorrorAvatars';

type ProfileModalTab = 'dossier' | 'loadout' | 'contracts' | 'vault';

interface ProfileModalProps {
  profile: PlayerProfile;
  onClose: () => void;
  onUpdateIdentity: (patch: { callsign?: string; avatarId?: AvatarId }) => void;
  onExportCode: () => string;
  onImportCode: (code: string) => { ok: true; profile: PlayerProfile } | { ok: false; error: string };
  onProfileChange?: (profile: PlayerProfile) => void;
}

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = (safe % 60).toString().padStart(2, '0');
  return `${mins}:${secs}`;
}

const COSMETIC_CATEGORY_LABELS: Record<Exclude<CosmeticCategory, 'prestigeTag'>, string> = {
  doorSkin: 'Door Skin',
  bloodBaitTrail: 'Blood Bait Trail',
  monsterAura: 'Monster Aura',
};

export function ProfileModal({
  profile,
  onClose,
  onUpdateIdentity,
  onExportCode,
  onImportCode,
  onProfileChange,
}: ProfileModalProps) {
  const [localProfile, setLocalProfile] = useState<PlayerProfile>(profile);
  const [activeTab, setActiveTab] = useState<ProfileModalTab>('dossier');
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const [nameInput, setNameInput] = useState(profile.callsign);
  const [nameSaved, setNameSaved] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [exportedPreview, setExportedPreview] = useState<string | null>(null);
  const [importInput, setImportInput] = useState('');
  const [importFeedback, setImportFeedback] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    setLocalProfile(profile);
    setNameInput(profile.callsign);
  }, [profile]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const syncProfile = (next: PlayerProfile, note?: string) => {
    setLocalProfile(next);
    onProfileChange?.(next);
    if (note) {
      setActionFeedback(note);
      window.setTimeout(() => setActionFeedback(null), 2000);
    }
  };

  const xpRequired = getXpForNextLevel(localProfile.level);
  const xpPct = Math.min(100, Math.max(0, (localProfile.xp / Math.max(1, xpRequired)) * 100));
  const rankTitle = getRankTitle(localProfile.level);
  const nightmareProg = getNightmareProgress(localProfile.nightmareXp);

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (trimmed.length < 2) return;
    onUpdateIdentity({ callsign: trimmed });
    setLocalProfile(accountStorageService.getProfile());
    setNameSaved(true);
    window.setTimeout(() => setNameSaved(false), 1600);
  };

  const handleExport = async () => {
    const code = onExportCode();
    setExportedPreview(code);
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(code);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = code;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }

    setCopiedCode(copied);
    setImportFeedback({
      tone: 'ok',
      text: copied
        ? 'Save code copied to clipboard.'
        : 'Save code generated below — copy it manually.',
    });
    window.setTimeout(() => setCopiedCode(false), 2200);
  };

  const handleImport = () => {
    const res = onImportCode(importInput);
    if (res.ok) {
      setImportInput('');
      setExportedPreview(null);
      syncProfile(res.profile);
      setImportFeedback({
        tone: 'ok',
        text: `Restored ${res.profile.callsign} (LV.${res.profile.level}).`,
      });
    } else {
      setImportFeedback({ tone: 'err', text: res.error });
    }
  };

  const handleUnlockLoadout = (itemId: string) => {
    const res = accountStorageService.unlockLoadoutItem(itemId);
    if (res.ok) {
      syncProfile(res.profile, 'Loadout unlocked!');
    } else {
      setActionFeedback(res.error);
    }
  };

  const handleToggleEquipLoadout = (itemId: string, slot: 'survivorPerk' | 'monsterRelic') => {
    const isEquipped =
      slot === 'survivorPerk'
        ? localProfile.equippedSurvivorPerk === itemId
        : localProfile.equippedMonsterRelic === itemId;
    const res =
      slot === 'survivorPerk'
        ? accountStorageService.equipSurvivorPerk(isEquipped ? null : itemId)
        : accountStorageService.equipMonsterRelic(isEquipped ? null : itemId);
    if (res.ok) {
      syncProfile(res.profile);
    }
  };

  const handleUnlockContract = (contract: CursedContract) => {
    const current = accountStorageService.getProfile();
    if (isContractUnlocked(contract, current.unlockedContractIds)) return;

    const cost = contract.unlockCost ?? 0;
    if (contract.unlockCurrency === 'bloodKeys') {
      const vaultMatch = VICTORY_VAULT_ITEMS.find(
        (v) => v.kind === 'contract' && v.targetId === contract.id,
      );
      if (vaultMatch) {
        const res = accountStorageService.unlockVictoryVaultItem(vaultMatch.id);
        if (res.ok) syncProfile(res.profile, `${contract.name} unlocked!`);
        else setActionFeedback(res.error);
        return;
      }
      if (current.bloodKeys < cost) {
        setActionFeedback('Not enough Blood Keys.');
        return;
      }
      const updated = accountStorageService.saveProfile({
        ...current,
        bloodKeys: current.bloodKeys - cost,
        unlockedContractIds: [...current.unlockedContractIds, contract.id],
      });
      syncProfile(updated, `${contract.name} unlocked!`);
      return;
    }

    if (current.soulShards < cost) {
      setActionFeedback('Not enough Soul Shards.');
      return;
    }
    const updated = accountStorageService.saveProfile({
      ...current,
      soulShards: current.soulShards - cost,
      unlockedContractIds: [...current.unlockedContractIds, contract.id],
    });
    syncProfile(updated, `${contract.name} unlocked!`);
  };

  const handleToggleCosmetic = (category: CosmeticCategory, cosmeticId: string) => {
    const isEquipped = localProfile.equippedCosmetics[category] === cosmeticId;
    const res = accountStorageService.equipCosmetic(category, isEquipped ? null : cosmeticId);
    if (res.ok) {
      syncProfile(res.profile);
    }
  };

  const handleUnlockVaultItem = (vaultItemId: string) => {
    const res = accountStorageService.unlockVictoryVaultItem(vaultItemId);
    if (res.ok) {
      syncProfile(res.profile, 'Vault item unlocked!');
    } else {
      setActionFeedback(res.error);
    }
  };

  const statCells = [
    { label: 'Matches', value: localProfile.stats.matchesPlayed.toLocaleString() },
    { label: 'Victories', value: localProfile.stats.wins.toLocaleString() },
    { label: 'Nights', value: localProfile.stats.nightsSurvived.toLocaleString() },
    { label: 'Zombies', value: localProfile.stats.zombiesKilled.toLocaleString() },
    { label: 'Damage', value: localProfile.stats.totalDamageDealt.toLocaleString() },
    { label: 'Best Time', value: formatDuration(localProfile.stats.bestSurvivalTime) },
  ];

  const survivorPerks = LOADOUT_CATALOG.filter((i) => i.slot === 'survivorPerk');
  const monsterRelics = LOADOUT_CATALOG.filter((i) => i.slot === 'monsterRelic');
  const prestigeTags = VICTORY_VAULT_ITEMS.filter((v) => v.kind === 'prestige_tag');

  const tabs: Array<{ id: ProfileModalTab; label: string }> = [
    { id: 'dossier', label: 'Dossier' },
    { id: 'loadout', label: 'Loadout' },
    { id: 'contracts', label: 'Contracts' },
    { id: 'vault', label: 'Vault' },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Survivor Dossier"
      data-testid="profile-modal"
      className="absolute inset-0 z-40 flex items-center justify-center p-3 bg-[#040508]/88 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dossier-panel relative w-full max-w-[360px] max-h-[92%] flex flex-col rounded-2xl bg-[#0b0c10] border border-[#991b1b]/75 shadow-[0_24px_64px_rgba(0,0,0,0.92),0_0_32px_rgba(153,27,27,0.22)] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#991b1b]/35 bg-[#0e0c11]">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold tracking-[0.12em] text-[#ede6d6] leading-none">
              SURVIVOR DOSSIER
            </h2>
            <div className="mt-1 flex items-center gap-2.5 text-[10.5px] font-bold">
              <span className="text-[#a89f91]">
                LV.{localProfile.level} · {rankTitle}
              </span>
              <span className="text-amber-300 tabular-nums">
                {localProfile.soulShards} Shards
              </span>
              <span className="text-rose-300 tabular-nums">
                {localProfile.bloodKeys} Keys
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dossier"
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center rounded-xl text-[#a89f91] hover:text-[#ede6d6] hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Profile sections"
          className="grid grid-cols-4 gap-1 px-3 py-2 bg-[#08090d] border-b border-white/[0.08]"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`profile-tab-${tab.id}`}
                onClick={() => {
                  setActiveTab(tab.id);
                  setActionFeedback(null);
                }}
                className={`py-1.5 px-1 rounded-lg text-[11px] font-extrabold tracking-wide transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#991b1b] text-[#fff7ed] shadow-sm'
                    : 'bg-transparent text-[#a89f91] hover:text-[#ede6d6] hover:bg-white/[0.05]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {actionFeedback && (
          <div
            role="status"
            className="px-4 py-1.5 bg-[#191015] border-b border-rose-500/30 text-[11px] font-bold text-amber-200 text-center"
          >
            {actionFeedback}
          </div>
        )}

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-4">
          {activeTab === 'dossier' && (
            <>
              {/* Active Identity & XP Bar */}
              <div className="flex items-center gap-3.5">
                <div className="relative shrink-0">
                  <div className="w-16 h-16 rounded-xl overflow-hidden border border-[#991b1b]/80 bg-[#07080b]">
                    <HorrorAvatar avatarId={localProfile.avatarId} className="w-full h-full" />
                  </div>
                  <span className="absolute -bottom-1.5 -right-1.5 px-1.5 py-0.5 rounded bg-[#7f1d1d] border border-[#ef4444]/60 text-[10px] font-extrabold font-mono-num leading-none text-[#f5efe2]">
                    LV.{localProfile.level}
                  </span>
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="text-base font-bold text-[#ede6d6] truncate">
                    {localProfile.callsign}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#a89f91]">
                    <span className="font-semibold text-[#d6a39a] tracking-wide">{rankTitle}</span>
                    <span className="font-mono-num">
                      {localProfile.xp} / {xpRequired} XP
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[#19161b] overflow-hidden border border-white/[0.06]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#7f1d1d] via-[#b91c1c] to-[#ef4444] shadow-[0_0_10px_rgba(239,68,68,0.5)] transition-transform duration-300 origin-left"
                      style={{ transform: `scaleX(${Math.max(0.02, xpPct / 100)})` }}
                    />
                  </div>
                </div>
              </div>

              {/* Callsign Editor */}
              <form onSubmit={handleSaveName} className="space-y-1.5">
                <label
                  htmlFor="survivor-callsign-input"
                  className="block text-[11px] font-semibold tracking-wide text-[#a89f91]"
                >
                  Callsign
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="survivor-callsign-input"
                    type="text"
                    value={nameInput}
                    maxLength={16}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Prey_001"
                    className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-[#07080b] border border-[#991b1b]/55 focus:border-[#dc2626] focus:outline-none text-sm font-semibold text-[#ede6d6] placeholder:text-[#665e56]"
                  />
                  <button
                    type="submit"
                    disabled={nameInput.trim().length < 2 || nameInput.trim() === localProfile.callsign}
                    className="h-11 px-4 rounded-xl bg-[#991b1b] hover:bg-[#b91c1c] disabled:bg-[#1b1920] disabled:text-[#665e56] text-[#f5efe2] text-xs font-bold tracking-wide whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed flex items-center gap-1.5"
                  >
                    {nameSaved ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Saved</span>
                      </>
                    ) : (
                      <span>Save</span>
                    )}
                  </button>
                </div>
              </form>

              {/* Portrait Picker */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold tracking-wide text-[#a89f91]">
                  Portrait
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {HORROR_AVATARS.map((item) => {
                    const active = item.id === localProfile.avatarId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onUpdateIdentity({ avatarId: item.id });
                          setLocalProfile(accountStorageService.getProfile());
                        }}
                        aria-pressed={active}
                        className={`flex flex-col items-center gap-1.5 p-2 rounded-xl border transition-all cursor-pointer active:scale-95 ${
                          active
                            ? 'bg-[#1a0d10] border-[#dc2626] shadow-[0_0_16px_rgba(220,38,38,0.28)]'
                            : 'bg-[#08090d] border-white/[0.08] hover:border-[#991b1b]/60'
                        }`}
                      >
                        <HorrorAvatar avatarId={item.id} className="w-11 h-11 rounded-lg" />
                        <span
                          className={`text-[10px] font-semibold leading-tight text-center whitespace-nowrap ${
                            active ? 'text-[#f5efe2]' : 'text-[#a89f91]'
                          }`}
                        >
                          {item.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Lifetime Stats */}
              <div className="space-y-2 pt-1 border-t border-white/[0.08]">
                <div className="text-[11px] font-semibold tracking-wide text-[#a89f91]">
                  Lifetime Record
                </div>
                <div className="grid grid-cols-3 gap-x-2 gap-y-2.5 bg-[#07080b] border border-white/[0.07] rounded-xl p-3">
                  {statCells.map((cell) => (
                    <div key={cell.label} className="min-w-0">
                      <div className="text-[10px] font-medium text-[#8d8478] truncate">
                        {cell.label}
                      </div>
                      <div className="mt-0.5 text-sm font-bold font-mono-num text-[#ede6d6] truncate">
                        {cell.value}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Backup Save Code */}
              <div className="space-y-2.5 pt-1 border-t border-white/[0.08]">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold tracking-wide text-[#a89f91]">
                    Save Backup
                  </span>
                  <button
                    type="button"
                    onClick={() => setBackupOpen((v) => !v)}
                    className="text-[11px] font-semibold text-[#e07a7a] hover:text-[#fca5a5] py-1 px-2 cursor-pointer"
                  >
                    {backupOpen ? 'Hide Import' : 'Import Code'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleExport}
                  className="w-full h-11 px-4 rounded-xl bg-[#141117] hover:bg-[#1d151b] border border-[#991b1b]/60 text-[#ede6d6] text-xs font-bold tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.985]"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      <span>Save Code Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-[#dc2626]" />
                      <span>Export Save Code</span>
                    </>
                  )}
                </button>

                {exportedPreview && (
                  <div className="space-y-1">
                    <textarea
                      readOnly
                      value={exportedPreview}
                      rows={2}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label="Exported save code"
                      className="w-full p-2.5 rounded-lg bg-[#07080b] border border-white/10 text-[10.5px] font-mono-num text-[#c7b9a5] resize-none focus:outline-none focus:border-[#991b1b]"
                    />
                  </div>
                )}

                {backupOpen && (
                  <div className="space-y-2 pt-1">
                    <textarea
                      value={importInput}
                      onChange={(e) => {
                        setImportInput(e.target.value);
                        if (importFeedback) setImportFeedback(null);
                      }}
                      rows={2}
                      placeholder="Paste YNA1:... save code"
                      aria-label="Import save code"
                      className="w-full p-2.5 rounded-lg bg-[#07080b] border border-[#991b1b]/50 focus:border-[#dc2626] focus:outline-none text-[11px] font-mono-num text-[#ede6d6] placeholder:text-[#665e56] resize-none"
                    />
                    <button
                      type="button"
                      onClick={handleImport}
                      disabled={!importInput.trim()}
                      className="w-full h-11 px-4 rounded-xl bg-[#991b1b] hover:bg-[#b91c1c] disabled:bg-[#1b1920] disabled:text-[#665e56] text-[#f5efe2] text-xs font-bold tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Import Save Code</span>
                    </button>
                  </div>
                )}

                {importFeedback && (
                  <p
                    role="status"
                    className={`text-[11px] font-medium flex items-center gap-1.5 ${
                      importFeedback.tone === 'ok' ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {importFeedback.tone === 'ok' ? (
                      <Download className="w-3.5 h-3.5 shrink-0" />
                    ) : null}
                    <span>{importFeedback.text}</span>
                  </p>
                )}
              </div>
            </>
          )}

          {activeTab === 'loadout' && (
            <div className="space-y-4" data-testid="profile-loadout-panel">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-sky-300">
                  <span>Survivor Perk (Max 1)</span>
                  <span className="text-[#a89f91] font-mono-num">
                    {localProfile.equippedSurvivorPerk ?? 'None'}
                  </span>
                </div>
                {survivorPerks.map((item) => {
                  const unlocked = localProfile.unlockedLoadoutIds.includes(item.id);
                  const equipped = localProfile.equippedSurvivorPerk === item.id;
                  const canAfford = localProfile.soulShards >= item.shardCost;
                  return (
                    <div
                      key={item.id}
                      className={`p-3 rounded-xl border ${
                        equipped
                          ? 'bg-[#101c2b] border-sky-400/70'
                          : 'bg-[#07080b] border-white/10'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-[#ede6d6]">
                            {item.name}
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#a89f91] leading-snug">
                            {item.summary}
                          </p>
                        </div>
                        {unlocked ? (
                          <button
                            type="button"
                            onClick={() => handleToggleEquipLoadout(item.id, 'survivorPerk')}
                            className={`shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-extrabold cursor-pointer transition-colors ${
                              equipped
                                ? 'bg-sky-600 text-white'
                                : 'bg-white/10 hover:bg-white/20 text-slate-100'
                            }`}
                          >
                            {equipped ? 'Equipped' : 'Equip'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!canAfford}
                            onClick={() => handleUnlockLoadout(item.id)}
                            className="shrink-0 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:bg-[#1b1920] disabled:text-[#665e56] text-white text-[11px] font-extrabold cursor-pointer disabled:cursor-not-allowed"
                          >
                            {item.shardCost} Shards
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-2 pt-2 border-t border-white/[0.08]">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-rose-300">
                  <span>Monster Relic (Max 1)</span>
                  <span className="text-[#a89f91] font-mono-num">
                    {localProfile.equippedMonsterRelic ?? 'None'}
                  </span>
                </div>
                {monsterRelics.map((item) => {
                  const unlocked = localProfile.unlockedLoadoutIds.includes(item.id);
                  const equipped = localProfile.equippedMonsterRelic === item.id;
                  const canAfford = localProfile.soulShards >= item.shardCost;
                  return (
                    <div
                      key={item.id}
                      className={`p-3 rounded-xl border ${
                        equipped
                          ? 'bg-[#210d14] border-rose-500/75'
                          : 'bg-[#07080b] border-white/10'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-[#ede6d6]">
                            {item.name}
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#a89f91] leading-snug">
                            {item.summary}
                          </p>
                        </div>
                        {unlocked ? (
                          <button
                            type="button"
                            onClick={() => handleToggleEquipLoadout(item.id, 'monsterRelic')}
                            className={`shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-extrabold cursor-pointer transition-colors ${
                              equipped
                                ? 'bg-rose-600 text-white'
                                : 'bg-white/10 hover:bg-white/20 text-slate-100'
                            }`}
                          >
                            {equipped ? 'Equipped' : 'Equip'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!canAfford}
                            onClick={() => handleUnlockLoadout(item.id)}
                            className="shrink-0 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:bg-[#1b1920] disabled:text-[#665e56] text-white text-[11px] font-extrabold cursor-pointer disabled:cursor-not-allowed"
                          >
                            {item.shardCost} Shards
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'contracts' && (
            <div className="space-y-2.5" data-testid="profile-contracts-panel">
              <p className="text-[11px] text-[#a89f91]">
                Unlock higher-tier Cursed Contracts to add them to your match draw pool.
              </p>
              {CURSED_CONTRACTS.map((contract) => {
                const rarity = CONTRACT_RARITIES[contract.rarity];
                const unlocked = isContractUnlocked(
                  contract,
                  localProfile.unlockedContractIds,
                );
                const cost = contract.unlockCost ?? 0;
                const usesKeys = contract.unlockCurrency === 'bloodKeys';
                const canAfford = usesKeys
                  ? localProfile.bloodKeys >= cost
                  : localProfile.soulShards >= cost;

                return (
                  <div
                    key={contract.id}
                    style={{ borderColor: unlocked ? `${rarity.accentColor}55` : undefined }}
                    className="p-2.5 rounded-xl bg-[#07080b] border border-white/10 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            style={{ color: rarity.accentColor }}
                            className="text-[9.5px] font-black uppercase tracking-wider"
                          >
                            {rarity.label}
                          </span>
                          <span className="text-xs font-extrabold text-[#ede6d6] truncate">
                            {contract.name}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10.5px] text-emerald-300 font-semibold">
                          + {contract.boonText}
                        </div>
                        <div className="text-[10.5px] text-rose-300/90 font-semibold">
                          - {contract.curseText}
                        </div>
                      </div>

                      {unlocked ? (
                        <span className="shrink-0 px-2 py-1 rounded-md bg-emerald-950/70 border border-emerald-500/40 text-[10px] font-extrabold text-emerald-300 uppercase">
                          Unlocked
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => handleUnlockContract(contract)}
                          className={`shrink-0 px-2.5 py-1.5 rounded-lg text-[10.5px] font-extrabold cursor-pointer disabled:cursor-not-allowed disabled:bg-[#1b1920] disabled:text-[#665e56] ${
                            usesKeys
                              ? 'bg-rose-700 hover:bg-rose-600 text-white'
                              : 'bg-amber-600 hover:bg-amber-500 text-white'
                          }`}
                        >
                          {cost} {usesKeys ? (cost === 1 ? 'Key' : 'Keys') : 'Shards'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'vault' && (
            <div className="space-y-4" data-testid="profile-vault-panel">
              {/* Nightmare XP Level Summary */}
              <div className="p-3 rounded-xl bg-[#110c17] border border-purple-500/35 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-extrabold text-purple-200">
                  <span>Nightmare Level {nightmareProg.level}</span>
                  <span className="font-mono-num text-[11px] text-purple-300">
                    {nightmareProg.currentLevelXp} / {nightmareProg.xpForNextLevel} XP
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#19161b] overflow-hidden border border-purple-500/25">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-purple-800 via-purple-500 to-fuchsia-400 origin-left"
                    style={{
                      transform: `scaleX(${Math.min(1, Math.max(0.02, nightmareProg.progress01))})`,
                    }}
                  />
                </div>
                <p className="text-[10.5px] text-purple-200/75">
                  Earn Nightmare XP every match to unlock Door Skins, Blood Bait Trails, and Monster Auras.
                </p>
              </div>

              {/* Nightmare Milestones */}
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#a89f91]">
                  Nightmare Milestones
                </div>
                {NIGHTMARE_COSMETIC_MILESTONES.map((item) => {
                  const unlocked = localProfile.unlockedCosmeticIds.includes(item.id);
                  const equipped = localProfile.equippedCosmetics[item.category] === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                        equipped
                          ? 'bg-[#171222] border-purple-400/75'
                          : 'bg-[#07080b] border-white/10'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            style={{ backgroundColor: item.accentColor }}
                            className="w-2 h-2 rounded-full shrink-0"
                          />
                          <span className="text-xs font-extrabold text-[#ede6d6] truncate">
                            {item.name}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#a89f91]">
                          {COSMETIC_CATEGORY_LABELS[item.category]} · Unlocks LV.{item.unlockLevel}
                        </div>
                      </div>

                      {unlocked ? (
                        <button
                          type="button"
                          onClick={() => handleToggleCosmetic(item.category, item.id)}
                          className={`shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-extrabold cursor-pointer ${
                            equipped
                              ? 'bg-purple-600 text-white'
                              : 'bg-white/10 hover:bg-white/20 text-slate-100'
                          }`}
                        >
                          {equipped ? 'Equipped' : 'Equip'}
                        </button>
                      ) : (
                        <span className="shrink-0 flex items-center gap-1 px-2 py-1 rounded-md bg-white/[0.04] text-[10px] font-bold text-[#665e56]">
                          <Lock className="w-3 h-3" />
                          <span>LV.{item.unlockLevel}</span>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Victory Vault Prestige Tags */}
              <div className="space-y-2 pt-2 border-t border-white/[0.08]">
                <div className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
                  Victory Vault Prestige Tags
                </div>
                {prestigeTags.map((tag) => {
                  const unlocked = localProfile.unlockedCosmeticIds.includes(tag.targetId);
                  const equipped = localProfile.equippedCosmetics.prestigeTag === tag.targetId;
                  const canAfford = localProfile.bloodKeys >= tag.bloodKeyCost;
                  return (
                    <div
                      key={tag.id}
                      className="p-2.5 rounded-xl bg-[#07080b] border border-white/10 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div
                          style={{ color: tag.accentColor }}
                          className="text-xs font-extrabold truncate"
                        >
                          {tag.name}
                        </div>
                        <div className="text-[10px] text-[#a89f91] truncate">
                          {tag.description}
                        </div>
                      </div>
                      {unlocked ? (
                        <button
                          type="button"
                          onClick={() => handleToggleCosmetic('prestigeTag', tag.targetId)}
                          className={`shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-extrabold cursor-pointer ${
                            equipped
                              ? 'bg-rose-600 text-white'
                              : 'bg-white/10 hover:bg-white/20 text-slate-100'
                          }`}
                        >
                          {equipped ? 'Equipped' : 'Equip'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => handleUnlockVaultItem(tag.id)}
                          className="shrink-0 px-2.5 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-600 disabled:bg-[#1b1920] disabled:text-[#665e56] text-white text-[10.5px] font-extrabold cursor-pointer disabled:cursor-not-allowed"
                        >
                          {tag.bloodKeyCost} Keys
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
