import type {
  ChatLink,
  DriveTab,
  DriveView,
  ChatMessage,
  DriveGoalStanding,
  OpenWorkMeasure,
  PipelineStage,
  SalesDay,
  ScorecardMetric,
  ScorecardMonth,
  SessionDay,
  TeamActivity,
  TeamCard,
  TeamChat,
  TeamGoal,
  TeamSales,
  TeamScorecard,
  TrafficSourceRow,
} from '../../types'

/**
 * 1:1 port of Won Code Build 28's WonDriveTeamPanel.ts + driveTeamPanel.logic.ts,
 * plus an inline SVG sparkline & terminal block-bar fallback.
 */

export const ROADMAP_PROJECT = 'roadmap'
export const ROADMAP_GOALS = 'goals'
export const ROADMAP_ACTIVITY = 'activity'
export const SCORECARD_PROJECT = 'scorecard'
export const STORE_SOURCE = 'shopify'
export const STORE_READ = 'shopifyql_query'
export const STORE_DAYS_QUERY =
  'FROM sales SHOW net_sales, orders, quantity_ordered GROUP BY day SINCE {from} UNTIL {to} ORDER BY day'
export const STORE_SESSIONS_QUERY =
  'FROM sessions SHOW sessions, conversion_rate GROUP BY day SINCE {from} UNTIL {to} ORDER BY day'
export const STORE_CURRENCY_READ = 'graphql_query'
export const STORE_CURRENCY_QUERY = '{ shop { currencyCode } }'

const MAX_GOALS = 24
const MAX_ACTIVITY = 60
const IMAGE_ID = /^[a-z0-9]{1,64}$/

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const text = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, max) : null

const count = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null

const imageId = (value: unknown): string | null =>
  typeof value === 'string' && IMAGE_ID.test(value) ? value : null

const webLink = (value: unknown): string | null => {
  const link = text(value, 2000)
  return link !== null && /^https:\/\//.test(link) ? link : null
}

const color = (value: unknown): string | null =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : null

/** Where a Roadmap goal stands, from the words a team gave its states. */
export function driveGoalStanding(state: string | null): DriveGoalStanding {
  const word = (state ?? '').toLowerCase()
  if (/done|complete|shipped|closed/.test(word)) return 'done'
  if (/paus|block|hold/.test(word)) return 'paused'
  if (/progress|active|doing|started/.test(word)) return 'active'
  return 'planned'
}

const STANDING_ORDER: Record<DriveGoalStanding, number> = {
  active: 0,
  paused: 1,
  planned: 2,
  done: 3,
}

/** Parses `GET /api/connected-apps/teams/card`. */
export function readTeamCard(answer: unknown): TeamCard | null {
  const card = isRecord(answer) && isRecord(answer.team) ? answer.team : null
  const name = card === null ? null : text(card.name, 200)
  if (card === null || name === null) return null

  const accent = isRecord(card.accent)
    ? { light: color(card.accent.light), night: color(card.accent.night) }
    : null
  const logoImage = isRecord(card.logo) ? imageId(card.logo.image) : null
  const logo =
    logoImage !== null && isRecord(card.logo)
      ? {
          alt: text(card.logo.alt, 120),
          image: logoImage,
          monochrome: card.logo.monochrome === true,
        }
      : null
  const mastheadImage = isRecord(card.masthead) ? imageId(card.masthead.image) : null
  const masthead =
    mastheadImage !== null && isRecord(card.masthead)
      ? {
          alt: text(card.masthead.alt, 120),
          image: mastheadImage,
        }
      : null
  const agentName = isRecord(card.agent) ? text(card.agent.name, 120) : null
  const work = isRecord(card.work)
    ? {
        threads: count(card.work.threads),
        turns: count(card.work.turns),
        tokens: count(card.work.tokens),
      }
    : null

  return {
    name,
    website: webLink(card.website),
    accent:
      accent !== null && accent.light !== null && accent.night !== null
        ? { light: accent.light, night: accent.night }
        : null,
    logo,
    masthead,
    agent:
      agentName === null || !isRecord(card.agent)
        ? null
        : {
            name: agentName,
            avatar: text(card.agent.avatar, 200),
            portrait: imageId(card.agent.portrait),
          },
    sources: Array.isArray(card.sources)
      ? card.sources.flatMap(source => text(source, 120) ?? []).slice(0, 60)
      : [],
    work:
      work !== null && work.threads !== null && work.turns !== null && work.tokens !== null
        ? {
            threads: work.threads,
            turns: work.turns,
            tokens: work.tokens,
            partial: isRecord(card.work) && card.work.partial === true,
          }
        : null,
  }
}

/** Parses `list_sources` MCP answer into source display names. */
export function readSourceNames(answer: unknown): string[] {
  if (!isRecord(answer)) return []
  const listed = answer.sources
  if (!Array.isArray(listed)) return []
  const names: string[] = []
  for (const item of listed) {
    if (typeof item === 'string' && item.trim() !== '') {
      names.push(item.trim().slice(0, 120))
      continue
    }
    if (isRecord(item)) {
      const label = text(item.name, 120) ?? text(item.source, 120) ?? text(item.id, 120)
      if (label !== null) names.push(label)
    }
  }
  return names.slice(0, 60)
}

/** Finds the exact `source` ID for a team's Shopify connection from `list_sources`, even if renamed. */
export function findShopifySource(answer: unknown): string | null {
  if (!isRecord(answer) || !Array.isArray(answer.sources)) return null
  for (const item of answer.sources) {
    if (typeof item === 'string') {
      if (item.trim().toLowerCase() === STORE_SOURCE) return STORE_SOURCE
      continue
    }
    if (!isRecord(item)) continue
    const id = text(item.source, 120) ?? text(item.id, 120)
    const name = text(item.name, 120)
    const reads = Array.isArray(item.reads) ? item.reads : []
    const hasShopifyQl = reads.some(r => isRecord(r) && text(r.read, 80) === STORE_READ)
    if (hasShopifyQl && id !== null) return id
    if (id?.toLowerCase() === STORE_SOURCE) return id
    if (name?.toLowerCase() === STORE_SOURCE) return id ?? STORE_SOURCE
  }
  return null
}

/** Extracts inline image data URLs returned by MCP `read_team_card({ images: true })`. */
export function readTeamCardImages(answer: unknown): {
  mastheadDataUrl?: string
  logoDataUrl?: string
  logoAspect?: number
  avatarDataUrl?: string
} {
  const images = isRecord(answer) && isRecord(answer.images) ? answer.images : null
  if (!images) return {}
  const dataUrl = (value: unknown) =>
    typeof value === 'string' && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
      ? value
      : undefined
  const mastheadDataUrl = dataUrl(images.mastheadDataUrl)
  const logoDataUrl = dataUrl(images.logoDataUrl)
  const avatarDataUrl = dataUrl(images.avatarDataUrl)
  const logoAspect =
    typeof images.logoAspect === 'number' && Number.isFinite(images.logoAspect) && images.logoAspect > 0
      ? images.logoAspect
      : undefined
  return {
    ...(mastheadDataUrl ? { mastheadDataUrl } : {}),
    ...(logoDataUrl ? { logoDataUrl } : {}),
    ...(logoAspect !== undefined ? { logoAspect } : {}),
    ...(avatarDataUrl ? { avatarDataUrl } : {}),
  }
}

function records(answer: unknown): { id: string; data: Record<string, unknown> }[] {
  const listed = isRecord(answer) ? answer.records : null
  return Array.isArray(listed)
    ? listed.flatMap(record => {
        const id = isRecord(record) ? text(record.id, 200) : null
        return id !== null && isRecord(record) && isRecord(record.data)
          ? [{ id, data: record.data }]
          : []
      })
    : []
}

/** Open Roadmap goals: active first, then paused, then planned. */
export function readGoals(answer: unknown): TeamGoal[] {
  return records(answer)
    .flatMap(({ id, data }) => {
      const name = text(data.name, 200)
      const state = text(data.state, 60)
      if (name === null || data.archived === true || driveGoalStanding(state) === 'done') return []
      return [
        {
          id,
          name,
          state,
          owner: text(data.owner, 80),
          target: text(data.target, 10),
          status: text(data.status, 1200),
          outcome: text(data.outcome, 1200),
          link: webLink(data.link),
        },
      ]
    })
    .toSorted(
      (left, right) =>
        STANDING_ORDER[driveGoalStanding(left.state)] - STANDING_ORDER[driveGoalStanding(right.state)],
    )
    .slice(0, MAX_GOALS)
}

