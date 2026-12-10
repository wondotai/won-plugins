import type { SessionStartInput } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import {
  driveGoalStanding,
  formatDateRange,
  goalPrompt,
  periodValueText,
  readSales,
  shopifyPeriodMetrics,
  readProviderLogos,
  sourceLogoFile,
  sparklinePoints,
  ytdDateBounds,
} from './logic/panel'
import { driveTeamForRepository, normalizeRemoteUrl } from './logic/repoMatch'
import { sha256Hex } from './logic/usage'

const SESSION: SessionStartInput = {
  surface: 'desktop',
  isInteractive: true,
  cwd: '/Users/dev/acme-store',
}

const PANE = {
  plugin: 'won-drive',
  component: 'Pane',
  requestId: 'won-drive',
  props: {
    title: 'Won Drive',
    isFocused: false,
    bodyColumns: 48,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const ABOVE_PROMPT = {
  plugin: 'won-drive',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    bodyColumns: 80,
    maxRows: 4,
    scroll: { offset: 0, bodyRows: 4 },
    view: {},
  },
} as const

const text = (value: unknown) => ({
  value: { content: [{ type: 'text', text: JSON.stringify(value) }], isError: false },
})

const VALID_AUTH_JSON = JSON.stringify({
  version: 2,
  wide: {
    accessToken: 'tok-live-123',
    refreshToken: 'ref-123',
    expiresAt: Date.now() + 60 * 60_000,
  },
  teams: {},
})

async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve()
  }
}

test('store measures run YTD, QTD and MTD through the last complete day, each against the same days a year before', () => {
  const days = (year: number, to: string, net: number) => {
    const out: { day: string; net_sales: number; orders: number; quantity_ordered: number }[] = []
    for (let t = Date.UTC(year, 0, 1); ; t += 86_400_000) {
      const day = new Date(t).toISOString().slice(0, 10)
      if (day > to) break
      out.push({ day, net_sales: net, orders: 10, quantity_ordered: 20 })
    }
    return { source: 'Shopify', rows: out }
  }
  // Today is Dec 9, 2026: this year runs through Dec 8 (Dec 9 is part of a day), last year through Dec 8, 2025.
  const sales = readSales(
    days(2026, '2026-12-09', 110),
    'USD',
    days(2025, '2025-12-31', 100),
    { rows: [{ day: '2026-12-01', sessions: 1000, conversion_rate: 0.03 }] },
    { rows: [{ day: '2025-12-01', sessions: 800, conversion_rate: 2.5 }] },
  )!
  const { asOf, rows } = shopifyPeriodMetrics(sales, '2026-12-09')
  expect(asOf).toBe('2026-12-08')
  const net = rows.find(row => row.label === 'Net Sales')!
  const row = (label: string) => rows.find(r => r.label === label)!
  const near = (value: number | null) => (value === null ? null : Math.round(value * 1000) / 1000)
  // 342 days × $110 YTD, Oct 1–Dec 8 is 69 days, Dec 1–8 is 8 days; each +10% on last year's same days.
  expect(net.ytd).toBe('$37,620')
  expect(net.qtd).toBe('$7,590')
  expect(net.mtd).toBe('$880')
  expect([net.ytdChange, net.qtdChange, net.mtdChange].map(near)).toEqual([0.1, 0.1, 0.1])
  expect(near(row('Orders').mtdChange)).toBe(0)
  expect(row('Units').mtd).toBe('160')
  expect(near(row('Sessions').mtdChange)).toBe(0.25)
  // A rate given in percent (2.5) is read as a fraction like one given as a fraction (0.03).
  expect(row('Conversion Rate').mtd).toBe('3.00%')
  expect(near(row('Conversion Rate').mtdChange)).toBe(0.2)
  expect(ytdDateBounds('2026-12-09')).toEqual({
    currentFrom: '2026-01-01',
    currentTo: '2026-12-09',
    priorFrom: '2025-01-01',
    priorTo: '2025-12-09',
  })
  // Early January still reads 35 days, so the 30-day pulse keeps its window.
  expect(ytdDateBounds('2026-01-03').currentFrom).toBe('2025-11-29')
})

test('Scorecard counts stay exact through five digits and use whole K or one decimal M above that', () => {
  const { rows } = shopifyPeriodMetrics({
    source: 'Shopify',
    currency: 'USD',
    days: [{ day: '2026-12-08', netSales: 35_000, orders: 99_999, units: 347_219 }],
    sessions: [{ day: '2026-12-08', sessions: 1_287_028, conversionRate: null }],
  }, '2026-12-09')
  expect(rows.find(row => row.label === 'Orders')?.ytd).toBe('99,999')
  expect(rows.find(row => row.label === 'Units')?.ytd).toBe('347K')
  expect(rows.find(row => row.label === 'Sessions')?.ytd).toBe('1.3M')
  expect(periodValueText('142,863')).toBe('143K')
  expect(periodValueText('100,000')).toBe('100K')
  expect(periodValueText('4.1×')).toBe('4.1×')
  expect(periodValueText('12.5%')).toBe('12.5%')
  expect(periodValueText(null)).toBe('-')
})

test('pure logic: remote URL normalization, repo precedence, SHA-256, and goalPrompt', () => {
  expect(normalizeRemoteUrl('git@github.com:Wondotai/Won-HQ.git')).toBe('github.com/wondotai/won-hq')
  expect(normalizeRemoteUrl('https://github.com/wondotai/won-hq.git')).toBe(
    'github.com/wondotai/won-hq',
  )
  expect(normalizeRemoteUrl('ssh://git@github.com/wondotai/won-hq')).toBe(
    'github.com/wondotai/won-hq',
  )
  expect(normalizeRemoteUrl('')).toBeNull()

  const teams = [
    { name: 'Won', repositories: ['github.com/wondotai'] },
    { name: 'Acme Roasters', repositories: ['github.com/wondotai/acme-store'] },
  ]
  // Exact repo beats owner wildcard.
  expect(driveTeamForRepository('github.com/wondotai/acme-store', teams)).toBe('Acme Roasters')
  expect(driveTeamForRepository('github.com/wondotai/won-hq', teams)).toBe('Won')
  expect(driveTeamForRepository('github.com/personal/side-project', teams)).toBeNull()

  // Standard NIST SHA-256 vector for "abc".
  expect(sha256Hex('abc')).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  )

  expect(driveGoalStanding('In Progress')).toBe('active')
  expect(driveGoalStanding('Blocked')).toBe('paused')
  expect(driveGoalStanding('Planned')).toBe('planned')
  expect(driveGoalStanding('Shipped')).toBe('done')

  expect(sparklinePoints([10, 20, 30], 100, 24)).toBe('0.0,22.0 50.0,12.0 100.0,2.0')
  expect(formatDateRange([{ day: '2026-12-01' }, { day: '2026-12-07' }])).toBe('Dec 1–7')
  expect(formatDateRange([{ day: '2026-11-28' }, { day: '2026-12-07' }])).toBe('Nov 28 – Dec 7')
  expect(formatDateRange([{ day: '2026-12-01' }])).toBe('Dec 1')

  const prompt = goalPrompt(
    'Acme',
    {
      id: 'g1',
      name: 'Checkout Speed',
      state: 'In Progress',
      owner: 'Taylor',
      target: '2026-12-15',
      status: 'Cutting bundle size',
      outcome: 'Sub-1s LCP',
      link: 'https://drive.won.ai/g1',
    },
    [{ id: 'a1', date: '2026-12-01', kind: 'Decision', text: 'Use edge cache', goal: 'g1' }],
  )
  expect(prompt).toContain('Acme goal: Checkout Speed (In Progress)')
  expect(prompt).toContain('Outcome: Sub-1s LCP')
  expect(prompt).toContain('- 2026-12-01: Use edge cache')
})

