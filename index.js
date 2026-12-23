/**
 * Host integration for dsh-time-sense-ui.
 *
 * The plugin contributes one runtime prompt context, owns its validated JSON
 * settings, and exposes an authenticated settings route for the Web UI.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  CADENCE_KEYS, CONTEXT_NAME, CONTEXT_ORDER, MAX_REFRESH_INTERVAL_MS, MAX_TURN_EVERY,
  PRESETS, SETTINGS_VERSION, TEMPLATE_FIELDS, applyEvent, applyPreset, baselineSettings,
  effectiveZone, initialState, isGenuineUserSource, normalizeSettings, renderReading, withPendingUser,
} from './lib/clock.js'

export const name = 'time-sense'
export const inject = ['agents', 'systemPrompt', 'sessionProjections']

const SETTINGS_ROUTE = '/dsh-time-sense/settings'
const MAX_BODY_BYTES = 64 * 1024
const LEGACY_VERSION = 1
const LEGACY_CONTENT_KEYS = Object.freeze([
  'timePrecision', 'showHeader', 'headerTemplate', 'showConversationAge', 'conversationAgeTemplate',
  'showLatestUser', 'latestUserTemplate', 'showIdleBefore', 'idleBeforeTemplate',
  'idleThresholdMinutes', 'customNote',
])

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

function settingsFile() {
  return join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'time-sense-ui.json')
}

/** Migrate the 1.1.0 settings shape without disturbing customised legacy text. */
function migrateVersion1(candidate, baseline) {
  const oldFull = applyPreset('full', baseline)
  const oldShape = {
    ...candidate,
    timePrecision: candidate.timePrecision ?? 'second',
    idleThresholdMinutes: candidate.idleThresholdMinutes ?? 0,
  }
  const untouchedFull = LEGACY_CONTENT_KEYS.every((key) => oldShape[key] === oldFull[key])
  if (untouchedFull) {
    const carry = { preset: 'minimal' }
    for (const key of ['enabled', 'timeZone', 'refreshIntervalMs']) {
      if (candidate[key] !== undefined) carry[key] = candidate[key]
    }
    return normalizeSettings(carry, baseline)
  }
  return normalizeSettings({ ...candidate, preset: 'custom' }, oldFull)
}

const BACKUP_SUFFIX = '.bak'

/** Parse only the file envelope. Invalid JSON or wrong shapes are non-parsed. */
function parseStoredFile(file) {
  if (!existsSync(file)) return { kind: 'missing' }
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    return { kind: 'invalid', reason: `settings unreadable: ${String(error?.message || error)}` }
  }
  let stored
  try {
    stored = JSON.parse(text)
  } catch (error) {
    return { kind: 'invalid', reason: `settings unreadable: ${String(error?.message || error)}` }
  }
  if (!isRecord(stored)) return { kind: 'invalid', reason: 'settings ignored: root must be a JSON object' }
  const version = Number.isInteger(stored.version) ? stored.version : 1
  const candidate = Object.hasOwn(stored, 'settings') ? stored.settings : stored
  return { kind: 'parsed', text, version, candidate }
}

/** Convert one parsed file into settings, or report a fatal legacy failure. */
function evaluateStoredFile(parsed, baseline) {
  if (parsed.version > SETTINGS_VERSION) {
    return {
      settings: baseline,
      notice: `settings newer than supported format ${SETTINGS_VERSION} (found ${parsed.version}); current settings are read-only`,
      readOnly: true,
    }
  }
  if (!isRecord(parsed.candidate)) {
    return { fatal: 'settings ignored: settings must be a JSON object' }
  }
  const checked = parsed.version <= LEGACY_VERSION
    ? migrateVersion1(parsed.candidate, baseline)
    : normalizeSettings(parsed.candidate, baseline, { lenient: true })
  if (checked.errors.length > 0) {
    if (parsed.version <= LEGACY_VERSION) {
      return { fatal: `settings ignored: ${checked.errors.join(' ')}` }
    }
    return {
      settings: checked.value,
      notice: `settings partially recovered: ${checked.errors.join(' ')}`,
      readOnly: false,
    }
  }
  return { settings: checked.value, notice: '', readOnly: false }
}

