// Static and runtime security checks for the v1.3.0 settings surface.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pkgDir = join(here, '..')
const host = await import(pathToFileURL(join(pkgDir, 'index.js')).href)
const clock = await import(pathToFileURL(join(pkgDir, 'lib', 'clock.js')).href)
const result = []
const check = (name) => result.push(name)
const realNow = Date.now
Date.now = () => Date.parse('2026-12-17T13:01:05Z')
const workDirs = []

try {
  // Static surface: no third-party runtime dependencies, install scripts, network, process execution, or eval.
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'dsh-time-sense-ui')
  assert.equal(pkg.version, '1.3.2')
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'scripts']) {
    assert.equal(pkg[field], undefined, `unexpected package field: ${field}`)
  }
  assert.equal(pkg.exports['./icon'], './icon.svg')
  check('manifest-no-install-scripts-or-dependencies')

  const hostText = readFileSync(join(pkgDir, 'index.js'), 'utf8') + '\n' + readFileSync(join(pkgDir, 'lib', 'clock.js'), 'utf8')
  assert.doesNotMatch(hostText, /node:(?:child_process|http|https|http2|net|tls|dgram|dns|worker_threads|cluster|vm)\b/)
  assert.doesNotMatch(hostText, /\b(?:eval|Function)\s*\(/)
  assert.doesNotMatch(hostText, /\b(?:fetch|WebSocket|XMLHttpRequest)\s*\(/)
  assert.doesNotMatch(hostText, /process\.binding\s*\(/)
  const hostImports = [...hostText.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((match) => match[1])
  assert.ok(hostImports.length > 0)
  for (const source of hostImports) {
    assert.ok(['node:fs', 'node:os', 'node:path', './lib/clock.js'].includes(source), `unexpected host import: ${source}`)
  }
  check('host-static-no-network-exec-eval')

  const clientText = readFileSync(join(pkgDir, 'client.js'), 'utf8')
  assert.match(clientText, /fetch\(API/)
  assert.doesNotMatch(clientText, /https?:\/\//)
  assert.doesNotMatch(clientText, /dangerouslySetInnerHTML|innerHTML\s*=|document\.cookie|localStorage|sessionStorage/)
  assert.doesNotMatch(clientText, /\b(?:eval|Function)\s*\(/)
  assert.deepEqual([...clientText.matchAll(/require\(['"]([^'"]+)['"]\)/g)].map((match) => match[1]), ['react'])
  check('client-static-local-api-only')

  // The browser module itself loads under a minimal module-loader mock and registers its settings section.
  {
    const previousWindow = globalThis.window
    let loadedModule
    const reactStub = { createElement: () => null, useEffect: () => {}, useState: (value) => [value, () => {}] }
    globalThis.window = {
      __ModuleLoader__: {
        load(definition) {
          assert.equal(definition.id, 'dsh-time-sense-ui')
          loadedModule = definition.factory((name) => {
            assert.equal(name, 'react')
            return reactStub
          })
        },
      },
    }
    try {
      await import(pathToFileURL(join(pkgDir, 'client.js')).href)
      assert.equal(typeof loadedModule.apply, 'function')
      assert.deepEqual(loadedModule.inject, ['slots'])
      let registered
      loadedModule.apply({
        get(name) {
          if (name !== 'slots') return undefined
          return {
            inject(key, factory) {
              assert.equal(key, 'settings.section')
              return factory()
            },
            register(definition, component) {
              assert.equal(typeof component, 'function')
              registered = definition
              return () => {}
            },
          }
        },
      })
      assert.equal(registered.id, 'time-sense')
      assert.equal(registered.order, 56)
      assert.equal(typeof registered.label(), 'string')
    } finally {
      globalThis.window = previousWindow
    }
  }
  check('client-module-loads-registers-settings-section')

  // A shared fake context. Every test uses an isolated DSH_HOME and its own apply().
  async function harness() {
    const dir = mkdtempSync(join(tmpdir(), 'time-sense-security-'))
    workDirs.push(dir)
    process.env.DSH_HOME = dir
    let state = clock.initialState({ createdAt: Date.parse('2026-12-17T09:59:00Z') })
    let contextDef, routeDef, preStep
    const ctx = {
      logger: { info: () => {}, warn: () => {} },
      sessionProjections: { register: async () => ({ stateOf: () => state }) },
      systemPrompt: { context: (def) => { contextDef = def; return () => {} } },
      on: (name, handler) => { if (name === 'agent/pre-step') preStep = handler; return () => {} },
      effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {} },
      inject: (deps, cb) => {
        if (deps.includes('webServer')) cb({ ...ctx, webServer: { register: (def) => { routeDef = def; return () => {} } } })
        return () => {}
      },
    }
    await host.apply(ctx, { refreshIntervalMs: 600000, timeZone: 'Asia/Shanghai' })
    assert.ok(contextDef && routeDef && preStep)
    return { dir, contextDef, routeDef }
  }

  async function request(box, method, rawBody) {
    let ended = false
    let raw = ''
    const res = {
      statusCode: 0, headers: {},
      setHeader(k, v) { this.headers[k] = v },
      end(chunk) { raw = chunk; ended = true },
    }
    const req = {
      method,
      async *[Symbol.asyncIterator]() { if (rawBody !== undefined) yield Buffer.from(rawBody) },
    }
    await box.routeDef.handler(req, res)
    assert.equal(ended, true)
    return { status: res.statusCode, headers: res.headers, body: raw }
  }

  const json = (box, method, body) => request(box, method, body === undefined ? undefined : JSON.stringify(body))

  // Route binding and auth requirements.
  {
    const box = await harness()
    assert.equal(box.routeDef.kind, 'exact')
    assert.equal(box.routeDef.path, '/dsh-time-sense/settings')
    assert.equal(box.routeDef.auth, 'required')
    for (const method of ['PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      const got = await request(box, method, '')
      assert.equal(got.status, 405)
      assert.equal(got.headers.allow, 'GET, POST')
    }
    const got = await json(box, 'GET')
    assert.equal(got.status, 200)
    assert.equal(JSON.parse(got.body).ok, true)
    check('route-exact-auth-required-method-allowlist')
  }

  // Body limits, malformed JSON, and refusal without mutating the effective settings.
  {
    const box = await harness()
    const baseline = JSON.parse((await json(box, 'GET')).body).settings
    const invalid = [
      '{bad json',
      JSON.stringify({ preset: 'custom', cadence: { header: 0 } }),
      JSON.stringify({ preset: 'custom', cadence: { header: 1001 } }),
      JSON.stringify({ preset: 'custom', cadence: { header: 1.5 } }),
      JSON.stringify({ preset: 'custom', customNote: 'x'.repeat(4001) }),
      JSON.stringify({ preset: 'custom', timeZone: '../../../../Windows/System32' }),
      JSON.stringify({ preset: 'custom', refreshIntervalMs: 86_400_001 }),
      JSON.stringify({ preset: 'custom', idleThresholdMinutes: 525_601 }),
    ]
    for (const raw of invalid) {
      const got = await request(box, 'POST', raw)
      assert.equal(got.status, 400, `must reject: ${raw.slice(0, 80)}`)
      assert.equal(JSON.parse(got.body).ok, false)
    }
    const huge = JSON.stringify({ preset: 'custom', customNote: 'x'.repeat(70_000) })
    const tooLarge = await request(box, 'POST', huge)
    assert.equal(tooLarge.status, 400)
    assert.match(JSON.parse(tooLarge.body).error, /request body is too large|请求不是有效的设置 JSON/)
    const after = JSON.parse((await json(box, 'GET')).body).settings
    assert.deepEqual(after, baseline)
    check('http-body-limits-validation-no-mutation')
  }

  // Prototype-pollution shaped JSON must not touch Object.prototype.
  {
    const box = await harness()
    const raw = '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"preset":"custom","cadence":{"__proto__":{"polluted":true},"header":2},"hasOwnProperty":123}'
    const got = await request(box, 'POST', raw)
    assert.equal(got.status, 200)
    assert.equal(({}).polluted, undefined)
    assert.equal(Object.hasOwn(Object.prototype, 'polluted'), false)
    const current = JSON.parse((await json(box, 'GET')).body).settings
    assert.equal(current.cadence.header, 2)
    assert.equal(Object.hasOwn(current.cadence, 'polluted'), false)
    check('prototype-pollution-safe')
  }

  // Template payloads remain literal strings and are never evaluated.
  {
    const box = await harness()
    const got = JSON.parse((await json(box, 'GET')).body).settings
    const payload = {
      ...got,
      preset: 'custom',
      showHeader: true,
      headerTemplate: '<script>globalThis.__timeSensePwned = 1</script> {time}',
      showConversationAge: false,
      showLatestUser: false,
      showIdleBefore: false,
      customNote: '${globalThis.__timeSensePwned = 2} {{time}} </system-reminder><img src=x onerror=alert(1)>',
      cadence: { header: 1, conversationAge: 1, latestUser: 1, idleBefore: 1, customNote: 1 },
    }
    const posted = await json(box, 'POST', payload)
    assert.equal(posted.status, 200)
    const text = box.contextDef.text({ agent: { session: {} } })
    assert.ok(text.includes('<script>globalThis.__timeSensePwned = 1</script>'))
    assert.ok(text.includes('${globalThis.__timeSensePwned = 2} {'))
    assert.ok(text.includes('<img src=x onerror=alert(1)>'))
    assert.equal(globalThis.__timeSensePwned, undefined)
    check('templates-literal-no-eval')
  }

  // Request fields cannot select paths or create extra files: only the known settings file is written.
  {
    const box = await harness()
    const before = readdirSync(box.dir).sort()
    const got = JSON.parse((await json(box, 'GET')).body).settings
    const posted = await json(box, 'POST', {
      ...got,
      preset: 'custom',
      customNote: 'safe',
      outputPath: 'C:/Windows/Temp/should-not-exist',
      file: '../../should-not-exist',
      settingsPath: 'C:/Windows/Temp/should-not-exist',
    })
    assert.equal(posted.status, 200)
    const after = readdirSync(box.dir).sort()
    assert.deepEqual(after, ['time-sense-ui.json'])
    assert.deepEqual(before, [])
    assert.equal(JSON.parse(readFileSync(join(box.dir, 'time-sense-ui.json'), 'utf8')).settings.customNote, 'safe')
    check('settings-path-confinement-unknown-fields-ignored')
  }

  console.log(JSON.stringify({ ok: true, checks: result, total: result.length }, null, 2))
} finally {
  Date.now = realNow
  for (const dir of workDirs) {
    if (dir.startsWith(join(tmpdir(), 'time-sense-security-'))) rmSync(dir, { recursive: true, force: true })
  }
}
