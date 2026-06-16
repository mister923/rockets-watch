import type { CSSProperties } from 'react';
import type { CropRect } from '../../eventData/types';

/**
 * Image with graceful fallback: when no approved image exists, render a
 * stylized placeholder card (team initials over a brand-gradient) instead of a
 * broken <img>. crop is applied as object-position/scale so portal-cropped
 * photos sit correctly inside masks. Never lets unapproved/broken media leak.
 */
export function ImageFrame({
  src,
  alt = '',
  initials,
  icon = '🚀',
  crop,
  className = '',
  rounded = false,
  ...rest
}: {
  src?: string;
  alt?: string;
  initials?: string;
  icon?: string;
  crop?: CropRect;
  className?: string;
  rounded?: boolean;
} & { 'data-anim'?: string }) {
  const imgStyle: CSSProperties | undefined = crop
    ? {
        objectPosition: `${crop.x * 100}% ${crop.y * 100}%`,
        transform: `scale(${1 / Math.max(crop.width || 1, 0.05)})`,
      }
    : undefined;

  return (
    <div className={`image-frame ${rounded ? 'image-frame--round' : ''} ${className}`} {...rest}>
      {src ? (
        <img className="image-frame__img" src={src} alt={alt} style={imgStyle} draggable={false} />
      ) : (
        <div className="image-frame__placeholder" aria-label={alt}>
          {initials ? <span className="image-frame__initials">{initials}</span> : <span className="image-frame__icon">{icon}</span>}
          <span className="image-frame__shine" aria-hidden />
        </div>
      )}
      <span className="image-frame__inner-edge" aria-hidden />
    </div>
  );
}

export function initialsFromName(name?: string): string {
  if (!name) return '··';
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

/** Team number + name + university — the recurring identity stack. */
export function TeamIdentityBlock({
  teamNumber,
  teamName,
  universityName,
  size = 'lg',
}: {
  teamNumber?: string;
  teamName: string;
  universityName?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  return (
    <div className={`identity-block identity-block--${size}`}>
      {teamNumber && (
        <span className="identity-block__num" data-anim="id-num">
          #{teamNumber}
        </span>
      )}
      <div className="identity-block__text">
        <h2 className="identity-block__name" data-anim="id-name">
          {teamName}
        </h2>
        {universityName && (
          <h3 className="identity-block__school" data-anim="id-school">
            {universityName}
          </h3>
        )}
      </div>
    </div>
  );
}

/** Rocket name + class line. */
export function RocketIdentityBlock({
  rocketName,
  motorClass,
  division,
}: {
  rocketName: string;
  motorClass?: string;
  division?: string;
}) {
  return (
    <div className="rocket-identity">
      <span className="rocket-identity__name" data-anim="rkt-name">
        {rocketName}
      </span>
      <span className="rocket-identity__meta">
        {motorClass && <span>{motorClass}-CLASS</span>}
        {division && <span>{division}</span>}
      </span>
    </div>
  );
}
