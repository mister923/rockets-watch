import type { EventState } from '../../eventData/types';
import { getScheme, DEFAULT_SCHEME_ID } from '../../scoring';

/** Rubric viewer + validation. Rubrics are seeded per event from the scheme; the
 *  engine keys off criterion ids, so validateRubric flags any drift. */
export function RubricsTab({ state }: { state: EventState }) {
  const rubrics = state.rubrics ?? [];
  const scheme = getScheme(DEFAULT_SCHEME_ID);

  return (
    <div className="in-stack">
      {rubrics.length === 0 && <div className="in-card"><p className="in-muted">No rubrics configured.</p></div>}
      {rubrics.map((r) => {
        const problems = scheme?.validateRubric(r) ?? [];
        return (
          <details key={r.id} className="in-card" open>
            <summary>
              <strong>{r.name}</strong> <span className="in-muted">({r.component} · scheme {r.schemeId})</span>{' '}
              {problems.length === 0 ? <span className="in-pill ok">valid</span> : <span className="in-pill warn">{problems.length} issue(s)</span>}
            </summary>
            {problems.length > 0 && (
              <ul className="portal-orkerr">
                {problems.map((p) => (
                  <li key={p}>⚠ {p}</li>
                ))}
              </ul>
            )}
            {r.sections.map((section) => (
              <div key={section.id} className="in-card">
                <strong>
                  {section.title} <span className="in-muted">/ {section.maxPoints}</span>
                </strong>
                <table className="in-table">
                  <tbody>
                    {section.criteria.map((c) => (
                      <tr key={c.id}>
                        <td>{c.title}</td>
                        <td className="in-muted">{c.id}</td>
                        <td>/ {c.maxPoints}</td>
                        <td className="in-muted">{c.kind === 'passFail' ? 'pass/fail' : (c.bands ?? []).map((b) => b.label).join(' · ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </details>
        );
      })}
    </div>
  );
}
