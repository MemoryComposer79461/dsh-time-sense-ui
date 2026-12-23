// Destructive-input tests for the plugin-owned settings loader and HTTP handler.
// All damage happens inside temporary DSH_HOME folders; real user settings are never touched here.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pkgDir = existsSync(join(here, '..', 'package', 'package.json')) ? join(here, '..', 'package') : join(here, '..')
const { applyEvent, initialState } = await import(pathToFileURL(join(pkgDir, 'lib', 'clock.js')).href)
const root = mkdtempSync(join(tmpdir(), 'time-sense-robustness-'))
const now = Date.parse('2026-12-17T13:01:05Z')
let state = initialState({ createdAt: now - 10_000_000 })
const feed = (type, time, extra = {}) => { state = applyEvent(state, { type, time, ...extra }) }
feed('user/message', Date.parse('2026-12-17T10:00:38Z'), { data: { source: { kind: 'user' } } })
feed('tool/result', Date.parse('2026-12-17T12:56:09Z'))
feed('user/message', Date.parse('2026-12-17T13:01:01Z'), { data: { source: { kind: 'user' } } })
const minimal = '现在 2026-12-17 21:01（Asia/Shanghai，UTC+08:00）。'
const full = [
  'Time sense — sampled at 2026-12-17 21:01:05 (Asia/Shanghai, UTC+08:00); the spans below end at that moment.',
  'Conversation age: 3h (first user message at 18:00:38).',
  'Latest user message: 21:01:01; 4s before the sample.',
  'Idle before that message: 4m 52s (previous activity at 20:56:09).',
].join('\n')
const realNow = Date.now
Date.now = () => now
const mod = await import(pathToFileURL(join(pkgDir, 'index.js')).href)
let seq = 0

async function harness(label, fileContent) {
  const dir = join(root, String(++seq).padStart(2, '0') + '-' + label)
  mkdirSync(dir, { recursive: true })
  if (fileContent !== undefined) writeFileSync(join(dir, 'time-sense-ui.json'), fileContent)
  process.env.DSH_HOME = dir
  const logs = []
  let textFn, route, preStepHandler
  const ctx = {
    logger: { info: (s) => logs.push('info:' + s), warn: (s) => logs.push('warn:' + s) },
    sessionProjections: { register: async () => ({ stateOf: () => state }) },
    systemPrompt: { context: (def) => { textFn = def.text; return () => {} } },
    on: (name, handler) => { if (name === 'agent/pre-step') preStepHandler = handler; return () => {} },
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {} },
    inject: (deps, cb) => {
      if (deps.includes('webServer')) cb({ ...ctx, webServer: { register: (def) => { route = def; return () => {} } } })
      return () => {}
    },
  }
  await mod.apply(ctx, { refreshIntervalMs: 600000, timeZone: 'Asia/Shanghai' })
  return { dir, logs, text: () => textFn({ agent: { session: {} } }), route, preStepHandler }
}

async function post(h, rawBody) {
  let ended = false
  let raw = ''
  const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v }, end(chunk) { raw = chunk; ended = true } }
  const req = { method: 'POST', async *[Symbol.asyncIterator]() { if (rawBody !== undefined) yield Buffer.from(rawBody) } }
  await h.route.handler(req, res)
  assert.equal(ended, true)
  return { status: res.statusCode, body: JSON.parse(raw) }
}

const corruptCases = {
  'truncated-json': '{"version":2,"settings":{',
  'empty-file': '',
  'json-null': 'null',
  'json-array': '[]',
  'json-string': '"hello"',
  'settings-null': '{"version":2,"settings":null}',
  'settings-array': '{"version":2,"settings":[]}',
  'settings-string': '{"version":2,"settings":"oops"}',
  'wrong-enabled-type': '{"version":2,"settings":{"preset":"minimal","enabled":"yes"}}',
  'negative-refresh': '{"version":2,"settings":{"preset":"minimal","refreshIntervalMs":-1}}',
  'fractional-refresh': '{"version":2,"settings":{"preset":"minimal","refreshIntervalMs":1.5}}',
  'refresh-too-large': '{"version":2,"settings":{"preset":"minimal","refreshIntervalMs":86400001}}',
  'invalid-timezone': '{"version":2,"settings":{"preset":"minimal","timeZone":"Mars/Olympus"}}',
  'invalid-preset': '{"version":2,"settings":{"preset":"turbo"}}',
  'invalid-precision': '{"version":2,"settings":{"preset":"custom","timePrecision":"ns"}}',
  'huge-idle-threshold': '{"version":2,"settings":{"preset":"custom","idleThresholdMinutes":99999999}}',
  'wrong-note-type': '{"version":2,"settings":{"preset":"custom","customNote":123}}',
  'oversize-template': JSON.stringify({ version: 2, settings: { preset: 'custom', headerTemplate: 'x'.repeat(501) } }),
  'cadence-zero': '{"version":3,"settings":{"preset":"custom","cadence":{"header":0}}}',
  'cadence-overflow': '{"version":3,"settings":{"preset":"custom","cadence":{"header":1001}}}',
  'cadence-fraction': '{"version":3,"settings":{"preset":"custom","cadence":{"header":1.5}}}',
  'cadence-null': '{"version":3,"settings":{"preset":"custom","cadence":null}}',
  'cadence-array': '{"version":3,"settings":{"preset":"custom","cadence":[]}}',
  'v1-corrupt-header-type': '{"version":1,"settings":{"headerTemplate":123}}',
  'v1-corrupt-timezone': '{"version":1,"settings":{"timeZone":"Not/AZone"}}',
}

