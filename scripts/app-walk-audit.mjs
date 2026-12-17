/**
 * In-page legibility audit used by test-app-walk.mjs. Runs inside the browser, so
 * everything it needs lives in this one function. Returns a list of problems.
 *
 * Broadcast art is skipped (data drawn at 1920x1080 and scaled into a preview
 * is video, not laptop text), and so are disabled controls.
 */
export function auditPage({ skip }) {
  const problems = [];
  const add = (kind, el, detail) => {
    const cls = typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).join('.')}` : '';
    const text = (el.value ?? el.innerText ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 48);
    const parent = el.parentElement && typeof el.parentElement.className === 'string' ? el.parentElement.className.split(' ')[0] : '';
    problems.push({ kind, where: `${parent ? `.${parent} > ` : ''}${el.tagName.toLowerCase()}${cls}`, text, detail });
  };
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const cache = new Map();
  const rgba = (value) => {
    if (cache.has(value)) return cache.get(value);
    const m = value.match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/);
    let out;
    if (m) out = [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]];
    else {
      ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = value; ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      out = [d[0], d[1], d[2], d[3] / 255];
    }
    cache.set(value, out);
    return out;
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  /** Every colour that can sit behind `el` (gradients contribute each stop). */
  const backdrops = (el) => {
    const layers = [];
    for (let n = el; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      const stops = s.backgroundImage.includes('gradient') ? (s.backgroundImage.match(/rgba?\([^)]+\)|color\(srgb [^)]+\)/g) ?? []).map(rgba) : [];
      if (s.backgroundImage.includes('url(')) return null; // photo: cannot be judged numerically
      const bg = rgba(s.backgroundColor);
      if (stops.length) layers.push(stops);
      if (bg[3] > 0) layers.push([bg]);
      if (bg[3] >= 0.999 || (stops.length && stops.every((c) => c[3] >= 0.999))) break;
    }
    let colours = [[255, 255, 255, 1]];
    for (const layer of layers.reverse()) colours = layer.flatMap((top) => colours.map((c) => over(top, c))).slice(0, 12);
    return colours;
  };
  const opacityOf = (el) => { let o = 1; for (let n = el; n; n = n.parentElement) o *= +getComputedStyle(n).opacity; return o; };
  const scaleOf = (el) => { let k = 1; for (let n = el; n; n = n.parentElement) { const t = getComputedStyle(n).transform; if (t && t !== 'none') { const m = new DOMMatrix(t); k *= Math.hypot(m.a, m.b); } } return k; };
  const visible = (el) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const scrollsX = (el) => ['auto', 'scroll'].includes(getComputedStyle(el).overflowX);
  const skipped = (el) => skip && el.closest(skip);
  const disabled = (el) => el.closest(':disabled, [aria-disabled="true"], fieldset:disabled');
  const W = document.documentElement.clientWidth;
  const H = document.documentElement.clientHeight;

  const texts = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (['SCRIPT', 'STYLE', 'OPTION', 'DATALIST', 'NOSCRIPT'].includes(el.tagName) || skipped(el) || !visible(el)) continue;
    const isField = ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName);
    const typed = isField && !['checkbox', 'radio', 'color', 'range', 'hidden', 'file', 'image'].includes(el.type);
    const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
    const s = getComputedStyle(el);

    if ((isField || ['BUTTON', 'A'].includes(el.tagName)) && el.type !== 'hidden') {
      const r = el.getBoundingClientRect();
      let contained = false;
      for (let n = el.parentElement; n && !contained; n = n.parentElement) contained = scrollsX(n) && n.clientWidth < W - 40;
      if (r.width && !contained && (r.right > W + 1 || r.left < -1)) add('offscreen', el, `x ${Math.round(r.left)}..${Math.round(r.right)} of ${W}`);
    }
    if (!own.length && !typed) continue;
    if (el.tagName === 'TEXTAREA' ? false : typed && !el.value && !el.placeholder) continue;

    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) continue;
    const fontPx = parseFloat(s.fontSize) * scaleOf(el);
    if (fontPx < 11.95) add('small-text', el, `${fontPx.toFixed(1)}px`);

    if (!disabled(el)) {
      const usesPlaceholder = typed && !el.value;
      const colour = usesPlaceholder ? getComputedStyle(el, '::placeholder') : s;
      const bgs = backdrops(el);
      if (bgs) {
        const fg = rgba(el.tagName.toLowerCase() === 'text' ? s.fill : colour.color);
        const alpha = fg[3] * opacityOf(el) * (usesPlaceholder ? +colour.opacity : 1);
        const worst = Math.min(...bgs.map((bg) => ratio(over([fg[0], fg[1], fg[2], alpha], bg), bg)));
        const large = fontPx >= 24 || (fontPx >= 18.66 && +s.fontWeight >= 700);
        if (worst < (large ? 3 : 4.5) - 0.02) add('contrast', el, `${worst.toFixed(2)}:1${usesPlaceholder ? ' placeholder' : ''}`);
      }
    }
    if (el.ownerSVGElement) continue;
    if (['INPUT', 'TEXTAREA'].includes(el.tagName) ? typed && el.tagName === 'INPUT' && !['date', 'time', 'datetime-local', 'number'].includes(el.type) && el.scrollWidth > el.clientWidth + 2
      : !isField && s.display !== 'inline' && ['hidden', 'clip'].includes(s.overflowX) && el.scrollWidth > el.clientWidth + 1 && !el.title && !el.closest('[title]')) {
      add('clipped', el, `${el.scrollWidth} in ${el.clientWidth}`);
    }
    if (!isField && ['hidden', 'clip'].includes(s.overflowY) && el.scrollHeight > el.clientHeight + 3 && s.display !== 'inline') add('clipped', el, `height ${el.scrollHeight} in ${el.clientHeight}`);

    for (const node of own) {
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) if (r.width > 3 && r.height > 3) texts.push({ el, r });
    }
    if (typed) texts.push({ el, r: box });
  }

  // Covered or overlapping text, judged where the reader can see it now.
  const seen = new Set();
  for (const { el, r } of texts) {
    if (seen.has(el)) continue;
    for (const fx of [0.12, 0.5, 0.88]) {
      const x = r.left + r.width * fx; const y = r.top + r.height / 2;
      if (x < 1 || y < 1 || x > W - 1 || y > H - 1) continue;
      const stack = document.elementsFromPoint(x, y);
      const top = stack[0];
      if (!top || top === el || el.contains(top) || top.contains(el)) continue;
      if (!stack.includes(el) && getComputedStyle(el).pointerEvents !== 'none') {
        // Scrolled out of an inner scroller, or under a sticky bar: not a defect.
        let hidden = false;
        for (let n = el.parentElement; n && !hidden; n = n.parentElement) {
          if (getComputedStyle(n).overflow !== 'visible') { const b = n.getBoundingClientRect(); hidden = x < b.left || x > b.right || y < b.top || y > b.bottom; }
        }
        if (hidden) continue;
      }
      const positioned = (n) => { for (; n; n = n.parentElement) if (getComputedStyle(n).position === 'sticky') return true; return false; };
      if (positioned(top) && !positioned(el)) continue;
      if (top.closest('[role="dialog"], .sd-overlay')) continue;
      const own = [...top.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      const opaque = rgba(getComputedStyle(top).backgroundColor)[3] > 0.5;
      if (!own && !opaque && !['IMG', 'BUTTON', 'INPUT', 'SELECT'].includes(top.tagName)) continue;
      seen.add(el);
      add('covered', el, `by ${top.tagName.toLowerCase()}.${String(top.className?.baseVal ?? top.className).split(' ')[0]} at ${Math.round(x)},${Math.round(y)}`);
      break;
    }
  }

  // Page-level sideways scroll: the document, or any scroller about as wide as it.
  for (const el of [document.documentElement, ...document.body.querySelectorAll('*')]) {
    if (el.clientWidth < W * 0.7 || el.scrollWidth <= el.clientWidth + 1 || skipped(el)) continue;
    const ox = getComputedStyle(el).overflowX;
    if (el === document.documentElement || ['auto', 'scroll'].includes(ox)) add('page-scroll-x', el, `${el.scrollWidth} in ${el.clientWidth}`);
  }

  const unique = new Map();
  for (const p of problems) {
    const key = `${p.kind}|${p.where}`;
    if (unique.has(key)) unique.get(key).count += 1; else unique.set(key, { ...p, count: 1 });
  }
  return [...unique.values()];
}
