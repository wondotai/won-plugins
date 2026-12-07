import type { TeamRepositoryEntry } from '../../types'

const OWNER_MATCH = 1
const REPOSITORY_MATCH = 2

/**
 * Normalizes a git remote URL (SSH, HTTPS, ssh://) to `host/owner/repo` in lowercase,
 * matching Won Drive's ADR 0119 repository format. Returns null for unrecognized URLs.
 */
export function normalizeRemoteUrl(remote: string | null | undefined): string | null {
  if (!remote) return null
  const trimmed = remote.trim()
  if (trimmed === '') return null

  let host: string | null = null
  let pathPart: string | null = null

  // SCP-style SSH: git@github.com:owner/repo.git
  const scp = /^(?:[^@/\s]+@)?([a-zA-Z0-9.-]+):([^/].*)$/.exec(trimmed)
  if (scp && !trimmed.includes('://')) {
    host = scp[1] ?? null
    pathPart = scp[2] ?? null
  } else {
    try {
      const parsed = new URL(trimmed)
      if (parsed.hostname) {
        host = parsed.hostname
        pathPart = parsed.pathname.replace(/^\/+/, '')
      }
    } catch {
      return null
    }
  }

  if (!host || !pathPart) return null
  const cleaned = pathPart
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
    .replace(/^\/+/, '')
  const segments = cleaned.split('/').filter(Boolean)
  if (segments.length < 2) return null

  return `${host.toLowerCase()}/${segments.join('/').toLowerCase()}`
}

function repositoryMatch(entry: string, key: string): number {
  const listed = entry.trim().toLowerCase()
  if (listed === key) return REPOSITORY_MATCH
  // An entry with no owner would claim an entire host.
  return listed.includes('/') && key.startsWith(`${listed}/`) ? OWNER_MATCH : 0
}

/**
 * Resolves the single Drive team listing `repoKey`, or null.
 * Exact `host/owner/repo` beats `host/owner`; ties return null (1:1 with Won Code's driveTeamForRepository).
 */
export function driveTeamForRepository(
  repoKey: string | null | undefined,
  teams: readonly TeamRepositoryEntry[],
): string | null {
  if (!repoKey) return null
  const key = repoKey.trim().toLowerCase()
  if (key === '') return null

  let best = 0
  let matched = new Set<string>()
  for (const team of teams) {
    let score = 0
    for (const entry of team.repositories) {
      const candidate = repositoryMatch(entry, key)
      if (candidate > score) score = candidate
    }
    if (score === 0 || score < best) continue
    if (score > best) matched = new Set()
    best = score
    matched.add(team.name)
  }

  if (matched.size !== 1) return null
  return [...matched][0] ?? null
}

/** Parses `GET /api/connected-apps/teams` response defensively. */
export function readTeamRepositories(answer: unknown): TeamRepositoryEntry[] {
  if (typeof answer !== 'object' || answer === null) return []
  const raw = (answer as { teams?: unknown }).teams
  if (!Array.isArray(raw)) return []
  const result: TeamRepositoryEntry[] = []
  for (const item of raw) {
    if (typeof item === 'string' && item.trim() !== '') {
      result.push({ name: item.trim(), repositories: [] })
      continue
    }
    if (typeof item !== 'object' || item === null) continue
    const name = (item as { name?: unknown }).name
    if (typeof name !== 'string' || name.trim() === '') continue
    const repos = (item as { repositories?: unknown }).repositories
    result.push({
      name: name.trim(),
      repositories: Array.isArray(repos)
        ? repos.filter((r): r is string => typeof r === 'string' && r.trim() !== '').map(r => r.trim())
        : [],
    })
  }
  return result
}