const results = []
for (const [name, content] of Object.entries(corruptCases)) {
  const h = await harness(name, content)
  assert.equal(h.text(), minimal, `${name}: must fail safe to compact default`)
  assert.ok(h.logs.some((x) => x.startsWith('warn:') && /settings (ignored|unreadable|partially recovered)/.test(x)), `${name}: should log a concise warning`)
  results.push({ case: name, fallback: 'minimal', warned: true, hostAlive: true })
}

// Unknown keys are harmless, not corruption.
const unknown = await harness('unknown-fields', JSON.stringify({ version: 2, settings: { preset: 'minimal', futureFlag: true, nested: { a: 1 } } }))
assert.equal(unknown.text(), minimal)
assert.ok(!unknown.logs.some((x) => x.startsWith('warn:')))
results.push({ case: 'unknown-fields', result: 'ignored, still minimal' })

// Prototype pollution shaped payload must not pollute global Object.prototype.
const proto = await harness('prototype-shaped', '{"version":2,"settings":{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}}')
assert.equal(proto.text(), minimal)
assert.equal(({}).polluted, undefined)
results.push({ case: 'prototype-pollution-shaped', result: 'ignored, Object.prototype clean' })

// Template payloads are literal text only: HTML, template syntax, braces and emoji are never evaluated.
const payload = await harness('hostile-template', JSON.stringify({
  version: 2,
  settings: {
    preset: 'custom', enabled: true, timeZone: 'Asia/Shanghai', refreshIntervalMs: 0,
    timePrecision: 'second', showHeader: true,
    headerTemplate: '<script>globalThis.__timeSenseOwned=true</script> {time} ${7*7} {{time}}',
    showConversationAge: true, conversationAgeTemplate: '${process.exit(99)} {{{conversation_age}}}',
    showLatestUser: false, latestUserTemplate: '', showIdleBefore: false, idleBeforeTemplate: '',
    idleThresholdMinutes: 0, customNote: '😀 line1\nline2 {bogus} {clock}',
  },
}))
const payloadText = payload.text()
assert.ok(payloadText.startsWith('<script>globalThis.__timeSenseOwned=true</script> 2026-12-17 21:01:05 ${7*7} {2026-12-17 21:01:05}'))
assert.ok(payloadText.includes('${process.exit(99)} {{3h}}'))
assert.ok(payloadText.includes('😀 line1\nline2 {bogus} 21:01:05'))
assert.equal(globalThis.__timeSenseOwned, undefined)
assert.equal(payloadText.split('\n').length, 4)
results.push({ case: 'hostile-template', result: 'stored/rendered as literal text, no evaluation, unicode+newlines preserved' })

// Malformed HTTP bodies and oversized bodies return 400 without mutating effective settings.
const h = await harness('http-bad-body', '{"version":2,"settings":{"preset":"full"}}')
assert.equal(h.text(), full)
const malformed = await post(h, '{"preset":')
assert.equal(malformed.status, 400)
assert.equal(malformed.body.ok, false)
assert.match(malformed.body.error, /请求不是有效的设置 JSON/)
const oversized = await post(h, JSON.stringify({ preset: 'minimal', customNote: 'x'.repeat(70000) }))
assert.equal(oversized.status, 400)
assert.match(oversized.body.error, /request body is too large|请求不是有效的设置 JSON/)
assert.equal(h.text(), full, 'bad POST did not change in-memory settings')
results.push({ case: 'http-malformed-json', status: 400 }, { case: 'http-oversize-body', status: 400 })

// Recovery path A: a normal valid save overwrites the corrupt file and persists.
const broken = await harness('recover-by-save', '{broken')
assert.equal(broken.text(), minimal)
const saved = await post(broken, JSON.stringify({ preset: 'full' }))
assert.equal(saved.status, 200)
assert.equal(saved.body.ok, true)
assert.equal(broken.text(), full)
const savedDisk = JSON.parse(readFileSync(join(broken.dir, 'time-sense-ui.json'), 'utf8'))
assert.equal(savedDisk.version, 3)
assert.equal(savedDisk.settings.preset, 'full')
const rebooted = await harness('recover-by-save-reload', readFileSync(join(broken.dir, 'time-sense-ui.json')))
assert.equal(rebooted.text(), full)
results.push({ case: 'recover-by-valid-save', result: 'full persisted; reload restores full' })

// Recovery path B: failed save (path is a directory / unwritable) returns 500, keeps previous working text.
const dirCase = await harness('save-failure')
rmSync(join(dirCase.dir, 'time-sense-ui.json'), { recursive: true, force: true })
mkdirSync(join(dirCase.dir, 'time-sense-ui.json'))
const failedSave = await post(dirCase, JSON.stringify({ preset: 'full' }))
assert.equal(failedSave.status, 500)
assert.equal(failedSave.body.ok, false)
assert.match(failedSave.body.error, /保存设置失败/)
assert.equal(dirCase.text(), minimal)
results.push({ case: 'save-failure-directory-collision', result: 'HTTP 500 with error; in-memory minimal still works' })

Date.now = realNow
rmSync(root, { recursive: true, force: true })
console.log(JSON.stringify({ ok: true, corruptCases: results.slice(0, Object.keys(corruptCases).length), otherChecks: results.slice(Object.keys(corruptCases).length), allChecks: results.length }, null, 2))
