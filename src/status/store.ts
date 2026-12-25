import type { QueueItem } from '../core/view.js'
import type { TickOutcome, TickReport } from '../runner/tick.js'
import { describeDecision } from '../core/describe.js'

const LEVELS = ['debug', 'info', 'warn', 'error'] as const

export type LogLevelName = (typeof LEVELS)[number]

export interface LogEntry {
  line: string
  level: LogLevelName
}

export interface PassRecord {
  at: number
  durationMs: number
  outcome: TickOutcome
  decision: string | undefined
  error: string | undefined
  waitSeconds?: number
}

export interface RepoSnapshot {
  name: string
  lastPass: PassRecord | undefined
  queue: QueueItem[]
}

export interface Snapshot {
  startedAt: number
  now: number
  dryRun: boolean
  pollSeconds: number
  version: string
  repos: RepoSnapshot[]
}

export type StatusEvent = { type: 'status'; snapshot: Snapshot } | { type: 'log'; entry: LogEntry }

interface StatusOptions {
  now: () => number
  startedAt: number
  info: { dryRun: boolean; pollSeconds: number; version: string; repos: string[] }
  logLimit?: number
}

export interface Status {
  recordPass(repo: string, report: TickReport, durationMs: number): void
  addLog(line: string): void
  snapshot(): Snapshot
  logs(): LogEntry[]
  subscribe(listener: (event: StatusEvent) => void): () => void
}

function levelOf(line: string): LogLevelName {
  const word = line.split(' ')[1]
  return LEVELS.find((level) => level === word) ?? 'info'
}

export function createStatus(options: StatusOptions): Status {
  const limit = options.logLimit ?? 500
  const repos = new Map<string, RepoSnapshot>(
    options.info.repos.map((name) => [name, { name, lastPass: undefined, queue: [] }])
  )
  const logs: LogEntry[] = []
  const listeners = new Set<(event: StatusEvent) => void>()

  function emit(event: StatusEvent): void {
    for (const listener of listeners) listener(event)
  }

  function snapshot(): Snapshot {
    return {
      startedAt: options.startedAt,
      now: options.now(),
      dryRun: options.info.dryRun,
      pollSeconds: options.info.pollSeconds,
      version: options.info.version,
      repos: [...repos.values()],
    }
  }

  return {
    recordPass(repo, report, durationMs) {
      const known = repos.get(repo)
      const keep = report.outcome === 'error' && report.queue.length === 0
      const lastPass: PassRecord = {
        at: options.now(),
        durationMs,
        outcome: report.outcome,
        decision: report.decision ? describeDecision(report.decision) : undefined,
        error: report.error,
        ...(report.waitSeconds === undefined ? {} : { waitSeconds: report.waitSeconds }),
      }
      repos.set(repo, {
        name: repo,
        lastPass,
        queue: keep ? (known?.queue ?? []) : report.queue,
      })
      emit({ type: 'status', snapshot: snapshot() })
    },
    addLog(line) {
      const entry = { line, level: levelOf(line) }
      logs.push(entry)
      if (logs.length > limit) logs.splice(0, logs.length - limit)
      emit({ type: 'log', entry })
    },
    snapshot,
    logs: () => [...logs],
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