test('full Build 28 panel parity across terminal and desktop surfaces (MCP-only mode)', async ($, on) => {
  const filled: string[] = []
  const stored: Record<string, unknown> = {}

  on('ui.status', () => ({ value: undefined }))
  on('session.info', () => ({ value: { transcriptPath: '', isHosted: true } }))
  on('session.repo', () => ({ value: null }))
  on('tool.list', () => ({ value: [] }))
  on('mcp.connect', (_, e) => ({ value: { isConnected: true, server: e.server } }))
  on('store.get', (_, e) => ({ value: stored[e.key] }))
  on('store.set', (_, e) => {
    stored[e.key] = e.value
    return { value: undefined }
  })
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })

  on('mcp.call', (_, e) => {
    if (e.tool === 'list_teams') return text({ teams: ['Acme', 'Globex'] })
    if (e.tool === 'list_sources') {
      return text({
        sources: ['Shopify', 'Klaviyo', 'Meta Ads', 'GA4', 'BigQuery', 'Okendo', 'Recharge'],
      })
    }
    if (e.tool === 'list_projects') {
      return text({
        team: e.args?.team,
        projects: [
          { project: 'scorecard', title: 'Scorecard', sections: ['data'] },
          { project: 'plan', title: 'Plan', folder: 'Other', sections: ['markdown'] },
        ],
      })
    }
    if (e.tool === 'read_project_records') {
      const col = e.args?.collection
      if (col === 'goals') {
        return text({
          records: [
            { id: 'g-done', data: { name: 'Old Launch', state: 'Shipped' } },
            { id: 'g-planned', data: { name: 'Q1 Retention', state: 'Planned', owner: 'Meghan' } },
            {
              id: 'g-active',
              data: {
                name: 'Holiday Checkout',
                state: 'In Progress',
                owner: 'Taylor',
                target: '2026-12-15',
                status: 'QA in staging',
                outcome: '+12% CVR',
                link: 'https://drive.won.ai/w/globex/goals/g-active',
              },
            },
          ],
        })
      }
      return text({
        records: [
          {
            id: 'd1',
            data: {
              date: '2026-12-01',
              kind: 'Decision',
              text: 'Ship express pay first',
              goal: { id: 'g-active' },
            },
          },
          { id: 'd2', data: { date: '2026-11-28', kind: 'Decision', text: 'Keep free shipping at $50' } },
          { id: 'd3', data: { date: '2026-11-25', kind: 'Decision', text: 'Pause TikTok spend' } },
          { id: 'd4', data: { date: '2026-11-20', kind: 'Decision', text: 'Move email to Klaviyo' } },
          {
            id: 's1',
            data: { date: '2026-11-30', kind: 'Shipped', text: 'Cart drawer v2', goal: { id: 'g-active' } },
          },
        ],
      })
    }
    if (e.tool === 'read_source') {
      if (e.args?.read === 'graphql_query') {
        return text({ data: { data: { shop: { currencyCode: 'USD' } } } })
      }
      return text({
        source: 'Shopify',
        rows: [
          { day: '2026-11-01', net_sales: 10000, orders: 120 },
          { day: '2026-11-02', net_sales: 14500, orders: 165 },
          { day: '2026-11-03', net_sales: 12000, orders: 140 },
          { day: '2026-11-04', net_sales: 18500, orders: 210 },
        ],
      })
    }
    return text({ team: e.args?.team, link: 'https://drive.won.ai/ask?team=Globex' })
  })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'refresh' })

    // Multi-team accounts get a compact team switcher; single-team clients never see one.
    expect(await ui.find({ type: 'Select', key: 'team-select' }), `${surface}: multi-team switcher`).toBeDefined()

    // Sales MTD: 10000 + 14500 + 12000 + 18500 = $55,000, orders = 635, exact date range Nov 1–4
    expect(await ui.find({ type: 'Text', text: /^\$55,000$/ }), `${surface}: net sales`).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^635$/ }), `${surface}: orders`).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Through Nov 4$/ }), `${surface}: through`).toBeDefined()

    // Desktop gets <Svg> hero + area sparkline; terminal gets Unicode block sparkline.
    if (surface === 'desktop') {
      expect(await ui.find({ type: 'Svg' }), 'desktop: svg hero/sparkline').toBeDefined()
    } else {
      expect(await ui.find({ type: 'Text', text: /[▁▂▃▄▅▆▇█]{3,}/ }), 'terminal: text sparkline').toBeDefined()
    }

    // Goals & Decisions live on their own Work tab (not on Data).
    expect(await ui.find({ key: 'goal:g-active' }), `${surface}: goal hidden on data`).toBeUndefined()
    await ui.press({ key: 'tab:work' })
    expect(await ui.find({ type: 'Text', text: /^\$55,000$/ }), `${surface}: sales hidden on work`).toBeUndefined()

    // Done goal filtered out; open goals rendered and expandable with "Add to thread".
    expect(await ui.find({ key: 'goal:g-done' }), `${surface}: done goal hidden`).toBeUndefined()
    expect(await ui.find({ key: 'goal:g-active' }), `${surface}: active goal visible`).toBeDefined()
    await ui.press({ key: 'goal:g-active' })
    expect(await ui.find({ key: 'add-goal:g-active' }), `${surface}: add-goal button`).toBeDefined()
    await ui.press({ key: 'add-goal:g-active' })
    expect(filled.at(-1)).toContain('Acme goal: Holiday Checkout (In Progress)')
    expect(filled.at(-1)).toContain('- 2026-12-01: Ship express pay first')

    // Decisions show 3 by default, then all 4 on toggle.
    expect(await ui.find({ type: 'Text', text: /Move email to Klaviyo/ }), `${surface}: 4th decision hidden`).toBeUndefined()
    await ui.press({ key: 'decisions-toggle' })
    expect(await ui.find({ type: 'Text', text: /Move email to Klaviyo/ }), `${surface}: 4th decision shown`).toBeDefined()

    // The switcher draws one part of the pane at a time.
    expect(await ui.find({ type: 'Text', text: /Recharge/ }), `${surface}: sources closed`).toBeUndefined()
    await ui.press({ key: 'tab:sources' })
    expect(await ui.find({ key: 'goal:g-active' }), `${surface}: one part at a time`).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /Recharge/ }), `${surface}: 7th source shown`).toBeDefined()

    // Projects: click to insert prompt.
    await ui.press({ key: 'tab:projects' })
    await ui.press({ key: 'project:plan' })
    await ui.press({ key: 'tab:data' })
    expect(filled.at(-1)).toBe(
      'In Won Drive, read the Project "Plan" (plan) of the team "Acme". ',
    )

    // No Ask the Agent input in the side panel (actions stay in Claude's composer).
    expect(await ui.find({ type: 'Input' }), `${surface}: no input box`).toBeUndefined()

    await ui.unmount()
  }
})

test('Desktop widget and AbovePrompt bar render cleanly', async ($, on) => {
  let currentPanes: { id: string; title: string; isShown: boolean; isFocused: boolean; isPlaced: boolean }[] = []
  on('ui.panes', () => ({ value: currentPanes }))
  on('ui.status', () => ({ value: undefined }))
  on('session.info', () => ({ value: { transcriptPath: '', isHosted: true } }))
  on('session.repo', () => ({ value: null }))
  on('tool.list', () => ({ value: [] }))
  on('mcp.connect', (_, e) => ({ value: { isConnected: true, server: e.server } }))
  on('store.get', () => ({ value: undefined }))
  on('mcp.call', (_, e) => {
    if (e.tool === 'list_teams') return text({ teams: ['Acme'] })
    if (e.tool === 'list_sources') return text({ sources: ['Shopify'] })
    if (e.tool === 'read_project_records' && e.args?.collection === 'goals') {
      return text({ records: [{ id: 'g1', data: { name: 'Grow AOV', state: 'In Progress' } }] })
    }
    if (e.tool === 'read_source' && e.args?.read === 'graphql_query') {
      return text({ data: { data: { shop: { currencyCode: 'USD' } } } })
    }
    if (e.tool === 'read_source') {
      return text({ source: 'Shopify', rows: [{ day: '2026-11-01', net_sales: 25000, orders: 200 }] })
    }
    return text({ projects: [], records: [] })
  })

  // Load via widget mount.
  const widget = await $.ui.mount({
    ...PANE,
    surface: 'desktop',
    props: { ...PANE.props, placement: 'widget' },
  })
  await widget.press({ key: 'refresh' })
  expect(await widget.find({ type: 'Text', text: /^\$25,000$/ })).toBeDefined()
  expect(await widget.find({ type: 'Text', text: /200 orders · Nov 1/ })).toBeDefined()
  expect(await widget.find({ type: 'Text', text: /1 open goal/ })).toBeDefined()
  await widget.unmount()

  // With pane closed, AbovePrompt renders summary bar with Open button.
  currentPanes = []
  const bar = await $.ui.mount({ ...ABOVE_PROMPT, surface: 'terminal' })
  expect(await bar.find({ type: 'Text', text: /^Acme$/ })).toBeDefined()
  expect(await bar.find({ key: 'bar-open' })).toBeDefined()
  await bar.unmount()

  // Hides AbovePrompt when Desktop already shows the pane.
  currentPanes = [{ id: 'won-drive', title: 'Won Drive', isShown: true, isFocused: false, isPlaced: true }]
  const hiddenBar = await $.ui.mount({ ...ABOVE_PROMPT, surface: 'desktop' })
  expect(await hiddenBar.find({ key: 'bar-open' })).toBeUndefined()
  await hiddenBar.unmount()

  // Yields when a survey is active.
  currentPanes = []
  const surveyBar = await $.ui.mount({
    ...ABOVE_PROMPT,
    surface: 'terminal',
    props: { ...ABOVE_PROMPT.props, hasSurvey: true },
  })
  expect(await surveyBar.find({ key: 'bar-open' })).toBeUndefined()
  await surveyBar.unmount()
})

