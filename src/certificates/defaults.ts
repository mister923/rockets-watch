import type { CertificateKind, CertificateTemplate, PlacedImage, SignatureZone } from './types';

/**
 * ESRA IREC 2026 defaults. Every field is editable in the console; these are the
 * out-of-the-box values so the tool is useful with zero configuration.
 */

export const PARTICIPATION_BODY =
  'for participating in {{event}}, held at {{location}}, in recognition of their dedication, ' +
  'engineering rigor, and contribution to the advancement of experimental sounding rocketry.';

export const ATTENDANCE_BODY =
  'for attending {{event}}, held at {{location}}, and for their engagement with the ' +
  'international collegiate experimental rocketry community.';

export function bodyFor(kind: CertificateKind): string {
  return kind === 'attendance' ? ATTENDANCE_BODY : PARTICIPATION_BODY;
}

export function headingFor(kind: CertificateKind): string {
  return kind === 'attendance' ? 'Certificate of Attendance' : 'Certificate of Participation';
}

/** A newly-dropped logo lands in the top-left whitespace (clear of the centered
 *  title); drag it wherever from there. */
export function newLogo(dataUrl: string, aspect: number): PlacedImage {
  return { id: `logo-${Math.random().toString(36).slice(2, 9)}`, dataUrl, aspect: aspect || 1, cx: 0.16, cy: 0.15, h: 0.085 };
}

export function newSignatureZone(partial: Partial<SignatureZone> = {}): SignatureZone {
  return {
    id: `sig-${Math.random().toString(36).slice(2, 9)}`,
    title: partial.title ?? '',
    name: partial.name ?? '',
    signatureImage: partial.signatureImage,
    typed: partial.typed,
  };
}

export function defaultTemplate(): CertificateTemplate {
  return {
    kind: 'participation',
    org: 'Experimental Sounding Rocket Association',
    eventName: 'Spaceport America Cup — IREC 2026',
    eventId: 'irec-2026',
    serialPrefix: 'IREC26',
    location: 'Spaceport America, New Mexico',
    dateText: 'June 20, 2026',
    heading: 'Certificate of Participation',
    presentedTo: 'This certificate is proudly presented to',
    bodyText: PARTICIPATION_BODY,
    footerText: 'Intercollegiate Rocket Engineering Competition',
    accentColor: '#b8862f',
    logos: [],
    signatures: [
      newSignatureZone({ title: 'Competition Director', name: '' }),
      newSignatureZone({ title: 'ESRA President', name: '' }),
    ],
  };
}

/** Expand {{token}} placeholders in body text. Unknown tokens are left intact. */
export function expandTokens(
  text: string,
  ctx: { name: string; event: string; org: string; date: string; location: string },
): string {
  return text.replace(/\{\{\s*(name|event|org|date|location)\s*\}\}/gi, (_m, key: string) => {
    const k = key.toLowerCase() as keyof typeof ctx;
    return ctx[k] ?? '';
  });
}
