/** The kinds of pictures EverTower keeps, told by their first bytes. */
export const IMAGES = {
  'image/png': { extension: 'png', matches: (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) },
  'image/jpeg': { extension: 'jpg', matches: (b: Buffer) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) },
  'image/webp': { extension: 'webp', matches: (b: Buffer) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
}
export const extensionOf = (body: Buffer): string | null => Object.values(IMAGES).find((i) => i.matches(body))?.extension ?? null
