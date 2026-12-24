import { appendFileSync, mkdtempSync, renameSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { readNewLines } from '../../src/server/tail.ts'

let f: string
beforeEach(() => { f = join(mkdtempSync(join(tmpdir(), 'tower-')), 'a.jsonl') })

describe('readNewLines', () => {
  it('returns complete lines and keeps a half line for later', () => {
    writeFileSync(f, 'a\nb\nhal')
    const r1 = readNewLines(f, null)
    expect(r1.lines).toEqual(['a', 'b'])
    appendFileSync(f, 'f\n')
    const r2 = readNewLines(f, r1.position)
    expect(r2.lines).toEqual(['half'])
    expect(readNewLines(f, r2.position).lines).toEqual([])
  })
  it('keeps characters split across reads', () => {
    const bytes = Buffer.from('š\n')
    writeFileSync(f, bytes.subarray(0, 1))
    const r1 = readNewLines(f, null)
    expect(r1.lines).toEqual([])
    appendFileSync(f, bytes.subarray(1))
    expect(readNewLines(f, r1.position).lines).toEqual(['š'])
  })
  it('starts again when the file is replaced by another of the same size', () => {
    writeFileSync(f, 'a\nb\n')
    const { position } = readNewLines(f, null)
    writeFileSync(f + '.new', 'y\nz\n')
    renameSync(f + '.new', f)
    expect(readNewLines(f, position).lines).toEqual(['y', 'z'])
  })
  it('starts again when the file shrinks', () => {
    writeFileSync(f, 'a\nb\n')
    const { position } = readNewLines(f, null)
    truncateSync(f, 2)
    expect(readNewLines(f, position).lines).toEqual(['a'])
  })
})
