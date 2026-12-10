export type Project = {
  project: string
  title: string
  folder?: string
  /** When the Project last changed (ISO). */
  updated?: string
  sections: string[]
}

export type TeamAccent = {
  light: string
  night: string
}

export type TeamAgent = {
  name: string
  avatar: string | null
  portrait: string | null
}

export type TeamWork = {
  threads: number
  turns: number
  tokens: number
  partial: boolean
}

export type TeamLogo = {
  alt: string | null
  image: string
  monochrome: boolean
}

export type TeamMasthead = {
  alt: string | null
  image: string
}

export type TeamCard = {
  name: string
  website: string | null
  accent: TeamAccent | null
  logo: TeamLogo | null
  masthead: TeamMasthead | null
  agent: TeamAgent | null
  sources: string[]
  work: TeamWork | null
}

export type SalesDay = {
  day: string
  netSales: number
  orders: number
  units?: number
}

export type SessionDay = {
  day: string
  sessions: number
  /** Conversion rate as a fraction (e.g. 0.0285 = 2.85%), or null when absent. */
  conversionRate: number | null
}

export type TeamSales = {
  source: string
  currency: string | null
  days: SalesDay[]
  /** Same-date prior-year daily sales for exact YTD / QTD / MTD YoY comparisons. */
  priorDays?: SalesDay[]
  /** Daily online store sessions & conversion rate for current year. */
  sessions?: SessionDay[]
  /** Same-date prior-year daily sessions & conversion rate. */
  priorSessions?: SessionDay[]
}

export type ScorecardMetric = {
  section: string
  label: string
  monthToDate: string | null
  previousMonthToDate: string | null
  monthChange: number | null
  quarterToDate: string | null
  previousQuarterToDate: string | null
  quarterChange: number | null
  ytd: string | null
  previousYtd: string | null
  /** YTD YoY change fraction (e.g. 0.14 = +14%), or null when unavailable/not comparable. */
  change: number | null
  direction: string | null
  benchmark: string | null
  status: string | null
}

export type ScorecardMonth = {
  month: string
  partial: boolean
  revenue: number | null
  previousRevenue: number | null
  orders: number | null
  previousOrders: number | null
  paidMedia: number | null
  previousPaidMedia: number | null
}

export type TrafficSourceRow = {
  source: string
  sessions: number | null
  sessionShare: number | null
  revenue: string | null
  revenueShare: number | null
}

export type PipelineStage = {
  stage: string
  deals: number
  value: string | null
}

export type OpenWorkMeasure = {
  measure: string
  tasks: number
}

export type TeamScorecard = {
  period?: string
  labels?: {
    monthToDate?: string
    quarterToDate?: string
    ytd?: string
    previousYtd?: string
  }
  metrics: ScorecardMetric[]
  monthly: ScorecardMonth[]
  trafficSources: TrafficSourceRow[]
  trafficRevenueLabel?: string
  pipeline: PipelineStage[]
  openWork: OpenWorkMeasure[]
}

export type DriveGoalStanding = 'active' | 'paused' | 'planned' | 'done'

export type TeamGoal = {
  id: string
  name: string
  state: string | null
  owner: string | null
  target: string | null
  status: string | null
  outcome: string | null
  link: string | null
}

export type TeamActivity = {
  id: string
  date: string
  kind: string
  text: string
  goal: string | null
}

export type TeamRepositoryEntry = {
  name: string
  repositories: string[]
}

/** A safe external HTTPS link extracted from a human channel message. */
export type ChatLink = {
  label: string
  href: string
}

/** One message of a team's Team channel, as Drive's `read_team_channel` gives it: words, who wrote them and when. */
export type ChatMessage = {
  /** ISO time the message was written. */
  at: string
  author: string
  /** Written by the team's Agent. */
  agent: boolean
  text: string
  /** Names of the files on the message. */
  files: string[]
  /** Whether the message was edited in Slack. */
  edited?: boolean
  /** Server-verified mention of the signed-in reader. */
  mentionsSelf?: boolean
  /** Safe external HTTPS links from a human message. */
  links?: ChatLink[]
  /** Signed opaque token bound to this root message's thread for human-only panel thread replies. */
  replyToken?: string
  /** How many replies the message has in Slack. */
  replies: number
  /** Up to four display names of people who replied in this thread. */
  repliers?: string[]
  /** ISO time of the newest reply in this thread. */
  lastReplyAt?: string
  /** The newest replies, oldest first. */
  thread: ChatMessage[]
  /** True on a delta poll when the server skipped re-reading unchanged replies. */
  threadUnchanged?: boolean
}

