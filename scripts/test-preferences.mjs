// v1.3.0 preference protection: user-owned notes, salvage, backup, future-version guard.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pkgDir = join(here, '..')
const clock = await import(pathToFileURL(join(pkgDir, 'lib', 'clock.js')).href)
const host = await import(pathToFileURL(join(pkgDir, 'index.js')).href)
const {
  PRESETS, applyPreset, baselineSettings, initialState, normalizeSettings,
} = clock

const now = Date.parse('2026-12-17T13:01:05Z')
const realNow = Date.now
Date.now = () => now
const dirs = []
const checks = []
const check = (name) => checks.push(name)
const baseConfig = { refreshIntervalMs: 600000, timeZone: 'UTC' }
const base = baselineSettings(baseConfig)
const everyTurn = { header: 1, conversationAge: 1, latestUser: 1, idleBefore: 1, customNote: 1 }

async function harness(dir) {
  process.env.DSH_HOME = dir
  let state = initialState({ createdAt: now - 60_000 })
  let contextDef, routeDef, preStep
  const logs = []
  const ctx = {
    logger: { info: (s) => logs.push('info:' + s), warn: (s) => logs.push('warn:' + s) },
    sessionProjections: { register: async () => ({ stateOf: () => state }) },
    systemPrompt: { context: (def) => { contextDef = def; return () => {} } },
    on: (name, handler) => { if (name === 'agent/pre-step') preStep = handler; return () => {} },
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {} },
    inject: (deps, cb) => {
      if (deps.includes('webServer')) cb({ ...ctx, webServer: { register: (def) => { routeDef = def; return () => {} } } })
      return () => {}
    },
  }
  await host.apply(ctx, baseConfig)
  assert.ok(contextDef && routeDef && preStep)
  return { dir, contextDef, routeDef, logs }
}

async function http(box, method, body) {
  let raw = ''
  const res = {
    statusCode: 0, headers: {},
    setHeader(k, v) { this.headers[k] = v },
    end(chunk) { raw = chunk },
  }
  const req = { method, async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)) } }
  await box.routeDef.handler(req, res)
  return { status: res.statusCode, json: JSON.parse(raw) }
}