function readBackupSettings(file, baseline, reason) {
  const backup = parseStoredFile(`${file}${BACKUP_SUFFIX}`)
  if (backup.kind === 'parsed') {
    const evaluated = evaluateStoredFile(backup, baseline)
    if (evaluated.fatal === undefined) {
      const detail = evaluated.notice === '' ? '' : ` (${evaluated.notice})`
      return {
        settings: evaluated.settings,
        readOnly: evaluated.readOnly === true,
        notice: `${reason}; loaded backup${detail}`,
      }
    }
  }
  return { settings: baseline, notice: reason, readOnly: false }
}

function readStoredSettings(file, baseline) {
  const primary = parseStoredFile(file)
  if (primary.kind === 'missing') return { settings: baseline, notice: '', readOnly: false }
  if (primary.kind === 'parsed') {
    const evaluated = evaluateStoredFile(primary, baseline)
    if (evaluated.fatal === undefined) return evaluated
    return readBackupSettings(file, baseline, evaluated.fatal)
  }
  return readBackupSettings(file, baseline, primary.reason)
}

function isFutureStoredFile(file) {
  const parsed = parseStoredFile(file)
  return parsed.kind === 'parsed' && parsed.version > SETTINGS_VERSION
}

function writeAtomic(file, text) {
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(temp, text, 'utf8')
  try {
    renameSync(temp, file)
  } catch {
    // Windows file watchers may briefly lock the target during rename.
    writeFileSync(file, text, 'utf8')
    try { unlinkSync(temp) } catch {}
  }
}

function writeStoredSettings(file, settings, baseline) {
  const previous = parseStoredFile(file)
  if (previous.kind === 'parsed') {
    // Keep one last fully-good copy. Refuse to rotate a corrupt/partial primary over a good backup.
    const evaluated = evaluateStoredFile(previous, baseline)
    if (evaluated.fatal === undefined && evaluated.readOnly !== true && evaluated.notice === '') {
      writeAtomic(`${file}${BACKUP_SUFFIX}`, previous.text)
    }
  }
  writeAtomic(file, JSON.stringify({ version: SETTINGS_VERSION, settings }, null, 2))
}

function sendJson(res, status, body) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(body))
}

async function readJsonBody(req) {
  let bytes = 0
  const chunks = []
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > MAX_BODY_BYTES) throw new Error('request body is too large')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  return text.trim() === '' ? {} : JSON.parse(text)
}

function viewPayload(settings, baseline, file, notice = '', readOnly = false) {
  return {
    ok: true,
    settings,
    defaults: baseline,
    presets: PRESETS,
    settingsVersion: SETTINGS_VERSION,
    fields: TEMPLATE_FIELDS,
    cadenceKeys: CADENCE_KEYS,
    maxTurnEvery: MAX_TURN_EVERY,
    maxRefreshIntervalMs: MAX_REFRESH_INTERVAL_MS,
    effectiveZone: effectiveZone(settings.timeZone),
    persisted: existsSync(file),
    readOnly,
    ...(notice === '' ? {} : { notice }),
  }
}

/**
 * Bind the plugin lifetime: projection, per-step user-message handoff, runtime
 * context, settings route, and its first sample cache.
 */
