/**
 * Friendly two-word validation codes ("carrot-clock", "table-tree") assigned to
 * a team on approval. Teams use them to self-service their profile + launch
 * status in the portal. Generated to be unique within the event.
 */

const ADJ = [
  'carrot', 'table', 'maple', 'amber', 'copper', 'velvet', 'cosmic', 'silver',
  'pebble', 'cedar', 'lunar', 'ember', 'frost', 'harbor', 'ivory', 'jade',
  'mango', 'nimbus', 'opal', 'quartz', 'ranger', 'summit', 'tundra', 'violet',
  'willow', 'zephyr', 'basalt', 'cobalt', 'dune', 'flint',
];
const NOUN = [
  'clock', 'tree', 'falcon', 'comet', 'rocket', 'canyon', 'orbit', 'meadow',
  'beacon', 'lantern', 'compass', 'anchor', 'glacier', 'harbor', 'island',
  'jacket', 'kite', 'ladder', 'meteor', 'nebula', 'otter', 'piston', 'quill',
  'river', 'saturn', 'thunder', 'umbra', 'vector', 'walrus', 'xenon',
];

function pick(list: string[]): string {
  return list[Math.floor(Math.random() * list.length)];
}

/** A two-word code unique against `taken` (the set of existing codes). */
export function generateValidationCode(taken: Iterable<string> = []): string {
  const used = new Set(taken);
  for (let i = 0; i < 200; i++) {
    const code = `${pick(ADJ)}-${pick(NOUN)}`;
    if (!used.has(code)) return code;
  }
  // exhausted the common pairs — append a digit to stay unique
  return `${pick(ADJ)}-${pick(NOUN)}-${Math.floor(Math.random() * 90 + 10)}`;
}

/** Normalise user input for comparison (case/space/underscore tolerant). */
export function normalizeCode(s: string): string {
  return s.trim().toLowerCase().replace(/[\s_]+/g, '-');
}
