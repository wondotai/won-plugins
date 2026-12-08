/* @jsxRuntime classic */
/* @jsx h */
/* @jsxFrag Fragment */
import type { Elements, RenderElement } from 'claude-code'

import type { ChatMessage, DriveGoalStanding, DriveView, Project, TeamGoal } from '../../types'
import {
  accentBarSvg,
  avatarSvg,
  chatTime,
  compact,
  driveGoalStanding,
  formatDateRange,
  goalPrompt,
  logoSvg,
  mastheadSvg,
  money,
  monogramSvg,
  monthDay,
  monthToDate,
  sparklineSvg,
  textSparkline,
  whole,
} from '../logic/panel'

const SHOWN_DECISIONS = 3
const SHOWN_SOURCES = 6
const SHOWN_CHAT = 6

export type PaneKit = Pick<
  Elements['terminal'],
  'Box' | 'Text' | 'Button' | 'Select' | 'Link' | 'Input' | 'Markdown'
> & {
  Svg?: Elements['desktop']['Svg']
}

export type PaneActions = {
  onRefresh: () => void | Promise<void>
  onSelectTeam: (team: string) => void | Promise<void>
  onToggleGoal: (goalId: string) => void | Promise<void>
  onToggleAllDecisions: () => void | Promise<void>
  onToggleAllSources: () => void | Promise<void>
  onToggleProjects: () => void | Promise<void>
  onAddToThread: (text: string) => void | Promise<void>
  onOpenProject: (project: Project) => void | Promise<void>
  onToggleAllChat: () => void | Promise<void>
  onToggleThread: (at: string) => void | Promise<void>
  onSendChat: (typed: string) => void | Promise<void>
}

/** What the pane is drawn with besides the view: the sentence for a person whose Slack is not connected. */
export type PaneFacts = {
  connectSlack: string
}

const STANDING_GLYPH: Record<DriveGoalStanding, string> = {
  active: '●',
  paused: '◐',
  planned: '○',
  done: '✓',
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10)
}

function utcMonthName(): string {
  return new Date().toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })
}

function displayHost(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}

/** Compact Desktop widget (`placement === 'widget'`). */
export function widgetView(kit: PaneKit, v: DriveView, actions: PaneActions): RenderElement {
  const { Box, Text, Button } = kit
  const mtd = v.sales ? monthToDate(v.sales.days) : null
  const rangeLabel = v.sales ? formatDateRange(v.sales.days) : null
  const accent = v.card?.accent?.light ?? v.card?.accent?.night

  return (
    <Box flexDirection="column" gap="xs" paddingX="sm" paddingY="xs">
      <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
        <Text size="body" weight="semibold" color={accent}>
          {v.team ?? 'Won Drive'}
        </Text>
        <Button key="refresh" plain dimColor onPress={actions.onRefresh}>
          ↻
        </Button>
      </Box>
      {v.status === 'loading' && (
        <Text size="footnote" dimColor>
          Loading…
        </Text>
      )}
      {v.error && (
        <Text size="footnote" color="error">
          {v.error}
        </Text>
      )}
      {mtd !== null && (
        <Box flexDirection="row" alignItems="center" gap="sm">
          <Text size="heading" weight="semibold" tabular>
            {money(mtd.netSales, v.sales?.currency ?? null)}
          </Text>
          <Text size="caption" dimColor tabular>
            {`${whole(mtd.orders)} orders${rangeLabel ? ` · ${rangeLabel}` : ''}`}
          </Text>
        </Box>
      )}
      {v.goals.length > 0 && (
        <Text size="caption" dimColor>
          {`${v.goals.length} open ${v.goals.length === 1 ? 'goal' : 'goals'}`}
        </Text>
      )}
    </Box>
  )
}

