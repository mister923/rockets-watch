import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { OverlayPage } from './routes/OverlayPage';
import { ControllerPage } from './routes/ControllerPage';
import { ControlPage } from './routes/ControlPage';
import { InputPage } from './routes/InputPage';
import { SalvoBoardPage } from './routes/SalvoBoardPage';
import { FreqDeskPage } from './routes/FreqDeskPage';
import { TeamPortalPage } from './routes/TeamPortalPage';
import { SpectatorPage } from './routes/SpectatorPage';
import { FieldVoicePage } from './routes/FieldVoicePage';
import { DevPreviewPage } from './routes/DevPreviewPage';
import { CompanionPage } from './routes/CompanionPage';
import { EventsAdminPage } from './routes/admin/EventsAdminPage';
import { LoginPage } from './routes/LoginPage';
import { SignupPage } from './routes/SignupPage';
import { ViewAsBar } from './components/ViewAsBar';
import { JudgePage } from './routes/JudgePage';
import { ManageConsole } from './routes/manage/ManageConsole';
import { CertificatePage } from './routes/CertificatePage';
import { CertificateVerifyPage } from './routes/CertificateVerifyPage';
import { PageGate } from './routes/PageGate';
import { AuthGate } from './routes/AuthGate';
import { ActiveEventProvider } from './eventData/ActiveEventProvider';
import { AuthProvider } from './lib/auth';
import { ThemeController } from './lib/theme';

import './styles/theme.css';
import './styles/base.css';
import './styles/broadcastTheme.css';
import './styles/graphicsBase.css';
import './styles/overlay.css';
import './styles/panels.css';
import './styles/effects.css';
import './styles/control.css';

const ROUTES: Array<{ path: string; label: string; group: 'public' | 'protected' }> = [
  { path: '/spectator', label: 'Spectator Board', group: 'public' },
  { path: '/team-portal', label: 'Team Portal', group: 'public' },
  { path: '/manage', label: 'Competition Management', group: 'protected' },
  { path: '/judge', label: 'Judge Portal', group: 'protected' },
  { path: '/input', label: 'Launch Ops', group: 'protected' },
  { path: '/salvo', label: 'Salvo Board', group: 'protected' },
  { path: '/freq', label: 'Frequency Desk', group: 'protected' },
  { path: '/controller', label: 'Graphics Controller', group: 'protected' },
  { path: '/overlay', label: 'OBS Overlay', group: 'protected' },
  { path: '/field-voice', label: 'Field Voice', group: 'protected' },
  { path: '/companion', label: 'Companion Deck', group: 'protected' },
  { path: '/dev-preview', label: 'Template Preview', group: 'protected' },
  { path: '/control', label: 'Model Control', group: 'protected' },
];

