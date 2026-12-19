/**
 * Pure clock projection, validation, and prompt rendering for time-sense.
 * Keeping these parts free of Cordis/HTTP dependencies makes them directly testable.
 */

export const DEFAULT_REFRESH_INTERVAL_MS = 60_000
export const MAX_REFRESH_INTERVAL_MS = 86_400_000
export const SETTINGS_VERSION = 2
export const CONTEXT_NAME = 'time-sense'
export const CONTEXT_ORDER = 300

export const DEFAULT_HEADER_TEMPLATE =
  'Time sense — sampled at {time} ({zone}, {offset}); the spans below end at that moment.'
export const DEFAULT_AGE_TEMPLATE =
  'Conversation age: {conversation_age} ({conversation_origin} at {conversation_started_at}).'
export const DEFAULT_LATEST_TEMPLATE =
  'Latest user message: {latest_user_at}; {since_latest_user} before the sample.'
export const DEFAULT_IDLE_TEMPLATE =
  'Idle before that message: {idle_before_latest_user} (previous activity at {previous_activity_at}).'

/**
 * Built-in presets. 1.2.0 makes `minimal` the fresh-install default.
 * `full` is the original 1.0.0 wording and always-on second-precision reading.
 */
export const PRESETS = Object.freeze({
  minimal: Object.freeze({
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
    customNote: '',
  }),
  standard: Object.freeze({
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
    customNote: '',
  }),
  full: Object.freeze({
    timePrecision: 'second',
    showHeader: true,
    headerTemplate: DEFAULT_HEADER_TEMPLATE,
    showConversationAge: true,
    conversationAgeTemplate: DEFAULT_AGE_TEMPLATE,
    showLatestUser: true,
    latestUserTemplate: DEFAULT_LATEST_TEMPLATE,
    showIdleBefore: true,
    idleBeforeTemplate: DEFAULT_IDLE_TEMPLATE,
    idleThresholdMinutes: 0,
    customNote: '',
  }),
})

export const PRESET_IDS = Object.freeze(['minimal', 'standard', 'full', 'custom'])
export const TIME_PRECISIONS = Object.freeze(['minute', 'second'])
const PRESET_CONTENT_KEYS = Object.freeze([
  'timePrecision', 'showHeader', 'headerTemplate', 'showConversationAge', 'conversationAgeTemplate',
  'showLatestUser', 'latestUserTemplate', 'showIdleBefore', 'idleBeforeTemplate',
  'idleThresholdMinutes', 'customNote',
])

/** Placeholders accepted in the template fields and in the optional custom note. */
export const TEMPLATE_FIELDS = Object.freeze([
  'time', 'date', 'clock', 'zone', 'offset',
  'conversation_age', 'conversation_origin', 'conversation_started_at',
  'latest_user_at', 'since_latest_user',
  'idle_before_latest_user', 'previous_activity_at',
])

const BOOLEAN_KEYS = [
  'enabled', 'showHeader', 'showConversationAge', 'showLatestUser', 'showIdleBefore',
]
const TEMPLATE_KEYS = [
  ['headerTemplate', 500],
  ['conversationAgeTemplate', 500],
  ['latestUserTemplate', 500],
  ['idleBeforeTemplate', 500],
  ['customNote', 4000],
]
const SECONDS_PER_MINUTE = 60
const SECONDS_PER_HOUR = 3_600
const SECONDS_PER_DAY = 86_400

const DATE_TIME_OPTIONS = {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
}

/** Baseline values: take the original patch config first, then original code defaults. */
export function baselineSettings(config = {}) {
  const refresh = config.refreshIntervalMs ?? DEFAULT_REFRESH_INTERVAL_MS
  if (!Number.isSafeInteger(refresh) || refresh < 0 || refresh > MAX_REFRESH_INTERVAL_MS) {
    throw new TypeError(`time-sense: refreshIntervalMs must be an integer from 0 to ${MAX_REFRESH_INTERVAL_MS}, got ${String(refresh)}`)
  }
  const timeZone = typeof config.timeZone === 'string' ? config.timeZone.trim() : ''
  if (timeZone !== '') createDateTimeFormatter(timeZone)
  const common = {
    enabled: true,
    timeZone,
    refreshIntervalMs: refresh,
    preset: 'minimal',
  }
  return applyPreset('minimal', common)
}

/** Apply only the content-shaping fields of a preset; enabled/zone/interval stay untouched. */
export function applyPreset(name, settings) {
  const preset = PRESETS[name]
  if (preset === undefined) return { ...settings }
  const out = { ...settings }
  for (const key of PRESET_CONTENT_KEYS) out[key] = preset[key]
  out.preset = name
  return out
}

/**
 * Validate a partial settings patch over `base`. Unknown fields are ignored.
 * Returns collected human-readable errors instead of partially applying bad input.
 */
