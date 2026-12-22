// Optional Playwright Test adapter for reviewed, isolated local apps with synthetic data.
'use strict'
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { test, expect } = require('playwright/test')
function validate(plan) {
  assert(plan && Array.isArray(plan.cases) && plan.cases.length, 'Provide cases')
  const base = new URL(plan.origin)
  assert(['http:', 'https:'].includes(base.protocol) &&
    ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) &&
    plan.origin === base.origin, 'Use a bare loopback origin, no credentials, path or trailing slash')
  const ids = new Set()
  for (const c of plan.cases) {
    assert(typeof c.id === 'string' && /^[a-zA-Z0-9_.-]+$/.test(c.id) && !ids.has(c.id), 'Unique case ID required')
    ids.add(c.id)
    assert(typeof c.path === 'string' && !/[\\\x00-\x1f]/.test(c.path) && c.path.startsWith('/') &&
      !c.path.startsWith('//') && new URL(c.path, base).origin === base.origin, c.id + ' invalid path')
    assert([c.width,c.height].every(n => Number.isInteger(n) && n >= 240 && n <= 4000), c.id + ' invalid viewport')
    assert(Array.isArray(c.steps) && c.steps.length, c.id + ' needs steps')
    for (const s of c.steps) {
      assert(Array.isArray(s) && s.every(v => typeof v === 'string'), c.id + ' invalid step')
      const [op, by, name, value] = s
      if (op === 'dialog') {
        assert(s.length === 2 && ['accept','dismiss'].includes(by), c.id + ' dialog takes accept or dismiss')
        continue
      }
      if (['reload','back','fits','capture','inventory'].includes(op)) {
        assert(s.length === 1, c.id + ' invalid step size')
        continue
      }
      if (op === 'reply') {
        assert(s.length === 5 && by === 'testid' && name.trim() && /^[1-9]\d*$/.test(value) && s[4].trim(),
          c.id + ' reply requires a test id, turn number and expected text')
        continue
      }
      assert(['fill','click','press','check','select','visible','hidden','count','equals','focused','disabled','enabled','checked','hover','uncheck','contains','value'].includes(op), c.id + ' invalid operation')
      assert(['button','link','textbox','heading','checkbox','combobox','tab','radio','menuitem','label','text','testid'].includes(by) && name.trim(), c.id + ' use a named control')
      assert(s.length === (['fill','press','select','count','equals','contains','value'].includes(op) ? 4 : 3), c.id + ' invalid step size')
      if (op === 'contains') assert(value.trim(), c.id + ' expected text is empty')
      if (op === 'count') assert(/^\d+$/.test(value), c.id + ' invalid count')
    }
    assert(['visible','count','equals','focused','disabled','fits','reply','contains','enabled','checked','value'].includes(c.steps.at(-1)[0]), c.id + ' end with a positive assertion')
  }
  return plan
}
function target(page, by, name) {
  if (by === 'label') return page.getByLabel(name, {exact:true})
  if (by === 'text') return page.getByText(name, {exact:true})
  if (by === 'testid') return page.getByTestId(name)
  return page.getByRole(by, { name, exact:true })
}
async function step(page, s, info, index) {
  const [op, by, name, value] = s
  if (op === 'reload') {
    const response = await page.reload()
    expect(response && response.ok()).toBeTruthy()
    return
  }
  if (op === 'back') return page.goBack()
  if (op === 'capture') return info.attach('state-' + index, {body: await page.screenshot({animations:'disabled'}), contentType:'image/png'})
  if (op === 'fits') {
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
    return
  }
  if (op === 'inventory') {
    // Opt in only on sanitised fixtures. Never collect form values, URLs or cookies.
    const entries = await page.locator('button,a[href],input,select,textarea,summary,[role],[tabindex],[contenteditable=true]').evaluateAll(nodes =>
      nodes.filter(n => n.getClientRects().length && getComputedStyle(n).visibility === 'visible' && n.type !== 'hidden')
        .map(n => ({
          tag:n.localName, role:n.getAttribute('role'), type:n.getAttribute('type'),
          label:(n.getAttribute('aria-label') || n.labels?.[0]?.innerText ||
            (n.matches('button,a,summary') ? n.innerText : '') || '').trim().slice(0,90),
          disabled:n.matches(':disabled,[aria-disabled=true]')
        })))
    return info.attach('controls-' + index, {body:Buffer.from(JSON.stringify(entries,null,2)), contentType:'application/json'})
  }
  if (op === 'reply') {
    const messages = page.getByTestId(name)
    const turn = Number(value)
    await expect(messages).toHaveCount(turn, {timeout:30000})
    const latest = messages.nth(turn - 1)
    await expect(latest).toBeVisible()
    await expect(latest).toHaveText(s[4], {timeout:30000})
    return
  }
  const el = target(page, by, name)
  switch (op) {
    case 'hover': return el.hover()
    case 'uncheck': return el.uncheck()
    case 'checked': return expect(el).toBeChecked()
    case 'enabled': return expect(el).toBeEnabled()
    case 'value': return expect(el).toHaveValue(value)
    case 'contains': return expect(el).toContainText(value)
    case 'fill': return el.fill(value)
    case 'click': return el.click()
    case 'press': return el.press(value)
    case 'check': return el.check()
    case 'select': return el.selectOption({label:value})
    case 'visible': return expect(el).toBeVisible()
    case 'hidden': return expect(el).toBeHidden()
    case 'count': return expect(el).toHaveCount(Number(value))
    case 'equals': return expect(el).toHaveText(value)
    case 'focused': return expect(el).toBeFocused()
    case 'disabled': return expect(el).toBeDisabled()
  }
}
const plan = validate(JSON.parse(fs.readFileSync(process.env.QA_PLAN || 'journeys.json','utf8')))
test.use({ serviceWorkers:'block', acceptDownloads:false, trace:'off', video:'off', screenshot:'off', storageState:{cookies:[],origins:[]} })
for (const c of plan.cases) {
  test(c.id, async ({ page, context }, info) => {
    await page.setViewportSize({width:c.width,height:c.height})
    let blocked = 0
    let errors = 0
    const faults = [], outside = new Set(), armed = []
    const ext = plan.externalOrigins || {}
    page.on('pageerror', () => errors++)
    // Same rules as the main runner: unlisted external origins are aborted and reported, and block only in strict mode.
    await context.route('**/*', route => {
      const req = route.request(), url = new URL(req.url())
      if (url.origin === plan.origin || !['http:','https:'].includes(url.protocol)) return route.continue()
      if (plan.strictNetwork) blocked++
      else if ((ext.allow || []).includes(url.origin)) return route.continue()
      else if ((ext.stub || []).includes(url.origin)) return route.fulfill({status:['script','stylesheet'].includes(req.resourceType()) ? 200 : 204, body:''})
      else outside.add(url.origin)
      return route.abort()
    })
    if (context.routeWebSocket) await context.routeWebSocket('**/*', ws => { blocked++; ws.close() })
    const expected = (c.expectErrors || [])
    page.on('response', r => {
      const url = new URL(r.url()), status = r.status()
      if (url.origin !== plan.origin || status < 400 || expected.some(e => e.path === url.pathname && e.status === status)) return
      if (status >= 500 || ['document','script','stylesheet','fetch','xhr'].includes(r.request().resourceType())) faults.push('HTTP '+status+' on '+url.pathname)
    })
    page.on('console', m => {
      if (m.type() === 'error' && !/^Failed to load resource/.test(m.text()) && !(c.ignoreConsole || []).some(p => new RegExp(p).test(m.text()))) faults.push('Console error on the page')
    })
    page.on('dialog', d => {
      const next = armed.shift()
      if (!next) { blocked++; return d.dismiss().catch(() => {}) }
      return (next === 'accept' ? d.accept() : d.dismiss()).catch(() => {})
    })
    const response = await page.goto(new URL(c.path,plan.origin).href)
    expect(response && response.ok()).toBeTruthy()
    expect(new URL(page.url()).origin).toBe(plan.origin)
    for (const [index,s] of c.steps.entries()) {
      if (s[0] === 'dialog') { armed.push(s[1]); continue }
      await test.step(String(index+1) + ' ' + s[0], () => step(page,s,info,index+1))
      expect(new URL(page.url()).origin).toBe(plan.origin)
    }
    await page.waitForLoadState('networkidle', {timeout:3000}).catch(() => {})
    if (outside.size) info.annotations.push({type:'external origins aborted', description:[...outside].join(', ')})
    expect(blocked, 'Blocked request, websocket or unexpected dialog. Review the fixture.').toBe(0)
    expect(errors, 'Uncaught page errors observed').toBe(0)
    expect(faults, 'Client errors observed').toEqual([])
    expect(armed, 'An expected dialog did not appear').toEqual([])
  })
}
