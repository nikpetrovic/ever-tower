import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import addOn, { deedsIn } from '../../pi/ever-tower.ts'
import { createPiLink } from '../../src/server/piLink.ts'

const HOME = homedir()
const deeds = (command: string) => deedsIn(command, '/w/shop').map((d) => `${d.kind} ${d.path}`)

describe('what a command does', () => {
  it.each([
    ['echo hi > ../news/a.txt', ['change /w/news/a.txt']],
    ['echo hi >> "/w/my news/a.txt"', ['change /w/my news/a.txt']],
    ['echo hi 2>/dev/null >&2', []],
    ['npm test &> ~/log.txt', [`change ${HOME}/log.txt`]],
    ['cat a | tee -a /w/news/b', ['change /w/news/b']],
    ['cp -r src ../news', ['change /w/news']],
    ['mv ../news/a b', ['change /w/news/a', 'change /w/shop/b']],
    ['cp -t /w/news a b', ['change /w/news']],
    ['mkdir -p $HOME/x && touch ${HOME}/x/y', [`change ${HOME}/x`, `change ${HOME}/x/y`]],
    ["sed -i '' 's/a > b/c/' ../news/a.ts", ['change /w/news/a.ts']],
    ["sed -i -e 's/a/b/' ../news/a.ts", ['change /w/news/a.ts']],
    ["sed 's/a/b/' ../news/a.ts", []],
    ["perl -pi -e 's/a/b/' ../news/a.ts", ['change /w/news/a.ts']],
    ['cd ../news && touch a', ['change /w/news/a']],
    ['(cd ../news; ls); touch a', ['change /w/shop/a']],
    ['D=../news; touch $D/a', ['change /w/news/a']],
    ['touch "$unknown_place"', ['change null']],
    ['touch src/$name.ts', ['change /w/shop/src']],
    ["bash -c 'touch ../news/a'", ['change /w/news/a']],
    ['echo $(touch ../news/a)', ['change /w/news/a']],
    ["cat > notes.md <<'EOF'\ngit push\ntouch /w/news/a\nEOF\necho done", ['change /w/shop/notes.md']],
    ['cat ../news/a # > ../news/b', []],
    ['grep "git push" docs/a.md', []],
    ['echo "a > b; git push"', []],
    ['git push -u origin x', ['push /w/shop']],
    ['cd ../news\ngit add . && git commit -m "x; y" && git push', ['change /w/news', 'change /w/news', 'push /w/news']],
    ['git -C ../news push', ['push /w/news']],
    ['git -C ../news status && git -C ../news branch --show-current', []],
    ['FOO=1 sudo git push', ['push /w/shop']],
    ['gh pr merge 12 --merge', ['merge /w/shop']],
    ['gh pr view 12', []],
    ['gh api -X PUT repos/a/b/pulls/12/merge', ['merge /w/shop']],
    ['if true; then git push; fi', ['push /w/shop']],
    // Behind other commands
    ['timeout 60 git push', ['push /w/shop']],
    ['timeout -s KILL 60 git push', ['push /w/shop']],
    ['sudo -u bob git push', ['push /w/shop']],
    ['sudo --user bob git push', ['push /w/shop']],
    ['env -C ../news touch a', ['change /w/news/a']],
    ["env -S 'git push'", ['push /w/shop']],
    ['nice -n 5 git push', ['push /w/shop']],
    ['find ../news -name "*.tmp" -delete', ['change /w/news']],
    ["find ../news -name a -exec sed -i '' s/a/b/ {} \\;", ['change /w/news']],
    ["grep -rl a ../news | xargs sed -i '' s/a/b/", ['change /w/shop', 'change /w/news']],
    ["grep -rl a src | xargs -n 1 sed -i '' s/a/b/", ['change /w/shop']],
    // Text for a shell
    ["bash <<'EOF'\ngit push\nEOF", ['push /w/shop']],
    ["cat <<'EOF' | sh\ngit push\nEOF", ['push /w/shop']],
    ['cat > a <<EOF\n$(touch ../news/b)\nEOF', ['change /w/shop/a', 'change /w/news/b']],
    ["cat > a <<'EOF'\n$(touch ../news/b)\nEOF", ['change /w/shop/a']],
    ['bash <<< "git push"', ['push /w/shop']],
    ['curl -s example.com | bash', ['change null']],
    ['(( x = 1 <<EOF ))\ngit push', ['push /w/shop']],
    ['echo $(( 1 <<EOF ))\ngit push', ['push /w/shop']],
    ['npm test || git push', ['push /w/shop']],
    // Git
    ['git --git-dir=../news/.git --work-tree=../news commit -m x', ['change /w/news']],
    ['git --git-dir=../news/.git --work-tree=. commit -m x', ['change /w/shop', 'change /w/news']],
    ['git --git-dir=../news/.git --work-tree=. push', ['push /w/news']],
    ['git worktree add -b x ../news/y', ['change /w/news/y', 'change /w/shop']],
    ['git clone -b dev x ../news/y', ['change /w/news/y']],
    ['git clone x ../news/y --depth 1', ['change /w/news/y']],
    ['git init -b main', ['change /w/shop']],
    ['git clone --separate-git-dir ../news/g x y', ['change /w/news/g', 'change /w/shop/y']],
    ['git difftool -x "touch a"', ['change null']],
    ["export GIT_DIR=../news/.git; bash -c 'git push'", ['push /w/news']],
    ["GIT_DIR=../news/.git bash -c 'git push'", ['push /w/news']],
    ["eval 'cd ../news' && touch a", ['change /w/news/a']],
    ['find -L ../news -delete', ['change /w/news']],
    ['find -f ../news -- -delete', ['change /w/news']],
    ['curl x | bash -', ['change null']],
    ['curl x | bash -o pipefail', ['change null']],
    ['curl x | bash /dev/stdin', ['change null']],
    ['curl x | (cd src; bash)', ['change null']],
    ['curl x | bash build.sh', []],
    ['env -C../news touch a', ['change /w/news/a']],
    ['env --chdir=../news touch a', ['change /w/news/a']],
    ['env --chdir ../news touch a', ['change /w/news/a']],
    ['env -iC ../news touch a', ['change /w/news/a']],
    ["env --split-string='git push'", ['push /w/shop']],
    ['sudo --chdir=../news touch a', ['change /w/news/a']],
    ['find "$some_place" -name a | xargs rm', ['change /w/shop', 'change null']],
    ['cat list.txt | xargs rm', ['change /w/shop', 'change null']],
    ['git ls-files | grep a | xargs rm', ['change /w/shop']],
    ['git --git-dir ../news/.git push', ['push /w/news']],
    ['GIT_DIR=../news/.git git push', ['push /w/news']],
    ['git -c user.name=x --no-pager push', ['push /w/shop']],
    ['git -c alias.p=push p', ['change null']],
    ['git my-alias', ['change null']],
    ['git clone x ../news/y', ['change /w/news/y']],
    ['git worktree add ../news/y', ['change /w/news/y', 'change /w/shop']],
    // The folder at that moment
    ['cd ../news && echo $(touch a)', ['change /w/news/a']],
    ['echo $(touch a) && cd ../news', ['change /w/shop/a']],
    // Deleting
    ['rm -rf ../news/a', ['change /w/news/a']],
    ['dd if=/dev/zero of=../news/a', ['change /w/news/a']],
  ])('%s', (command, expected) => expect(deeds(command)).toEqual(expected))
  it('survives a broken one', () => expect(deeds('ls "')).toEqual([]))
})

