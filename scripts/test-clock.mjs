import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
// Works in the source workspace (../package) and in a GitHub checkout (repository root).
const pkgDir = existsSync(join(here, '..', 'package', 'package.json')) ? join(here, '..', 'package') : join(here, '..')
const {
  PRESETS, applyEvent, applyPreset, baselineSettings, effectiveZone, formatDuration,
  initialState, normalizeSettings, renderReading,
} = await import(pathToFileURL(join(pkgDir, 'lib', 'clock.js')).href)
const home = join(here, 'test-home')
const legacyHome = join(here, 'test-home-legacy')
for (const dir of [home, legacyHome]) rmSync(dir, { recursive: true, force: true })
mkdirSync(home, { recursive: true })
mkdirSync(legacyHome, { recursive: true })

const now = Date.parse('2026-12-17T13:01:05Z')
let state = initialState({ createdAt: now - 10_000_000 })
const feed = (type, time, extra = {}) => { state = applyEvent(state, { type, time, ...extra }) }
feed('user/message', Date.parse('2026-12-17T10:00:38Z'), { data: { source: { kind: 'user' } } })
feed('assistant/message', Date.parse('2026-12-17T10:01:00Z'))
// Synthetic non-user-sourced message must not advance activity or masquerade as a user turn.
feed('user/message', Date.parse('2026-12-17T11:00:00Z'), { data: { source: { kind: 'system' } } })
assert.equal(state.firstUserAt, Date.parse('2026-12-17T10:00:38Z'))
assert.equal(state.lastUserAt, Date.parse('2026-12-17T10:00:38Z'))
assert.equal(state.lastActivityAt, Date.parse('2026-12-17T10:01:00Z'))
assert.equal(state.activityBeforeLastUserAt, null)
feed('tool/result', Date.parse('2026-12-17T12:56:09Z'))
feed('user/message', Date.parse('2026-12-17T13:01:01Z'), { data: { source: { kind: 'user' } } })
assert.equal(state.firstUserAt, Date.parse('2026-12-17T10:00:38Z'))
assert.equal(state.lastUserAt, Date.parse('2026-12-17T13:01:01Z'))
assert.equal(state.activityBeforeLastUserAt, Date.parse('2026-12-17T12:56:09Z'))

const base = baselineSettings({ refreshIntervalMs: 600000, timeZone: 'Asia/Shanghai' })
assert.equal(base.preset, 'minimal')
assert.equal(base.timePrecision, 'minute')
assert.equal(base.idleThresholdMinutes, 30)
assert.equal(base.refreshIntervalMs, 600000)
assert.equal(effectiveZone(base.timeZone), 'Asia/Shanghai')

// New default: one compact line when the prior gap is below 30 minutes.
const minimalExpected = '现在 2026-12-17 21:01（Asia/Shanghai，UTC+08:00）。'
assert.equal(renderReading(now, state, base), minimalExpected)

// Full preset reproduces original 1.0.0 output verbatim.
const full = normalizeSettings({ preset: 'full' }, base).value
assert.equal(full.preset, 'full')
const expectedFull = [
  'Time sense — sampled at 2026-12-17 21:01:05 (Asia/Shanghai, UTC+08:00); the spans below end at that moment.',
  'Conversation age: 3h (first user message at 18:00:38).',
  'Latest user message: 21:01:01; 4s before the sample.',
  'Idle before that message: 4m 52s (previous activity at 20:56:09).',
].join('\n')
assert.equal(renderReading(now, state, full), expectedFull)

// Standard preset: minute current time + minute conversation age; short gap omitted.
const standard = normalizeSettings({ preset: 'standard' }, base).value
assert.equal(renderReading(now, state, standard), [
  '当前时间：2026-12-17 21:01（Asia/Shanghai，UTC+08:00）。',
  '对话已持续 3h（起点 18:00）。',
].join('\n'))

