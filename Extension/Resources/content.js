(() => {
  const MIN_W = 48;
  const MAX_TRIES = 4;
  const label = (text, width, height) => 'data:image/svg+xml,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<text x="50%" y="${height - 6}" font-family="-apple-system,sans-serif" font-size="12" fill="#888" text-anchor="middle">${text}</text></svg>`);
  const HINT = label('Tap to load image', 130, 22);
  const HINT_SHORT = label('Load', 40, 20);
  const marked = new WeakSet();
  const send = (msg) => browser.runtime.sendMessage(msg).catch(() => null);

  const host = (location.ancestorOrigins?.length
    ? new URL(location.ancestorOrigins[location.ancestorOrigins.length - 1]).hostname
    : location.hostname).replace(/^www\./, '');
  const lowres = browser.storage.local.get('settings').then(({ settings = {} }) =>
    Object.values(settings).some((e) => e.what === 'small'
      && (host === e.domain || host.endsWith('.' + e.domain)) && (!e.until || e.until > Date.now())))
    .catch(() => false);

  const isBlocked = (img) => img.complete && img.naturalWidth === 0
    && /^https?:/i.test(img.currentSrc || img.src || '');

  function paintHint(img) {
    const { width, height } = img.getBoundingClientRect();
    const text = width >= 130 && height >= 24 ? HINT : width >= 44 && height >= 20 ? HINT_SHORT : null;
    img.style.setProperty('background', text ? `#8881 url("${text}") center no-repeat` : '#8881', 'important');
  }

  const resized = new ResizeObserver((entries) => entries.forEach(({ target }) => paintHint(target)));

  function showHint(img) {
    img.style.setProperty('outline', '1px dashed #9998', 'important');
    paintHint(img);
    resized.observe(img);
    img.addEventListener('click', load, { capture: true, once: true });
  }

  function hideHint(img) {
    resized.unobserve(img);
    img.style.removeProperty('outline');
    img.style.removeProperty('background');
  }

  const nearScreen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      nearScreen.unobserve(target);
      loadImage(target);
    }
  }, { rootMargin: '50% 0px' });

  const previews = new WeakMap();
  const restored = new WeakSet();
  new MutationObserver((changes) => {
    for (const { target, oldValue } of changes) {
      if (target instanceof HTMLImageElement && oldValue?.startsWith('data:image/')
          && /^https?:/i.test(target.getAttribute('src') || '')) previews.set(target, oldValue);
    }
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['src'], attributeOldValue: true });

  function restorePreview(img) {
    const preview = previews.get(img);
    if (!preview || restored.has(img)) return false;
    restored.add(img);
    img.removeAttribute('srcset');
    img.src = preview;
    return true;
  }

  async function mark(img) {
    if (marked.has(img) || !isBlocked(img)) return;
    marked.add(img);
    if (await cheapNetwork()) return heal(img);
    if (await lowres) return nearScreen.observe(img);
    if (!restorePreview(img)) showHint(img);
  }

  let cheap = null;
  const cheapNetwork = () =>
    (cheap ??= send({ type: 'network' }).then((n) => n?.known && !n.expensive));

  function heal(img) {
    nearScreen.unobserve(img);
    hideHint(img);
    img.removeEventListener('click', load, { capture: true });
    const picture = img.parentElement?.tagName === 'PICTURE' ? img.parentElement : null;
    for (const el of [...(picture?.querySelectorAll('source') ?? []), img]) {
      for (const attr of ['srcset', 'src']) if (el.hasAttribute(attr)) el.setAttribute(attr, el.getAttribute(attr));
    }
  }

  async function healMedia() {
    if (!(await cheapNetwork())) return;
    for (const m of document.querySelectorAll('video, audio')) {
      if (m.error || m.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) m.load();
    }
  }

  function parseSrcset(srcset) {
    const out = [];
    let i = 0;
    while (srcset && i < srcset.length) {
      while (i < srcset.length && /[\s,]/.test(srcset[i])) i++;
      let url = '';
      while (i < srcset.length && !/\s/.test(srcset[i])) url += srcset[i++];
      let descriptor = '';
      if (url.endsWith(',')) url = url.replace(/,+$/, '');
      else while (i < srcset.length && srcset[i] !== ',') descriptor += srcset[i++];
      const m = /([\d.]+)\s*([wx])\b/i.exec(descriptor);
      const value = m ? parseFloat(m[1]) : 1;
      const unit = m ? m[2].toLowerCase() : 'x';
      const sane = value > 0 && (unit === 'w' ? value <= 20000 : value <= 10);
      if (url && sane) out.push({ url, value, unit, guessed: !m });
    }
    return out;
  }

  const mediaMatches = (query) => {
    try { return matchMedia(query).matches; } catch { return false; }
  };

  function sizesWidth(sizes) {
    for (const entry of (sizes || '').split(',')) {
      const m = /^(.*?)\s*((?:calc|min|max|clamp)\(.*\)|[^\s()]+)$/i.exec(entry.trim());
      if (!m || (m[1] && !mediaMatches(m[1])) || m[2].toLowerCase() === 'auto') continue;
      const probe = document.createElement('div');
      probe.style.cssText = `position:absolute;visibility:hidden;height:0;width:${m[2]}`;
      document.documentElement.append(probe);
      const width = probe.getBoundingClientRect().width;
      probe.remove();
      if (width > 0) return width;
    }
    return innerWidth;
  }

  function slotWidth(img, sizes) {
    const laidOut = img.getBoundingClientRect().width;
    const fromSizes = sizesWidth(sizes);
    return laidOut >= MIN_W ? Math.min(laidOut, fromSizes) : fromSizes;
  }

  const WEIGHT = { jxl: 0.6, avif: 0.62, heic: 0.65, webp: 0.66, jpeg: 1, gif: 3, png: 8 };
  const EXT = { avif: 'avif', jxl: 'jxl', webp: 'webp', jpg: 'jpeg', jpeg: 'jpeg', jfif: 'jpeg',
                heic: 'heic', heif: 'heic', png: 'png', gif: 'gif' };
  const formatOf = (type, url) => {
    const fromType = type?.trim().toLowerCase().replace(/^image\//, '').replace(/^jpg$/, 'jpeg');
    if (WEIGHT[fromType]) return fromType;
    return EXT[/\.(\w+)$/.exec(new URL(url).pathname)?.[1]?.toLowerCase()] || 'jpeg';
  };

  function widthFromUrl(url) {
    const { pathname, searchParams } = new URL(url);
    const ok = (n) => (n >= 16 && n <= 4000 ? n : null);
    for (const key of ['w', 'width', 'imwidth']) {
      const n = ok(parseInt(searchParams.get(key), 10));
      if (n) return n;
    }
    const nums = [...pathname.matchAll(/(?:^|[^a-z\d])(\d{2,4})(?:w|px|x\d{2,4})?(?=[^a-z\d]|$)/gi)];
    return nums.map((m) => ok(+m[1])).filter(Boolean).at(-1) ?? null;
  }

  function candidates(img) {
    const found = new Map();
    let widest = 0;
    const add = (srcset, sizes, type, width) => {
      const slot = slotWidth(img, sizes);
      for (const c of parseSrcset(srcset)) {
        let url;
        try { url = new URL(c.url, document.baseURI).href; } catch { continue; }
        if (!/^https?:/i.test(url)) continue;
        const hint = width != null || c.guessed ? widthFromUrl(url) : null;
        const w = hint ?? width ?? (c.unit === 'w' ? c.value : c.value * slot);
        widest = Math.max(widest, w);
        const fills = w >= slot * 0.95;
        const bytes = w * w * WEIGHT[formatOf(type, url)];
        const prev = found.get(url);
        if (!prev || bytes < prev.bytes) found.set(url, { url, w, fills, bytes });
      }
    };
    const picture = img.parentElement?.tagName === 'PICTURE' ? img.parentElement : null;
    for (const source of picture?.querySelectorAll('source') ?? []) {
      if (source.media && !mediaMatches(source.media)) continue;
      add(source.getAttribute('srcset') || source.getAttribute('data-srcset'),
          source.getAttribute('sizes'), source.type);
    }
    const sizes = img.getAttribute('sizes') || img.getAttribute('data-sizes');
    add(img.getAttribute('srcset'), sizes);
    add(img.getAttribute('data-srcset'), sizes);
    const srcWidth = Math.max(widest, slotWidth(img, sizes) * 2);
    for (const attr of ['src', 'data-src', 'data-lazy-src', 'data-original']) {
      const v = img.getAttribute(attr)?.trim();
      if (v) add(v.replace(/\s/g, '%20'), null, null, srcWidth);
    }
    return [...found.values()].sort((a, b) =>
      (b.fills - a.fills) || (a.fills ? a.bytes - b.bytes : b.w - a.w)
    ).map((c) => c.url);
  }

  async function tryLoad(img, url) {
    const res = await browser.runtime.sendMessage({ type: 'load-image', url });
    if (!res?.url) return false;
    const ok = await new Promise((resolve) => {
      img.addEventListener('load', () => resolve(true), { once: true });
      img.addEventListener('error', () => resolve(false), { once: true });
      img.src = res.url;
    });
    browser.runtime.sendMessage({ type: 'image-done', id: res.id });
    return ok && img.naturalWidth > 0;
  }

  function load(event) {
    event.preventDefault();
    event.stopPropagation();
    loadImage(event.currentTarget);
  }

  async function loadImage(img) {
    const urls = candidates(img).slice(0, MAX_TRIES);
    hideHint(img);
    if (img.parentElement?.tagName === 'PICTURE') {
      img.parentElement.querySelectorAll('source').forEach((s) => s.remove());
    }
    img.removeAttribute('srcset');
    for (const url of urls) {
      if (await tryLoad(img, url)) return;
    }
    showHint(img);
  }

  document.addEventListener('error', ({ target }) => {
    if (target instanceof HTMLImageElement) mark(target);
    else if (target instanceof HTMLMediaElement || target instanceof HTMLSourceElement) healMedia();
  }, true);
  const sweep = () => { document.querySelectorAll('img').forEach(mark); healMedia(); };
  document.addEventListener('DOMContentLoaded', sweep);
  window.addEventListener('load', sweep);
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    cheap = null;
    if (!(await cheapNetwork())) return;
    document.querySelectorAll('img').forEach((img) => {
      if (isBlocked(img)) { marked.add(img); heal(img); }
    });
  });
})();
