/** For everyone whose character nobody has described yet. */
const CHARACTERS = [
  'Friendly and direct. Has a quick, light sense of humour.',
  'Thoughtful and polite. Smiles more than laughs out loud.',
  'Cheerful and energetic. Gets excited about small things.',
  'Relaxed and witty. Enjoys a good comeback.',
  'Modest and kind. Easily a little embarrassed by praise.',
]

/** Always the same one for the same person. */
export const characterFor = (id: string): string =>
  CHARACTERS[[...id].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) % 100_003, 7) % CHARACTERS.length]!
