import type {
  ChatLink,
  DriveTab,
  DriveView,
  ChatMessage,
  DriveGoalStanding,
  SalesDay,
  TeamActivity,
  TeamCard,
  TeamChat,
  TeamGoal,
  TeamSales,
} from '../../types'

/**
 * 1:1 port of Won Code Build 28's WonDriveTeamPanel.ts + driveTeamPanel.logic.ts,
 * plus an inline SVG sparkline & terminal block-bar fallback.
 */

export const ROADMAP_PROJECT = 'roadmap'
export const ROADMAP_GOALS = 'goals'
export const ROADMAP_ACTIVITY = 'activity'
export const STORE_SOURCE = 'shopify'
export const STORE_READ = 'shopifyql_query'
export const STORE_DAYS_QUERY =
  'FROM sales SHOW net_sales, orders GROUP BY day SINCE startOfMonth(0m) UNTIL today ORDER BY day'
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

/** Daily Shopify rows (oldest first) from `shopifyql_query`. */
export function readSales(answer: unknown, currency: string | null = null): TeamSales | null {
  // Drive's read_source may return `{ rows }` directly or nested under `data.data.rows` / `data.rows`.
  const rows = isRecord(answer)
    ? Array.isArray(answer.rows)
      ? answer.rows
      : isRecord(answer.data) && Array.isArray(answer.data.rows)
        ? answer.data.rows
        : isRecord(answer.data) && isRecord(answer.data.data) && Array.isArray(answer.data.data.rows)
          ? answer.data.data.rows
          : null
    : null
  if (!Array.isArray(rows)) return null

  const days: SalesDay[] = rows
    .flatMap(row => {
      if (!isRecord(row)) return []
      const day = text(row.day, 10)
      const netSales = typeof row.net_sales === 'number' ? row.net_sales : null
      const orders = count(row.orders)
      return day !== null &&
        /^\d{4}-\d{2}-\d{2}$/.test(day) &&
        netSales !== null &&
        Number.isFinite(netSales) &&
        orders !== null
        ? [{ day, netSales, orders }]
        : []
    })
    .toSorted((left, right) => left.day.localeCompare(right.day))

  const source = isRecord(answer) ? text(answer.source, 80) : null
  return days.length === 0 ? null : { source: source ?? 'Shopify', currency, days }
}

/** Month-to-date totals across all reported days (today included). */
export function monthToDate(days: readonly { readonly netSales: number; readonly orders: number }[]) {
  return days.reduce(
    (sum, day) => ({ netSales: sum.netSales + day.netSales, orders: sum.orders + day.orders }),
    { netSales: 0, orders: 0 },
  )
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
