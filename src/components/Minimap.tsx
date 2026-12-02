import React, { useEffect, useRef } from 'react';

interface MinimapProps {
  onAttachCanvas: (canvas: HTMLCanvasElement | null) => void;
  onJumpToNormalized: (nx: number, ny: number) => void;
}

/**
 * Live Tactical Minimap.
 * Renders directly onto a dedicated <canvas> managed by GameRuntime
 * so entity coordinates NEVER enter React useState.
 * Tapping anywhere on the minimap enters Scout mode centered on that location.
 */
export function Minimap({ onAttachCanvas, onJumpToNormalized }: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    onAttachCanvas(canvasRef.current);
    return () => onAttachCanvas(null);
  }, [onAttachCanvas]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const cvs = canvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    onJumpToNormalized(nx, ny);
    e.currentTarget.blur();
  };

  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label="Tactical minimap — tap to scout area"
      title="Tap minimap to scout"
      onPointerDown={handlePointerDown}
      className="pointer-events-auto relative rounded-lg p-1 bg-[#090d16]/92 border border-white/15 shadow-[0_6px_18px_rgba(0,0,0,0.7)] cursor-pointer active:scale-[0.98] transition-transform"
    >
      <canvas
        ref={canvasRef}
        width={62}
        height={110}
        className="block w-[62px] h-[110px] rounded-[5px]"
      />
      <span className="block text-[8px] font-extrabold tracking-[0.12em] text-slate-400 text-center mt-0.5 leading-none">
        MAP
      </span>
    </button>
  );
}
