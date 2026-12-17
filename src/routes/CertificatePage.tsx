import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SignaturePad } from '../components/SignaturePad';
import { defaultTemplate, bodyFor, headingFor, newSignatureZone, newLogo } from '../certificates/defaults';
import { parseAttendees, isValidEmail } from '../certificates/csv';
import {
  issueCertificate,
  finalizeCertificate,
  sendCertificate,
  revokeCertificate,
  listCertificates,
  certificatePdfUrl,
  bytesToBase64,
} from '../certificates/api';
import type { Attendee, CertificateKind, CertificateTemplate, IssuedCertificate, PlacedImage } from '../certificates/types';
import type { RenderAuth } from '../certificates/renderCertificate';
import '../styles/certificate.css';

const TEMPLATE_KEY = 'cert-template-v1';

/** Restore a previously "locked-in" design, falling back to the ESRA defaults. */
function loadTemplate(): CertificateTemplate {
  try {
    const raw = localStorage.getItem(TEMPLATE_KEY);
    if (raw) {
      const t = JSON.parse(raw) as Partial<CertificateTemplate>;
      if (t && typeof t === 'object') {
        const base = defaultTemplate();
        return {
          ...base,
          ...t,
          logos: Array.isArray(t.logos) ? t.logos : [],
          signatures: Array.isArray(t.signatures) && t.signatures.length ? t.signatures : base.signatures,
        };
      }
    }
  } catch {
    /* ignore corrupt/oversized storage */
  }
  return defaultTemplate();
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

// pdf-lib + the renderer are heavy; load them on demand so only this route pays for them.
async function renderPdf(
  template: CertificateTemplate,
  name: string,
  auth: RenderAuth,
  options?: { omitLogos?: boolean },
): Promise<Uint8Array> {
  const mod = await import('../certificates/renderCertificate');
  return mod.renderCertificatePdf({ template, recipientName: name, auth, options });
}

function escapeHtml(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function safeName(name: string): string {
  return (name || 'recipient').trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'recipient';
}
function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function runPool<T>(items: T[], concurrency: number, worker: (item: T, index: number) => Promise<void>): Promise<void> {
  let cursor = 0;
  const lanes = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(lanes);
}

const STATUS_LABEL: Record<Attendee['status'], string> = {
  pending: 'Ready',
  issuing: 'Issuing…',
  generating: 'Rendering…',
  sending: 'Sending…',
  sent: 'Sent ✓',
  saved: 'Saved ✓',
  failed: 'Failed',
};

/** An 11 in page at 96 dpi plus the PDF viewer's own margin. */
const PREVIEW_W = 1084;

export function CertificatePage() {
  const [template, setTemplate] = useState<CertificateTemplate>(loadTemplate);
  const [attendees, setAttendees] = useState<Attendee[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [tab, setTab] = useState<'build' | 'history'>('build');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [arranging, setArranging] = useState(false);
  const [frameSize, setFrameSize] = useState({ w: 0, h: 0 });
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<null | 'send' | 'zip'>(null);
  const [history, setHistory] = useState<IssuedCertificate[]>([]);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [emailSubject, setEmailSubject] = useState('Your IREC 2026 Certificate of Participation');
  const [emailIntro, setEmailIntro] = useState(
    'Thank you for being part of IREC 2026. It was a pleasure to have you with us.',
  );

  const batchId = useRef(`batch-${Date.now().toString(36)}`).current;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const patch = useCallback((id: string, next: Partial<Attendee>) => {
    setAttendees((prev) => prev.map((a) => (a.id === id ? { ...a, ...next } : a)));
  }, []);
  const set = useCallback(<K extends keyof CertificateTemplate>(key: K, value: CertificateTemplate[K]) => {
    setTemplate((t) => ({ ...t, [key]: value }));
  }, []);

  const previewName = attendees.find((a) => a.name.trim())?.name.trim() || 'Alex T. Rocketeer';

  // Latest values read by the debounced renderer (avoids stale closures / churn).
  const templateRef = useRef(template);
  templateRef.current = template;
  const previewNameRef = useRef(previewName);
  previewNameRef.current = previewName;
  const arrangingRef = useRef(arranging);
  arrangingRef.current = arranging;

  // While arranging, the PDF omits logos (they show as draggable overlays), so logo
  // moves must NOT re-render the PDF — exclude them from the render key in that mode.
  const renderKey = useMemo(() => {
    const forHash = arranging ? { ...template, logos: [] } : template;
    return `${JSON.stringify(forHash)}::${previewName}::${arranging ? 'arr' : 'base'}`;
  }, [template, previewName, arranging]);

  // Debounced live preview — renders the REAL PDF with a placeholder serial (no DB write).
  useEffect(() => {
    let cancelled = false;
    const handle = setTimeout(async () => {
      try {
        const tmpl = templateRef.current;
        const serial = `${tmpl.serialPrefix || 'CERT'}-XXXX-XXXX`;
        const bytes = await renderPdf(
          tmpl,
          previewNameRef.current,
          {
            serial,
            signature: 'preview-not-yet-issued-0000',
            verifyUrl: `${origin}/certificate/verify?s=${serial}`,
            issuedAt: new Date().toISOString(),
          },
          { omitLogos: arrangingRef.current },
        );
        if (cancelled) return;
        const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' }));
        setPreviewUrl((old) => {
          if (old) URL.revokeObjectURL(old);
          return url;
        });
        setPreviewError(null);
      } catch (err) {
        if (!cancelled) setPreviewError(String((err as Error)?.message ?? err));
      }
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderKey]);

  useEffect(() => () => setPreviewUrl((old) => (old && URL.revokeObjectURL(old), null)), []);

  // Persist the design so it's "locked in" across reloads (best-effort — data-URL
  // logos can exceed the storage quota, in which case we just skip saving).
  useEffect(() => {
    const handle = setTimeout(() => {
      try {
        localStorage.setItem(TEMPLATE_KEY, JSON.stringify(template));
      } catch {
        /* quota exceeded — design still works for this session */
      }
    }, 600);
    return () => clearTimeout(handle);
  }, [template]);

  // The preview is scaled to its frame, and dragged logos map frame pixels to page fractions.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setFrameSize({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, [tab]);

  const refreshHistory = useCallback(async () => {
    setHistoryBusy(true);
    try {
      setHistory(await listCertificates({ eventId: template.eventId, limit: 500 }));
    } finally {
      setHistoryBusy(false);
    }
  }, [template.eventId]);

  useEffect(() => {
    if (tab === 'history') void refreshHistory();
  }, [tab, refreshHistory]);

  // ---- attendee editing ----
  const ingestCsv = (text: string) => {
    const parsed = parseAttendees(text);
    setAttendees(parsed.attendees);
    setWarnings(parsed.warnings);
  };
  const onCsvFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => ingestCsv(String(reader.result ?? ''));
    reader.readAsText(file);
  };
  const addRow = () =>
    setAttendees((prev) => [...prev, { id: `att-${Math.random().toString(36).slice(2, 10)}`, name: '', email: '', status: 'pending' }]);
  const editRow = (id: string, field: 'name' | 'email', value: string) => patch(id, { [field]: value, status: 'pending' });
  const removeRow = (id: string) => setAttendees((prev) => prev.filter((a) => a.id !== id));

  // ---- signatories ----
  const setSig = (id: string, next: Partial<CertificateTemplate['signatures'][number]>) =>
    setTemplate((t) => ({ ...t, signatures: t.signatures.map((z) => (z.id === id ? { ...z, ...next } : z)) }));
  const addSig = () => setTemplate((t) => (t.signatures.length >= 3 ? t : { ...t, signatures: [...t.signatures, newSignatureZone()] }));
  const removeSig = (id: string) => setTemplate((t) => ({ ...t, signatures: t.signatures.filter((z) => z.id !== id) }));

  const setKind = (kind: CertificateKind) =>
    setTemplate((t) => ({
      ...t,
      kind,
      // Only replace heading/body if they still match the other kind's defaults (don't clobber edits).
      heading: t.heading === headingFor(t.kind) ? headingFor(kind) : t.heading,
      bodyText: t.bodyText === bodyFor(t.kind) ? bodyFor(kind) : t.bodyText,
    }));

  const onAddLogo = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result ?? '');
      if (!src) return;
      const im = new Image();
      const add = (aspect: number) => setTemplate((t) => ({ ...t, logos: [...t.logos, newLogo(src, aspect)] }));
      im.onload = () => add(im.naturalWidth / (im.naturalHeight || 1));
      im.onerror = () => add(1);
      im.src = src;
    };
    reader.readAsDataURL(file);
  };
  const removeLogo = (id: string) => setTemplate((t) => ({ ...t, logos: t.logos.filter((l) => l.id !== id) }));
  const updateLogo = useCallback((id: string, patch: Partial<PlacedImage>) => {
    setTemplate((t) => ({ ...t, logos: t.logos.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  }, []);
  const resetDesign = () => {
    try {
      localStorage.removeItem(TEMPLATE_KEY);
    } catch {
      /* ignore */
    }
    setArranging(false);
    setTemplate(defaultTemplate());
  };

  // ---- batch operations ----
  const counts = useMemo(() => {
    const withEmail = attendees.filter((a) => a.email && isValidEmail(a.email));
    const invalid = attendees.filter((a) => a.email && !isValidEmail(a.email));
    const sent = attendees.filter((a) => a.status === 'sent').length;
    const saved = attendees.filter((a) => a.status === 'saved').length;
    const failed = attendees.filter((a) => a.status === 'failed').length;
    return { total: attendees.length, withEmail: withEmail.length, invalid: invalid.length, sent, saved, failed };
  }, [attendees]);

  const buildEmail = (name: string, verifyUrl: string) => {
    const subject = emailSubject.replace(/\{\{\s*name\s*\}\}/gi, name);
    const html = `<div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:auto;color:#0a0e16;line-height:1.5">
      <p>Dear ${escapeHtml(name)},</p>
      <p>${escapeHtml(emailIntro)}</p>
      <p>Your official <b>${escapeHtml(template.heading)}</b> for <b>${escapeHtml(template.eventName)}</b> is attached as a PDF.</p>
      <p>You can verify its authenticity at any time here:<br><a href="${verifyUrl}">${verifyUrl}</a></p>
      <p style="color:#6b7b96;font-size:13px">— ${escapeHtml(template.org)}</p>
    </div>`;
    const text = `Dear ${name},\n\n${emailIntro}\n\nYour ${template.heading} for ${template.eventName} is attached as a PDF.\nVerify authenticity: ${verifyUrl}\n\n— ${template.org}`;
    return { subject, html, text };
  };

  async function issueAndRender(att: Attendee): Promise<{ serial: string; verifyUrl: string; bytes: Uint8Array } | null> {
    patch(att.id, { status: 'issuing', error: undefined });
    const auth = await issueCertificate({
      name: att.name,
      email: att.email,
      eventId: template.eventId,
      kind: template.kind,
      batchId,
      serialPrefix: template.serialPrefix,
      verifyBase: origin,
      meta: { org: template.org, eventName: template.eventName, heading: template.heading },
    });
    if (!auth.ok || !auth.serial) {
      patch(att.id, { status: 'failed', error: 'Could not issue serial' });
      return null;
    }
    patch(att.id, { status: 'generating', serial: auth.serial });
    const bytes = await renderPdf(template, att.name, {
      serial: auth.serial,
      signature: auth.signature,
      verifyUrl: auth.verifyUrl,
      issuedAt: auth.issuedAt,
    });
    return { serial: auth.serial, verifyUrl: auth.verifyUrl, bytes };
  }

  async function doSend() {
    setBusy(true);
    setPending(null);
    try {
      const targets = attendees.filter((a) => a.email && isValidEmail(a.email));
      await runPool(targets, 3, async (att) => {
        const r = await issueAndRender(att);
        if (!r) return;
        patch(att.id, { status: 'sending' });
        const email = buildEmail(att.name, r.verifyUrl);
        const res = await sendCertificate(r.serial, {
          to: att.email,
          subject: email.subject,
          html: email.html,
          text: email.text,
          filename: `Certificate-${safeName(att.name)}-${r.serial}.pdf`,
          pdfBase64: bytesToBase64(r.bytes),
        });
        patch(att.id, { status: res.ok ? 'sent' : 'failed', error: res.ok ? undefined : 'Email failed to send' });
      });
    } finally {
      setBusy(false);
    }
  }

  async function doZip() {
    setBusy(true);
    setPending(null);
    try {
      const { zipSync } = await import('fflate');
      const files: Record<string, Uint8Array> = {};
      await runPool(attendees, 3, async (att) => {
        const r = await issueAndRender(att);
        if (!r) return;
        await finalizeCertificate(r.serial, bytesToBase64(r.bytes));
        files[`Certificate-${safeName(att.name)}-${r.serial}.pdf`] = r.bytes;
        patch(att.id, { status: 'saved' });
      });
      if (Object.keys(files).length) {
        const zipped = zipSync(files, { level: 0 });
        download(new Blob([zipped as unknown as BlobPart], { type: 'application/zip' }), 'IREC2026-certificates.zip');
      }
    } finally {
      setBusy(false);
    }
  }

  async function resendOne(serial: string) {
    setHistoryBusy(true);
    await sendCertificate(serial, {});
    await refreshHistory();
  }
  async function revokeOne(serial: string) {
    setHistoryBusy(true);
    await revokeCertificate(serial);
    await refreshHistory();
  }

  return (
    <div className="cert-page">
      <header className="cert-topbar">
        <div className="cert-brand">
          <span className="cert-badge">IREC 2026</span>
          <h1>Certificate Studio</h1>
          <p>Design, sign, and issue authenticated Certificates of Participation &amp; Attendance.</p>
        </div>
        <nav className="cert-tabs" aria-label="Sections">
          <button className={tab === 'build' ? 'active' : ''} onClick={() => setTab('build')} type="button">
            Build &amp; Send
          </button>
          <button className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')} type="button">
            History
          </button>
        </nav>
      </header>

      {tab === 'build' ? (
        <div className="cert-workspace">
          <div className="cert-config">
            {/* ---- Template ---- */}
            <section className="cert-card">
              <div className="cert-card-head">
                <h2>Template</h2>
                <button type="button" className="cert-btn-ghost" onClick={resetDesign} title="Discard the saved design and restore defaults">
                  Reset
                </button>
              </div>
              <div className="cert-seg" role="tablist" aria-label="Certificate type">
                {(['participation', 'attendance'] as CertificateKind[]).map((k) => (
                  <button key={k} type="button" className={template.kind === k ? 'active' : ''} onClick={() => setKind(k)}>
                    {k === 'participation' ? 'Participation' : 'Attendance'}
                  </button>
                ))}
              </div>
              <label className="cert-field">
                <span>Heading</span>
                <input value={template.heading} onChange={(e) => set('heading', e.target.value)} />
              </label>
              <div className="cert-row2">
                <label className="cert-field">
                  <span>Organization</span>
                  <input value={template.org} onChange={(e) => set('org', e.target.value)} />
                </label>
                <label className="cert-field">
                  <span>Event name</span>
                  <input value={template.eventName} onChange={(e) => set('eventName', e.target.value)} />
                </label>
              </div>
              <div className="cert-row2">
                <label className="cert-field">
                  <span>Date</span>
                  <input value={template.dateText} onChange={(e) => set('dateText', e.target.value)} />
                </label>
                <label className="cert-field">
                  <span>Location</span>
                  <input value={template.location} onChange={(e) => set('location', e.target.value)} />
                </label>
              </div>
              <label className="cert-field">
                <span>Presented-to line</span>
                <input value={template.presentedTo} onChange={(e) => set('presentedTo', e.target.value)} />
              </label>
              <label className="cert-field">
                <span>
                  Body <em>— tokens: {'{{name}} {{event}} {{org}} {{date}} {{location}}'}</em>
                </span>
                <textarea rows={3} value={template.bodyText} onChange={(e) => set('bodyText', e.target.value)} />
              </label>
              <label className="cert-field">
                <span>Footer</span>
                <input value={template.footerText} onChange={(e) => set('footerText', e.target.value)} />
              </label>
              <div className="cert-row2">
                <label className="cert-field">
                  <span>Accent</span>
                  <input type="color" value={template.accentColor} onChange={(e) => set('accentColor', e.target.value)} />
                </label>
                <label className="cert-field">
                  <span>Serial prefix</span>
                  <input value={template.serialPrefix} onChange={(e) => set('serialPrefix', e.target.value)} />
                </label>
              </div>
              <div className="cert-field">
                <span>Logos &amp; images</span>
              </div>
              <div className="cert-logos">
                {template.logos.map((l) => (
                  <div key={l.id} className="cert-logo-chip">
                    <img src={l.dataUrl} alt="" />
                    <button type="button" className="cert-x" aria-label="Remove image" onClick={() => removeLogo(l.id)}>
                      ×
                    </button>
                  </div>
                ))}
                <label className="cert-btn-ghost cert-file cert-logo-add">
                  + Add image
                  <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && onAddLogo(e.target.files[0])} />
                </label>
              </div>
              {template.logos.length > 0 && (
                <p className="cert-note">
                  Hit <b>Arrange</b> on the preview to drag &amp; resize each image, then place it exactly where you want.
                </p>
              )}
            </section>

            {/* ---- Signatories ---- */}
            <section className="cert-card">
              <div className="cert-card-head">
                <h2>Signatories</h2>
                <button type="button" className="cert-btn-ghost" onClick={addSig} disabled={template.signatures.length >= 3}>
                  + Add ({template.signatures.length}/3)
                </button>
              </div>
              {template.signatures.map((zone) => (
                <div key={zone.id} className="cert-sig-zone">
                  <div className="cert-row2">
                    <label className="cert-field">
                      <span>Name</span>
                      <input value={zone.name} placeholder="Dr. Jane Smith" onChange={(e) => setSig(zone.id, { name: e.target.value })} />
                    </label>
                    <label className="cert-field">
                      <span>Title</span>
                      <input value={zone.title} placeholder="Competition Director" onChange={(e) => setSig(zone.id, { title: e.target.value })} />
                    </label>
                  </div>
                  <SignaturePad value={zone.signatureImage} onChange={(dataUrl) => setSig(zone.id, { signatureImage: dataUrl })} />
                  <div className="cert-sig-foot">
                    <span>{zone.signatureImage ? 'Using drawn signature' : 'No drawing — the name renders in script'}</span>
                    {template.signatures.length > 1 && (
                      <button type="button" className="cert-btn-ghost danger" onClick={() => removeSig(zone.id)}>
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </section>

            {/* ---- Email ---- */}
            <section className="cert-card">
              <h2>Email message</h2>
              <label className="cert-field">
                <span>Subject — {'{{name}}'} allowed</span>
                <input value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} />
              </label>
              <label className="cert-field">
                <span>Intro paragraph</span>
                <textarea rows={2} value={emailIntro} onChange={(e) => setEmailIntro(e.target.value)} />
              </label>
              <p className="cert-note">The PDF is attached automatically and a verification link is appended.</p>
            </section>

            {/* ---- Recipients ---- */}
            <section className="cert-card">
              <div className="cert-card-head">
                <h2>Recipients</h2>
                <div className="cert-card-head-actions">
                  <label className="cert-btn-ghost cert-file">
                    Upload CSV
                    <input type="file" accept=".csv,text/csv,text/plain" hidden onChange={(e) => e.target.files?.[0] && onCsvFile(e.target.files[0])} />
                  </label>
                  <button type="button" className="cert-btn-ghost" onClick={addRow}>
                    + Row
                  </button>
                </div>
              </div>
              <details className="cert-paste">
                <summary>Paste CSV / list</summary>
                <textarea
                  rows={4}
                  placeholder={'name,email\nJane Doe,jane@example.com'}
                  onChange={(e) => ingestCsv(e.target.value)}
                />
              </details>
              {warnings.map((w, i) => (
                <p key={i} className="cert-warn">
                  {w}
                </p>
              ))}
              {attendees.length > 0 && (
                <div className="cert-table-wrap">
                  <table className="cert-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Email</th>
                        <th>Status</th>
                        <th aria-label="Remove" />
                      </tr>
                    </thead>
                    <tbody>
                      {attendees.map((a) => {
                        const badEmail = !!a.email && !isValidEmail(a.email);
                        return (
                          <tr key={a.id} className={a.status === 'failed' ? 'row-fail' : ''}>
                            <td>
                              <input value={a.name} onChange={(e) => editRow(a.id, 'name', e.target.value)} />
                            </td>
                            <td>
                              <input className={badEmail ? 'bad' : ''} value={a.email} onChange={(e) => editRow(a.id, 'email', e.target.value)} />
                            </td>
                            <td>
                              <span className={`cert-status s-${a.status}`}>{STATUS_LABEL[a.status]}</span>
                              {a.serial && (
                                <a className="cert-serial" href={`/certificate/verify?s=${encodeURIComponent(a.serial)}`} target="_blank" rel="noreferrer">
                                  {a.serial}
                                </a>
                              )}
                            </td>
                            <td>
                              <button type="button" className="cert-x" aria-label="Remove" onClick={() => removeRow(a.id)}>
                                ×
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {/* ---- Preview + actions ---- */}
          <div className="cert-preview-col">
            <div className={`cert-preview-frame${arranging ? ' arranging' : ''}`} ref={frameRef}>
              {previewError ? (
                <div className="cert-preview-error">Preview error: {previewError}</div>
              ) : previewUrl ? (
                // The browser's PDF viewer ignores view=Fit and opens at full size, so give it a full-size page and scale that.
                <iframe
                  title="Certificate preview"
                  src={`${previewUrl}#toolbar=0&navpanes=0&view=Fit`}
                  style={{ width: PREVIEW_W, height: PREVIEW_W * (8.5 / 11), transform: `scale(${(frameSize.w || 600) / PREVIEW_W})` }}
                />
              ) : (
                <div className="cert-preview-loading">Rendering preview…</div>
              )}
              {arranging && frameSize.w > 0 && <LogoArranger logos={template.logos} frame={frameSize} onChange={updateLogo} />}
            </div>
            <div className="cert-preview-caption-row">
              <p className="cert-preview-caption">
                Live preview for <b>{previewName}</b> · serial &amp; signature are placeholders until issued.
              </p>
              <button
                type="button"
                className={`cert-btn-ghost${arranging ? ' active' : ''}`}
                disabled={template.logos.length === 0}
                onClick={() => setArranging((a) => !a)}
                title={template.logos.length === 0 ? 'Add an image first' : 'Drag images to position them'}
              >
                {arranging ? 'Done arranging' : 'Arrange logos'}
              </button>
            </div>

            <div className="cert-actions">
              <div className="cert-actions-stat">
                {counts.total} recipient{counts.total === 1 ? '' : 's'} · {counts.withEmail} emailable
                {counts.invalid ? ` · ${counts.invalid} invalid` : ''}
                {counts.sent || counts.saved || counts.failed
                  ? ` · ${counts.sent} sent · ${counts.saved} saved · ${counts.failed} failed`
                  : ''}
              </div>
              {pending ? (
                <div className="cert-confirm">
                  <span>
                    {pending === 'send'
                      ? `Email ${counts.withEmail} certificate${counts.withEmail === 1 ? '' : 's'} now?`
                      : `Generate ${counts.total} PDF${counts.total === 1 ? '' : 's'} and download a ZIP?`}
                  </span>
                  <button type="button" className="cert-btn primary" onClick={pending === 'send' ? doSend : doZip}>
                    Confirm
                  </button>
                  <button type="button" className="cert-btn-ghost" onClick={() => setPending(null)}>
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="cert-actions-row">
                  <button
                    type="button"
                    className="cert-btn primary"
                    disabled={busy || counts.withEmail === 0}
                    onClick={() => setPending('send')}
                  >
                    {busy ? 'Working…' : 'Generate & Send'}
                  </button>
                  <button type="button" className="cert-btn" disabled={busy || counts.total === 0} onClick={() => setPending('zip')}>
                    Download all (ZIP)
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <HistoryPanel history={history} busy={historyBusy} onRefresh={refreshHistory} onResend={resendOne} onRevoke={revokeOne} />
      )}
    </div>
  );
}

/** Overlay of draggable/resizable image boxes, mapped 1:1 to the PDF page coords. */
function LogoArranger({
  logos,
  frame,
  onChange,
}: {
  logos: PlacedImage[];
  frame: { w: number; h: number };
  onChange: (id: string, patch: Partial<PlacedImage>) => void;
}) {
  return (
    <div className="cert-arrange-overlay">
      {logos.map((l) => (
        <ArrangeBox key={l.id} logo={l} frame={frame} onChange={onChange} />
      ))}
      <div className="cert-arrange-hint">Drag to move · drag the corner to resize</div>
    </div>
  );
}

type DragSession =
  | { mode: 'move'; x: number; y: number; cx: number; cy: number }
  | { mode: 'resize'; y: number; h: number; aspect: number; left: number; top: number }
  | null;

function ArrangeBox({
  logo,
  frame,
  onChange,
}: {
  logo: PlacedImage;
  frame: { w: number; h: number };
  onChange: (id: string, patch: Partial<PlacedImage>) => void;
}) {
  const session = useRef<DragSession>(null);
  const boxH = logo.h * frame.h;
  const boxW = logo.aspect * boxH;
  const left = logo.cx * frame.w - boxW / 2;
  const top = logo.cy * frame.h - boxH / 2;

  return (
    <div
      className="cert-arrange-box"
      style={{ left, top, width: boxW, height: boxH }}
      onPointerDown={(e) => {
        e.preventDefault();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        session.current = { mode: 'move', x: e.clientX, y: e.clientY, cx: logo.cx, cy: logo.cy };
      }}
      onPointerMove={(e) => {
        const s = session.current;
        if (!s || s.mode !== 'move') return;
        const dx = (e.clientX - s.x) / frame.w;
        const dy = (e.clientY - s.y) / frame.h;
        onChange(logo.id, { cx: clamp(s.cx + dx, 0, 1), cy: clamp(s.cy + dy, 0, 1) });
      }}
      onPointerUp={() => {
        session.current = null;
      }}
    >
      <img src={logo.dataUrl} alt="" draggable={false} />
      <span
        className="cert-arrange-handle"
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          session.current = { mode: 'resize', y: e.clientY, h: logo.h, aspect: logo.aspect, left, top };
        }}
        onPointerMove={(e) => {
          const s = session.current;
          if (!s || s.mode !== 'resize') return;
          const nH = clamp(s.h * frame.h + (e.clientY - s.y), 12, frame.h * 0.7);
          const nW = s.aspect * nH;
          onChange(logo.id, { h: nH / frame.h, cx: (s.left + nW / 2) / frame.w, cy: (s.top + nH / 2) / frame.h });
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          session.current = null;
        }}
      />
    </div>
  );
}

function HistoryPanel({
  history,
  busy,
  onRefresh,
  onResend,
  onRevoke,
}: {
  history: IssuedCertificate[];
  busy: boolean;
  onRefresh: () => void;
  onResend: (serial: string) => void;
  onRevoke: (serial: string) => void;
}) {
  return (
    <div className="cert-history">
      <div className="cert-card-head">
        <h2>Issued certificates</h2>
        <button type="button" className="cert-btn-ghost" onClick={onRefresh} disabled={busy}>
          {busy ? 'Loading…' : 'Refresh'}
        </button>
      </div>
      {history.length === 0 ? (
        <p className="cert-note">No certificates issued for this event yet.</p>
      ) : (
        <div className="cert-table-wrap">
          <table className="cert-table cert-history-table">
            <thead>
              <tr>
                <th>Serial</th>
                <th>Recipient</th>
                <th>Email</th>
                <th>Status</th>
                <th>Issued</th>
                <th>Sent</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {history.map((c) => (
                <tr key={c.serial} className={c.status === 'revoked' ? 'row-revoked' : ''}>
                  <td>
                    <a href={`/certificate/verify?s=${encodeURIComponent(c.serial)}`} target="_blank" rel="noreferrer">
                      {c.serial}
                    </a>
                  </td>
                  <td>{c.recipientName}</td>
                  <td>{c.recipientEmail}</td>
                  <td>
                    <span className={`cert-status s-${c.status}`}>{c.status}</span>
                  </td>
                  <td>{c.issuedAt?.slice(0, 10)}</td>
                  <td>{c.sentAt?.slice(0, 10) ?? '—'}</td>
                  <td className="cert-history-actions">
                    {c.pdfKey && (
                      <a className="cert-btn-ghost" href={certificatePdfUrl(c.serial)} target="_blank" rel="noreferrer">
                        PDF
                      </a>
                    )}
                    {c.status !== 'revoked' && c.recipientEmail && (
                      <button type="button" className="cert-btn-ghost" onClick={() => onResend(c.serial)} disabled={busy}>
                        Resend
                      </button>
                    )}
                    {c.status !== 'revoked' && (
                      <button type="button" className="cert-btn-ghost danger" onClick={() => onRevoke(c.serial)} disabled={busy}>
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
