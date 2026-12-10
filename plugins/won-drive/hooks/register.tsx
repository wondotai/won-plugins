import { atom, read, update } from 'claude-code'
import type { EngineInterface, PluginOptions, Register } from 'claude-code'

import type { DriveTab, DriveView, Project, TeamCard, TeamChat, TeamRepositoryEntry } from '../types'
import {
  ROADMAP_ACTIVITY,
  ROADMAP_GOALS,
  ROADMAP_PROJECT,
  SCORECARD_PROJECT,
  STORE_CURRENCY_QUERY,
  STORE_CURRENCY_READ,
  STORE_DAYS_QUERY,
  STORE_READ,
  STORE_SESSIONS_QUERY,
  STORE_SOURCE,
  findScorecardSections,
  findShopifySource,
  knownChatThreads,
  mergeChatThreads,
  pngAspectRatio,
  readActivity,
  readChat,
  readCurrency,
  readGoals,
  readSales,
  readSourceNames,
  readProviderLogos,
  sourceLogoFile,
  readTeamCard,
  readTeamCardImages,
  readTeamScorecard,
  shownTab,
  ytdDateBounds,
} from './logic/panel'
import {
  driveTeamForRepository,
  normalizeRemoteUrl,
  readTeamRepositories,
} from './logic/repoMatch'
import {
  buildUsagePayload,
  homeFromClaudePath,
  readWideAccessToken,
} from './logic/usage'
import { barView } from './views/bar'
import { paneView, widgetView } from './views/pane'

const DRIVE_ORIGIN = 'https://drive.won.ai'
const SOURCE_LOGO_MAX_CHARS = 60_000
const TEAMS_URL = `${DRIVE_ORIGIN}/api/connected-apps/teams`
const TEAM_CARD_URL = `${TEAMS_URL}/card`
const TEAM_IMAGE_URL = `${TEAMS_URL}/image`
const USAGE_URL = `${DRIVE_ORIGIN}/api/connected-apps/usage`
const PANEL_AUTH_START_URL = `${DRIVE_ORIGIN}/api/connected-apps/panel-auth/start`
const PANEL_AUTH_POLL_URL = `${DRIVE_ORIGIN}/api/connected-apps/panel-auth/poll`
const PANEL_CHANNEL_POST_URL = `${DRIVE_ORIGIN}/api/connected-apps/channel/post`

const MAX_LOGO_B64 = 25_000
const MAX_AVATAR_B64 = 48_000
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])
const LOGO_TYPES = new Set([...IMAGE_TYPES, 'image/svg+xml'])

const PANE = 'won-drive'
const TITLE = 'Won Drive'
const TEAM_KEY = 'team'
const PANEL_TOKEN_KEY = 'panel_chat_token'
const PANEL_AUTH_POLL_MS = 2_000

// Reuse an existing Claude.ai Won Drive connector before connecting our bundled server
// so we never duplicate MCP tool schemas in context.
const SERVERS = ['claude.ai Won Drive', 'Won Drive', 'won-drive']

// Tools that accept an optional `team` argument: every read, and the tools that save a page, which
// name their team as a read does. `append_project_record` declares none: Drive answers it only on a
// connection signed in for one team.
const TEAM_TOOLS = new Set([
  'draft_project',
  'project_format',
  'read_project_source',
  'save_project',
  'read_team_card',
  'list_projects',
  'read_project',
  'read_project_section',
  'read_project_records',
  'list_sources',
  'read_source',
  'read_team_channel',
  'request_link',
])

// The tool that sends a message to a team's channel. The pane calls it with what the person typed; the model never does.
const SEND_TOOL = 'post_team_channel'
const SEND_REFUSAL =
  "A message to the team's channel is sent by the person, from the Won Drive pane. Give them the words and they can send them there."

type PanelMode = 'auto' | 'command' | 'off'

type Options = {
  panel: PanelMode
  lockByDefault: boolean
  reportUsage: boolean
  authFile: string
}

function parseOptions(raw: PluginOptions | undefined): Options {
  const panelRaw = raw?.panel
  const panel: PanelMode =
    panelRaw === 'auto' || panelRaw === 'command' || panelRaw === 'off' ? panelRaw : 'auto'
  return {
    panel,
    lockByDefault: typeof raw?.lockByDefault === 'boolean' ? raw.lockByDefault : true,
    reportUsage: typeof raw?.reportUsage === 'boolean' ? raw.reportUsage : true,
    authFile: typeof raw?.authFile === 'string' ? raw.authFile.trim() : '',
  }
}

const EMPTY: DriveView = {
  status: 'idle',
  teams: [],
  paneOpen: false,
  locked: true,
  sources: [],
  goals: [],
  activity: [],
  projects: [],
}

// Bump `shape` whenever DriveView fields change so old persisted state resets cleanly.
const view = atom({ plugin: 'won-drive', key: 'view' } as const, EMPTY, {
  shape: 'view-18',
})

function patch($: EngineInterface, fields: Partial<DriveView>): Promise<DriveView> {
  return update($, view, v => ({ ...v, ...fields }))
}

/** What a person does when the Drive connection waits on their sign-in; shown in the pane, the bar and by /drive-build. */
export const SIGN_IN =
  'Sign in to Won Drive to use it here: run /mcp and choose plugin:won-drive:won-drive, or in the desktop app choose won-drive under Connectors.'

const SIGN_IN_CHECK_MS = 3000

/** What a person does when their Drive sign-in was made before it could read a team's channel. */
export const CHAT_SIGN_IN =
  "To read your team's channel here, sign in to Won Drive again: run /mcp, choose plugin:won-drive:won-drive and authenticate again, or in the desktop app reconnect won-drive under Connectors."
/** How Drive begins its refusal of a sign-in whose consent did not name the channel. */
const CHAT_CONSENT_REFUSAL = "This app's sign-in does not let it read"
const CHAT_OUTSIDE = "Slack does not have you in this team's channel. Join it in Slack to read it here."
const CHAT_CONNECT_SLACK = "Connect your Slack account on the team's channel page in Won Drive to write here."
const CHAT_CHECK_MS = 30_000
const CHAT_UNREAD = "The channel didn't load. Press ↻ to try again."