/** Roadmap activity entries, newest first. */
export function readActivity(answer: unknown): TeamActivity[] {
  return records(answer)
    .flatMap(({ id, data }) => {
      const date = text(data.date, 10)
      const kind = text(data.kind, 40)
      const what = text(data.text, 600)
      if (date === null || kind === null || what === null || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return []
      }
      const goal = isRecord(data.goal) ? text(data.goal.id, 200) : null
      return [{ id, date, kind, text: what, goal }]
    })
    .toSorted((left, right) => right.date.localeCompare(left.date))
    .slice(0, MAX_ACTIVITY)
}

const MAX_CHAT = 30
const MAX_CHAT_REPLIES = 10
const MAX_CHAT_TEXT = 2_000
const MAX_CHAT_LINKS = 5
const SAFE_SLACK_URL = /^https:\/\/slack\.com\/app_redirect\?channel=[CG][A-Z0-9]{1,63}$/

/** A long message ends at the end of a line, so a table is never cut inside a row. */
function cutChat(body: string): string {
  if (body.length <= MAX_CHAT_TEXT) return body
  const head = body.slice(0, MAX_CHAT_TEXT)
  const line = head.lastIndexOf('\n')
  return line > MAX_CHAT_TEXT / 2 ? `${head.slice(0, line).trimEnd()}\n\n…` : `${head}…`
}

function safeHttpsUrl(value: unknown, max = 1_000): string | undefined {
  const raw = text(value, max)
  if (raw === null) return undefined
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' ? parsed.toString() : undefined
  } catch {
    return undefined
  }
}

function chatLinks(value: unknown): ChatLink[] {
  if (!Array.isArray(value)) return []
  const out: ChatLink[] = []
  for (const item of value) {
    if (out.length >= MAX_CHAT_LINKS || !isRecord(item)) continue
    const href = safeHttpsUrl(item.href)
    if (!href) continue
    const label = text(item.label, 120) ?? href
    out.push({ label, href })
  }
  return out
}

function chatMessage(value: unknown, depth: number): ChatMessage[] {
  if (!isRecord(value)) return []
  const at = text(value.at, 40)
  const author = text(value.author, 80)
  if (at === null || author === null || Number.isNaN(Date.parse(at))) return []
  const body = typeof value.text === 'string' ? value.text.trim() : ''
  const files = Array.isArray(value.files)
    ? value.files.flatMap(file => text(file, 120) ?? []).slice(0, 6)
    : []
  if (body === '' && files.length === 0) return []
  const thread =
    depth === 0 && Array.isArray(value.thread)
      ? value.thread.flatMap(reply => chatMessage(reply, 1)).slice(-MAX_CHAT_REPLIES)
      : []
  const links = chatLinks(value.links)
  const repliers =
    depth === 0 && Array.isArray(value.repliers)
      ? value.repliers.flatMap(name => text(name, 80) ?? []).slice(0, 4)
      : []
  const lastReplyAtRaw = depth === 0 ? text(value.lastReplyAt, 40) : null
  const lastReplyAt =
    lastReplyAtRaw !== null && !Number.isNaN(Date.parse(lastReplyAtRaw)) ? lastReplyAtRaw : undefined
  const replyToken = depth === 0 ? (text(value.replyToken, 180) ?? undefined) : undefined
  return [
    {
      at,
      author,
      agent: value.agent === true,
      text: cutChat(body),
      files,
      ...(value.edited === true ? { edited: true } : {}),
      ...(value.mentionsSelf === true ? { mentionsSelf: true } : {}),
      ...(links.length > 0 ? { links } : {}),
      ...(replyToken !== undefined ? { replyToken } : {}),
      replies: Math.max(count(value.replies) ?? 0, thread.length),
      ...(repliers.length > 0 ? { repliers } : {}),
      ...(lastReplyAt !== undefined ? { lastReplyAt } : {}),
      thread,
      ...(value.threadUnchanged === true ? { threadUnchanged: true } : {}),
    },
  ]
}

/** The parts of the pane this team has something in, in the order the switcher draws them. */
export function paneTabs(v: DriveView): DriveTab[] {
  const usage = v.card?.work
  const data =
    v.sales !== undefined ||
    v.salesError !== undefined ||
    v.scorecard !== undefined ||
    (usage != null && (usage.threads > 0 || usage.turns > 0))
  const hasWork =
    v.goals.length > 0 ||
    v.activity.some(entry => entry.kind === 'Decision')
  return [
    ...(data ? ['data' as const] : []),
    ...(hasWork ? ['work' as const] : []),
    ...(v.chat || v.chatNote ? ['chat' as const] : []),
    ...(v.status === 'ready' && v.team ? ['projects' as const] : []),
    ...(v.sources.length > 0 ? ['sources' as const] : []),
  ]
}

/** The part of the pane drawn now: the one the person picked while the team has it, else the first. */
export function shownTab(v: DriveView): DriveTab | undefined {
  const tabs = paneTabs(v)
  return v.tab !== undefined && tabs.includes(v.tab) ? v.tab : tabs[0]
}

/** A team's Team channel from Drive's `read_team_channel`: null when the answer is not an open channel. */
export function readChat(answer: unknown): TeamChat | null {
  if (!isRecord(answer) || answer.state !== 'open' || !Array.isArray(answer.messages)) return null
  const slackUrlRaw = text(answer.slackUrl, 200)
  const slackUrl = slackUrlRaw !== null && SAFE_SLACK_URL.test(slackUrlRaw) ? slackUrlRaw : undefined
  const connectUrl = safeHttpsUrl(answer.connectUrl, 500)
  const cursor = text(answer.cursor, 140) ?? undefined
  return {
    channel: text(answer.channel, 80) ?? 'Team channel',
    writes: answer.writes === true,
    sends: answer.sends === true,
    ...(slackUrl !== undefined ? { slackUrl } : {}),
    ...(connectUrl !== undefined ? { connectUrl } : {}),
    ...(answer.agentWorking === true ? { agentWorking: true } : {}),
    ...(cursor !== undefined ? { cursor } : {}),
    messages: answer.messages.flatMap(message => chatMessage(message, 0)).slice(-MAX_CHAT),
  }
}

/** Builds a compact `messageAt -> lastReplyAt` map of already-loaded threads for delta polling. */
export function knownChatThreads(chat: TeamChat | undefined): Record<string, string> | undefined {
  if (!chat) return undefined
  const entries: [string, string][] = []
  for (const message of chat.messages) {
    if (message.thread.length > 0 && message.lastReplyAt) {
      entries.push([message.at, message.lastReplyAt])
    }
  }
  return entries.length > 0 ? Object.fromEntries(entries.slice(-15)) : undefined
}

/** Preserves previously loaded thread replies when a delta poll marks a thread unchanged. */
export function mergeChatThreads(previous: TeamChat | undefined, next: TeamChat): TeamChat {
  if (!previous) return next
  const prior = new Map(previous.messages.map(message => [message.at, message]))
  return {
    ...next,
    messages: next.messages.map(message => {
      if (message.threadUnchanged && message.thread.length === 0) {
        const old = prior.get(message.at)
        if (old && old.thread.length > 0) {
          return { ...message, thread: old.thread, replies: Math.max(message.replies, old.thread.length) }
        }
      }
      return message
    }),
  }
}

