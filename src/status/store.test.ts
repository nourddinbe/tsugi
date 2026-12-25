import { describe, expect, it } from 'vitest'
import { describeDecision } from '../core/describe.js'
import { createStatus, type StatusEvent } from './store.js'
import type { TickReport } from '../runner/tick.js'

const INFO = { dryRun: false, pollSeconds: 60, version: '0.1.1 (634f527)', repos: ['o/a', 'o/b'] }
const CLOCK = { now: () => 5000, startedAt: 1000 }

function make(logLimit = 3) {
  return createStatus({ ...CLOCK, info: INFO, logLimit })
}

const REPORT: TickReport = {
  outcome: 'none',
  decision: { kind: 'wait', number: 4, reason: 'checks_running' },
  queue: [
    {
      number: 4,
      title: 'a title',
      position: 1,
      state: 'turn',
      active: true,
      priority: 'priority: normal',
      createdAt: 10,
      note: 'wait: checks_running',
    },
  ],
}

describe('describeDecision', () => {
  it.each([
    [{ kind: 'idle' }, 'idle'],
    [{ kind: 'activate', number: 1 }, 'activate'],
    [{ kind: 'update', number: 1 }, 'update'],
    [{ kind: 'merge', number: 1, sha: 'x' }, 'merge'],
    [{ kind: 'wait', number: 1, reason: 'checks_running' }, 'wait: checks_running'],
    [{ kind: 'fail', number: 1, reason: 'draft' }, 'fail: draft'],
  ] as const)('writes %j as %s', (decision, text) => {
    expect(describeDecision(decision)).toBe(text)
  })
})

describe('snapshot', () => {
  it('starts with a repository entry for each one and no pass yet', () => {
    const { repos } = make().snapshot()
    expect(repos).toEqual([
      { name: 'o/a', lastPass: undefined, queue: [] },
      { name: 'o/b', lastPass: undefined, queue: [] },
    ])
  })

  it('has the service data', () => {
    expect(make().snapshot()).toEqual({
      startedAt: 1000,
      now: 5000,
      dryRun: false,
      pollSeconds: 60,
      version: '0.1.1 (634f527)',
      repos: expect.any(Array),
    })
  })

  it('records the last pass and the queue of a repository', () => {
    const status = make()
    status.recordPass('o/a', REPORT, 120)
    const [first] = status.snapshot().repos
    expect(first?.lastPass).toEqual({
      at: 5000,
      durationMs: 120,
      outcome: 'none',
      decision: 'wait: checks_running',
      error: undefined,
    })
    expect(first?.queue).toHaveLength(1)
  })

  it('keeps the last queue when a pass fails before reading it', () => {
    const status = make()
    status.recordPass('o/a', REPORT, 1)
    status.recordPass('o/a', { outcome: 'error', error: 'boom', queue: [] }, 1)
    const [first] = status.snapshot().repos
    expect(first?.queue).toHaveLength(1)
    expect(first?.lastPass).toMatchObject({ outcome: 'error', error: 'boom' })
  })

  it('shows the wait that GitHub asked for', () => {
    const status = make()
    status.recordPass('o/a', { outcome: 'error', error: 'limit', waitSeconds: 90, queue: [] }, 1)
    expect(status.snapshot().repos[0]?.lastPass?.waitSeconds).toBe(90)
  })

  it('adds a repository it did not know', () => {
    const status = make()
    status.recordPass('o/new', REPORT, 1)
    expect(status.snapshot().repos.map((repo) => repo.name)).toContain('o/new')
  })
})

describe('logs', () => {
  it('reads the level from the line', () => {
    const status = make()
    status.addLog('2026-12-12T10:00:00.000Z warn slow down repo=o/a')
    expect(status.logs()).toEqual([
      { line: '2026-12-12T10:00:00.000Z warn slow down repo=o/a', level: 'warn' },
    ])
  })

  it('says info when the line has no known level', () => {
    const status = make()
    status.addLog('something odd')
    expect(status.logs()[0]?.level).toBe('info')
  })

  it('keeps only the last ones', () => {
    const status = make(3)
    for (const n of [1, 2, 3, 4, 5]) status.addLog(`2026-12-12T10:00:0${n}.000Z info line ${n}`)
    expect(status.logs().map((entry) => entry.line.slice(-1))).toEqual(['3', '4', '5'])
  })
})

describe('subscribe', () => {
  it('tells about a new pass and a new log', () => {
    const status = make()
    const events: StatusEvent[] = []
    status.subscribe((event) => events.push(event))
    status.recordPass('o/a', REPORT, 1)
    status.addLog('2026-12-12T10:00:00.000Z info hi')
    expect(events.map((event) => event.type)).toEqual(['status', 'log'])
  })

  it('stops telling after it is unsubscribed', () => {
    const status = make()
    const events: StatusEvent[] = []
    const stop = status.subscribe((event) => events.push(event))
    stop()
    status.addLog('2026-12-12T10:00:00.000Z info hi')
    expect(events).toEqual([])
  })
})
