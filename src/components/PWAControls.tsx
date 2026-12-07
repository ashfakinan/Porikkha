import React, { useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWA';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={compact ? 'porikkha-chip on' : 'porikkha-btn ghost'}
        aria-label="Install Porikkha app"
      >
        <Download className="w-3.5 h-3.5" />
        <span>{compact ? 'Install' : 'Install Porikkha App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={compact ? 'porikkha-chip' : 'porikkha-btn ghost'}
        >
          <Download className="w-3.5 h-3.5" />
          <span>{compact ? 'Install' : 'Install on iPhone / iPad'}</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            style={{ background: 'rgba(20, 19, 15, 0.65)' }}
          >
            <div
              className="w-full max-w-sm p-5"
              style={{
                background: 'var(--bg)',
                border: '1px solid var(--ink)',
                borderRadius: '2px',
              }}
            >
              <div className="flex items-center justify-between mb-3">
                <h3 className="porikkha-h2">Install on iOS</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install guide"
                  className="p-2"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
                1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="porikkha-btn"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      className="px-4 py-2 text-xs font-mono-num flex items-center justify-center gap-2"
      style={{
        background: 'var(--ink)',
        color: 'var(--bg)',
        borderBottom: '1px solid var(--line)',
      }}
    >
      <WifiOff className="w-3.5 h-3.5" />
      <span>Offline mode — cached questions and progress active</span>
    </div>
  );
};
