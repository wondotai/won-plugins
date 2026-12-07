export type Project = {
  project: string
  title: string
  folder?: string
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
}

export type TeamSales = {
  source: string
  currency: string | null
  days: SalesDay[]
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
  /** Whether the Drive team panel pane is currently open. */
  paneOpen: boolean
  /** While true, the model's Drive calls reach `team` alone. */
  locked: boolean
  /** Expanded goal id in the pane. */
  expandedGoalId?: string
  /** Whether all decisions are expanded in the pane. */
  showAllDecisions?: boolean
  /** Whether all sources are expanded in the pane. */
  showAllSources?: boolean
  /** Whether the Projects list is expanded in the pane. */
  showProjects?: boolean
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
  /** Month-to-date Shopify daily sales (same query as Won Code Build 28). */
  sales?: TeamSales
  /** Error text when a team has Shopify connected but the sales read failed. */
  salesError?: string
  /** Open Roadmap goals (sorted active → paused → planned). */
  goals: TeamGoal[]
  /** Roadmap activity items (newest first). */
  activity: TeamActivity[]
  /** Team Projects (click to insert read prompt). */
  projects: Project[]
}

declare module 'claude-code' {
  interface PluginState {
    'won-drive': { view: Shaped<DriveView> }
  }
}
