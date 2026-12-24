import { describe, expect, it } from 'vitest'
import { findSecrets } from '../../src/shared/mask.ts'

const hidden = (text: string) => findSecrets(text).map((r) => text.slice(r.start, r.end))
const fake = 'a1B2'

describe('findSecrets', () => {
  it.each([
    [`sk-${fake.repeat(8)}`], [`sk-ant-api03-${fake.repeat(8)}`], [`ghp_${fake.repeat(9)}`], [`AKIA${'ABCD1234'.repeat(2)}`], [`xoxb-${'1234567890'}-${fake.repeat(4)}`],
    [`eyJ${fake.repeat(5)}.eyJ${fake.repeat(5)}.${fake.repeat(6)}`],
  ])('hides the key %s', (secret) => {
    expect(hidden(`x ${secret} y`)).toEqual([secret])
  })
  it.each([
    [`sk_live_${fake.repeat(6)}`], [`whsec_${fake.repeat(8)}`], [`npg_${fake.repeat(4)}`], [`AIza${fake.repeat(9)}`], [`glpat-${fake.repeat(5)}`], [`npm_${fake.repeat(9)}`],
  ])('hides the service key %s', (secret) => {
    expect(hidden(`x ${secret} y`)).toEqual([secret])
  })
  it('hides values after longer names, markdown and login headers', () => {
    expect(hidden('SECRET_KEY=abc123def456 x')).toEqual(['abc123def456'])
    expect(hidden('AWS_SECRET_ACCESS_KEY=abc123def456')).toEqual(['abc123def456'])
    expect(hidden('**Password:** hunter2222')).toEqual(['hunter2222'])
    expect(hidden('**Password**: `hunter2222`')).toEqual(['hunter2222'])
    expect(hidden('password: "ab 12345678" ok')).toEqual(['ab 12345678'])
    expect(hidden(`Authorization: Bearer ${fake.repeat(5)}`)).toEqual([fake.repeat(5)])
  })
  it('hides only the value after a secret name', () => {
    expect(hidden('password=hunter2secret')).toEqual(['hunter2secret'])
    expect(hidden('DB_PASSWORD: "hunter2secret" ok')).toEqual(['hunter2secret'])
    expect(hidden('API_KEY=abc123def456 next')).toEqual(['abc123def456'])
    expect(hidden('postgres://u:pw123456@host/db')).toEqual(['pw123456'])
  })
  it('hides a whole private key', () => {
    const key = '-----BEGIN PRIVATE KEY-----\nabc\ndef\n-----END PRIVATE KEY-----'
    expect(hidden(`a\n${key}\nb`)).toEqual([key])
  })
  it('gives ranges in order without overlaps', () => {
    expect(hidden(`token=ghp_${fake.repeat(9)} and password=hunter2secret`)).toEqual([`ghp_${fake.repeat(9)}`, 'hunter2secret'])
  })
  it.each([
    'commit 2469d93', 'precipChancePct is optional', 'docs/dev/features/plan/025-location.md', 'the password rule', 'password: required', 'token: string',
    'Set the API key: see docs', 'http://localhost:4317/a@b', 'MET_NORWAY_USER_AGENT holds a product identity', 'secret=process.env.SECRET', 'https://github.com/a/b/pull/20', 'set npm_config_registry first', 'the bearer of this message',
  ])('leaves normal text alone: %s', (text) => {
    expect(hidden(text)).toEqual([])
  })
})