/** No Drive connection answers until the person signs in. */
class SignInNeeded extends Error {
  constructor() {
    super(SIGN_IN)
  }
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function toolSpelling(server: string): string {
  return server.replace(/[^a-zA-Z0-9_-]/g, '_')
}

function showStatus($: EngineInterface, v: DriveView, options: Options): void {
  if (!v.paneOpen && v.team && options.panel === 'off') {
    $.ui.status(v.team)
    return
  }
  $.ui.status(undefined)
}

/** Finds an already-connected Won Drive MCP server before connecting the bundled one. */
async function findServer($: EngineInterface): Promise<string> {
  const names = (await $.tool.list()).filter(t => t.mcp).map(t => t.name)
  for (const name of names) {
    const server = /^mcp__(.+)__request_link$/.exec(name)?.[1]
    if (
      server &&
      names.includes(`mcp__${server}__list_teams`) &&
      names.includes(`mcp__${server}__list_projects`)
    ) {
      return server
    }
  }

  let refusal = ''
  let signedOut = false
  for (const server of SERVERS) {
    const answer = await $.mcp.connect(server)
    if (answer.isConnected) return answer.server
    if (answer.reason === 'auth') signedOut = true
    if (answer.reason !== 'unlisted') refusal ||= answer.message
  }
  if (signedOut) throw new SignInNeeded()
  throw new Error(
    refusal ||
      'Won Drive is not connected in this session. Connect Won Drive in /mcp, then press Refresh.',
  )
}

async function callMcp(
  $: EngineInterface,
  tool: string,
  args?: Record<string, unknown>,
): Promise<unknown> {
  let { server } = await read($, view)
  if (!server) {
    server = await findServer($)
    await patch($, { server })
  }
  const result = await $.mcp.call(server, tool, args)
  const text = result.content
    .filter(block => block.type === 'text')
    .map(block => block.text ?? '')
    .join('\n')
  if (result.isError) throw new Error(text || `${tool} failed.`)
  return JSON.parse(text)
}

/**
 * Reads a non-expired local Won Drive desktop OAuth token if present (read-only).
 * Returns null in pure MCP-only mode or on hosted sessions.
 */
async function readLocalBearerToken(
  $: EngineInterface,
  options: Options,
): Promise<string | null> {
  const info = await $.session.info().catch(() => undefined)
  if (info?.isHosted) return null

  const candidates: string[] = []
  if (options.authFile !== '') {
    candidates.push(options.authFile)
  } else {
    const cwd = await $.session.cwd().catch(() => undefined)
    const home =
      homeFromClaudePath(info?.transcriptPath) ??
      homeFromClaudePath($.plugin.root) ??
      homeFromClaudePath(cwd)
    if (home) {
      candidates.push(`${home}/.t3/won-drive-auth.json`, `${home}/.won/drive-auth.json`)
    }
  }

  const now = await $.clock.now()
  for (const filePath of candidates) {
    const raw = await $.fs.read(filePath).catch(() => undefined)
    if (typeof raw !== 'string') continue
    const token = readWideAccessToken(raw, now)
    if (token !== null) return token
  }
  return null
}

async function fetchJson(
  $: EngineInterface,
  url: string,
  token: string,
): Promise<unknown | null> {
  try {
    const response = await $.http.fetch(url, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/json',
      },
    })
    if (!response.ok) return null
    return JSON.parse(response.text)
  } catch {
    return null
  }
}

async function fetchTeamRepositories(
  $: EngineInterface,
  token: string | null,
): Promise<TeamRepositoryEntry[] | null> {
  if (!token) return null
  const json = await fetchJson($, TEAMS_URL, token)
  if (json === null) return null
  const entries = readTeamRepositories(json)
  return entries.length > 0 ? entries : null
}

function decodeBase64Chunks(chunks: readonly string[]): Uint8Array {
  const decoded = chunks.map(chunk => {
    const bin = atob(chunk)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return bytes
  })
  const total = decoded.reduce((sum, arr) => sum + arr.length, 0)
  const combined = new Uint8Array(total)
  let offset = 0
  for (const arr of decoded) {
    combined.set(arr, offset)
    offset += arr.length
  }
  return combined
}

function encodeBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(bin)
}