function LaunchCanvas() {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    const stars = Array.from({ length: 110 }, (_, i) => ({
      x: (i * 149) % 997,
      y: (i * 83) % 601,
      r: 0.5 + ((i * 7) % 16) / 16,
      phase: i * 0.37,
    }));

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(canvas.clientWidth * dpr);
      canvas.height = Math.floor(canvas.clientHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (time: number) => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const t = time / 1000;

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#05070a';
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      ctx.globalAlpha = 0.18;
      ctx.strokeStyle = '#54606f';
      ctx.lineWidth = 1;
      for (let x = -80; x < w + 120; x += 86) {
        ctx.beginPath();
        ctx.moveTo(x + ((t * 8) % 86), 0);
        ctx.lineTo(x - h * 0.28 + ((t * 8) % 86), h);
        ctx.stroke();
      }
      ctx.restore();

      for (const star of stars) {
        const x = (star.x / 997) * w;
        const y = (star.y / 601) * h * 0.82;
        ctx.globalAlpha = 0.32 + Math.sin(t * 1.5 + star.phase) * 0.18;
        ctx.fillStyle = '#f5f7fa';
        ctx.beginPath();
        ctx.arc(x, y, star.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      const compact = w < 620;
      const cx = w * (compact ? 0.86 : 0.68);
      const base = h * (compact ? 0.78 : 0.74);
      const lift = Math.sin(t * 1.4) * 8;

      ctx.save();
      ctx.translate(cx, base + lift);
      if (compact) ctx.scale(0.72, 0.72);

      for (let i = 0; i < 18; i += 1) {
        const spread = 22 + i * 8 + Math.sin(t * 2 + i) * 4;
        const py = 48 + i * 13;
        ctx.globalAlpha = Math.max(0, 0.48 - i * 0.018);
        ctx.fillStyle = i < 5 ? '#f4b647' : i < 11 ? '#d65433' : '#65717f';
        ctx.beginPath();
        ctx.ellipse(Math.sin(t * 3 + i) * 6, py, spread, 10 + i * 2.2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      ctx.fillStyle = '#e8edf2';
      ctx.strokeStyle = '#8996a8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -138);
      ctx.bezierCurveTo(28, -94, 26, -25, 15, 40);
      ctx.lineTo(-15, 40);
      ctx.bezierCurveTo(-26, -25, -28, -94, 0, -138);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#d64135';
      ctx.beginPath();
      ctx.moveTo(0, -138);
      ctx.bezierCurveTo(18, -110, 17, -93, 10, -82);
      ctx.lineTo(-10, -82);
      ctx.bezierCurveTo(-17, -93, -18, -110, 0, -138);
      ctx.fill();

      ctx.fillStyle = '#202832';
      ctx.fillRect(-11, -38, 22, 12);
      ctx.fillRect(-11, 3, 22, 12);

      ctx.fillStyle = '#b9362f';
      ctx.beginPath();
      ctx.moveTo(-15, 18);
      ctx.lineTo(-42, 52);
      ctx.lineTo(-14, 42);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(15, 18);
      ctx.lineTo(42, 52);
      ctx.lineTo(14, 42);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#0a0d11';
      ctx.fillRect(0, h * 0.88, w, h * 0.12);
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = '#2c333c';
      for (let x = -40; x < w + 60; x += 76) {
        ctx.fillRect(x, h * 0.87 + Math.sin(t + x) * 2, 54, 4);
      }
      ctx.globalAlpha = 1;

      raf = requestAnimationFrame(draw);
    };

    resize();
    window.addEventListener('resize', resize);
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas ref={ref} className="landing-canvas" aria-hidden />;
}

function Index() {
  const publicRoutes = ROUTES.filter((r) => r.group === 'public');
  const protectedRoutes = ROUTES.filter((r) => r.group === 'protected');

  return (
    <div className="landing-page">
      <section className="landing-hero" aria-labelledby="landing-title">
        <LaunchCanvas />
        <div className="landing-hero-copy">
          <p className="landing-kicker">Competition Broadcast Graphics</p>
          <h1 id="landing-title">ROCKETS.watch</h1>
          <p className="landing-lede">Launch-day data, team profiles, and live show control for collegiate rocketry.</p>
          <div className="landing-actions" aria-label="Primary routes">
            <Link className="landing-action primary" to="/signup">Sign up / Register a team</Link>
            <Link className="landing-action" to="/spectator">Spectator Board</Link>
            <Link className="landing-action" to="/login">Sign in</Link>
          </div>
        </div>
      </section>

      <section className="landing-routes" aria-labelledby="routes-title">
        <div className="landing-section-head">
          <p className="landing-kicker">Routes</p>
          <h2 id="routes-title">Choose a console</h2>
        </div>
        <div className="landing-route-groups">
          <nav className="landing-route-group" aria-label="Public routes">
            <h3>Public</h3>
            {publicRoutes.map((route) => (
              <Link key={route.path} className="landing-route" to={route.path}>
                <span>{route.label}</span>
                <code>{route.path}</code>
              </Link>
            ))}
          </nav>
          <nav className="landing-route-group" aria-label="Protected routes">
            <h3>Operations</h3>
            {protectedRoutes.map((route) => (
              <Link key={route.path} className="landing-route" to={route.path}>
                <span>{route.label}</span>
                <code>{route.path}</code>
              </Link>
            ))}
          </nav>
        </div>
        <p className="landing-credit">a hobby project by Matt Ryan</p>
      </section>
    </div>
  );
}

// No StrictMode: it double-mounts components in dev, which would create and
// destroy a second WebGL context on the overlay's rocket-intro template.
createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <ThemeController />
    <ActiveEventProvider>
      <AuthProvider>
      <ViewAsBar />
      <Routes>
        {/* Public: landing, spectator dashboard, and team portal. */}
        <Route path="/" element={<Index />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/team-portal" element={<TeamPortalPage />} />
        <Route path="/spectator" element={<SpectatorPage />} />
        {/* Public certificate verification — anyone scanning a certificate QR can reach it. */}
        <Route path="/certificate/verify" element={<CertificateVerifyPage />} />
        {/* Everything else is behind the access code.
            /overlay is gated too — the OBS source unlocks via ?gate=<hash>. */}
        <Route path="/overlay" element={<PageGate><OverlayPage /></PageGate>} />
        <Route path="/field-voice" element={<PageGate><FieldVoicePage /></PageGate>} />
        <Route path="/controller" element={<PageGate><ControllerPage /></PageGate>} />
        <Route path="/control" element={<PageGate><ControlPage /></PageGate>} />
        {/* Ops & management surfaces — real per-user login + role check
            (replaces the shared gate). Machine surfaces above keep PageGate. */}
        <Route path="/input" element={<AuthGate perm="read"><InputPage /></AuthGate>} />
        <Route path="/salvo" element={<AuthGate perm="read"><SalvoBoardPage /></AuthGate>} />
        <Route path="/freq" element={<AuthGate perm="read"><FreqDeskPage /></AuthGate>} />
        <Route path="/judge" element={<AuthGate perm="scoresheet.write"><JudgePage /></AuthGate>} />
        <Route path="/manage" element={<AuthGate perm="event.manage"><ManageConsole /></AuthGate>} />
        {/* Certificate Studio — gated, and deliberately NOT in the landing ROUTES list. */}
        <Route path="/certificate" element={<PageGate><CertificatePage /></PageGate>} />
        <Route path="/competition-manager" element={<Navigate to="/manage" replace />} />
        <Route path="/admin/events" element={<AuthGate perm="event.create"><EventsAdminPage /></AuthGate>} />
        <Route path="/dev-preview" element={<PageGate><DevPreviewPage /></PageGate>} />
        <Route path="/companion" element={<PageGate><CompanionPage /></PageGate>} />
      </Routes>
      </AuthProvider>
    </ActiveEventProvider>
  </BrowserRouter>,
);
