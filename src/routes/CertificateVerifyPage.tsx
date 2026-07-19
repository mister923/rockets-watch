import { useEffect, useState } from 'react';
import { verifyCertificate, sha256Hex, certificatePdfUrl } from '../certificates/api';
import type { VerifyResult } from '../certificates/types';
import '../styles/certificate.css';

type FileCheck = { state: 'idle' | 'checking' | 'match' | 'mismatch'; name?: string };

export function CertificateVerifyPage() {
  const [serial, setSerial] = useState('');
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [fileCheck, setFileCheck] = useState<FileCheck>({ state: 'idle' });

  const runVerify = async (value: string) => {
    const s = value.trim();
    if (!s) return;
    setBusy(true);
    setFileCheck({ state: 'idle' });
    try {
      setResult(await verifyCertificate(s));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get('s') ?? new URLSearchParams(window.location.search).get('serial');
    if (s) {
      setSerial(s);
      void runVerify(s);
    }
  }, []);

  const onFile = async (file: File) => {
    if (!result?.pdfSha256) return;
    setFileCheck({ state: 'checking', name: file.name });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const hash = await sha256Hex(bytes);
    setFileCheck({ state: hash === result.pdfSha256 ? 'match' : 'mismatch', name: file.name });
  };

  const status: 'authentic' | 'revoked' | 'notfound' | null = !result
    ? null
    : !result.found
      ? 'notfound'
      : result.revoked
        ? 'revoked'
        : 'authentic';

  return (
    <div className="cert-verify-page">
      <div className="cert-verify-card">
        <div className="cert-verify-head">
          <span className="cert-badge">IREC 2026</span>
          <h1>Certificate Verification</h1>
          <p>Confirm that a certificate was genuinely issued by the Experimental Sounding Rocket Association.</p>
        </div>

        <form
          className="cert-verify-form"
          onSubmit={(e) => {
            e.preventDefault();
            void runVerify(serial);
          }}
        >
          <input
            value={serial}
            onChange={(e) => setSerial(e.target.value)}
            placeholder="Enter serial, e.g. IREC26-7QF3-8KD2"
            autoCapitalize="characters"
          />
          <button type="submit" className="cert-btn primary" disabled={busy || !serial.trim()}>
            {busy ? 'Checking…' : 'Verify'}
          </button>
        </form>

        {status && (
          <div className={`cert-verify-result r-${status}`}>
            {status === 'authentic' && (
              <>
                <div className="cert-verify-icon">✓</div>
                <h2>Authentic</h2>
                <p>This certificate is on record and valid.</p>
              </>
            )}
            {status === 'revoked' && (
              <>
                <div className="cert-verify-icon">⦸</div>
                <h2>Revoked</h2>
                <p>This certificate was issued but has since been revoked and is no longer valid.</p>
              </>
            )}
            {status === 'notfound' && (
              <>
                <div className="cert-verify-icon">✕</div>
                <h2>Not found</h2>
                <p>No certificate matches that serial. Check the code, or it may be counterfeit.</p>
              </>
            )}

            {result?.found && (
              <dl className="cert-verify-details">
                <div>
                  <dt>Recipient</dt>
                  <dd>{result.name || '—'}</dd>
                </div>
                <div>
                  <dt>Type</dt>
                  <dd className="cap">{result.kind || '—'}</dd>
                </div>
                <div>
                  <dt>Event</dt>
                  <dd>{result.event || '—'}</dd>
                </div>
                <div>
                  <dt>Serial</dt>
                  <dd className="mono">{result.serial}</dd>
                </div>
                <div>
                  <dt>Issued</dt>
                  <dd>{result.issuedAt?.slice(0, 10) || '—'}</dd>
                </div>
                <div>
                  <dt>Digital signature</dt>
                  <dd className="mono">{result.sigPrefix ? `${result.sigPrefix}…` : '—'}</dd>
                </div>
              </dl>
            )}

            {result?.found && result.hasPdf && (
              <div className="cert-verify-file">
                <div className="cert-verify-file-row">
                  <a className="cert-btn-ghost" href={certificatePdfUrl(result.serial!)} target="_blank" rel="noreferrer">
                    View issued PDF
                  </a>
                  <label className="cert-btn-ghost cert-file">
                    Verify a PDF file
                    <input type="file" accept="application/pdf,.pdf" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
                  </label>
                </div>
                {fileCheck.state === 'checking' && <p className="cert-note">Hashing {fileCheck.name}…</p>}
                {fileCheck.state === 'match' && (
                  <p className="cert-filematch ok">✓ The file you uploaded matches the issued certificate byte-for-byte.</p>
                )}
                {fileCheck.state === 'mismatch' && (
                  <p className="cert-filematch bad">✕ This file does not match the issued certificate — it has been altered or is a different document.</p>
                )}
              </div>
            )}
          </div>
        )}

        <p className="cert-verify-credit">Experimental Sounding Rocket Association · rockets.watch</p>
      </div>
    </div>
  );
}
