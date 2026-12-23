// v1.3.0 cadence, migration, first-step user handoff, and cache checks.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pkgDir = join(here, '..')
const clock = await import(pathToFileURL(join(pkgDir, 'lib', 'clock.js')).href)
const host = await import(pathToFileURL(join(pkgDir, 'index.js')).href)
const {
  CADENCE_KEYS, MAX_TURN_EVERY, SETTINGS_VERSION, applyEvent, applyPreset,
  baselineSettings, effectiveZone, formatDuration, initialState, isGenuineUserSource, normalizeSettings,
  renderReading, turnIsDue, withPendingUser,
} = clock

const now = Date.parse('2026-12-17T13:01:05Z')
const realNow = Date.now
Date.now = () => now
const tempDirs = []
const base = baselineSettings({ refreshIntervalMs: 600000, timeZone: 'Asia/Shanghai' })
const results = []
const check = (name) => results.push(name)

function seedState(turnNumber = 1) {
  let s = initialState({ createdAt: Date.parse('2026-12-17T09:59:00Z') })
  s = applyEvent(s, { type: 'turn/start', time: Date.parse('2026-12-17T10:00:30Z'), data: { turn: 1 } })
  s = applyEvent(s, { type: 'user/message', time: Date.parse('2026-12-17T10:00:38Z'), data: { source: { kind: 'user' } } })
  s = applyEvent(s, { type: 'tool/result', time: Date.parse('2026-12-17T12:56:09Z') })
  s = applyEvent(s, { type: 'user/message', time: Date.parse('2026-12-17T13:01:01Z'), data: { source: { kind: 'user' } } })
  return { ...s, turnNumber }
}

function custom(cadence, overrides = {}) {
  return normalizeSettings({
    preset: 'custom',
    enabled: true,
    timeZone: 'Asia/Shanghai',
    refreshIntervalMs: 600000,
    timePrecision: 'second',
    showHeader: true,
    headerTemplate: 'HDR {time}',
    showConversationAge: true,
    conversationAgeTemplate: 'AGE {conversation_age}',
    showLatestUser: true,
    latestUserTemplate: 'LAST {since_latest_user}',
    showIdleBefore: true,
    idleBeforeTemplate: 'IDLE {idle_before_latest_user}',
    idleThresholdMinutes: 0,
    customNote: 'NOTE {time}',
    cadence: {
      header: 1, conversationAge: 1, latestUser: 1, idleBefore: 1, customNote: 1, ...cadence,
    },
    ...overrides,
  }, base).value
}

const markers = (text) => text ? text.split('\n').map((line) => line.split(' ')[0]) : []

// 1. Event folding and the public cadence arithmetic.
{
  const fresh = initialState({ createdAt: now })
  assert.equal(fresh.turnNumber, 0)
  const one = applyEvent(fresh, { type: 'turn/start', time: now, data: { turn: 1 } })
  assert.equal(one.turnNumber, 1)
  assert.equal(applyEvent(one, { type: 'turn/start', time: now, data: { turn: 1 } }), one)
  assert.equal(applyEvent(one, { type: 'turn/start', time: now, data: { turn: 0 } }), one)
  assert.equal(turnIsDue(1, 1), true)
  assert.equal(turnIsDue(2, 1), true)
  assert.equal(turnIsDue(1, 2), true)
  assert.equal(turnIsDue(2, 2), false)
  assert.equal(turnIsDue(3, 2), true)
  assert.equal(turnIsDue(1, 3), true)
  assert.equal(turnIsDue(4, 3), true)
  assert.equal(turnIsDue(0, 2), true, 'missing turn state keeps the legacy every-turn fallback')
  check('turn-fold-and-due-arithmetic')
}

// 2. Staggered schedules for all five items, including anchor pull-ins.
{
  const s = custom({ header: 1, conversationAge: 2, latestUser: 2, idleBefore: 3, customNote: 4 })
  const expected = {
    1: ['HDR', 'AGE', 'LAST', 'IDLE', 'NOTE'],
    2: ['HDR'],
    3: ['HDR', 'AGE', 'LAST'],
    4: ['HDR', 'LAST', 'IDLE'],
    5: ['HDR', 'AGE', 'LAST', 'NOTE'],
    6: ['HDR'],
    7: ['HDR', 'AGE', 'LAST', 'IDLE'],
    8: ['HDR'],
    9: ['HDR', 'AGE', 'LAST', 'NOTE'],
  }
  for (const [turn, want] of Object.entries(expected)) {
    const got = markers(renderReading(now, seedState(Number(turn)), s))
    assert.deepEqual(got, want, `staggered turn ${turn}: ${JSON.stringify(got)}`)
  }
  check('staggered-five-item-cadence')
}