function tempDir(prefix = 'time-sense-prefs-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

const fileOf = (dir) => join(dir, 'time-sense-ui.json')
const backupOf = (dir) => join(dir, 'time-sense-ui.json.bak')
const settingsOf = (candidate) => JSON.parse(JSON.stringify(candidate.settings))

try {
  // 1. Presets own the four time fields, but never the user-authored note or its cadence.
  {
    const withNote = normalizeSettings({
      preset: 'custom', customNote: 'KEEP {time}', cadence: { header: 2, customNote: 3 },
    }, base).value
    const switched = normalizeSettings({
      preset: 'full', customNote: 'KEEP {time}', cadence: { customNote: 3 },
    }, base).value
    assert.equal(switched.preset, 'full')
    assert.equal(switched.headerTemplate, PRESETS.full.headerTemplate)
    assert.equal(switched.customNote, 'KEEP {time}')
    assert.equal(switched.cadence.header, 1)
    assert.equal(switched.cadence.customNote, 3)

    const applied = applyPreset('minimal', withNote)
    assert.equal(applied.customNote, 'KEEP {time}')
    assert.equal(applied.cadence.customNote, 3)
    assert.equal(applied.cadence.header, 1)
    assert.equal(applied.headerTemplate, PRESETS.minimal.headerTemplate)
    assert.equal(Object.hasOwn(PRESETS.minimal, 'customNote'), false)
    check('preset-keeps-user-note-and-note-cadence')
  }

  // 2. A v1.2 file that had a note with the full preset keeps that note and gets default cadence.
  {
    const full = normalizeSettings({ preset: 'full' }, base).value
    const legacy = { ...full, customNote: 'LEGACY NOTE' }
    delete legacy.cadence
    const dir = tempDir()
    writeFileSync(fileOf(dir), JSON.stringify({ version: 2, settings: legacy }, null, 2))
    const h = await harness(dir)
    const got = await http(h, 'GET')
    assert.equal(got.status, 200)
    assert.equal(got.json.settings.preset, 'full')
    assert.equal(got.json.settings.customNote, 'LEGACY NOTE')
    assert.deepEqual(got.json.settings.cadence, everyTurn)
    assert.equal(got.json.readOnly, false)
    assert.equal(got.json.notice, undefined)
    check('v2-note-survives-with-preset')
  }

  // 3. Load-time validation salvages valid fields and only falls back the bad ones.
  {
    const dir = tempDir()
    writeFileSync(fileOf(dir), JSON.stringify({
      version: 3,
      settings: {
        preset: 'custom',
        enabled: true,
        timeZone: 'Mars/Olympus',
        refreshIntervalMs: 123000,
        timePrecision: 'second',
        showHeader: true,
        headerTemplate: 'CUSTOM HDR {time}',
        showConversationAge: true,
        conversationAgeTemplate: 'AGE {conversation_age}',
        showLatestUser: false,
        latestUserTemplate: '',
        showIdleBefore: false,
        idleBeforeTemplate: '',
        idleThresholdMinutes: 15,
        customNote: 'KEEP NOTE {zone}',
        cadence: { header: 0, conversationAge: 2, latestUser: 1, idleBefore: 1, customNote: 3 },
        futureUnknown: { should: 'be ignored' },
      },
    }, null, 2))
    const h = await harness(dir)
    const got = await http(h, 'GET')
    assert.equal(got.status, 200)
    assert.equal(got.json.settings.enabled, true)
    assert.equal(got.json.settings.timeZone, 'UTC')
    assert.equal(got.json.settings.refreshIntervalMs, 123000)
    assert.equal(got.json.settings.timePrecision, 'second')
    assert.equal(got.json.settings.headerTemplate, 'CUSTOM HDR {time}')
    assert.equal(got.json.settings.conversationAgeTemplate, 'AGE {conversation_age}')
    assert.equal(got.json.settings.idleThresholdMinutes, 15)
    assert.equal(got.json.settings.customNote, 'KEEP NOTE {zone}')
    assert.deepEqual(got.json.settings.cadence, { header: 1, conversationAge: 2, latestUser: 1, idleBefore: 1, customNote: 3 })
    assert.equal(got.json.readOnly, false)
    assert.match(got.json.notice, /settings partially recovered/)
    assert.match(got.json.notice, /Mars\/Olympus/)
    assert.match(got.json.notice, /cadence\.header/)
    assert.ok(h.logs.some((line) => line.startsWith('warn:') && line.includes('partially recovered')))
    const text = h.contextDef.text({ agent: { session: {} } })
    assert.match(text, /CUSTOM HDR 2026-12-17 13:01:05/)
    assert.match(text, /AGE 1m/)
    assert.match(text, /KEEP NOTE UTC/)

    // An absent preset is not allowed to turn valid stored content back into defaults.
    const noPresetDir = tempDir()
    writeFileSync(fileOf(noPresetDir), JSON.stringify({
      version: 3,
      settings: {
        headerTemplate: 'NO PRESET HDR {time}',
        timePrecision: 'second',
        customNote: 'NO PRESET NOTE',
      },
    }))
    const noPreset = await http(await harness(noPresetDir), 'GET')
    assert.equal(noPreset.json.settings.preset, 'custom')
    assert.equal(noPreset.json.settings.headerTemplate, 'NO PRESET HDR {time}')
    assert.equal(noPreset.json.settings.timePrecision, 'second')
    assert.equal(noPreset.json.settings.customNote, 'NO PRESET NOTE')
    check('field-level-salvage-preserves-valid-preferences')
  }

  // 4. Saving creates one previous-good backup; corrupting the primary loads it back;
  //    a successful repair does not rotate the corrupt primary over the good backup.
  {
    const dir = tempDir()
    const original = normalizeSettings({
      preset: 'custom', enabled: true, timeZone: 'UTC', refreshIntervalMs: 600000,
      timePrecision: 'minute', showHeader: true, headerTemplate: 'OLD HDR {time}',
      showConversationAge: false, showLatestUser: false, showIdleBefore: false,
      idleThresholdMinutes: 30, customNote: 'BACKUP NOTE', cadence: everyTurn,
    }, base).value
    delete original.cadence
    const originalText = JSON.stringify({ version: 2, settings: original }, null, 2)
    writeFileSync(fileOf(dir), originalText)

    const h = await harness(dir)
    const first = await http(h, 'GET')
    assert.equal(first.json.settings.headerTemplate, 'OLD HDR {time}')
    const saved = await http(h, 'POST', { ...first.json.settings, headerTemplate: 'NEW HDR {time}' })
    assert.equal(saved.status, 200)
    assert.equal(existsSync(backupOf(dir)), true)
    assert.equal(readFileSync(backupOf(dir), 'utf8'), originalText)
    const main = JSON.parse(readFileSync(fileOf(dir), 'utf8'))
    assert.equal(main.version, 3)
    assert.equal(main.settings.headerTemplate, 'NEW HDR {time}')

    writeFileSync(fileOf(dir), '{broken json')
    const h2 = await harness(dir)
    const recovered = await http(h2, 'GET')
    assert.equal(recovered.status, 200)
    assert.equal(recovered.json.readOnly, false)
    assert.match(recovered.json.notice, /settings unreadable/)
    assert.match(recovered.json.notice, /loaded backup/)
    assert.equal(recovered.json.settings.headerTemplate, 'OLD HDR {time}')
    assert.equal(recovered.json.settings.customNote, 'BACKUP NOTE')
    assert.match(h2.contextDef.text({ agent: { session: {} } }), /OLD HDR 2026-12-17 13:01/)

    const repaired = await http(h2, 'POST', { ...recovered.json.settings, headerTemplate: 'REPAIRED HDR {time}' })
    assert.equal(repaired.status, 200)
    assert.equal(repaired.json.notice, undefined)
    assert.equal(repaired.json.readOnly, false)
    assert.equal(readFileSync(backupOf(dir), 'utf8'), originalText, 'corrupt primary must not replace the good backup')
    assert.equal(JSON.parse(readFileSync(fileOf(dir), 'utf8')).settings.headerTemplate, 'REPAIRED HDR {time}')
    assert.deepEqual(readdirSync(dir).sort(), ['time-sense-ui.json', 'time-sense-ui.json.bak'])
    check('backup-create-load-and-preserve')
  }

  // 5. A settings file from a newer plugin version is read-only and can never be overwritten.
  {
    const dir = tempDir()
    const future = {
      version: 4,
      settings: {
        ...normalizeSettings({ preset: 'custom', customNote: 'FUTURE NOTE' }, base).value,
        futureOption: true,
      },
    }
    const futureText = JSON.stringify(future, null, 2)
    writeFileSync(fileOf(dir), futureText)
    const h = await harness(dir)
    const got = await http(h, 'GET')
    assert.equal(got.status, 200)
    assert.equal(got.json.readOnly, true)
    assert.match(got.json.notice, /newer than supported format/)
    assert.equal(got.json.settings.customNote, '')
    assert.equal(got.json.settings.headerTemplate, base.headerTemplate)
    assert.equal(got.json.persisted, true)

    const denied = await http(h, 'POST', { ...got.json.settings, customNote: 'OVERWRITE ATTEMPT' })
    assert.equal(denied.status, 409)
    assert.equal(denied.json.readOnly, true)
    assert.equal(readFileSync(fileOf(dir), 'utf8'), futureText)
    assert.equal(existsSync(backupOf(dir)), false)
    assert.match(h.contextDef.text({ agent: { session: {} } }), /^现在 /)

    // A future format may change the settings payload shape; protection still applies.
    const oddDir = tempDir()
    const oddText = JSON.stringify({ version: 4, settings: 'new-shape-not-an-object' })
    writeFileSync(fileOf(oddDir), oddText)
    const odd = await harness(oddDir)
    const oddGet = await http(odd, 'GET')
    assert.equal(oddGet.json.readOnly, true)
    assert.equal(oddGet.json.settings.headerTemplate, base.headerTemplate)
    const oddPost = await http(odd, 'POST', { preset: 'custom' })
    assert.equal(oddPost.status, 409)
    assert.equal(readFileSync(fileOf(oddDir), 'utf8'), oddText)
    check('future-version-read-only-409')
  }

  // 6. Reload (GET) re-reads the file on disk: picks up a newer-version file and its later restoration.
  {
    const dir = tempDir()
    const original = normalizeSettings({ preset: 'custom', customNote: 'RELOAD NOTE' }, base).value
    const originalText = JSON.stringify({ version: 3, settings: original }, null, 2)
    writeFileSync(fileOf(dir), originalText)
    const h = await harness(dir)
    const first = await http(h, 'GET')
    assert.equal(first.json.settings.customNote, 'RELOAD NOTE')
    assert.equal(first.json.readOnly, false)

    writeFileSync(fileOf(dir), JSON.stringify({ version: 4, settings: original, futureOnly: true }, null, 2))
    const future = await http(h, 'GET')
    assert.equal(future.json.readOnly, true)
    assert.match(future.json.notice, /newer than supported format/)
    assert.equal(future.json.settings.customNote, '')

    writeFileSync(fileOf(dir), originalText)
    const restored = await http(h, 'GET')
    assert.equal(restored.json.readOnly, false)
    assert.equal(restored.json.settings.customNote, 'RELOAD NOTE')
    assert.equal(restored.json.notice, undefined)
    check('get-reloads-disk-state-including-newer-version')
  }

  console.log(JSON.stringify({ ok: true, checks, total: checks.length }, null, 2))
} finally {
  Date.now = realNow
  for (const dir of dirs) {
    if (dir.startsWith(join(tmpdir(), 'time-sense-prefs-'))) rmSync(dir, { recursive: true, force: true })
  }
}
