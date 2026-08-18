import { isMobileLiteMode } from '../utils/runtimeProfile';
import { WEB_BUILD_INFO } from '../utils/constants';

export const registerMobileLiteServiceWorker = () => {
  if (!isMobileLiteMode || !('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    const revision = encodeURIComponent(WEB_BUILD_INFO.revision || 'unknown');
    void navigator.serviceWorker.register(`/sw.js?revision=${revision}`).catch(() => undefined);
  });
};
