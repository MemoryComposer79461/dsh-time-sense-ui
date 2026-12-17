/**
 * Pure clock projection, validation, and prompt rendering for time-sense.
 * Keeping these parts free of Cordis/HTTP dependencies makes them directly testable.
 */

export const DEFAULT_REFRESH_INTERVAL_MS = 60_000
export const MAX_REFRESH_INTERVAL_MS = 86_400_000
export const SETTINGS_VERSION = 1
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
  return {
    enabled: true,
    timeZone,
    refreshIntervalMs: refresh,
    showHeader: true,
    showConversationAge: true,
    showLatestUser: true,
    showIdleBefore: true,
    headerTemplate: DEFAULT_HEADER_TEMPLATE,
    conversationAgeTemplate: DEFAULT_AGE_TEMPLATE,
    latestUserTemplate: DEFAULT_LATEST_TEMPLATE,
    idleBeforeTemplate: DEFAULT_IDLE_TEMPLATE,
    customNote: '',
  }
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
export function formatDuration(milliseconds) {
  const totalSeconds = Math.floor(Math.max(0, milliseconds) / 1000)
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

function formatMoment(formatter, instant, sampleDate) {
  return formatDate(formatter, instant) === sampleDate
    ? formatClock(formatter, instant)
    : formatDateTime(formatter, instant)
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
  const fields = {
    time: formatDateTime(formatter, now),
    date: sampleDate,
    clock: formatClock(formatter, now),
    zone,
    offset: offsetLabel(offsetFormatter, now),
  }

  const conversationStart = state.firstUserAt ?? state.sessionCreatedAt
  const hasStart = conversationStart !== null && conversationStart !== undefined
  if (hasStart) {
    fields.conversation_age = formatDuration(now - conversationStart)
    fields.conversation_origin = state.firstUserAt === null ? 'session started' : 'first user message'
    fields.conversation_started_at = formatMoment(formatter, conversationStart, sampleDate)
  }
  if (state.lastUserAt != null) {
    fields.latest_user_at = formatMoment(formatter, state.lastUserAt, sampleDate)
    fields.since_latest_user = formatDuration(now - state.lastUserAt)
  }
  if (state.lastUserAt != null && state.activityBeforeLastUserAt != null) {
    fields.idle_before_latest_user = formatDuration(state.lastUserAt - state.activityBeforeLastUserAt)
    fields.previous_activity_at = formatMoment(formatter, state.activityBeforeLastUserAt, sampleDate)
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
  pushLine(settings.idleBeforeTemplate, settings.showIdleBefore === true && state.lastUserAt != null && state.activityBeforeLastUserAt != null)
  if (typeof settings.customNote === 'string' && settings.customNote.trim() !== '') {
    const note = interpolate(settings.customNote, fields).trim()
    if (note !== '') lines.push(note)
  }
  return lines.join('\n')
}