/** Fetches a small Drive image as an inline `data:` URL (staying well within the UI tree size cap). */
async function fetchImageDataUrl(
  $: EngineInterface,
  url: string,
  token: string | null,
  maxBase64Chars: number,
  types: ReadonlySet<string> = IMAGE_TYPES,
): Promise<{ dataUrl: string; aspect?: number } | null> {
  try {
    const feed = $.http.stream(
      url,
      {
        method: 'GET',
        ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
      },
      { as: 'bytes' },
    )
    const chunks: string[] = []
    let chars = 0
    for await (const chunk of feed) {
      if ('base64' in chunk && typeof chunk.base64 === 'string') {
        chars += chunk.base64.length
        if (chars > maxBase64Chars) {
          return null
        }
        chunks.push(chunk.base64)
      }
    }
    const res = await feed.result
    if (!res.ok || chunks.length === 0) return null
    const contentType = (res.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
    if (!types.has(contentType)) return null
    const bytes = decodeBase64Chunks(chunks)
    const b64 = chunks.length === 1 ? chunks[0]! : encodeBase64(bytes)
    if (b64.length > maxBase64Chars) return null
    const aspect = contentType === 'image/png' ? (pngAspectRatio(bytes) ?? undefined) : undefined
    return { dataUrl: `data:${contentType};base64,${b64}`, aspect }
  } catch {
    return null
  }
}

async function fetchTeamCard(
  $: EngineInterface,
  team: string,
  token: string | null,
): Promise<TeamCard | null> {
  if (!token) return null
  const json = await fetchJson($, `${TEAM_CARD_URL}?team=${encodeURIComponent(team)}`, token)
  return json === null ? null : readTeamCard(json)
}

async function tryMcp(
  $: EngineInterface,
  tool: string,
  args: Record<string, unknown>,
): Promise<unknown | null> {
  try {
    return await callMcp($, tool, args)
  } catch {
    return null
  }
}

type ChatRead = { chat?: TeamChat; chatNote?: string }
type ChatReadOptions = { cursor?: string; knownThreads?: Record<string, string>; expandAt?: string }

/**
 * Reads a team's Team channel. A team with no channel, and a Drive that does not have the tool, read as nothing.
 * Null when the read failed for a passing reason (a busy Slack, a read a moment ago): what is shown stays.
 */
async function readTeamChat(
  $: EngineInterface,
  team: string,
  options: ChatReadOptions = {},
): Promise<ChatRead | null> {
  try {
    const args: Record<string, unknown> = {
      team,
      ...(options.cursor ? { cursor: options.cursor } : {}),
      ...(options.knownThreads ? { knownThreads: options.knownThreads } : {}),
      ...(options.expandAt ? { expandAt: options.expandAt } : {}),
    }
    const answer = await callMcp($, 'read_team_channel', args)
    const chat = readChat(answer)
    if (chat !== null) return { chat }
    const state = (answer as { state?: unknown } | null)?.state
    return state === 'outside' ? { chatNote: CHAT_OUTSIDE } : {}
  } catch (error) {
    const said = reason(error)
    if (said.startsWith(CHAT_CONSENT_REFUSAL)) return { chatNote: CHAT_SIGN_IN }
    // A Drive with no channel tool has no channel to show; any other failure is a read to try again.
    return /^Unknown tool\b/.test(said) ? {} : null
  }
}

/** Reads the shown team's channel again and draws it, unless the person picked another team meanwhile. */
async function refreshChat(
  $: EngineInterface,
  team: string,
  options: { expandAt?: string; scrollToEnd?: boolean } = {},
): Promise<void> {
  const before = await read($, view)
  const sameTeam = before.team === team
  const priorChat = sameTeam ? before.chat : undefined
  const next = await readTeamChat($, team, {
    ...(priorChat?.cursor ? { cursor: priorChat.cursor } : {}),
    ...(knownChatThreads(priorChat) ? { knownThreads: knownChatThreads(priorChat) } : {}),
    ...(options.expandAt ? { expandAt: options.expandAt } : {}),
  })
  if (next === null) return
  await update($, view, now => {
    if (now.team !== team) return now
    const mergedChat = next.chat ? mergeChatThreads(now.chat, next.chat) : undefined
    return {
      ...now,
      chat: mergedChat,
      chatNote: next.chatNote,
    }
  })
  if (options.scrollToEnd) {
    await $.ui.scroll({ in: PANE, to: 'end' }).catch(() => undefined)
  }
}

const SCROLL_TRACE_KEY = 'scrollTrace'
const SCROLL_TRACE_MAX = 200
type ScrollTraceEntry = Record<string, string | number | boolean | undefined>
const scrollTrace: { entries: ScrollTraceEntry[]; pending: boolean } = { entries: [], pending: false }

/**
 * Keeps the pane's last scroll moves and the offsets the app asked with in this plugin's own store, numbers only,
 * so a window that jumped can be read back afterwards. Nothing leaves the machine.
 */
function traceScroll($: EngineInterface, entry: ScrollTraceEntry): void {
  scrollTrace.entries.push({ at: Date.now(), ...entry })
  if (scrollTrace.entries.length > SCROLL_TRACE_MAX) scrollTrace.entries.splice(0, scrollTrace.entries.length - SCROLL_TRACE_MAX)
  if (scrollTrace.pending) return
  scrollTrace.pending = true
  $.clock.after(500, () => {
    scrollTrace.pending = false
    void $.store.set(SCROLL_TRACE_KEY, { at: Date.now(), entries: scrollTrace.entries }).catch(() => undefined)
  })
}

const SCROLL_HEAL_KEY = 'scrollHeal'
/** A move back up this soon after a move down is not a person's: a hand cannot turn a wheel round within it. */
const THROWN_BACK_MS = 60
const THROWN_BACK_WITHIN_MS = 10_000
type ThrownBack = { at: number; level: number; from: number; to: number }
const heal: { level: 1 | 2 | 3; exhausted: boolean; thrown: ThrownBack[]; loaded: boolean } = {
  level: 1,
  exhausted: false,
  thrown: [],
  loaded: false,
}
let lastPersonMove: { at: number; by: number; offset: number } | undefined

/** Reads back which header this machine's app was last found to scroll under. */
async function loadHeal($: EngineInterface): Promise<void> {
  if (heal.loaded) return
  heal.loaded = true
  const saved = (await $.store.get(SCROLL_HEAL_KEY).catch(() => undefined)) as
    | { level?: unknown; exhausted?: unknown; thrown?: unknown }
    | undefined
  if (saved && (saved.level === 1 || saved.level === 2 || saved.level === 3)) heal.level = saved.level
  if (saved && saved.exhausted === true) heal.exhausted = true
  if (saved && Array.isArray(saved.thrown)) heal.thrown = (saved.thrown as ThrownBack[]).slice(-40)
  if ((await read($, view)).headerLevel !== heal.level) await patch($, { headerLevel: heal.level })
}

/**
 * The app has been seen throwing the pane's window back to its top a frame after a move down. Seen twice running
 * under one header, the next plainer header is drawn; with none left the whole header returns and no more is tried.
 */
async function noteThrownBack($: EngineInterface, from: number, to: number): Promise<void> {
  await loadHeal($)
  const at = Date.now()
  heal.thrown.push({ at, level: heal.level, from, to })
  if (heal.thrown.length > 40) heal.thrown.splice(0, heal.thrown.length - 40)
  const running = heal.thrown.filter(t => t.level === heal.level && at - t.at <= THROWN_BACK_WITHIN_MS).length
  if (!heal.exhausted && running >= 2) {
    if (heal.level < 3) heal.level = (heal.level + 1) as 2 | 3
    else {
      heal.level = 1
      heal.exhausted = true
    }
    await patch($, { headerLevel: heal.level, teamPickerOpen: false })
  }
  await $.store
    .set(SCROLL_HEAL_KEY, { level: heal.level, exhausted: heal.exhausted, thrown: heal.thrown })
    .catch(() => undefined)
}

let chatWatch: { cancel: () => void } | undefined

/** While the pane shows a team's channel, reads it again twice a minute. Another part of the pane shown, nothing is read. */
function watchChat($: EngineInterface, team: string): void {
  chatWatch?.cancel()
  let asking = false
  const watch = $.clock.every(CHAT_CHECK_MS, () => {
    if (asking) return
    asking = true
    void (async () => {
      const shown = await read($, view)
      if (shown.team !== team || (!shown.chat && !shown.chatNote)) return watch.cancel()
      if (!shown.paneOpen || shown.chatSending || shownTab(shown) !== 'chat') return
      await refreshChat($, team)
    })().finally(() => {
      asking = false
    })
  })
  chatWatch = watch
}

function isDarkThemeValue(value: unknown): boolean {
  return !(typeof value === 'string' && value.toLowerCase().startsWith('light'))
}

async function readDarkMode($: EngineInterface): Promise<boolean> {
  try {
    const rows = await $.config.list()
    const theme = rows.find(row => row.key === 'theme')
    return theme ? isDarkThemeValue(theme.value) : true
  } catch {
    return true
  }
}

async function readPanelChatToken($: EngineInterface): Promise<string | null> {
  const saved = await $.store.get(PANEL_TOKEN_KEY).catch(() => undefined)
  return typeof saved === 'string' && /^[A-Za-z0-9_-]{43}$/.test(saved) ? saved : null
}

let panelAuthWatch: { cancel: () => void } | undefined

function cancelPanelChatAuth($: EngineInterface): Promise<DriveView> {
  panelAuthWatch?.cancel()
  panelAuthWatch = undefined
  return patch($, { panelAuthUrl: undefined, panelAuthError: undefined })
}

/** Starts browser approval for a plugin-isolated human chat token (stored only in `$.store`, never exposed to LLMs). */
async function startPanelChatAuth($: EngineInterface): Promise<void> {
  panelAuthWatch?.cancel()
  panelAuthWatch = undefined
  await patch($, { panelAuthError: undefined })
  try {
    const res = await $.http.fetch(PANEL_AUTH_START_URL, { method: 'POST' })
    const data = JSON.parse(res.text) as { verifyUrl?: unknown; pollToken?: unknown; error?: unknown }
    if (!res.ok || typeof data.verifyUrl !== 'string' || typeof data.pollToken !== 'string') {
      await patch($, { panelAuthError: typeof data.error === 'string' ? data.error : 'Could not start panel sign-in.' })
      return
    }
    if (!data.verifyUrl.startsWith(`${DRIVE_ORIGIN}/oauth/panel?`)) {
      await patch($, { panelAuthError: 'Unexpected approval URL from Drive.' })
      return
    }
    const pollToken = data.pollToken
    await patch($, { panelAuthUrl: data.verifyUrl, panelAuthError: undefined })

    let polling = false
    let attempts = 0
    const watch = $.clock.every(PANEL_AUTH_POLL_MS, () => {
      if (polling) return
      polling = true
      attempts += 1
      void (async () => {
        if (attempts > 300) {
          watch.cancel()
          await patch($, { panelAuthUrl: undefined, panelAuthError: 'Approval timed out. Click Enable chat to try again.' })
          return
        }
        const pollRes = await $.http.fetch(PANEL_AUTH_POLL_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ pollToken }),
        })
        const pollData = JSON.parse(pollRes.text) as { status?: unknown; token?: unknown; error?: unknown }
        if (pollData.status === 'approved' && typeof pollData.token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(pollData.token)) {
          watch.cancel()
          panelAuthWatch = undefined
          await $.store.set(PANEL_TOKEN_KEY, pollData.token)
          await patch($, { panelChatReady: true, panelAuthUrl: undefined, panelAuthError: undefined })
          return
        }
        if (pollData.status === 'expired' || pollData.status === 'full' || pollRes.status >= 400) {
          watch.cancel()
          panelAuthWatch = undefined
          await patch($, {
            panelAuthUrl: undefined,
            panelAuthError:
              typeof pollData.error === 'string'
                ? pollData.error
                : 'Sign-in link expired. Click Enable chat to try again.',
          })
        }
      })()
        .catch(() => undefined)
        .finally(() => {
          polling = false
        })
    })
    panelAuthWatch = watch
  } catch (error) {
    await patch($, { panelAuthError: reason(error) })
  }
}