// 3. Each item can be independently limited; 1/2/3 schedules start at turn 1.
{
  const only = (key) => custom({ header: 1, conversationAge: 1, latestUser: 1, idleBefore: 1, customNote: 1, [key]: 2 }, {
    showHeader: key === 'header', showConversationAge: key === 'conversationAge',
    showLatestUser: key === 'latestUser', showIdleBefore: key === 'idleBefore', customNote: key === 'customNote' ? 'NOTE' : '',
  })
  const expectations = {
    header: ['HDR', 'HDR', 'HDR', 'HDR', 'HDR'],
    conversationAge: ['AGE', 'AGE', 'AGE', 'AGE', 'AGE'],
    latestUser: ['LAST', 'LAST', 'LAST', 'LAST', 'LAST'],
    idleBefore: ['IDLE', 'IDLE', 'IDLE', 'IDLE', 'IDLE'],
    customNote: ['NOTE', 'NOTE', 'NOTE', 'NOTE', 'NOTE'],
  }
  for (const key of CADENCE_KEYS) {
    const s = only(key)
    // N=2: on turns 1,3,5 only; N=3: on turns 1,4 only (up to turn 5).
    const n2 = [1, 2, 3, 4, 5].map((t) => markers(renderReading(now, seedState(t), s)).length)
    assert.deepEqual(n2, [1, 0, 1, 0, 1], `${key} every-2`)
    const s3 = custom({ header: 1, conversationAge: 1, latestUser: 1, idleBefore: 1, customNote: 1, [key]: 3 }, {
      showHeader: key === 'header', showConversationAge: key === 'conversationAge',
      showLatestUser: key === 'latestUser', showIdleBefore: key === 'idleBefore', customNote: key === 'customNote' ? 'NOTE' : '',
    })
    const n3 = [1, 2, 3, 4, 5].map((t) => markers(renderReading(now, seedState(t), s3)).length)
    assert.deepEqual(n3, [1, 0, 0, 1, 0], `${key} every-3`)
  }
  check('five-items-independent-schedules')
}

// 4. Anchor protection keeps relative spans self-contained.
{
  const headerEvery3 = custom({ header: 3, conversationAge: 1 }, {
    showHeader: true, headerTemplate: 'HDR {time}', showConversationAge: true,
    conversationAgeTemplate: 'AGE {conversation_age}', showLatestUser: false, showIdleBefore: false, customNote: '',
  })
  assert.deepEqual(markers(renderReading(now, seedState(1), headerEvery3)), ['HDR', 'AGE'])
  assert.deepEqual(markers(renderReading(now, seedState(2), headerEvery3)), ['HDR', 'AGE'])
  assert.deepEqual(markers(renderReading(now, seedState(3), headerEvery3)), ['HDR', 'AGE'])
  assert.deepEqual(markers(renderReading(now, seedState(4), headerEvery3)), ['HDR', 'AGE'])

  const headerOff = custom({ header: 3, conversationAge: 1 }, {
    showHeader: false, showConversationAge: true, conversationAgeTemplate: 'AGE {conversation_age}',
    showLatestUser: false, showIdleBefore: false, customNote: '',
  })
  assert.deepEqual(markers(renderReading(now, seedState(2), headerOff)), ['AGE'],
    'a disabled header is never auto-added')

  const latestEvery4 = custom({ latestUser: 4, idleBefore: 1 }, {
    showHeader: false, showConversationAge: false, showLatestUser: true, latestUserTemplate: 'LAST {since_latest_user}',
    showIdleBefore: true, idleBeforeTemplate: 'IDLE {idle_before_latest_user}', customNote: '',
  })
  assert.deepEqual(markers(renderReading(now, seedState(2), latestEvery4)), ['LAST', 'IDLE'])
  assert.deepEqual(markers(renderReading(now, seedState(3), latestEvery4)), ['LAST', 'IDLE'])

  const latestOff = custom({ latestUser: 4, idleBefore: 1 }, {
    showHeader: false, showConversationAge: false, showLatestUser: false, showIdleBefore: true,
    idleBeforeTemplate: 'IDLE {idle_before_latest_user}', customNote: '',
  })
  assert.deepEqual(markers(renderReading(now, seedState(2), latestOff)), ['IDLE'],
    'a disabled latest line is never auto-added')

  const noteOnly = custom({ header: 3, customNote: 1 }, {
    showHeader: true, headerTemplate: 'HDR {time}', showConversationAge: false, showLatestUser: false,
    showIdleBefore: false, customNote: 'NOTE {time}',
  })
  assert.deepEqual(markers(renderReading(now, seedState(2), noteOnly)), ['NOTE'],
    'an extra note does not force a header the user did not schedule')
  assert.deepEqual(markers(renderReading(now, seedState(4), noteOnly)), ['HDR', 'NOTE'])
  check('anchor-protection')
}

