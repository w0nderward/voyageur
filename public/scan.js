// Scan a friend's QR code with the camera. Only the browser's own barcode reader is used, and only after a tap.
// Where it is missing (some iPhones), the phone's camera app opens the same address.
export const canScan = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && 'BarcodeDetector' in globalThis;

// Calls onUsername(name) when it sees a code for a friend address on this server. Returns a function that stops the camera.
export function scanFriendCode({ h, mount, onUsername, onError }) {
  let stream = null; let stopped = false; let timer = 0;
  const stop = () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); mount.replaceChildren(); };
  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (stopped) return stop();
      const video = h('video', { class: 'scan-video', playsinline: true, muted: true, autoplay: true, 'aria-label': 'Camera view' });
      video.srcObject = stream;
      mount.replaceChildren(video, h('p', { class: 'small muted' }, 'Point the camera at your friend’s code.'), h('button', { type: 'button', class: 'quiet', onclick: stop }, 'Cancel'));
      await video.play().catch(() => {});
      const detector = new globalThis.BarcodeDetector({ formats: ['qr_code'] });
      const look = async () => {
        if (stopped) return;
        try {
          for (const code of await detector.detect(video)) {
            let url; try { url = new URL(code.rawValue); } catch { continue; }
            const m = url.origin === location.origin && url.pathname.match(/^\/friend\/([a-z0-9-]{3,30})$/);
            if (m) { stop(); onUsername(m[1]); return; }
          }
        } catch { /* the next frame may work */ }
        timer = setTimeout(look, 250);
      };
      look();
    } catch (e) {
      stop();
      onError(e?.name === 'NotAllowedError' ? 'The camera is blocked. Allow it for this site in your browser settings, or open your phone’s camera app and point it at the code.' : 'Could not start the camera. Open your phone’s camera app and point it at the code instead.');
    }
  })();
  return stop;
}
