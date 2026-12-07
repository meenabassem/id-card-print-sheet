import { dismissInstallBanner, isIos, isMobile, promptInstall, useInstallState } from '../lib/install';

/** Invites phone users to install the app; shows Add-to-Home-Screen steps on iPhone/iPad. */
export function InstallBanner() {
  const { canPrompt, standalone, dismissed } = useInstallState();
  if (standalone || dismissed || !isMobile()) {
    return null;
  }

  if (canPrompt) {
    return (
      <div className="install-banner" role="region" aria-label="Install app">
        <img src="./icons/icon-192.png" alt="" width={40} height={40} />
        <span>
          <strong>Install ID Print</strong>
          <br />
          Open it from your home screen like an app.
        </span>
        <button type="button" className="primary" onClick={() => void promptInstall()}>Install</button>
        <button type="button" className="icon-btn" onClick={dismissInstallBanner} aria-label="Not now">✕</button>
      </div>
    );
  }

  if (isIos()) {
    return (
      <div className="install-banner" role="region" aria-label="Install app">
        <img src="./icons/icon-192.png" alt="" width={40} height={40} />
        <span>
          <strong>Install ID Print</strong>
          <br />
          Tap the <strong>Share</strong> button (square with an arrow), then <strong>Add to Home Screen</strong>.
        </span>
        <button type="button" className="icon-btn" onClick={dismissInstallBanner} aria-label="Dismiss">✕</button>
      </div>
    );
  }

  return null;
}

/** Small header button for any device (desktop Chrome/Edge too) while installation is offered. */
export function InstallButton() {
  const { canPrompt, standalone } = useInstallState();
  if (!canPrompt || standalone) {
    return null;
  }
  return (
    <button type="button" className="small-btn install-btn" onClick={() => void promptInstall()}>
      ⬇️ Install app
    </button>
  );
}
