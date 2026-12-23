/**
 * Pure time-sense logic for the UI edition: settings, clock projections,
 * formatting, cadence checks, and rendering.
 *
 * This module has no Cordis or network dependency. v1.3.0 uses an independent
 * implementation while retaining the public behaviour and the original
 * v1.0.0 output wording of the "full" preset.
 */

export const CONTEXT_NAME = 'time-sense'
export const CONTEXT_ORDER = 300
export const DEFAULT_REFRESH_INTERVAL_MS = 60_000
export const MAX_REFRESH_INTERVAL_MS = 86_400_000
export const MAX_TURN_EVERY = 1_000
export const SETTINGS_VERSION = 3

/** The five independently schedulable pieces of injected text. */
export const CADENCE_KEYS = Object.freeze([
  'header', 'conversationAge', 'latestUser', 'idleBefore', 'customNote',
])

const PRESET_IDS = Object.freeze(['minimal', 'standard', 'full', 'custom'])
const PRECISIONS = Object.freeze(['minute', 'second'])
const BOOLEAN_KEYS = Object.freeze([
  'enabled', 'showHeader', 'showConversationAge', 'showLatestUser', 'showIdleBefore',
])
const TEXT_LIMITS = Object.freeze({
  headerTemplate: 500,
  conversationAgeTemplate: 500,
  latestUserTemplate: 500,
  idleBeforeTemplate: 500,
  customNote: 4000,
})
const PRESET_CONTENT_KEYS = Object.freeze([
  'timePrecision',
  'showHeader', 'headerTemplate',
  'showConversationAge', 'conversationAgeTemplate',
  'showLatestUser', 'latestUserTemplate',
  'showIdleBefore', 'idleBeforeTemplate',
  'idleThresholdMinutes',
])
const DEFAULT_CADENCE = Object.freeze({
  header: 1,
  conversationAge: 1,
  latestUser: 1,
  idleBefore: 1,
  customNote: 1,
})

/** Placeholder names accepted by templates and by the optional custom note. */
export const TEMPLATE_FIELDS = Object.freeze([
  'time', 'date', 'clock', 'zone', 'offset',
  'conversation_age', 'conversation_origin', 'conversation_started_at',
  'latest_user_at', 'since_latest_user',
  'idle_before_latest_user', 'previous_activity_at',
])

const FULL_HEADER = 'Time sense — sampled at {time} ({zone}, {offset}); the spans below end at that moment.'
const FULL_AGE = 'Conversation age: {conversation_age} ({conversation_origin} at {conversation_started_at}).'
const FULL_LATEST = 'Latest user message: {latest_user_at}; {since_latest_user} before the sample.'
const FULL_IDLE = 'Idle before that message: {idle_before_latest_user} (previous activity at {previous_activity_at}).'

const preset = (fields) => Object.freeze({
  ...fields,
  cadence: DEFAULT_CADENCE,
})

/** Built-in content presets. Named presets always schedule every item every turn. */
export const PRESETS = Object.freeze({
  minimal: preset({
    timePrecision: 'minute',
    showHeader: true,
    headerTemplate: '现在 {time}（{zone}，{offset}）。',
    showConversationAge: false,
    conversationAgeTemplate: '对话已持续 {conversation_age}（起点 {conversation_started_at}）。',
    showLatestUser: false,
    latestUserTemplate: '距上一条用户消息 {since_latest_user}。',
    showIdleBefore: true,
    idleBeforeTemplate: '此前已闲置 {idle_before_latest_user}。',
    idleThresholdMinutes: 30,
  }),
  standard: preset({
    timePrecision: 'minute',
    showHeader: true,
    headerTemplate: '当前时间：{time}（{zone}，{offset}）。',
    showConversationAge: true,
    conversationAgeTemplate: '对话已持续 {conversation_age}（起点 {conversation_started_at}）。',
    showLatestUser: false,
    latestUserTemplate: '距上一条用户消息 {since_latest_user}。',
    showIdleBefore: true,
    idleBeforeTemplate: '此前已闲置 {idle_before_latest_user}。',
    idleThresholdMinutes: 15,
  }),
  full: preset({
    timePrecision: 'second',
    showHeader: true,
    headerTemplate: FULL_HEADER,
    showConversationAge: true,
    conversationAgeTemplate: FULL_AGE,
    showLatestUser: true,
    latestUserTemplate: FULL_LATEST,
    showIdleBefore: true,
    idleBeforeTemplate: FULL_IDLE,
    idleThresholdMinutes: 0,
  }),
})

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/** Copy only valid cadence values, keeping every omitted/invalid slot at 1. */
function copyCadence(value) {
  const out = { ...DEFAULT_CADENCE }
  if (isRecord(value)) {
    for (const key of CADENCE_KEYS) {
      const entry = value[key]
      if (Number.isSafeInteger(entry) && entry >= 1 && entry <= MAX_TURN_EVERY) out[key] = entry
    }
  }
  return out
}