/** Sends what the person typed in the pane to the shown team's channel, then reads the channel again. */
async function sendChat($: EngineInterface, typed: string): Promise<void> {
  const body = typed.trim()
  const shown = await read($, view)
  const team = shown.team
  const viaMcp = Boolean(shown.chat?.sends && shown.chat.writes)
  const viaPanel = Boolean(!viaMcp && shown.chat?.writes && shown.panelChatReady)
  if (body === '' || !team || shown.chatSending || (!viaMcp && !viaPanel)) return
  await patch($, { chatSending: true, chatError: undefined })
  try {
    if (viaMcp) {
      await callMcp($, SEND_TOOL, { team, text: body })
    } else {
      const token = await readPanelChatToken($)
      if (!token) {
        await patch($, { panelChatReady: false, chatError: 'Enable chat in the panel to send messages.' })
        return
      }
      const res = await $.http.fetch(PANEL_CHANNEL_POST_URL, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ team, text: body }),
      })
      if (res.status === 401) {
        await $.store.set(PANEL_TOKEN_KEY, '')
        await patch($, {
          panelChatReady: false,
          chatError: 'Panel chat sign-in expired. Click Enable chat to reconnect.',
        })
        return
      }
      if (!res.ok) {
        let message = 'Could not send message.'
        try {
          const err = JSON.parse(res.text) as { error?: unknown }
          if (typeof err.error === 'string' && err.error.trim() !== '') message = err.error
        } catch {
          // ignore non-JSON body
        }
        await patch($, { chatError: message })
        return
      }
    }
    await update($, view, now => ({ ...now, chatSent: (now.chatSent ?? 0) + 1 }))
    await refreshChat($, team, { scrollToEnd: true })
  } catch (error) {
    await patch($, { chatError: reason(error) })
  } finally {
    await patch($, { chatSending: false })
  }
}

/** Sends a human-typed reply directly inside a Slack thread using the plugin-private panel token and signed replyToken. */
async function replyChat(
  $: EngineInterface,
  parentAt: string,
  replyToken: string,
  typed: string,
): Promise<void> {
  const body = typed.trim()
  const shown = await read($, view)
  const team = shown.team
  if (body === '' || !team || !replyToken || shown.chatReplySending || !shown.chat?.writes || !shown.panelChatReady) {
    return
  }
  await patch($, { chatReplySending: true, chatReplyError: undefined })
  try {
    const token = await readPanelChatToken($)
    if (!token) {
      await patch($, { panelChatReady: false, chatReplyError: 'Enable chat in the panel to reply in threads.' })
      return
    }
    const res = await $.http.fetch(PANEL_CHANNEL_POST_URL, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ team, text: body, replyToken }),
    })
    if (res.status === 401) {
      await $.store.set(PANEL_TOKEN_KEY, '')
      await patch($, {
        panelChatReady: false,
        chatReplyError: 'Panel chat sign-in expired. Click Enable chat to reconnect.',
      })
      return
    }
    if (!res.ok) {
      let message = 'Could not send reply.'
      try {
        const err = JSON.parse(res.text) as { error?: unknown }
        if (typeof err.error === 'string' && err.error.trim() !== '') message = err.error
      } catch {
        // ignore non-JSON body
      }
      await patch($, { chatReplyError: message })
      return
    }
    await update($, view, now => ({ ...now, chatReplySent: (now.chatReplySent ?? 0) + 1 }))
    await refreshChat($, team, { expandAt: parentAt })
  } catch (error) {
    await patch($, { chatReplyError: reason(error) })
  } finally {
    await patch($, { chatReplySending: false })
  }
}