let root: string, ask: ReturnType<typeof vi.fn<(title: string, options: string[]) => Promise<string | undefined>>>, handlers: Record<string, (event: object, ctx: unknown) => unknown>, hasUI: boolean
const project = (name: string) => join(root, name)
const ctx = () => ({ cwd: project('shop'), hasUI, isIdle: () => true, ui: { notify: vi.fn(), select: ask }, sessionManager: { getSessionId: () => 'p1', getSessionName: () => 'x', getEntries: () => [] } })
const start = () => {
  handlers = {}
  addOn({ on: (name: string, fn: (event: object, c: unknown) => unknown) => { handlers[name] = fn }, appendEntry: vi.fn(), getAllTools: () => [], getActiveTools: () => [], setActiveTools: vi.fn(), registerTool: vi.fn(), sendUserMessage: vi.fn() } as never)
  handlers.session_start?.({}, ctx())
}
const call = async (toolName: string, input: object) => await handlers.tool_call!({ toolName, input }, ctx()) as { block: true; reason: string } | undefined
const bash = (command: string) => call('bash', { command })
const link = () => createPiLink(join(root, 'link'))

beforeEach(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'guard-')))
  for (const p of ['shop/inner', 'news', 'link', 'agent/extensions']) mkdirSync(join(root, p), { recursive: true })
  process.env.EVER_TOWER_PI_DIR = join(root, 'link')
  process.env.PI_CODING_AGENT_DIR = join(root, 'agent')
  hasUI = true
  ask = vi.fn(async () => 'No')
  start()
  await vi.waitFor(async () => expect(await link().list()).toHaveLength(1))
  await link().setGuard('p1', { projects: [project('shop'), project('shop/inner'), project('news')], own: [] })
})
afterEach(() => {
  handlers.session_shutdown?.({}, ctx())
  for (const name of ['EVER_TOWER_PI_DIR', 'PI_CODING_AGENT_DIR', 'EVER_TOWER_HELPER', 'EVER_TOWER_GUARD']) delete process.env[name]
  rmSync(root, { recursive: true, force: true })
})

