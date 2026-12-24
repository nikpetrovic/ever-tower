import { closeSync, fstatSync, openSync, readSync } from 'node:fs'

/** How far a file has been read. The inode tells a replaced file from a grown one. */
export interface Position {
  offset: number
  inode: number
}

const NEWLINE = 0x0a

/** Returns the complete lines added since `from`. A half-written last line stays for the next call. */
export function readNewLines(file: string, from: Position | null): { lines: string[]; position: Position } {
  const fd = openSync(file, 'r')
  try {
    const { size, ino } = fstatSync(fd)
    const start = from && from.inode === ino && from.offset <= size ? from.offset : 0
    const buffer = Buffer.alloc(size - start)
    const read = readSync(fd, buffer, 0, buffer.length, start)
    const end = buffer.subarray(0, read).lastIndexOf(NEWLINE)
    if (end === -1) return { lines: [], position: { offset: start, inode: ino } }
    return {
      lines: buffer.toString('utf8', 0, end).split('\n'),
      position: { offset: start + end + 1, inode: ino },
    }
  } finally {
    closeSync(fd)
  }
}