/** Draws each source with Drive's logo for its provider: one read of Drive's public logo list, then each logo once. */
async function loadSourceLogos($: EngineInterface, team: string, sources: readonly string[]): Promise<void> {
  if (sources.length === 0) return
  try {
    const listed = await $.http.fetch(`${DRIVE_ORIGIN}/connections/logos.json`, {
      method: 'GET',
      headers: { accept: 'application/json' },
    })
    if (!listed.ok) return
    const logos = readProviderLogos(JSON.parse(listed.text))
    const files = new Map<string, string>()
    for (const source of sources) {
      const file = sourceLogoFile(source, logos)
      if (file) files.set(source, file)
    }
    const drawn = new Map<string, Promise<string | null>>()
    const pairs = await Promise.all(
      [...files].map(async ([source, file]) => {
        if (!drawn.has(file)) {
          drawn.set(
            file,
            fetchImageDataUrl($, `${DRIVE_ORIGIN}/connections/${file}`, null, SOURCE_LOGO_MAX_CHARS, LOGO_TYPES).then(
              image => image?.dataUrl ?? null,
            ),
          )
        }
        return [source, await drawn.get(file)!] as const
      }),
    )
    const sourceLogos = Object.fromEntries(pairs.filter((pair): pair is readonly [string, string] => pair[1] !== null))
    await update($, view, now => (now.team === team ? { ...now, sourceLogos } : now))
  } catch {
    // Unread, each source keeps its monogram.
  }
}

/** Loads a team's full Build 28 panel: card, sources, MTD Shopify sales, Roadmap goals & activity, Projects. */
async function loadTeamData(
  $: EngineInterface,
  team: string,
  options: Options,
  token?: string | null,
): Promise<void> {
  const updated = await patch($, {
    status: 'loading',
    error: undefined,
    team,
    card: undefined,
    mastheadDataUrl: undefined,
    logoDataUrl: undefined,
    logoAspect: undefined,
    agentAvatarDataUrl: undefined,
    sources: [],
    sourceLogos: undefined,
    sales: undefined,
    salesError: undefined,
    salesWindow: undefined,
    scorecard: undefined,
    expandedScorecardSection: undefined,
    goals: [],
    activity: [],
    projects: [],
    expandedGoalId: undefined,
    showAllDecisions: false,
    chat: undefined,
    chatNote: undefined,
    chatError: undefined,
    chatSending: false,
    chatReplyError: undefined,
    chatReplySending: false,
    chatLimit: undefined,
    expandedChatAt: undefined,
  })
  showStatus($, updated, options)
  chatWatch?.cancel()

  const bearer = token === undefined ? await readLocalBearerToken($, options) : token

  try {
    const [mcpCardAnswer, restCard, projectsAnswer, sourcesAnswer, chatAnswer] = await Promise.all([
      tryMcp($, 'read_team_card', { team, images: true }),
      fetchTeamCard($, team, bearer),
      callMcp($, 'list_projects', { team }) as Promise<{ projects?: Project[] }>,
      tryMcp($, 'list_sources', { team }),
      readTeamChat($, team),
    ])

    // Abort stale write if the user picked another team mid-flight.
    if ((await read($, view)).team !== team) return

    const mcpCard = readTeamCard(mcpCardAnswer)
    const mcpImages = readTeamCardImages(mcpCardAnswer)
    const card = mcpCard ?? restCard

    const projects = projectsAnswer.projects ?? []
    const roadmapSlug =
      projects.find(
        p => p.project.toLowerCase() === ROADMAP_PROJECT || p.title.toLowerCase() === ROADMAP_PROJECT,
      )?.project ?? ROADMAP_PROJECT
    const scorecardSlug =
      projects.find(
        p =>
          p.project.toLowerCase() === SCORECARD_PROJECT ||
          p.title.toLowerCase() === SCORECARD_PROJECT,
      )?.project ?? null

    const sources =
      card !== null && card.sources.length > 0
        ? card.sources
        : readSourceNames(sourcesAnswer)

    const shopifySource =
      findShopifySource(sourcesAnswer) ??
      (sources.some(source => source.toLowerCase() === STORE_SOURCE) ? STORE_SOURCE : null)

    const logoUrl =
      !mcpImages.logoDataUrl && bearer && card?.logo?.image
        ? `${TEAM_IMAGE_URL}?team=${encodeURIComponent(team)}&image=${encodeURIComponent(card.logo.image)}`
        : null
    const avatarUrl =
      !mcpImages.avatarDataUrl && bearer && card?.agent?.portrait
        ? `${TEAM_IMAGE_URL}?team=${encodeURIComponent(team)}&image=${encodeURIComponent(card.agent.portrait)}`
        : !mcpImages.avatarDataUrl && card?.agent?.avatar?.startsWith('/')
          ? `${DRIVE_ORIGIN}${card.agent.avatar}`
          : null
    const avatarNeedsAuth = Boolean(bearer && card?.agent?.portrait)

    const readScorecard = async () => {
      if (!scorecardSlug) return undefined
      const outline = await tryMcp($, 'read_project', { team, project: scorecardSlug })
      if (!outline) return undefined
      const sections = findScorecardSections(outline)
      const [scorecardRes, monthlyRes, trafficRes, pipelineRes, openWorkRes] = await Promise.all([
        sections.scorecard
          ? tryMcp($, 'read_project_section', { team, project: scorecardSlug, section: sections.scorecard })
          : null,
        sections.monthly
          ? tryMcp($, 'read_project_section', { team, project: scorecardSlug, section: sections.monthly })
          : null,
        sections.trafficSources
          ? tryMcp($, 'read_project_section', { team, project: scorecardSlug, section: sections.trafficSources })
          : null,
        sections.pipeline
          ? tryMcp($, 'read_project_section', { team, project: scorecardSlug, section: sections.pipeline })
          : null,
        sections.openWork
          ? tryMcp($, 'read_project_section', { team, project: scorecardSlug, section: sections.openWork })
          : null,
      ])
      return (
        readTeamScorecard({
          scorecard: scorecardRes,
          monthly: monthlyRes,
          trafficSources: trafficRes,
          pipeline: pipelineRes,
          openWork: openWorkRes,
        }) ?? undefined
      )
    }

    const nowMs = await $.clock.now().catch(() => Date.now())
    const todayIso = new Date(nowMs).toISOString().slice(0, 10)
    const bounds = ytdDateBounds(todayIso)

    let salesError: string | undefined
    const [
      goalsAnswer,
      activityAnswer,
      salesAnswer,
      priorSalesAnswer,
      sessionsAnswer,
      priorSessionsAnswer,
      currencyAnswer,
      scorecard,
      logoImg,
      avatarImg,
    ] = await Promise.all([
      tryMcp($, 'read_project_records', {
        team,
        project: roadmapSlug,
        collection: ROADMAP_GOALS,
      }),
      tryMcp($, 'read_project_records', {
        team,
        project: roadmapSlug,
        collection: ROADMAP_ACTIVITY,
      }),
      shopifySource !== null
        ? callMcp($, 'read_source', {
            team,
            source: shopifySource,
            read: STORE_READ,
            arguments: { query: STORE_DAYS_QUERY, from: bounds.currentFrom, to: bounds.currentTo },
          }).catch(err => {
            salesError = reason(err)
            return null
          })
        : null,
      shopifySource !== null
        ? tryMcp($, 'read_source', {
            team,
            source: shopifySource,
            read: STORE_READ,
            arguments: { query: STORE_DAYS_QUERY, from: bounds.priorFrom, to: bounds.priorTo },
          })
        : null,
      shopifySource !== null
        ? tryMcp($, 'read_source', {
            team,
            source: shopifySource,
            read: STORE_READ,
            arguments: { query: STORE_SESSIONS_QUERY, from: bounds.currentFrom, to: bounds.currentTo },
          })
        : null,
      shopifySource !== null
        ? tryMcp($, 'read_source', {
            team,
            source: shopifySource,
            read: STORE_READ,
            arguments: { query: STORE_SESSIONS_QUERY, from: bounds.priorFrom, to: bounds.priorTo },
          })
        : null,
      shopifySource !== null
        ? tryMcp($, 'read_source', {
            team,
            source: shopifySource,
            read: STORE_CURRENCY_READ,
            arguments: { query: STORE_CURRENCY_QUERY },
          })
        : null,
      readScorecard(),
      logoUrl ? fetchImageDataUrl($, logoUrl, bearer, MAX_LOGO_B64) : null,
      avatarUrl
        ? fetchImageDataUrl($, avatarUrl, avatarNeedsAuth ? bearer : null, MAX_AVATAR_B64)
        : null,
    ])

    if ((await read($, view)).team !== team) return

    const goals = readGoals(goalsAnswer)
    const activity = readActivity(activityAnswer)
    const sales =
      readSales(
        salesAnswer,
        readCurrency(currencyAnswer),
        priorSalesAnswer,
        sessionsAnswer,
        priorSessionsAnswer,
      ) ?? undefined

    // One failed read of the channel must not take the Chat tab away: read it once more, then say it did not load.
    const chat = chatAnswer ?? (await readTeamChat($, team))
    if ((await read($, view)).team !== team) return
    const ready = await patch($, {
      status: 'ready',
      card: card ?? undefined,
      mastheadDataUrl: mcpImages.mastheadDataUrl,
      logoDataUrl: mcpImages.logoDataUrl ?? logoImg?.dataUrl,
      logoAspect: mcpImages.logoAspect ?? logoImg?.aspect,
      agentAvatarDataUrl: mcpImages.avatarDataUrl ?? avatarImg?.dataUrl,
      sources,
      sales,
      salesError: sales === undefined ? salesError : undefined,
      scorecard,
      goals,
      activity,
      projects,
      chat: chat?.chat,
      chatNote: chat === null ? CHAT_UNREAD : chat.chatNote,
    })
    showStatus($, ready, options)
    if (ready.chat || ready.chatNote) watchChat($, team)
    void loadSourceLogos($, team, sources)
  } catch (error) {
    if ((await read($, view)).team === team) {
      await patch($, { status: 'error', error: reason(error) })
    }
  }
}

