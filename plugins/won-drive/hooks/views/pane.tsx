/* @jsxRuntime classic */
/* @jsx h */
/* @jsxFrag Fragment */
import type { Elements, RenderElement } from 'claude-code'

import type { DriveGoalStanding, DriveView, Project, TeamGoal } from '../../types'
import {
  compact,
  driveGoalStanding,
  goalPrompt,
  money,
  monthDay,
  monthToDate,
  sparklineSvg,
  teamHeroSvg,
  textSparkline,
  whole,
} from '../logic/panel'

const SHOWN_DECISIONS = 3
const SHOWN_SOURCES = 6

export type PaneKit = Pick<
  Elements['terminal'],
  'Box' | 'Text' | 'Button' | 'Input' | 'Link'
> & {
  Svg?: Elements['desktop']['Svg']
}

export type PaneActions = {
  onRefresh: () => void | Promise<void>
  onToggleLock: () => void | Promise<void>
  onToggleGoal: (goalId: string) => void | Promise<void>
  onToggleAllDecisions: () => void | Promise<void>
  onToggleAllSources: () => void | Promise<void>
  onToggleProjects: () => void | Promise<void>
  onAddToThread: (text: string) => void | Promise<void>
  onOpenProject: (project: Project) => void | Promise<void>
  onAsk: (request: string) => void | Promise<void>
  onCopyLink: (surface: string) => void | Promise<void>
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
            {`${whole(mtd.orders)} orders · MTD`}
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

/** Sleek single-team Won Drive panel (`placement === 'dock' | 'inline'`), styled for Desktop + Terminal. */
export function paneView(
  kit: PaneKit,
  v: DriveView,
  bodyColumns: number,
  actions: PaneActions,
): RenderElement {
  const { Box, Text, Button, Input, Link, Svg } = kit
  const accent = v.card?.accent?.light ?? v.card?.accent?.night
  const sparkStroke = v.card?.accent?.night ?? v.card?.accent?.light ?? '#6366f1'
  const today = todayUtc()
  const decisions = v.activity.filter(entry => entry.kind === 'Decision')
  const shownDecisions = v.showAllDecisions ? decisions : decisions.slice(0, SHOWN_DECISIONS)
  const hiddenSources = v.showAllSources ? 0 : Math.max(0, v.sources.length - SHOWN_SOURCES)
  const shownSources = hiddenSources > 0 ? v.sources.slice(0, SHOWN_SOURCES) : v.sources
  const folders = [...new Set(v.projects.map(p => p.folder ?? ''))]

  const mtd = v.sales ? monthToDate(v.sales.days) : null
  const completeDays = v.sales ? v.sales.days.filter(day => day.day < today) : []
  const sparkSourceDays =
    completeDays.length >= 3 ? completeDays : (v.sales?.days ?? [])
  const sparkValues = sparkSourceDays.map(day => day.netSales)
  const panelWidth = Math.max(220, Math.min(340, bodyColumns * 7))

  const subtitleParts = [
    v.card?.agent?.name ? `Agent · ${v.card.agent.name}` : null,
    displayHost(v.card?.website),
    v.matchedTeam && v.matchedTeam === v.team ? 'Repo linked' : null,
  ].filter((part): part is string => part !== null)
  const subtitle = subtitleParts.length > 0 ? subtitleParts.join(' · ') : null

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
      {/* Sleek Team Hero Header — no selector dropdown, quiet utility actions */}
      <Box flexDirection="column" gap="xs">
        {Svg && v.team ? (
          <Svg
            source={teamHeroSvg(v.team, subtitle, accent ?? '#18181b', panelWidth)}
            alt={subtitle ? `${v.team} — ${subtitle}` : v.team}
            width={panelWidth}
            height={subtitle ? 58 : 44}
          />
        ) : (
          <Box flexDirection="column" gap={0}>
            <Text size="title" weight="semibold" color={accent}>
              {v.team ?? 'Won Drive'}
            </Text>
            {subtitle && (
              <Text size="caption" dimColor>
                {subtitle}
              </Text>
            )}
          </Box>
        )}

        <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
          <Box flexDirection="row" alignItems="center" gap="sm">
            {v.team && (
              <Button key="lock" plain dimColor onPress={actions.onToggleLock}>
                <Text size="caption" dimColor>
                  {v.locked ? '🔒 Scoped to team' : '🔓 All teams'}
                </Text>
              </Button>
            )}
            {v.card?.website && <Link href={v.card.website} label="Website" />}
          </Box>
          <Button key="refresh" plain dimColor onPress={actions.onRefresh}>
            <Text size="caption" dimColor>
              {v.status === 'idle' ? 'Load' : '↻ Refresh'}
            </Text>
          </Button>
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

      {/* Sales Card (Month to date + Area Sparkline) */}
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
            <Text size="caption" dimColor>
              Month to date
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
                source={sparklineSvg(sparkValues, sparkStroke, panelWidth - 24, 40)}
                alt={`${v.sales.source} daily net sales sparkline`}
                width={panelWidth - 24}
                height={40}
              />
            ) : (
              <Text color={accent}>{textSparkline(sparkValues)}</Text>
            ))}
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

      {/* Ask the Agent */}
      {v.team && (
        <Box flexDirection="column" gap="xs">
          <Text size="caption" weight="semibold" dimColor>
            ASK THE AGENT
          </Text>
          <Input
            key="ask"
            placeholder="Draft a request for Drive…"
            submitLabel="Link"
            onSubmit={actions.onAsk}
          />
          {v.link && (
            <Box flexDirection="row" alignItems="center" gap="sm">
              <Link href={v.link} label="Open in Drive" />
              <Button key="copy" plain dimColor onPress={press => actions.onCopyLink(press.surface)}>
                <Text size="caption" dimColor>
                  Copy link
                </Text>
              </Button>
            </Box>
          )}
        </Box>
      )}
    </Box>
  )
}
