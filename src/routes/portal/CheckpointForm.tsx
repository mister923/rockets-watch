import { useMemo, useState, type ReactNode } from 'react';
import type { Checkpoint, CheckpointFieldValue, FieldDef } from '../../eventData/checkpointTypes';
import type { PortalOrkUpload } from '../../eventData/types';
import { CheckpointSubmissionService, prefillValues, validateSubmission } from '../../eventData/checkpointService';
import { putFile } from '../../lib/fileStore';
import { extractOrk, toRocketFields } from '../../ork';

/**
 * Data-driven checkpoint form — renders a Checkpoint's FieldDef list by type,
 * validates inline, and saves a draft or submits. Reused by the team portal and
 * staff "submit on behalf".
 */
export function CheckpointForm({ checkpoint, teamId, onDone }: { checkpoint: Checkpoint; teamId: string; onDone?: () => void }) {
  const existing = useMemo(() => CheckpointSubmissionService.find(teamId, checkpoint.id), [teamId, checkpoint.id]);
  const initial = useMemo(() => {
    const base = new Map<string, CheckpointFieldValue>();
    for (const v of prefillValues(teamId, checkpoint)) base.set(v.key, v);
    for (const v of existing?.values ?? []) base.set(v.key, v);
    return base;
  }, [teamId, checkpoint, existing]);

  const [values, setValues] = useState<Map<string, CheckpointFieldValue>>(new Map(initial));
  const [errors, setErrors] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [ork, setOrk] = useState<PortalOrkUpload | undefined>(existing?.ork);
  const locked = existing?.status && ['passed', 'scored'].includes(existing.status);

  const setVal = (key: string, patch: Partial<CheckpointFieldValue>) => {
    setValues((m) => {
      const next = new Map(m);
      next.set(key, { key, ...next.get(key), ...patch });
      return next;
    });
  };

  // Parse an uploaded .ork, keep it with the submission, and prefill any spec
  // fields this checkpoint maps onto the rocket (airframe/impulse/etc.).
  const onOrk = async (file: File, stored: { key?: string; url?: string }) => {
    try {
      const extract = extractOrk(new Uint8Array(await file.arrayBuffer()), file.name);
      setOrk({ fileName: file.name, sizeBytes: file.size, extract, fileKey: stored.key, fileUrl: stored.url });
      const rf = toRocketFields(extract) as Record<string, unknown>;
      setValues((m) => {
        const next = new Map(m);
        for (const f of checkpoint.fields) {
          const mapped = f.mapsTo?.entity === 'rocket' ? rf[f.mapsTo.field] : undefined;
          if (mapped != null && (next.get(f.key)?.value == null || next.get(f.key)?.value === '')) {
            next.set(f.key, { key: f.key, ...next.get(f.key), value: mapped as CheckpointFieldValue['value'] });
          }
        }
        return next;
      });
    } catch {
      /* keep the raw file even if parse fails */
    }
  };

  const asArray = (): CheckpointFieldValue[] => checkpoint.fields.map((f) => values.get(f.key) ?? { key: f.key });

  const doSave = async (status: 'draft' | 'submitted') => {
    if (status === 'submitted') {
      const errs = validateSubmission(checkpoint, asArray());
      if (errs.length) {
        setErrors(errs);
        return;
      }
    }
    setErrors([]);
    await CheckpointSubmissionService.save(teamId, checkpoint.id, asArray(), { status, ork });
    setMsg(status === 'submitted' ? 'Submitted.' : 'Draft saved.');
    onDone?.();
  };

  return (
    <div className="in-stack">
      {checkpoint.fields.map((f) => (
        <FieldInput key={f.key} def={f} value={values.get(f.key)} disabled={!!locked} onChange={(patch) => setVal(f.key, patch)} onOrk={f.type === 'ork' ? onOrk : undefined} />
      ))}
      {errors.length > 0 && (
        <ul className="portal-orkerr">
          {errors.map((e) => (
            <li key={e}>⚠ {e}</li>
          ))}
        </ul>
      )}
      {msg && <p className="in-muted">{msg}</p>}
      {existing && <p className="in-muted">Status: {existing.status}{existing.onTime === false ? ' · LATE' : ''}</p>}
      {!locked && (
        <div className="in-bar">
          <button className="in-btn" onClick={() => void doSave('draft')}>
            Save draft
          </button>
          <button className="in-btn primary" onClick={() => void doSave('submitted')}>
            Submit
          </button>
        </div>
      )}
    </div>
  );
}