// Conditional idle: compare gaps before the latest user message.
function withGap(gapMs) {
  const s = { ...state, lastUserAt: Date.parse('2026-12-17T13:01:01Z') }
  s.activityBeforeLastUserAt = s.lastUserAt - gapMs
  return s
}
assert.equal(renderReading(now, withGap(30 * 60000), base), minimalExpected + '\n此前已闲置 30m。')
assert.equal(renderReading(now, withGap(30 * 60000 - 1), base), minimalExpected)
assert.equal(renderReading(now, withGap(15 * 60000 - 1), standard), [
  '当前时间：2026-12-17 21:01（Asia/Shanghai，UTC+08:00）。',
  '对话已持续 3h（起点 18:00）。',
].join('\n'))
assert.equal(renderReading(now, withGap(15 * 60000), standard), [
  '当前时间：2026-12-17 21:01（Asia/Shanghai，UTC+08:00）。',
  '对话已持续 3h（起点 18:00）。',
  '此前已闲置 15m。',
].join('\n'))
assert.match(renderReading(now, withGap(41 * 60000 + 1000), base), /\n此前已闲置 41m。$/)
assert.ok(renderReading(now, withGap(4 * 60000), full).includes('Idle before that message: 4m'))

// All content is optional/customizable, including a custom note and per-line templates.
const custom = normalizeSettings({
  preset: 'custom', timePrecision: 'minute', showHeader: true, showConversationAge: false, showLatestUser: true, showIdleBefore: false,
  headerTemplate: '🕒 {date} {clock} {zone} {offset}', latestUserTemplate: '距上条 {since_latest_user}，发生在 {latest_user_at}。',
  customNote: '对话龄 {conversation_age}，起点是{conversation_origin}；未知 {no_such_field} 保持原样。',
}, base).value
assert.equal(renderReading(now, state, custom), [
  '🕒 2026-12-17 21:01 Asia/Shanghai UTC+08:00',
  '距上条 <1m，发生在 21:01。',
  '对话龄 3h，起点是first user message；未知 {no_such_field} 保持原样。',
].join('\n'))
// Switching to a named preset canonicalizes content fields even if edited values were supplied.
const canonical = normalizeSettings({ preset: 'full', headerTemplate: 'HACKED', idleThresholdMinutes: 30 }, base).value
assert.equal(canonical.headerTemplate, PRESETS.full.headerTemplate)
assert.equal(canonical.idleThresholdMinutes, 0)
assert.equal(canonical.preset, 'full')
// Editing content in a saved named preset without switching to custom is overridden by that preset.
assert.equal(normalizeSettings({ preset: 'minimal', headerTemplate: 'CUSTOM' }, base).value.headerTemplate, PRESETS.minimal.headerTemplate)

// Disabled or empty output.
assert.equal(renderReading(now, state, { ...base, enabled: false }), '')
assert.equal(renderReading(now, state, { ...base, showHeader: false, showConversationAge: false, showLatestUser: false, showIdleBefore: false }), '')

// Precision: seconds vs minutes, including zone/DST offsets.
const tzCustom = normalizeSettings({ preset: 'custom', timePrecision: 'second', showHeader: true, headerTemplate: 'UTC is {time} at {zone}/{offset}', showConversationAge: false, showLatestUser: false, showIdleBefore: false }, base).value
assert.equal(renderReading(now, state, { ...tzCustom, timeZone: 'UTC' }), 'UTC is 2026-12-17 13:01:05 at UTC/UTC')
assert.equal(renderReading(now, state, { ...tzCustom, timeZone: 'America/New_York', headerTemplate: '{time} {offset} {zone}' }), '2026-12-17 08:01:05 UTC-05:00 America/New_York')
assert.equal(renderReading(now + 30000, state, base), minimalExpected, 'same minute renders identical compact text -> no new snapshot')
assert.equal(renderReading(now + 60000, state, base), '现在 2026-12-17 21:02（Asia/Shanghai，UTC+08:00）。')
assert.equal(formatDuration(0), '0s')
assert.equal(formatDuration(-500), '0s')
assert.equal(formatDuration(9000), '9s')
assert.equal(formatDuration(249000), '4m 9s')
assert.equal(formatDuration(3 * 3600000 + 12 * 60000 + 59000), '3h 12m')
assert.equal(formatDuration(90061000), '1d 1h')
assert.equal(formatDuration(0, 'minute'), '<1m')
assert.equal(formatDuration(59000, 'minute'), '<1m')
assert.equal(formatDuration(60000, 'minute'), '1m')
assert.equal(formatDuration(3 * 3600000 + 12 * 60000 + 59000, 'minute'), '3h 12m')
assert.equal(formatDuration(25 * 3600000, 'minute'), '1d 1h')