/**
 * Apply a named preset's four time fields and their cadences. The user-owned
 * customNote and its cadence are deliberately not preset content and survive
 * preset switches and upgrades.
 */
export function applyPreset(name, settings = {}) {
  const chosen = PRESETS[name]
  if (chosen === undefined) return { ...settings, cadence: copyCadence(settings.cadence) }
  const next = {
    ...settings,
    customNote: typeof settings.customNote === 'string' ? settings.customNote : '',
  }
  const carriedCadence = copyCadence(settings.cadence)
  for (const key of PRESET_CONTENT_KEYS) {
    next[key] = chosen[key]
  }
  next.cadence = { ...carriedCadence, ...chosen.cadence, customNote: carriedCadence.customNote }
  next.preset = name
  return next
}

/**
 * Validate a partial settings object against `base`.
 * All requested fields are checked before anything is committed; on any error
 * the original base object is returned unchanged.
 */
export function normalizeSettings(input, base, options = {}) {
  if (!isRecord(input)) return { value: base, errors: ['设置必须是一个 JSON 对象。'] }

  const errors = []
  const lenient = options?.lenient === true
  const next = { ...base, cadence: copyCadence(base.cadence) }

  for (const key of BOOLEAN_KEYS) {
    if (input[key] === undefined) continue
    if (typeof input[key] !== 'boolean') errors.push(`${key} 必须是布尔值。`)
    else next[key] = input[key]
  }

  if (input.preset === undefined) {
    // Lenient disk loads must not let an absent preset default to minimal and
    // silently replace otherwise valid custom templates. Preserve those fields.
    if (lenient) next.preset = 'custom'
  } else {
    if (!PRESET_IDS.includes(input.preset)) {
      errors.push(`未知预设：${String(input.preset)}`)
      if (lenient) next.preset = 'custom'
    } else next.preset = input.preset
  }

  if (input.timePrecision !== undefined) {
    if (!PRECISIONS.includes(input.timePrecision)) errors.push('timePrecision 只能是 minute 或 second。')
    else next.timePrecision = input.timePrecision
  }

  if (input.idleThresholdMinutes !== undefined) {
    const value = input.idleThresholdMinutes
    if (!Number.isSafeInteger(value) || value < 0 || value > 525_600) {
      errors.push('闲置提示阈值需为 0–525600 分钟的整数；0 表示总是提示。')
    } else next.idleThresholdMinutes = value
  }

  if (input.refreshIntervalMs !== undefined) {
    const value = input.refreshIntervalMs
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_REFRESH_INTERVAL_MS) {
      errors.push(`刷新间隔需为 0–${MAX_REFRESH_INTERVAL_MS} 毫秒的整数。`)
    } else next.refreshIntervalMs = value
  }

  if (input.timeZone !== undefined) {
    if (typeof input.timeZone !== 'string' || input.timeZone.trim().length > 100) {
      errors.push('时区需为最多 100 个字符的 IANA 时区名；留空表示跟随本机。')
    } else {
      const zone = input.timeZone.trim()
      if (zone !== '') {
        try {
          createDateTimeFormatter(zone)
          next.timeZone = zone
        } catch {
          errors.push(`无法识别的时区：${zone}`)
        }
      } else {
        next.timeZone = zone
      }
    }
  }

  for (const [key, max] of Object.entries(TEXT_LIMITS)) {
    if (input[key] === undefined) continue
    if (typeof input[key] !== 'string') errors.push(`${key} 必须是文字。`)
    else if (input[key].length > max) errors.push(`${key} 不能超过 ${max} 个字符。`)
    else next[key] = input[key]
  }

  if (input.cadence !== undefined) {
    if (!isRecord(input.cadence)) {
      errors.push('cadence 必须是包含五个轮次间隔的对象。')
    } else {
      for (const key of CADENCE_KEYS) {
        const value = input.cadence[key]
        if (value === undefined) continue
        if (!Number.isSafeInteger(value) || value < 1 || value > MAX_TURN_EVERY) {
          errors.push(`cadence.${key} 需为 1–${MAX_TURN_EVERY} 的整数；1 表示每轮。`)
        } else next.cadence[key] = value
      }
    }
  }

  if (errors.length > 0 && !lenient) return { value: base, errors }
  if (next.preset !== 'custom') return { value: applyPreset(next.preset, next), errors }
  return { value: next, errors }
}