/**
 * Loads the user's teams, resolves repository auto-linking (ADR 0119), and loads the active team.
 * When `background` is true (session.start), auto-opens for single-team accounts and matched
 * repositories, while staying silent on unlisted personal repositories or ambiguous multi-team sessions.
 */
async function load(
  $: EngineInterface,
  options: Options,
  mode: { background: boolean; requestedTeam?: string },
): Promise<void> {
  if (!mode.background) {
    await patch($, { status: 'loading', error: undefined, server: undefined })
  }

  try {
    const [repo, bearer] = await Promise.all([
      $.session.repo().catch(() => null),
      readLocalBearerToken($, options),
    ])
    const repoKey = normalizeRemoteUrl(repo?.remote) ?? undefined

    const repoTeams = await fetchTeamRepositories($, bearer)
    const matchedTeam =
      repoTeams !== null ? (driveTeamForRepository(repoKey, repoTeams) ?? undefined) : undefined

    // When Drive lists team repositories and this folder is an unlisted git repo, stay silent (ADR 0119).
    const unlistedRepo =
      repoKey !== undefined &&
      repoTeams !== null &&
      repoTeams.some(entry => entry.repositories.length > 0) &&
      !matchedTeam

    if (mode.background && unlistedRepo) {
      await patch($, { repoKey, matchedTeam: undefined })
      return
    }

    const teams =
      repoTeams !== null
        ? repoTeams.map(entry => entry.name)
        : (((await callMcp($, 'list_teams')) as { teams?: string[] }).teams ?? [])

    const singleTeam = teams.length === 1
    if (mode.background && !matchedTeam && !singleTeam) {
      await patch($, { repoKey, matchedTeam: undefined, teams })
      return
    }

    const stored = await $.store.get(TEAM_KEY)
    const current = (await read($, view)).team
    const picked = [mode.requestedTeam, matchedTeam, stored, current, teams[0]].find(
      (name): name is string => typeof name === 'string' && teams.includes(name),
    )

    const nextView = await patch($, {
      status: 'ready',
      repoKey,
      matchedTeam,
      teams,
      team: picked,
      locked: options.lockByDefault,
    })
    showStatus($, nextView, options)

    if (mode.background && options.panel === 'auto' && picked && (matchedTeam || singleTeam)) {
      const opened = await $.ui.open({ id: PANE, title: TITLE })
      if (opened.isPlaced) {
        await patch($, { paneOpen: true })
      }
    }

    if (picked) {
      await loadTeamData($, picked, options, bearer)
    }
  } catch (error) {
    // A connection that waits on sign-in is said at once, even on launch: nothing else here works until then.
    if (error instanceof SignInNeeded) {
      await patch($, { status: 'error', error: SIGN_IN })
      if (mode.background && options.panel === 'auto') {
        const opened = await $.ui.open({ id: PANE, title: TITLE })
        if (opened.isPlaced) await patch($, { paneOpen: true })
      }
      awaitSignIn($, options)
      return
    }
    if (!mode.background) {
      await patch($, { status: 'error', error: reason(error) })
    }
  }
}