test('ADR 0119 repo auto-link + ADR 0121 card + ADR 0115/0117 staff usage reporting', async ($, on) => {
  const postedUsage: Record<string, unknown>[] = []
  let openedPane = false

  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('ui.status', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.info', () => ({
    value: { transcriptPath: '/Users/dev/.claude/projects/abc/transcript.jsonl', isHosted: false },
  }))
  on('session.repo', () => ({
    value: {
      root: '/Users/dev/acme-store',
      remote: 'git@github.com:wondotai/acme-store.git',
      internal: false,
      name: null,
    },
  }))
  on('session.id', () => ({ value: 'sess-42' }))
  on('session.messages', () => ({
    value: [{ role: 'user', text: 'Fix checkout shipping threshold', toolUses: [] }],
  }))
  on('fs.read', (_, e) => {
    if (e.path === '/Users/dev/.t3/won-drive-auth.json') return { value: VALID_AUTH_JSON }
    return { deny: 'ENOENT' }
  })
  on('http.fetch', (_, e) => {
    if (e.url === 'https://drive.won.ai/api/connected-apps/teams') {
      return {
        value: {
          status: 200,
          ok: true,
          headers: {},
          text: JSON.stringify({
            teams: [
              { name: 'Won', repositories: ['github.com/wondotai'] },
              { name: 'Acme Roasters', repositories: ['github.com/wondotai/acme-store'] },
            ],
          }),
        },
      }
    }
    if (e.url.startsWith('https://drive.won.ai/api/connected-apps/teams/card?team=')) {
      return {
        value: {
          status: 200,
          ok: true,
          headers: {},
          text: JSON.stringify({
            team: {
              name: 'Acme Roasters',
              website: 'https://example.com',
              accent: { light: '#111111', night: '#f59e0b' },
              agent: { name: 'Ava', avatar: null, portrait: null },
              sources: ['Shopify', 'Klaviyo'],
              work: { threads: 14, turns: 88, tokens: 420000, partial: false },
            },
          }),
        },
      }
    }
    if (e.url === 'https://drive.won.ai/api/connected-apps/usage') {
      const rawBody = typeof e.init?.body === 'string' ? e.init.body : '{}'
      postedUsage.push(JSON.parse(rawBody))
      return { value: { status: 200, ok: true, headers: {}, text: '{"recorded":true}' } }
    }
    return { value: { status: 404, ok: false, headers: {}, text: '' } }
  })
  on('tool.list', () => ({ value: [] }))
  on('mcp.connect', (_, e) => ({ value: { isConnected: true, server: e.server } }))
  on('mcp.call', () => text({ projects: [], records: [], rows: [] }))
  on('store.get', () => ({ value: undefined }))
  on('ui.open', () => {
    openedPane = true
    return { value: { isPlaced: true } }
  })

  // Trigger session.start → background repo auto-link + card load + pane auto-open.
  await $.session.start(SESSION)
  await clock.advance(50)
  await flushMicrotasks()

  expect(openedPane).toBe(true)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Svg' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^14$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^420K$/ })).toBeDefined()
  await ui.unmount()

  // Trigger main-loop turn.complete → posts hashed usage payload to Drive.
  await $.turn.complete({
    reason: 'answer',
    answer: 'Fixed it.',
    durationMs: 1200,
    isAborted: false,
    turnId: 'turn-1',
    usage: {
      model: 'claude-sonnet-4-6',
      input_tokens: 1500,
      output_tokens: 400,
      cache_read_input_tokens: 8000,
      cache_creation_input_tokens: 200,
    },
  })
  await clock.advance(50)
  await flushMicrotasks()

  expect(postedUsage.length).toBe(1)
  expect(postedUsage[0]?.team).toBe('Acme Roasters')
  expect(postedUsage[0]?.provider).toBe('claude')
  expect(postedUsage[0]?.model).toBe('claude-sonnet-4-6')
  expect(postedUsage[0]?.inputTokens).toBe(1500)
  expect(postedUsage[0]?.outputTokens).toBe(400)
  expect((postedUsage[0]?.work as { title?: string })?.title).toBe(
    'Fix checkout shipping threshold',
  )
  expect((postedUsage[0]?.work as { repository?: string })?.repository).toBe(
    'github.com/wondotai/acme-store',
  )
})

test('unlisted personal repository stays silent on session.start', async ($, on) => {
  let openedPane = false
  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('ui.status', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.info', () => ({
    value: { transcriptPath: '/Users/dev/.claude/projects/abc/transcript.jsonl', isHosted: false },
  }))
  on('session.repo', () => ({
    value: {
      root: '/Users/dev/notes',
      remote: 'git@github.com:example/personal.git',
      internal: false,
      name: null,
    },
  }))
  on('fs.read', () => ({ value: VALID_AUTH_JSON }))
  on('http.fetch', () => ({
    value: {
      status: 200,
      ok: true,
      headers: {},
      text: JSON.stringify({
        teams: [{ name: 'Won', repositories: ['github.com/wondotai'] }],
      }),
    },
  }))
  on('ui.open', () => {
    openedPane = true
    return { value: { isPlaced: true } }
  })

  await $.session.start(SESSION)
  await clock.advance(50)
  await flushMicrotasks()

  expect(openedPane).toBe(false)
  const bar = await $.ui.mount({ ...ABOVE_PROMPT, surface: 'terminal' })
  expect(await bar.find({ key: 'bar-open' })).toBeUndefined()
  await bar.unmount()
})

test('fail-closed team lock refuses cross-team calls and fills omitted team', async ($, on) => {
  const reached: Record<string, unknown>[] = []
  on('ui.status', () => ({ value: undefined }))
  on('session.info', () => ({ value: { transcriptPath: '', isHosted: true } }))
  on('session.repo', () => ({ value: null }))
  on('tool.list', () => ({ value: [] }))
  on('mcp.connect', () => ({ value: { isConnected: true, server: 'won-drive' } }))
  on('mcp.call', (_, e) =>
    text(e.tool === 'list_teams' ? { teams: ['Acme', 'Globex'] } : { projects: [], records: [] }),
  )
  on('store.get', () => ({ value: 'Acme' }))
  on('store.set', () => ({ value: undefined }))
  on('tool.call', (_, e) => {
    reached.push(e)
    return { result: {} }
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })

  const drive = (tool: string, args: Record<string, unknown> = {}) =>
    $.tool.call({ tool: `mcp__won-drive__${tool}`, ...args })

  expect((await drive('read_project', { team: 'Globex', project: 'plan' })).deny).toMatch(
    /locked to the team "Acme"/,
  )
  expect((await drive('list_teams')).deny).toMatch(/locked to the team "Acme"/)
  expect((await drive('read_project', { team: 'Acme', project: 'plan' })).deny).toBeUndefined()
  expect((await drive('list_projects')).deny).toBeUndefined()
  expect(reached.map(e => e.team)).toEqual(['Acme', 'Acme'])
  // The tools that save a page name their team as a read does: the lock fills it and refuses another.
  for (const saveTool of ['draft_project', 'project_format', 'read_project_source', 'save_project']) {
    const before = reached.length
    expect((await drive(saveTool, { title: 'Test' })).deny).toBeUndefined()
    expect(reached[before]).toMatchObject({ team: 'Acme' })
    expect((await drive(saveTool, { team: 'Globex', title: 'Test' })).deny).toMatch(
      /locked to the team "Acme"/,
    )
  }
  // A record is added on a connection signed in for one team: the tool declares no `team` and gets none.
  const beforeRecord = reached.length
  expect((await drive('append_project_record', { project: 'log' })).deny).toBeUndefined()
  expect(reached[beforeRecord]).not.toHaveProperty('team')
  // Non-Drive tools pass untouched.
  expect((await $.tool.call({ tool: 'mcp__other__read_project', team: 'Globex' })).deny).toBeUndefined()

  // Switching teams updates the active lock scope cleanly (no lock icon clutter in the UI).
  expect(await ui.find({ key: 'lock' })).toBeUndefined()
  await ui.select({ key: 'team-select', value: 'Globex' })
  expect((await ui.find({ key: 'team-select' }))?.props.value).toBe('Globex')
  expect((await drive('read_project', { team: 'Globex', project: 'plan' })).deny).toBeUndefined()
  expect((await drive('read_project', { team: 'Acme', project: 'plan' })).deny).toMatch(
    /locked to the team "Globex"/,
  )
  await ui.unmount()
})