// 5. All items off on a non-due turn yields no contribution.
{
  const every2 = custom({ header: 2, conversationAge: 2, latestUser: 2, idleBefore: 2, customNote: 2 })
  assert.equal(renderReading(now, seedState(2), every2), '')
  assert.deepEqual(markers(renderReading(now, seedState(1), every2)), ['HDR', 'AGE', 'LAST', 'IDLE', 'NOTE'])
  check('empty-off-turn-contribution')
}

// 6. Validation, cadence limits, defaults, and named-preset canonicalisation.
{
  const invalid = [
    0, -1, 1.5, 1001, '2', null, {}, [], Number.NaN,
  ]
  for (const value of invalid) {
    const checked = normalizeSettings({ preset: 'custom', cadence: { header: value } }, base)
    assert.ok(checked.errors.length > 0, `cadence.header=${String(value)} must be rejected`)
    assert.equal(checked.value, base)
  }
  for (const badObject of [null, [], 'x', 3]) {
    assert.ok(normalizeSettings({ preset: 'custom', cadence: badObject }, base).errors.length > 0)
  }
  const partial = normalizeSettings({ preset: 'custom', cadence: { header: 5 } }, base).value
  assert.deepEqual(partial.cadence, { header: 5, conversationAge: 1, latestUser: 1, idleBefore: 1, customNote: 1 })
  assert.equal(normalizeSettings({ preset: 'custom', cadence: { header: MAX_TURN_EVERY } }, base).errors.length, 0)
  assert.equal(normalizeSettings({ preset: 'minimal', cadence: { header: 3, latestUser: 4 } }, base).value.cadence.header, 1)
  assert.equal(normalizeSettings({ preset: 'full', cadence: { customNote: 9 } }, base).value.cadence.customNote, 9,
    'customNote cadence is user-owned and is not reset by a named preset')
  assert.equal(applyPreset('standard', partial).cadence.header, 1)
  assert.equal(applyPreset('custom', partial).cadence.header, 5)
  check('cadence-validation-and-presets')
}

// 7. v1.3.0 settings migration: a v1.2.0 full-settings file (no cadence) loads with every-turn defaults.
{
  const fullWithoutCadence = applyPreset('full', base)
  delete fullWithoutCadence.cadence
  const dir = mkdtempSync(join(tmpdir(), 'time-sense-cadence-v2-'))
  tempDirs.push(dir)
  writeFileSync(join(dir, 'time-sense-ui.json'), JSON.stringify({ version: 2, settings: fullWithoutCadence }, null, 2))
  const h = await harness(dir)
  const got = await http(h, 'GET')
  assert.equal(got.status, 200)
  assert.equal(got.json.settings.preset, 'full')
  assert.deepEqual(got.json.settings.cadence, { header: 1, conversationAge: 1, latestUser: 1, idleBefore: 1, customNote: 1 })
  check('v2-settings-cadence-default-migration')
}

// 8. Cache must invalidate when only the turn number changes.
{
  const h = await harness(null)
  const got = await http(h, 'GET')
  const wanted = {
    ...got.json.settings,
    preset: 'custom',
    showHeader: true,
    headerTemplate: 'HDR {time}',
    showConversationAge: false,
    showLatestUser: false,
    showIdleBefore: false,
    customNote: '',
    cadence: { header: 2, conversationAge: 1, latestUser: 1, idleBefore: 1, customNote: 1 },
  }
  const posted = await http(h, 'POST', wanted)
  assert.equal(posted.status, 200)
  const agent = { session: {} }
  h.state = { ...initialState({ createdAt: now - 60_000 }), turnNumber: 1 }
  Date.now = () => now
  assert.match(h.contextDef.text({ agent }), /^HDR /)
  h.state = { ...h.state, turnNumber: 2 }
  Date.now = () => now + 1000
  assert.equal(h.contextDef.text({ agent }), '', 'turn 2 is off schedule even inside the sample interval')
  h.state = { ...h.state, turnNumber: 3 }
  assert.match(h.contextDef.text({ agent }), /^HDR /, 'turn 3 is due again')
  check('cache-invalidates-on-turn-number')
}

