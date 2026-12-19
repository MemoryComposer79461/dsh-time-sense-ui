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
    const PRESET_LABELS = { minimal: '极简（推荐）', standard: '标准', full: '完整（原版）', custom: '自定义' }

    const S = {
      wrap: {
        padding: '12px 14px 28px',
        fontSize: 13,
        lineHeight: 1.7,
        color: 'var(--dsw-alias-text-primary, inherit)',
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
      check: { marginTop: 4, accentColor: 'var(--dsw-alias-state-business-primary, #3b82f6)' },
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
        background: primary ? 'var(--dsw-alias-state-business-primary, #3b82f6)' : 'transparent',
        color: primary ? 'var(--dsw-alias-text-on-business-primary, #fff)' : 'inherit',
        cursor: 'pointer',
        fontSize: 12.5,
        opacity: 1,
      }),
      ok: { color: 'var(--dsw-alias-state-business-primary, #2f9e6e)', fontSize: 12.5, fontWeight: 600 },
      bad: { color: 'var(--dsw-alias-state-danger-primary, #c0392b)', fontSize: 12.5, fontWeight: 600 },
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
          placeholder: placeholder || '', disabled: !!disabled,
          onChange: (event) => onChange(event.target.value),
        }),
        hint ? h('div', { style: S.tiny }, hint) : null,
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

      const accept = (body) => {
        setSaved(body.settings)
        setDraft(body.settings)
        setPresets(body.presets || {})
        setEffectiveZone(body.effectiveZone || '')
        setPersisted(!!body.persisted)
        setError('')
      }

      const load = () => {
        setLoading(true)
        setMessage(null)
        fetch(API, { cache: 'no-store' })
          .then(async (response) => {
            let body = null
            try { body = await response.json() } catch (parseError) {}
            if (!response.ok || !body || !body.ok) {
              throw new Error((body && body.error) || (response.status === 401 ? '需要已登录的 DSH 设置页访问' : `读取设置失败（HTTP ${response.status}）`))
            }
            accept(body)
          })
          .catch((reason) => setError(String((reason && reason.message) || reason)))
          .finally(() => setLoading(false))
      }

      useEffect(() => { load() }, [])

      const update = (key, value, content = false) => {
        setDraft((old) => ({ ...old, [key]: value, ...(content ? { preset: 'custom' } : {}) }))
        setMessage(null)
      }

      const choosePreset = (name) => {
        if (!draft || saving) return
        if (name === 'custom') {
          setDraft((old) => ({ ...old, preset: 'custom' }))
          setMessage({ kind: 'info', text: '自定义：可以继续手动修改下面的内容与阈值。' })
          return
        }
        const preset = presets[name]
        if (!preset) return
        setDraft((old) => ({ ...old, ...preset, preset: name }))
        setMessage({ kind: 'info', text: `已填入「${PRESET_LABELS[name]}」预设，尚未保存。` })
      }

      const save = async () => {
        if (!draft || saving) return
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
        h('button', { style: S.btn(false), onClick: load }, '重试'),
      )
      if (!draft) return null

      const disabled = saving || draft.enabled === false
      const previewZone = (() => {
        try { return new Intl.DateTimeFormat('en-US', draft.timeZone ? { timeZone: draft.timeZone } : undefined).resolvedOptions().timeZone } catch (zoneError) { return effectiveZone || '（无效时区）' }
      })()
      const refreshSeconds = Math.round(Number(draft.refreshIntervalMs || 0) / 1000 * 1000) / 1000

      return h('div', { style: S.wrap },
        h('div', { style: S.hero },
          h('h2', { style: S.title }, '时间感知'),
          h('p', { style: S.desc }, '控制每轮模型请求里注入的时钟上下文：保留哪些行、每行怎么写、用哪个时区、多久重新采样。只影响模型看到的运行时文本，不会修改聊天记录或把设置页内容发到会话里。'),
          h('div', { style: S.status }, `当前生效：${saved.enabled ? '已启用' : '已停用'} · ${PRESET_LABELS[saved.preset] || saved.preset} · 时间精度 ${saved.timePrecision === 'minute' ? '分钟' : '秒'} · 时区 ${effectiveZone} · 刷新间隔 ${saved.refreshIntervalMs / 1000} 秒 · ${persisted ? '已保存到本机设置' : '尚未保存，正在使用插件默认值'}`),
        ),
        h('div', { style: S.card },
          h('div', { style: S.h }, '预设模式'),
          h('div', { style: S.dim }, '默认是「极简」：平时只显示一行当前时间（分钟精度）；只有距离上一条用户消息之前已闲置达到阈值时，才追加一行提示。「完整（原版）」逐字保留 1.0.0 的英文四行与秒级精度。'),
          h('div', { style: S.row }, ['minimal', 'standard', 'full', 'custom'].map((name) =>
            h('button', {
              key: name, style: S.btn(draft.preset === name), disabled: saving,
              onClick: () => choosePreset(name),
            }, PRESET_LABELS[name]),
          )),
          h('div', { style: S.tiny }, `当前草稿：${PRESET_LABELS[draft.preset] || draft.preset}。手动改开关、模板、精度或阈值会自动切换到「自定义」；可在保存前改回预设。`),
        ),
        h('div', { style: S.card },
          h('div', { style: S.h }, '总开关'),
          h(Check, { checked: draft.enabled, onChange: (value) => update('enabled', value), label: '启用时间感知注入', hint: '关闭后不再向模型注入任何时间上下文；保存后对后续请求生效。' }),
        ),
        h('div', { style: S.card },
          h('div', { style: S.h }, '每一轮注入哪些内容'),
          h('div', { style: S.dim }, '下面每一项独立控制；模板留空或关掉对应开关就不输出该行。'),
          h('div', { style: { marginTop: 6 } },
            h(Check, { checked: draft.showHeader, onChange: (value) => update('showHeader', value, true), label: '① 首行：采样时间、时区与 UTC 偏移', disabled }),
            h(TextArea, { label: '首行模板', value: draft.headerTemplate, onChange: (value) => update('headerTemplate', value, true), rows: 2, disabled }),
            h(Check, { checked: draft.showConversationAge, onChange: (value) => update('showConversationAge', value, true), label: '② 对话年龄（从首条用户消息或会话创建算起）', disabled }),
            h(TextArea, { label: '对话年龄模板', value: draft.conversationAgeTemplate, onChange: (value) => update('conversationAgeTemplate', value, true), rows: 2, disabled }),
            h(Check, { checked: draft.showLatestUser, onChange: (value) => update('showLatestUser', value, true), label: '③ 最近一条用户消息的时间，以及采样时已过去多久', disabled }),
            h(TextArea, { label: '最近用户消息模板', value: draft.latestUserTemplate, onChange: (value) => update('latestUserTemplate', value, true), rows: 2, disabled }),
            h(Check, { checked: draft.showIdleBefore, onChange: (value) => update('showIdleBefore', value, true), label: '④ 在最近用户消息之前，会话闲置了多久', hint: '只有存在“上一条用户消息之前”的活动记录，并且闲置时长达到下面的阈值时才输出。', disabled }),
            h(TextArea, { label: '闲置时间模板', value: draft.idleBeforeTemplate, onChange: (value) => update('idleBeforeTemplate', value, true), rows: 2, disabled }),
            h('label', { style: S.label }, '闲置提示阈值（分钟）'),
            h('input', {
              style: { ...S.input, maxWidth: 220 }, type: 'number', min: 0, max: 525600, step: 1,
              value: draft.idleThresholdMinutes, disabled,
              onChange: (event) => update('idleThresholdMinutes', Math.max(0, Math.min(525600, Math.round(Number(event.target.value) || 0))), true),
            }),
            h('div', { style: S.tiny }, '0 = 总是提示（完整原版）；极简默认 30 分钟，标准默认 15 分钟。阈值只决定是否输出这一行，不改变已有的时长数值。'),
            h(TextArea, { label: '附加说明（可选）', hint: '每次启用注入时追加在末尾；可以写字，也可以引用占位符。', value: draft.customNote, onChange: (value) => update('customNote', value, true), rows: 3, disabled, placeholder: '例：现在是 {clock}，请据此时刻调整问候语。' }),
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
                onChange: (event) => update('timeZone', event.target.value),
              }),
              h('datalist', { id: 'time-sense-zones' }, ['Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Tokyo', 'UTC', 'Europe/London', 'America/New_York'].map((z) => h('option', { key: z, value: z }))),
              h('div', { style: S.tiny }, `将使用：${previewZone}（UTC 偏移随夏令时自动计算）`),
            ),
            h('div', null,
              h('label', { style: S.label }, '最短重新采样间隔（秒）'),
              h('input', {
                style: S.input, type: 'number', min: 0, max: 86400, step: 1, value: refreshSeconds, disabled,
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
          h('button', { style: S.btn(true), onClick: save, disabled: saving || !draft }, saving ? '保存中…' : '保存设置'),
          h('button', { style: S.btn(false), onClick: load, disabled: saving }, '重新载入'),
        ),
        message ? h('div', { style: message.kind === 'bad' ? S.bad : message.kind === 'ok' ? S.ok : S.dim }, message.text) : null,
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
