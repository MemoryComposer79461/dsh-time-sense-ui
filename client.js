// DSH time-sense UI edition — Settings → 时间感知.
// Plain browser module in the format the DSH client loader expects; only React is external.
window.__ModuleLoader__.load({
  id: 'dsh-time-sense-ui',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const { useEffect, useState } = React
    const h = React.createElement
    const inject = ['slots']
    const API = '/dsh-time-sense/settings'
    const MAX_TURN_EVERY = 1000
    const PRESET_LABELS = { minimal: '极简（推荐）', standard: '标准', full: '完整（原版）', custom: '自定义' }

    const S = {
      wrap: {
        padding: '12px 14px 28px',
        fontSize: 13,
        lineHeight: 1.7,
        color: 'var(--dsw-alias-label-primary, inherit)',
      },
      hero: {
        padding: '14px 16px',
        marginBottom: 12,
        border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.18))',
        borderRadius: 12,
        background: 'var(--dsw-alias-bg-layer-1, rgba(127,127,127,.06))',
      },
      title: { fontSize: 17, fontWeight: 650, lineHeight: 1.4, margin: 0 },
      desc: { opacity: 0.74, fontSize: 12.5, margin: '5px 0 0' },
      status: { opacity: 0.72, fontSize: 12, marginTop: 8 },
      h: { fontSize: 13.5, fontWeight: 650, margin: '0 0 3px' },
      card: {
        border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.18))',
        borderRadius: 10,
        padding: '12px 14px',
        marginBottom: 10,
        background: 'var(--dsw-alias-bg-layer-1, rgba(127,127,127,.045))',
      },
      dim: { opacity: 0.64, fontSize: 12 },
      row: { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 },
      checkWrap: { display: 'flex', alignItems: 'flex-start', gap: 8, padding: '3px 0' },
      check: { marginTop: 4, accentColor: 'var(--dsw-alias-button-primary-fill, #3b82f6)' },
      checkText: { fontSize: 12.5 },
      tiny: { opacity: 0.6, fontSize: 11.5, marginTop: 1 },
      label: { display: 'block', fontSize: 12, fontWeight: 600, marginTop: 9, marginBottom: 4 },
      input: {
        border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.3))',
        borderRadius: 6,
        padding: '6px 8px',
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
        color: 'inherit',
        fontSize: 12.5,
        boxSizing: 'border-box',
        width: '100%',
        fontFamily: 'inherit',
      },
      mono: {
        fontFamily: 'ui-monospace, Consolas, monospace',
        fontSize: 11.5,
        lineHeight: 1.55,
        resize: 'vertical',
      },
      btn: (primary) => ({
        border: primary ? '1px solid transparent' : '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.3))',
        borderRadius: 6,
        padding: '5px 12px',
        background: primary ? 'var(--dsw-alias-button-primary-fill, #3b82f6)' : 'transparent',
        color: primary ? 'var(--dsw-alias-label-primary-foreground, #fff)' : 'inherit',
        cursor: 'pointer',
        fontSize: 12.5,
        opacity: 1,
      }),
      ok: { color: 'var(--dsw-alias-state-success-primary, #2f9e6e)', fontSize: 12.5, fontWeight: 600 },
      bad: { color: 'var(--dsw-alias-state-error-primary, #c0392b)', fontSize: 12.5, fontWeight: 600 },
      code: {
        fontFamily: 'ui-monospace, Consolas, monospace',
        fontSize: 11.5,
        opacity: 0.86,
        wordBreak: 'break-word',
      },
    }

    function Check({ checked, onChange, label, hint, disabled }) {
      return h('label', { style: { ...S.checkWrap, opacity: disabled ? 0.55 : 1 } },
        h('input', {
          type: 'checkbox', style: S.check, checked: !!checked, disabled: !!disabled,
          onChange: (event) => onChange(event.target.checked),
        }),
        h('span', { style: S.checkText }, label, hint ? h('div', { style: S.tiny }, hint) : null),
      )
    }

    function TextArea({ label, hint, value, onChange, rows, disabled, placeholder }) {
      return h('div', null,
        h('label', { style: S.label }, label),
        h('textarea', {
          style: { ...S.input, ...S.mono }, rows: rows || 2, value: value || '', spellCheck: false,
          placeholder: placeholder || '', disabled: !!disabled, 'aria-label': label,
          onChange: (event) => onChange(event.target.value),
        }),
        hint ? h('div', { style: S.tiny }, hint) : null,
      )
    }

    function TurnEvery({ field, label, value, onChange, disabled }) {
      const every = Number.isSafeInteger(value) && value >= 1 ? value : 1
      const hintId = `time-sense-cadence-${field}-hint`
      const [text, setText] = useState(String(every))
      const [invalid, setInvalid] = useState(false)
      useEffect(() => {
        setText(String(every))
        setInvalid(false)
      }, [every])
      const preview = every === 1 ? '每轮' : `第 1、${1 + every}、${1 + every * 2}…轮`
      const parse = (raw) => {
        const trimmed = String(raw).trim()
        if (!/^\d+$/.test(trimmed)) return null
        const parsed = Number(trimmed)
        return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= MAX_TURN_EVERY ? parsed : null
      }
      const change = (raw) => {
        setText(raw)
        const parsed = parse(raw)
        if (parsed === null) {
          setInvalid(raw.trim() !== '')
          return
        }
        setInvalid(false)
        if (parsed !== every) onChange(parsed)
      }
      const finish = () => {
        const parsed = parse(text)
        if (parsed === null) {
          setText(String(every))
          setInvalid(true)
          return
        }
        setInvalid(false)
        setText(String(parsed))
        if (parsed !== every) onChange(parsed)
      }
      return h('div', { style: { ...S.row, opacity: disabled ? 0.55 : 1 } },
        h('span', { style: S.tiny }, `${label}注入频率`),
        h('span', { style: S.tiny }, '每'),
        h('input', {
          type: 'number', min: 1, max: MAX_TURN_EVERY, step: 1, value: text, disabled, inputMode: 'numeric',
          style: { ...S.input, width: 76, textAlign: 'center' },
          'aria-label': `${label}每几轮注入一次（1 表示每轮，范围 1 到 ${MAX_TURN_EVERY}）`,
          'aria-describedby': hintId,
          'aria-invalid': invalid ? 'true' : 'false',
          onChange: (event) => change(event.target.value),
          onBlur: finish,
          onKeyDown: (event) => {
            if (event.key === 'Enter') finish()
            if (event.key === 'Escape') {
              setText(String(every))
              setInvalid(false)
            }
          },
        }),
        h('span', { style: S.tiny }, '轮注入一次'),
        h('span', { id: hintId, style: S.tiny }, `（自身命中：${preview}；1–${MAX_TURN_EVERY}）`),
        invalid ? h('span', { role: 'alert', style: S.bad }, `仅接受 1–${MAX_TURN_EVERY} 的整数`) : null,
      )
    }

    function Section() {
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [saved, setSaved] = useState(null)
      const [draft, setDraft] = useState(null)
      const [presets, setPresets] = useState({})
      const [effectiveZone, setEffectiveZone] = useState('')
      const [persisted, setPersisted] = useState(false)
      const [saving, setSaving] = useState(false)
      const [message, setMessage] = useState(null)
      const [notice, setNotice] = useState('')
      const [readOnly, setReadOnly] = useState(false)

      const accept = (body) => {
        setSaved(body.settings)
        setDraft(body.settings)
        setPresets(body.presets || {})
        setEffectiveZone(body.effectiveZone || '')
        setPersisted(!!body.persisted)
        setNotice(body.notice || '')
        setReadOnly(body.readOnly === true)
        setError('')
      }

      const load = (notify = false) => {
        setLoading(true)
        setError('')
        setMessage(null)
        fetch(API, { cache: 'no-store' })
          .then(async (response) => {
            let body = null
            try { body = await response.json() } catch (parseError) {}
            if (!response.ok || !body || !body.ok) {
              throw new Error((body && body.error) || (response.status === 401 ? '需要已登录的 DSH 设置页访问' : `读取设置失败（HTTP ${response.status}）`))
            }
            accept(body)
            if (notify) setMessage({ kind: 'ok', text: '已载入已保存的设置。' })
          })
          .catch((reason) => setError(String((reason && reason.message) || reason)))
          .finally(() => setLoading(false))
      }

      useEffect(() => { load() }, [])

      const update = (key, value, content = false) => {
        setDraft((old) => ({ ...old, [key]: value, ...(content ? { preset: 'custom' } : {}) }))
        setMessage(null)
      }

      const updateCadence = (key, value) => {
        setDraft((old) => ({
          ...old,
          cadence: { ...(old.cadence || {}), [key]: value },
          preset: 'custom',
        }))
        setMessage(null)
      }

      const choosePreset = (name) => {
        if (!draft || saving || loading || readOnly) return
        if (name === 'custom') {
          setDraft((old) => ({ ...old, preset: 'custom' }))
          setMessage({ kind: 'info', text: '自定义：可以继续手动修改下面的内容、轮次与阈值。' })
          return
        }
        const preset = presets[name]
        if (!preset) return
        setDraft((old) => ({
          ...old,
          ...preset,
          cadence: {
            ...(old.cadence || {}),
            ...(preset.cadence || {}),
            customNote: old.cadence?.customNote ?? 1,
          },
          customNote: old.customNote ?? '',
          preset: name,
        }))
        setMessage({ kind: 'info', text: `已填入「${PRESET_LABELS[name]}」预设，附加声明及其轮次已保留，尚未保存。` })
      }

      const save = async () => {
        if (!draft || saving || loading || readOnly) return
        setSaving(true)
        setMessage(null)
        try {
          const response = await fetch(API, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(draft),
          })
          let body = null
          try { body = await response.json() } catch (parseError) {}
          if (!response.ok || !body || !body.ok) throw new Error((body && body.error) || `保存失败（HTTP ${response.status}）`)
          accept(body)
          setMessage({ kind: 'ok', text: body.message || '已保存；新的采样对后续模型请求生效。' })
        } catch (reason) {
          setMessage({ kind: 'bad', text: String((reason && reason.message) || reason) })
        } finally {
          setSaving(false)
        }
      }

      if (loading && !draft) return h('div', { style: S.wrap }, h('div', { style: S.hero }, h('h2', { style: S.title }, '时间感知'), h('div', { style: S.desc }, '正在读取设置…')))
      if (error && !draft) return h('div', { style: S.wrap },
        h('div', { style: S.hero }, h('h2', { style: S.title }, '时间感知'), h('div', { style: S.bad }, error)),
        h('button', { style: S.btn(false), onClick: () => load() }, '重试'),
      )
      if (!draft) return null

      const disabled = saving || loading || readOnly || draft.enabled === false
      const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
      const cadenceEvery = (key) => {
        const value = draft.cadence?.[key]
        return Number.isSafeInteger(value) && value >= 1 ? value : 1
      }
      const anchorWarnings = []
      if (draft.enabled) {
        const hasHeader = draft.showHeader && String(draft.headerTemplate || '').trim() !== ''
        const headerPulled = hasHeader && cadenceEvery('header') > 1 && (
          (draft.showConversationAge && String(draft.conversationAgeTemplate || '').trim() !== '' && cadenceEvery('conversationAge') === 1)
          || (draft.showLatestUser && String(draft.latestUserTemplate || '').trim() !== '' && cadenceEvery('latestUser') === 1)
          || (draft.showIdleBefore && String(draft.idleBeforeTemplate || '').trim() !== '' && cadenceEvery('idleBefore') === 1)
        )
        if (headerPulled) {
          anchorWarnings.push('当前有每轮命中的相对时间条目：首行会被锚点保护补出，实际出现频率可能高于“首行”的 N。')
        }
        const latestPulled = draft.showLatestUser && String(draft.latestUserTemplate || '').trim() !== ''
          && cadenceEvery('latestUser') > 1 && draft.showIdleBefore
          && String(draft.idleBeforeTemplate || '').trim() !== '' && cadenceEvery('idleBefore') === 1
        if (latestPulled) {
          anchorWarnings.push('闲置提示每轮命中时，最近用户消息会被锚点保护补出，实际出现频率可能高于其 N。')
        }
      }
      const reload = () => {
        if (loading || saving) return
        if (dirty && typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm('重新载入会丢弃尚未保存的更改，继续吗？')) return
        load(true)
      }
      const previewZone = (() => {
        try { return new Intl.DateTimeFormat('en-US', draft.timeZone ? { timeZone: draft.timeZone } : undefined).resolvedOptions().timeZone } catch (zoneError) { return effectiveZone || '（无效时区）' }
      })()
      const refreshSeconds = Math.round(Number(draft.refreshIntervalMs || 0) / 1000 * 1000) / 1000

      return h('div', { style: S.wrap },
        h('div', { style: S.hero },
          h('h2', { style: S.title }, '时间感知'),
          h('p', { style: S.desc }, '控制模型请求里注入的时钟上下文：保留哪些条目、每条怎么写、哪几轮出现、用哪个时区、多久重新采样。只影响模型看到的运行时文本；不会改写已有聊天消息，注入文本会作为 DSH 运行时上下文快照进入会话历史，并在被压缩移除前保留。'),
          h('div', { style: S.status }, `当前生效：${saved.enabled ? '已启用' : '已停用'} · ${PRESET_LABELS[saved.preset] || saved.preset} · 时间精度 ${saved.timePrecision === 'minute' ? '分钟' : '秒'} · 时区 ${effectiveZone} · 刷新间隔 ${saved.refreshIntervalMs / 1000} 秒 · ${readOnly ? '设置文件来自更新版本，当前只读' : notice ? '设置文件已部分恢复' : persisted ? '已保存到本机设置' : '尚未保存，正在使用插件默认值'}`),
          notice ? h('div', { role: 'alert', style: S.bad }, readOnly
            ? `${notice}。当前为只读，不会覆盖该文件；请升级插件后再编辑。`
            : `检测到设置文件问题：${notice}。保存设置会覆盖该文件。`) : null,
        ),
        h('div', { style: S.card },
          h('div', { style: S.h }, '预设模式'),
          h('div', { style: S.dim }, '默认是「极简」：平时只显示一行当前时间（分钟精度）；只有距离上一条用户消息之前已闲置达到阈值时，才追加一行提示。「完整（原版）」逐字保留 1.0.0 的英文四行与秒级精度。预设里的四项时间内容总是每轮注入；切换预设会把它们及其轮次重置为每轮，并替换未保存的模板、阈值与精度内容；附加声明及其轮次独立于预设，会保留。需要按轮次调度四项时间内容时请使用「自定义」。'),
          h('div', { style: S.row }, ['minimal', 'standard', 'full', 'custom'].map((name) =>
            h('button', {
              key: name, style: S.btn(draft.preset === name), disabled: saving || loading || readOnly,
              'aria-pressed': draft.preset === name,
              onClick: () => choosePreset(name),
            }, PRESET_LABELS[name]),
          )),
          message && message.kind === 'info' ? h('div', { role: 'status', style: S.dim }, message.text) : null,
          h('div', { style: S.tiny }, `当前草稿：${PRESET_LABELS[draft.preset] || draft.preset}。手动改开关、模板、轮次、精度或阈值会自动切换到「自定义」；可在保存前改回预设。`),
        ),
        h('div', { style: S.card },
          h('div', { style: S.h }, '总开关'),
          h(Check, { checked: draft.enabled, onChange: (value) => update('enabled', value), label: '启用时间感知注入', hint: '关闭后不再向模型注入任何时间上下文；保存后对后续请求生效。', disabled: saving || loading || readOnly }),
        ),
        h('div', { style: S.card },
          h('div', { style: S.h }, '注入内容与轮次'),
          h('div', { style: S.dim }, '下面每一项独立控制；模板留空或关掉对应开关就不输出该条。每条可单独设置“每 N 轮注入一次”（N 为 1–1000，1 为每轮，2 为第 1、3、5…轮，3 为第 1、4、7…轮）。未到轮次的条目通常不会由自身节奏触发输出（仍可能被锚点保护补出）；DSH 会用最新快照覆盖旧快照，需要始终生效的附加声明请保持每轮。'),
          h('div', { style: S.tiny }, '锚点保护：任一相对时间条目命中且“首行”开启时，会自动补上首行；“闲置提示”命中且“最近用户消息”开启时，会自动补上该条。'),
          h('div', { style: S.tiny }, '轮次按本会话第 1 个 DSH turn 起编号（自动续轮也计数，不是用户消息条数或模型步数）。修改 N 或保存不会重置计数，下一次命中取决于当前轮次，不一定是保存后的下一轮。'),
          h('div', { style: S.tiny }, '只有开关开启、模板非空、数据可用且闲置阈值满足时才会输出；命中轮不满足条件不会顺延补发，下一次机会是下一个 N 轮周期。'),
          ...anchorWarnings.map((note) => h('div', {
            key: note, role: 'status', style: { ...S.tiny, color: 'var(--dsw-alias-state-warn-primary, #9a6700)' },
          }, note)),
          h('div', { style: { marginTop: 6 } },
            h(Check, { checked: draft.showHeader, onChange: (value) => update('showHeader', value, true), label: '① 首行：采样时间、时区与 UTC 偏移', disabled }),
            h(TextArea, { label: '首行模板', value: draft.headerTemplate, onChange: (value) => update('headerTemplate', value, true), rows: 2, disabled }),
            h(TurnEvery, { field: 'header', label: '首行', value: draft.cadence?.header, onChange: (value) => updateCadence('header', value), disabled }),
            h(Check, { checked: draft.showConversationAge, onChange: (value) => update('showConversationAge', value, true), label: '② 对话年龄（从首条用户消息或会话创建算起）', disabled }),
            h(TextArea, { label: '对话年龄模板', value: draft.conversationAgeTemplate, onChange: (value) => update('conversationAgeTemplate', value, true), rows: 2, disabled }),
            h(TurnEvery, { field: 'conversationAge', label: '对话年龄', value: draft.cadence?.conversationAge, onChange: (value) => updateCadence('conversationAge', value), disabled }),
            h(Check, { checked: draft.showLatestUser, onChange: (value) => update('showLatestUser', value, true), label: '③ 最近一条用户消息的时间，以及采样时已过去多久', disabled }),
            h(TextArea, { label: '最近用户消息模板', value: draft.latestUserTemplate, onChange: (value) => update('latestUserTemplate', value, true), rows: 2, disabled }),
            h(TurnEvery, { field: 'latestUser', label: '最近用户消息', value: draft.cadence?.latestUser, onChange: (value) => updateCadence('latestUser', value), disabled }),
            h(Check, { checked: draft.showIdleBefore, onChange: (value) => update('showIdleBefore', value, true), label: '④ 在最近用户消息之前，会话闲置了多久', hint: '只有存在“上一条用户消息之前”的活动记录，并且闲置时长达到下面的阈值时才输出。', disabled }),
            h(TextArea, { label: '闲置时间模板', value: draft.idleBeforeTemplate, onChange: (value) => update('idleBeforeTemplate', value, true), rows: 2, disabled }),
            h(TurnEvery, { field: 'idleBefore', label: '闲置提示', value: draft.cadence?.idleBefore, onChange: (value) => updateCadence('idleBefore', value), disabled }),
            h('label', { style: S.label }, '闲置提示阈值（分钟）'),
            h('input', {
              style: { ...S.input, maxWidth: 220 }, type: 'number', min: 0, max: 525600, step: 1,
              value: draft.idleThresholdMinutes, disabled, 'aria-label': '闲置提示阈值（分钟）',
              onChange: (event) => update('idleThresholdMinutes', Math.max(0, Math.min(525600, Math.round(Number(event.target.value) || 0))), true),
            }),
            h('div', { style: S.tiny }, '0 = 总是提示（完整原版）；极简默认 30 分钟，标准默认 15 分钟。阈值只决定是否输出这一行，不改变已有的时长数值。'),
            h(TextArea, { label: '附加声明（可选）', hint: '每次命中轮次时追加在末尾；可以写字，也可以引用占位符。它独立于预设，切换预设不会清空；若需始终生效，请保持每轮。', value: draft.customNote, onChange: (value) => update('customNote', value, true), rows: 3, disabled, placeholder: '例：现在是 {clock}，请据此时刻调整问候语。' }),
            h(TurnEvery, { field: 'customNote', label: '附加声明', value: draft.cadence?.customNote, onChange: (value) => updateCadence('customNote', value), disabled }),
            h('div', { style: { ...S.tiny, marginTop: 10 } }, '可用占位符（原样保留未知占位符，便于发现拼写）：'),
            h('div', { style: { ...S.code, marginTop: 3 } }, ['time', 'date', 'clock', 'zone', 'offset', 'conversation_age', 'conversation_origin', 'conversation_started_at', 'latest_user_at', 'since_latest_user', 'idle_before_latest_user', 'previous_activity_at'].map((x) => `{${x}}`).join('  ')),
          ),
        ),
        h('div', { style: S.card },
          h('div', { style: S.h }, '采样参数'),
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 } },
            h('div', null,
              h('label', { style: S.label }, '时区（IANA 名称）'),
              h('input', {
                style: S.input, type: 'text', value: draft.timeZone, spellCheck: false, disabled,
                placeholder: '留空 = 跟随本机，例：Asia/Shanghai', list: 'time-sense-zones',
                'aria-label': '时区（IANA 名称）',
                onChange: (event) => update('timeZone', event.target.value),
              }),
              h('datalist', { id: 'time-sense-zones' }, ['Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Tokyo', 'UTC', 'Europe/London', 'America/New_York'].map((z) => h('option', { key: z, value: z }))),
              h('div', { style: S.tiny }, `将使用：${previewZone}（UTC 偏移随夏令时自动计算）`),
            ),
            h('div', null,
              h('label', { style: S.label }, '最短重新采样间隔（秒）'),
              h('input', {
                style: S.input, type: 'number', min: 0, max: 86400, step: 1, value: refreshSeconds, disabled,
                'aria-label': '最短重新采样间隔（秒）',
                onChange: (event) => {
                  const seconds = Number(event.target.value)
                  if (Number.isFinite(seconds)) update('refreshIntervalMs', Math.round(Math.max(0, Math.min(86400, seconds)) * 1000))
                },
              }),
              h('div', { style: S.tiny }, '0 = 每次请求组装都重新采样；默认 600 秒。出现新的用户消息时不受此缓存间隔限制，立即重新采样。'),
            ),
            h('div', null,
              h('label', { style: S.label }, '时间精度'),
              h('select', {
                style: S.input, value: draft.timePrecision, disabled,
                'aria-label': '时间精度',
                onChange: (event) => update('timePrecision', event.target.value, true),
              },
                h('option', { value: 'minute' }, '分钟（极简推荐，更省上下文）'),
                h('option', { value: 'second' }, '秒（原版完整精度）'),
              ),
              h('div', { style: S.tiny }, '分钟精度下，时间与时长都不输出秒；不足一分钟的时长显示 <1m。同一分钟内的重复采样文本相同，可减少重复快照。'),
            ),
          ),
        ),
        h('div', { style: S.row },
          h('button', { style: S.btn(true), onClick: save, disabled: saving || loading || readOnly || !draft }, readOnly ? '只读，不能保存' : saving ? '保存中…' : '保存设置'),
          h('button', { style: S.btn(false), onClick: reload, disabled: saving || loading }, loading ? '载入中…' : '重新载入'),
          dirty && !loading ? h('span', { style: S.tiny }, '有未保存的更改') : null,
        ),
        error ? h('div', { role: 'alert', style: S.bad }, `读取失败：${error}`) : null,
        message && message.kind !== 'info' ? h('div', {
          role: message.kind === 'bad' ? 'alert' : 'status',
          'aria-live': message.kind === 'bad' ? 'assertive' : 'polite',
          style: message.kind === 'bad' ? S.bad : S.ok,
        }, message.text) : null,
        h('div', { style: { ...S.tiny, lineHeight: 1.7, marginTop: 12 } },
          '保存位置：DSH 主目录下的 time-sense-ui.json（本机设置，不含密钥）。设置路由要求已登录的 DSH 会话，本插件不向模型提供修改工具；但拥有本机文件写权限的进程仍可直接改文件，权限边界由 DSH 的文件/命令权限策略决定。模板里的 {…} 是运行时数据占位符；原文文字由你掌控。',
        ),
      )
    }

    function apply(ctx) {
      const slots = ctx.get('slots')
      if (slots === undefined) return
      slots.inject('settings.section', () =>
        slots.register(
          { name: 'settings.section', id: 'time-sense', order: 56, label: () => '时间感知' },
          Section,
        ),
      )
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