// Validation.
for (const bad of [
  { refreshIntervalMs: -1 }, { refreshIntervalMs: 1.5 }, { refreshIntervalMs: 86_400_001 },
  { timeZone: 'Mars/Olympus' }, { enabled: 'yes' }, { customNote: 123 }, { customNote: 'x'.repeat(4001) },
  { preset: 'turbo' }, { timePrecision: 'ms' }, { idleThresholdMinutes: -1 }, { idleThresholdMinutes: 1.5 }, { idleThresholdMinutes: 525601 },
]) {
  const checked = normalizeSettings(bad, base)
  assert.ok(checked.errors.length > 0, `must reject ${JSON.stringify(bad).slice(0, 80)}`)
  assert.equal(checked.value, base)
}
assert.equal(normalizeSettings({ timeZone: '' }, base).value.timeZone, '')
assert.equal(normalizeSettings({ preset: 'custom', idleThresholdMinutes: 0 }, base).value.idleThresholdMinutes, 0)

// Host integration with fake Cordis context and captured HTTP handler.
async function makeHarness(dir) {
  process.env.DSH_HOME = dir
  const mod = await import(pathToFileURL(join(pkgDir, 'index.js')).href)
  let projectionDef, contextDef, routeDef, preStepHandler
  const logs = []
  const ctx = {
    logger: { info: (s) => logs.push('info:' + s), warn: (s) => logs.push('warn:' + s) },
    sessionProjections: { register: async (def) => { projectionDef = def; return { stateOf: () => state } } },
    systemPrompt: { context: (def) => { contextDef = def; return () => {} } },
    on: (name, handler) => { if (name === 'agent/pre-step') preStepHandler = handler; return () => {} },
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {} },
    inject: (deps, cb) => {
      if (deps.includes('webServer')) cb({ ...ctx, webServer: { register: (def) => { routeDef = def; return () => {} } } })
      return () => {}
    },
  }
  await mod.apply(ctx, { refreshIntervalMs: 600000, timeZone: 'Asia/Shanghai' })
  assert.ok(projectionDef && contextDef && routeDef && preStepHandler)
  return { contextDef, routeDef, logs, preStepHandler }
}
const realNow = Date.now
Date.now = () => now
const agent = { session: {} }
const h = await makeHarness(home)
assert.equal(h.routeDef.path, '/dsh-time-sense/settings')
assert.equal(h.routeDef.auth, 'required')
assert.equal(h.contextDef.text({ agent }), minimalExpected, 'fresh install defaults to minimal')

async function http(routeDef, method, body) {
  let ended = false
  let raw = ''
  const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v }, end(chunk) { raw = chunk; ended = true } }
  const req = { method, async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)) } }
  await routeDef.handler(req, res)
  assert.equal(ended, true)
  return { status: res.statusCode, json: JSON.parse(raw) }
}
const got = await http(h.routeDef, 'GET')
assert.equal(got.status, 200)
assert.equal(got.json.ok, true)
assert.equal(got.json.settings.preset, 'minimal')
assert.equal(got.json.settings.idleThresholdMinutes, 30)
assert.equal(got.json.defaults.preset, 'minimal')
assert.equal(got.json.settingsVersion, 3)
assert.ok(got.json.presets && got.json.presets.minimal && got.json.presets.full && got.json.presets.standard)
assert.equal(got.json.persisted, false)
assert.ok(got.json.fields.includes('conversation_age'))

for (const bad of [{ ...got.json.settings, timeZone: 'Not/AZone' }, { preset: 'turbo' }, { idleThresholdMinutes: -2 }]) {
  const rejected = await http(h.routeDef, 'POST', bad)
  assert.equal(rejected.status, 400)
  assert.equal(rejected.json.ok, false)
}
assert.equal(h.contextDef.text({ agent }), minimalExpected, 'rejected saves leave effective setting unchanged')

const savedFull = await http(h.routeDef, 'POST', { preset: 'full', refreshIntervalMs: 123000, timeZone: 'Asia/Shanghai' })
assert.equal(savedFull.status, 200)
assert.equal(savedFull.json.settings.preset, 'full')
assert.equal(savedFull.json.settings.timePrecision, 'second')
assert.equal(savedFull.json.persisted, true)
assert.equal(h.contextDef.text({ agent }), expectedFull)
const disk = JSON.parse(readFileSync(join(home, 'time-sense-ui.json'), 'utf8'))
assert.equal(disk.version, 3)
assert.equal(disk.settings.preset, 'full')
Date.now = () => now + 124000
assert.ok(h.contextDef.text({ agent }).includes('2026-12-17 21:03:09'), 'second preset re-samples after configured interval')