// 9. Pre-step handoff gives the first snapshot the current user message and its idle gap.
{
  const full = { ...applyPreset('full', base), timeZone: 'Asia/Shanghai', refreshIntervalMs: 600000 }
  const h = await harness(null, full)
  const agent = { session: {} }
  Date.now = () => now
  let s = initialState({ createdAt: now - 20 * 60_000 })
  s = applyEvent(s, { type: 'turn/start', time: now - 20 * 60_000, data: { turn: 1 } })
  s = applyEvent(s, { type: 'user/message', time: now - 15 * 60_000, data: { source: { kind: 'user' } } })
  s = applyEvent(s, { type: 'assistant/message', time: now - 8 * 60_000 })
  s = applyEvent(s, { type: 'tool/result', time: now - 7 * 60_000 })
  s = applyEvent(s, { type: 'turn/start', time: now - 6 * 60_000, data: { turn: 2 } })
  s = applyEvent(s, { type: 'user/message', time: now - 5 * 60_000, data: { source: { kind: 'user' } } })
  s = applyEvent(s, { type: 'assistant/message', time: now - 2 * 60_000 })
  s = applyEvent(s, { type: 'turn/start', time: now, data: { turn: 3 } })
  h.state = s

  const before = h.contextDef.text({ agent })
  assert.match(before, /Latest user message: 20:56:05; 5m before the sample\./, 'without handoff the first snapshot sees the previous user message')
  assert.match(before, /Conversation age: 15m \(first user message at 20:46:05\)\./)

  const user = { role: 'user', id: 'new-user', content: [{ type: 'text', text: 'hello' }], source: { kind: 'user' } }
  const decision = await h.preStep({ agent, turn: 3, signal: { aborted: false } }, async () => ({ kind: 'enter', messages: [user] }))
  assert.equal(decision.messages.length, 1)
  const after = h.contextDef.text({ agent })
  assert.match(after, /Latest user message: 21:01:05; 0s before the sample\./)
  assert.match(after, /Idle before that message: 2m \(previous activity at 20:59:05\)\./)
  assert.match(after, /Conversation age: 15m \(first user message at 20:46:05\)\./)

  h.state = applyEvent(h.state, { type: 'user/message', time: now, data: { source: { kind: 'user' } } })
  await h.preStep({ agent, turn: 3, signal: { aborted: false } }, async () => ({ kind: 'enter', messages: [] }))
  const committed = h.contextDef.text({ agent })
  assert.match(committed, /Latest user message: 21:01:05; 0s before the sample\./)
  assert.match(committed, /Idle before that message: 2m \(previous activity at 20:59:05\)\./)
  check('pre-step-first-snapshot-handoff')
}

// 10. Missing turn data or an old/foreign pending record is ignored safely.
{
  const state = seedState(2)
  assert.equal(withPendingUser(state, null), state)
  assert.equal(withPendingUser(state, { turn: 1, at: now }), state)
  const merged = withPendingUser(state, { turn: 2, at: now })
  assert.equal(merged.lastUserAt, now)
  assert.equal(merged.activityBeforeLastUserAt, state.lastActivityAt)
  const first = withPendingUser({ ...initialState({ createdAt: now - 1000 }), turnNumber: 1 }, { turn: 1, at: now })
  assert.equal(first.firstUserAt, now)
  assert.equal(first.lastUserAt, now)
  assert.equal(first.activityBeforeLastUserAt, null)
  check('pending-user-merge-guards')
}

