// Drug-name dictionary + fuzzy matching.
// The default list is a small starter set of brand names common in Egyptian
// practice. Extend it in Settings; every name approved in Review is added.

export const DEFAULT_DRUGS = [
  'Aldactone', 'Amaryl', 'Antinal', 'Aspocid', 'Ator', 'Augmentin', 'Brufen',
  'Capoten', 'Cataflam', 'Concor', 'Controloc', 'Cordarone', 'Coversyl', 'Crestor',
  'Daflon', 'Diovan', 'Duphalac', 'Duspatalin', 'Eliquis', 'Exforge', 'Forxiga',
  'Glucophage', 'Inderal', 'Isoptin', 'Januvia', 'Jardiance', 'Lanoxin', 'Lasix',
  'Lipitor', 'Milga', 'Nebilet', 'Neurobion', 'Nexium', 'Norvasc', 'Panadol',
  'Plavix', 'Pradaxa', 'Tritace', 'Ventolin', 'Xarelto',
];

export function normalize(s) {
  return String(s || '').toLowerCase().replace(/\[\?\]/g, '').replace(/[^a-z0-9؀-ۿ]+/g, '').trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Returns { exact: string|null, suggestion: string|null, score }.
 * exact: dictionary entry equal to the input (case/punctuation-insensitive).
 * suggestion: closest entry if similar enough (and not exact).
 */
export function matchDrug(name, dict) {
  const n = normalize(name);
  if (!n) return { exact: null, suggestion: null, score: 0 };
  let best = null;
  let bestScore = 0;
  for (const d of dict) {
    const dn = normalize(d);
    if (!dn) continue;
    if (dn === n) return { exact: d, suggestion: null, score: 1 };
    // Compare against the dictionary word, and against an equally long prefix of the input
    // (handles "Lanoxin0.25" style merges).
    const dist = Math.min(levenshtein(n, dn), levenshtein(n.slice(0, dn.length), dn) + 1);
    const score = 1 - dist / Math.max(n.length, dn.length);
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return bestScore >= 0.6 ? { exact: null, suggestion: best, score: bestScore } : { exact: null, suggestion: null, score: bestScore };
}

export function mergeDict(dict, names) {
  const seen = new Map(dict.map(d => [normalize(d), d]));
  for (const raw of names) {
    const clean = String(raw || '').replace(/\[\?\]/g, '').trim();
    const k = normalize(clean);
    if (k.length >= 3 && !seen.has(k)) seen.set(k, clean);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}