export async function apply(ctx, config = {}) {
  const baseline = baselineSettings(config)
  const file = settingsFile()
  const loaded = readStoredSettings(file, baseline)
  let current = loaded.settings
  let settingsNotice = loaded.notice
  let readOnly = loaded.readOnly === true
  if (loaded.notice) {
    ctx.logger?.warn?.(
      `time-sense: ${loaded.notice}; using ${readOnly ? 'read-only defaults' : 'the available settings'}`,
    )
  }

  const projection = await ctx.sessionProjections.register({
    key: 'timeSense',
    // v4: user-clock fold semantics changed (owner WeChat counts; synthetic
    // user/message contexts no longer advance activity), so discard cached v3 folds.
    stateVersion: 4,
    stateSchema: { parse: (value) => value },
    init: (header) => initialState(header),
    apply: (state, event) => applyEvent(state, event),
  })

  // DSH appends this step's incoming user/message only after it refreshes the
  // runtime context. Capture the claimed genuine user message here so the
  // first snapshot of a turn can already show that message and its idle gap.
  const pendingUsers = new WeakMap()
  ctx.on('agent/pre-step', async (step, next) => {
    const decision = await next()
    const agent = step?.agent
    if (agent === undefined) return decision
    if (decision?.kind === 'reject' || step?.signal?.aborted === true) {
      pendingUsers.delete(agent)
      return decision
    }
    const messages = Array.isArray(decision?.messages) ? decision.messages : []
    if (messages.some((message) => isGenuineUserSource(message?.source))) {
      pendingUsers.set(agent, { turn: step?.turn, at: Date.now() })
    } else {
      pendingUsers.delete(agent)
    }
    return decision
  }, { prepend: true })

  const readings = new WeakMap()
  let warned = false
  ctx.effect(() => ctx.systemPrompt.context({
    name: CONTEXT_NAME,
    order: CONTEXT_ORDER,
    interpolate: false,
    text: (assembly) => {
      const agent = assembly?.agent
      if (agent === undefined) return ''
      try {
        const recorded = projection.stateOf(agent.session)
        const state = withPendingUser(recorded, pendingUsers.get(agent))
        const now = Date.now()
        const cacheKey = JSON.stringify(current)
        const cached = readings.get(agent)
        if (cached !== undefined
          && cached.cacheKey === cacheKey
          && cached.turnNumber === state.turnNumber
          && cached.lastUserAt === state.lastUserAt
          && now >= cached.at
          && now - cached.at < current.refreshIntervalMs) return cached.text
        const text = renderReading(now, state, current)
        readings.set(agent, {
          at: now, cacheKey, turnNumber: state.turnNumber, lastUserAt: state.lastUserAt, text,
        })
        return text
      } catch (error) {
        if (!warned) {
          warned = true
          ctx.logger?.warn?.(`time-sense: could not read the session clock; context omitted (${String(error)})`)
        }
        return readings.get(agent)?.text ?? ''
      }
    },
  }), 'time-sense: runtime context')

  // webServer is optional (headless hosts may not provide it) and it is not
  // guaranteed to exist when this plugin applies: after a DSH restart the
  // loader may start us before its provider does. ctx.inject keeps this child
  // plugin pending until webServer is ready, so the route is registered then
  // instead of being silently skipped forever by a one-shot ctx.get() probe.
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: SETTINGS_ROUTE,
      auth: 'required',
      handler: async (req, res) => {
        try {
          const method = String(req.method || 'GET').toUpperCase()
          if (method === 'GET') {
            // "Reload" is a real disk reload: pick up migrated, restored, backup,
            // or externally changed files without requiring a Host restart.
            const latest = readStoredSettings(file, baseline)
            current = latest.settings
            settingsNotice = latest.notice
            readOnly = latest.readOnly === true
            sendJson(res, 200, viewPayload(current, baseline, file, settingsNotice, readOnly))
            return
          }
          if (method !== 'POST') {
            res.setHeader('allow', 'GET, POST')
            sendJson(res, 405, { ok: false, error: '只支持 GET / POST' })
            return
          }
          if (readOnly || isFutureStoredFile(file)) {
            sendJson(res, 409, {
              ok: false,
              readOnly: true,
              error: '设置文件由更新版本的插件写入，当前以只读方式加载；已拒绝覆盖，请先升级插件。',
            })
            return
          }
          let incoming
          try {
            incoming = await readJsonBody(req)
          } catch (error) {
            sendJson(res, 400, { ok: false, error: `请求不是有效的设置 JSON：${String(error?.message || error)}` })
            return
          }
          const checked = normalizeSettings(incoming, baseline)
          if (checked.errors.length > 0) {
            sendJson(res, 400, { ok: false, error: checked.errors.join(' '), errors: checked.errors })
            return
          }
          writeStoredSettings(file, checked.value, baseline)
          current = checked.value
          settingsNotice = ''
          readOnly = false
          ctx.logger?.info?.(
            `time-sense: settings saved (preset=${current.preset}, enabled=${current.enabled}, `
            + `zone=${effectiveZone(current.timeZone)}, refreshIntervalMs=${current.refreshIntervalMs})`,
          )
          sendJson(res, 200, {
            ...viewPayload(current, baseline, file, '', false),
            message: '已保存；新的采样对后续模型请求生效。',
          })
        } catch (error) {
          ctx.logger?.warn?.(`time-sense: settings request failed (${String(error)})`)
          sendJson(res, 500, { ok: false, error: `保存设置失败：${String(error?.message || error)}` })
        }
      },
    }), 'time-sense: settings route')
  })

  ctx.logger?.info?.(
    `time-sense: clock context active (zone ${effectiveZone(current.timeZone)}, `
    + `minimum sample gap ${current.refreshIntervalMs} ms, preset=${current.preset}, `
    + `precision=${current.timePrecision}, enabled=${current.enabled}, `
    + `settings=${existsSync(file) ? file : 'patch defaults'})`,
  )
}
