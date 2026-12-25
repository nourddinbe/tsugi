import { createServer } from 'node:net'
import { describe, expect, it } from 'vitest'
import { createStatus } from '../status/store.js'
import { listenWeb } from './listen.js'

function status() {
  return createStatus({
    now: () => 1,
    startedAt: 0,
    info: { dryRun: false, pollSeconds: 60, version: '0.1.1', repos: [] },
  })
}

describe('listenWeb', () => {
  it('opens the port and answers', async () => {
    const stop = new AbortController()
    const result = await listenWeb({
      status: status(),
      password: undefined,
      port: 0,
      signal: stop.signal,
    })
    if (!result.ok) throw new Error(result.error)
    expect((await fetch(`http://127.0.0.1:${result.value}/health`)).status).toBe(200)
    stop.abort()
  })

  it('closes when it is told to stop, even with a stream open', async () => {
    const stop = new AbortController()
    const result = await listenWeb({
      status: status(),
      password: undefined,
      port: 0,
      signal: stop.signal,
    })
    if (!result.ok) throw new Error(result.error)
    const open = await fetch(`http://127.0.0.1:${result.value}/api/events`)
    stop.abort()
    await open.text().catch(() => 'closed')
    await new Promise((resolve) => setTimeout(resolve, 50))
    await expect(fetch(`http://127.0.0.1:${result.value}/health`)).rejects.toThrow()
  })

  it('says so when the port is taken', async () => {
    const taken = createServer()
    await new Promise<void>((resolve) => taken.listen(0, '0.0.0.0', resolve))
    const address = taken.address()
    const port = typeof address === 'object' && address ? address.port : 0
    const result = await listenWeb({
      status: status(),
      password: undefined,
      port,
      signal: new AbortController().signal,
    })
    taken.close()
    expect(result).toEqual({
      ok: false,
      error: `the web page could not open port ${port}: EADDRINUSE`,
    })
  })
})