/** Calendar day key in local time (YYYY-M-D) for day dividers and grouping. */
function localDayKey(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

/** Whether two ISO timestamps fall on the same local calendar day. */
export function chatSameDay(leftIso: string, rightIso: string): boolean {
  return localDayKey(Date.parse(leftIso)) === localDayKey(Date.parse(rightIso))
}

/** Human day divider label (`Today`, `Yesterday`, or `Dec 5`). */
export function chatDayLabel(at: string, now: number): string {
  const then = Date.parse(at)
  if (localDayKey(then) === localDayKey(now)) return 'Today'
  if (localDayKey(then) === localDayKey(now - 86_400_000)) return 'Yesterday'
  return new Date(then).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** Theme-aware team accent: uses contrast-verified `night` on dark surfaces and `light` on light surfaces. */
export function teamAccent(
  accent: { light: string; night: string } | null | undefined,
  darkMode: boolean | undefined,
): string | undefined {
  if (!accent) return undefined
  return darkMode === false ? (accent.light ?? accent.night) : (accent.night ?? accent.light)
}

/** Local clock time (`10:14 AM`) shown beside messages under a day divider so the date is never repeated. */
export function chatClockTime(at: string): string {
  const ms = Date.parse(at)
  if (Number.isNaN(ms)) return ''
  return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

/** Estimates rendered row height of chat messages so upward scrolling clamps cleanly near the oldest message. */
export function estimateChatRows(
  messages: readonly ChatMessage[],
  expandedAt: string | undefined,
  bodyColumns: number,
): number {
  const cols = Math.max(24, bodyColumns - 4)
  let rows = 0
  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i]!
    const prev = messages[i - 1]
    const newDay = !prev || !chatSameDay(prev.at, msg.at)
    if (newDay) rows += 2.2
    const grouped = !newDay && chatGrouped(prev, msg)
    if (!grouped) rows += 1.8
    const lines = msg.text
      .split('\n')
      .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / cols)), 0)
    rows += lines * 1.2 + 0.8
    if (msg.links && msg.links.length > 0) rows += 1.5
    if (msg.files.length > 0) rows += 1.6
    if (msg.replies > 0) rows += 1.5
    if (expandedAt === msg.at && msg.thread.length > 0) {
      rows += 3.5 + estimateChatRows(msg.thread, undefined, Math.max(20, cols - 4))
    }
  }
  return Math.ceil(rows) + 6
}

/** Estimates rendered row height of a non-chat tab body so downward scrolling clamps cleanly near the end. */
export function estimateTabRows(v: DriveView, tab: DriveTab | undefined, bodyColumns: number): number {
  const cols = Math.max(24, bodyColumns - 4)
  if (tab === 'projects') {
    const folders = new Set(v.projects.map(p => p.folder ?? '')).size
    const projectRows = v.projects.reduce((sum, p) => {
      const sectionsLen = p.sections.join(', ').length
      return sum + 2 + Math.max(1, Math.ceil(sectionsLen / cols))
    }, 0)
    return Math.ceil(projectRows + folders * 2) + 6
  }
  if (tab === 'work') {
    const decisions = v.activity.filter(e => e.kind === 'Decision')
    const shown = v.showAllDecisions ? decisions : decisions.slice(0, 3)
    const goalRows = v.goals.reduce((sum, g) => {
      if (v.expandedGoalId !== g.id) return sum + 2.2
      const statusLines = g.status ? Math.ceil(g.status.length / cols) : 0
      return sum + 8 + statusLines
    }, 0)
    const decisionRows = shown.reduce((sum, d) => sum + 1.5 + Math.max(1, Math.ceil(d.text.length / cols)), 0)
    return Math.ceil(goalRows + decisionRows + 8)
  }
  if (tab === 'sources') {
    return Math.ceil((v.sources.length * 16) / cols) * 2.5 + 6
  }
  return v.sales ? 18 : 10
}

/** Whether `next` visually groups under `prev` (same author & role, same day, within 5 minutes, no thread break). */
export function chatGrouped(prev: ChatMessage | undefined, next: ChatMessage): boolean {
  if (!prev) return false
  if (prev.author !== next.author || prev.agent !== next.agent) return false
  if (prev.replies > 0) return false
  if (!chatSameDay(prev.at, next.at)) return false
  const delta = Date.parse(next.at) - Date.parse(prev.at)
  return delta >= 0 && delta <= 5 * 60_000
}