test('single-team MCP user auto-opens the Won Drive panel on session.start without /drive', async ($, on) => {
  let openedPane = false
  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.info', () => ({ value: { transcriptPath: '', isHosted: true } }))
  on('session.repo', () => ({ value: null }))
  on('tool.list', () => ({ value: [] }))
  on('mcp.connect', () => ({ value: { isConnected: true, server: 'won-drive' } }))
  on('mcp.call', (_, e) => {
    if (e.tool === 'list_teams') return text({ teams: ['Acme'] })
    if (e.tool === 'list_projects')
      return text({ projects: [{ project: 'roadmap', title: 'Roadmap', sections: ['records'] }] })
    if (e.tool === 'list_sources') return text({ sources: [{ name: 'Shopify' }] })
    return text({ records: [], rows: [] })
  })
  on('store.get', () => ({ value: undefined }))
  on('ui.open', () => {
    openedPane = true
    return { value: { isPlaced: true } }
  })

  await $.session.start(SESSION)
  await clock.advance(50)
  await flushMicrotasks()

  expect(openedPane).toBe(true)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Svg' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Roadmap/ })).toBeDefined()
  await ui.unmount()
})

test('a connection that waits on sign-in opens the panel with the step, and /drive-build submits nothing', async ($, on) => {
  let openedPane = false
  const submitted: string[] = []
  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.info', () => ({ value: { transcriptPath: '', isHosted: true } }))
  on('session.repo', () => ({ value: null }))
  on('tool.list', () => ({ value: [] }))
  on('mcp.connect', (_, e) => ({
    value:
      e.server === 'won-drive'
        ? { isConnected: false, reason: 'auth', message: 'won-drive needs sign-in.' }
        : { isConnected: false, reason: 'unlisted', message: `${e.server} is not listed.` },
  }))
  on('store.get', () => ({ value: undefined }))
  on('ui.open', () => {
    openedPane = true
    return { value: { isPlaced: true } }
  })
  on('prompt.submit', (_, e) => {
    submitted.push(e.text)
    return { text: e.text }
  })

  await $.session.start(SESSION)
  await clock.advance(50)
  await flushMicrotasks()

  expect(openedPane).toBe(true)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Sign in to Won Drive/ })).toBeDefined()
  await ui.unmount()

  const result = await $.command.run({
    command: 'drive-build',
    args: 'Klaviyo campaign calendar',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 120 },
  })
  await clock.advance(10)
  await flushMicrotasks()
  expect(result.text).toMatch(/^Sign in to Won Drive/)
  expect(submitted).toEqual([])
})

test('the panel loads by itself once the person has signed in', async ($, on) => {
  let signedIn = false
  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.info', () => ({ value: { transcriptPath: '', isHosted: true } }))
  on('session.repo', () => ({ value: null }))
  on('tool.list', () => ({ value: [] }))
  on('mcp.connect', (_, e) => ({
    value:
      e.server !== 'won-drive'
        ? { isConnected: false, reason: 'unlisted', message: `${e.server} is not listed.` }
        : signedIn
          ? { isConnected: true, server: 'plugin:won-drive:won-drive' }
          : { isConnected: false, reason: 'auth', message: 'won-drive needs sign-in.' },
  }))
  on('mcp.call', (_, e) =>
    e.tool === 'list_teams' ? text({ teams: ['Acme'] }) : text({ projects: [], records: [], rows: [] }),
  )
  on('store.get', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))

  await $.session.start(SESSION)
  await clock.advance(50)
  await flushMicrotasks()
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Sign in to Won Drive/ })).toBeDefined()

  await clock.advance(3000)
  await flushMicrotasks(40)
  expect(await ui.find({ type: 'Text', text: /Sign in to Won Drive/ })).toBeDefined()

  signedIn = true
  await clock.advance(3000)
  await flushMicrotasks(200)
  expect(await ui.find({ type: 'Text', text: /Sign in to Won Drive/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /Acme/ })).toBeDefined()
  await ui.unmount()
})

test('/drive-build command submits a Drive page-building prompt', async ($, on) => {
  const submitted: string[] = []
  const clock = mock.clock(on)
  on('prompt.submit', (_, e) => {
    submitted.push(e.text)
    return { text: e.text }
  })
  const result = await $.command.run({
    command: 'drive-build',
    args: 'Klaviyo campaign calendar',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 120 },
  })
  await clock.advance(10)
  await flushMicrotasks()
  expect(result.text).toBe('Building in Drive: Klaviyo campaign calendar')
  expect(submitted.length).toBe(1)
  expect(submitted[0]).toContain('won-drive:drive-build')
  expect(submitted[0]).toContain('Klaviyo campaign calendar')
})

test('MCP read_team_card loads cover photo, logo, avatar, and renamed Shopify store with no local auth file', async ($, on) => {
  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.info', () => ({ value: { transcriptPath: '', isHosted: true } }))
  on('session.repo', () => ({ value: null }))
  on('tool.list', () => ({ value: [] }))
  on('mcp.connect', () => ({ value: { isConnected: true, server: 'won-drive' } }))
  on('store.get', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.scroll', () => ({}))
  on('mcp.call', (_, e) => {
    if (e.tool === 'list_teams') return text({ teams: ['Acme'] })
    if (e.tool === 'read_team_card') {
      return text({
        team: {
          name: 'Acme',
          website: 'https://example.com',
          accent: { light: '#003e3c', night: '#6bcac5' },
          logo: { alt: 'Acme', image: 'logo1', monochrome: true },
          masthead: { alt: 'Cover', image: 'mast1' },
          agent: { name: 'Ava', avatar: '/agent-portraits/bear.jpg' },
          sources: ['Acme Store', 'Klaviyo'],
        },
        images: {
          mastheadDataUrl: 'data:image/jpeg;base64,AAAA',
          logoDataUrl: 'data:image/png;base64,BBBB',
          logoAspect: 1,
          avatarDataUrl: 'data:image/jpeg;base64,CCCC',
        },
      })
    }
    if (e.tool === 'list_sources') {
      return text({
        sources: [
          { source: 'shopify', name: 'Acme Store', reads: [{ read: 'shopifyql_query' }, { read: 'graphql_query' }] },
        ],
      })
    }
    if (e.tool === 'read_source' && e.args?.read === 'graphql_query') {
      return text({ data: { data: { shop: { currencyCode: 'USD' } } } })
    }
    if (e.tool === 'read_source' && e.args?.read === 'shopifyql_query') {
      return text({
        source: 'Shopify',
        rows: [
          { day: '2026-12-01', net_sales: 40000, orders: 500 },
          { day: '2026-12-07', net_sales: 50000, orders: 600 },
        ],
      })
    }
    return text({ projects: [], records: [] })
  })

  await $.session.start(SESSION)
  await clock.advance(50)
  await flushMicrotasks()

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ key: 'team-select' })).toBeUndefined()
  expect((await ui.findAll({ type: 'Svg' })).length).toBeGreaterThanOrEqual(4)
  expect(await ui.find({ type: 'Link' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^\$90,000$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Through Dec 7$/ })).toBeDefined()
  await ui.unmount()
})

const CHANNEL = (messages: unknown[], more: Record<string, unknown> = {}) => ({
  team: 'Acme',
  state: 'open',
  channel: '#acme-team',
  writes: true,
  sends: true,
  messages,
  ...more,
})

function chatSession(
  on: Parameters<TestBody>[1],
  channel: () => ReturnType<typeof text> | { value: { content: { type: 'text'; text: string }[]; isError: true } },
  calls: { tool: string; args?: Record<string, unknown> }[] = [],
  post: () => ReturnType<typeof text> | ReturnType<typeof refused> = () => text({ team: 'Acme', sent: true }),
  scrolls: unknown[] = [],
  store: Map<string, string> = new Map(),
) {
  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.info', () => ({ value: { transcriptPath: '', isHosted: true } }))
  on('session.repo', () => ({ value: null }))
  on('tool.list', () => ({ value: [] }))
  on('mcp.connect', () => ({ value: { isConnected: true, server: 'won-drive' } }))
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.scroll', (_, e) => {
    scrolls.push(e)
    return {}
  })
  on('mcp.call', (_, e) => {
    calls.push({ tool: e.tool, args: e.args as Record<string, unknown> | undefined })
    if (e.tool === 'list_teams') return text({ teams: ['Acme'] })
    if (e.tool === 'read_team_channel') return channel()
    if (e.tool === 'post_team_channel') return post()
    return text({ projects: [], records: [], rows: [] })
  })
  return clock
}

