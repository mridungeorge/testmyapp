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
      if (['reload','back','fits','capture'].includes(op)) {
        assert(s.length === 1, c.id + ' invalid step size')
        continue
      }
      assert(['fill','click','press','check','select','visible','hidden','count','equals','focused','disabled'].includes(op), c.id + ' invalid operation')
      assert(['button','link','textbox','heading','checkbox','combobox','tab','radio','menuitem','label','text','testid'].includes(by) && name.trim(), c.id + ' use a named control')
      assert(s.length === (['fill','press','select','count','equals'].includes(op) ? 4 : 3), c.id + ' invalid step size')
      if (op === 'count') assert(/^\d+$/.test(value), c.id + ' invalid count')
    }
    assert(['visible','count','equals','focused','disabled','fits'].includes(c.steps.at(-1)[0]), c.id + ' end with a positive assertion')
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
  const el = target(page, by, name)
  switch (op) {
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
    page.on('pageerror', () => errors++)
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === plan.origin) return route.continue()
      blocked++
      return route.abort()
    })
    if (context.routeWebSocket) await context.routeWebSocket('**/*', ws => { blocked++; ws.close() })
    const response = await page.goto(new URL(c.path,plan.origin).href)
    expect(response && response.ok()).toBeTruthy()
    expect(new URL(page.url()).origin).toBe(plan.origin)
    for (const [index,s] of c.steps.entries()) {
      await test.step(String(index+1) + ' ' + s[0], () => step(page,s,info,index+1))
      expect(new URL(page.url()).origin).toBe(plan.origin)
    }
    expect(blocked, 'External request or websocket blocked. Review isolated fixture.').toBe(0)
    expect(errors, 'Uncaught page errors observed').toBe(0)
  })
}