/** Sleek Won Drive team context panel (`placement === 'dock' | 'inline'`), styled for Desktop + Terminal. */
export function paneView(
  kit: PaneKit,
  v: DriveView,
  bodyColumns: number,
  actions: PaneActions,
  facts: PaneFacts,
): RenderElement {
  const { Box, Text, Button, Select, Link, Input, Markdown, Svg } = kit
  const accent = v.card?.accent?.light ?? v.card?.accent?.night
  const sparkStroke = v.card?.accent?.night ?? v.card?.accent?.light ?? '#6366f1'
  const today = todayUtc()
  const decisions = v.activity.filter(entry => entry.kind === 'Decision')
  const shownDecisions = v.showAllDecisions ? decisions : decisions.slice(0, SHOWN_DECISIONS)
  const hiddenSources = v.showAllSources ? 0 : Math.max(0, v.sources.length - SHOWN_SOURCES)
  const shownSources = hiddenSources > 0 ? v.sources.slice(0, SHOWN_SOURCES) : v.sources
  const folders = [...new Set(v.projects.map(p => p.folder ?? ''))]
  const chatMessages = v.chat?.messages ?? []
  const hiddenChat = v.showAllChat ? 0 : Math.max(0, chatMessages.length - SHOWN_CHAT)
  const shownChat = hiddenChat > 0 ? chatMessages.slice(-SHOWN_CHAT) : chatMessages
  const now = Date.now()

  const renderMessage = (message: ChatMessage, key: string, isReply: boolean): RenderElement => {
    const isOpen = !isReply && v.expandedChatAt === message.at
    const unshown = message.replies - message.thread.length
    const replies = `${message.replies} ${message.replies === 1 ? 'reply' : 'replies'}`
    return (
      <Box key={key} flexDirection="column" gap={0} {...(isReply ? { paddingLeft: 'sm' as const } : {})}>
        <Box flexDirection="row" alignItems="center" gap="xs">
          <Text size="caption" weight="semibold">
            {message.author}
          </Text>
          <Text size="caption" dimColor tabular>
            {chatTime(message.at, now)}
          </Text>
        </Box>
        {message.text !== '' && <Markdown text={message.text} />}
        {message.files.length > 0 && (
          <Text size="caption" dimColor>
            {message.files.join(', ')}
          </Text>
        )}
        {!isReply && message.thread.length > 0 && (
          <Button
            key={`chat-thread:${message.at}`}
            plain
            dimColor
            onPress={() => actions.onToggleThread(message.at)}
          >
            <Text size="caption" dimColor tabular>
              {replies}
            </Text>
          </Button>
        )}
        {!isReply && message.thread.length === 0 && message.replies > 0 && (
          <Text size="caption" dimColor tabular>
            {replies}
          </Text>
        )}
        {isOpen && unshown > 0 && (
          <Text size="caption" dimColor tabular>
            {`${unshown} earlier`}
          </Text>
        )}
        {isOpen && message.thread.map((reply, index) => renderMessage(reply, `${key}:reply:${index}`, true))}
      </Box>
    )
  }

  const mtd = v.sales ? monthToDate(v.sales.days) : null
  const salesRange = v.sales ? (formatDateRange(v.sales.days) ?? 'Month to date') : null
  const completeDays = v.sales ? v.sales.days.filter(day => day.day < today) : []
  const sparkSourceDays =
    completeDays.length >= 3 ? completeDays : (v.sales?.days ?? [])
  const sparkValues = sparkSourceDays.map(day => day.netSales)
  const sparkWidth = Math.max(240, Math.min(480, bodyColumns * 9))

  const host = displayHost(v.card?.website)
  const isWordmark = (v.logoAspect ?? 1) >= 1.8
  const logoHeight = isWordmark ? 22 : 28
  const logoWidth = isWordmark
    ? Math.min(160, Math.max(64, Math.round(logoHeight * (v.logoAspect ?? 2.4))))
    : 28

  const renderGoal = (goal: TeamGoal) => {
    const isOpen = v.expandedGoalId === goal.id
    const standing = driveGoalStanding(goal.state)
    const goalActivity = v.activity.filter(entry => entry.goal === goal.id)
    const goalDecisions = goalActivity.filter(entry => entry.kind === 'Decision')
    const shipped = goalActivity.find(
      entry => entry.kind === 'Shipped' || entry.kind === 'Delivered',
    )
    const rightMeta = goal.target !== null ? monthDay(goal.target) : (goal.owner ?? '')
    const dotColor =
      standing === 'active'
        ? (accent ?? 'claude')
        : standing === 'paused'
          ? 'warning'
          : undefined

    return (
      <Box key={`goal-wrap:${goal.id}`} flexDirection="column" gap="xs">
        <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
          <Button key={`goal:${goal.id}`} plain onPress={() => actions.onToggleGoal(goal.id)}>
            <Text color={dotColor} dimColor={standing === 'planned'}>
              {STANDING_GLYPH[standing]}
            </Text>{' '}
            <Text size="footnote" weight={isOpen ? 'semibold' : 'medium'} wrap="truncate-end">
              {goal.name}
            </Text>
          </Button>
          {rightMeta !== '' && (
            <Text size="caption" dimColor tabular>
              {rightMeta}
            </Text>
          )}
        </Box>

        {isOpen && (
          <Box
            flexDirection="column"
            gap="xs"
            borderStyle="round"
            borderDimColor
            paddingX="sm"
            paddingY="xs"
          >
            {goal.state !== null && (
              <Text size="caption" weight="semibold">
                {goal.state}
                {goal.owner !== null ? ` · ${goal.owner}` : ''}
              </Text>
            )}
            {goal.status !== null && (
              <Text size="footnote" dimColor>
                {goal.status}
              </Text>
            )}
            {(shipped !== undefined || goalDecisions.length > 0) && (
              <Box flexDirection="row" gap="md">
                {shipped !== undefined && (
                  <Text size="caption" dimColor tabular>
                    {`Shipped ${monthDay(shipped.date)}`}
                  </Text>
                )}
                {goalDecisions.length > 0 && (
                  <Text size="caption" dimColor tabular>
                    {`${goalDecisions.length} ${goalDecisions.length === 1 ? 'decision' : 'decisions'}`}
                  </Text>
                )}
              </Box>
            )}
            <Box flexDirection="row" alignItems="center" gap="sm">
              <Button
                key={`add-goal:${goal.id}`}
                variant="primary"
                onPress={() => actions.onAddToThread(goalPrompt(v.team ?? '', goal, goalDecisions))}
              >
                Add to thread
              </Button>
              {goal.link !== null && <Link href={goal.link} label="Open in Drive" />}
            </Box>
          </Box>
        )}
      </Box>
    )
  }

  return (
    <Box flexDirection="column" gap="md" paddingX="sm" paddingY="xs">
      {/* Top toolbar (multi-team switcher on left, refresh on right) + cover photo + brand header */}
      <Box flexDirection="column" gap="sm">
        <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
          <Box flexDirection="row" alignItems="center">
            {v.teams.length > 1 && (
              <Select
                key="team-select"
                options={v.teams.map(name => ({ label: name, value: name }))}
                value={v.team}
                onSelect={actions.onSelectTeam}
              />
            )}
          </Box>
          <Button key="refresh" plain dimColor onPress={actions.onRefresh}>
            <Text size="caption" dimColor>
              {v.status === 'idle' ? 'Load' : '↻'}
            </Text>
          </Button>
        </Box>

        {Svg && v.mastheadDataUrl ? (
          <Svg
            source={mastheadSvg(v.mastheadDataUrl, sparkWidth, 76)}
            alt={v.card?.masthead?.alt ?? `${v.team ?? 'Team'} cover`}
            height={76}
          />
        ) : Svg && accent ? (
          <Svg source={accentBarSvg(accent, sparkWidth)} alt="" height={4} />
        ) : null}

        <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
          <Box flexDirection="row" alignItems="center" gap="sm">
            {Svg && v.logoDataUrl ? (
              <Svg
                source={logoSvg(v.logoDataUrl, logoWidth, logoHeight)}
                alt={v.card?.logo?.alt ?? v.team ?? 'Team logo'}
                width={logoWidth}
                height={logoHeight}
              />
            ) : Svg && v.team ? (
              <Svg
                source={monogramSvg(v.team, accent ?? '#18181b', 26)}
                alt={v.team}
                width={26}
                height={26}
              />
            ) : null}

            <Box flexDirection="column" gap={0}>
              {(!v.logoDataUrl || !isWordmark) && (
                <Text size="body" weight="semibold">
                  {v.team ?? 'Won Drive'}
                </Text>
              )}
              {v.card?.website && host && <Link href={v.card.website} label={host} />}
            </Box>
          </Box>

          {v.card?.agent && (
            <Box flexDirection="row" alignItems="center" gap="xs">
              {Svg && v.agentAvatarDataUrl ? (
                <Svg
                  source={avatarSvg(v.agentAvatarDataUrl, 26)}
                  alt={v.card.agent.name}
                  width={26}
                  height={26}
                />
              ) : v.card.agent.avatar && !v.card.agent.avatar.startsWith('/') ? (
                <Text size="body">{v.card.agent.avatar}</Text>
              ) : null}
              <Text size="caption" dimColor>
                {v.card.agent.name}
              </Text>
            </Box>
          )}
        </Box>
      </Box>

      {v.status === 'loading' && (
        <Text size="footnote" dimColor>
          Loading team data…
        </Text>
      )}
      {v.error && (
        <Box borderStyle="round" borderColor="error" paddingX="sm" paddingY="xs">
          <Text size="footnote" color="error">
            {v.error}
          </Text>
        </Box>
      )}

      {/* Sales Card (Exact Date Range + Full-Width Area Sparkline) */}
      {!v.sales && v.salesError && (
        <Box flexDirection="column" gap="xs" borderStyle="round" borderDimColor paddingX="sm" paddingY="xs">
          <Text size="caption" weight="semibold" dimColor>
            SHOPIFY
          </Text>
          <Text size="footnote" dimColor>
            {v.salesError}
          </Text>
        </Box>
      )}
      {v.sales && mtd !== null && (
        <Box flexDirection="column" gap="xs" borderStyle="round" borderDimColor paddingX="sm" paddingY="sm">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center">
            <Text size="caption" weight="semibold" dimColor>
              {v.sales.source.toUpperCase()}
            </Text>
            <Text size="caption" dimColor tabular>
              {salesRange}
            </Text>
          </Box>
          <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end" gap="sm">
            <Text size="title" weight="semibold" tabular>
              {money(mtd.netSales, v.sales.currency)}
            </Text>
            <Text size="footnote" dimColor tabular>
              {`${whole(mtd.orders)} orders`}
            </Text>
          </Box>
          {sparkValues.length >= 2 &&
            (Svg ? (
              <Svg
                source={sparklineSvg(sparkValues, sparkStroke, sparkWidth, 40)}
                alt={`${v.sales.source} daily net sales sparkline`}
                height={40}
              />
            ) : (
              <Text color={accent}>{textSparkline(sparkValues)}</Text>
            ))}
        </Box>
      )}

      {/* Team channel: the team's Slack channel, read live, and a field for the person's own message */}
      {(v.chat || v.chatNote) && (
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
            <Text size="caption" weight="semibold" dimColor>
              TEAM CHANNEL
            </Text>
            {v.chat && (
              <Text size="caption" dimColor wrap="truncate-end">
                {v.chat.channel}
              </Text>
            )}
          </Box>
          {v.chatNote && (
            <Text size="footnote" dimColor>
              {v.chatNote}
            </Text>
          )}
          {v.chat && chatMessages.length > SHOWN_CHAT && (
            <Button key="chat-toggle" plain dimColor onPress={actions.onToggleAllChat}>
              <Text size="caption" dimColor>
                {v.showAllChat ? 'Fewer' : `${hiddenChat} earlier`}
              </Text>
            </Button>
          )}
          {v.chat && chatMessages.length === 0 && (
            <Text size="footnote" dimColor>
              No messages
            </Text>
          )}
          {shownChat.length > 0 && (
            <Box flexDirection="column" gap="xs">
              {shownChat.map((message, index) =>
                renderMessage(message, `chat:${message.at}:${index}`, false),
              )}
            </Box>
          )}
          {v.chat?.sends && v.chat.writes && (
            <Input
              key={`chat-input:${v.chatSent ?? 0}`}
              placeholder="Message"
              submitLabel="send"
              onSubmit={actions.onSendChat}
            />
          )}
          {v.chat?.sends && !v.chat.writes && (
            <Text size="footnote" dimColor>
              {facts.connectSlack}
            </Text>
          )}
          {v.chatSending && (
            <Text size="caption" dimColor>
              Sending…
            </Text>
          )}
          {v.chatError && (
            <Text size="footnote" color="error">
              {v.chatError}
            </Text>
          )}
        </Box>
      )}

      {/* Roadmap Goals */}
      {v.goals.length > 0 && (
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center">
            <Text size="caption" weight="semibold" dimColor>
              GOALS
            </Text>
            <Text size="caption" dimColor tabular>
              {String(v.goals.length)}
            </Text>
          </Box>
          <Box flexDirection="column" gap="xs">
            {v.goals.map(renderGoal)}
          </Box>
        </Box>
      )}

      {/* Roadmap Decisions */}
      {decisions.length > 0 && (
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center">
            <Text size="caption" weight="semibold" dimColor>
              DECISIONS
            </Text>
            {decisions.length > SHOWN_DECISIONS ? (
              <Button key="decisions-toggle" plain dimColor onPress={actions.onToggleAllDecisions}>
                <Text size="caption" dimColor>
                  {v.showAllDecisions ? 'Fewer' : `All ${decisions.length}`}
                </Text>
              </Button>
            ) : (
              <Text size="caption" dimColor tabular>
                {String(decisions.length)}
              </Text>
            )}
          </Box>
          <Box flexDirection="column" gap="xs">
            {shownDecisions.map(decision => (
              <Box key={`decision:${decision.id}`} flexDirection="row" gap="sm">
                <Box width={7} flexShrink={0}>
                  <Text size="caption" dimColor tabular>
                    {monthDay(decision.date)}
                  </Text>
                </Box>
                <Text size="footnote">{decision.text}</Text>
              </Box>
            ))}
          </Box>
        </Box>
      )}

      {/* Connected Sources — rounded pill chips */}
      {v.sources.length > 0 && (
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center">
            <Text size="caption" weight="semibold" dimColor>
              SOURCES
            </Text>
            <Text size="caption" dimColor tabular>
              {String(v.sources.length)}
            </Text>
          </Box>
          <Box flexDirection="row" flexWrap="wrap" gap="xs" alignItems="center">
            {shownSources.map(source => (
              <Box
                key={`source:${source}`}
                borderStyle="round"
                borderDimColor
                paddingX="xs"
              >
                <Text size="caption" dimColor>
                  {source}
                </Text>
              </Box>
            ))}
            {hiddenSources > 0 && (
              <Button key="sources-more" plain dimColor onPress={actions.onToggleAllSources}>
                <Text size="caption" dimColor>{`+${hiddenSources}`}</Text>
              </Button>
            )}
          </Box>
        </Box>
      )}

      {/* Staff Monthly Coding Work */}
      {v.card?.work && (v.card.work.threads > 0 || v.card.work.turns > 0) && (
        <Box flexDirection="column" gap="xs" borderStyle="round" borderDimColor paddingX="sm" paddingY="xs">
          <Text size="caption" weight="semibold" dimColor>
            {`WON CODE · ${utcMonthName().toUpperCase()}`}
          </Text>
          <Box flexDirection="row" justifyContent="space-between">
            <Text size="footnote" dimColor>
              Threads
            </Text>
            <Text size="footnote" weight="medium" tabular>
              {`${whole(v.card.work.threads)}${v.card.work.partial ? '+' : ''}`}
            </Text>
          </Box>
          <Box flexDirection="row" justifyContent="space-between">
            <Text size="footnote" dimColor>
              Tokens
            </Text>
            <Text size="footnote" weight="medium" tabular>
              {`${compact(v.card.work.tokens)}${v.card.work.partial ? '+' : ''}`}
            </Text>
          </Box>
        </Box>
      )}

      {/* Team Projects */}
      {v.status === 'ready' && v.team && (
        <Box flexDirection="column" gap="xs">
          <Button key="projects-toggle" plain onPress={actions.onToggleProjects}>
            <Text size="caption" weight="semibold" dimColor>
              {`PROJECTS · ${v.projects.length} ${v.showProjects ? '▾' : '▸'}`}
            </Text>
          </Button>
          {v.showProjects && v.projects.length === 0 && (
            <Text size="footnote" dimColor>
              No Projects
            </Text>
          )}
          {v.showProjects &&
            folders.map(folder => (
              <Box key={`folder:${folder}`} flexDirection="column" gap={0}>
                {folder !== '' && (
                  <Text size="caption" dimColor>
                    {folder}
                  </Text>
                )}
                {v.projects
                  .filter(p => (p.folder ?? '') === folder)
                  .map(p => (
                    <Button
                      key={`project:${p.project}`}
                      plain
                      onPress={() => actions.onOpenProject(p)}
                    >
                      <Text size="footnote" weight="medium">
                        {p.title}
                      </Text>{' '}
                      <Text size="caption" dimColor>
                        {p.sections.join(', ')}
                      </Text>
                    </Button>
                  ))}
              </Box>
            ))}
        </Box>
      )}
    </Box>
  )
}
