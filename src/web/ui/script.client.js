var LEVELS = ['debug', 'info', 'warn', 'error']
var state = { logs: [], snapshot: null, level: 'info', follow: true, offline: false }
var NS = 'http://www.w3.org/2000/svg'
var ICONS = {
  x: 'M6 6l12 12M18 6L6 18',
  sun: 'M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M17.7 6.3l-1.4 1.4M7.7 16.3l-1.4 1.4M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z',
}
function el(tag, text, cls) {
  var n = document.createElement(tag)
  if (text !== undefined && text !== null) n.textContent = text
  if (cls) n.className = cls
  return n
}
function icon(name) {
  var s = document.createElementNS(NS, 'svg')
  s.setAttribute('viewBox', '0 0 24 24')
  s.setAttribute('fill', 'none')
  s.setAttribute('stroke', 'currentColor')
  s.setAttribute('stroke-width', '2')
  s.setAttribute('stroke-linecap', 'round')
  s.setAttribute('stroke-linejoin', 'round')
  s.setAttribute('aria-hidden', 'true')
  var p = document.createElementNS(NS, 'path')
  p.setAttribute('d', ICONS[name])
  s.appendChild(p)
  return s
}
function ago(ms) {
  var s = Math.max(0, Math.round((Date.now() - ms) / 1000))
  if (s < 5) return 'just now'
  if (s < 60) return s + 's ago'
  if (s < 3600) return Math.floor(s / 60) + 'm ago'
  if (s < 86400) return Math.floor(s / 3600) + 'h ago'
  return Math.floor(s / 86400) + 'd ago'
}
function age(ms) {
  var s = Math.max(0, Math.round((Date.now() - ms) / 1000))
  if (s < 3600) return Math.max(1, Math.floor(s / 60)) + 'm'
  if (s < 86400) return Math.floor(s / 3600) + 'h'
  return Math.floor(s / 86400) + 'd'
}
function uptime(ms) {
  var m = Math.floor(ms / 60000)
  if (m < 60) return m + 'm'
  var h = Math.floor(m / 60)
  if (h < 48) return h + 'h ' + (m % 60) + 'm'
  return Math.floor(h / 24) + 'd ' + (h % 24) + 'h'
}
var WORDS = {
  activate: 'starting its checks',
  update: 'updating its branch with the base',
  merge: 'merging',
  idle: 'nothing to do',
  'wait: checks_running': 'waiting for its checks',
  'wait: checks_not_started': 'waiting for its checks to start',
  'fail: draft': 'removed: it is a draft',
  'fail: conflicts': 'removed: it has conflicts',
  'fail: checks_failed': 'removed: its checks failed',
  'fail: timeout': 'removed: its checks took too long',
}
function words(note) {
  return WORDS[note] || note
}
function priorityName(p) {
  return p.replace('priority: ', '')
}

function chips(s) {
  var box = document.getElementById('info')
  box.replaceChildren()
  if (state.offline) box.appendChild(chip('reconnecting', 'warn'))
  if (!s) return
  if (s.dryRun) box.appendChild(chip('dry run, it only reads', 'warn'))
  box.appendChild(chip('up ' + uptime(Date.now() - s.startedAt)))
  box.appendChild(chip('every ' + s.pollSeconds + 's'))
  document.getElementById('version').textContent = 'v' + s.version
}
function chip(text, cls) {
  return el('span', text, 'chip' + (cls ? ' ' + cls : ''))
}

function summary(s) {
  var box = document.getElementById('summary')
  box.replaceChildren()
  var queued = 0,
    failed = 0
  s.repos.forEach(function (r) {
    r.queue.forEach(function (i) {
      if (i.state === 'failed') failed++
      else queued++
    })
  })
  function part(n, label) {
    var b = el('b', String(n))
    var f = document.createDocumentFragment()
    f.appendChild(b)
    f.appendChild(document.createTextNode(' ' + label))
    return f
  }
  box.appendChild(part(s.repos.length, s.repos.length === 1 ? 'repository' : 'repositories'))
  box.appendChild(document.createTextNode(', '))
  box.appendChild(part(queued, 'in the queue'))
  box.appendChild(document.createTextNode(', '))
  box.appendChild(part(failed, 'failed'))
}

