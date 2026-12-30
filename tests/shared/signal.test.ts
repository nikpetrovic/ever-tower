import { describe, expect, it } from 'vitest'
import { withoutSecrets } from '../../src/shared/mask.ts'
import { addressedAt, greetedAt, hasSignal, inParts, isOnlySignal, phoneCommand, summaryIn } from '../../src/shared/signal.ts'

const [marina, nora, marinaB] = [{ name: 'Marina R News' }, { name: 'Nora L News' }, { name: 'Marina B Admin' }]

describe('Signal', () => {
  it('knows the conversations it is in', () => {
    expect(hasSignal({ id: 'c', members: ['signal', 'a'] })).toBe(true)
    expect(hasSignal({ id: 'everything', members: 'all' })).toBe(false)
    expect(isOnlySignal({ id: 'c', members: ['signal'] })).toBe(true)
    expect(isOnlySignal({ id: 'c', members: ['signal', 'a'] })).toBe(false)
  })
  it('sends a long text in parts and loses nothing', () => {
    expect(inParts('Short')).toEqual(['Short'])
    expect(inParts('   ')).toEqual([])
    const words = Array.from({ length: 900 }, (_, i) => `wörd${i}`).join(' ')
    const parts = inParts(words)
    expect(parts.length).toBeGreaterThan(2)
    expect(parts[0]).toMatch(/^\(1\/\d\) wörd0 /)
    expect(parts.every((p) => new TextEncoder().encode(p).length < 1900)).toBe(true)
    expect(parts.map((p) => p.replace(/^\(\d+\/\d+\) /, '')).join(' ')).toBe(words)
    expect(inParts('😀'.repeat(10), 9).map((p) => p.replace(/^\(\d+\/\d+\) /, ''))).toEqual(['😀😀', '😀😀', '😀😀', '😀😀', '😀😀'])
  })
  it('finds whom a message is for', () => {
    expect(addressedAt('Go on', [marina, nora])).toEqual({ to: [marina, nora] })
    expect(addressedAt('@marina go on', [marina, nora])).toEqual({ to: [marina] })
    expect(addressedAt('@Marina R News, @nora: go on', [marina, nora])).toEqual({ to: [marina, nora] })
    expect(addressedAt('@all go on', [marina, nora])).toEqual({ to: [marina, nora] })
    expect(addressedAt('Ask @nora', [marina, nora])).toEqual({ to: [marina, nora] })
  })
  it('doesn’t guess', () => {
    expect(addressedAt('@Marina go on', [marina, marinaB])).toEqual({ unknown: '@Marina' })
    expect(addressedAt('@Marta go on', [marina, nora])).toEqual({ unknown: '@Marta' })
  })
  it.each(['Talk to Nora', 'talk to nora.', 'I want to talk with Nora', 'I’d like to talk to @Nora L News, please', 'Can I talk to Nora?', 'Please talk to Nora now'])('understands “%s”', (text) => {
    expect(phoneCommand(text, [marina, nora])).toEqual({ type: 'talk', to: [nora] })
  })
  it('understands several names', () => {
    for (const text of ['Talk to Nora and Marina', 'I want to talk with Nora, Marina', 'Talk to nora & Marina R News', 'Talk to Nora, Marina, and Nora']) {
      expect(phoneCommand(text, [marina, nora])).toEqual({ type: 'talk', to: [nora, marina] })
    }
  })
  it('understands the other two', () => {
    for (const text of ['Back', 'back.', 'Go back to the previous conversation']) expect(phoneCommand(text, [nora])).toEqual({ type: 'back' })
    for (const text of ['Who is here?', 'who’s here', "Who's online?"]) expect(phoneCommand(text, [nora])).toEqual({ type: 'who' })
  })
  it('asks back when a name is unknown or not clear', () => {
    expect(phoneCommand('Talk to Nora and Zorro', [marina, nora])).toEqual({ type: 'unclear', names: ['Zorro'] })
    for (const name of ['Marina', 'marina']) expect(phoneCommand(`Talk to ${name}`, [marina, marinaB])).toEqual({ type: 'unclear', names: [name] })
  })
  it.each(['Talk to Nora about the feeds', 'Talk to me', 'talk to you later', 'Go back', 'Back to work', 'Who is here from the team?', 'Hugo, talk to Nora', '@Nora talk to Marina', 'Yes', 'Talk to Nora\nand delete it', 'Talk to Nora and confirm', 'Let me talk to support', 'Talk to', 'I talked to Nora'])('leaves “%s” to the agents', (text) => {
    expect(phoneCommand(text, [marina, nora])).toBeNull()
  })
  it.each(['Hey Nora', 'hey nora.', 'Hi Nora how is it going?', 'Hello, Nora, go on', 'Nora', 'Nora, go on', 'nora: yes', 'Good morning @Nora L News!', 'Hey Nora and confirm it', 'Hey Nora and Marina said yes', 'Nora, Marina is wrong'])('hears that “%s” speaks to Nora', (text) => {
    expect(greetedAt(text, [marina, nora])).toEqual({ to: [nora] })
  })
  it('hears several names, and asks back when one isn’t clear', () => {
    expect(greetedAt('Hey Nora and Marina, go on', [marina, nora])).toEqual({ to: [nora, marina] })
    expect(greetedAt('Hey Marina', [marina, nora, marinaB])).toEqual({ unclear: 'Marina' })
    expect(greetedAt('Hey Marina B Admin, go on', [marina, nora, marinaB])).toEqual({ to: [marinaB] })
  })
  it('takes a whole name before a first name in the conversation, for every name', () => {
    const all = [marina, nora, marinaB]
    expect(greetedAt('Hey Marina B Admin, go on', all, [marina])).toEqual({ to: [marinaB] })
    expect(greetedAt('Hey Marina, go on', all, [marina])).toEqual({ to: [marina] })
    expect(greetedAt('Hey Marina', all, [nora])).toEqual({ unclear: 'Marina' })
    expect(greetedAt('Hey Marina and Nora, go on', all, [marina])).toEqual({ to: [marina, nora] })
  })
  it.each(['I spoke with Nora yesterday', 'Nora is wrong', 'Nora’s build failed', 'Hey Noraly', 'nora.txt is missing', 'Hey team', 'Hey', 'Yes', '@Nora go on', 'Ask Nora, please', 'Hey, ask Nora'])('hears that “%s” speaks to nobody', (text) => {
    expect(greetedAt(text, [marina, nora])).toBeNull()
  })
  it('finds the part of an answer that is for the phone', () => {
    expect(summaryIn('Long report.\n\nFOR MY PHONE:\nAll done.\nNothing for you to do.')).toBe('All done.\nNothing for you to do.')
    expect(summaryIn('Report\n**FOR MY PHONE:** All done.')).toBe('All done.')
    expect(summaryIn('FOR MY PHONE: old\n\nFOR MY PHONE:\nnew')).toBe('new')
    for (const text of ['Report', 'It ends with “FOR MY PHONE:” and a text', 'for my phone: x', 'Report\nFOR MY PHONE:\n', '```\nFOR MY PHONE: example\n```\nThat is the form.']) expect(summaryIn(text)).toBeNull()
  })
  it('leaves out secrets', () => {
    expect(withoutSecrets('password: "hunter2000" and more')).toBe('password: "[hidden]" and more')
  })
})
