/* @jsxRuntime classic */
/* @jsx h */
/* @jsxFrag Fragment */
import type { Elements, RenderElement } from 'claude-code'

import type {
  ChatMessage,
  DriveGoalStanding,
  DriveTab,
  DriveView,
  Project,
  ScorecardMetric,
  TeamGoal,
} from '../../types'
import {
  accentBarSvg,
  avatarSvg,
  chatClockTime,
  chatDayLabel,
  chatGrouped,
  chatSameDay,
  chatTime,
  compact,
  driveGoalStanding,
  formatDateRange,
  formatSignedPercent,
  goalPrompt,
  headlineScorecardMetrics,
  logoSvg,
  mastheadSvg,
  money,
  monogramSvg,
  monthDay,
  monthlyRevenueSvg,
  monthToDate,
  personBadgeSvg,
  salesSummary,
  scorecardChangeTone,
  scorecardPrompt,
  sparklineSvg,
  teamAccent,
  textSparkline,
  whole,
  paneTabs,
  shownTab,
} from '../logic/panel'

const SHOWN_DECISIONS = 3
const TAB_LABELS: Record<DriveTab, string> = {
  data: 'Data',
  work: 'Work',
  chat: 'Chat',
  projects: 'Projects',
  sources: 'Sources',
}
const DEFAULT_CHAT_COUNT = 6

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
  onToggleSalesWindow: (window: '30d' | 'mtd') => void | Promise<void>
  onToggleScorecardSection: (section: string) => void | Promise<void>
  onSelectTab: (tab: DriveTab) => void | Promise<void>
  onAddToThread: (text: string) => void | Promise<void>
  onOpenProject: (project: Project) => void | Promise<void>
  onToggleThread: (at: string) => void | Promise<void>
  onShowEarlierChat: () => void | Promise<void>
  onResetChatLimit: () => void | Promise<void>
  onEnablePanelChat: () => void | Promise<void>
  onCancelPanelChat: () => void | Promise<void>
  onSendChat: (typed: string) => void | Promise<void>
  onReplyChat: (parentAt: string, replyToken: string, typed: string) => void | Promise<void>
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
  const widgetSales = v.sales ? salesSummary(v.sales.days, todayUtc()) : null
  const mtd = widgetSales ? widgetSales.mtd : null
  const rangeLabel = widgetSales ? widgetSales.mtd.range : null

  return (
    <Box flexDirection="column" gap="xs" paddingX="sm" paddingY="xs">
      <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
        <Text size="body" weight="semibold">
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
  const accent = teamAccent(v.card?.accent, v.darkMode)
  const sparkStroke = accent ?? '#818cf8'
  const today = todayUtc()
  const decisions = v.activity.filter(entry => entry.kind === 'Decision')
  const shownDecisions = v.showAllDecisions ? decisions : decisions.slice(0, SHOWN_DECISIONS)
  const tabs = paneTabs(v)
  const tab = shownTab(v)
  const folders = [...new Set(v.projects.map(p => p.folder ?? ''))]
  const chatMessages = v.chat?.messages ?? []
  const chatLimit = v.chatLimit ?? DEFAULT_CHAT_COUNT
  const shownChat = chatMessages.slice(-chatLimit)
  const hiddenChatCount = Math.max(0, chatMessages.length - shownChat.length)
  const canSendChat = Boolean(v.chat && v.chat.writes && (v.chat.sends || v.panelChatReady))
  const now = Date.now()

  const renderMessage = (
    message: ChatMessage,
    key: string,
    isReply: boolean,
    grouped: boolean,
  ): RenderElement => {
    const isOpen = !isReply && v.expandedChatAt === message.at
    const unshown = message.replies - message.thread.length
    const repliesLabel = `${message.replies} ${message.replies === 1 ? 'reply' : 'replies'}`
    const badgeSize = isReply ? 16 : 18
    const clock = chatClockTime(message.at) || chatTime(message.at, now)

    return (
      <Box
        key={key}
        flexDirection="column"
        gap="xs"
        {...(message.mentionsSelf && !isReply
          ? { borderStyle: 'round' as const, borderColor: 'claude' as const, paddingX: 'sm' as const, paddingY: 'xs' as const }
          : {})}
      >
        {!grouped && (
          <Box flexDirection="row" alignItems="center" gap="xs">
            {message.agent ? (
              Svg ? (
                <Svg
                  source={
                    v.agentAvatarDataUrl
                      ? avatarSvg(v.agentAvatarDataUrl, badgeSize)
                      : monogramSvg(message.author, accent ?? '#18181b', badgeSize)
                  }
                  alt={message.author}
                  width={badgeSize}
                  height={badgeSize}
                />
              ) : null
            ) : Svg ? (
              <Svg
                source={personBadgeSvg(message.author, badgeSize)}
                alt={message.author}
                width={badgeSize}
                height={badgeSize}
              />
            ) : null}
            <Text size="caption" weight="semibold">
              {message.author}
            </Text>
            {message.agent && (
              <Text size="caption" weight="medium" color="claude">
                Agent
              </Text>
            )}
            <Text size="caption" dimColor tabular>
              {clock}
            </Text>
            {message.edited && (
              <Text size="caption" dimColor>
                (edited)
              </Text>
            )}
            {message.mentionsSelf && (
              <Text size="caption" weight="medium" color="claude">
                Mentioned you
              </Text>
            )}
          </Box>
        )}

        <Box flexDirection="column" gap="xs" {...(grouped ? { paddingLeft: 'sm' as const } : {})}>
          {message.text !== '' && <Markdown text={message.text} />}
          {grouped && message.edited && (
            <Text size="caption" dimColor>
              (edited)
            </Text>
          )}
          {message.links && message.links.length > 0 && (
            <Box flexDirection="row" flexWrap="wrap" gap="sm">
              {message.links.map((link, index) => {
                const linkHost = displayHost(link.href)
                const label =
                  linkHost && !link.label.includes(linkHost)
                    ? `${link.label} (${linkHost})`
                    : link.label
                return <Link key={`${key}:link:${index}`} href={link.href} label={label} />
              })}
            </Box>
          )}
          {message.files.length > 0 && (
            <Box flexDirection="row" flexWrap="wrap" gap="xs">
              {message.files.map((file, index) => (
                <Box
                  key={`${key}:file:${index}`}
                  borderStyle="round"
                  borderDimColor
                  paddingX="xs"
                >
                  <Text size="caption" dimColor>
                    {file}
                  </Text>
                </Box>
              ))}
            </Box>
          )}
        </Box>

        {!isReply && (message.replies > 0 || (v.chat?.writes && Boolean(message.replyToken))) && (
          <Box flexDirection="row" alignItems="center" gap="sm">
            <Button
              key={`chat-thread:${message.at}`}
              plain
              dimColor={message.replies === 0}
              onPress={() => actions.onToggleThread(message.at)}
            >
              <Text
                size="caption"
                weight={message.replies > 0 ? 'medium' : undefined}
                color={message.replies > 0 && !isOpen ? 'ide' : undefined}
                dimColor={isOpen || message.replies === 0}
                tabular
              >
                {isOpen
                  ? message.replies > 0
                    ? 'Hide replies'
                    : 'Cancel reply'
                  : message.replies > 0
                    ? repliesLabel
                    : 'Reply'}
              </Text>
            </Button>
            {!isOpen && message.replies > 0 && message.repliers && message.repliers.length > 0 && (
              <Text size="caption" dimColor>
                {message.repliers.join(', ')}
              </Text>
            )}
            {!isOpen && message.replies > 0 && message.lastReplyAt && (
              <Text size="caption" dimColor tabular>
                {chatTime(message.lastReplyAt, now)}
              </Text>
            )}
          </Box>
        )}

        {isOpen && (
          <Box
            flexDirection="column"
            gap="sm"
            borderStyle="round"
            borderDimColor
            paddingX="sm"
            paddingY="xs"
          >
            {message.thread.length === 0 && message.replies > 0 && (
              <Text size="caption" dimColor>
                Loading replies…
              </Text>
            )}
            {message.thread.length > 0 && unshown > 0 && (
              <Text size="caption" dimColor tabular>
                {`${unshown} earlier`}
              </Text>
            )}
            {message.thread.map((reply, index) =>
              renderMessage(
                reply,
                `${key}:reply:${index}`,
                true,
                chatGrouped(message.thread[index - 1], reply),
              ),
            )}
            {v.chat?.writes && v.panelChatReady && message.replyToken ? (
              <Box flexDirection="column" gap="xs">
                <Input
                  key={`chat-reply-input:${message.at}:${v.chatReplySent ?? 0}`}
                  placeholder={`Reply to ${message.author}…`}
                  submitLabel="Reply"
                  rows={2}
                  onSubmit={typed => actions.onReplyChat(message.at, message.replyToken!, typed)}
                />
                {v.chatReplySending && (
                  <Text size="caption" dimColor>
                    Sending reply…
                  </Text>
                )}
                {v.chatReplyError && (
                  <Text size="caption" color="error">
                    {v.chatReplyError}
                  </Text>
                )}
              </Box>
            ) : v.chat?.writes && !v.panelChatReady && message.replyToken ? (
              <Box flexDirection="column" gap="xs">
                {v.panelAuthUrl ? (
                  <Box flexDirection="row" alignItems="center" gap="sm">
                    <Link href={v.panelAuthUrl} label="Approve in Drive" />
                    <Button key={`panel-auth-cancel-thread:${message.at}`} plain dimColor onPress={actions.onCancelPanelChat}>
                      <Text size="caption" dimColor>
                        Cancel
                      </Text>
                    </Button>
                  </Box>
                ) : (
                  <Button key={`panel-auth-thread:${message.at}`} plain dimColor onPress={actions.onEnablePanelChat}>
                    <Text size="caption" dimColor>
                      Enable chat to reply in threads
                    </Text>
                  </Button>
                )}
                {v.panelAuthError && (
                  <Text size="caption" color="error">
                    {v.panelAuthError}
                  </Text>
                )}
              </Box>
            ) : v.chat?.slackUrl ? (
              <Link href={v.chat.slackUrl} label="Reply in Slack" />
            ) : null}
          </Box>
        )}
      </Box>
    )
  }

  const salesStats = v.sales ? salesSummary(v.sales.days, today) : null
  const has30dWindow = Boolean(salesStats && salesStats.last30Days.length > salesStats.mtdDays.length)
  const activeSalesWindow: 'mtd' | '30d' =
    v.salesWindow ?? (has30dWindow && (salesStats?.mtdDays.length ?? 0) < 5 ? '30d' : 'mtd')
  const activeSalesTotals = salesStats
    ? activeSalesWindow === '30d'
      ? salesStats.last30
      : salesStats.mtd
    : null
  const activeSalesDays = salesStats
    ? activeSalesWindow === '30d'
      ? salesStats.last30Days
      : salesStats.mtdDays
    : []
  const completeWindowDays = activeSalesDays.filter(day => day.day < today)
  const sparkSourceDays = completeWindowDays.length >= 3 ? completeWindowDays : activeSalesDays
  const sparkValues = sparkSourceDays.map(day => day.netSales)
  const sparkWidth = Math.max(240, Math.min(480, bodyColumns * 9))

  const scorecard = v.scorecard
  const headlineMetrics = scorecard ? headlineScorecardMetrics(scorecard.metrics, 6) : []
  const headlinePairs: ScorecardMetric[][] = []
  for (let i = 0; i < headlineMetrics.length; i += 2) {
    headlinePairs.push(headlineMetrics.slice(i, i + 2))
  }
  const scorecardSections = scorecard
    ? [...new Set(scorecard.metrics.filter(m => !m.status).map(m => m.section))]
    : []
  const monthlySeries = scorecard
    ? scorecard.monthly.filter(m => m.revenue !== null || m.previousRevenue !== null)
    : []
  const latestMonth = monthlySeries.length > 0 ? monthlySeries[monthlySeries.length - 1] : undefined
  const monthlyCurrTotal = monthlySeries.reduce((sum, m) => sum + (m.revenue ?? 0), 0)
  const monthlyPrevTotal = monthlySeries.reduce((sum, m) => sum + (m.previousRevenue ?? 0), 0)
  const monthlyYoy =
    monthlyCurrTotal > 0 && monthlyPrevTotal > 0
      ? (monthlyCurrTotal - monthlyPrevTotal) / monthlyPrevTotal
      : null
  const monthlyPaidMedia = monthlySeries.reduce((sum, m) => sum + (m.paidMedia ?? 0), 0)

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
        ? 'claude'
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

  const frozenHeader = (
    <Box flexDirection="column" gap="sm" flexShrink={0}>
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

      {/* Switcher: full-width equal-column Cupertino segmented rail — active pill fills its exact equal-width cell */}
      {tabs.length > 1 && (
        <Box
          flexDirection="row"
          alignItems="center"
          width="100%"
          borderStyle="round"
          borderDimColor
          padding="xs"
          gap="xs"
        >
          {tabs.map(name => {
            const isActive = name === tab
            return (
              <Box
                key={`tab-cell:${name}`}
                width={`${Math.floor(100 / tabs.length)}%`}
                flexGrow={1}
                flexDirection="row"
                justifyContent="center"
                alignItems="center"
                paddingY="xs"
                {...(isActive
                  ? {
                      backgroundColor: 'text' as const,
                      borderStyle: 'round' as const,
                      borderColor: 'text' as const,
                    }
                  : {})}
              >
                <Button
                  key={`tab:${name}`}
                  plain
                  dimColor={!isActive}
                  onPress={() => actions.onSelectTab(name)}
                >
                  <Text
                    size="caption"
                    weight={isActive ? 'semibold' : 'medium'}
                    color={isActive ? 'inverseText' : undefined}
                    dimColor={!isActive}
                  >
                    {TAB_LABELS[name]}
                  </Text>
                </Button>
              </Box>
            )
          })}
        </Box>
      )}

      {/* Channel bar pinned under the tabs on Chat */}
      {tab === 'chat' && v.chat && (
        <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
          <Box flexDirection="row" alignItems="center" gap="sm">
            <Text size="footnote" weight="semibold" wrap="truncate-end">
              {v.chat.channel}
            </Text>
            {v.chat.agentWorking && (
              <Text size="caption" weight="medium" color="claude">
                Agent working
              </Text>
            )}
          </Box>
          {v.chat.slackUrl && <Link href={v.chat.slackUrl} label="Open in Slack" />}
        </Box>
      )}
      {tab === 'chat' && Boolean(v.chatNote) && (
        <Text size="footnote" dimColor>
          {v.chatNote}
        </Text>
      )}
    </Box>
  )

  const chatFooter =
    tab === 'chat' ? (
      <Box flexDirection="column" gap="xs" flexShrink={0}>
        {canSendChat && v.chat && (
          <Input
            key={`chat-input:${v.chatSent ?? 0}`}
            placeholder={`Message ${v.chat.channel}`}
            submitLabel="Send"
            rows={2}
            onSubmit={actions.onSendChat}
          />
        )}
        {v.chat && v.chat.writes && !v.chat.sends && !v.panelChatReady && (
          <Box flexDirection="column" gap="xs" borderStyle="round" borderDimColor paddingX="sm" paddingY="xs">
            {v.panelAuthUrl ? (
              <>
                <Text size="footnote">Approve panel chat in your browser, then return here.</Text>
                <Box flexDirection="row" alignItems="center" gap="sm">
                  <Link href={v.panelAuthUrl} label="Approve in Drive" />
                  <Button key="panel-auth-cancel" plain dimColor onPress={actions.onCancelPanelChat}>
                    <Text size="caption" dimColor>
                      Cancel
                    </Text>
                  </Button>
                </Box>
              </>
            ) : (
              <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
                <Text size="footnote" dimColor>
                  Enable chat to send messages from this panel.
                </Text>
                <Button key="panel-auth-start" variant="primary" onPress={actions.onEnablePanelChat}>
                  Enable chat
                </Button>
              </Box>
            )}
            {v.panelAuthError && (
              <Text size="caption" color="error">
                {v.panelAuthError}
              </Text>
            )}
          </Box>
        )}
        {v.chat && !v.chat.writes && (
          <Box flexDirection="column" gap="xs">
            <Text size="footnote" dimColor>
              {facts.connectSlack}
            </Text>
            {v.chat.connectUrl && <Link href={v.chat.connectUrl} label="Connect Slack" />}
          </Box>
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
    ) : null

  const chatStream = (
    <Box flexDirection="column" gap="sm">
      {shownChat.map((message, index) => {
        const prev = shownChat[index - 1]
        const showDay = !prev || !chatSameDay(prev.at, message.at)
        const grouped = !showDay && chatGrouped(prev, message)
        return (
          <Box key={`chat-wrap:${message.at}:${index}`} flexDirection="column" gap="xs">
            {showDay && (
              <Box paddingTop={index > 0 ? 'xs' : undefined}>
                <Text size="caption" weight="medium" dimColor>
                  {chatDayLabel(message.at, now)}
                </Text>
              </Box>
            )}
            {renderMessage(message, `chat:${message.at}:${index}`, false, grouped)}
          </Box>
        )
      })}
    </Box>
  )

  const nonChatBody = (
    <Box flexDirection="column" gap="md">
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

      {/* Live Store Pulse (Shopify: MTD / 30d toggle, AOV, 7d WoW, Yesterday, Sparkline) */}
      {tab === 'data' && !v.sales && v.salesError && (
        <Box flexDirection="column" gap="xs" borderStyle="round" borderDimColor paddingX="sm" paddingY="xs">
          <Text size="caption" weight="semibold" dimColor>
            Shopify
          </Text>
          <Text size="footnote" dimColor>
            {v.salesError}
          </Text>
        </Box>
      )}
      {tab === 'data' && v.sales && salesStats && activeSalesTotals && (
        <Box flexDirection="column" gap="sm" borderStyle="round" borderDimColor paddingX="sm" paddingY="sm">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
            <Box flexDirection="row" alignItems="center" gap="sm">
              <Text size="caption" weight="semibold">
                {v.sales.source}
              </Text>
              <Text size="caption" dimColor tabular>
                {activeSalesTotals.range ?? (activeSalesWindow === '30d' ? 'Last 30 days' : 'Month to date')}
              </Text>
            </Box>
            {has30dWindow && (
              <Box flexDirection="row" alignItems="center" gap="sm">
                <Button
                  key="sales-window:mtd"
                  plain
                  dimColor={activeSalesWindow !== 'mtd'}
                  onPress={() => actions.onToggleSalesWindow('mtd')}
                >
                  <Text
                    size="caption"
                    weight={activeSalesWindow === 'mtd' ? 'semibold' : 'medium'}
                    dimColor={activeSalesWindow !== 'mtd'}
                  >
                    MTD
                  </Text>
                </Button>
                <Button
                  key="sales-window:30d"
                  plain
                  dimColor={activeSalesWindow !== '30d'}
                  onPress={() => actions.onToggleSalesWindow('30d')}
                >
                  <Text
                    size="caption"
                    weight={activeSalesWindow === '30d' ? 'semibold' : 'medium'}
                    dimColor={activeSalesWindow !== '30d'}
                  >
                    30d
                  </Text>
                </Button>
              </Box>
            )}
          </Box>

          <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end" gap="sm">
            <Text size="title" weight="semibold" tabular>
              {money(activeSalesTotals.netSales, v.sales.currency)}
            </Text>
            <Box flexDirection="row" alignItems="center" gap="sm">
              <Text size="footnote" dimColor tabular>
                {`${whole(activeSalesTotals.orders)} orders`}
              </Text>
              {activeSalesTotals.aov !== null && (
                <Text size="footnote" dimColor tabular>
                  {`${money(activeSalesTotals.aov, v.sales.currency)} AOV`}
                </Text>
              )}
            </Box>
          </Box>

          {sparkValues.length >= 2 &&
            (Svg ? (
              <Svg
                source={sparklineSvg(sparkValues, sparkStroke, sparkWidth, 42)}
                alt={`${v.sales.source} daily net sales sparkline`}
                height={42}
              />
            ) : (
              <Text color={accent}>{textSparkline(sparkValues)}</Text>
            ))}

          {(salesStats.last7d !== null || salesStats.yesterday !== null || has30dWindow) && (
            <Box flexDirection="row" justifyContent="space-between" gap="sm">
              {salesStats.last7d !== null && (
                <Box flexDirection="column" gap={0} width="33%" flexGrow={1}>
                  <Text size="caption" dimColor>
                    Last 7d
                  </Text>
                  <Box flexDirection="row" alignItems="center" gap="xs">
                    <Text size="footnote" weight="semibold" tabular>
                      {money(salesStats.last7d.netSales, v.sales.currency)}
                    </Text>
                    {salesStats.last7d.deltaPct !== null && (
                      <Text
                        size="caption"
                        tabular
                        color={
                          scorecardChangeTone(salesStats.last7d.deltaPct, 'higher-better') === 'success'
                            ? 'success'
                            : scorecardChangeTone(salesStats.last7d.deltaPct, 'higher-better') === 'error'
                              ? 'error'
                              : undefined
                        }
                        dimColor={scorecardChangeTone(salesStats.last7d.deltaPct, 'higher-better') === 'neutral'}
                      >
                        {formatSignedPercent(salesStats.last7d.deltaPct)}
                      </Text>
                    )}
                  </Box>
                </Box>
              )}
              {salesStats.yesterday !== null && (
                <Box flexDirection="column" gap={0} width="33%" flexGrow={1}>
                  <Text size="caption" dimColor>
                    {monthDay(salesStats.yesterday.day)}
                  </Text>
                  <Text size="footnote" weight="semibold" tabular>
                    {money(salesStats.yesterday.netSales, v.sales.currency)}
                  </Text>
                </Box>
              )}
              {has30dWindow && (
                <Box flexDirection="column" gap={0} width="33%" flexGrow={1}>
                  <Text size="caption" dimColor>
                    {activeSalesWindow === '30d' ? 'MTD' : 'Last 30d'}
                  </Text>
                  <Text size="footnote" weight="semibold" tabular>
                    {money(
                      activeSalesWindow === '30d' ? salesStats.mtd.netSales : salesStats.last30.netSales,
                      v.sales.currency,
                    )}
                  </Text>
                </Box>
              )}
            </Box>
          )}
        </Box>
      )}

      {/* Executive Scorecard Headline KPIs (from pre-computed Scorecard Project) */}
      {tab === 'data' && scorecard && headlinePairs.length > 0 && (
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
            <Text size="caption" weight="semibold" dimColor>
              Scorecard
            </Text>
            {scorecard.period && (
              <Text size="caption" dimColor tabular>
                {scorecard.period}
              </Text>
            )}
          </Box>
          <Box flexDirection="column" gap="xs">
            {headlinePairs.map((pair, rowIdx) => (
              <Box key={`kpi-row:${rowIdx}`} flexDirection="row" gap="xs">
                {pair.map(metric => {
                  const tone = scorecardChangeTone(metric.change, metric.direction)
                  const primary = metric.ytd ?? metric.quarterToDate ?? '—'
                  const secondary =
                    metric.ytd !== null && metric.quarterToDate !== null
                      ? `${scorecard.labels?.quarterToDate ?? 'QTD'} ${metric.quarterToDate}`
                      : metric.benchmark !== null
                        ? `Benchmark ${metric.benchmark}`
                        : null
                  return (
                    <Box
                      key={`kpi:${metric.label}`}
                      width="50%"
                      flexGrow={1}
                      flexDirection="column"
                      gap={0}
                      borderStyle="round"
                      borderDimColor
                      paddingX="sm"
                      paddingY="xs"
                    >
                      <Button
                        key={`kpi-ask:${metric.label}`}
                        plain
                        onPress={() =>
                          actions.onAddToThread(scorecardPrompt(v.team ?? '', metric, scorecard.labels))
                        }
                      >
                        <Text size="caption" dimColor wrap="truncate-end">
                          {metric.label}
                        </Text>
                      </Button>
                      <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end" gap="xs">
                        <Text size="heading" weight="semibold" tabular>
                          {primary}
                        </Text>
                        {metric.change !== null && (
                          <Text
                            size="caption"
                            weight="medium"
                            tabular
                            color={tone === 'success' ? 'success' : tone === 'error' ? 'error' : undefined}
                            dimColor={tone === 'neutral'}
                          >
                            {formatSignedPercent(metric.change)}
                          </Text>
                        )}
                      </Box>
                      {secondary && (
                        <Text size="caption" dimColor tabular wrap="truncate-end">
                          {secondary}
                        </Text>
                      )}
                    </Box>
                  )
                })}
                {pair.length === 1 && <Box width="50%" flexGrow={1} />}
              </Box>
            ))}
          </Box>
        </Box>
      )}

      {/* Monthly Revenue YoY Trend (from Scorecard monthly section) */}
      {tab === 'data' && scorecard && monthlySeries.length >= 2 && (
        <Box flexDirection="column" gap="xs" borderStyle="round" borderDimColor paddingX="sm" paddingY="sm">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
            <Text size="caption" weight="semibold">
              Monthly Revenue
            </Text>
            <Box flexDirection="row" alignItems="center" gap="sm">
              {monthlyYoy !== null && (
                <Text
                  size="caption"
                  weight="medium"
                  tabular
                  color={
                    scorecardChangeTone(monthlyYoy, 'higher-better') === 'success'
                      ? 'success'
                      : scorecardChangeTone(monthlyYoy, 'higher-better') === 'error'
                        ? 'error'
                        : undefined
                  }
                  dimColor={scorecardChangeTone(monthlyYoy, 'higher-better') === 'neutral'}
                >
                  {`${formatSignedPercent(monthlyYoy)} YoY`}
                </Text>
              )}
              <Text size="caption" dimColor>
                vs prior year
              </Text>
            </Box>
          </Box>
          {Svg ? (
            <Svg
              source={monthlyRevenueSvg(monthlySeries, sparkStroke, sparkWidth, 56)}
              alt="Monthly revenue compared with prior year"
              height={56}
            />
          ) : (
            <Text color={accent}>
              {textSparkline(monthlySeries.map(m => m.revenue ?? 0))}
            </Text>
          )}
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
            <Text size="caption" dimColor tabular>
              {monthlySeries[0]?.month ?? ''}
            </Text>
            <Box flexDirection="row" alignItems="center" gap="sm">
              {latestMonth && latestMonth.revenue !== null && (
                <Text size="caption" dimColor tabular>
                  {`${latestMonth.month} ${money(latestMonth.revenue, v.sales?.currency ?? 'USD')}`}
                </Text>
              )}
              {monthlyPaidMedia > 0 && (
                <Text size="caption" dimColor tabular>
                  {`Paid ${compact(monthlyPaidMedia)}`}
                </Text>
              )}
            </Box>
          </Box>
        </Box>
      )}

      {/* Traffic & Attribution Sources (Top Channels) */}
      {tab === 'data' && scorecard && scorecard.trafficSources.length > 0 && (
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
            <Text size="caption" weight="semibold" dimColor>
              Top Channels
            </Text>
            <Text size="caption" dimColor>
              {scorecard.trafficRevenueLabel ?? 'Revenue'}
            </Text>
          </Box>
          <Box flexDirection="column" gap="xs">
            {scorecard.trafficSources.slice(0, 5).map(row => (
              <Box
                key={`channel:${row.source}`}
                flexDirection="row"
                justifyContent="space-between"
                alignItems="center"
                gap="sm"
              >
                <Text size="footnote" wrap="truncate-end">
                  {row.source}
                </Text>
                <Box flexDirection="row" alignItems="center" gap="sm">
                  {row.sessions !== null && (
                    <Text size="caption" dimColor tabular>
                      {`${compact(row.sessions)} visits`}
                    </Text>
                  )}
                  {row.revenue !== null && (
                    <Text size="footnote" weight="medium" tabular>
                      {row.revenue}
                    </Text>
                  )}
                </Box>
              </Box>
            ))}
          </Box>
        </Box>
      )}

      {/* B2B Pipeline & Delivery Health (when present on Scorecard) */}
      {tab === 'data' && scorecard && scorecard.pipeline.length > 0 && (
        <Box flexDirection="column" gap="xs">
          <Text size="caption" weight="semibold" dimColor>
            Pipeline
          </Text>
          <Box flexDirection="column" gap="xs">
            {scorecard.pipeline.map(stage => (
              <Box
                key={`stage:${stage.stage}`}
                flexDirection="row"
                justifyContent="space-between"
                alignItems="center"
                gap="sm"
              >
                <Text size="footnote" wrap="truncate-end">
                  {stage.stage}
                </Text>
                <Box flexDirection="row" alignItems="center" gap="sm">
                  <Text size="caption" dimColor tabular>
                    {`${whole(stage.deals)} deals`}
                  </Text>
                  {stage.value && (
                    <Text size="footnote" weight="medium" tabular>
                      {stage.value}
                    </Text>
                  )}
                </Box>
              </Box>
            ))}
          </Box>
        </Box>
      )}

      {tab === 'data' && scorecard && scorecard.openWork.length > 0 && (
        <Box flexDirection="row" justifyContent="space-between" gap="sm" borderStyle="round" borderDimColor paddingX="sm" paddingY="xs">
          {scorecard.openWork.map(item => (
            <Box key={`work:${item.measure}`} flexDirection="column" gap={0}>
              <Text size="caption" dimColor>
                {item.measure}
              </Text>
              <Text size="footnote" weight="semibold" tabular>
                {whole(item.tasks)}
              </Text>
            </Box>
          ))}
        </Box>
      )}

      {/* Expandable Scorecard Sections (click any section to inspect all metrics, click any metric to ask Claude) */}
      {tab === 'data' && scorecard && scorecardSections.length > 0 && (
        <Box flexDirection="column" gap="xs">
          <Text size="caption" weight="semibold" dimColor>
            All Metrics
          </Text>
          <Box flexDirection="column" gap="xs">
            {scorecardSections.map(section => {
              const rows = scorecard.metrics.filter(m => !m.status && m.section === section)
              const isOpen = v.expandedScorecardSection === section
              return (
                <Box key={`sc-sec:${section}`} flexDirection="column" gap="xs">
                  <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
                    <Button
                      key={`sc-toggle:${section}`}
                      plain
                      onPress={() => actions.onToggleScorecardSection(section)}
                    >
                      <Text size="footnote" weight={isOpen ? 'semibold' : 'medium'}>
                        {`${isOpen ? '▾' : '▸'} ${section}`}
                      </Text>
                    </Button>
                    <Text size="caption" dimColor tabular>
                      {String(rows.length)}
                    </Text>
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
                      {rows.map(metric => {
                        const tone = scorecardChangeTone(metric.change, metric.direction)
                        return (
                          <Box
                            key={`sc-row:${section}:${metric.label}`}
                            flexDirection="row"
                            justifyContent="space-between"
                            alignItems="center"
                            gap="sm"
                          >
                            <Button
                              key={`sc-ask:${section}:${metric.label}`}
                              plain
                              onPress={() =>
                                actions.onAddToThread(
                                  scorecardPrompt(v.team ?? '', metric, scorecard.labels),
                                )
                              }
                            >
                              <Text size="caption" wrap="truncate-end">
                                {metric.label}
                              </Text>
                            </Button>
                            <Box flexDirection="row" alignItems="center" gap="sm">
                              {metric.quarterToDate && (
                                <Text size="caption" dimColor tabular>
                                  {metric.quarterToDate}
                                </Text>
                              )}
                              {metric.ytd && (
                                <Text size="caption" weight="semibold" tabular>
                                  {metric.ytd}
                                </Text>
                              )}
                              {metric.change !== null && (
                                <Text
                                  size="caption"
                                  tabular
                                  color={
                                    tone === 'success'
                                      ? 'success'
                                      : tone === 'error'
                                        ? 'error'
                                        : undefined
                                  }
                                  dimColor={tone === 'neutral'}
                                >
                                  {formatSignedPercent(metric.change)}
                                </Text>
                              )}
                            </Box>
                          </Box>
                        )
                      })}
                    </Box>
                  )}
                </Box>
              )
            })}
          </Box>
        </Box>
      )}

      {/* Roadmap Goals */}
      {tab === 'work' && v.goals.length > 0 && (
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center">
            <Text size="caption" weight="semibold" dimColor>
              Goals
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
      {tab === 'work' && decisions.length > 0 && (
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center">
            <Text size="caption" weight="semibold" dimColor>
              Decisions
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
      {tab === 'sources' && (
        <Box flexDirection="row" flexWrap="wrap" gap="xs" alignItems="center">
          {v.sources.map(source => (
            <Box key={`source:${source}`} borderStyle="round" borderDimColor paddingX="xs">
              <Text size="caption" dimColor>
                {source}
              </Text>
            </Box>
          ))}
        </Box>
      )}

      {/* Staff Monthly Coding Work */}
      {tab === 'data' && v.card?.work && (v.card.work.threads > 0 || v.card.work.turns > 0) && (
        <Box flexDirection="column" gap="xs" borderStyle="round" borderDimColor paddingX="sm" paddingY="xs">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center">
            <Text size="caption" weight="semibold" dimColor>
              Won Code
            </Text>
            <Text size="caption" dimColor>
              {utcMonthName()}
            </Text>
          </Box>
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
      {tab === 'projects' && (
        <Box flexDirection="column" gap="xs">
          {v.projects.length === 0 && (
            <Text size="footnote" dimColor>
              No Projects
            </Text>
          )}
          {folders.map(folder => (
            <Box key={`folder:${folder}`} flexDirection="column" gap={0}>
              {folder !== '' && (
                <Text size="caption" dimColor>
                  {folder}
                </Text>
              )}
              {v.projects
                .filter(p => (p.folder ?? '') === folder)
                .map(p => (
                  <Button key={`project:${p.project}`} plain onPress={() => actions.onOpenProject(p)}>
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

  return (
    <Box flexDirection="column" gap="md" paddingX="sm" paddingY="xs">
      {frozenHeader}
      {tab === 'chat' ? (
        <Box flexDirection="column" gap="md">
          {v.chat && chatMessages.length === 0 && (
            <Text size="footnote" dimColor>
              No messages
            </Text>
          )}
          {(hiddenChatCount > 0 || (v.chatLimit ?? DEFAULT_CHAT_COUNT) > DEFAULT_CHAT_COUNT) && (
            <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
              {hiddenChatCount > 0 ? (
                <Button key="chat-earlier" plain dimColor onPress={actions.onShowEarlierChat}>
                  <Text size="caption" dimColor>
                    {`Earlier messages (${hiddenChatCount})`}
                  </Text>
                </Button>
              ) : (
                <Text size="caption" dimColor>
                  {`Showing all ${chatMessages.length} messages`}
                </Text>
              )}
              {(v.chatLimit ?? DEFAULT_CHAT_COUNT) > DEFAULT_CHAT_COUNT && (
                <Button key="chat-latest" plain dimColor onPress={actions.onResetChatLimit}>
                  <Text size="caption" dimColor>
                    Latest only
                  </Text>
                </Button>
              )}
            </Box>
          )}
          {shownChat.length > 0 && chatStream}
          {chatFooter}
        </Box>
      ) : (
        nonChatBody
      )}
    </Box>
  )
}