function FieldInput({
  def,
  value,
  disabled,
  onChange,
  onOrk,
}: {
  def: FieldDef;
  value?: CheckpointFieldValue;
  disabled: boolean;
  onChange: (patch: Partial<CheckpointFieldValue>) => void;
  onOrk?: (file: File, stored: { key?: string; url?: string }) => void;
}) {
  const v = value?.value;
  const label = (
    <span>
      {def.label}
      {def.unit ? ` (${def.unit})` : ''}
      {def.required ? ' *' : ''}
    </span>
  );
  const common = { disabled };

  switch (def.type) {
    case 'textarea':
      return (
        <label className="in-field wide">
          {label}
          <textarea {...common} value={String(v ?? '')} onChange={(e) => onChange({ value: e.target.value })} />
        </label>
      );
    case 'number':
      return (
        <label className="in-field">
          {label}
          <input {...common} type="number" value={v == null ? '' : String(v)} onChange={(e) => onChange({ value: e.target.value === '' ? undefined : Number(e.target.value) })} />
        </label>
      );
    case 'boolean':
      return (
        <label className="in-field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <input {...common} type="checkbox" checked={!!v} onChange={(e) => onChange({ value: e.target.checked })} />
          {label}
        </label>
      );
    case 'select':
      return (
        <label className="in-field">
          {label}
          <select {...common} value={String(v ?? '')} onChange={(e) => onChange({ value: e.target.value })}>
            <option value="">—</option>
            {(def.options ?? []).map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </label>
      );
    case 'file':
    case 'image':
    case 'ork':
      return <FileField def={def} value={value} disabled={disabled} onChange={onChange} label={label} onOrk={onOrk} />;
    case 'date':
      return (
        <label className="in-field">
          {label}
          <input {...common} type="date" value={String(v ?? '')} onChange={(e) => onChange({ value: e.target.value })} />
        </label>
      );
    default:
      return (
        <label className="in-field wide">
          {label}
          <input {...common} type={def.type === 'email' ? 'email' : def.type === 'url' ? 'url' : 'text'} value={String(v ?? '')} placeholder={def.placeholder} onChange={(e) => onChange({ value: e.target.value })} />
        </label>
      );
  }
}

/** File upload → stores the document durably in the file store and keeps its URL. */
function FileField({
  def,
  value,
  disabled,
  onChange,
  label,
  onOrk,
}: {
  def: FieldDef;
  value?: CheckpointFieldValue;
  disabled: boolean;
  onChange: (patch: Partial<CheckpointFieldValue>) => void;
  label: ReactNode;
  onOrk?: (file: File, stored: { key?: string; url?: string }) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const kind = def.type === 'image' ? 'image' : def.type === 'ork' ? 'ork' : 'misc';

  const onFile = async (file: File) => {
    setErr(null);
    setUploading(true);
    const stored = await putFile(file, file.name, kind);
    setUploading(false);
    if (stored) onChange({ fileName: file.name, fileKey: stored.key, fileUrl: stored.url, value: file.name });
    else {
      setErr('Upload failed — try again.');
      onChange({ fileName: file.name, value: file.name });
    }
    if (def.type === 'ork' && onOrk) onOrk(file, { key: stored?.key, url: stored?.url });
  };

  return (
    <label className="in-field wide">
      {label}
      <input
        disabled={disabled || uploading}
        type="file"
        accept={def.type === 'image' ? 'image/*' : def.type === 'ork' ? '.ork' : undefined}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onFile(f);
        }}
      />
      {uploading && <span className="in-muted">Uploading…</span>}
      {!uploading && value?.fileUrl && (
        <span className="in-muted">
          ✓ {value.fileName} —{' '}
          <a href={value.fileUrl} target="_blank" rel="noreferrer">
            view
          </a>
        </span>
      )}
      {!uploading && value?.fileName && !value?.fileUrl && <span className="in-muted">{value.fileName} (not stored)</span>}
      {err && <span style={{ color: 'var(--lower)' }}>{err}</span>}
    </label>
  );
}
