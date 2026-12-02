import React from 'react';
import { CONTRACT_RARITIES, getContractById } from '../game/cursedContracts';
import type { ContractOfferState, GameMode } from '../game/types';

interface ContractModalProps {
  mode: GameMode;
  contractOffer?: ContractOfferState;
  onSelect: (contractId: string | null) => void;
}

const OFFER_DURATION_SEC = 6.0;

export function ContractModal({ mode, contractOffer, onSelect }: ContractModalProps) {
  if (mode !== 'PLAYING' || !contractOffer || contractOffer.resolved || contractOffer.options.length !== 2) {
    return null;
  }

  const c0 = getContractById(contractOffer.options[0]);
  const c1 = getContractById(contractOffer.options[1]);
  if (!c0 || !c1) return null;

  const pct = Math.max(0, Math.min(100, (contractOffer.timer / OFFER_DURATION_SEC) * 100));

  return (
    <div
      data-testid="contract-modal"
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute inset-0 z-25 flex items-center justify-center bg-black/55 px-3 pointer-events-auto"
    >
      <div className="w-full max-w-[344px] rounded-2xl bg-[#090d16]/95 border border-white/15 p-3.5 shadow-[0_20px_50px_rgba(0,0,0,0.85)] flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold tracking-[0.12em] text-slate-100 uppercase">
              CURSED CONTRACT
            </h2>
            <span className="font-mono-num text-xs font-extrabold text-amber-300">
              {Math.max(0, contractOffer.timer).toFixed(1)}s
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-amber-400 transition-[width] duration-75"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {[c0, c1].map((contract) => {
            const rarity = CONTRACT_RARITIES[contract.rarity];
            return (
              <button
                key={contract.id}
                type="button"
                data-testid={`contract-card-${contract.id}`}
                onClick={() => onSelect(contract.id)}
                style={{ borderColor: rarity.accentColor }}
                className="group flex flex-col justify-between text-left rounded-xl bg-[#0d1424]/95 border-2 p-2.5 gap-2 cursor-pointer active:scale-[0.97] transition-transform hover:bg-[#131c31]"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      style={{ color: rarity.accentColor, borderColor: `${rarity.accentColor}55` }}
                      className="text-[9px] font-black tracking-wider uppercase px-1.5 py-0.5 rounded border bg-black/40 truncate"
                    >
                      {rarity.label}
                    </span>
                  </div>

                  {/* Future-ready artwork slot (renders cleanly without images in Greybox mode) */}
                  <div
                    data-art-key={contract.imageKey ?? contract.id}
                    style={{ borderColor: `${rarity.accentColor}38` }}
                    className="w-full h-10 rounded-lg border border-dashed bg-black/35 flex items-center justify-center"
                  >
                    <span
                      style={{ backgroundColor: rarity.accentColor }}
                      className="w-2.5 h-2.5 rotate-45 opacity-75"
                    />
                  </div>

                  <div className="text-[12.5px] font-extrabold text-white leading-tight">
                    {contract.name}
                  </div>
                </div>

                <div className="flex flex-col gap-1 pt-1 border-t border-white/10">
                  <div className="flex items-start gap-1.5 text-[10.5px] font-bold text-emerald-400 leading-snug">
                    <span className="mt-1 w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span>{contract.boonText}</span>
                  </div>
                  <div className="flex items-start gap-1.5 text-[10.5px] font-bold text-rose-400 leading-snug">
                    <span className="mt-1 w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />
                    <span>{contract.curseText}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="contract-skip-btn"
          onClick={() => onSelect(null)}
          className="self-center px-5 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-[11px] font-extrabold tracking-widest text-slate-300 uppercase cursor-pointer active:scale-95 transition-transform"
        >
          SKIP
        </button>
      </div>
    </div>
  );
}
