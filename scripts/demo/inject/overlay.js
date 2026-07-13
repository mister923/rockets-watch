/**
 * overlay.js — in-page demo polish, installed via context.addInitScript().
 *
 * Playwright's page.mouse dispatches trusted input events, so document-level
 * listeners drive the fake cursor/ripples with zero driver coupling. The
 * driver talks to window.__demo for captions and spotlights.
 *
 * Idempotent; survives SPA navigation (init script re-runs on hard loads).
 */
(() => {
  if (window.__demo || window !== window.top) return;

  const CSS = `
    #__demo{position:fixed;inset:0;pointer-events:none;z-index:2147483647;
      font-family:'Inter','Segoe UI',system-ui,sans-serif}
    #__demo .cur{position:absolute;left:-100px;top:-100px;width:26px;height:26px;
      margin:-3px 0 0 -3px;transition:none;
      filter:drop-shadow(0 2px 4px rgba(0,0,0,.55))}
    #__demo .ripple{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;
      border:2.5px solid #7dd3fc;border-radius:50%;
      animation:__demoRip .55s ease-out forwards}
    @keyframes __demoRip{from{transform:scale(.25);opacity:.95}to{transform:scale(1.5);opacity:0}}
    #__demo .spot{position:absolute;border-radius:12px;opacity:0;
      box-shadow:0 0 0 9999px rgba(3,8,18,.52),0 0 0 2px rgba(125,211,252,.9),
        0 0 24px rgba(125,211,252,.35);
      transition:all .5s cubic-bezier(.4,0,.2,1)}
    #__demo .cap{position:absolute;left:50%;bottom:44px;
      transform:translateX(-50%) translateY(16px);opacity:0;white-space:nowrap;
      background:rgba(7,13,26,.9);color:#e2e8f0;
      border:1px solid rgba(125,211,252,.4);border-radius:999px;
      padding:11px 26px;font-size:21px;font-weight:500;letter-spacing:.02em;
      transition:opacity .35s ease,transform .35s ease;backdrop-filter:blur(8px);
      box-shadow:0 8px 24px rgba(0,0,0,.4)}
    #__demo .cap.on{opacity:1;transform:translateX(-50%) translateY(0)}
  `;

  const CURSOR_SVG =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26">
        <path d="M4 1 L4 19 L8.5 15 L12 23 L15.5 21.4 L12 13.6 L18 13.2 Z"
          fill="#f8fafc" stroke="#0f172a" stroke-width="1.6" stroke-linejoin="round"/>
      </svg>`,
    );

  const install = () => {
    if (document.getElementById('__demo')) return;
    const root = document.createElement('div');
    root.id = '__demo';
    root.innerHTML =
      `<style>${CSS}</style><div class="spot"></div><div class="cap"></div>` +
      `<img class="cur" src="${CURSOR_SVG}" alt="">`;
    document.documentElement.appendChild(root);
    const cur = root.querySelector('.cur');
    const spot = root.querySelector('.spot');
    const cap = root.querySelector('.cap');

    addEventListener(
      'mousemove',
      (e) => {
        cur.style.left = e.clientX + 'px';
        cur.style.top = e.clientY + 'px';
      },
      true,
    );
    addEventListener(
      'mousedown',
      (e) => {
        const r = document.createElement('div');
        r.className = 'ripple';
        r.style.left = e.clientX + 'px';
        r.style.top = e.clientY + 'px';
        root.appendChild(r);
        setTimeout(() => r.remove(), 700);
      },
      true,
    );

    window.__demo = {
      caption(text) {
        cap.textContent = text;
        cap.classList.add('on');
      },
      captionOff() {
        cap.classList.remove('on');
      },
      spotlight(sel) {
        const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
        if (!el) return false;
        const b = el.getBoundingClientRect();
        Object.assign(spot.style, {
          opacity: 1,
          left: b.x - 10 + 'px',
          top: b.y - 10 + 'px',
          width: b.width + 20 + 'px',
          height: b.height + 20 + 'px',
        });
        return true;
      },
      spotlightOff() {
        spot.style.opacity = 0;
      },
    };
  };

  if (document.readyState === 'loading') {
    addEventListener('DOMContentLoaded', install);
  } else {
    install();
  }
})();
