/* ==========================================================================
   Theme control for ROCKETS.watch tool surfaces.

   A single source of truth: <html data-theme="dark"> (absent => light). The
   <ThemeController> below applies the right default per route and renders the
   segmented toggle. There is one global user override (localStorage); once the
   operator picks a theme it wins everywhere, otherwise each surface uses its
   own default — public surfaces light, operator consoles dark.

   The matching pre-paint snippet in index.html sets the initial theme before
   first paint to avoid a flash; keep OPERATOR_SEGMENTS in sync with it.
   ========================================================================== */

import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'rockets.theme';

/** First path segment of each operator console (defaults to dark). */
const OPERATOR_SEGMENTS = new Set([
  'controller',
  'control',
  'input',
  'dev-preview',
  'companion',
  'field-voice',
]);

/** The overlay route is transparent broadcast output — never themed. */
const UNTHEMED_SEGMENTS = new Set(['overlay']);

/**
 * Audience surfaces that are ALWAYS light — the team, competition-management and
 * judge consoles are designed for a clean light system and must not be flipped
 * dark by the global operator override.
 */
const LIGHT_LOCKED_SEGMENTS = new Set(['team-portal', 'manage', 'judge']);

function firstSegment(pathname: string): string {
  return pathname.split('/')[1] ?? '';
}

export function isUnthemed(pathname: string): boolean {
  return UNTHEMED_SEGMENTS.has(firstSegment(pathname));
}

export function isLightLocked(pathname: string): boolean {
  return LIGHT_LOCKED_SEGMENTS.has(firstSegment(pathname));
}

export function defaultThemeFor(pathname: string): Theme {
  return OPERATOR_SEGMENTS.has(firstSegment(pathname)) ? 'dark' : 'light';
}

function readOverride(): Theme | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

function writeOverride(theme: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    /* storage unavailable — theme just won't persist */
  }
}

/** Effective theme for a route = explicit user override, else route default.
 *  Light-locked audience surfaces ignore the override entirely. */
function effectiveTheme(pathname: string): Theme {
  if (isLightLocked(pathname)) return 'light';
  return readOverride() ?? defaultThemeFor(pathname);
}

function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  if (theme === 'dark') root.dataset.theme = 'dark';
  else delete root.dataset.theme;
}

/**
 * Mount once inside the router. Keeps <html data-theme> in sync with the
 * current route's default (honouring any saved override) and renders the
 * fixed theme toggle. Renders nothing on the unthemed overlay route.
 */
export function ThemeController() {
  const { pathname } = useLocation();
  const unthemed = isUnthemed(pathname);
  const lightLocked = isLightLocked(pathname);
  const [theme, setTheme] = useState<Theme>(() => effectiveTheme(pathname));

  useEffect(() => {
    if (unthemed) return;
    const next = effectiveTheme(pathname);
    setTheme(next);
    applyTheme(next);
  }, [pathname, unthemed]);

  if (unthemed) return null;
  // Light-locked audience surfaces don't offer a theme toggle — they're always light.
  if (lightLocked) return null;

  const choose = (next: Theme) => {
    writeOverride(next);
    setTheme(next);
    applyTheme(next);
  };

  return (
    <div className="theme-switch" role="radiogroup" aria-label="Color theme">
      {(['light', 'dark'] as Theme[]).map((opt) => (
        <button
          key={opt}
          type="button"
          className={`theme-switch-opt${theme === opt ? ' is-active' : ''}`}
          role="radio"
          aria-checked={theme === opt}
          onClick={() => choose(opt)}
        >
          {opt}
        </button>
      ))}
    </div>
  );
}