/** Validate the patch-level defaults and build the baseline settings. */
export function baselineSettings(config = {}) {
  const refresh = config.refreshIntervalMs ?? DEFAULT_REFRESH_INTERVAL_MS
  if (!Number.isSafeInteger(refresh) || refresh < 0 || refresh > MAX_REFRESH_INTERVAL_MS) {
    throw new TypeError(`time-sense: refreshIntervalMs must be an integer from 0 to ${MAX_REFRESH_INTERVAL_MS}, got ${String(refresh)}`)
  }
  const zone = typeof config.timeZone === 'string' ? config.timeZone.trim() : ''
  if (zone !== '') createDateTimeFormatter(zone)
  return applyPreset('minimal', {
    enabled: true, timeZone: zone, refreshIntervalMs: refresh, preset: 'minimal', customNote: '',
  })
}

/** Initial projection state for a session with no committed events. */
export function initialState(header) {
  return {
    sessionCreatedAt: header?.createdAt ?? null,
    firstUserAt: null,
    lastUserAt: null,
    activityBeforeLastUserAt: null,
    lastActivityAt: null,
    turnNumber: 0,
  }
}

/**
 * True when a message source represents the human user talking to this agent.
 *
 * Native DSH user messages use `kind: 'user'`. The WeChat bridge marks the
 * owner's own messages with `kind: 'wechat', fromMaster: true`; messages from
 * other WeChat speakers and synthetic contexts deliberately do not match.
 */
export function isGenuineUserSource(source) {
  if (!isRecord(source)) return false
  return source.kind === 'user' || (source.kind === 'wechat' && source.fromMaster === true)
}

/**
 * Fold one committed session event into the time state.
 *
 * `turn/start` records the current DSH turn (the scheduling clock).
 * Assistant replies and tool results advance activity. A genuine user message
 * (native user or the owner's bridged WeChat message) advances the user-message
 * clocks and snapshots the previous activity time. Synthetic user/message
 * contexts (runtime-context, compact-checkpoint, schedule, other WeChat
 * speakers, …) must not move either clock: a compaction checkpoint placed just
 * before a real user message would otherwise erase the idle gap.
 */
export function applyEvent(state, event) {
  if (event.type === 'turn/start') {
    const turn = event.data?.turn
    if (!Number.isSafeInteger(turn) || turn < 1 || state.turnNumber === turn) return state
    return { ...state, turnNumber: turn }
  }

  if (event.type === 'assistant/message' || event.type === 'tool/result') {
    return state.lastActivityAt === event.time ? state : { ...state, lastActivityAt: event.time }
  }

  if (event.type !== 'user/message') return state

  if (!isGenuineUserSource(event.data?.source)) return state
  const at = event.time
  return {
    ...state,
    firstUserAt: state.firstUserAt ?? at,
    lastUserAt: at,
    activityBeforeLastUserAt: state.lastActivityAt,
    lastActivityAt: at,
  }
}

