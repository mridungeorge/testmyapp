'use strict'
const {createRequire} = require('node:module')
const path = require('node:path')
function playwright() {
  try { return require('playwright') }
  catch { return createRequire(path.resolve('package.json'))('playwright') }
}
const controls = 'button,a[href],input:not([type=hidden]),select,textarea,summary,[role],[tabindex],[contenteditable=true]'
async function snapshot(page) {
  return page.locator(controls).evaluateAll(nodes=>nodes.map((n,index)=>{
    const r=n.getBoundingClientRect()
    if (!r.width || !r.height || getComputedStyle(n).visibility!=='visible') return null
    const tag=n.localName
    const type=n.getAttribute('type') || ''
    const role=n.getAttribute('role') || tag
    const label=(n.getAttribute('aria-label') || n.labels?.[0]?.innerText ||
      (n.matches('button,a,summary,[role]') ? n.innerText : '') || n.getAttribute('placeholder') || '').trim().slice(0,100)
    const disabled=n.matches(':disabled,[aria-disabled=true]')
    const hazard=n.closest('form,[download],[target], [contenteditable=true]') ||
      (tag==='a' && (!n.href || new URL(n.href,location.href).origin!==location.origin))
    const nav=tag==='a' || tag==='summary' || ['tab','menuitem'].includes(role) ||
      (tag==='button' || role==='button') && (n.hasAttribute('aria-expanded') ||
        /^(open|show|view|next|previous|more|menu|settings|details|help|back|close|expand|filters?)( |$)/i.test(label))
    const probe=!disabled && !n.readOnly && !hazard && label && !/pass|secret|otp|payment|token|card|password|message|question|prompt/i.test(label) &&
      (tag==='input' && ['text','search','email','checkbox'].includes(n.type) || tag==='textarea')
    const risky=/delete|remove|logout|sign[ -]?out|reset|pay|buy|checkout|submit|send|publish|confirm|save|unsubscribe|cancel|destroy|export|download/i.test(label+' '+(n.getAttribute('href') || ''))
    return {index,tag,type,role,label,disabled,probe:Boolean(probe),expand:n.getAttribute('aria-expanded'),
      selected:n.getAttribute('aria-selected'),eligible:Boolean(label && nav && !hazard && !disabled && !risky)}
  }).filter(Boolean))
}
function signature(c) { return JSON.stringify([c.index,c.tag,c.role,c.type,c.label]) }
async function isolated(x,browser,fn) {
  const {cfg,item,need,verify,local,bound}=x
  const context=await browser.newContext({viewport:{width:bound(item.width??1280,240,4096),height:bound(item.height??800,240,4096)},
    acceptDownloads:false,serviceWorkers:'block'})
  let blocked=0, errors=0, bad=0
  try {
    context.setDefaultTimeout(cfg.timeout)
    await context.route('**/*',route=>{
      const req=route.request()
      if (new URL(req.url()).origin===cfg.origin && (['GET','HEAD'].includes(req.method()) ||
        (!item.explore && cfg.allowWrites && ['POST','PUT','PATCH','DELETE'].includes(req.method())))) return route.continue()
      blocked++
      return route.abort()
    })
    need(typeof context.routeWebSocket==='function','Use Playwright with WebSocket routing')
    await context.routeWebSocket('**/*',ws=>{
      if (!item.explore && cfg.allowWrites && cfg.allowSocket && new URL(ws.url()).origin===cfg.origin.replace('http:','ws:')) {
        ws.connectToServer()
      } else { blocked++; ws.close() }
    })
    const page=await context.newPage()
    page.on('pageerror',()=>errors++)
    page.on('response',r=>{ if (r.status()>=500) bad++ })
    page.on('dialog',d=>{blocked++;d.dismiss().catch(()=>{})})
    page.on('popup',p=>{blocked++;p.close().catch(()=>{})})
    const guard=()=>{
      need(!blocked && new URL(page.url()).origin===cfg.origin,'Blocked network, dialog, popup or navigation. Review fixture')
      verify(!errors && !bad,'Page error or server error during interaction')
    }
    const response=await page.goto(local(cfg.origin,item.path),{waitUntil:'domcontentloaded'})
    guard()
    verify(response && response.ok(),'Page did not load')
    if (item.ready) await page.getByTestId(item.ready).waitFor({state:'visible'})
    await fn(page,guard)
    guard()
  } finally { await context.close() }
}
async function shot(x,page,label) {
  if (x.cfg.screenshots) x.attach(label+'.png',await page.screenshot({animations:'disabled',timeout:x.cfg.timeout}))
}
async function explore(x,browser) {
  const {item,attach,queue,row,bound,need,verify}=x
  const depth=bound(item.depth??3,0,10), budget=bound(item.budget??25,1,200)
  const paths=[[]], seen=new Set(), screens=[], probes=[]
  let truncated=false, attempts=0
  while(paths.length && attempts<budget) {
    const actions=paths.shift()
    attempts++
    try {
      await isolated(x,browser,async(page,guard)=>{
        await page.waitForTimeout(200)
        for (const action of actions) {
          const c=(await snapshot(page)).find(c=>signature(c)===signature(action))
          need(c && (action.probe ? c.probe : c.eligible),'Control changed during replay')
          const el=page.locator(controls).nth(c.index)
          if (action.probe) {
            const sample=c.type==='email'?'sample@example.invalid':'QA sample'
            if (c.type==='checkbox') {
              const was=await el.isChecked()
              await el.setChecked(!was)
              verify(await el.isChecked()!==was,'Checkbox did not toggle')
            } else {
              await el.fill(sample)
              verify(await el.inputValue()===sample,'Field changed the sample. Review format rules')
            }
            row.steps++
            await page.waitForTimeout(200)
            guard()
            probes.push({path:actions.map(a=>a.label),kind:c.type || c.tag,observed:'Changed in isolated context'})
            await shot(x,page,'probe'+probes.length)
            return
          }
          await el.click({timeout:Math.min(4000,x.cfg.timeout)})
          row.steps++
          await page.waitForTimeout(250)
          guard()
        }
        const list=await snapshot(page)
        const state=await page.evaluate(()=>({route:location.pathname+location.hash.split('?')[0],
          title:document.querySelector('h1,[role=heading]')?.textContent?.trim().slice(0,80),
          overflow:document.documentElement.scrollWidth>innerWidth+1,
          dialogs:document.querySelectorAll('dialog[open],[role=dialog]').length}))
        const key=JSON.stringify([state,list])
        if (seen.has(key)) { queue('Repeated or unchanged state. Check intent',actions.map(c=>c.label));return }
        seen.add(key)
        const id='screen'+seen.size
        const screen={id,...state,actions:actions.map(c=>c.label),controls:list}
        screens.push(screen)
        await shot(x,page,id)
        if (state.overflow) queue('Review horizontal overflow',id)
        for (const c of list) {
          if (!(c.eligible || c.probe) || actions.length>=depth) {
            queue(c.disabled?'Check disabled state':'Verify control and outcome',{screen:id,index:c.index,label:c.label})
          } else if (paths.length+attempts<budget) {
            paths.push([...actions,c])
            if(c.probe) queue('Check validation, submission and persistent result',{screen:id,index:c.index,label:c.label})
          } else {
            truncated=true
            queue('Resume control after budget limit',{screen:id,index:c.index,label:c.label})
          }
        }
      })
    } catch(e) {
      if (!actions.length) throw e
      queue(e instanceof x.Mismatch ? 'Page or server failure during exploration' : 'Replay blocked. Inspect navigation',actions.map(c=>c.label))
      if (e instanceof x.Mismatch) row.errors=(row.errors||0)+1
    }
  }
  if (truncated || paths.length) queue('Exploration budget reached. Continue from the inventory',budget)
  attach('screens.json',screens)
  attach('probes.json',probes)
  queue('Inspect rendered states and generate outcome tests',screens.map(s=>s.id))
  verify(!row.errors,'Page or server failures found in exploration')
  return screens.length+' unique rendered states in '+attempts+' attempts'
}
function target(page,by,name) {
  if (by==='testid') return page.getByTestId(name)
  if (by==='label') return page.getByLabel(name,{exact:true})
  if (by==='text') return page.getByText(name,{exact:true})
  return page.getByRole(by,{name,exact:true})
}
async function steps(x,page,guard) {
  const {cfg,item,row,word,grade,need,verify}=x
  if (item.provider==='live') need(cfg.allowLiveModel && word(item.model),'Check live model permission')
  let assertion=false
  for (const s of item.steps || []) {
    need(Array.isArray(s) && s.every(word),'Invalid UI step')
    const [op,by,name,value]=s
    assertion=false
    if (op==='reload') {
      const r=await page.reload()
      verify(r && r.ok(),'Reload failed')
    } else if (op==='capture') await shot(x,page,'step'+row.steps)
    else if (op==='fits') {
      verify(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal overflow')
      assertion=true
    } else {
      need(word(name) && word(by),'Missing control name')
      const el=target(page,by,name)
      if (['click','check','uncheck','hover','fill','press','select'].includes(op)) {
        need(cfg.allowWrites || op==='hover','Approve sandbox interactions')
        if (['fill','press','select'].includes(op)) need(word(value),'Missing input')
        if (op==='select') await el.selectOption({label:value})
        else if (op==='press' || op==='fill') await el[op](value)
        else await el[op]()
      } else {
        assertion=true
        await el.waitFor({state:'visible'})
        if (op==='equals') verify((await el.innerText()).trim()===value,'Visible text mismatch')
        else if (op==='value') verify(await el.inputValue()===value,'Field value mismatch')
        else if (op==='enabled') verify(await el.isEnabled(),'Control disabled')
        else if (op==='checked') verify(await el.isChecked(),'Control unchecked')
        else need(op==='visible','Unknown action')
      }
    }
    row.steps++
    guard()
  }
  if (item.turns) {
    need(cfg.allowWrites && word(item.input) && word(item.send) && word(item.reply),'Provide chat test IDs and approve synthetic interactions')
    need(['live','sandbox','replay'].includes(item.provider) && (item.provider!=='live' || (cfg.allowLiveModel && word(item.model))),'Check model permission')
    const answers=page.getByTestId(item.reply)
    let count=await answers.count()
    for (const turn of item.turns) {
      await page.getByTestId(item.input).fill(turn.ask)
      await page.getByTestId(item.send).click()
      await answers.nth(count++).waitFor({state:'visible'})
      if (item.complete) await page.getByTestId(item.complete).waitFor({state:'visible'})
      const answer=answers.nth(count-1)
      const end=Date.now()+cfg.timeout
      while(true) {
        try { grade(await answer.innerText(),turn); break }
        catch(e) { if (!(e instanceof x.Mismatch) || Date.now()>=end) throw e; await page.waitForTimeout(100) }
      }
      await page.waitForTimeout(300)
      grade(await answer.innerText(),turn)
      verify(await answers.count()===count,'Unexpected reply count')
      if (turn.readback) await x.checkApi(cfg,turn.readback)
      await shot(x,page,'turn'+count)
      guard()
      row.steps++
    }
    assertion=true
  }
  need(assertion,'End a journey with a positive outcome assertion')
  await shot(x,page,'final')
  return 'UI expectations matched'
}
async function web(x) {
  let browser
  try {
    const engine=x.item.engine??'chromium'
    x.need(['chromium','webkit','firefox'].includes(engine),'Unknown browser')
    try { browser=await playwright()[engine].launch({headless:true,timeout:x.cfg.timeout}) }
    catch { throw new x.Blocked('Install Playwright and the selected browser in the runner workspace') }
    if (x.item.explore) return await explore(x,browser)
    let result
    await isolated(x,browser,async(page,guard)=>{
      try { result=await steps(x,page,guard) }
      catch(e) { await shot(x,page,'failure').catch(()=>{});guard();throw e }
    })
    return result
  } finally { if(browser) await browser.close() }
}
module.exports={web,playwright,steps,explore,isolated,snapshot}
