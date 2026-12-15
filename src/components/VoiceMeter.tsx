import React from 'react';

interface VoiceMeterProps {
  localLevel: number;
  remoteLevel: number;
  isTransmitting: boolean;
  hasActivePeerTalking: boolean;
  label: string;
}

const BAR_WEIGHTS = [
  0.24, 0.36, 0.5, 0.64, 0.78, 0.88, 0.96, 1.0, 0.9, 0.98, 0.84, 0.76,
  0.76, 0.84, 0.98, 0.9, 1.0, 0.96, 0.88, 0.78, 0.64, 0.5, 0.36, 0.24,
];

export const VoiceMeter: React.FC<VoiceMeterProps> = ({
  localLevel,
  remoteLevel,
  isTransmitting,
  hasActivePeerTalking,
  label,
}) => {
  const activeLevel = isTransmitting
    ? Math.max(0.18, localLevel)
    : hasActivePeerTalking
      ? Math.max(0.18, remoteLevel)
      : 0.08;

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-[#0B0F17] px-3.5 py-2.5 text-slate-100 sm:px-4 sm:py-3.5">
      <div className="flex items-center justify-between gap-3">
        <span className="truncate text-[11px] font-medium text-slate-300 sm:text-xs">{label}</span>
        <span
          className={`shrink-0 font-mono text-[10px] font-semibold tracking-wider tabular-nums sm:text-xs ${
            isTransmitting
              ? 'text-orange-400'
              : hasActivePeerTalking
                ? 'text-emerald-400'
                : 'text-slate-500'
          }`}
        >
          {isTransmitting ? 'TX LIVE' : hasActivePeerTalking ? 'RX LIVE' : 'STANDBY'}
        </span>
      </div>

      <div
        className="mt-2 flex h-7 items-center justify-between gap-[3px] sm:mt-3 sm:h-11 sm:gap-1"
        aria-hidden="true"
      >
        {BAR_WEIGHTS.map((weight, idx) => {
          const scale = Math.min(1, Math.max(0.14, activeLevel * weight * 1.25));
          const barColor = isTransmitting
            ? 'bg-orange-500'
            : hasActivePeerTalking
              ? 'bg-emerald-400'
              : 'bg-slate-700';

          return (
            <div
              key={idx}
              className={`h-full flex-1 rounded-full transition-transform duration-100 ease-out origin-center ${barColor}`}
              style={{
                transform: `scaleY(${scale.toFixed(3)})`,
                opacity: isTransmitting || hasActivePeerTalking ? 0.96 : 0.45,
              }}
            />
          );
        })}
      </div>
    </div>
  );
};
