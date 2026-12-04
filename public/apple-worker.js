// Parses the Apple Health export off the main thread so the page stays responsive.
import { parseAppleExport } from './apple-health.js';

self.onmessage = async (ev) => {
  const { file, since } = ev.data || {};
  let last = 0;
  try {
    const result = await parseAppleExport(file, {
      since: since || '',
      onProgress: (p) => {
        if (p - last >= 0.01 || p === 1) {
          last = p;
          self.postMessage({ type: 'progress', p });
        }
      },
    });
    self.postMessage({ type: 'done', result });
  } catch (e) {
    self.postMessage({ type: 'error', message: e && e.message ? e.message : String(e) });
  }
};