function passLine(p) {
  var box = el('div', null, 'pass')
  if (!p) {
    box.classList.add('none')
    box.appendChild(el('i'))
    box.appendChild(el('span', 'waiting for the first check'))
    return box
  }
  box.appendChild(el('i'))
  if (p.outcome === 'error') {
    box.classList.add('bad')
    var t = 'error: ' + (p.error || 'unknown')
    if (p.waitSeconds) t += '. Waiting ' + p.waitSeconds + 's'
    box.appendChild(el('span', t))
    box.appendChild(el('span', 'checked ' + ago(p.at)))
    return box
  }
  box.appendChild(el('span', 'checked ' + ago(p.at) + ', ' + p.durationMs + ' ms'))
  return box
}

function item(i) {
  var li = el('li', null, 'item ' + i.state)
  var node = el('span', null, 'node')
  if (i.state === 'failed') node.appendChild(icon('x'))
  else node.textContent = String(i.position)
  li.appendChild(node)
  var what = el('div', null, 'what')
  var title = el('div', null, 'title')
  title.appendChild(el('span', '#' + i.number, 'num'))
  title.appendChild(document.createTextNode(i.title))
  what.appendChild(title)
  var sub = el('div', null, 'sub')
  if (i.state === 'turn') {
    sub.appendChild(el('span', 'In turn', 'live'))
    if (i.note) {
      sub.appendChild(document.createTextNode(', ' + words(i.note)))
    }
  } else if (i.state === 'failed') {
    sub.appendChild(el('span', 'Failed', 'live'))
    sub.appendChild(document.createTextNode(', fix it and remove the failed label to try again'))
  } else sub.appendChild(document.createTextNode('Waiting for its turn'))
  what.appendChild(sub)
  li.appendChild(what)
  var side = el('div', null, 'side')
  var name = priorityName(i.priority)
  side.appendChild(el('span', name, 'pri ' + name))
  side.appendChild(el('span', age(i.createdAt)))
  li.appendChild(side)
  return li
}

function repoBlock(r) {
  var sec = el('section', null, 'repo')
  var head = el('div', null, 'repo-head')
  head.appendChild(el('h2', r.name))
  head.appendChild(passLine(r.lastPass))
  sec.appendChild(head)
  var queued = r.queue.filter(function (i) {
      return i.state !== 'failed'
    }),
    failed = r.queue.filter(function (i) {
      return i.state === 'failed'
    })
  if (!queued.length && !failed.length) {
    var e = el('div', null, 'empty')
    e.appendChild(el('span', '空', 'jp'))
    e.appendChild(
      document.createTextNode(
        'The queue is empty. Put the queue label on a pull request to line it up.'
      )
    )
    sec.appendChild(e)
    return sec
  }
  if (queued.length) {
    var ol = el('ol', null, 'seam')
    queued.forEach(function (i) {
      ol.appendChild(item(i))
    })
    sec.appendChild(ol)
  }
  if (failed.length) {
    sec.appendChild(el('div', 'Needs attention', 'sep'))
    var fl = el('ol')
    failed.forEach(function (i) {
      fl.appendChild(item(i))
    })
    sec.appendChild(fl)
  }
  return sec
}
function repos(s) {
  var box = document.getElementById('repos')
  box.replaceChildren()
  s.repos.forEach(function (r) {
    box.appendChild(repoBlock(r))
  })
}
function show(s) {
  state.snapshot = s
  chips(s)
  summary(s)
  repos(s)
}

