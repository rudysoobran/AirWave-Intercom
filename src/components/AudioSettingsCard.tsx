import React from 'react';
import {Moon, Sun, Volume2} from 'lucide-react';
import type {AudioSettings} from '../hooks/useWifiIntercom';

interface AudioSettingsCardProps {
  phoneId: string;
  onPhoneIdChange: (id: string) => void;
  deviceName: string;
  onDeviceNameChange: (name: string) => void;
  audioSettings: AudioSettings;
  onUpdateAudioSettings: (patch: Partial<AudioSettings>) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  micReady: boolean;
  onTestMic: () => void;
}

export const AudioSettingsCard: React.FC<AudioSettingsCardProps> = ({
  phoneId,
  onPhoneIdChange,
  deviceName,
  onDeviceNameChange,
  audioSettings,
  onUpdateAudioSettings,
  isDark,
  onToggleTheme,
  micReady,
  onTestMic,
}) => {
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-4">
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
          Device & Audio
        </h3>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to daylight theme' : 'Switch to night theme'}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
        >
          {isDark ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
          {isDark ? 'Daylight' : 'Night'}
        </button>
      </div>

      <div className="mt-4 space-y-4">
        <div className="grid grid-cols-12 gap-2.5">
          <div className="col-span-4">
            <label
              htmlFor="settings-phone-id-input"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              2-Digit ID
            </label>
            <input
              id="settings-phone-id-input"
              type="text"
              inputMode="numeric"
              value={phoneId}
              maxLength={2}
              onChange={(e) => onPhoneIdChange(e.target.value)}
              placeholder="42"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-center font-mono text-sm font-bold tabular-nums text-slate-900 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div className="col-span-8">
            <label
              htmlFor="device-name-input"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Phone Name
            </label>
            <input
              id="device-name-input"
              type="text"
              value={deviceName}
              maxLength={28}
              onChange={(e) => onDeviceNameChange(e.target.value)}
              placeholder="e.g. Samsung-42"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-medium text-slate-900 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              Speaker Volume
            </span>
            <span className="font-mono tabular-nums">
              {Math.round(audioSettings.speakerVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={audioSettings.speakerVolume}
            onChange={(e) => onUpdateAudioSettings({speakerVolume: Number(e.target.value)})}
            aria-label="Speaker Volume"
            className="mt-2 h-2 w-full cursor-pointer accent-orange-600"
          />
        </div>

        <div className="divide-y divide-slate-100 border-t border-slate-100 pt-1 dark:divide-slate-800 dark:border-slate-800">
          <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 py-2">
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Walkie-Talkie Roger Beep
            </span>
            <input
              type="checkbox"
              checked={audioSettings.rogerBeep}
              onChange={(e) => onUpdateAudioSettings({rogerBeep: e.target.checked})}
              className="h-5 w-5 rounded accent-orange-600 cursor-pointer"
            />
          </label>

          <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 py-2">
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Echo Cancellation
            </span>
            <input
              type="checkbox"
              checked={audioSettings.echoCancellation}
              onChange={(e) => onUpdateAudioSettings({echoCancellation: e.target.checked})}
              className="h-5 w-5 rounded accent-orange-600 cursor-pointer"
            />
          </label>

          <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 py-2">
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Noise Suppression
            </span>
            <input
              type="checkbox"
              checked={audioSettings.noiseSuppression}
              onChange={(e) => onUpdateAudioSettings({noiseSuppression: e.target.checked})}
              className="h-5 w-5 rounded accent-orange-600 cursor-pointer"
            />
          </label>
        </div>

        {!micReady && (
          <button
            type="button"
            onClick={onTestMic}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 cursor-pointer"
          >
            Allow Microphone Access
          </button>
        )}
      </div>
    </div>
  );
};