Date.now = () => now
const savedMin = await http(h.routeDef, 'POST', { preset: 'minimal', refreshIntervalMs: 0 })
assert.equal(savedMin.status, 200)
assert.equal(savedMin.json.settings.preset, 'minimal')
assert.equal(savedMin.json.settings.timePrecision, 'minute')
assert.equal(h.contextDef.text({ agent }), minimalExpected)
Date.now = () => now + 30000
assert.equal(h.contextDef.text({ agent }), minimalExpected, 'refresh=0 re-renders, but same minute text stays identical')
Date.now = () => now + 60000
assert.equal(h.contextDef.text({ agent }), '现在 2026-12-17 21:02（Asia/Shanghai，UTC+08:00）。')

const off = await http(h.routeDef, 'POST', { ...savedMin.json.settings, enabled: false })
assert.equal(off.status, 200)
assert.equal(h.contextDef.text({ agent }), '', 'disabled yields empty text immediately')
const empty = await http(h.routeDef, 'POST', {})
assert.equal(empty.status, 200)
assert.equal(empty.json.settings.preset, 'minimal', 'empty patch keeps recommended defaults')

// 1.1.0 saved file migration: no preset -> custom with old explicit verbose text preserved.
Date.now = () => now
const pristineLegacy = applyPreset('full', base)
delete pristineLegacy.preset
delete pristineLegacy.timePrecision
delete pristineLegacy.idleThresholdMinutes
writeFileSync(join(legacyHome, 'time-sense-ui.json'), JSON.stringify({ version: 1, settings: pristineLegacy }, null, 2))
const fromPristine = await makeHarness(legacyHome)
assert.equal(fromPristine.contextDef.text({ agent }), minimalExpected, 'untouched 1.1 default save adopts new minimal default')
assert.equal((await http(fromPristine.routeDef, 'GET')).json.settings.preset, 'minimal')

const legacySettings = applyPreset('full', base)
legacySettings.headerTemplate = 'LEGACY {time} {offset}'
legacySettings.showIdleBefore = false
writeFileSync(join(legacyHome, 'time-sense-ui.json'), JSON.stringify({ version: 1, settings: legacySettings }, null, 2))
const migrated = await makeHarness(legacyHome)
const legacyText = migrated.contextDef.text({ agent })
assert.equal(legacyText, [
  'LEGACY 2026-12-17 21:01:05 UTC+08:00',
  'Conversation age: 3h (first user message at 18:00:38).',
  'Latest user message: 21:01:01; 4s before the sample.',
].join('\n'))
const legacyGet = await http(migrated.routeDef, 'GET')
assert.equal(legacyGet.json.settings.preset, 'custom')
assert.equal(legacyGet.json.settings.headerTemplate, 'LEGACY {time} {offset}')
assert.equal(legacyGet.json.settings.idleThresholdMinutes, 0)
Date.now = realNow
rmSync(home, { recursive: true, force: true })
rmSync(legacyHome, { recursive: true, force: true })
console.log(JSON.stringify({
  ok: true,
  checks: [
    'minimal-default-one-line', 'full-preset-exact-original', 'standard-preset', 'idle-threshold-30m-boundary',
    'idle-threshold-15m-boundary', 'custom-templates-placeholders', 'named-preset-canonical', 'disable-empty',
    'minute-second-precision', 'dst-timezone', 'same-minute-dedup', 'duration-format', 'validation',
    'http-get-presets', 'http-invalid-400', 'http-save-full-live', 'disk-v3', 'second-refresh-interval',
    'http-save-minimal-live', 'refresh-zero-minute-bucket', 'master-disable', 'empty-patch-defaults',
    'legacy-v1-pristine-default-migrates-to-minimal', 'legacy-v1-custom-content-migrates-to-custom-without-changing-output',
  ],
  minimalChars: minimalExpected.length,
  fullChars: expectedFull.length,
  logs: [...h.logs, ...migrated.logs],
}, null, 2))