function parse(line) {
  var m = /^(\S+) (debug|info|warn|error) (.*)$/.exec(line)
  if (!m) return { iso: '', level: 'info', text: line, pairs: [] }
  var rest = m[3],
    re = / (\w+)=(\S+)/g,
    pairs = [],
    first = -1,
    x
  while ((x = re.exec(rest))) {
    if (first < 0) first = x.index
    pairs.push([x[1], x[2]])
  }
  return { iso: m[1], level: m[2], text: first < 0 ? rest : rest.slice(0, first), pairs: pairs }
}
function clock(iso) {
  var d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  return d.toLocaleTimeString([], { hour12: false })
}
function row(e, fresh) {
  var p = parse(e.line)
  var r = el('div', null, 'log ' + p.level + (fresh ? ' fresh' : ''))
  var t = el('span', clock(p.iso), 't')
  t.title = p.iso
  r.appendChild(t)
  r.appendChild(el('span', p.level, 'lv'))
  var msg = el('span', p.text, 'msg')
  p.pairs.forEach(function (kv) {
    var w = el('span', null, 'kv')
    w.appendChild(el('span', kv[0] + '=', 'k'))
    w.appendChild(
      el(
        'span',
        kv[0] === 'pull' ? '#' + kv[1] : kv[1],
        'v ' + (kv[0] === 'repo' ? 'v-repo' : kv[0] === 'pull' ? 'v-pull' : '')
      )
    )
    msg.appendChild(w)
  })
  r.appendChild(msg)
  return r
}
function visible(e) {
  var q = document.getElementById('find').value.toLowerCase()
  return (
    LEVELS.indexOf(e.level) >= LEVELS.indexOf(state.level) &&
    (!q || e.line.toLowerCase().indexOf(q) !== -1)
  )
}
function counts() {
  var c = { debug: 0, info: 0, warn: 0, error: 0 }
  state.logs.forEach(function (e) {
    c[e.level]++
  })
  document.querySelectorAll('#levels button').forEach(function (b) {
    var l = b.getAttribute('data-level')
    b.setAttribute('aria-pressed', String(l === state.level))
    b.querySelector('b').textContent = String(c[l])
    b.classList.toggle('hot', (l === 'warn' || l === 'error') && c[l] > 0)
  })
}
function atBottom(box) {
  return box.scrollTop + box.clientHeight >= box.scrollHeight - 24
}
function toBottom() {
  var box = document.getElementById('logs')
  box.scrollTop = box.scrollHeight
}
function followUi() {
  var f = document.getElementById('follow')
  f.setAttribute('aria-pressed', String(state.follow))
  document.getElementById('jumpbtn').classList.toggle('show', !state.follow)
}
function logs() {
  var box = document.getElementById('logs')
  box.replaceChildren()
  var shown = state.logs.filter(visible)
  if (!shown.length) box.appendChild(el('div', 'Nothing to show with this filter.', 'none-log'))
  shown.forEach(function (e) {
    box.appendChild(row(e, false))
  })
  counts()
  if (state.follow) toBottom()
}
function addLog(e) {
  state.logs.push(e)
  if (state.logs.length > 500) state.logs.shift()
  counts()
  if (!visible(e)) return
  var box = document.getElementById('logs')
  var empty = box.querySelector('.none-log')
  if (empty) empty.remove()
  box.appendChild(row(e, true))
  while (box.childNodes.length > 500) box.removeChild(box.firstChild)
  if (state.follow) toBottom()
}

function setTheme(t) {
  var root = document.documentElement
  if (t) root.setAttribute('data-theme', t)
  else root.removeAttribute('data-theme')
}
function currentTheme() {
  var t = document.documentElement.getAttribute('data-theme')
  if (t) return t
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}
function themeIcon() {
  var b = document.getElementById('theme')
  b.replaceChildren(icon(currentTheme() === 'dark' ? 'sun' : 'moon'))
  b.setAttribute(
    'aria-label',
    currentTheme() === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'
  )
}
try {
  var saved = localStorage.getItem('tsugi-theme')
  if (saved === 'dark' || saved === 'light') setTheme(saved)
} catch {
  // storage can be blocked, the system theme is used then
}
document.getElementById('theme').onclick = function () {
  var next = currentTheme() === 'dark' ? 'light' : 'dark'
  setTheme(next)
  try {
    localStorage.setItem('tsugi-theme', next)
  } catch {
    // storage can be blocked, the choice just is not kept
  }
  themeIcon()
}
themeIcon()

document.querySelectorAll('#levels button').forEach(function (b) {
  b.onclick = function () {
    state.level = b.getAttribute('data-level')
    logs()
  }
})
document.getElementById('find').oninput = logs
document.getElementById('follow').onclick = function () {
  state.follow = !state.follow
  followUi()
  if (state.follow) toBottom()
}
document.getElementById('jumpbtn').onclick = function () {
  state.follow = true
  followUi()
  toBottom()
}
document.getElementById('logs').addEventListener('scroll', function () {
  var f = atBottom(this)
  if (f !== state.follow) {
    state.follow = f
    followUi()
  }
})
new ResizeObserver(function () {
  if (state.follow) toBottom()
}).observe(document.getElementById('logs'))
followUi()

function connect() {
  var es = new EventSource('/api/events')
  es.onopen = function () {
    state.offline = false
    chips(state.snapshot)
  }
  es.onerror = function () {
    state.offline = true
    chips(state.snapshot)
  }
  es.onmessage = function (m) {
    var ev = JSON.parse(m.data)
    if (ev.type === 'init') {
      state.logs = ev.logs
      show(ev.snapshot)
      logs()
    } else if (ev.type === 'status') show(ev.snapshot)
    else if (ev.type === 'log') addLog(ev.entry)
  }
}
setInterval(function () {
  if (state.snapshot) show(state.snapshot)
}, 20000)
chips(null)
connect()
