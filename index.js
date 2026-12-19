/**
 * Time sense UI edition — configurable runtime clock context for DSH.
 *
 * The original 1.0.0 projection/rendering behavior is preserved as the defaults.
 * This edition adds a settings page and a plugin-owned JSON settings file so the
 * owner can enable/disable individual injected lines, edit their templates,
 * append a custom note, choose a time zone, and tune the refresh interval.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  CONTEXT_NAME, CONTEXT_ORDER, SETTINGS_VERSION,
  applyEvent, applyPreset, baselineSettings, effectiveZone, initialState, normalizeSettings, renderReading,
  PRESETS, TEMPLATE_FIELDS, MAX_REFRESH_INTERVAL_MS,
} from './lib/clock.js'

export const name = 'time-sense'
export const inject = ['systemPrompt', 'sessionProjections']

const ROUTE = '/dsh-time-sense/settings'
const MAX_BODY_BYTES = 64 * 1024

function settingsPath() {
  return join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'time-sense-ui.json')
}

function loadSettings(path, baseline) {
  if (!existsSync(path)) return { settings: baseline, notice: '' }
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8'))
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return { settings: baseline, notice: 'settings ignored: root must be a JSON object' }
    }
    const version = Number.isInteger(raw.version) ? raw.version : 1
    const candidate = Object.hasOwn(raw, 'settings') ? raw.settings : raw
    if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) {
      return { settings: baseline, notice: 'settings ignored: settings must be a JSON object' }
    }
    // Missing preset is only legitimate in a 1.1.0 (or older) file. A v2 file without a known
    // preset is treated as a partial/default patch, or rejected by validation if the name is bad.
    const legacy = version < SETTINGS_VERSION
    let checked
    if (legacy && candidate && typeof candidate === 'object') {
      // 1.1.0 stored the whole old default shape too. If every content field still equals
      // that old default, treat it as an untouched 1.1 save and adopt the new minimal default,
      // while preserving the owner's enabled/timezone/refresh choices. If the owner edited any
      // content field, keep all of it as `custom` over the original full wording.
      const oldFull = applyPreset('full', baseline)
      const contentKeys = ['timePrecision', 'showHeader', 'headerTemplate', 'showConversationAge', 'conversationAgeTemplate', 'showLatestUser', 'latestUserTemplate', 'showIdleBefore', 'idleBeforeTemplate', 'idleThresholdMinutes', 'customNote']
      // v1 files had no timePrecision or threshold; full-second/always equivalent.
      const normalizedOldShape = { ...candidate, timePrecision: candidate.timePrecision ?? 'second', idleThresholdMinutes: candidate.idleThresholdMinutes ?? 0 }
      const oldContentStillDefault = contentKeys.every((key) => normalizedOldShape[key] === oldFull[key])
      if (oldContentStillDefault) {
        const carry = { preset: 'minimal' }
        for (const key of ['enabled', 'timeZone', 'refreshIntervalMs']) if (candidate[key] !== undefined) carry[key] = candidate[key]
        checked = normalizeSettings(carry, baseline)
      } else {
        checked = normalizeSettings({ ...candidate, preset: 'custom' }, oldFull)
      }
    } else {
      checked = normalizeSettings(candidate, baseline)
    }
    if (checked.errors.length > 0) return { settings: baseline, notice: `settings ignored: ${checked.errors.join(' ')}` }
    return { settings: checked.value, notice: '' }
  } catch (error) {
    return { settings: baseline, notice: `settings unreadable: ${String(error?.message || error)}` }
  }
}

function saveSettings(path, settings) {
  mkdirSync(dirname(path), { recursive: true })
  const temp = `${path}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(temp, JSON.stringify({ version: SETTINGS_VERSION, settings }, null, 2), 'utf8')
  try {
    renameSync(temp, path)
  } catch (error) {
    // Some Windows file watchers briefly lock the target during rename; a direct write is safer than losing the save.
    writeFileSync(path, JSON.stringify({ version: SETTINGS_VERSION, settings }, null, 2), 'utf8')
    try { unlinkSync(temp) } catch {}
  }
}

function reply(res, status, body) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(body))
}

async function readJson(req) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new Error('request body is too large')
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  if (raw.trim() === '') return {}
  return JSON.parse(raw)
}

export async function apply(ctx, config = {}) {
  const baseline = baselineSettings(config)
  const path = settingsPath()
  const loaded = loadSettings(path, baseline)
  let current = loaded.settings
  const readings = new WeakMap()
  let warned = false
  if (loaded.notice) ctx.logger?.warn?.(`time-sense: saved ${loaded.notice}; using patch config defaults`)

  const handle = await ctx.sessionProjections.register({
    key: 'timeSense',
    stateVersion: 2,
    stateSchema: { parse: (value) => value },
    init: (header) => initialState(header),
    apply: (state, event) => applyEvent(state, event),
  })

  ctx.effect(() => ctx.systemPrompt.context({
    name: CONTEXT_NAME,
    order: CONTEXT_ORDER,
    interpolate: false,
    text: (assembly) => {
      const agent = assembly?.agent
      if (agent === undefined) return ''
      const settings = current
      if (!settings.enabled) return ''
      try {
        const state = handle.stateOf(agent.session)
        const now = Date.now()
        const cacheKey = JSON.stringify(settings)
        const cached = readings.get(agent)
        if (cached !== undefined
          && cached.cacheKey === cacheKey
          && now - cached.at < settings.refreshIntervalMs
          && cached.lastUserAt === state.lastUserAt) return cached.text
        const text = renderReading(now, state, settings)
        readings.set(agent, { at: now, lastUserAt: state.lastUserAt, cacheKey, text })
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

  const webServer = ctx.get('webServer')
  if (webServer !== undefined) {
    ctx.effect(() => webServer.register({
      kind: 'exact',
      path: ROUTE,
      // The browser settings page is already an authenticated DSH owner session.
      auth: 'required',
      handler: async (req, res) => {
        try {
          const method = String(req.method || 'GET').toUpperCase()
          if (method === 'GET') {
            reply(res, 200, {
              ok: true,
              settings: current,
              defaults: baseline,
              presets: PRESETS,
              settingsVersion: SETTINGS_VERSION,
              fields: TEMPLATE_FIELDS,
              maxRefreshIntervalMs: MAX_REFRESH_INTERVAL_MS,
              effectiveZone: effectiveZone(current.timeZone),
              persisted: existsSync(path),
            })
            return
          }
          if (method !== 'POST') {
            res.setHeader('allow', 'GET, POST')
            reply(res, 405, { ok: false, error: '只支持 GET / POST' })
            return
          }
          let incoming
          try { incoming = await readJson(req) } catch (error) {
            reply(res, 400, { ok: false, error: `请求不是有效的设置 JSON：${String(error?.message || error)}` })
            return
          }
          const checked = normalizeSettings(incoming, baseline)
          if (checked.errors.length > 0) {
            reply(res, 400, { ok: false, error: checked.errors.join(' '), errors: checked.errors })
            return
          }
          saveSettings(path, checked.value)
          current = checked.value
          ctx.logger?.info?.(`time-sense: settings saved (preset=${current.preset}, precision=${current.timePrecision}, enabled=${current.enabled}, zone=${effectiveZone(current.timeZone)}, refreshIntervalMs=${current.refreshIntervalMs})`)
          reply(res, 200, {
            ok: true,
            settings: current,
            defaults: baseline,
            presets: PRESETS,
            settingsVersion: SETTINGS_VERSION,
            effectiveZone: effectiveZone(current.timeZone),
            persisted: true,
            message: '已保存；新的采样对后续模型请求生效。',
          })
        } catch (error) {
          ctx.logger?.warn?.(`time-sense: settings request failed (${String(error)})`)
          reply(res, 500, { ok: false, error: `保存设置失败：${String(error?.message || error)}` })
        }
      },
    }), 'time-sense: settings route')
  }

  ctx.logger?.info?.(
    `time-sense: clock context active (zone ${effectiveZone(current.timeZone)}, `
    + `minimum sample gap ${current.refreshIntervalMs} ms, preset=${current.preset}, precision=${current.timePrecision}, enabled=${current.enabled}, settings=${existsSync(path) ? path : 'patch defaults'})`,
  )
}
