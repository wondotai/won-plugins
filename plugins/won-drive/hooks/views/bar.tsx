/* @jsxRuntime classic */
/* @jsx h */
/* @jsxFrag Fragment */
import type { Elements, RenderElement } from 'claude-code'

import type { DriveView } from '../../types'
import { formatDateRange, money, monthToDate } from '../logic/panel'

export type BarKit = Pick<Elements['terminal'], 'Box' | 'Text' | 'Button'>

/**
 * Quiet one-line AbovePrompt summary shown when a Drive team is active
 * and the docked pane is currently closed.
 */
export function barView(
  kit: BarKit,
  v: DriveView,
  onOpen: () => void,
  onToggleLock: () => void,
): RenderElement {
  const { Box, Text, Button } = kit
  const mtd = v.sales ? monthToDate(v.sales.days) : null
  const rangeLabel = v.sales ? formatDateRange(v.sales.days) : null
  const accent = v.card?.accent?.light ?? v.card?.accent?.night

  const parts: string[] = []
  if (mtd !== null) {
    parts.push(
      `${money(mtd.netSales, v.sales?.currency ?? null)}${rangeLabel ? ` (${rangeLabel})` : ''}`,
    )
  }
  if (v.goals.length > 0) {
    parts.push(`${v.goals.length} ${v.goals.length === 1 ? 'goal' : 'goals'}`)
  }

  return (
    <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
      <Box flexDirection="row" alignItems="center" gap="xs">
        <Text size="footnote" weight="semibold" color={accent}>
          {v.team ?? 'Won Drive'}
        </Text>
        {parts.length > 0 && (
          <Text size="caption" dimColor tabular>
            {`· ${parts.join(' · ')}`}
          </Text>
        )}
      </Box>
      <Box flexDirection="row" alignItems="center" gap="sm">
        {v.teams.length > 1 && (
          <Button key="bar-lock" plain dimColor onPress={onToggleLock}>
            <Text size="caption" dimColor>
              {v.locked ? '🔒' : '🔓'}
            </Text>
          </Button>
        )}
        <Button key="bar-open" plain onPress={onOpen}>
          <Text size="caption" weight="medium">
            Open Drive
          </Text>
        </Button>
      </Box>
    </Box>
  )
}
