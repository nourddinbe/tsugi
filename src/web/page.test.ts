import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PAGE } from './page.js'

const STYLE = readFileSync(new URL('./ui/style.css', import.meta.url), 'utf8')

function rule(selector: string): string {
  const start = STYLE.indexOf(`\n${selector} {`)
  return start < 0 ? '' : STYLE.slice(start, STYLE.indexOf('}', start))
}

describe('the layout', () => {
  it('is as tall as the window, with the footer last', () => {
    expect(rule('.shell')).toContain('height: 100dvh')
    expect(rule('.shell')).toContain('flex-direction: column')
    expect(PAGE).toMatch(/<\/footer>\s*<\/div>/)
  })

  it('gives the logs the height that is left, never under a minimum', () => {
    expect(rule('.logs')).toContain('flex: 1 0 auto')
    expect(rule('.jump')).toContain('flex: 1 0 auto')
    expect(rule('.jump')).toContain('min-height: 320px')
  })

  it('scrolls between the header and the footer, never the page', () => {
    expect(rule('.board')).toContain('min-height: 0')
    expect(rule('.board')).toContain('overflow: auto')
    expect(PAGE).toMatch(
      /<div class="board">\s*<main id="repos">[^]*<\/section>\s*<\/div>\s*<footer>/
    )
  })

  it('scrolls the repositories on their own next to the logs on a wide window', () => {
    const wide = STYLE.slice(STYLE.indexOf('@media (min-width: 1200px)'))
    expect(wide).toMatch(/#repos \{[^}]*overflow: auto/)
  })

  it('does not grow with the lines of the logs', () => {
    expect(rule('#logs')).toContain('position: absolute')
    expect(rule('#logs')).toContain('overflow: auto')
  })
})