/**
 * Overlay the genuine user message that the current pre-step has claimed but
 * whose committed `user/message` event is appended only after context refresh.
 * Without this, the first snapshot of a turn reports the previous user message.
 */
export function withPendingUser(state, pending) {
  if (!isRecord(pending)) return state
  if (!Number.isSafeInteger(pending.turn) || pending.turn !== state.turnNumber) return state
  if (!Number.isFinite(pending.at)) return state
  if (state.lastUserAt != null && state.lastUserAt >= pending.at) return state
  return {
    ...state,
    firstUserAt: state.firstUserAt ?? pending.at,
    lastUserAt: pending.at,
    activityBeforeLastUserAt: state.lastActivityAt,
    lastActivityAt: pending.at,
  }
}

function clockParts(formatter, instant) {
  const result = {}
  for (const part of formatter.formatToParts(instant)) result[part.type] = part.value
  return result
}

/** Create a 24-hour date/time formatter; a missing or empty zone means process local. */
export function createDateTimeFormatter(timeZone) {
  const options = {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }
  if (timeZone !== undefined && timeZone !== '') options.timeZone = timeZone
  try {
    return new Intl.DateTimeFormat('en-US', options)
  } catch (cause) {
    const label = timeZone === undefined || timeZone === ''
      ? 'the process time zone'
      : `invalid IANA timeZone ${JSON.stringify(timeZone)}`
    throw new TypeError(`time-sense: cannot resolve ${label}`, { cause })
  }
}

/** Resolve a configured zone to its canonical IANA name. */
export function effectiveZone(timeZone) {
  const zone = typeof timeZone === 'string' ? timeZone.trim() : ''
  return createDateTimeFormatter(zone === '' ? undefined : zone).resolvedOptions().timeZone
}

function dateOf(formatter, instant) {
  const p = clockParts(formatter, instant)
  return `${p.year}-${p.month}-${p.day}`
}

function clockOf(formatter, instant, precision) {
  const p = clockParts(formatter, instant)
  const full = `${p.hour}:${p.minute}:${p.second}`
  return precision === 'minute' ? full.slice(0, 5) : full
}

function momentOf(formatter, instant, sampleDate, precision) {
  const date = dateOf(formatter, instant)
  const clock = clockOf(formatter, instant, precision)
  return date === sampleDate ? clock : `${date} ${clock}`
}

function zoneOffset(instant, zone) {
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
  const raw = formatter.formatToParts(instant).find((part) => part.type === 'timeZoneName')?.value ?? 'GMT'
  const label = raw.replace(/^GMT/, 'UTC')
  return /^UTC(?:[+-]00:00)?$/.test(label) ? 'UTC' : label
}

/**
 * Format a non-negative millisecond span with at most two adjacent units.
 * Minute precision floors everything to minutes and renders sub-minute spans as `<1m`.
 */
export function formatDuration(milliseconds, precision = 'second') {
  const totalSeconds = Math.floor(Math.max(0, milliseconds) / 1000)
  const minuteBased = precision === 'minute'
  const total = minuteBased ? Math.floor(totalSeconds / 60) : totalSeconds
  if (total === 0) return minuteBased ? '<1m' : '0s'

  const units = minuteBased
    ? [[1440, 'd'], [60, 'h'], [1, 'm']]
    : [[86_400, 'd'], [3_600, 'h'], [60, 'm'], [1, 's']]
  const index = units.findIndex(([size]) => Math.floor(total / size) > 0)
  const [size, suffix] = units[index]
  let output = `${Math.floor(total / size)}${suffix}`
  if (index + 1 < units.length) {
    const [nextSize, nextSuffix] = units[index + 1]
    const second = Math.floor(total / nextSize) % (size / nextSize)
    if (second > 0) output += ` ${second}${nextSuffix}`
  }
  return output
}

function interpolate(template, fields) {
  return template.replace(/\{([a-z_]+)\}/g, (whole, key) => (
    Object.hasOwn(fields, key) ? fields[key] : whole
  ))
}