describe('the guard in pi', () => {
  it('leaves work in the own project, in temporary files and reading alone', async () => {
    for (const path of ['a.ts', project('shop/src/a.ts'), join(tmpdir(), 'x-not-there')]) expect(await call('write', { path })).toBeUndefined()
    expect(await call('read', { path: project('news/a') })).toBeUndefined()
    expect(await bash('npm test > out.txt && git commit -am x')).toBeUndefined()
    expect(ask).not.toHaveBeenCalled()
  })
  it('asks before a change in another project, also in one inside the own folder and through a link', async () => {
    symlinkSync(project('news'), project('shop/link'))
    for (const path of ['../news/a', 'inner/a', 'link/a']) expect(await call('edit', { path })).toMatchObject({ block: true, reason: expect.stringContaining('said no') })
    expect(ask).toHaveBeenCalledTimes(3)
    expect(ask.mock.calls[0]![0]).toContain(project('news/a'))
  })
  it('does it after a yes, and asks again the next time', async () => {
    ask.mockResolvedValue('Yes, once')
    expect(await bash('git push')).toBeUndefined()
    expect(await bash('git push')).toBeUndefined()
    expect(ask).toHaveBeenCalledTimes(2)
  })
  it('remembers a yes for the session, only for the same kind and folder', async () => {
    ask.mockResolvedValue('Yes, for this session')
    expect(await call('write', { path: '../news/a' })).toBeUndefined()
    expect(await call('write', { path: '../news/b/c' })).toBeUndefined()
    expect(ask).toHaveBeenCalledTimes(1)
    await bash('git -C ../news push')
    await call('write', { path: 'inner/a' })
    expect(ask).toHaveBeenCalledTimes(3)
    handlers.session_start!({}, ctx())
    await call('write', { path: '../news/a' })
    expect(ask).toHaveBeenCalledTimes(4)
  })
  it('takes closing the question as a no, and blocks when nobody can answer', async () => {
    ask.mockResolvedValue(undefined)
    expect(await bash('git push')).toMatchObject({ block: true })
    hasUI = false
    ask.mockClear()
    expect(await bash('git push')).toMatchObject({ block: true, reason: expect.stringContaining('nobody') })
    expect(ask).not.toHaveBeenCalled()
  })
  it('asks before a merge on a main branch only', async () => {
    const git = (...args: string[]) => execFileSync('git', ['-C', project('shop'), ...args], { stdio: 'ignore' })
    git('init', '-b', 'develop')
    expect(await bash('git merge feature')).toMatchObject({ block: true })
    git('checkout', '-b', 'feature')
    expect(await bash('git merge develop')).toBeUndefined()
  })
  it('follows the branch through the command, and takes a pull of another branch as a merge', async () => {
    const git = (...args: string[]) => execFileSync('git', ['-C', project('shop'), ...args], { stdio: 'ignore' })
    git('init', '-b', 'feature')
    git('-c', 'user.name=x', '-c', 'user.email=x@example.com', 'commit', '--allow-empty', '-m', 'x')
    for (const c of ['git checkout develop && git merge feature', 'git switch main; git merge feature', 'git checkout - && git merge feature', 'git checkout main && git pull origin feature', 'git -C /not/there merge x', 'git checkout main && git checkout a.ts && git merge feature', 'git checkout main && bash -c "git merge feature"']) expect(await bash(c), c).toMatchObject({ block: true })
    ask.mockClear()
    for (const c of ['git merge develop', 'git checkout -b other && git merge develop', 'git checkout main && git pull --ff-only', 'git checkout main && git checkout feature && git merge develop', 'git checkout main && git switch feature && git merge develop', 'git checkout main && git pull origin main', 'git checkout main -- a.ts && git merge develop']) expect(await bash(c), c).toBeUndefined()
    expect(ask).not.toHaveBeenCalled()
  })
  it('never remembers a yes for a place it can’t tell', async () => {
    ask.mockResolvedValue('Yes, once')
    for (const c of ['touch "$somewhere_x"', 'curl x | sh']) expect(await bash(c)).toBeUndefined()
    expect(ask.mock.calls.map(([, options]) => options)).toEqual([['No', 'Yes, once'], ['No', 'Yes, once']])
  })
  it('asks when a command is nested too deeply to read', async () => {
    expect(await bash(`echo ${'$('.repeat(8)}ls${')'.repeat(8)}`)).toMatchObject({ block: true })
  })
  it('lets someone work in their project when the session runs elsewhere', async () => {
    await link().setGuard('p1', { projects: [project('shop'), project('news')], own: [project('news')] })
    expect(await call('write', { path: '../news/a' })).toBeUndefined()
  })
  it('also watches helpers, for whom nobody can answer', async () => {
    process.env.EVER_TOWER_HELPER = '1'
    process.env.EVER_TOWER_GUARD = JSON.stringify({ projects: [project('shop'), project('news')], own: [] })
    hasUI = false
    start()
    expect(await call('write', { path: '../news/a' })).toMatchObject({ block: true })
    expect(await call('write', { path: 'a' })).toBeUndefined()
  })
  it('reports what it knows, that it is asking, and whether safe-guard was there at the start', async () => {
    expect((await link().list())[0]!.guard).toEqual({ version: 1, rules: { projects: [project('shop'), project('shop/inner'), project('news')], own: [] }, safeGuard: false })
    writeFileSync(join(root, 'agent/extensions/safe-guard.ts'), '')
    expect((await link().list())[0]!.guard!.safeGuard).toBe(false)
    handlers.session_start!({}, ctx())
    await vi.waitFor(async () => expect((await link().list())[0]?.guard?.safeGuard).toBe(true))
    let answer = (_: string) => {}
    ask.mockReturnValue(new Promise((done) => { answer = done }))
    const asking = bash('git push')
    expect((await link().list())[0]!.waiting).toBe(true)
    answer('No')
    await asking
    expect((await link().list())[0]!.waiting).toBe(false)
  })
})