const refused = (reason: string) => ({
  value: { content: [{ type: 'text' as const, text: reason }], isError: true as const },
})

test("the pane shows the team's channel, reads it again twice a minute, and sends what the person typed", async ($, on) => {
  const calls: { tool: string; args?: Record<string, unknown> }[] = []
  let messages: unknown[] = [
    {
      at: '2026-12-07T10:00:00.000Z',
      author: 'Ana',
      text: 'Morning. Numbers are in.',
      files: ['Plan.pdf'],
      replies: 4,
      thread: [{ at: '2026-12-07T10:05:00.000Z', author: 'Ava', agent: true, text: 'Read them.' }],
    },
  ]
  const clock = chatSession(on, () => text(CHANNEL(messages)), calls)

  await $.session.start(SESSION)
  await clock.advance(50)
  await flushMicrotasks(40)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /^#acme-team$/ })).toBeDefined()
  expect(await ui.find({ type: 'Markdown', text: /^Morning\. Numbers are in\.$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Plan\.pdf$/ })).toBeDefined()
  // A message's replies stay closed until its count is pressed.
  expect(await ui.find({ type: 'Text', text: /^4 replies$/ })).toBeDefined()
  expect(await ui.find({ type: 'Markdown', text: /^Read them\.$/ })).toBeUndefined()
  await ui.press({ key: 'chat-thread:2026-12-07T10:00:00.000Z' })
  await flushMicrotasks(20)
  expect(await ui.find({ type: 'Markdown', text: /^Read them\.$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^3 earlier$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Hide replies$/ })).toBeDefined()
  expect(calls.filter(call => call.tool === 'read_team_channel')).toHaveLength(1)
  expect(calls.find(call => call.tool === 'read_team_channel')?.args).toEqual({ team: 'Acme' })

  // Twice a minute while the pane is open, the channel is read again and what is new is drawn.
  messages = [...messages, { at: '2026-12-07T10:20:00.000Z', author: 'Ben', text: 'On it.' }]
  await clock.advance(30_000)
  await flushMicrotasks(40)
  expect(calls.filter(call => call.tool === 'read_team_channel')).toHaveLength(2)
  expect(await ui.find({ type: 'Markdown', text: /^On it\.$/ })).toBeDefined()
  expect(await ui.find({ type: 'Markdown', text: /^Read them\.$/ })).toBeDefined()

  // What the person typed is sent as they typed it, to the shown team; the field empties and the channel is read again.
  expect(await ui.find({ key: 'chat-input:0' })).toBeDefined()
  await ui.input({ key: 'chat-input:0', text: '  Thanks, looking now  ' })
  await flushMicrotasks(40)
  expect(calls.find(call => call.tool === 'post_team_channel')?.args).toEqual({
    team: 'Acme',
    text: 'Thanks, looking now',
  })
  expect(await ui.find({ key: 'chat-input:0' })).toBeUndefined()
  expect(await ui.find({ key: 'chat-input:1' })).toBeDefined()
  expect(calls.filter(call => call.tool === 'read_team_channel')).toHaveLength(3)

  // An empty field sends nothing.
  await ui.input({ key: 'chat-input:1', text: '   ' })
  await flushMicrotasks(20)
  expect(calls.filter(call => call.tool === 'post_team_channel')).toHaveLength(1)

  // Another part of the pane shown, the channel is not read; shown again, it is read at once.
  await ui.press({ key: 'tab:projects' })
  await flushMicrotasks(20)
  expect(await ui.find({ type: 'Markdown', text: /^On it\.$/ })).toBeUndefined()
  await clock.advance(60_000)
  await flushMicrotasks(40)
  expect(calls.filter(call => call.tool === 'read_team_channel')).toHaveLength(3)
  await ui.press({ key: 'tab:chat' })
  await flushMicrotasks(40)
  expect(calls.filter(call => call.tool === 'read_team_channel')).toHaveLength(4)
  expect(await ui.find({ type: 'Markdown', text: /^On it\.$/ })).toBeDefined()
  await ui.unmount()
})

test("the model's own call to the tool that sends is refused, on every server and with no team loaded", async ($, on) => {
  const reached: unknown[] = []
  on('tool.call', (_, e) => {
    reached.push(e)
    return { result: {} }
  })
  for (const tool of ['mcp__won-drive__post_team_channel', 'mcp__claude_ai_Won_Drive__post_team_channel'] as const) {
    expect((await $.tool.call({ tool, team: 'Acme', text: 'Hello' })).deny).toMatch(
      /sent by the person, from the Won Drive pane/,
    )
  }
  expect(reached).toHaveLength(0)
  expect((await $.tool.call({ tool: 'mcp__other__read_project' })).deny).toBeUndefined()
  expect(reached).toHaveLength(1)
})

test('a message Drive refuses stays in the field with its reason', async ($, on) => {
  const clock = chatSession(on, () => text(CHANNEL([])), [], () =>
    refused('This message holds what reads as a key or a password. Send it without.'),
  )
  await $.session.start(SESSION)
  await clock.advance(50)
  await flushMicrotasks(40)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /^No messages$/ })).toBeDefined()
  await ui.input({ key: 'chat-input:0', text: 'the key is sk-test' })
  await flushMicrotasks(40)
  expect(await ui.find({ type: 'Text', text: /reads as a key or a password/ })).toBeDefined()
  expect(await ui.find({ key: 'chat-input:0' })).toBeDefined()
  await ui.unmount()
})