export type TeamChat = {
  /** The channel's name. */
  channel: string
  /** The person connected their own Slack account on Drive, so a message of theirs can be sent. */
  writes: boolean
  /** This Drive connection may send a message to the channel. */
  sends: boolean
  /** Validated Slack redirect URL to open this channel in Slack. */
  slackUrl?: string
  /** Name-based Drive URL to open this team's channel page and connect Slack. */
  connectUrl?: string
  /** True while the team's Agent is actively working on a thread in this channel. */
  agentWorking?: boolean
  /** Opaque HMAC cursor echoed on steady-state polls to avoid redundant Slack checks. */
  cursor?: string
  /** The newest messages, oldest first. */
  messages: ChatMessage[]
}

/** One part of the pane, picked in the switcher under its header. */
export type DriveTab = 'data' | 'work' | 'chat' | 'projects' | 'sources'

export type DriveView = {
  status: 'idle' | 'loading' | 'ready' | 'error'
  /** Connected Drive MCP server name in this session, once discovered. */
  server?: string
  /** Current repository canonical key (e.g. github.com/org/repo), if inside a git repo. */
  repoKey?: string
  /** Team auto-matched from the repository, if any. */
  matchedTeam?: string
  error?: string
  teams: string[]
  team?: string
  /** Whether the active Claude theme is dark (`false` for light themes; defaults dark when unset). */
  darkMode?: boolean
  /** Whether the Drive team panel pane is currently open. */
  paneOpen: boolean
  /** While true, the model's Drive calls reach `team` alone. */
  locked: boolean
  /** Expanded goal id in the pane. */
  expandedGoalId?: string
  /** Whether the pane lists the teams to switch to. */
  teamPickerOpen?: boolean
  /**
   * How much of the pane's header is drawn: 1 whole, 2 without the cover photo, 3 text alone with the team
   * controls at the foot. Raised a step each time the pane's window is seen thrown back while the person scrolls.
   */
  headerLevel?: 1 | 2 | 3
  /** Whether all decisions are expanded in the pane. */
  showAllDecisions?: boolean
  /** The part of the pane the person picked. Absent, or naming a part this team has nothing in, the first part shows. */
  tab?: DriveTab
  /** Team card metadata (from MCP read_team_card or REST teams/card). */
  card?: TeamCard
  /** Team cover photo (masthead) data URL. */
  mastheadDataUrl?: string
  /** Team logo data URL (inline PNG/WebP/JPEG). */
  logoDataUrl?: string
  /** Natural width / height ratio of the team logo (distinguishes square marks from wide wordmarks). */
  logoAspect?: number
  /** Agent portrait/avatar data URL (inline JPEG/PNG/WebP fetched from Drive). */
  agentAvatarDataUrl?: string
  /** Connected source names (from card or MCP list_sources). */
  sources: string[]
  /** Each source's logo as a `data:` URL, by source name, where Drive has one. */
  sourceLogos?: Record<string, string>
  /** Recent Shopify daily sales (trailing 35d, supporting MTD, 7d WoW, Yesterday, and 30d trend). */
  sales?: TeamSales
  /** Error text when a team has Shopify connected but the sales read failed. */
  salesError?: string
  /** Active sparkline window on the live Shopify card ('30d' or 'mtd'). */
  salesWindow?: '30d' | 'mtd'
  /** Pre-computed multi-channel team Scorecard (from the team's Scorecard Project). */
  scorecard?: TeamScorecard
  /** Expanded Scorecard breakdown section name (e.g. 'Sales', 'Acquisition'). */
  expandedScorecardSection?: string
  /** Open Roadmap goals (sorted active → paused → planned). */
  goals: TeamGoal[]
  /** Roadmap activity items (newest first). */
  activity: TeamActivity[]
  /** Team Projects (click to insert read prompt). */
  projects: Project[]
  /** The team's Team channel, when the team has one and the person may read it. */
  chat?: TeamChat
  /** What the person does to read the channel here, when Drive refused the read for a reason they can fix. */
  chatNote?: string
  /** Why the last message was not sent. */
  chatError?: string
  /** A message is being sent. */
  chatSending?: boolean
  /** Messages sent from the pane this session: each gives the field a new address, which empties it. */
  chatSent?: number
  /** Why the last thread reply was not sent. */
  chatReplyError?: string
  /** A thread reply is being sent. */
  chatReplySending?: boolean
  /** Thread replies sent this session: increments to clear the inline reply field on success. */
  chatReplySent?: number
  /** How many recent chat messages to show (defaults to 6 so header, tabs, messages, and composer fit together). */
  chatLimit?: number
  /** The message whose replies are shown in the pane, by the time it was written. */
  expandedChatAt?: string
  /** True when this panel holds a plugin-isolated human chat send token in `$.store`. */
  panelChatReady?: boolean
  /** Browser approval URL while enabling human-only panel chat sending. */
  panelAuthUrl?: string
  /** Error while enabling panel chat sending. */
  panelAuthError?: string
}

declare module 'claude-code' {
  interface PluginState {
    'won-drive': { view: Shaped<DriveView> }
  }
}
