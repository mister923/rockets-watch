/** Shared types for the certificate generator. */

export type CertificateKind = 'participation' | 'attendance';

/** A logo/image placed freely on the certificate. Positions are fractions of the
 *  page so they're resolution-independent: (cx, cy) is the image CENTER, `h` its
 *  height, both as fractions of the page (0–1). Width follows `aspect`. */
export interface PlacedImage {
  id: string;
  dataUrl: string;
  /** width / height of the source image. */
  aspect: number;
  cx: number;
  cy: number;
  h: number;
}

/** One signatory block on the certificate. Captured once, applied to every cert. */
export interface SignatureZone {
  id: string;
  /** Role/title, e.g. "Competition Director". */
  title: string;
  /** Printed name, e.g. "Dr. Jane Smith". */
  name: string;
  /** Hand-drawn ink as a transparent PNG data URL (preferred). */
  signatureImage?: string;
  /** Typed-script fallback text shown when no ink is drawn (defaults to `name`). */
  typed?: string;
}

/** The editable certificate template. Everything here is user-configurable. */
export interface CertificateTemplate {
  kind: CertificateKind;
  org: string;
  eventName: string;
  eventId: string;
  /** Prefix for issued serials, e.g. "IREC26" → IREC26-7QF3-8KD2. */
  serialPrefix: string;
  location: string;
  dateText: string;
  heading: string;
  presentedTo: string;
  /** Body paragraph with {{name}} {{event}} {{org}} {{date}} {{location}} tokens. */
  bodyText: string;
  footerText: string;
  /** Accent hex color, e.g. "#b8862f". */
  accentColor: string;
  /** Freely-placed logos / images, dragged and sized in the studio. */
  logos: PlacedImage[];
  signatures: SignatureZone[];
}

export type RecipientStatus = 'pending' | 'issuing' | 'generating' | 'sending' | 'sent' | 'saved' | 'failed';

/** One row in the recipient list. */
export interface Attendee {
  id: string;
  name: string;
  email: string;
  status: RecipientStatus;
  /** Populated once issued. */
  serial?: string;
  error?: string;
}

/** Worker response from POST /api/certificates/issue. */
export interface IssueAuth {
  serial: string;
  issuedAt: string;
  signature: string;
  verifyUrl: string;
}

/** A row from GET /api/certificates (history panel). */
export interface IssuedCertificate {
  serial: string;
  eventId?: string | null;
  batchId?: string | null;
  recipientName?: string | null;
  recipientEmail?: string | null;
  kind?: string | null;
  status: string;
  issuedAt: string;
  sentAt?: string | null;
  revokedAt?: string | null;
  pdfKey?: string | null;
  pdfSha256?: string | null;
}

/** Public verification result from GET /api/certificates/verify. */
export interface VerifyResult {
  ok: boolean;
  found: boolean;
  valid?: boolean;
  revoked?: boolean;
  serial?: string;
  name?: string | null;
  kind?: string | null;
  event?: string | null;
  org?: string | null;
  issuedAt?: string;
  sentAt?: string | null;
  revokedAt?: string | null;
  sigPrefix?: string;
  pdfSha256?: string | null;
  hasPdf?: boolean;
}
