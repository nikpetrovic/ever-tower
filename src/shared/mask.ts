export interface Range { start: number; end: number }

/** A name such as password, API_KEY or AWS_SECRET_ACCESS_KEY, up to and including its = or : */
const SECRET_NAME = '(?:password|passwd|secret|token|api[_-]?key|private[_-]?key)[\\w-]*["\'*`]*\\s*[=:]\\s*'

/** Each pattern hides its first group, or the whole match when it has none. */
const PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/dg,
  /\bsk-[A-Za-z0-9_-]{20,}/dg,
  /\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{30,}/dg,
  /\bAKIA[0-9A-Z]{16}\b/dg,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/dg,
  /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/dg,
  /\b[sr]k_(?:live|test)_[A-Za-z0-9]{10,}/dg,
  /\b(?:whsec_|npg_|glpat-)[A-Za-z0-9_-]{12,}/dg,
  /\b(?:npm|hf)_[A-Za-z0-9]{30,}/dg,
  /\bAIza[A-Za-z0-9_-]{30,}/dg,
  /\b(?:Bearer|Basic)\s+((?=[^\s"'`]*\d)[\w.~+/-]{16,}=*)/dg,
  /:\/\/[^\s/:@]+:([^\s/@]+)@/dg,
  // After a name such as SECRET_KEY or **Password:**, a value counts only when it is long and has a digit;
  // "password: required" is normal text. The first pattern is for values in quotes, which may contain spaces.
  new RegExp(`${SECRET_NAME}"((?=[^"\\n]*\\d)[^"\\n]{8,})"`, 'dgi'),
  new RegExp(`${SECRET_NAME}["'*\`\\s]*((?=[^\\s"'\`,;]*\\d)[^\\s"'\`,;]{8,})`, 'dgi'),
]

/** Finds text that looks like a password, key or token. */
export function findSecrets(text: string): Range[] {
  const found = PATTERNS.flatMap((pattern) => [...text.matchAll(pattern)].map((m) => {
    const [start, end] = m.indices?.[1] ?? m.indices![0]!
    return { start, end }
  })).toSorted((a, b) => a.start - b.start || b.end - a.end)
  return found.reduce<Range[]>((kept, r) => (r.start < (kept.at(-1)?.end ?? 0) ? kept : [...kept, r]), [])
}

/** What stands in the place of a secret that isn't sent on. */
export const HIDDEN = '[hidden]'
export const withoutSecrets = (text: string): string =>
  findSecrets(text).toReversed().reduce((t, { start, end }) => `${t.slice(0, start)}${HIDDEN}${t.slice(end)}`, text)