let signInWatch: { cancel: () => void } | undefined

/** While the pane shows the sign-in step, asks every few seconds whether the person has signed in, and loads when they have. */
function awaitSignIn($: EngineInterface, options: Options): void {
  signInWatch?.cancel()
  let asking = false
  const watch = $.clock.every(SIGN_IN_CHECK_MS, () => {
    if (asking) return
    asking = true
    void (async () => {
      const shown = await read($, view)
      if (shown.status !== 'error' || shown.error !== SIGN_IN) return watch.cancel()
      const signedIn = await findServer($).then(
        () => true,
        () => false,
      )
      if (!signedIn) return
      watch.cancel()
      await load($, options, { background: false })
    })().finally(() => {
      asking = false
    })
  })
  signInWatch = watch
}

async function reportTurnUsage(
  $: EngineInterface,
  options: Options,
  turn: {
    turnId: string
    model: string
    inputTokens: number
    outputTokens: number
    cachedInputTokens?: number
    cacheCreationTokens?: number
  },
): Promise<void> {
  if (!options.reportUsage) return
  const token = await readLocalBearerToken($, options)
  if (!token) return

  const [sessionId, current, messages] = await Promise.all([
    $.session.id().catch(() => ''),
    read($, view),
    $.session.messages({ last: 20 }).catch(() => []),
  ])
  if (!sessionId) return

  const firstUserText = Array.isArray(messages)
    ? messages.find(m => m.role === 'user' && m.text.trim() !== '')?.text
    : undefined

  const payload = buildUsagePayload({
    sessionId,
    turnId: turn.turnId,
    team: current.team,
    model: turn.model,
    inputTokens: turn.inputTokens,
    outputTokens: turn.outputTokens,
    cachedInputTokens: turn.cachedInputTokens,
    cacheCreationTokens: turn.cacheCreationTokens,
    title: firstUserText,
    repository: current.repoKey,
  })
  if (payload === null) return

  await $.http
    .fetch(USAGE_URL, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
    .catch(() => undefined)
}

export const register: Register = (on, rawOptions) => {
  const options = parseOptions(rawOptions)

  // Fail-closed team lock: while locked, the model's Drive MCP calls reach `team` alone.
  on('tool.call', async ($, e, next) => {
    const name = /^mcp__(.+)__([a-z_]+)$/.exec(String(e.tool))
    if (!name) return next(e)
    // On every server and whatever the lock: the model sends no message to a team's people.
    if (name[2] === SEND_TOOL) return { deny: SEND_REFUSAL }
    const v = await read($, view)
    if (!v.locked || !v.team || !v.server) return next(e)
    const [, server, tool] = name
    if (server !== toolSpelling(v.server)) return next(e)

    const refusal = `This session is locked to the team "${v.team}". Pick another team in the Won Drive pane to work there.`
    if (tool === 'list_teams') return { deny: refusal }
    if (!tool || !TEAM_TOOLS.has(tool)) return next(e)
    const asked = (e as { team?: unknown }).team
    if (asked === undefined) return next({ ...e, team: v.team } as typeof e)
    return asked === v.team ? next(e) : { deny: refusal }
  }).catch(($, e, next) =>
    next.called
      ? next(e)
      : { deny: `${$.plugin.name}: its check of this call failed, so the call was refused.` },
  )

  on('config.set', { key: 'theme' }, async ($, e, next) => {
    await patch($, { darkMode: isDarkThemeValue((e as { value?: unknown }).value) })
    return next(e)
  }).catch(($, e, next) => (next.called ? undefined : next(e)))

  on('session.start', async ($, e, next) => {
    const [darkMode, panelToken] = await Promise.all([
      readDarkMode($),
      readPanelChatToken($),
      $.command.register({
        name: 'drive',
        description: 'Open your Won Drive team panel',
      }),
      $.command.register({
        name: 'drive-build',
        description: 'Build or edit a page in Won Drive',
        argumentHint: '[what to build or edit]',
      }),
    ])
    await patch($, { darkMode, panelChatReady: panelToken !== null })
    await loadHeal($).catch(() => undefined)

    // Non-blocking auto-open on launch (single-team accounts and matched repos).
    if (options.panel === 'auto') {
      void load($, options, { background: true })
    }
    return next(e)
  })

  on('command.run', { command: 'drive-build' }, async ($, e) => {
    const { team, server } = await read($, view)
    // Nothing is built while the connection waits on sign-in: say so before Claude plans a page it cannot save.
    const signedOut = server ? false : await findServer($).then(() => false, error => error instanceof SignInNeeded)
    if (signedOut) return { text: SIGN_IN, isTextDisplayOnly: true }
    const request = (e.args ?? '').trim()
    const scope = team ? ` for the Won Drive team "${team}"` : ' in Won Drive'
    const prompt = request
      ? `Use the won-drive:drive-build skill to build or edit a Drive page${scope}: ${request}`
      : `Use the won-drive:drive-build skill to help me build or edit a Drive page${scope}. First inspect our existing Projects and sources, then ask what page or edit I'd like to create.`
    // Submit after command.run returns so prompt.submit never waits on the command's own turn.
    void $.clock.after(0, () => {
      void $.prompt.submit({ text: prompt, asUser: true })
    })
    return {
      text: request ? `Building in Drive: ${request}` : 'Ready to build in Drive.',
      isTextDisplayOnly: true,
    }
  })

  on('command.run', { command: 'drive' }, async ($, e) => {
    if (options.panel === 'off') {
      return { text: 'Won Drive panel is disabled in plugin settings (panel: off).' }
    }
    const requested = (e.args ?? '').trim()
    const opened = await $.ui.open({ id: PANE, title: TITLE })
    const panes = await $.ui.panes().catch(() => [])
    const isPresent = opened.isPlaced || panes.some(p => p.id === PANE)
    if (!isPresent) {
      return { text: `Won Drive pane could not be placed (${opened.isPlaced ? '' : opened.reason}).` }
    }
    await patch($, { paneOpen: true })
    if (requested !== '') {
      await $.store.set(TEAM_KEY, requested)
      await load($, options, { background: false, requestedTeam: requested })
      const current = await read($, view)
      if (current.team !== requested) {
        return {
          text: `Team "${requested}" was not found. Available: ${current.teams.join(', ') || 'none'}.`,
        }
      }
      return { text: `Won Drive opened for ${current.team}.` }
    }
    if ((await read($, view)).status === 'idle') {
      void load($, options, { background: false })
    }
    return { text: 'Won Drive opened.' }
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) {
      const updated = await patch($, { paneOpen: false })
      showStatus($, updated, options)
    }
    return next(e)
  }).catch(($, e, next) => (next.called ? undefined : next(e)))

  // Optional staff coding usage + work reporting (ADRs 0115 & 0117) on main-loop turn end.
  on('turn.complete', ($, e, next) => {
    if (e.agentId === undefined && e.usage !== undefined) {
      void reportTurnUsage($, options, {
        turnId: e.turnId,
        model: e.usage.model,
        inputTokens: e.usage.input_tokens,
        outputTokens: e.usage.output_tokens,
        cachedInputTokens: e.usage.cache_read_input_tokens,
        cacheCreationTokens: e.usage.cache_creation_input_tokens,
      })
    }
    return next(e)
  })

  // Compact AbovePrompt bar when a team is active and the pane is closed.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (options.panel === 'off' || e.props.hasSurvey || e.props.isCollapsed) {
      return next(e)
    }
    const [v, panes] = await Promise.all([read($, view), $.ui.panes().catch(() => [])])
    const isPaneShown = v.paneOpen || panes.some(p => p.id === PANE && p.isShown)
    if (isPaneShown || !v.team) return next(e)

    const { Box, Text, Button } = $.ui.resolve(e)
    return barView({ Box, Text, Button }, v, async () => {
      const opened = await $.ui.open({ id: PANE, title: TITLE })
      if (opened.isPlaced) await patch($, { paneOpen: true })
    })
  })

  // The person's scrolling is the engine's to land: every move is passed on as asked, and only noted.
  on('ui.scroll', { requestId: PANE }, async ($, e, next) => {
    const at = Date.now()
    const result = await next(e)
    traceScroll($, {
      kind: e.origin.kind,
      offset: e.offset,
      by: e.by,
      bodyRows: e.bodyRows,
      contentRows: e.contentRows,
      deny: result.deny,
      header: heal.level,
    })
    if (e.origin.kind === 'person') {
      const before = lastPersonMove
      lastPersonMove = { at, by: e.by, offset: e.offset }
      if (before && before.by > 0 && e.by < 0 && at - before.at <= THROWN_BACK_MS) {
        await noteThrownBack($, before.offset, e.offset).catch(() => undefined)
      }
    }
    return result
  })

  // Where the keyboard goes in the pane is the engine's too: noted beside the moves, never changed.
  on('ui.focus', { requestId: PANE }, async ($, e, next) => {
    const result = await next(e)
    traceScroll($, { kind: 'focus', origin: e.origin.kind, element: e.element, plugin: e.plugin, deny: result.deny })
    return result
  })

  // Full Build 28 parity Pane (dock/inline) + compact Desktop widget.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const table = $.ui.resolve(e)
    const v = await read($, view)
    if (e.surface === 'desktop') {
      traceScroll($, {
        kind: 'ask',
        offset: e.props.scroll.offset,
        bodyRows: e.props.scroll.bodyRows,
        isFocused: e.props.isFocused,
        tab: shownTab(v),
      })
    }
    const kit = {
      Box: table.Box,
      Text: table.Text,
      Button: table.Button,
      Link: table.Link,
      Input: table.Input,
      Markdown: table.Markdown,
      // `ui.resolve` fills omitted elements with fragment stubs; only pass Svg on surfaces that draw it.
      ...(e.surface !== 'terminal' && 'Svg' in table ? { Svg: table.Svg } : {}),
    }

    const actions = {
      onRefresh: () => load($, options, { background: false }),
      onToggleTeamPicker: async () => {
        await update($, view, now => ({ ...now, teamPickerOpen: !now.teamPickerOpen }))
      },
      onSelectTeam: async (team: string) => {
        if (v.teamPickerOpen) await patch($, { teamPickerOpen: false })
        if (!team || team === v.team) return
        await $.store.set(TEAM_KEY, team)
        await loadTeamData($, team, options)
      },
      onToggleGoal: async (goalId: string) => {
        await update($, view, now => ({
          ...now,
          expandedGoalId: now.expandedGoalId === goalId ? undefined : goalId,
        }))
      },
      onToggleAllDecisions: async () => {
        await update($, view, now => ({ ...now, showAllDecisions: !now.showAllDecisions }))
      },
      onToggleScorecardSection: async (section: string) => {
        await update($, view, now => ({
          ...now,
          expandedScorecardSection: now.expandedScorecardSection === section ? undefined : section,
        }))
      },
      onSelectTab: async (tab: DriveTab) => {
        const picked = await patch($, { tab, chatLimit: undefined })
        // The channel is read only while it is shown, so what it shows first is read now.
        if (tab === 'chat' && picked.team && shownTab(picked) === 'chat') {
          await refreshChat($, picked.team, { scrollToEnd: true })
          return
        }
        // Chat leaves the window following its end; every other part starts at its top, which also lets go of that.
        await $.ui.scroll({ in: PANE, to: 'start' }).catch(() => undefined)
      },
      onToggleThread: async (at: string) => {
        const updated = await update($, view, now => ({
          ...now,
          expandedChatAt: now.expandedChatAt === at ? undefined : at,
          chatReplyError: undefined,
        }))
        if (updated.expandedChatAt === at && updated.team) {
          const target = updated.chat?.messages.find(message => message.at === at)
          if (target && target.replies > 0 && target.thread.length === 0) {
            await refreshChat($, updated.team, { expandAt: at })
          }
        }
      },
      onShowEarlierChat: async () => {
        await update($, view, now => ({
          ...now,
          chatLimit: (now.chatLimit ?? 6) + 10,
        }))
      },
      onResetChatLimit: async () => {
        await patch($, { chatLimit: undefined })
      },
      onEnablePanelChat: () => startPanelChatAuth($),
      onCancelPanelChat: async () => {
        await cancelPanelChatAuth($)
      },
      onSendChat: (typed: string) => sendChat($, typed),
      onReplyChat: (parentAt: string, replyToken: string, typed: string) =>
        replyChat($, parentAt, replyToken, typed),
      onAddToThread: async (text: string) => {
        await $.prompt.fill({ text, mode: 'insert' })
      },
      onOpenProject: async (project: Project) => {
        await $.prompt.fill({
          text: `In Won Drive, read the Project "${project.title}" (${project.project}) of the team "${v.team}". `,
          mode: 'insert',
        })
      },
    }

    if (e.props.placement === 'widget') {
      return widgetView(kit, v, actions)
    }

    return paneView(kit, v, e.props.bodyColumns ?? 48, actions, {
      connectSlack: CHAT_CONNECT_SLACK,
    })
  })
}
