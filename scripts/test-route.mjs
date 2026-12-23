// 1.3.2 regression: the settings route must survive a late webServer service.
// The real DSH loader may apply this plugin before webServer's provider is active.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pkgDir = join(here, '..')
const clock = await import(pathToFileURL(join(pkgDir, 'lib', 'clock.js')).href)
const host = await import(pathToFileURL(join(pkgDir, 'index.js')).href)

const dir = mkdtempSync(join(tmpdir(), 'time-sense-route-'))
process.env.DSH_HOME = dir
const checks = []
const check = (name) => checks.push(name)
const state = clock.initialState({ createdAt: Date.parse('2026-12-23T23:00:00Z') })

function makeHarness() {
  let contextDef
  let routeDef
  let disposed = 0
  const injects = []
  const ctx = {
    logger: { info: () => {}, warn: () => {} },
    sessionProjections: { register: async () => ({ stateOf: () => state }) },
    systemPrompt: { context: (def) => { contextDef = def; return () => {} } },
    on: () => () => {},
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {} },
    // 1.3.1's one-shot path: webServer is not available yet when apply() runs.
    get: () => undefined,
    inject: (deps, callback) => {
      injects.push({ deps, callback })
      return () => {}
    },
  }
  return {
    ctx,
    injects,
    get contextDef() { return contextDef },
    get routeDef() { return routeDef },
    get disposed() { return disposed },
    provideWebServer() {
      const webCtx = {
        webServer: { register: (def) => { routeDef = def; return () => { disposed += 1 } } },
        effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {} },
      }
      // Mirrors Cordis: the child plugin's ctx resolves the injected service.
      for (const item of injects.splice(0)) item.callback(webCtx)
    },
  }
}

try {
  const h = makeHarness()
  await host.apply(h.ctx, { refreshIntervalMs: 600000, timeZone: 'Asia/Shanghai' })

  assert.equal(h.injects.length, 1)
  assert.deepEqual(h.injects[0].deps, ['webServer'])
  check('apply-waits-for-webServer-through-ctx-inject')

  // Without webServer (headless host, or service not ready yet) the rest of the
  // plugin still applies: projection/context exist, no route yet.
  assert.ok(h.contextDef)
  assert.equal(h.routeDef, undefined)
  assert.match(h.contextDef.text({ agent: { session: {} } }), /现在 \d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
  check('late-webServer-does-not-block-clock-context')

  // When the service finally arrives, the deferred child callback registers
  // the authenticated exact route — what one-shot ctx.get() in 1.3.1 missed.
  h.provideWebServer()
  assert.ok(h.routeDef)
  assert.equal(h.routeDef.kind, 'exact')
  assert.equal(h.routeDef.path, '/dsh-time-sense/settings')
  assert.equal(h.routeDef.auth, 'required')
  assert.equal(typeof h.routeDef.handler, 'function')
  check('late-webServer-registers-settings-route')

  // The route is immediately live: GET returns JSON settings.
  let ended = false
  let raw = ''
  const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v }, end(chunk) { raw = chunk; ended = true } }
  const req = { method: 'GET', async *[Symbol.asyncIterator]() {} }
  await h.routeDef.handler(req, res)
  assert.equal(ended, true)
  assert.equal(res.statusCode, 200)
  assert.equal(JSON.parse(raw).ok, true)
  check('deferred-route-handler-serves-settings')

  // A host that never provides webServer stays healthy (no throw, context works).
  const h2 = makeHarness()
  await host.apply(h2.ctx, { refreshIntervalMs: 600000, timeZone: 'Asia/Shanghai' })
  assert.equal(h2.routeDef, undefined)
  assert.ok(h2.contextDef)
  check('no-webServer-headless-loads-cleanly')

  console.log(JSON.stringify({ ok: true, checks, total: checks.length }, null, 2))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