export function normalizeSettings(input, base) {
  const value = { ...base }
  const errors = []
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { value: base, errors: ['设置必须是一个 JSON 对象。'] }
  }
  for (const key of BOOLEAN_KEYS) {
    if (input[key] === undefined) continue
    if (typeof input[key] !== 'boolean') errors.push(`${key} 必须是布尔值。`)
    else value[key] = input[key]
  }
  if (input.preset !== undefined) {
    if (!PRESET_IDS.includes(input.preset)) errors.push(`未知预设：${String(input.preset)}`)
    else value.preset = input.preset
  }
  if (input.timePrecision !== undefined) {
    if (!TIME_PRECISIONS.includes(input.timePrecision)) errors.push('timePrecision 只能是 minute 或 second。')
    else value.timePrecision = input.timePrecision
  }
  if (input.idleThresholdMinutes !== undefined) {
    if (!Number.isSafeInteger(input.idleThresholdMinutes) || input.idleThresholdMinutes < 0 || input.idleThresholdMinutes > 525_600) {
      errors.push('闲置提示阈值需为 0–525600 分钟的整数；0 表示总是提示。')
    } else value.idleThresholdMinutes = input.idleThresholdMinutes
  }
  if (input.refreshIntervalMs !== undefined) {
    if (!Number.isSafeInteger(input.refreshIntervalMs) || input.refreshIntervalMs < 0 || input.refreshIntervalMs > MAX_REFRESH_INTERVAL_MS) {
      errors.push(`刷新间隔需为 0–${MAX_REFRESH_INTERVAL_MS} 毫秒的整数。`)
    } else value.refreshIntervalMs = input.refreshIntervalMs
  }
  if (input.timeZone !== undefined) {
    if (typeof input.timeZone !== 'string' || input.timeZone.trim().length > 100) {
      errors.push('时区需为最多 100 个字符的 IANA 时区名；留空表示跟随本机。')
    } else {
      const zone = input.timeZone.trim()
      if (zone !== '') {
        try { createDateTimeFormatter(zone) } catch (error) { errors.push(`无法识别的时区：${zone}`) }
      }
      if (errors.length === 0 || zone === '' || errors.every((x) => x.startsWith('无法识别'))) value.timeZone = zone
    }
  }
  for (const [key, max] of TEMPLATE_KEYS) {
    if (input[key] === undefined) continue
    if (typeof input[key] !== 'string') errors.push(`${key} 必须是文字。`)
    else if (input[key].length > max) errors.push(`${key} 不能超过 ${max} 个字符。`)
    else value[key] = input[key]
  }
  // Only commit validated values when every requested check passed.
  if (errors.length > 0) return { value: base, errors }
  // A named preset is authoritative for its content fields. `custom` keeps explicit values.
  if (value.preset !== 'custom') return { value: applyPreset(value.preset, value), errors }
  return { value, errors }
}

export function initialState(header) {
  return {
    sessionCreatedAt: header.createdAt ?? null,
    firstUserAt: null,
    lastUserAt: null,
    activityBeforeLastUserAt: null,
    lastActivityAt: null,
  }
}

/** Fold one committed session event; only genuine user messages advance user clocks. */
export function applyEvent(state, event) {
  switch (event.type) {
    case 'user/message': {
      const at = event.time
      const withActivity = { ...state, lastActivityAt: at }
      if (event.data?.source?.kind !== 'user') return withActivity
      return {
        ...withActivity,
        firstUserAt: state.firstUserAt ?? at,
        lastUserAt: at,
        activityBeforeLastUserAt: state.lastActivityAt,
      }
    }
    case 'assistant/message':
    case 'tool/result':
      return { ...state, lastActivityAt: event.time }
    default:
      return state
  }
}

/** Format a non-negative millisecond span as one or two significant units. */
export function formatDuration(milliseconds, precision = 'second') {
  const totalSeconds = Math.floor(Math.max(0, milliseconds) / 1000)
  if (precision === 'minute') {
    const totalMinutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE)
    if (totalMinutes === 0) return '<1m'
    const mDays = Math.floor(totalMinutes / (24 * 60))
    const mHours = Math.floor((totalMinutes % (24 * 60)) / 60)
    const mMinutes = totalMinutes % 60
    if (mDays > 0) return mHours === 0 ? `${mDays}d` : `${mDays}d ${mHours}h`
    if (mHours > 0) return mMinutes === 0 ? `${mHours}h` : `${mHours}h ${mMinutes}m`
    return `${mMinutes}m`
  }
  const days = Math.floor(totalSeconds / SECONDS_PER_DAY)
  const hours = Math.floor((totalSeconds % SECONDS_PER_DAY) / SECONDS_PER_HOUR)
  const minutes = Math.floor((totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE)
  const seconds = totalSeconds % SECONDS_PER_MINUTE
  if (days > 0) return hours === 0 ? `${days}d` : `${days}d ${hours}h`
  if (hours > 0) return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`
  if (minutes > 0) return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`
  return `${seconds}s`
}

export function createDateTimeFormatter(timeZone) {
  try {
    return new Intl.DateTimeFormat('en-US', { ...DATE_TIME_OPTIONS, ...(timeZone === undefined || timeZone === '' ? {} : { timeZone }) })
  } catch (error) {
    const label = timeZone === undefined || timeZone === '' ? 'the process time zone' : `invalid IANA timeZone ${JSON.stringify(timeZone)}`
    throw new TypeError(`time-sense: cannot resolve ${label}`, { cause: error })
  }
}