test('the pane draws a field only where a message can be sent, and says what a person does to read or write', async ($, on) => {
  let answer: () => ReturnType<typeof text> | ReturnType<typeof refused> = () =>
    text(CHANNEL([{ at: '2026-12-07T10:00:00.000Z', author: 'Ana', text: 'Hello' }], { sends: false }))
  const clock = chatSession(on, () => answer())
  await $.session.start(SESSION)
  await clock.advance(50)
  await flushMicrotasks(40)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const refresh = async () => {
    await ui.press({ key: 'refresh' })
    await flushMicrotasks(60)
  }

  // A sign-in that reads several teams reads the channel and has no field.
  expect(await ui.find({ type: 'Markdown', text: /^Hello$/ })).toBeDefined()
  expect(await ui.find({ type: 'Input' })).toBeUndefined()

  // A person who has not connected Slack on Drive is told where to.
  answer = () => text(CHANNEL([], { writes: false }))
  await refresh()
  expect(await ui.find({ type: 'Input' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^Connect your Slack account/ })).toBeDefined()

  // A sign-in made before Drive could read a channel is told to sign in again.
  answer = () =>
    refused("This app's sign-in does not let it read or write in a team's channel. Sign in again from the app, and allow it.")
  await refresh()
  expect(await ui.find({ type: 'Text', text: /sign in to Won Drive again/ })).toBeDefined()
  expect(await ui.find({ type: 'Input' })).toBeUndefined()

  // Slack does not have the person in the channel.
  answer = () => text({ team: 'Acme', state: 'outside' })
  await refresh()
  expect(await ui.find({ type: 'Text', text: /^Slack does not have you in this team's channel/ })).toBeDefined()

  // A team with no channel, and a Drive without the tool, show no section.
  for (const none of [() => text({ team: 'Acme', state: 'none' }), () => refused('Unknown tool: read_team_channel')]) {
    answer = none
    await refresh()
    expect(await ui.find({ key: 'tab:chat' })).toBeUndefined()
  }
  await ui.unmount()
})

test('upgraded chat renders dark-mode contrast, delta cursor polling, lazy thread expand, and multi-team human panel chat auth + send', async ($, on) => {
  const calls: { tool: string; args?: Record<string, unknown> }[] = []
  const stored = new Map<string, string>()
  const httpCalls: { url: string; method?: string; headers?: Record<string, string>; body?: string }[] = []
  let pollCount = 0
  let authPolls = 0

  const clock = chatSession(
    on,
    () => {
      pollCount += 1
      const lastCall = calls.at(-1)?.args
      if (lastCall?.expandAt === '2026-12-06T09:00:00.000Z') {
        return text({
          ...CHANNEL([
            {
              at: '2026-12-06T09:00:00.000Z',
              author: 'Ana',
              text: 'Older thread root',
              replies: 1,
              lastReplyAt: '2026-12-06T09:10:00.000Z',
              thread: [{ at: '2026-12-06T09:10:00.000Z', author: 'Ben', text: 'Lazy loaded reply!' }],
            },
          ], { sends: false }),
          cursor: '9999999999999.digest.proof',
          slackUrl: 'https://slack.com/app_redirect?channel=C12345',
        })
      }
      if (pollCount >= 2) {
        return text({
          ...CHANNEL([
            {
              at: '2026-12-06T09:00:00.000Z',
              author: 'Ana',
              text: 'Older thread root',
              replies: 1,
              lastReplyAt: '2026-12-06T09:10:00.000Z',
            },
            {
              at: '2026-12-07T10:00:00.000Z',
              author: 'Ana',
              text: 'Quarterly update ready',
              edited: true,
              mentionsSelf: true,
              links: [
                { label: 'Q4 deck', href: 'https://docs.example.com/q4' },
                { label: 'bad', href: 'file:///etc/passwd' },
              ],
              replies: 2,
              repliers: ['Kai', 'Ana'],
              lastReplyAt: '2026-12-07T10:05:00.000Z',
              threadUnchanged: true,
            },
          ], { sends: false }),
          cursor: '9999999999999.digest.proof',
          slackUrl: 'https://slack.com/app_redirect?channel=C12345',
          agentWorking: true,
        })
      }
      return text({
        ...CHANNEL([
          {
            at: '2026-12-06T09:00:00.000Z',
            author: 'Ana',
            text: 'Older thread root',
            replies: 1,
            lastReplyAt: '2026-12-06T09:10:00.000Z',
          },
          {
            at: '2026-12-07T10:00:00.000Z',
            author: 'Ana',
            text: 'Quarterly update ready',
            edited: true,
            mentionsSelf: true,
            links: [
              { label: 'Q4 deck', href: 'https://docs.example.com/q4' },
              { label: 'bad', href: 'file:///etc/passwd' },
            ],
            replies: 2,
            repliers: ['Kai', 'Ana'],
            lastReplyAt: '2026-12-07T10:05:00.000Z',
            thread: [{ at: '2026-12-07T10:05:00.000Z', author: 'Kai', agent: true, text: 'Checked it.' }],
          },
        ], { sends: false, writes: true }),
        cursor: '9999999999999.digest.proof',
        slackUrl: 'https://slack.com/app_redirect?channel=C12345',
        agentWorking: true,
      })
    },
    calls,
    undefined,
    undefined,
    stored,
  )
  on('store.set', (_, e) => {
    stored.set(e.key, String(e.value))
    return { value: undefined }
  })
  on('http.fetch', (_, e) => {
    httpCalls.push({
      url: e.url,
      method: e.init?.method,
      headers: e.init?.headers as Record<string, string> | undefined,
      body: typeof e.init?.body === 'string' ? e.init.body : undefined,
    })
    if (e.url.endsWith('/api/connected-apps/panel-auth/start')) {
      return {
        value: {
          status: 200,
          ok: true,
          headers: {},
          text: JSON.stringify({
            verifyUrl: 'https://drive.won.ai/oauth/panel?code=' + 'a'.repeat(43),
            pollToken: 'p'.repeat(43),
          }),
        },
      }
    }
    if (e.url.endsWith('/api/connected-apps/panel-auth/poll')) {
      authPolls += 1
      return {
        value: {
          status: 200,
          ok: true,
          headers: {},
          text: JSON.stringify(
            authPolls >= 2 ? { status: 'approved', token: 't'.repeat(43) } : { status: 'pending' },
          ),
        },
      }
    }
    if (e.url.endsWith('/api/connected-apps/channel/post')) {
      return {
        value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ team: 'Acme', sent: true }) },
      }
    }
    return { value: { status: 404, ok: false, headers: {}, text: '{}' } }
  })

  await $.session.start(SESSION)
  await clock.advance(50)
  await flushMicrotasks(40)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // Header shows live Agent working + Open in Slack (no decorative dot or glued arrow) and no noisy Ask Claude button.
  expect(await ui.find({ type: 'Text', text: /^Agent working$/ })).toBeDefined()
  expect(await ui.find({ type: 'Link', text: 'Open in Slack' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Ask Claude/ })).toBeUndefined()
  // Edited, @self mention, safe HTTPS link with host (file: link dropped).
  expect(await ui.find({ type: 'Text', text: /^\(edited\)$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Mentioned you$/ })).toBeDefined()
  expect(await ui.find({ type: 'Link', text: 'Q4 deck (docs.example.com)' })).toBeDefined()
  expect(await ui.find({ type: 'Link', text: /bad/ })).toBeUndefined()

  // Multi-team user (sends: false, writes: true) sees Enable chat button instead of dead read-only view.
  expect(await ui.find({ key: 'panel-auth-start' })).toBeDefined()
  await ui.press({ key: 'panel-auth-start' })
  await flushMicrotasks(40)
  expect(await ui.find({ type: 'Link', text: 'Approve in Drive' })).toBeDefined()

  // Polling approves panel chat, stores token in plugin-private $.store, and unlocks multiline composer.
  await clock.advance(2_000)
  await flushMicrotasks(30)
  await clock.advance(2_000)
  await flushMicrotasks(40)
  expect(stored.get('panel_chat_token')).toBe('t'.repeat(43))
  expect(await ui.find({ key: 'chat-input:0' })).toBeDefined()

  // Sending from a multi-team account posts through the non-MCP panel endpoint using the plugin-private token.
  await ui.input({ key: 'chat-input:0', text: 'Shipping from multi-team!' })
  await flushMicrotasks(40)
  const panelPost = httpCalls.find(c => c.url.endsWith('/api/connected-apps/channel/post'))
  expect(panelPost).toMatchObject({
    method: 'POST',
    headers: { authorization: `Bearer ${'t'.repeat(43)}` },
    body: JSON.stringify({ team: 'Acme', text: 'Shipping from multi-team!' }),
  })
  expect(calls.filter(c => c.tool === 'post_team_channel')).toHaveLength(0)

  // Delta poll echoes cursor + knownThreads, and preserves cached thread replies when threadUnchanged is true.
  await clock.advance(30_000)
  await flushMicrotasks(40)
  const secondRead = calls.filter(c => c.tool === 'read_team_channel')[1]?.args
  expect(secondRead).toEqual({
    team: 'Acme',
    cursor: '9999999999999.digest.proof',
    knownThreads: { '2026-12-07T10:00:00.000Z': '2026-12-07T10:05:00.000Z' },
  })
  await ui.press({ key: 'chat-thread:2026-12-07T10:00:00.000Z' })
  await flushMicrotasks(20)
  expect(await ui.find({ type: 'Markdown', text: /^Checked it\.$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Agent$/ })).toBeDefined()

  // Pressing an older unloaded thread triggers on-demand expandAt and renders its replies.
  await ui.press({ key: 'chat-thread:2026-12-06T09:00:00.000Z' })
  await flushMicrotasks(40)
  expect(calls.at(-1)?.args).toMatchObject({ expandAt: '2026-12-06T09:00:00.000Z' })
  expect(await ui.find({ type: 'Markdown', text: /^Lazy loaded reply!$/ })).toBeDefined()

  // Switching back to Chat triggers an immediate refresh with cursor.
  const readsBefore = calls.filter(c => c.tool === 'read_team_channel').length
  await ui.press({ key: 'tab:projects' })
  await ui.press({ key: 'tab:chat' })
  await flushMicrotasks(40)
  expect(calls.filter(c => c.tool === 'read_team_channel').length).toBeGreaterThan(readsBefore)
  expect(calls.at(-1)?.args).toMatchObject({ cursor: '9999999999999.digest.proof' })
  await ui.unmount()
})