/** True when a 1-based session turn is on the every-N-turn schedule. */
export function turnIsDue(turnNumber, everyTurns) {
  const period = Number.isSafeInteger(everyTurns) && everyTurns >= 1 ? everyTurns : 1
  const turn = Number.isSafeInteger(turnNumber) && turnNumber >= 1 ? turnNumber : 1
  return (turn - 1) % period === 0
}

/**
 * Render the model-facing context from sampled time, projection state, and settings.
 * Empty text contributes nothing; the caller should omit the context section.
 */
export function renderReading(now, state, settings) {
  if (!settings.enabled) return ''

  const zone = typeof settings.timeZone === 'string' ? settings.timeZone.trim() : ''
  const formatter = createDateTimeFormatter(zone === '' ? undefined : zone)
  const resolvedZone = formatter.resolvedOptions().timeZone
  const precision = settings.timePrecision === 'minute' ? 'minute' : 'second'
  const sampleDate = dateOf(formatter, now)
  const fields = {
    time: `${sampleDate} ${clockOf(formatter, now, precision)}`,
    date: sampleDate,
    clock: clockOf(formatter, now, precision),
    zone: resolvedZone,
    offset: zoneOffset(now, resolvedZone),
  }

  const conversationStart = state.firstUserAt ?? state.sessionCreatedAt
  const hasStart = conversationStart !== null && conversationStart !== undefined
  if (hasStart) {
    fields.conversation_age = formatDuration(now - conversationStart, precision)
    fields.conversation_origin = state.firstUserAt == null ? 'session started' : 'first user message'
    fields.conversation_started_at = momentOf(formatter, conversationStart, sampleDate, precision)
  }

  if (state.lastUserAt != null) {
    fields.latest_user_at = momentOf(formatter, state.lastUserAt, sampleDate, precision)
    fields.since_latest_user = formatDuration(now - state.lastUserAt, precision)
  }

  const idleGap = state.lastUserAt != null && state.activityBeforeLastUserAt != null
    ? state.lastUserAt - state.activityBeforeLastUserAt
    : null
  if (idleGap !== null) {
    fields.idle_before_latest_user = formatDuration(idleGap, precision)
    fields.previous_activity_at = momentOf(formatter, state.activityBeforeLastUserAt, sampleDate, precision)
  }

  const thresholdMs = Math.max(0, Number(settings.idleThresholdMinutes) || 0) * 60_000
  const idlePasses = idleGap !== null && (thresholdMs === 0 || idleGap >= thresholdMs)
  const show = {
    header: settings.showHeader === true,
    conversationAge: settings.showConversationAge === true && hasStart,
    latestUser: settings.showLatestUser === true && state.lastUserAt != null,
    idleBefore: settings.showIdleBefore === true && idlePasses,
    customNote: typeof settings.customNote === 'string',
  }
  const templates = {
    header: settings.headerTemplate,
    conversationAge: settings.conversationAgeTemplate,
    latestUser: settings.latestUserTemplate,
    idleBefore: settings.idleBeforeTemplate,
    customNote: settings.customNote,
  }
  const candidates = {}
  for (const key of CADENCE_KEYS) {
    candidates[key] = show[key] ? interpolate(templates[key], fields).trim() : ''
  }

  const due = {}
  for (const key of CADENCE_KEYS) due[key] = turnIsDue(state.turnNumber, settings.cadence?.[key])
  const included = {}
  for (const key of CADENCE_KEYS) included[key] = due[key] && candidates[key] !== ''

  // Relative spans need a sample-time anchor, and the idle line refers to the
  // latest-user line ("that message"). Pull those anchors in when their own
  // cadence skipped them and the user left them enabled.
  if (!included.header && candidates.header !== ''
    && (included.conversationAge || included.latestUser || included.idleBefore)) included.header = true
  if (!included.latestUser && candidates.latestUser !== '' && included.idleBefore) included.latestUser = true

  return CADENCE_KEYS.filter((key) => included[key]).map((key) => candidates[key]).join('\n')
}
