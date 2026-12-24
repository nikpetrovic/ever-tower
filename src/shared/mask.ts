export interface Range { start: number; end: number }

/** Each pattern hides its first group, or the whole match when it has none. */
const PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/dg,
  /\bsk-[A-Za-z0-9_-]{20,}/dg,
  /\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{30,}/dg,
  /\bAKIA[0-9A-Z]{16}\b/dg,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/dg,
  /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/dg,
  /:\/\/[^\s/:@]+:([^\s/@]+)@/dg,
  // A value counts only when it is long and has a digit; "password: required" is normal text.
  /(?:password|passwd|secret|token|api[_-]?key|private[_-]?key)["']?\s*[=:]\s*["']?((?=[^\s"',;]*\d)[^\s"',;]{8,})/dgi,
]

/** Finds text that looks like a password, key or token. */
export function findSecrets(text: string): Range[] {
  const found = PATTERNS.flatMap((pattern) => [...text.matchAll(pattern)].map((m) => {
    const [start, end] = m.indices?.[1] ?? m.indices![0]!
    return { start, end }
  })).toSorted((a, b) => a.start - b.start || b.end - a.end)
  return found.reduce<Range[]>((kept, r) => (r.start < (kept.at(-1)?.end ?? 0) ? kept : [...kept, r]), [])
}