test('pane keeps native scrolling unlocked with equal-width tabs and progressive chat history', async ($, on) => {
  const passedThrough: unknown[] = []
  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.info', () => ({ value: { transcriptPath: '', isHosted: true } }))
  on('session.repo', () => ({ value: null }))
  on('tool.list', () => ({ value: [] }))
  on('mcp.connect', () => ({ value: { isConnected: true, server: 'won-drive' } }))
  on('store.get', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.scroll', (_, e) => {
    passedThrough.push(e)
    return {}
  })
  on('mcp.call', (_, e) => {
    if (e.tool === 'list_teams') return text({ teams: ['Acme'] })
    if (e.tool === 'read_team_channel') {
      return text(
        CHANNEL(
          Array.from({ length: 16 }, (_, i) => ({
            at: `2026-12-07T${String(10 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 === 0 ? '00' : '30'}:00.000Z`,
            author: i % 2 === 0 ? 'Ana' : 'Ben',
            text: `Message ${i + 1}: reviewing the weekly numbers and rollout steps.`,
          })),
        ),
      )
    }
    if (e.tool === 'list_projects') {
      return text({
        projects: Array.from({ length: 14 }, (_, i) => ({
          project: `p${i}`,
          title: `Project ${i + 1}`,
          folder: i < 7 ? 'Operations' : 'Growth',
          sections: ['Overview', 'Metrics', 'Plan'],
        })),
      })
    }
    return text({ projects: [], records: [], rows: [] })
  })

  await $.session.start(SESSION)
  await clock.advance(50)
  await flushMicrotasks(40)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // Equal-width segmented tabs: both tab cells share identical width and active cell fills with 'text' background.
  const chatCell = await ui.find({ key: 'tab-cell:chat' })
  const projectsCell = await ui.find({ key: 'tab-cell:projects' })
  expect(chatCell?.props.width).toBe('50%')
  expect(projectsCell?.props.width).toBe('50%')
  expect(chatCell?.props.backgroundColor).toBe('text')
  expect(projectsCell?.props.backgroundColor).toBeUndefined()

  // No overflow-hidden trap; latest 6 messages show by default with Earlier messages (10) control.
  expect(await ui.find({ key: 'chat-viewport' })).toBeUndefined()
  expect(await ui.find({ type: 'Markdown', text: /^Message 16:/ })).toBeDefined()
  expect(await ui.find({ type: 'Markdown', text: /^Message 1:/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^Earlier messages \(10\)$/ })).toBeDefined()

  // The person's scrolling reaches the engine untouched.
  await $.ui.scroll({ component: 'Pane', requestId: 'won-drive', offset: 0, by: 5, bodyRows: 30, contentRows: 60, origin: { kind: 'person' } })
  expect(passedThrough.length).toBe(1)

  // Clicking Earlier messages reveals older history; Latest only collapses back to 6.
  await ui.press({ key: 'chat-earlier' })
  await flushMicrotasks(20)
  expect(await ui.find({ type: 'Markdown', text: /^Message 1:/ })).toBeDefined()
  expect(await ui.find({ key: 'chat-latest' })).toBeDefined()

  await ui.press({ key: 'chat-latest' })
  await flushMicrotasks(20)
  expect(await ui.find({ type: 'Markdown', text: /^Message 1:/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^Earlier messages \(10\)$/ })).toBeDefined()

  await ui.unmount()
})

test('data tab is one YTD chart over one YTD · QTD · MTD table, then channels and expandable metric sections', async ($, on) => {
  const filledPrompts: string[] = []
  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.info', () => ({ value: { transcriptPath: '', isHosted: true } }))
  on('session.repo', () => ({ value: null }))
  on('tool.list', () => ({ value: [] }))
  on('mcp.connect', () => ({ value: { isConnected: true, server: 'won-drive' } }))
  on('store.get', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('prompt.fill', (_, e) => {
    filledPrompts.push(e.text)
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  on('mcp.call', (_, e) => {
    if (e.tool === 'list_teams') return text({ teams: ['Acme'] })
    if (e.tool === 'list_sources') return text({ sources: [{ source: 'shopify', name: 'Shopify' }] })
    if (e.tool === 'list_projects') {
      return text({
        projects: [{ project: 'scorecard', title: 'Scorecard', sections: ['metrics', 'notes'] }],
      })
    }
    if (e.tool === 'read_source') {
      const readName = (e.args as { read?: string })?.read
      if (readName === 'graphql_query') return text({ data: { data: { shop: { currencyCode: 'USD' } } } })
      // 30 completed days across Nov & Dec so MTD, 30d toggle, AOV, 7d WoW, and yesterday all compute cleanly.
      const rows = Array.from({ length: 30 }, (_, i) => {
        const dt = new Date(Date.UTC(2026, 10, 9 + i))
        const day = dt.toISOString().slice(0, 10)
        const net_sales = i >= 23 ? 5000 : 4000
        return { day, net_sales, orders: 50 }
      })
      return text({ source: 'Shopify', rows })
    }
    if (e.tool === 'read_project') {
      return text({
        project: 'scorecard',
        title: 'Scorecard',
        sections: [
          {
            section: 'kpis',
            kind: 'data',
            title: 'Scorecard',
            columns: [
              { key: 'section', label: 'Section' },
              { key: 'label', label: 'Metric' },
              { key: 'quarterToDate', label: 'Q4 QTD' },
              { key: 'ytd', label: '2026 YTD' },
              { key: 'change', label: 'YoY' },
            ],
          },
          {
            section: 'monthly-rev',
            kind: 'chart',
            title: 'Monthly Revenue',
            series: [
              { key: 'revenue', label: 'Revenue' },
              { key: 'previousRevenue', label: 'Prior' },
            ],
          },
          {
            section: 'channels',
            kind: 'data',
            title: 'Traffic Sources',
            columns: [
              { key: 'source', label: 'Source' },
              { key: 'sessions', label: 'Sessions' },
              { key: 'revenue', label: 'Revenue' },
            ],
          },
        ],
      })
    }
    if (e.tool === 'read_project_section') {
      const section = (e.args as { section?: string })?.section
      if (section === 'kpis') {
        return text({
          section: 'kpis',
          period: 'Through Dec 6',
          labels: { quarterToDate: 'Q4 QTD', ytd: '2026 YTD', previousYtd: '2025 YTD' },
          rows: [
            {
              section: 'Sales',
              label: 'Revenue',
              quarterToDate: '$820K',
              ytd: '$4.1M',
              previousYtd: '$3.5M',
              change: 0.17,
              direction: 'higher-better',
              benchmark: null,
              status: null,
            },
            {
              section: 'Acquisition',
              label: 'Blended CAC',
              quarterToDate: '$42',
              ytd: '$45',
              previousYtd: '$51',
              change: -0.12,
              direction: 'lower-better',
              benchmark: '$48',
              status: null,
            },
            {
              section: 'Acquisition',
              label: 'MER',
              quarterToDate: '4.3x',
              ytd: '4.1x',
              previousYtd: '3.7x',
              change: 0.11,
              direction: 'higher-better',
              benchmark: '3.8x',
              status: null,
            },
            {
              section: 'Retention',
              label: 'Repeat Order Share',
              quarterToDate: '44%',
              ytd: '41%',
              previousYtd: '38%',
              change: 0.08,
              direction: 'higher-better',
              benchmark: null,
              status: null,
            },
          ],
        })
      }
      if (section === 'monthly-rev') {
        return text({
          section: 'monthly-rev',
          period: 'Through Dec 6',
          rows: [
            { month: 'Sep', partial: false, revenue: 320000, previousRevenue: 280000, orders: 4000, previousOrders: 3500, paidMedia: 72000, previousPaidMedia: 68000 },
            { month: 'Oct', partial: false, revenue: 360000, previousRevenue: 310000, orders: 4400, previousOrders: 3900, paidMedia: 78000, previousPaidMedia: 70000 },
            { month: 'Nov', partial: false, revenue: 490000, previousRevenue: 410000, orders: 5900, previousOrders: 5100, paidMedia: 95000, previousPaidMedia: 88000 },
          ],
        })
      }
      if (section === 'channels') {
        return text({
          section: 'channels',
          labels: { revenue: 'Order Revenue' },
          rows: [
            { source: 'Organic Search', sessions: 42500, sessionShare: 0.38, revenue: '$184K', revenueShare: 0.34 },
            { source: 'Paid Social', sessions: 31000, sessionShare: 0.28, revenue: '$142K', revenueShare: 0.26 },
          ],
        })
      }
    }
    return text({ projects: [], records: [], rows: [] })
  })

  await $.session.start(SESSION)
  await clock.advance(50)
  await flushMicrotasks(50)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // One table: Net Sales YTD with its chart, then store and Scorecard measures as YTD · QTD · MTD.
  expect(await ui.find({ key: 'sales-window:30d' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^Last 7d$/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^Scorecard$/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^Net Sales YTD$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^\$127,000$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Through Dec 8$/ })).toBeDefined()
  expect(await ui.find({ key: 'metric-ask:Shopify:AOV' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^\$4\.1M$/ })).toBeDefined()
  const cacDelta = await ui.find({ type: 'Text', text: /^-12%$/ })
  expect(cacDelta?.props.color).toBe('success')

  // Top Channels stay below the table.
  expect(await ui.find({ type: 'Text', text: /^Organic Search$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^\$184K$/ })).toBeDefined()

  // Expanding a Scorecard section shows all metrics and clicking a metric inserts a Claude prompt.
  await ui.press({ key: 'sc-toggle:Acquisition' })
  await flushMicrotasks(20)
  expect(await ui.find({ key: 'sc-ask:Acquisition:MER' })).toBeDefined()
  await ui.press({ key: 'sc-ask:Acquisition:MER' })
  await flushMicrotasks(20)
  expect(filledPrompts[0]).toContain('MER')
  expect(filledPrompts[0]).toContain('Acme')

  await ui.unmount()

  // Terminal surface renders cleanly without SVG errors.
  const termUi = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await termUi.find({ type: 'Text', text: /^Net Sales YTD$/ })).toBeDefined()
  expect(await termUi.find({ type: 'Text', text: /^\$4\.1M$/ })).toBeDefined()
  await termUi.unmount()
})

test('a restored pane uses saved chat approval and sends replies through the panel endpoint', async ($, on) => {
  const calls: { tool: string; args?: Record<string, unknown> }[] = []
  const httpCalls: { url: string; method?: string; headers?: Record<string, string>; body?: string }[] = []
  const stored = new Map<string, string>([['panel_chat_token', 'p'.repeat(43)]])
  let replied = false
  let refuseNext = false
  let approvalExpired = false

  chatSession(
    on,
    () =>
      text(
        CHANNEL(
          [
            {
              at: '2026-12-07T10:00:00.000Z',
              author: 'Ana',
              text: 'Should we ship today?',
              replyToken: '9999999999999.root1.sig',
              replies: replied ? 2 : 1,
              thread: [
                { at: '2026-12-07T10:05:00.000Z', author: 'Ava', agent: true, text: 'Ready to ship.' },
                ...(replied
                  ? [{ at: '2026-12-07T10:06:00.000Z', author: 'Me', text: 'Confirmed, shipping now!' }]
                  : []),
              ],
            },
            {
              at: '2026-12-07T11:00:00.000Z',
              author: 'Ben',
              text: 'Fresh top-level message with zero replies',
              replyToken: '9999999999999.root2.sig',
              replies: 0,
              thread: [],
            },
          ],
          { sends: false, writes: true },
        ),
      ),
    calls,
    undefined,
    [],
    stored,
  )
  on('store.set', (_, e) => {
    stored.set(e.key, String(e.value))
    return { value: undefined }
  })
  on('http.fetch', (_, e) => {
    const headers = (e.init?.headers ?? {}) as Record<string, string>
    const body = typeof e.init?.body === 'string' ? e.init.body : undefined
    httpCalls.push({ url: e.url, method: e.init?.method, headers, body })
    if (e.url.endsWith('/api/connected-apps/channel/post')) {
      if (approvalExpired) return { value: { status: 401, ok: false, headers: {}, text: '{}' } }
      if (refuseNext) {
        refuseNext = false
        return { value: { status: 400, ok: false, headers: {}, text: JSON.stringify({ error: 'This thread link expired.' }) } }
      }
      replied = true
      return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ team: 'Acme', sent: true }) } }
    }
    return { value: { status: 404, ok: false, headers: {}, text: '{}' } }
  })

  // A restored pane can load without session.start replaying in this session.
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  await flushMicrotasks(40)
  expect(await ui.find({ key: 'chat-input:0' })).toBeDefined()
  expect(await ui.find({ key: 'panel-auth-start' })).toBeUndefined()
  // Zero-reply message exposes subtle Reply button to start a new thread.
  expect(await ui.find({ key: 'chat-thread:2026-12-07T11:00:00.000Z' })).toBeDefined()

  // Expand existing thread -> shows inline reply input bound to that thread's replyToken.
  await ui.press({ key: 'chat-thread:2026-12-07T10:00:00.000Z' })
  await flushMicrotasks(20)
  expect(await ui.find({ key: 'chat-reply-input:2026-12-07T10:00:00.000Z:0' })).toBeDefined()

  // Refused reply preserves the input key and renders the error inline.
  refuseNext = true
  await ui.input({ key: 'chat-reply-input:2026-12-07T10:00:00.000Z:0', text: 'Retry me' })
  await flushMicrotasks(40)
  expect(await ui.find({ type: 'Text', text: /This thread link expired\./ })).toBeDefined()
  expect(await ui.find({ key: 'chat-reply-input:2026-12-07T10:00:00.000Z:0' })).toBeDefined()

  // Successful thread reply posts replyToken to /api/connected-apps/channel/post, clears input, and refreshes expandAt.
  await ui.input({ key: 'chat-reply-input:2026-12-07T10:00:00.000Z:0', text: 'Confirmed, shipping now!' })
  await flushMicrotasks(40)
  const postCall = httpCalls.filter(c => c.url.endsWith('/api/connected-apps/channel/post')).at(-1)
  expect(postCall).toMatchObject({
    method: 'POST',
    headers: { authorization: `Bearer ${'p'.repeat(43)}` },
    body: JSON.stringify({
      team: 'Acme',
      text: 'Confirmed, shipping now!',
      replyToken: '9999999999999.root1.sig',
    }),
  })
  expect(calls.filter(c => c.tool === 'read_team_channel').at(-1)?.args).toMatchObject({
    expandAt: '2026-12-07T10:00:00.000Z',
  })
  expect(await ui.find({ key: 'chat-reply-input:2026-12-07T10:00:00.000Z:1' })).toBeDefined()
  expect(await ui.find({ type: 'Markdown', text: /^Confirmed, shipping now!$/ })).toBeDefined()
  expect(calls.filter(c => c.tool === 'post_team_channel')).toHaveLength(0)

  approvalExpired = true
  await ui.input({ key: 'chat-input:0', text: 'An unsent update' })
  await flushMicrotasks(40)
  expect(await ui.find({ key: 'panel-auth-start' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Panel chat sign-in expired/ })).toBeDefined()

  await ui.unmount()
})

