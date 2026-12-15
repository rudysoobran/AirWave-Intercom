import React, {useState} from 'react';
import {Check, Copy, Download, Smartphone} from 'lucide-react';
import {ANDROID_KOTLIN_FILES} from '../data/androidKotlinTemplate';

export const AndroidSourceView: React.FC = () => {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [copiedFile, setCopiedFile] = useState<string | null>(null);

  const activeFile = ANDROID_KOTLIN_FILES[selectedIndex];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.code);
      setCopiedFile(activeFile.filename);
      window.setTimeout(() => setCopiedFile(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownload = () => {
    const blob = new Blob([activeFile.code], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2.5 text-slate-900 dark:text-slate-50">
            <Smartphone className="h-5 w-5 text-orange-600" aria-hidden="true" />
            <h2 className="text-lg font-bold">Two Ways to Run on Android</h2>
          </div>

          <div className="mt-5 space-y-5 text-sm text-slate-600 dark:text-slate-300">
            <div className="border-b border-slate-100 pb-4 dark:border-slate-800">
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                01. Instant Android PWA (Recommended)
              </h3>
              <p className="mt-1 leading-relaxed">
                Open this app in Chrome on both Android phones on the same Wi-Fi network, tap
                Install App, and talk immediately using WebRTC direct peer-to-peer LAN audio.
              </p>
            </div>

            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                02. Native Kotlin APK (Zero-Server UDP)
              </h3>
              <p className="mt-1 leading-relaxed">
                Need a standalone APK that works on an offline Wi-Fi router with zero web server?
                Create an Empty Activity project in Android Studio and paste these three files. They
                use Android NSD (mDNS) to discover nearby phones and stream 16kHz PCM voice over UDP.
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              {ANDROID_KOTLIN_FILES.map((file, idx) => (
                <button
                  key={file.filename}
                  type="button"
                  onClick={() => setSelectedIndex(idx)}
                  className={`min-h-[40px] shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    idx === selectedIndex
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {file.filename}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
              >
                {copiedFile === activeFile.filename ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    Copy
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200 whitespace-nowrap cursor-pointer"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Save File
              </button>
            </div>
          </div>

          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            {activeFile.description}
          </p>

          <pre className="mt-3 max-h-[460px] overflow-auto rounded-xl bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
            <code>{activeFile.code}</code>
          </pre>
        </div>
      </div>
    </div>
  );
};
