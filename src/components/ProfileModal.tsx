import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, Upload, X } from 'lucide-react';
import {
  getRankTitle,
  getXpForNextLevel,
  type AvatarId,
  type PlayerProfile,
} from '../services/accountStorage';
import { HORROR_AVATARS, HorrorAvatar } from './HorrorAvatars';

interface ProfileModalProps {
  profile: PlayerProfile;
  onClose: () => void;
  onUpdateIdentity: (patch: { callsign?: string; avatarId?: AvatarId }) => void;
  onExportCode: () => string;
  onImportCode: (code: string) => { ok: true; profile: PlayerProfile } | { ok: false; error: string };
}

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = (safe % 60).toString().padStart(2, '0');
  return `${mins}:${secs}`;
}

export function ProfileModal({
  profile,
  onClose,
  onUpdateIdentity,
  onExportCode,
  onImportCode,
}: ProfileModalProps) {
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
    setNameInput(profile.callsign);
  }, [profile.callsign]);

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

  const xpRequired = getXpForNextLevel(profile.level);
  const xpPct = Math.min(100, Math.max(0, (profile.xp / Math.max(1, xpRequired)) * 100));
  const rankTitle = getRankTitle(profile.level);

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (trimmed.length < 2) return;
    onUpdateIdentity({ callsign: trimmed });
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
      setImportFeedback({
        tone: 'ok',
        text: `Restored ${res.profile.callsign} (LV.${res.profile.level}).`,
      });
    } else {
      setImportFeedback({ tone: 'err', text: res.error });
    }
  };

  const statCells = [
    { label: 'Matches', value: profile.stats.matchesPlayed.toLocaleString() },
    { label: 'Victories', value: profile.stats.wins.toLocaleString() },
    { label: 'Nights', value: profile.stats.nightsSurvived.toLocaleString() },
    { label: 'Zombies', value: profile.stats.zombiesKilled.toLocaleString() },
    { label: 'Damage', value: profile.stats.totalDamageDealt.toLocaleString() },
    { label: 'Best Time', value: formatDuration(profile.stats.bestSurvivalTime) },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Survivor Dossier"
      data-testid="profile-modal"
      className="absolute inset-0 z-40 flex items-center justify-center p-3.5 bg-[#040508]/88 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dossier-panel relative w-full max-w-[356px] max-h-[92%] flex flex-col rounded-2xl bg-[#0b0c10] border border-[#991b1b]/75 shadow-[0_24px_64px_rgba(0,0,0,0.92),0_0_32px_rgba(153,27,27,0.22)] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#991b1b]/35 bg-[#0e0c11]">
          <div>
            <h2 className="font-display text-lg font-bold tracking-[0.12em] text-[#ede6d6] leading-none">
              SURVIVOR DOSSIER
            </h2>
            <p className="mt-1 text-[11px] font-medium text-[#a89f91]">
              LV.{profile.level} · {rankTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dossier"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-xl text-[#a89f91] hover:text-[#ede6d6] hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-4">
          {/* Active Identity & XP Bar */}
          <div className="flex items-center gap-3.5">
            <div className="relative shrink-0">
              <div className="w-16 h-16 rounded-xl overflow-hidden border border-[#991b1b]/80 bg-[#07080b]">
                <HorrorAvatar avatarId={profile.avatarId} className="w-full h-full" />
              </div>
              <span className="absolute -bottom-1.5 -right-1.5 px-1.5 py-0.5 rounded bg-[#7f1d1d] border border-[#ef4444]/60 text-[10px] font-extrabold font-mono-num leading-none text-[#f5efe2]">
                LV.{profile.level}
              </span>
            </div>

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="text-base font-bold text-[#ede6d6] truncate">
                {profile.callsign}
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#a89f91]">
                <span className="font-semibold text-[#d6a39a] tracking-wide">{rankTitle}</span>
                <span className="font-mono-num">
                  {profile.xp} / {xpRequired} XP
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
                placeholder="Survivor_0001"
                className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-[#07080b] border border-[#991b1b]/55 focus:border-[#dc2626] focus:outline-none text-sm font-semibold text-[#ede6d6] placeholder:text-[#665e56]"
              />
              <button
                type="submit"
                disabled={nameInput.trim().length < 2 || nameInput.trim() === profile.callsign}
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
                const active = item.id === profile.avatarId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onUpdateIdentity({ avatarId: item.id })}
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

          {/* Backup Save Code (Anti-Reset Safety) */}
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
        </div>
      </div>
    </div>
  );
}