test('each source takes the logo of the provider its name starts with, and a name no logo starts keeps none', () => {
  const logos = readProviderLogos({
    logos: [
      { file: 'google.svg', hosts: ['google.com'] },
      { file: 'google-analytics.svg', hosts: ['analyticsdata.googleapis.com'] },
      { file: 'google-drive.svg', hosts: ['www.googleapis.com/drive'], name: 'Google Drive' },
      { file: 'facebook.svg', hosts: ['graph.facebook.com'] },
      { file: 'bigquery.svg', hosts: ['bigquery.googleapis.com'] },
      { file: '../evil.svg', hosts: ['evil.com'] },
    ],
  })
  expect(logos.length).toBe(5)
  expect(sourceLogoFile('Google Analytics', logos)).toBe('google-analytics.svg')
  expect(sourceLogoFile('Google Drive', logos)).toBe('google-drive.svg')
  expect(sourceLogoFile('Facebook Ads Library', logos)).toBe('facebook.svg')
  expect(sourceLogoFile('BigQuery', logos)).toBe('bigquery.svg')
  expect(sourceLogoFile('Meeting Notes', logos)).toBe(null)
})

test('a pane window thrown back twice while the person scrolls down lowers the header a step', async ($, on) => {
  const clock = mock.clock(on)
  const stored: Record<string, unknown> = {}
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.info', () => ({ value: { transcriptPath: '', isHosted: true } }))
  on('session.repo', () => ({ value: null }))
  on('tool.list', () => ({ value: [] }))
  on('mcp.connect', () => ({ value: { isConnected: true, server: 'won-drive' } }))
  on('store.get', (_, e) => ({ value: stored[e.key] }))
  on('store.set', (_, e) => {
    stored[e.key] = e.value
    return { value: undefined }
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.scroll', () => ({}))
  on('mcp.call', (_, e) => {
    if (e.tool === 'list_teams') return text({ teams: ['Acme', 'Globex'] })
    return text({ projects: [], records: [], rows: [] })
  })

  await $.session.start(SESSION)
  await clock.advance(50)
  await flushMicrotasks(40)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'refresh' })
  await flushMicrotasks(40)
  expect(await ui.find({ key: 'team-select' })).toBeDefined()

  const move = (offset: number, by: number) =>
    $.ui.scroll({ component: 'Pane', requestId: 'won-drive', offset, by, bodyRows: 30, contentRows: 60, origin: { kind: 'person' } })

  // Down, then back up within the same breath, twice: no hand does that.
  await move(2, 2)
  await move(0, -2)
  expect((stored.scrollHeal as { level: number }).level).toBe(1)
  await move(3, 3)
  await move(0, -3)
  await flushMicrotasks(20)
  const healed = stored.scrollHeal as { level: number; exhausted: boolean; thrown: { from: number; to: number; level: number }[] }
  expect(healed.level).toBe(2)
  expect(healed.exhausted).toBe(false)
  expect(healed.thrown.map(t => [t.level, t.from, t.to])).toEqual([
    [1, 2, 0],
    [1, 3, 0],
  ])
  // The controls stay within reach under the plainer header.
  expect(await ui.find({ key: 'team-select' })).toBeDefined()
  expect(await ui.find({ key: 'refresh' })).toBeDefined()
  await ui.unmount()
})