// 11. A malformed stored cadence falls back safely and warns.
{
  const dir = mkdtempSync(join(tmpdir(), 'time-sense-cadence-bad-'))
  tempDirs.push(dir)
  writeFileSync(join(dir, 'time-sense-ui.json'), JSON.stringify({
    version: 3, settings: { preset: 'custom', cadence: { header: 0 } },
  }))
  const h = await harness(dir)
  const got = await http(h, 'GET')
  assert.equal(got.json.settings.preset, 'custom')
  assert.equal(got.json.settings.headerTemplate, base.headerTemplate)
  assert.match(got.json.notice, /settings partially recovered/)
  assert.equal(got.json.readOnly, false)
  assert.ok(h.logs.some((line) => line.startsWith('warn:') && line.includes('settings partially recovered')))
  const fixed = await http(h, 'POST', got.json.settings)
  assert.equal(fixed.status, 200)
  assert.equal(fixed.json.notice, undefined)
  const reloaded = await http(h, 'GET')
  assert.equal(reloaded.json.notice, undefined)
  check('bad-stored-cadence-safe-fallback')
}

// 12. Genuine user sources: native user and only the master's bridged WeChat message.
{
  const t0 = Date.parse('2026-12-17T10:00:00Z')
  const ownerMsg = { kind: 'wechat', fromMaster: true, sender: 'wxid_owner' }
  const familyMsg = { kind: 'wechat', fromMaster: false, sender: 'wxid_family' }
  assert.equal(isGenuineUserSource({ kind: 'user' }), true)
  assert.equal(isGenuineUserSource(ownerMsg), true)
  assert.equal(isGenuineUserSource(familyMsg), false)
  assert.equal(isGenuineUserSource({ kind: 'wechat' }), false)
  assert.equal(isGenuineUserSource({ kind: 'wechat', fromMaster: 'true' }), false)
  assert.equal(isGenuineUserSource(null), false)

  // A session whose first real message arrives from the owner over WeChat.
  let s = initialState({ createdAt: t0 - 5000 })
  s = applyEvent(s, { type: 'turn/start', time: t0, data: { turn: 1 } })
  const ownedAt = t0 + 1000
  s = applyEvent(s, { type: 'user/message', time: ownedAt, data: { source: ownerMsg } })
  assert.equal(s.firstUserAt, ownedAt)
  assert.equal(s.lastUserAt, ownedAt)
  assert.equal(s.activityBeforeLastUserAt, null)
  assert.equal(s.lastActivityAt, ownedAt)
  s = applyEvent(s, { type: 'assistant/message', time: t0 + 60_000 })
  assert.equal(s.lastActivityAt, t0 + 60_000)

  // Another WeChat speaker or a synthetic context must leave every clock intact.
  const frozen = s
  for (const source of [familyMsg, { kind: 'schedule' }, { kind: 'runtime-context' }, { kind: 'time-context' }, { kind: 'compact-checkpoint' }]) {
    s = applyEvent(s, { type: 'user/message', time: t0 + 3_600_000, data: { source } })
    assert.equal(s, frozen, `ignored source ${JSON.stringify(source)} must not change state`)
  }
  check('genuine-user-sources-only-owner-wechat')
}

// 13. Regression: the 2026-12-22 morning compaction checkpoint must not erase the overnight idle gap.
{
  const t0 = Date.parse('2026-12-21T15:20:00Z')
  const lastNightAssistant = Date.parse('2026-12-21T15:31:34.625Z')
  const checkpoint = Date.parse('2026-12-22T01:01:29.385Z')
  const morningUser = Date.parse('2026-12-22T01:01:30.799Z')
  let s = initialState({ createdAt: t0 })
  s = applyEvent(s, { type: 'turn/start', time: t0, data: { turn: 1 } })
  s = applyEvent(s, { type: 'user/message', time: t0 + 1000, data: { source: { kind: 'user' } } })
  s = applyEvent(s, { type: 'assistant/message', time: lastNightAssistant })
  s = applyEvent(s, { type: 'turn/start', time: Date.parse('2026-12-22T01:01:07.353Z'), data: { turn: 2 } })
  s = applyEvent(s, { type: 'user/message', time: checkpoint, data: { source: { kind: 'compact-checkpoint' } } })
  s = applyEvent(s, { type: 'user/message', time: morningUser, data: { source: { kind: 'user' } } })
  assert.equal(s.lastUserAt, morningUser)
  assert.equal(s.activityBeforeLastUserAt, lastNightAssistant)
  assert.equal(s.lastActivityAt, morningUser)
  const s60 = custom({}, { timePrecision: 'minute', idleThresholdMinutes: 60 })
  const reading = renderReading(morningUser + 800, s, s60)
  assert.match(reading, /IDLE 9h 29m/, 'the overnight idle gap survives the compaction checkpoint')
  check('compaction-checkpoint-keeps-overnight-idle')
}

