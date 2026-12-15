import React from 'react';

interface VoiceMeterProps {
  localLevel: number;
  remoteLevel: number;
  isTransmitting: boolean;
  hasActivePeerTalking: boolean;
  label: string;
}

const BAR_WEIGHTS = [
  0.28, 0.42, 0.56, 0.72, 0.86, 0.94, 1.0, 0.9, 0.98, 0.84,
  0.84, 0.98, 0.9, 1.0, 0.94, 0.86, 0.72, 0.56, 0.42, 0.28,
];

export const VoiceMeter: React.FC<VoiceMeterProps> = ({
  localLevel,
  remoteLevel,
  isTransmitting,
  hasActivePeerTalking,
  label,
}) => {
  const activeLevel = isTransmitting
    ? Math.max(0.16, localLevel)
    : hasActivePeerTalking
      ? Math.max(0.16, remoteLevel)
      : 0.08;

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950 px-3.5 py-3 text-slate-100 sm:px-4 sm:py-4">
      <div className="flex items-center justify-between gap-3">
        <span className="truncate text-xs font-medium text-slate-300">{label}</span>
        <span
          className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums sm:text-xs ${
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
        className="mt-2.5 flex h-9 items-center justify-between gap-1 sm:mt-3.5 sm:h-12"
        aria-hidden="true"
      >
        {BAR_WEIGHTS.map((weight, idx) => {
          const scale = Math.min(1, Math.max(0.12, activeLevel * weight * 1.2));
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
                opacity: isTransmitting || hasActivePeerTalking ? 0.95 : 0.45,
              }}
            />
          );
        })}
      </div>
    </div>
  );
};