function partsOf(formatter, instant) {
  const parts = new Map()
  for (const part of formatter.formatToParts(instant)) parts.set(part.type, part.value)
  return parts
}

export function formatDate(formatter, instant) {
  const parts = partsOf(formatter, instant)
  return `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`
}

export function formatClock(formatter, instant) {
  const parts = partsOf(formatter, instant)
  return `${parts.get('hour')}:${parts.get('minute')}:${parts.get('second')}`
}

export function formatDateTime(formatter, instant) {
  return `${formatDate(formatter, instant)} ${formatClock(formatter, instant)}`
}

function timestamp(formatter, instant, precision) {
  return precision === 'minute' ? formatDateTime(formatter, instant).slice(0, 16) : formatDateTime(formatter, instant)
}

function formatMoment(formatter, instant, sampleDate, precision = 'second') {
  const clock = precision === 'minute' ? formatClock(formatter, instant).slice(0, 5) : formatClock(formatter, instant)
  return formatDate(formatter, instant) === sampleDate ? clock : `${formatDate(formatter, instant)} ${clock}`
}

function offsetLabel(offsetFormatter, instant) {
  const name = offsetFormatter.formatToParts(instant).find((part) => part.type === 'timeZoneName')?.value ?? 'GMT'
  const label = name.replace(/^GMT/, 'UTC')
  return /^UTC(?:[+-]00:00)?$/.test(label) ? 'UTC' : label
}

function interpolate(template, fields) {
  return template.replace(/\{([a-z_]+)\}/g, (whole, key) => Object.hasOwn(fields, key) ? fields[key] : whole)
}

export function effectiveZone(timeZone) {
  const zone = typeof timeZone === 'string' ? timeZone.trim() : ''
  return createDateTimeFormatter(zone === '' ? undefined : zone).resolvedOptions().timeZone
}

/**
 * Render the model-facing context from sampled time, projection state, and settings.
 * When disabled or when all displayed lines are empty it returns an empty string.
 */
export function renderReading(now, state, settings) {
  if (!settings.enabled) return ''
  const formatter = createDateTimeFormatter(settings.timeZone === '' ? undefined : settings.timeZone)
  const zone = formatter.resolvedOptions().timeZone
  const offsetFormatter = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
  const sampleDate = formatDate(formatter, now)
  const precision = settings.timePrecision === 'minute' ? 'minute' : 'second'
  const dur = (milliseconds) => formatDuration(milliseconds, precision)
  const fields = {
    time: timestamp(formatter, now, precision),
    date: sampleDate,
    clock: precision === 'minute' ? formatClock(formatter, now).slice(0, 5) : formatClock(formatter, now),
    zone,
    offset: offsetLabel(offsetFormatter, now),
  }

  const conversationStart = state.firstUserAt ?? state.sessionCreatedAt
  const hasStart = conversationStart !== null && conversationStart !== undefined
  if (hasStart) {
    fields.conversation_age = dur(now - conversationStart)
    fields.conversation_origin = state.firstUserAt === null ? 'session started' : 'first user message'
    fields.conversation_started_at = formatMoment(formatter, conversationStart, sampleDate, precision)
  }
  if (state.lastUserAt != null) {
    fields.latest_user_at = formatMoment(formatter, state.lastUserAt, sampleDate, precision)
    fields.since_latest_user = dur(now - state.lastUserAt)
  }
  if (state.lastUserAt != null && state.activityBeforeLastUserAt != null) {
    fields.idle_before_latest_user = dur(state.lastUserAt - state.activityBeforeLastUserAt)
    fields.previous_activity_at = formatMoment(formatter, state.activityBeforeLastUserAt, sampleDate, precision)
  }

  const lines = []
  const pushLine = (template, available) => {
    if (!available) return
    const text = interpolate(template, fields).trim()
    if (text !== '') lines.push(text)
  }
  pushLine(settings.headerTemplate, settings.showHeader === true)
  pushLine(settings.conversationAgeTemplate, settings.showConversationAge === true && hasStart)
  pushLine(settings.latestUserTemplate, settings.showLatestUser === true && state.lastUserAt != null)
  const idleGapMs = state.lastUserAt != null && state.activityBeforeLastUserAt != null
    ? state.lastUserAt - state.activityBeforeLastUserAt
    : null
  const idleThresholdMs = Math.max(0, Number(settings.idleThresholdMinutes) || 0) * 60_000
  const idleMeetsThreshold = idleGapMs !== null && (idleThresholdMs === 0 || idleGapMs >= idleThresholdMs)
  pushLine(settings.idleBeforeTemplate, settings.showIdleBefore === true && idleMeetsThreshold)
  if (typeof settings.customNote === 'string' && settings.customNote.trim() !== '') {
    const note = interpolate(settings.customNote, fields).trim()
    if (note !== '') lines.push(note)
  }
  return lines.join('\n')
}
