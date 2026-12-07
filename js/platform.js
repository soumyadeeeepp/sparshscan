// Small helpers that behave differently on a normal website (GitHub Pages,
// localhost) and inside a Claude artifact page (sandboxed: no camera, no
// confirm(), downloads only through the `downloads` capability).

let downloadsPromise = null;

/** The artifact `downloads` capability, or null on a normal website. */
export function getDownloads() {
  if (!downloadsPromise) {
    downloadsPromise = (async () => {
      try {
        if (!window.claude || typeof window.claude.use !== 'function') return null;
        return await Promise.race([window.claude.use('downloads'), new Promise((r) => setTimeout(() => r(null), 10000))]);
      } catch {
        return null;
      }
    })();
  }
  return downloadsPromise;
}

export function inArtifact() {
  return !!(window.claude && typeof window.claude.use === 'function');
}

/** Save a text file. Returns true if handed to the browser/host. */
export async function saveFile(name, text, mime = 'application/json') {
  const dl = inArtifact() ? await getDownloads() : null;
  if (dl) {
    try {
      await dl.save({ filename: name, data: text });
      return true;
    } catch (e) {
      if (e && e.code === 'declined') return false;
      throw e;
    }
  }
  const blob = new Blob([text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
  return true;
}

/** In-page yes/no dialog (window.confirm is blocked in artifacts). */
export function confirmDialog(message, okText, cancelText) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.innerHTML = `<div class="modal-content" role="alertdialog" aria-modal="true">
      <p class="confirm-msg"></p>
      <div class="row">
        <button class="btn" data-ans="no"></button>
        <button class="btn primary danger-fill" data-ans="yes"></button>
      </div></div>`;
    wrap.querySelector('.confirm-msg').textContent = message;
    wrap.querySelector('[data-ans="no"]').textContent = cancelText;
    wrap.querySelector('[data-ans="yes"]').textContent = okText;
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ans]');
      if (!b && e.target !== wrap) return;
      e.stopPropagation();
      wrap.remove();
      resolve(!!b && b.dataset.ans === 'yes');
    });
    document.body.appendChild(wrap);
    wrap.querySelector('[data-ans="no"]').focus();
  });
}

/** Load an image file, scaled so its longest side is at most maxSide. */
export async function loadImageFile(file, maxSide = 1280) {
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    bmp = await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => {
        URL.revokeObjectURL(url);
        resolve(im);
      };
      im.onerror = (err) => {
        URL.revokeObjectURL(url);
        reject(err);
      };
      im.src = url;
    });
  }
  const w0 = bmp.width;
  const h0 = bmp.height;
  const k = Math.min(1, maxSide / Math.max(w0, h0));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w0 * k);
  canvas.height = Math.round(h0 * k);
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0, canvas.width, canvas.height);
  if (bmp.close) bmp.close();
  return canvas;
}