/** How long ago a message was written, as the pane shows it: `now`, `5m`, `3h`, then its day. */
export function chatTime(at: string, now: number): string {
  const then = Date.parse(at)
  const minutes = Math.floor((now - then) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`
  return new Date(then).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** Store currency code from Shopify `graphql_query`, or null. */
export function readCurrency(answer: unknown): string | null {
  const data = isRecord(answer) && isRecord(answer.data) ? answer.data : null
  const shop =
    data !== null && isRecord(data.data) && isRecord(data.data.shop) ? data.data.shop : null
  const code = shop === null ? null : shop.currencyCode
  return typeof code === 'string' && /^[A-Z]{3}$/.test(code) ? code : null
}

function extractRows(answer: unknown): unknown[] | null {
  if (!isRecord(answer)) return null
  if (Array.isArray(answer.rows)) return answer.rows
  if (isRecord(answer.data) && Array.isArray(answer.data.rows)) return answer.data.rows
  if (isRecord(answer.data) && isRecord(answer.data.data) && Array.isArray(answer.data.data.rows)) {
    return answer.data.data.rows
  }
  return null
}

/** Same calendar day one year earlier (clamping Feb 29 to Feb 28). */
export function sameDayPriorYear(isoDay: string): string {
  const [y, m, d] = isoDay.split('-').map(Number)
  if (!y || !m || !d) return isoDay
  const lastDay = new Date(Date.UTC(y - 1, m, 0)).getUTCDate()
  return new Date(Date.UTC(y - 1, m - 1, Math.min(d, lastDay))).toISOString().slice(0, 10)
}

/** Inclusive date bounds for current-year YTD (+35d floor for early January) and exact same-date prior-year YTD. */
export function ytdDateBounds(todayIso: string): {
  currentFrom: string
  currentTo: string
  priorFrom: string
  priorTo: string
} {
  const year = Number(todayIso.slice(0, 4))
  const jan1 = `${year}-01-01`
  const thirtyFiveAgo = new Date(Date.parse(`${todayIso}T00:00:00Z`) - 35 * 86_400_000)
    .toISOString()
    .slice(0, 10)
  return {
    currentFrom: thirtyFiveAgo < jan1 ? thirtyFiveAgo : jan1,
    currentTo: todayIso,
    priorFrom: `${year - 1}-01-01`,
    priorTo: sameDayPriorYear(todayIso),
  }
}

function parseSalesDays(answer: unknown): SalesDay[] {
  const rows = extractRows(answer)
  if (!Array.isArray(rows)) return []
  return rows
    .flatMap(row => {
      if (!isRecord(row)) return []
      const day = text(row.day, 10)
      const netSales = typeof row.net_sales === 'number' ? row.net_sales : null
      const orders = count(row.orders)
      const units = count(row.quantity_ordered)
      return day !== null &&
        /^\d{4}-\d{2}-\d{2}$/.test(day) &&
        netSales !== null &&
        Number.isFinite(netSales) &&
        orders !== null
        ? [{ day, netSales, orders, ...(units !== null ? { units } : {}) }]
        : []
    })
    .toSorted((left, right) => left.day.localeCompare(right.day))
}

function parseSessionDays(answer: unknown): SessionDay[] {
  const rows = extractRows(answer)
  if (!Array.isArray(rows)) return []
  return rows
    .flatMap(row => {
      if (!isRecord(row)) return []
      const day = text(row.day, 10)
      const sessions = count(row.sessions)
      const rawRate =
        typeof row.conversion_rate === 'number' && Number.isFinite(row.conversion_rate)
          ? row.conversion_rate
          : null
      const conversionRate =
        rawRate === null || rawRate < 0 ? null : rawRate > 1 ? rawRate / 100 : rawRate
      return day !== null && /^\d{4}-\d{2}-\d{2}$/.test(day) && sessions !== null
        ? [{ day, sessions, conversionRate }]
        : []
    })
    .toSorted((left, right) => left.day.localeCompare(right.day))
}

/** Daily Shopify rows (oldest first) from `shopifyql_query`, plus optional prior-year & sessions series. */
export function readSales(
  answer: unknown,
  currency: string | null = null,
  priorAnswer?: unknown,
  sessionsAnswer?: unknown,
  priorSessionsAnswer?: unknown,
): TeamSales | null {
  const days = parseSalesDays(answer)
  if (days.length === 0) return null
  const reportYear = Number(days[days.length - 1]!.day.slice(0, 4))
  const priorPrefix = `${reportYear - 1}-`
  const currPrefix = `${reportYear}-`

  const priorDays = parseSalesDays(priorAnswer).filter(d => d.day.startsWith(priorPrefix))
  const sessions = parseSessionDays(sessionsAnswer).filter(d => d.day.startsWith(currPrefix))
  const priorSessions = parseSessionDays(priorSessionsAnswer).filter(d => d.day.startsWith(priorPrefix))
  const source = isRecord(answer) ? text(answer.source, 80) : null
  return {
    source: source ?? 'Shopify',
    currency,
    days,
    ...(priorDays.length > 0 ? { priorDays } : {}),
    ...(sessions.length > 0 ? { sessions } : {}),
    ...(priorSessions.length > 0 ? { priorSessions } : {}),
  }
}

export type PeriodMetricRow = {
  section: string
  label: string
  ytd: string | null
  ytdChange: number | null
  qtd: string | null
  qtdChange: number | null
  mtd: string | null
  mtdChange: number | null
  direction: string | null
  benchmark: string | null
}

function pctChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || !Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) {
    return null
  }
  return (current - previous) / previous
}

/** Money as Drive's Scorecard writes it: compact from 100K ($8.6M, $169.9K), whole above $1,000, cents below. */
function compactMoney(value: number, currency: string | null): string {
  const abs = Math.abs(value)
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: abs < 1_000 ? 2 : abs >= 100_000 ? 1 : 0,
    minimumFractionDigits: abs >= 1_000_000 ? 1 : abs < 1_000 && !Number.isInteger(value) ? 2 : 0,
    notation: abs >= 100_000 ? 'compact' : 'standard',
    ...(currency === null ? {} : { style: 'currency', currency }),
  }).format(value)
}

function compactCount(value: number): string {
  const abs = Math.abs(value)
  if (abs < 100_000) return whole(value)
  return new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: abs >= 1_000_000 ? 1 : 0,
  }).format(value)
}

/** Older Scorecard rows can carry an unabbreviated count as display text. */
export function periodValueText(value: string | null): string {
  if (value === null) return '-'
  if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value)) return value
  const count = Number(value.replaceAll(',', ''))
  return Math.abs(count) >= 100_000 ? compactCount(count) : value
}

function formatRate(fraction: number): string {
  return `${(fraction * 100).toFixed(2)}%`
}

/**
 * YTD / QTD / MTD store measures from daily sales and sessions, each with its change on the same days a year before.
 * The periods end on the last complete day (before `todayIso`), so a part of today is never set against a whole day.
 */
export function shopifyPeriodMetrics(
  sales: TeamSales,
  todayIso: string,
): { asOf: string | null; rows: PeriodMetricRow[] } {
  const complete = sales.days.filter(day => day.day < todayIso)
  const asOf = complete.at(-1)?.day ?? sales.days.at(-1)?.day
  if (asOf === undefined) return { asOf: null, rows: [] }
  const year = Number(asOf.slice(0, 4))
  const monthIdx = Number(asOf.slice(5, 7)) - 1
  const qStartMonth = Math.floor(monthIdx / 3) * 3 + 1

  const currYtdStart = `${year}-01-01`
  const currQtdStart = `${year}-${String(qStartMonth).padStart(2, '0')}-01`
  const currMtdStart = `${year}-${String(monthIdx + 1).padStart(2, '0')}-01`

  const prevAsOf = sameDayPriorYear(asOf)
  const prevYtdStart = `${year - 1}-01-01`
  const prevQtdStart = `${year - 1}-${String(qStartMonth).padStart(2, '0')}-01`
  const prevMtdStart = `${year - 1}-${String(monthIdx + 1).padStart(2, '0')}-01`

  const sliceRange = <T extends { day: string }>(rows: readonly T[], start: string, end: string) =>
    rows.filter(r => r.day >= start && r.day <= end)

  const sumSales = (rows: readonly SalesDay[]) =>
    rows.length === 0
      ? null
      : rows.reduce(
          (acc, r) => ({
            netSales: acc.netSales + r.netSales,
            orders: acc.orders + r.orders,
            units: acc.units + (r.units ?? 0),
            hasUnits: acc.hasUnits || r.units !== undefined,
          }),
          { netSales: 0, orders: 0, units: 0, hasUnits: false },
        )

  const currY = sumSales(sliceRange(sales.days, currYtdStart, asOf))
  const currQ = sumSales(sliceRange(sales.days, currQtdStart, asOf))
  const currM = sumSales(sliceRange(sales.days, currMtdStart, asOf))

  const prior = sales.priorDays ?? []
  const prevY = sumSales(sliceRange(prior, prevYtdStart, prevAsOf))
  const prevQ = sumSales(sliceRange(prior, prevQtdStart, prevAsOf))
  const prevM = sumSales(sliceRange(prior, prevMtdStart, prevAsOf))

  const aov = (s: ReturnType<typeof sumSales>) => (s && s.orders > 0 ? s.netSales / s.orders : null)
  const curr = sales.currency

  const rows: PeriodMetricRow[] = [
    {
      section: sales.source,
      label: 'Net Sales',
      ytd: currY ? compactMoney(currY.netSales, curr) : null,
      ytdChange: pctChange(currY?.netSales ?? null, prevY?.netSales ?? null),
      qtd: currQ ? compactMoney(currQ.netSales, curr) : null,
      qtdChange: pctChange(currQ?.netSales ?? null, prevQ?.netSales ?? null),
      mtd: currM ? compactMoney(currM.netSales, curr) : null,
      mtdChange: pctChange(currM?.netSales ?? null, prevM?.netSales ?? null),
      direction: 'higher-better',
      benchmark: null,
    },
    {
      section: sales.source,
      label: 'Orders',
      ytd: currY ? compactCount(currY.orders) : null,
      ytdChange: pctChange(currY?.orders ?? null, prevY?.orders ?? null),
      qtd: currQ ? compactCount(currQ.orders) : null,
      qtdChange: pctChange(currQ?.orders ?? null, prevQ?.orders ?? null),
      mtd: currM ? compactCount(currM.orders) : null,
      mtdChange: pctChange(currM?.orders ?? null, prevM?.orders ?? null),
      direction: 'higher-better',
      benchmark: null,
    },
    {
      section: sales.source,
      label: 'AOV',
      ytd: aov(currY) !== null ? compactMoney(aov(currY)!, curr) : null,
      ytdChange: pctChange(aov(currY), aov(prevY)),
      qtd: aov(currQ) !== null ? compactMoney(aov(currQ)!, curr) : null,
      qtdChange: pctChange(aov(currQ), aov(prevQ)),
      mtd: aov(currM) !== null ? compactMoney(aov(currM)!, curr) : null,
      mtdChange: pctChange(aov(currM), aov(prevM)),
      direction: 'higher-better',
      benchmark: null,
    },
  ]

  if (currY?.hasUnits && currY.units > 0) {
    rows.push({
      section: sales.source,
      label: 'Units',
      ytd: compactCount(currY.units),
      ytdChange: pctChange(currY.units, prevY?.hasUnits ? prevY.units : null),
      qtd: currQ ? compactCount(currQ.units) : null,
      qtdChange: pctChange(currQ?.units ?? null, prevQ?.hasUnits ? prevQ.units : null),
      mtd: currM ? compactCount(currM.units) : null,
      mtdChange: pctChange(currM?.units ?? null, prevM?.hasUnits ? prevM.units : null),
      direction: 'higher-better',
      benchmark: null,
    })
  }

  const sessRows = sales.sessions ?? []
  const priorSessRows = sales.priorSessions ?? []
  if (sessRows.length > 0) {
    const sumSessions = (list: readonly SessionDay[]) => {
      if (list.length === 0) return null
      let sessions = 0
      let weightedConv = 0
      let convWeight = 0
      for (const r of list) {
        sessions += r.sessions
        if (r.conversionRate !== null && r.sessions > 0) {
          weightedConv += r.conversionRate * r.sessions
          convWeight += r.sessions
        }
      }
      return {
        sessions,
        conversionRate: convWeight > 0 ? weightedConv / convWeight : null,
      }
    }
    const sY = sumSessions(sliceRange(sessRows, currYtdStart, asOf))
    const sQ = sumSessions(sliceRange(sessRows, currQtdStart, asOf))
    const sM = sumSessions(sliceRange(sessRows, currMtdStart, asOf))
    const psY = sumSessions(sliceRange(priorSessRows, prevYtdStart, prevAsOf))
    const psQ = sumSessions(sliceRange(priorSessRows, prevQtdStart, prevAsOf))
    const psM = sumSessions(sliceRange(priorSessRows, prevMtdStart, prevAsOf))

    if (sY && sY.sessions > 0) {
      rows.push({
        section: sales.source,
        label: 'Sessions',
        ytd: compactCount(sY.sessions),
        ytdChange: pctChange(sY.sessions, psY?.sessions ?? null),
        qtd: sQ ? compactCount(sQ.sessions) : null,
        qtdChange: pctChange(sQ?.sessions ?? null, psQ?.sessions ?? null),
        mtd: sM ? compactCount(sM.sessions) : null,
        mtdChange: pctChange(sM?.sessions ?? null, psM?.sessions ?? null),
        direction: 'higher-better',
        benchmark: null,
      })
    }
    if (sY?.conversionRate !== null && sY?.conversionRate !== undefined) {
      rows.push({
        section: sales.source,
        label: 'Conversion Rate',
        ytd: formatRate(sY.conversionRate),
        ytdChange: pctChange(sY.conversionRate, psY?.conversionRate ?? null),
        qtd: sQ?.conversionRate !== null && sQ?.conversionRate !== undefined ? formatRate(sQ.conversionRate) : null,
        qtdChange: pctChange(sQ?.conversionRate ?? null, psQ?.conversionRate ?? null),
        mtd: sM?.conversionRate !== null && sM?.conversionRate !== undefined ? formatRate(sM.conversionRate) : null,
        mtdChange: pctChange(sM?.conversionRate ?? null, psM?.conversionRate ?? null),
        direction: 'higher-better',
        benchmark: null,
      })
    }
  }

  return { asOf, rows }
}

/** Converts a ScorecardMetric into the universal 3-period (YTD / QTD / MTD) display row. */
export function scorecardToPeriodRow(metric: ScorecardMetric): PeriodMetricRow {
  return {
    section: metric.section,
    label: metric.label,
    ytd: metric.ytd,
    ytdChange: metric.change,
    qtd: metric.quarterToDate,
    qtdChange: metric.quarterChange,
    mtd: metric.monthToDate,
    mtdChange: metric.monthChange,
    direction: metric.direction,
    benchmark: metric.benchmark,
  }
}

/** Month-to-date totals for the latest calendar month present in `days` (today included). */
export function monthToDate(
  days: readonly { readonly day?: string; readonly netSales: number; readonly orders: number }[],
) {
  const lastMonth = days[days.length - 1]?.day?.slice(0, 7)
  const scoped =
    lastMonth && /^\d{4}-\d{2}$/.test(lastMonth)
      ? days.filter(d => d.day?.startsWith(lastMonth) ?? true)
      : days
  return scoped.reduce(
    (sum, day) => ({ netSales: sum.netSales + day.netSales, orders: sum.orders + day.orders }),
    { netSales: 0, orders: 0 },
  )
}

export type SalesSummary = {
  mtdDays: SalesDay[]
  mtd: { netSales: number; orders: number; aov: number | null; range: string | null }
  last30Days: SalesDay[]
  last30: { netSales: number; orders: number; aov: number | null; range: string | null }
  last7d: {
    netSales: number
    orders: number
    priorNetSales: number
    deltaPct: number | null
  } | null
  yesterday: SalesDay | null
}

/** Computes MTD, trailing 30d, completed 7d vs prior 7d, and yesterday from daily Shopify rows. */
export function salesSummary(days: readonly SalesDay[], todayIso: string): SalesSummary {
  const lastDay = days[days.length - 1]?.day
  const monthPrefix = lastDay?.slice(0, 7) ?? todayIso.slice(0, 7)
  const mtdDays = days.filter(d => d.day.startsWith(monthPrefix))
  const mtdTotals = monthToDate(mtdDays)

  const last30Days = days.slice(-30)
  const last30Totals = last30Days.reduce(
    (sum, d) => ({ netSales: sum.netSales + d.netSales, orders: sum.orders + d.orders }),
    { netSales: 0, orders: 0 },
  )

  const completed = days.filter(d => d.day < todayIso)
  const yesterday = completed.length > 0 ? completed[completed.length - 1]! : null

  let last7d: SalesSummary['last7d'] = null
  if (completed.length >= 14) {
    const recent = completed.slice(-7)
    const prior = completed.slice(-14, -7)
    const recentSales = recent.reduce((sum, d) => sum + d.netSales, 0)
    const recentOrders = recent.reduce((sum, d) => sum + d.orders, 0)
    const priorSales = prior.reduce((sum, d) => sum + d.netSales, 0)
    last7d = {
      netSales: recentSales,
      orders: recentOrders,
      priorNetSales: priorSales,
      deltaPct: priorSales > 0 ? (recentSales - priorSales) / priorSales : null,
    }
  } else if (completed.length >= 7) {
    const recent = completed.slice(-7)
    last7d = {
      netSales: recent.reduce((sum, d) => sum + d.netSales, 0),
      orders: recent.reduce((sum, d) => sum + d.orders, 0),
      priorNetSales: 0,
      deltaPct: null,
    }
  }

  return {
    mtdDays,
    mtd: {
      ...mtdTotals,
      aov: mtdTotals.orders > 0 ? mtdTotals.netSales / mtdTotals.orders : null,
      range: formatDateRange(mtdDays),
    },
    last30Days,
    last30: {
      ...last30Totals,
      aov: last30Totals.orders > 0 ? last30Totals.netSales / last30Totals.orders : null,
      range: formatDateRange(last30Days),
    },
    last7d,
    yesterday,
  }
}

export type ScorecardSectionIds = {
  scorecard?: string
  monthly?: string
  trafficSources?: string
  pipeline?: string
  openWork?: string
}

/** Matches Scorecard section IDs dynamically from `read_project` outline metadata. */
export function findScorecardSections(outline: unknown): ScorecardSectionIds {
  if (!isRecord(outline) || !Array.isArray(outline.sections)) return {}
  const found: ScorecardSectionIds = {}
  for (const raw of outline.sections) {
    if (!isRecord(raw)) continue
    const id = text(raw.section, 100)
    const kind = text(raw.kind, 40)
    if (!id || !kind) continue
    const cols = Array.isArray(raw.columns)
      ? raw.columns.flatMap(c => (isRecord(c) ? text(c.key, 60) ?? [] : []))
      : []
    const series = Array.isArray(raw.series)
      ? raw.series.flatMap(s => (isRecord(s) ? text(s.key, 60) ?? [] : []))
      : []
    const keys = new Set([...cols, ...series])
    if (!found.scorecard && kind === 'data' && keys.has('label') && (keys.has('ytd') || keys.has('quarterToDate'))) {
      found.scorecard = id
    } else if (
      !found.monthly &&
      (kind === 'chart' || kind === 'data') &&
      (keys.has('revenue') || keys.has('previousRevenue'))
    ) {
      found.monthly = id
    } else if (!found.trafficSources && kind === 'data' && keys.has('source') && (keys.has('sessions') || keys.has('revenue'))) {
      found.trafficSources = id
    } else if (!found.pipeline && kind === 'data' && keys.has('stage') && keys.has('deals')) {
      found.pipeline = id
    } else if (!found.openWork && kind === 'data' && keys.has('measure') && keys.has('tasks')) {
      found.openWork = id
    }
  }
  return found
}

const finiteNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

/** Parses pre-computed Scorecard project section responses into a clean `TeamScorecard`. */
export function readTeamScorecard(answers: {
  scorecard?: unknown
  monthly?: unknown
  trafficSources?: unknown
  pipeline?: unknown
  openWork?: unknown
}): TeamScorecard | null {
  const sc = isRecord(answers.scorecard) ? answers.scorecard : null
  const mo = isRecord(answers.monthly) ? answers.monthly : null
  const tr = isRecord(answers.trafficSources) ? answers.trafficSources : null
  const pi = isRecord(answers.pipeline) ? answers.pipeline : null
  const ow = isRecord(answers.openWork) ? answers.openWork : null

  const metrics: ScorecardMetric[] =
    sc && Array.isArray(sc.rows)
      ? sc.rows.flatMap(raw => {
          if (!isRecord(raw)) return []
          const section = text(raw.section, 80) ?? 'Metrics'
          const label = text(raw.label, 120)
          if (!label) return []
          return [
            {
              section,
              label,
              monthToDate: text(raw.monthToDate, 40),
              previousMonthToDate: text(raw.previousMonthToDate, 40),
              monthChange: finiteNumber(raw.monthChange),
              quarterToDate: text(raw.quarterToDate, 40),
              previousQuarterToDate: text(raw.previousQuarterToDate, 40),
              quarterChange: finiteNumber(raw.quarterChange),
              ytd: text(raw.ytd, 40),
              previousYtd: text(raw.previousYtd, 40),
              change: finiteNumber(raw.change),
              direction: text(raw.direction, 30),
              benchmark: text(raw.benchmark, 40),
              status: text(raw.status, 60),
            },
          ]
        })
      : []

  const monthly: ScorecardMonth[] =
    mo && Array.isArray(mo.rows)
      ? mo.rows.flatMap(raw => {
          if (!isRecord(raw)) return []
          const month = text(raw.month, 32)
          if (!month) return []
          return [
            {
              month,
              partial: raw.partial === true,
              revenue: finiteNumber(raw.revenue),
              previousRevenue: finiteNumber(raw.previousRevenue),
              orders: finiteNumber(raw.orders),
              previousOrders: finiteNumber(raw.previousOrders),
              paidMedia: finiteNumber(raw.paidMedia),
              previousPaidMedia: finiteNumber(raw.previousPaidMedia),
            },
          ]
        })
      : []

  const trafficSources: TrafficSourceRow[] =
    tr && Array.isArray(tr.rows)
      ? tr.rows
          .flatMap(raw => {
            if (!isRecord(raw)) return []
            const source = text(raw.source, 80)
            if (!source) return []
            return [
              {
                source,
                sessions: finiteNumber(raw.sessions),
                sessionShare: finiteNumber(raw.sessionShare),
                revenue: text(raw.revenue, 40),
                revenueShare: finiteNumber(raw.revenueShare),
              },
            ]
          })
          .slice(0, 6)
      : []

  const pipeline: PipelineStage[] =
    pi && Array.isArray(pi.rows)
      ? pi.rows
          .flatMap(raw => {
            if (!isRecord(raw)) return []
            const stage = text(raw.stage, 80)
            const deals = count(raw.deals)
            if (!stage || deals === null) return []
            return [{ stage, deals, value: text(raw.value, 40) }]
          })
          .slice(0, 8)
      : []

  const openWork: OpenWorkMeasure[] =
    ow && Array.isArray(ow.rows)
      ? ow.rows
          .flatMap(raw => {
            if (!isRecord(raw)) return []
            const measure = text(raw.measure, 60)
            const tasks = count(raw.tasks)
            if (!measure || tasks === null) return []
            return [{ measure, tasks }]
          })
          .slice(0, 6)
      : []

  if (
    metrics.length === 0 &&
    monthly.length === 0 &&
    trafficSources.length === 0 &&
    pipeline.length === 0 &&
    openWork.length === 0
  ) {
    return null
  }

  const rawLabels = sc && isRecord(sc.labels) ? sc.labels : null
  const trafficLabels = tr && isRecord(tr.labels) ? tr.labels : null
  const period =
    (sc ? text(sc.period, 80) : null) ??
    (mo ? text(mo.period, 80) : null) ??
    (tr ? text(tr.period, 80) : null) ??
    undefined

  return {
    period,
    labels: rawLabels
      ? {
          monthToDate: text(rawLabels.monthToDate, 30) ?? undefined,
          quarterToDate: text(rawLabels.quarterToDate, 30) ?? undefined,
          ytd: text(rawLabels.ytd, 30) ?? undefined,
          previousYtd: text(rawLabels.previousYtd, 30) ?? undefined,
        }
      : undefined,
    metrics,
    monthly,
    trafficSources,
    trafficRevenueLabel: trafficLabels ? text(trafficLabels.revenue, 40) ?? undefined : undefined,
    pipeline,
    openWork,
  }
}

const HEADLINE_PATTERNS: readonly RegExp[] = [
  /^(net\s+sales|revenue|total\s+revenue|won\s+value)$/i,
  /^(orders|won\s+deals)$/i,
  /^(aov|average\s+order\s+value|average\s+deal\s+size)$/i,
  /^(paid\s+spend|paid\s+media|marketing\s+spend)$/i,
  /^(mer|marketing\s+efficiency|blended\s+roas|blended\s+cac|win\s+rate)$/i,
  /^(conversion\s+rate|gross\s+margin|repeat\s+order\s+share|new\s+customers|sessions)$/i,
]

/** Selects up to `max` high-signal headline KPIs from a team's Scorecard rows. */
export function headlineScorecardMetrics(
  metrics: readonly ScorecardMetric[],
  max = 6,
): ScorecardMetric[] {
  const live = metrics.filter(m => !m.status && (m.ytd !== null || m.quarterToDate !== null))
  if (live.length <= max) return live
  const picked: ScorecardMetric[] = []
  const used = new Set<string>()
  for (const pattern of HEADLINE_PATTERNS) {
    if (picked.length >= max) break
    const match = live.find(m => !used.has(m.label) && pattern.test(m.label))
    if (match) {
      picked.push(match)
      used.add(match.label)
    }
  }
  for (const metric of live) {
    if (picked.length >= max) break
    if (!used.has(metric.label)) {
      picked.push(metric)
      used.add(metric.label)
    }
  }
  return picked
}

/** Semantic tone for a YoY/WoW change fraction, respecting `higher-better` vs `lower-better`. */
export function scorecardChangeTone(
  change: number | null,
  direction: string | null = 'higher-better',
): 'success' | 'error' | 'neutral' {
  if (change === null || !Number.isFinite(change) || Math.abs(change) < 0.005) return 'neutral'
  if (direction === 'band' || direction === 'context') return 'neutral'
  const favorable = direction === 'lower-better' ? change < 0 : change > 0
  return favorable ? 'success' : 'error'
}

/** Formats a signed ratio like 0.142 -> "+14%" or -0.056 -> "-6%". */
export function formatSignedPercent(fraction: number): string {
  const pct = Math.round(fraction * 100)
  if (pct === 0) return '0%'
  return `${pct > 0 ? '+' : ''}${pct}%`
}

/** Prompt handed to Claude's composer when clicking any 3-period (YTD / QTD / MTD) metric card or row. */
export function periodMetricPrompt(
  team: string,
  row: PeriodMetricRow,
  labels?: TeamScorecard['labels'],
): string {
  const fmt = (label: string, value: string | null, change: number | null) =>
    value ? `${label} ${value}${change !== null ? ` (${formatSignedPercent(change)} YoY)` : ''}` : null
  const parts = [
    fmt(labels?.ytd ?? 'YTD', row.ytd, row.ytdChange),
    fmt(labels?.quarterToDate ?? 'QTD', row.qtd, row.qtdChange),
    fmt(labels?.monthToDate ?? 'MTD', row.mtd, row.mtdChange),
  ].filter(Boolean)
  return `In Won Drive, analyze "${row.label}" (${row.section}) for "${team}"${parts.length > 0 ? ` — ${parts.join(', ')}` : ''}. What is driving the YTD, QTD, and MTD trends and what should we focus on next? `
}

/** Prompt handed to Claude's composer when clicking a Scorecard metric row or card. */
export function scorecardPrompt(
  team: string,
  metric: ScorecardMetric,
  labels?: TeamScorecard['labels'],
): string {
  return periodMetricPrompt(team, scorecardToPeriodRow(metric), labels)
}

/** Whole units of the store's currency, or plain whole number when absent. */
export function money(value: number, currency: string | null): string {
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0,
    ...(currency === null ? {} : { style: 'currency', currency, minimumFractionDigits: 0 }),
  }).format(value)
}

export function whole(value: number): string {
  return Math.round(value).toLocaleString('en-US')
}

export function compact(value: number): string {
  return new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value)
}

export function monthDay(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

/** Formats a sorted list of YYYY-MM-DD days as a concise range like "Dec 1–7" or "Nov 28 – Dec 7". */
export function formatDateRange(days: readonly { readonly day: string }[]): string | null {
  const first = days[0]?.day
  const last = days[days.length - 1]?.day
  if (!first || !last) return null
  if (first === last) return monthDay(first)
  const [fy, fm] = first.split('-')
  const [ly, lm, ld] = last.split('-')
  if (fy === ly && fm === lm && ld) {
    return `${monthDay(first)}–${Number(ld)}`
  }
  return `${monthDay(first)} – ${monthDay(last)}`
}

/** Reads pixel aspect ratio (width / height) from raw PNG bytes, or returns null. */
export function pngAspectRatio(bytes: Uint8Array): number | null {
  if (bytes.length < 24) return null
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const w = view.getUint32(16, false)
  const h = view.getUint32(20, false)
  return w > 0 && h > 0 ? w / h : null
}

/** SVG polyline points string (1:1 with Won Code's sparklinePoints). */
export function sparklinePoints(values: readonly number[], width: number, height: number): string {
  if (values.length === 0) return ''
  const low = Math.min(...values)
  const span = Math.max(...values) - low
  const inset = 2
  return values
    .map((value, index) => {
      const x = values.length === 1 ? width / 2 : (index / (values.length - 1)) * width
      const y =
        span === 0 ? height / 2 : height - inset - ((value - low) / span) * (height - inset * 2)
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Sleek area-filled SVG sparkline with subtle gradient fill and latest-point dot. */
export function sparklineSvg(
  values: readonly number[],
  stroke = '#6366f1',
  width = 280,
  height = 42,
): string {
  const safeStroke = /^#[0-9a-f]{6}$/i.test(stroke) ? stroke : '#6366f1'
  const padX = 4
  const padY = 5
  const low = Math.min(...values)
  const span = Math.max(...values) - low
  const coords = values.map((value, index) => {
    const x =
      values.length === 1
        ? width / 2
        : padX + (index / (values.length - 1)) * (width - padX * 2)
    const y =
      span === 0
        ? height / 2
        : height - padY - ((value - low) / span) * (height - padY * 2)
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) }
  })
  const line = coords.map(c => `${c.x},${c.y}`).join(' ')
  const first = coords[0]
  const last = coords[coords.length - 1]
  const area =
    first && last
      ? `M ${first.x} ${height} L ${coords.map(c => `${c.x} ${c.y}`).join(' L ')} L ${last.x} ${height} Z`
      : ''
  const dot = last
    ? `<circle cx="${last.x}" cy="${last.y}" r="3" fill="${safeStroke}"/><circle cx="${last.x}" cy="${last.y}" r="5.5" fill="${safeStroke}" fill-opacity="0.18"/>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${safeStroke}" stop-opacity="0.22"/><stop offset="100%" stop-color="${safeStroke}" stop-opacity="0.0"/></linearGradient></defs><path d="${area}" fill="url(#g)"/><polyline points="${line}" fill="none" stroke="${safeStroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>${dot}</svg>`
}

/** Dual-series monthly revenue comparison SVG (current year area + dashed prior year baseline). */
export function monthlyRevenueSvg(
  months: readonly ScorecardMonth[],
  stroke = '#6366f1',
  width = 300,
  height = 56,
): string {
  const safeStroke = /^#[0-9a-f]{6}$/i.test(stroke) ? stroke : '#6366f1'
  const valid = months.filter(m => m.revenue !== null || m.previousRevenue !== null)
  if (valid.length < 2) return ''
  const padX = 4
  const padTop = 6
  const padBottom = 5
  const plotH = height - padTop - padBottom
  const allVals = valid.flatMap(m => [
    ...(m.revenue !== null ? [m.revenue] : []),
    ...(m.previousRevenue !== null ? [m.previousRevenue] : []),
  ])
  const low = Math.min(0, ...allVals)
  const high = Math.max(...allVals)
  const span = high - low || 1
  const xAt = (i: number) =>
    padX + (i / (valid.length - 1)) * (width - padX * 2)
  const yAt = (v: number) =>
    height - padBottom - ((v - low) / span) * plotH

  const prevPts = valid
    .map((m, i) => (m.previousRevenue !== null ? `${xAt(i).toFixed(1)},${yAt(m.previousRevenue).toFixed(1)}` : null))
    .filter((p): p is string => p !== null)
  const currCoords = valid
    .map((m, i) =>
      m.revenue !== null
        ? { x: Number(xAt(i).toFixed(1)), y: Number(yAt(m.revenue).toFixed(1)), partial: m.partial }
        : null,
    )
    .filter((c): c is { x: number; y: number; partial: boolean } => c !== null)

  const prevLine =
    prevPts.length >= 2
      ? `<polyline points="${prevPts.join(' ')}" fill="none" stroke="#94a3b8" stroke-opacity="0.55" stroke-width="1.5" stroke-dasharray="3 3" stroke-linecap="round" stroke-linejoin="round"/>`
      : ''
  const currLine = currCoords.map(c => `${c.x},${c.y}`).join(' ')
  const first = currCoords[0]
  const last = currCoords[currCoords.length - 1]
  const area =
    first && last
      ? `M ${first.x} ${height - padBottom} L ${currCoords.map(c => `${c.x} ${c.y}`).join(' L ')} L ${last.x} ${height - padBottom} Z`
      : ''
  const dot = last
    ? `<circle cx="${last.x}" cy="${last.y}" r="3" fill="${safeStroke}"/><circle cx="${last.x}" cy="${last.y}" r="5.5" fill="${safeStroke}" fill-opacity="0.18"/>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><defs><linearGradient id="mg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${safeStroke}" stop-opacity="0.2"/><stop offset="100%" stop-color="${safeStroke}" stop-opacity="0.0"/></linearGradient></defs>${prevLine}<path d="${area}" fill="url(#mg)"/><polyline points="${currLine}" fill="none" stroke="${safeStroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>${dot}</svg>`
}

/** Renders a sleek full-bleed cover photo (masthead) banner inside an SVG container. */
export function mastheadSvg(dataUrl: string, width = 460, height = 72): string {
  const safeUrl = escapeXml(dataUrl)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><defs><clipPath id="mh-r"><rect width="${width}" height="${height}" rx="8"/></clipPath></defs><image href="${safeUrl}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice" clip-path="url(#mh-r)"/><rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="8" fill="none" stroke="currentColor" stroke-opacity="0.1"/></svg>`
}

/** Renders a subtle accent bar when a team has brand accent colors but no cover photo. */
export function accentBarSvg(accent = '#18181b', width = 460): string {
  const safeAccent = /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#18181b'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 4" width="${width}" height="4"><rect width="${width}" height="4" rx="2" fill="${safeAccent}"/></svg>`
}

/** Renders an inline brand logo data URL inside a crisp SVG container. */
export function logoSvg(dataUrl: string, width: number, height: number): string {
  const safeUrl = escapeXml(dataUrl)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><defs><clipPath id="logo-r"><rect width="${width}" height="${height}" rx="5"/></clipPath></defs><image href="${safeUrl}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet" clip-path="url(#logo-r)"/></svg>`
}

/** Renders a circular Agent portrait data URL inside a crisp SVG container. */
export function avatarSvg(dataUrl: string, size = 28): string {
  const r = size / 2
  const safeUrl = escapeXml(dataUrl)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><defs><clipPath id="av-c"><circle cx="${r}" cy="${r}" r="${r}"/></clipPath></defs><image href="${safeUrl}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid slice" clip-path="url(#av-c)"/><circle cx="${r}" cy="${r}" r="${r - 0.5}" fill="none" stroke="currentColor" stroke-opacity="0.14"/></svg>`
}

/** Minimal fallback monogram when no brand logo image is available. */
export function monogramSvg(name: string, accent = '#18181b', size = 26): string {
  const safeAccent = /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#18181b'
  const initial = escapeXml((name.trim()[0] ?? 'W').toUpperCase())
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="6" fill="${safeAccent}"/><text x="${size / 2}" y="${Math.round(size * 0.67)}" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="${Math.round(size * 0.48)}" font-weight="600" fill="#ffffff">${initial}</text></svg>`
}

const PERSON_COLORS = [
  '#475569',
  '#0f766e',
  '#4f46e5',
  '#9333ea',
  '#b45309',
  '#be123c',
  '#1d4ed8',
  '#15803d',
] as const

/** Deterministic circular SVG initial badge for human channel authors (zero network calls, zero PII). */
export function personBadgeSvg(name: string, size = 20): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const initials =
    words.length >= 2
      ? `${words[0]![0] ?? ''}${words[words.length - 1]![0] ?? ''}`
      : (words[0]?.slice(0, 2) ?? '?')
  let hash = 0
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) | 0
  const fill = PERSON_COLORS[Math.abs(hash) % PERSON_COLORS.length] ?? '#475569'
  const r = size / 2
  const fontSize = Math.round(size * (initials.length > 1 ? 0.39 : 0.46))
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><circle cx="${r}" cy="${r}" r="${r}" fill="${fill}"/><text x="${r}" y="${Math.round(size * 0.66)}" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="${fontSize}" font-weight="600" fill="#ffffff">${escapeXml(initials.toUpperCase())}</text></svg>`
}

const SPARK_BLOCKS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'] as const

/** Compact Unicode sparkline fallback for terminal surfaces. */
export function textSparkline(values: readonly number[]): string {
  if (values.length === 0) return ''
  const low = Math.min(...values)
  const span = Math.max(...values) - low
  return values
    .map(value => {
      const idx = span === 0 ? 3 : Math.round(((value - low) / span) * (SPARK_BLOCKS.length - 1))
      return SPARK_BLOCKS[Math.max(0, Math.min(SPARK_BLOCKS.length - 1, idx))] ?? '▄'
    })
    .join('')
}

/**
 * Exact 1:1 prompt text handed to the composer by "Add to thread" in Won Code Build 28.
 */
export function goalPrompt(
  team: string,
  goal: TeamGoal,
  decisions: readonly TeamActivity[],
): string {
  const lines = [
    `${team} goal: ${goal.name}${goal.state === null ? '' : ` (${goal.state})`}`,
    ...(goal.outcome === null ? [] : [`Outcome: ${goal.outcome}`]),
    ...(goal.status === null ? [] : [`Status: ${goal.status}`]),
    ...(goal.owner === null ? [] : [`Owner: ${goal.owner}`]),
    ...(goal.target === null ? [] : [`Target: ${goal.target}`]),
    ...(goal.link === null ? [] : [`Link: ${goal.link}`]),
    ...(decisions.length === 0
      ? []
      : ['Decisions:', ...decisions.map(decision => `- ${decision.date}: ${decision.text}`)]),
  ]
  return `${lines.join('\n')}\n`
}

/** Running net sales from Jan 1 through `asOf`, and over the same days a year before, one value per day. */
export function ytdNetSalesSeries(
  sales: TeamSales,
  asOf: string,
): { current: number[]; prior: number[] } {
  const year = Number(asOf.slice(0, 4))
  const running = (days: readonly SalesDay[], from: string, to: string) => {
    let total = 0
    return days
      .filter(day => day.day >= from && day.day <= to)
      .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
      .map(day => (total += day.netSales))
  }
  return {
    current: running(sales.days, `${year}-01-01`, asOf),
    prior: running(sales.priorDays ?? [], `${year - 1}-01-01`, sameDayPriorYear(asOf)),
  }
}

/** This year's running total as a filled line over last year's as a dashed line, on one scale. */
export function ytdCompareSvg(
  current: readonly number[],
  prior: readonly number[],
  stroke = '#6366f1',
  width = 300,
  height = 64,
): string {
  const safeStroke = /^#[0-9a-f]{6}$/i.test(stroke) ? stroke : '#6366f1'
  const padX = 4
  const padTop = 6
  const padBottom = 4
  const steps = Math.max(current.length, prior.length, 2) - 1
  const high = Math.max(1, ...current, ...prior)
  const xAt = (i: number) => padX + (i / steps) * (width - padX * 2)
  const yAt = (v: number) => height - padBottom - (Math.max(0, v) / high) * (height - padTop - padBottom)
  const points = (values: readonly number[]) =>
    values.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ')
  const priorLine =
    prior.length >= 2
      ? `<polyline points="${points(prior)}" fill="none" stroke="#94a3b8" stroke-opacity="0.6" stroke-width="1.5" stroke-dasharray="3 3" stroke-linecap="round" stroke-linejoin="round"/>`
      : ''
  const lastIndex = current.length - 1
  const last = lastIndex >= 0 ? { x: xAt(lastIndex).toFixed(1), y: yAt(current[lastIndex]!).toFixed(1) } : null
  const currentLine =
    current.length >= 2
      ? `<path d="M ${xAt(0).toFixed(1)} ${height - padBottom} L ${current
          .map((v, i) => `${xAt(i).toFixed(1)} ${yAt(v).toFixed(1)}`)
          .join(' L ')} L ${last!.x} ${height - padBottom} Z" fill="url(#yg)"/><polyline points="${points(current)}" fill="none" stroke="${safeStroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
      : ''
  const dot = last
    ? `<circle cx="${last.x}" cy="${last.y}" r="3" fill="${safeStroke}"/><circle cx="${last.x}" cy="${last.y}" r="5.5" fill="${safeStroke}" fill-opacity="0.18"/>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><defs><linearGradient id="yg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${safeStroke}" stop-opacity="0.2"/><stop offset="100%" stop-color="${safeStroke}" stop-opacity="0"/></linearGradient></defs>${priorLine}${currentLine}${dot}</svg>`
}

export type ProviderLogoEntry = { file: string; hosts: string[]; name?: string }

/** Drive's provider logo list (`/connections/logos.json`), kept to entries with a file and hosts. */
export function readProviderLogos(answer: unknown): ProviderLogoEntry[] {
  if (!isRecord(answer) || !Array.isArray(answer.logos)) return []
  return answer.logos.flatMap(entry => {
    if (!isRecord(entry) || typeof entry.file !== 'string' || !/^[a-z0-9-]+\.(svg|png)$/.test(entry.file)) return []
    const hosts = Array.isArray(entry.hosts) ? entry.hosts.filter((h): h is string => typeof h === 'string') : []
    return [{ file: entry.file, hosts, ...(typeof entry.name === 'string' ? { name: entry.name } : {}) }]
  })
}

const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * The logo file for a source by its name: the longest provider word ("google-analytics", "facebook", a host's
 * first label, a product name) that the name starts with. Null when none does.
 */
export function sourceLogoFile(source: string, logos: readonly ProviderLogoEntry[]): string | null {
  const name = squash(source)
  let best: { file: string; length: number } | null = null
  for (const logo of logos) {
    const words = [
      logo.file.replace(/\.[a-z]+$/, ''),
      ...(logo.name ? [logo.name] : []),
      ...logo.hosts.map(host => host.split('/')[0]!.split('.')[0]!).filter(label => label !== 'www' && label !== 'api'),
    ]
    for (const word of words.map(squash)) {
      if (word.length >= 3 && name.startsWith(word) && (best === null || word.length > best.length)) {
        best = { file: logo.file, length: word.length }
      }
    }
  }
  return best?.file ?? null
}

/** Net sales for each month from January through `asOf`'s month, this year and the same months a year before (to the same day). */
export function monthlyNetSales(
  sales: TeamSales,
  asOf: string,
): { month: string; current: number; prior: number | null }[] {
  const year = Number(asOf.slice(0, 4))
  const lastMonth = Number(asOf.slice(5, 7))
  const priorAsOf = sameDayPriorYear(asOf)
  const hasPrior = (sales.priorDays ?? []).length > 0
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return Array.from({ length: lastMonth }, (_, i) => {
    const mm = String(i + 1).padStart(2, '0')
    const sum = (days: readonly SalesDay[], prefix: string, to: string) =>
      days.filter(day => day.day.startsWith(prefix) && day.day <= to).reduce((total, day) => total + day.netSales, 0)
    return {
      month: names[i]!,
      current: sum(sales.days, `${year}-${mm}`, asOf),
      prior: hasPrior ? sum(sales.priorDays ?? [], `${year - 1}-${mm}`, priorAsOf) : null,
    }
  })
}

/** One pair of bars a month: this year in the team color, last year in grey behind it, with the month's initial under each. */
export function monthlyBarsSvg(
  months: readonly { month: string; current: number; prior: number | null }[],
  stroke = '#6366f1',
  width = 300,
  height = 96,
  labelColor = '#94a3b8',
): string {
  const fill = /^#[0-9a-f]{6}$/i.test(stroke) ? stroke : '#6366f1'
  const label = /^#[0-9a-f]{6}$/i.test(labelColor) ? labelColor : '#94a3b8'
  if (months.length === 0) return ''
  const labelH = 14
  const top = 3
  const plotH = height - labelH - top - 2
  const high = Math.max(1, ...months.map(m => Math.max(m.current, m.prior ?? 0)))
  const slot = width / months.length
  const barW = Math.max(3, Math.min(22, slot * 0.36))
  const bars = months
    .map((m, i) => {
      const cx = slot * i + slot / 2
      const h = (v: number) => Math.max(v > 0 ? 1 : 0, (v / high) * plotH)
      const prior =
        m.prior !== null
          ? `<rect x="${(cx - barW - 1).toFixed(1)}" y="${(top + plotH - h(m.prior)).toFixed(1)}" width="${barW.toFixed(1)}" height="${h(m.prior).toFixed(1)}" rx="2" fill="${label}" fill-opacity="0.45"/>`
          : ''
      const currentX = m.prior !== null ? cx + 1 : cx - barW / 2
      const current = `<rect x="${currentX.toFixed(1)}" y="${(top + plotH - h(m.current)).toFixed(1)}" width="${barW.toFixed(1)}" height="${h(m.current).toFixed(1)}" rx="2" fill="${fill}"/>`
      const text = `<text x="${cx.toFixed(1)}" y="${height - 2}" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="10" fill="${label}">${escapeXml(m.month.slice(0, 1))}</text>`
      return prior + current + text
    })
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${bars}</svg>`
}
