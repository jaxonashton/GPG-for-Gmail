// Runs on the extension's own pages: shows a "new version available" notice,
// and swaps in the parts about unfinished features in preview builds.
import { isPreview, send } from './browser-api.js';

if (isPreview) {
  for (const el of document.querySelectorAll('[data-preview]')) el.hidden = el.dataset.preview === 'off';
}

const el = document.getElementById('update');
if (el) {
  send({ type: 'checkUpdate' }).then((res) => {
    if (!res || !res.available) return;
    el.textContent = '';
    const link = document.createElement('a');
    link.href = res.url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = `GPGmail ${res.version} is available. Download it`;
    el.append(link);
    el.hidden = false;
  }).catch(() => {});
}
