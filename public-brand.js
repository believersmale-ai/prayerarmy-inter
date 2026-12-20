/* Apply the same visible identity to the original crest and uploaded seals.
 * Images are never modified; a circular display mask is permitted only if
 * inspecting the square image confirms that its clipped corners are blank.
 * Wide/other custom wordmarks remain fully visible, without duplicated text.
 */
(() => {
  'use strict';
  const fallback = '/assets/images/prayer-army-logo.png';
  const pending = new WeakMap();
  const resolveLogo = (source) => {
    try {
      const url = new URL(source || fallback, location.href);
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
    } catch { /* Invalid URLs use the bundled brand. */ }
    return new URL(fallback, location.href).href;
  };
  const isBundled = (source) => {
    const url = new URL(source, location.href);
    return url.origin === location.origin && /^\/assets\/images\/prayer-army-logo(?:\.original)?\.png$/i.test(url.pathname);
  };
  const isNearSquare = (w, h) => w > 0 && h > 0 && Math.abs(w / h - 1) <= 0.06;

  // Check the pixels outside the inscribed circle at a small resolution.
  // White/transparent corners can be masked without cutting actual artwork.
  const hasBlankSealCorners = (pixels, size) => {
    if (!pixels || size < 8 || pixels.length !== size * size * 4) return false;
    let outside = 0, blank = 0;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = (x + .5) / size - .5;
      const dy = (y + .5) / size - .5;
      if (dx * dx + dy * dy <= .25) continue;
      outside++;
      const i = 4 * (y * size + x);
      if (pixels[i + 3] <= 24 || (pixels[i] >= 232 && pixels[i + 1] >= 232 && pixels[i + 2] >= 232)) blank++;
    }
    return outside > 0 && blank / outside >= .96;
  };
  const getCustomKind = (image) => {
    if (!isNearSquare(image.naturalWidth, image.naturalHeight)) return 'custom';
    try {
      const size = 64;
      const canvas = document.createElement('canvas');
      canvas.width = size; canvas.height = size;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (context) {
        context.drawImage(image, 0, 0, size, size);
        if (hasBlankSealCorners(context.getImageData(0, 0, size, size).data, size)) return 'uploaded-crest';
      }
    } catch { /* CORS/transparent SVG inspection may be unavailable. Keep the full image. */ }
    return 'custom-square';
  };
  const setLogo = (image, source) => {
    if (!image) return '';
    const brand = image.closest('[data-logo-kind]');
    if (!brand) return '';
    const url = resolveLogo(source);
    const prior = pending.get(image);
    if (prior) {
      image.removeEventListener('load', prior.onLoad);
      image.removeEventListener('error', prior.onError);
    }
    const bundled = isBundled(url);
    brand.dataset.logoKind = bundled ? 'crest' : 'custom';
    const task = {
      onLoad: () => {
        if (pending.get(image) !== task || image.src !== url) return;
        brand.dataset.logoKind = bundled ? 'crest' : getCustomKind(image);
      },
      onError: () => {
        if (pending.get(image) !== task || bundled) return;
        setLogo(image, fallback);
      },
    };
    pending.set(image, task);
    image.addEventListener('load', task.onLoad, { once: true });
    image.addEventListener('error', task.onError, { once: true });
    if (image.src !== url) image.src = url;
    if (image.complete && image.naturalWidth > 0) task.onLoad();
    else if (image.complete && image.naturalWidth === 0) task.onError();
    return url;
  };

  // Called by the existing homepage settings controller. Document pages
  // already render the published logo server-side; enhance their display.
  window.PAIPublicBrand = Object.freeze({ setLogo, hasBlankSealCorners, isNearSquare });
  const init = () => {
    document.querySelectorAll('[data-logo-kind]').forEach(brand => {
      const image = brand.querySelector('img');
      if (image) setLogo(image, image.getAttribute('src'));
    });
    // The Academy and blog do not run the homepage controller.
    // Resolve uploaded logo paths from the site root, including on nested posts.
    const independent = [...document.querySelectorAll('[data-pai-brand-settings]')];
    if (!independent.length) return;
    fetch('/api/settings', { cache: 'no-store' })
      .then(response => response.ok ? response.json() : null)
      .then(settings => {
        if (!settings?.general?.logoUrl) return;
        const logoUrl = new URL(settings.general.logoUrl, location.origin + "/").href;
        independent.forEach(brand => {
          const image = brand.querySelector('img');
          const resolved = setLogo(image, logoUrl);
          if (resolved) {
            const favicon = document.querySelector('link[rel="icon"]');
            if (favicon) favicon.href = resolved;
          }
        });
      }).catch(() => { /* Offline preview retains the bundled brand. */ });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
