import { XMLParser } from 'fast-xml-parser';

/**
 * Thin helpers over fast-xml-parser's `preserveOrder` output. Document order
 * matters for a rocket (nose → tube → tube → transition stack), so we parse
 * order-preserving and walk the ordered node arrays.
 *
 * Each node looks like: { <tagName>: ChildNode[], ':@': { '@_attr': value } }
 * Text leaves look like: { '#text': value }.
 */

export type OrderedNode = Record<string, unknown>;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  preserveOrder: true,
  parseTagValue: false, // keep raw strings; we coerce explicitly
  trimValues: true,
});

export function parseXml(xml: string): OrderedNode[] {
  return parser.parse(xml) as OrderedNode[];
}

export function tagOf(node: OrderedNode): string | undefined {
  for (const k of Object.keys(node)) if (k !== ':@') return k;
  return undefined;
}

export function kids(node: OrderedNode | undefined): OrderedNode[] {
  if (!node) return [];
  const t = tagOf(node);
  const v = t ? node[t] : undefined;
  return Array.isArray(v) ? (v as OrderedNode[]) : [];
}

export function attrs(node: OrderedNode | undefined): Record<string, string> {
  return ((node?.[':@'] as Record<string, string>) ?? {}) as Record<string, string>;
}

export function textOf(node: OrderedNode | undefined): string | undefined {
  if (!node) return undefined;
  for (const c of kids(node)) {
    if ('#text' in c) return String((c as Record<string, unknown>)['#text']);
  }
  return undefined;
}

export function child(node: OrderedNode | undefined, tag: string): OrderedNode | undefined {
  return kids(node).find((c) => tagOf(c) === tag);
}

export function childrenOf(node: OrderedNode | undefined, tag: string): OrderedNode[] {
  return kids(node).filter((c) => tagOf(c) === tag);
}

export function childText(node: OrderedNode | undefined, tag: string): string | undefined {
  return textOf(child(node, tag));
}

/** Find the first descendant (depth-first) with the given tag. */
export function findDeep(node: OrderedNode | undefined, tag: string): OrderedNode | undefined {
  for (const c of kids(node)) {
    if (tagOf(c) === tag) return c;
    const deep = findDeep(c, tag);
    if (deep) return deep;
  }
  return undefined;
}

export function num(v: string | undefined, dflt = 0): number {
  if (v == null) return dflt;
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
}

/** OpenRocket radii can be "auto 0.078359" — take the resolved value. */
export function parseLen(v: string | undefined, dflt = 0): number {
  if (v == null) return dflt;
  const s = v.trim();
  if (s.startsWith('auto')) return num(s.split(/\s+/)[1], dflt);
  return num(s, dflt);
}
