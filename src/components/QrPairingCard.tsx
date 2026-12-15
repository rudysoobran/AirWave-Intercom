import React, {useEffect, useMemo, useState} from 'react';
import {Check, Copy, Download, Maximize2, QrCode, Radio, Share2} from 'lucide-react';
import QRCode from 'qrcode';

interface QrPairingCardProps {
  channel: string | null;
  suggestedChannel?: string;
  onActivateSuggestedChannel?: () => void;
  variant?: 'full' | 'compact';
  onExpandQr?: () => void;
}

type QrMode = 'link-and-install' | 'download-only' | 'android-apk';

const GITHUB_APK_RELEASE_URL = 'https://github.com/rudysoobran/AirWave-Intercom/releases/latest';

export const QrPairingCard: React.FC<QrPairingCardProps> = ({
  channel,
  suggestedChannel,
  onActivateSuggestedChannel,
  variant = 'full',
  onExpandQr,
}) => {
  const [qrMode, setQrMode] = useState<QrMode>('link-and-install');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [editingHost, setEditingHost] = useState(false);
  const [customBaseUrl, setCustomBaseUrl] = useState<string>('');
  const [serverAppUrl, setServerAppUrl] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/app-info')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: {appUrl?: string} | null) => {
        if (!cancelled && data?.appUrl) {
          setServerAppUrl(data.appUrl.replace(/\/+$/, ''));
        }
      })
      .catch(() => {
        // Fallback to window.location.origin
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const defaultBaseUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const origin = window.location.origin.replace(/\/+$/, '');
    const isLocalhost =
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (isLocalhost && serverAppUrl && serverAppUrl.startsWith('http')) {
      return serverAppUrl;
    }
    return origin;
  }, [serverAppUrl]);

  const activeBaseUrl = (customBaseUrl.trim() || defaultBaseUrl).replace(/\/+$/, '');
  const effectiveChannel = channel || suggestedChannel || '4829';

  const shareUrl = useMemo(() => {
    if (qrMode === 'android-apk') {
      return GITHUB_APK_RELEASE_URL;
    }
    if (!activeBaseUrl) return '';
    if (qrMode === 'download-only') {
      return `${activeBaseUrl}/?install=1`;
    }
    return `${activeBaseUrl}/?channel=${encodeURIComponent(effectiveChannel)}&install=1`;
  }, [activeBaseUrl, effectiveChannel, qrMode]);

  useEffect(() => {
    if (!shareUrl) return;
    let cancelled = false;
    QRCode.toDataURL(shareUrl, {
      width: variant === 'compact' ? 220 : 280,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0B0F17',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [shareUrl, variant]);

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleShare = async () => {
    if (!shareUrl || typeof navigator.share !== 'function') {
      await handleCopy();
      return;
    }
    try {
      await navigator.share({
        title:
          qrMode === 'android-apk'
            ? 'Download AirWave Android APK'
            : qrMode === 'download-only'
              ? 'Install AirWave Intercom'
              : `Join AirWave Channel ${effectiveChannel}`,
        text:
          qrMode === 'android-apk'
            ? 'Download the AirWave Intercom APK from GitHub Releases.'
            : qrMode === 'download-only'
              ? 'Install AirWave on your Android phone to talk phone-to-phone over Wi-Fi.'
              : `Install AirWave and connect directly to Wi-Fi channel ${effectiveChannel}.`,
        url: shareUrl,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download =
      qrMode === 'android-apk'
        ? 'airwave-android-apk-qr.png'
        : qrMode === 'download-only'
          ? 'airwave-download-qr.png'
          : `airwave-channel-${effectiveChannel}-qr.png`;
    a.click();
  };

  if (variant === 'compact') {
    return (
      <div className="rounded-[22px] border border-slate-200/90 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onExpandQr}
            aria-label="Enlarge QR code"
            className="flex h-[84px] w-[84px] shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white p-1.5 transition-transform active:scale-95 dark:border-slate-700 cursor-pointer"
          >
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="QR code to link phones or download AirWave APK"
                className="h-full w-full object-contain"
                referrerPolicy="no-referrer"
              />
            ) : (
              <QrCode className="h-6 w-6 text-slate-400" aria-hidden="true" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-50">
                Scan QR on 2nd Phone
              </span>
              {onExpandQr && (
                <button
                  type="button"
                  onClick={onExpandQr}
                  className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-orange-600 dark:text-orange-400 whitespace-nowrap cursor-pointer"
                >
                  <Maximize2 className="h-3 w-3" aria-hidden="true" />
                  Full QR
                </button>
              )}
            </div>

            <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-0.5 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setQrMode('link-and-install')}
                className={`min-h-[30px] rounded-[10px] px-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  qrMode === 'link-and-install'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Wi-Fi Link
              </button>
              <button
                type="button"
                onClick={() => setQrMode('android-apk')}
                className={`min-h-[30px] rounded-[10px] px-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  qrMode === 'android-apk'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                APK
              </button>
              <button
                type="button"
                onClick={() => setQrMode('download-only')}
                className={`min-h-[30px] rounded-[10px] px-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  qrMode === 'download-only'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Web App
              </button>
            </div>

            <div className="mt-2 flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 whitespace-nowrap cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copy Link
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleShare}
                className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-xl bg-slate-900 px-2.5 text-[11px] font-semibold text-white dark:bg-slate-100 dark:text-slate-950 whitespace-nowrap cursor-pointer"
              >
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                Share
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
            Scan QR to Install & Link Phones
          </h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {qrMode === 'android-apk'
              ? 'Scan to download the compiled Android APK from GitHub Releases.'
              : qrMode === 'download-only'
                ? 'Scan on another phone to open and install the AirWave web app.'
                : channel?.startsWith('WIFI-')
                  ? 'Phones on the same Wi-Fi auto-link on open, or scan to install and pair directly.'
                  : channel
                    ? `Scan on a second phone to install the app and join Channel ${channel}.`
                    : `Scan on a second phone to install the app and pair on Channel ${effectiveChannel}.`}
          </p>
        </div>
        <QrCode className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
      </div>

      {/* Mode Switch: Wi-Fi Link vs Android APK vs Web App */}
      <div className="mt-4 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
        <button
          type="button"
          onClick={() => setQrMode('link-and-install')}
          className={`flex min-h-[40px] items-center justify-center rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            qrMode === 'link-and-install'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          Wi-Fi Link
        </button>
        <button
          type="button"
          onClick={() => setQrMode('android-apk')}
          className={`flex min-h-[40px] items-center justify-center rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            qrMode === 'android-apk'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          Android APK
        </button>
        <button
          type="button"
          onClick={() => setQrMode('download-only')}
          className={`flex min-h-[40px] items-center justify-center rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            qrMode === 'download-only'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          Web PWA
        </button>
      </div>

      <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-center">
        <div className="flex h-40 w-40 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white p-2.5 dark:border-slate-700">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={
                qrMode === 'android-apk'
                  ? 'QR code to download AirWave Android APK'
                  : qrMode === 'download-only'
                    ? 'QR code to install AirWave web app'
                    : `QR code to download AirWave and join channel ${effectiveChannel}`
              }
              className="h-full w-full object-contain"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="flex flex-col items-center justify-center text-center text-xs text-slate-500">
              <QrCode className="mb-1 h-6 w-6" aria-hidden="true" />
              <span>Generating QR</span>
            </div>
          )}
        </div>

        <div className="flex w-full min-w-0 flex-1 flex-col gap-2.5">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {qrMode === 'android-apk'
                ? 'GitHub Release Download'
                : qrMode === 'download-only'
                  ? 'App Installer Link'
                  : 'Channel Code'}
            </div>
            {qrMode === 'android-apk' ? (
              <div className="mt-0.5 text-base font-semibold text-slate-900 dark:text-slate-50">
                AirWave-Intercom-debug.apk
              </div>
            ) : qrMode === 'download-only' ? (
              <div className="mt-0.5 text-base font-semibold text-slate-900 dark:text-slate-50">
                AirWave Android PWA
              </div>
            ) : (
              <div className="mt-0.5 font-mono text-2xl font-semibold tracking-wider tabular-nums text-slate-900 dark:text-slate-50">
                {effectiveChannel}
              </div>
            )}
            <div className="mt-1 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {shareUrl}
            </div>
          </div>

          {!channel && qrMode === 'link-and-install' && onActivateSuggestedChannel && (
            <button
              type="button"
              onClick={onActivateSuggestedChannel}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-orange-700 whitespace-nowrap cursor-pointer"
            >
              <Radio className="h-4 w-4" aria-hidden="true" />
              Open Channel {effectiveChannel} on This Phone
            </button>
          )}

          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-[11px] font-semibold text-slate-900 transition-colors hover:bg-slate-100 sm:gap-1.5 sm:px-2.5 sm:text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-[11px] font-semibold text-slate-900 transition-colors hover:bg-slate-100 sm:gap-1.5 sm:px-2.5 sm:text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              Share
            </button>

            <button
              type="button"
              onClick={handleDownloadQr}
              disabled={!qrDataUrl}
              className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-slate-900 px-2 py-2 text-[11px] font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-40 sm:gap-1.5 sm:px-2.5 sm:text-xs dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200 whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Save QR
            </button>
          </div>
        </div>
      </div>

      {/* Optional host override for LAN IP / Shared URL */}
      {qrMode !== 'android-apk' && (
        <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
          {!editingHost ? (
            <button
              type="button"
              onClick={() => setEditingHost(true)}
              className="text-xs font-medium text-slate-500 underline-offset-2 hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer"
            >
              {customBaseUrl
                ? `Using custom URL: ${activeBaseUrl} (Edit)`
                : 'Customize QR link host (e.g. Wi-Fi LAN IP)'}
            </button>
          ) : (
            <div className="space-y-2">
              <label
                htmlFor="qr-host-input"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                QR Destination Base URL
              </label>
              <div className="flex gap-2">
                <input
                  id="qr-host-input"
                  type="url"
                  value={customBaseUrl}
                  onChange={(e) => setCustomBaseUrl(e.target.value)}
                  placeholder={defaultBaseUrl || 'https://... or http://192.168.1.10:3000'}
                  className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setEditingHost(false)}
                  className="min-h-[44px] rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-950 cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
