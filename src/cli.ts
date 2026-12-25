import { parseArgs } from 'node:util'
import { loadConfig, type Config, type Env } from './config/env.js'
import { createClient, type FetchLike } from './github/client.js'
import { createGithubQueue } from './github/queue.js'
import { createLogger } from './logger.js'
import { runLoop, runOnce } from './runner/service.js'
import { createStatus } from './status/store.js'
import { describeVersion, REVISION, VERSION } from './version.js'
import { listenWeb } from './web/listen.js'

export interface Output {
  out(line: string): void
  err(line: string): void
}

export interface Deps {
  fetch?: FetchLike
  signal?: AbortSignal
  sleep?(seconds: number, signal: AbortSignal): Promise<void>
}

const USAGE = [
  'Usage: tsugi <command> [--dry-run]',
  '',
  'Commands:',
  '  check   check the configuration',
  '  once    go through the queue one time',
  '  start   keep going through the queue',
]

function sleepFor(seconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, seconds * 1000)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

function hide(token: string): string {
  return token.length < 12 ? '****' : `****${token.slice(-4)}`
}

function describeWeb({ web }: Config): string {
  if (!web) return 'web page: off'
  return `web page: port ${web.port}, ${web.password === undefined ? 'no password' : 'with a password'}`
}

function describe(config: Config): string[] {
  return [
    `token: ${hide(config.token)}`,
    `repositories: ${config.repos.map((repo) => `${repo.owner}/${repo.name}`).join(', ')}`,
    `base branch: ${config.baseBranch}`,
    `queue label: ${config.queueLabel}`,
    `failed label: ${config.failedLabel}`,
    `active label: ${config.activeLabel}`,
    `priority labels: ${config.priorityLabels.join(', ')}`,
    `merge method: ${config.mergeMethod}`,
    `required checks: ${config.requiredChecks.join(', ')}`,
    `poll every: ${config.pollSeconds} seconds`,
    `poll every while it works: ${config.activePollSeconds} seconds`,
    `CI timeout: ${config.ciTimeoutMinutes} minutes`,
    `dry run: ${config.dryRun ? 'yes' : 'no'}`,
    describeWeb(config),
  ]
}

function check(env: Env, output: Output): number {
  const result = loadConfig(env)
  if (!result.ok) {
    for (const error of result.errors) output.err(error)
    return 1
  }
  output.out('the configuration is good')
  for (const line of describe(result.config)) output.out(line)
  return 0
}

function build(config: Config, write: (line: string) => void, deps: Deps) {
  const client = createClient({
    token: config.token,
    apiUrl: config.apiUrl,
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  })
  return {
    repos: config.repos,
    port: createGithubQueue(client, config),
    rules: config,
    now: () => Date.now(),
    log: createLogger(config.logLevel, write),
  }
}

function observe(config: Config, output: Output) {
  const status = createStatus({
    now: Date.now,
    startedAt: Date.now(),
    info: {
      dryRun: config.dryRun,
      pollSeconds: config.pollSeconds,
      version: describeVersion(VERSION, REVISION),
      repos: config.repos.map((repo) => `${repo.owner}/${repo.name}`),
    },
  })
  const write = (line: string) => {
    output.out(line)
    status.addLog(line)
  }
  return { status, write }
}

async function once(config: Config, output: Output, deps: Deps): Promise<number> {
  const input = { ...build(config, output.out, deps), dryRun: config.dryRun }
  return runOnce(input)
}

async function start(config: Config, output: Output, deps: Deps): Promise<number> {
  const { status, write } = observe(config, output)
  const input = { ...build(config, write, deps), dryRun: config.dryRun, onPass: status.recordPass }
  const signal = deps.signal ?? new AbortController().signal
  const sleep = deps.sleep ?? sleepFor
  if (config.web) {
    const opened = await listenWeb({ ...config.web, status, signal })
    if (!opened.ok) {
      output.err(opened.error)
      return 1
    }
    input.log.info('web page open', { port: opened.value })
  }
  input.log.info('started', {
    version: describeVersion(VERSION, REVISION),
    repos: config.repos.length,
    dryRun: config.dryRun,
  })
  await runLoop({
    ...input,
    pollSeconds: config.pollSeconds,
    activePollSeconds: config.activePollSeconds,
    signal,
    sleep: (seconds) => sleep(seconds, signal),
  })
  input.log.info('stopped')
  return 0
}

export async function main(
  argv: string[],
  env: Env,
  output: Output,
  deps: Deps = {}
): Promise<number> {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { 'dry-run': { type: 'boolean' } },
  })
  const [command] = positionals
  if (command === undefined) {
    for (const line of USAGE) output.out(line)
    return 0
  }
  if (command === 'check') return check(env, output)
  if (command !== 'once' && command !== 'start') {
    output.err(`unknown command: ${command}`)
    return 2
  }
  const result = loadConfig(env)
  if (!result.ok) {
    for (const error of result.errors) output.err(error)
    return 1
  }
  const dryRun = values['dry-run'] === true || result.config.dryRun
  const config = { ...result.config, dryRun }
  return command === 'once' ? once(config, output, deps) : start(config, output, deps)
}
