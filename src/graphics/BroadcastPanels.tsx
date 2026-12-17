import type { CSSProperties } from 'react';
import type { TeamData } from '../cue/cueTypes';

/**
 * The DOM layer of the broadcast package: team identity block, altitude
 * stat block, meta bar, pre-hit slashes, sweeps and the ignition flash.
 *
 * Everything is hidden by default (styles/panels.css) and driven imperatively
 * by the AnimationController via [data-anim] hooks — React only owns the text.
 */
export function BroadcastPanels({ team }: { team: TeamData }) {
  return (
    <>
      {/* pre-hit diagonal slash bars */}
      <div className="slash slash-a" data-anim="slash-a" />
      <div className="slash slash-b" data-anim="slash-b" />

      {/* team identity block — lower left */}
      <div className="team-block" data-anim="team-block">
        <div className="team-kicker" data-anim="team-kicker">
          {team.launchWindow || 'ON THE PAD'}
        </div>
        <h1 className="team-name" data-anim="team-name" style={fitTeamName(team.teamName)}>
          <span className="team-name-text">{team.teamName}</span>
          <span className="sweep" data-anim="sweep-team" />
        </h1>
        <div className="team-underline" data-anim="team-underline" />
        <h2 className="school-name" data-anim="school-name">
          {team.schoolName}
        </h2>
      </div>

      {/* altitude stat block — right side */}
      <div className="alt-block" data-anim="alt-block">
        <div className="alt-glow" data-anim="alt-glow" />
        <div className="alt-ticks" aria-hidden="true">
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} />
          ))}
        </div>
        <div className="alt-value" data-anim="alt-value" style={fitAltValue(team.targetAltitude)}>
          <span className="alt-value-text">{team.targetAltitude}</span>
          <span className="sweep" data-anim="sweep-alt" />
        </div>
        <div className="alt-label" data-anim="alt-label">
          {team.altitudeLabel}
        </div>
      </div>

      {/* technical meta bar — bottom center */}
      <div className="meta-bar" data-anim="meta-bar">
        <div className="meta-item meta-rocket" data-anim="meta-item">
          {team.rocketName}
        </div>
        <div className="meta-item" data-anim="meta-item">
          {team.motorClass}
        </div>
        <div className="meta-item" data-anim="meta-item">
          {team.division}
        </div>
      </div>

      {/* full-frame ignition flash */}
      <div className="flash" data-anim="flash" />
    </>
  );
}

/** Long team names shrink, and past the smallest readable size they wrap, to stay clear of the rocket. */
function fitTeamName(name: string): CSSProperties {
  const base = 112;
  const safeChars = 11;
  const size = name.length > safeChars ? Math.max(56, (base * safeChars) / name.length) : base;
  return { fontSize: `${size}px`, whiteSpace: size === 56 ? 'normal' : 'nowrap' };
}

function fitAltValue(value: string): CSSProperties {
  const base = 118;
  const safeChars = 9;
  const size = value.length > safeChars ? Math.max(64, (base * safeChars) / value.length) : base;
  return { fontSize: `${size}px` };
}
