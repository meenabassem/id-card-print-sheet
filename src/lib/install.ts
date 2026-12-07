import { useSyncExternalStore } from 'react';

/**
 * "Install app" support.
 *
 * Chromium browsers fire `beforeinstallprompt` once the page is installable; keeping that event
 * lets us open the install dialog from our own button. Safari/iOS has no such event: there the
 * user installs via Share → "Add to Home Screen", so we can only show instructions.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface InstallState {
  /** The browser offered installation and we can show its dialog. */
  canPrompt: boolean;
  /** Running as an installed app (no browser UI). */
  standalone: boolean;
  /** The user closed our banner recently. */
  dismissed: boolean;
}

const DISMISS_KEY = 'install-banner-dismissed-at';
const DISMISS_FOR_MS = 14 * 24 * 60 * 60 * 1000;

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let state: InstallState = {
  canPrompt: false,
  standalone: isStandalone(),
  dismissed: wasDismissedRecently(),
};
const listeners = new Set<() => void>();

function update(patch: Partial<InstallState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function wasDismissedRecently(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY));
    return Number.isFinite(at) && Date.now() - at < DISMISS_FOR_MS;
  } catch {
    return false;
  }
}

export const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  // iPadOS reports itself as a Mac; touch support gives it away.
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export const isMobile = () =>
  isIos() ||
  /Android|Mobi/i.test(navigator.userAgent) ||
  (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile === true;

// Registered at import time (before React renders) because the event can fire very early.
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredPrompt = event as BeforeInstallPromptEvent;
  update({ canPrompt: true });
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  update({ canPrompt: false });
});

window.matchMedia('(display-mode: standalone)').addEventListener('change', () => {
  update({ standalone: isStandalone() });
});

/** Opens the browser's install dialog. Resolves to true when the user accepted. */
export async function promptInstall(): Promise<boolean> {
  if (!deferredPrompt) {
    return false;
  }
  const event = deferredPrompt;
  // The event can only be used once.
  deferredPrompt = null;
  update({ canPrompt: false });
  await event.prompt();
  const { outcome } = await event.userChoice;
  return outcome === 'accepted';
}

export function dismissInstallBanner() {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {
    // Storage unavailable: the banner simply comes back next visit.
  }
  update({ dismissed: true });
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}