// 14. First-step handoff also recognises the owner's bridged WeChat message.
{
  const full = { ...applyPreset('full', base), timeZone: 'Asia/Shanghai', refreshIntervalMs: 600000 }
  const h = await harness(null, full)
  const agent = { session: {} }
  let s = initialState({ createdAt: now - 20 * 60_000 })
  s = applyEvent(s, { type: 'turn/start', time: now - 20 * 60_000, data: { turn: 1 } })
  s = applyEvent(s, { type: 'user/message', time: now - 10 * 60_000, data: { source: { kind: 'user' } } })
  s = applyEvent(s, { type: 'assistant/message', time: now - 2 * 60_000 })
  s = applyEvent(s, { type: 'turn/start', time: now, data: { turn: 2 } })
  h.state = s
  const owner = { role: 'user', id: 'owner-wechat', content: [{ type: 'text', text: 'from phone' }], source: { kind: 'wechat', fromMaster: true, sender: 'wxid_owner' } }
  const decision = await h.preStep({ agent, turn: 2, signal: { aborted: false } }, async () => ({ kind: 'enter', messages: [owner] }))
  assert.equal(decision.messages.length, 1)
  const reading = h.contextDef.text({ agent })
  assert.match(reading, /Latest user message: 21:01:05; 0s before the sample\./)
  assert.match(reading, /Idle before that message: 2m \(previous activity at 20:59:05\)\./)
  check('pre-step-owner-wechat-first-snapshot')
}

Date.now = realNow
for (const dir of tempDirs) {
  const prefix = join(tmpdir(), 'time-sense-cadence-')
  const prefix2 = join(tmpdir(), 'time-sense-cadence-bad-')
  if (dir.startsWith(prefix) || dir.startsWith(prefix2)) rmSync(dir, { recursive: true, force: true })
  else rmSync(dir, { recursive: true, force: true })
}

// Shared test harness, declared after use via function hoisting.
async function harness(dir, initialSettings) {
  const home = dir || mkdtempSync(join(tmpdir(), 'time-sense-cadence-'))
  if (!dir) tempDirs.push(home)
  if (initialSettings !== undefined) {
    writeFileSync(join(home, 'time-sense-ui.json'), JSON.stringify({ version: SETTINGS_VERSION, settings: initialSettings }, null, 2))
  }
  process.env.DSH_HOME = home
  let state = initialState({ createdAt: now - 60_000 })
  let contextDef, routeDef, preStep, projectionDef
  const logs = []
  const ctx = {
    logger: { info: (s) => logs.push('info:' + s), warn: (s) => logs.push('warn:' + s) },
    sessionProjections: { register: async (def) => { projectionDef = def; return { stateOf: () => state } } },
    systemPrompt: { context: (def) => { contextDef = def; return () => {} } },
    on: (name, handler) => { if (name === 'agent/pre-step') preStep = handler; return () => {} },
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {} },
    inject: (deps, cb) => {
      if (deps.includes('webServer')) cb({ ...ctx, webServer: { register: (def) => { routeDef = def; return () => {} } } })
      return () => {}
    },
  }
  await host.apply(ctx, { refreshIntervalMs: 600000, timeZone: 'Asia/Shanghai' })
  assert.ok(contextDef && routeDef && preStep && projectionDef)
  assert.equal(projectionDef.stateVersion, 4)
  const box = {
    get state() { return state }, set state(value) { state = value },
    contextDef, routeDef: routeDef, preStep, logs, projectionDef, home,
  }
  return box
}

async function http(box, method, body) {
  let ended = false
  let raw = ''
  const res = {
    statusCode: 0, headers: {},
    setHeader(k, v) { this.headers[k] = v },
    end(chunk) { raw = chunk; ended = true },
  }
  const req = {
    method,
    async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)) },
  }
  await box.routeDef.handler(req, res)
  assert.equal(ended, true)
  return { status: res.statusCode, json: JSON.parse(raw) }
}

console.log(JSON.stringify({
  ok: true,
  checks: results,
  cadenceKeys: CADENCE_KEYS,
  maxTurnEvery: MAX_TURN_EVERY,
  settingsVersion: SETTINGS_VERSION,
  zone: effectiveZone('Asia/Shanghai'),
  duration: formatDuration(3 * 3600000 + 12 * 60000 + 59000, 'minute'),
}, null, 2))
