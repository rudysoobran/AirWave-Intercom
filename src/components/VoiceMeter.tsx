import React from 'react';

interface VoiceMeterProps {
  localLevel: number;
  remoteLevel: number;
  isTransmitting: boolean;
  hasActivePeerTalking: boolean;
  label: string;
}

const BAR_WEIGHTS = [0.42, 0.68, 0.92, 1.0, 0.86, 0.95, 0.72, 0.55, 0.88, 1.0, 0.76, 0.48];

export const VoiceMeter: React.FC<VoiceMeterProps> = ({
  localLevel,
  remoteLevel,
  isTransmitting,
  hasActivePeerTalking,
  label,
}) => {
  const activeLevel = isTransmitting ? Math.max(0.14, localLevel) : hasActivePeerTalking ? Math.max(0.14, remoteLevel) : 0.06;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="flex items-center justify-between gap-4">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{label}</span>
        <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
          {isTransmitting ? 'TX Audio' : hasActivePeerTalking ? 'RX Audio' : 'Standby'}
        </span>
      </div>

      <div
        className="mt-2.5 flex h-9 items-center justify-between gap-1.5"
        aria-hidden="true"
      >
        {BAR_WEIGHTS.map((weight, idx) => {
          const scale = Math.min(1, Math.max(0.12, activeLevel * weight * 1.15));
          const barColor = isTransmitting
            ? 'bg-orange-600 dark:bg-orange-500'
            : hasActivePeerTalking
              ? 'bg-emerald-600 dark:bg-emerald-500'
              : 'bg-slate-300 dark:bg-slate-700';

          return (
            <div
              key={idx}
              className={`h-full flex-1 rounded-sm transition-transform duration-100 ease-out origin-center ${barColor}`}
              style={{
                transform: `scaleY(${scale.toFixed(3)})`,
                opacity: isTransmitting || hasActivePeerTalking ? 0.95 : 0.6,
              }}
            />
          );
        })}
      </div>
    </div>
  );
};
