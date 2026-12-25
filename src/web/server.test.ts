import { afterEach, describe, expect, it } from 'vitest'
import { createStatus } from '../status/store.js'
import { PAGE } from './page.js'
import { createWebServer } from './server.js'

const INFO = { dryRun: true, pollSeconds: 60, version: '0.1.1 (634f527)', repos: ['o/a'] }

function setup(password?: string) {
  const status = createStatus({
    now: () => 5000,
    startedAt: 1000,
    info: INFO,
  })
  const server = createWebServer({ status, password })
  return { status, server }
}

const open: ReturnType<typeof createWebServer>[] = []

async function start(password?: string) {
  const { status, server } = setup(password)
  open.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  return { status, base: `http://127.0.0.1:${port}` }
}

afterEach(async () => {
  for (const server of open.splice(0)) {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})

const basic = (password: string, user = 'anyone') =>
  `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`

describe('the page', () => {
  it('is html with headers that lock it down', async () => {
    const { base } = await start()
    const response = await fetch(`${base}/`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(await response.text()).toBe(PAGE)
  })

  it('never writes data into the page as html', () => {
    expect(PAGE).toContain('id="version"')
    expect(PAGE).not.toContain('innerHTML')
    expect(PAGE).not.toContain('outerHTML')
    expect(PAGE).not.toContain('insertAdjacentHTML')
  })
})

describe('the icon', () => {
  it('is served as an svg, also when there is a password', async () => {
    const { base } = await start('secret')
    const response = await fetch(`${base}/favicon.svg`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/svg+xml')
    expect(await response.text()).toContain('<svg')
  })

  it('is linked from the page and allowed by the policy', async () => {
    const { base } = await start()
    const response = await fetch(`${base}/`)
    expect(response.headers.get('content-security-policy')).toContain("img-src 'self'")
    expect(await response.text()).toContain('rel="icon" href="/favicon.svg"')
  })
})

describe('the data', () => {
  it('gives the status with the logs', async () => {
    const { base, status } = await start()
    status.addLog('2026-12-12T10:00:00.000Z info hello')
    const body = await (await fetch(`${base}/api/status`)).json()
    expect(body).toMatchObject({
      dryRun: true,
      pollSeconds: 60,
      version: '0.1.1 (634f527)',
      repos: [{ name: 'o/a' }],
      logs: [{ level: 'info' }],
    })
  })

  it('says it is alive', async () => {
    const { base } = await start()
    const response = await fetch(`${base}/health`)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('ok')
  })

  it('does not know other paths', async () => {
    const { base } = await start()
    expect((await fetch(`${base}/nope`)).status).toBe(404)
  })

  it('only reads', async () => {
    const { base } = await start()
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      expect((await fetch(`${base}/api/status`, { method })).status).toBe(405)
    }
  })
})

describe('the password', () => {
  it('asks for it', async () => {
    const { base } = await start('secret')
    const response = await fetch(`${base}/api/status`)
    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toContain('Basic')
    expect((await fetch(`${base}/`)).status).toBe(401)
  })

  it('lets in with the right one, whatever the user', async () => {
    const { base } = await start('secret')
    for (const user of ['anyone', '', 'admin']) {
      const headers = { authorization: basic('secret', user) }
      expect((await fetch(`${base}/api/status`, { headers })).status).toBe(200)
    }
  })

  it('keeps out a wrong one, also if it is a prefix', async () => {
    const { base } = await start('secret')
    for (const wrong of ['nope', 'secre', 'secrets', '']) {
      const headers = { authorization: basic(wrong) }
      expect((await fetch(`${base}/api/status`, { headers })).status).toBe(401)
    }
  })

  it('keeps out a header that is not basic', async () => {
    const { base } = await start('secret')
    const headers = { authorization: 'Bearer secret' }
    expect((await fetch(`${base}/api/status`, { headers })).status).toBe(401)
  })

  it('leaves the health check open', async () => {
    const { base } = await start('secret')
    expect((await fetch(`${base}/health`)).status).toBe(200)
  })

  it('does not open the events either', async () => {
    const { base } = await start('secret')
    expect((await fetch(`${base}/api/events`)).status).toBe(401)
  })
})

describe('the events', () => {
  async function readUntil(response: Response, text: string): Promise<string> {
    const reader = response.body?.getReader()
    if (!reader) throw new Error('no body')
    let seen = ''
    while (!seen.includes(text)) {
      const { value, done } = await reader.read()
      if (done) break
      seen += new TextDecoder().decode(value)
    }
    await reader.cancel()
    return seen
  }

  it('starts with everything it has', async () => {
    const { base, status } = await start()
    status.addLog('2026-12-12T10:00:00.000Z info first')
    const response = await fetch(`${base}/api/events`)
    expect(response.headers.get('content-type')).toContain('text/event-stream')
    const seen = await readUntil(response, 'first')
    expect(seen).toContain('"type":"init"')
  })

  it('sends what happens next', async () => {
    const { base, status } = await start()
    const response = await fetch(`${base}/api/events`)
    setTimeout(() => status.addLog('2026-12-12T10:00:01.000Z warn later'), 20)
    const seen = await readUntil(response, 'later')
    expect(seen).toContain('"type":"log"')
  })
})
