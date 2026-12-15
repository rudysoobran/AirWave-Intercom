import React, {useEffect, useState} from 'react';
import {Check, Copy, Download, Maximize2, QrCode, Share2} from 'lucide-react';
import QRCode from 'qrcode';

interface QrPairingCardProps {
  variant?: 'full' | 'compact';
  onExpandQr?: () => void;
}

const GITHUB_DIRECT_APK_URL =
  'https://github.com/rudysoobran/AirWave-Intercom/releases/download/latest/AirWave-Intercom-debug.apk';

export const QrPairingCard: React.FC<QrPairingCardProps> = ({
  variant = 'full',
  onExpandQr,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(GITHUB_DIRECT_APK_URL, {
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
  }, [variant]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(GITHUB_DIRECT_APK_URL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleShare = async () => {
    if (typeof navigator.share !== 'function') {
      await handleCopy();
      return;
    }
    try {
      await navigator.share({
        title: 'Download AirWave Intercom APK',
        text: 'Direct APK download for AirWave Intercom (Wi-Fi phone-to-phone).',
        url: GITHUB_DIRECT_APK_URL,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = 'airwave-github-apk-qr.png';
    a.click();
  };

  if (variant === 'compact') {
    return (
      <div className="rounded-[22px] border border-slate-200/90 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onExpandQr}
            aria-label="Enlarge GitHub APK download QR code"
            className="flex h-[84px] w-[84px] shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white p-1.5 transition-transform active:scale-95 dark:border-slate-700 cursor-pointer"
          >
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="QR code for direct GitHub APK download"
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
                Scan QR to Download APK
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

            <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
              GitHub direct APK download
            </div>

            <div className="mt-2 flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 whitespace-nowrap cursor-pointer"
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
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-xl bg-slate-900 px-2.5 text-[11px] font-semibold text-white dark:bg-slate-100 dark:text-slate-950 whitespace-nowrap cursor-pointer"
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
            Scan QR for GitHub APK Download
          </h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Scan on an Android phone to download AirWave-Intercom-debug.apk directly from GitHub.
          </p>
        </div>
        <QrCode className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
      </div>

      <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-center">
        <div className="flex h-40 w-40 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white p-2.5 dark:border-slate-700">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="QR code for direct GitHub APK download"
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
              GitHub Direct APK Download
            </div>
            <div className="mt-0.5 text-base font-semibold text-slate-900 dark:text-slate-50">
              AirWave-Intercom-debug.apk
            </div>
            <div className="mt-1 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {GITHUB_DIRECT_APK_URL}
            </div>
          </div>

          <a
            href={GITHUB_DIRECT_APK_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-orange-700 whitespace-nowrap"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download APK Directly
          </a>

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
    </div>
  );
};
