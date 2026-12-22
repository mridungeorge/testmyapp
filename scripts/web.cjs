'use strict'
const {createRequire} = require('node:module')
const path = require('node:path')
const fs = require('node:fs')
const {secrets,exposed,similar,pageAudit,labels} = require('./checks.cjs')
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
    // Any button outside a form may be tried: exploration aborts every write at the network layer.
    const nav=tag==='a' || tag==='summary' || ['tab','menuitem','button'].includes(role)
    const probe=!disabled && !n.readOnly && !hazard && label && !/pass|secret|otp|payment|token|card|password|message|question|prompt/i.test(label) &&
      (tag==='input' && ['text','search','email','checkbox'].includes(n.type) || tag==='textarea')
    const jump=tag==='a' && n.hash && n.pathname===location.pathname && n.search===location.search && Boolean(document.getElementById(decodeURIComponent(n.hash.slice(1))))
    const risky=/delete|remove|logout|sign[ -]?out|reset|pay|buy|checkout|submit|send|publish|confirm|save|unsubscribe|cancel|destroy|export|download/i.test(label+' '+(n.getAttribute('href') || ''))
    return {index,tag,type,role,label,disabled,...(tag==='a' && n.href ? {href:n.href.slice(0,500)} : {}),probe:Boolean(probe),expand:n.getAttribute('aria-expanded'),
      selected:n.getAttribute('aria-selected'),...(jump ? {jump:true} : {}),eligible:Boolean(label && nav && !hazard && !disabled && !risky && !jump)}
  }).filter(Boolean))
}
function signature(c) { return JSON.stringify([c.index,c.tag,c.role,c.type,c.label]) }
const critical=['document','script','stylesheet','fetch','xhr']
// Sign in once per role in a clean context and reuse the browser state. Values never leave memory.
async function session(x,browser) {
  const {cfg,item,need}=x
  const role=cfg.roles?.[item.role]
  need(role,'Unknown role')
  if (!x.sessions.has(item.role)) {
    let state
    try {
      const y={...x,cfg:{...cfg,screenshots:false},masked:true,row:{steps:0},
        item:{id:item.id,path:role.login.path,steps:role.login.steps,width:item.width,height:item.height}}
      await isolated(y,browser,async(page,guard,ctl)=>{
        await steps(y,page,guard,ctl)
        state=await page.context().storageState()
      })
    } catch(e) {
      state=new x.Blocked('Login failed for role '+item.role+(e instanceof x.Blocked || e instanceof x.Mismatch ? '. '+e.message : ''))
    }
    x.sessions.set(item.role,state)
  }
  const state=x.sessions.get(item.role)
  if (state instanceof Error) throw state
  return state
}
async function stateFor(x,name) {
  if (!x.sessions.has(name)) {
    let browser
    try {
      // Sign in with the engine the run uses, so a Firefox or WebKit run does not need Chromium as well.
      const engine=x.item.engine ?? process.env.QA_ENGINE ?? 'chromium'
      try { browser=await playwright()[engine].launch({headless:true,timeout:x.cfg.timeout}) }
      catch { throw new x.Blocked('Install Playwright and the '+engine+' browser to sign in the test role') }
      await session({...x,item:{id:x.item.id,role:name}},browser)
    } finally { if(browser) await browser.close() }
  }
  const state=x.sessions.get(name)
  if (state instanceof Error) throw state
  return state
}
async function isolated(x,browser,fn) {
  const {cfg,item,need,verify,local,bound}=x
  const ext=cfg.externalOrigins || {}
  const state=item.role ? await session(x,browser) : undefined
  const device=item.device ? playwright().devices[item.device] : null
  need(!item.device || device,'Unknown device. Use a name from the Playwright device list, such as Pixel 7')
  // A device brings its viewport, pixel ratio, touch and user agent. The engine stays the one the case chose.
  const {defaultBrowserType,...shape}=device || {}
  const context=await browser.newContext({...(device ? shape : {viewport:{width:bound(item.width??1280,240,4096),height:bound(item.height??800,240,4096)}}),
    ...(item.colorScheme ? {colorScheme:item.colorScheme} : {}),...(item.reducedMotion ? {reducedMotion:'reduce'} : {}),
    ...(['on','retain-on-failure'].includes(cfg.video) && !item.explore && x.attach ? {recordVideo:{dir:fs.mkdtempSync(path.join(require('node:os').tmpdir(),'qa-video-'))}} : {}),
    acceptDownloads:(item.steps || []).some(s=>s[0]==='download'),serviceWorkers:'block',
    ignoreHTTPSErrors:cfg.ignoreHTTPSErrors===true,...(state ? {storageState:state} : {})})
  let blocked=0, errors=0, finished=false, film=null
  const faults=[], aborted=new WeakSet(), ctl=control()
  // Unlisted external origins are aborted and recorded. They stop the case only in strict mode.
  const outside=(origin,kind)=>{
    const action=cfg.strictNetwork ? 'block' : (ext.allow || []).includes(origin) ? 'allow' : (ext.stub || []).includes(origin) ? 'stub' : 'abort'
    x.external?.set(origin+' '+kind,{origin,kind,action})
    if (action==='block') blocked++
    return action
  }
  try {
    context.setDefaultTimeout(cfg.timeout)
    // The app's own copy button needs the permission before it is clicked.
    if ((item.steps || []).some(s=>s[0]==='clipboard')) await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:cfg.origin}).catch(()=>{})
    await context.route('**/*',route=>{
      const req=route.request(), url=new URL(req.url())
      const read=['GET','HEAD'].includes(req.method())
      const write=!item.explore && cfg.allowWrites && ['POST','PUT','PATCH','DELETE'].includes(req.method())
      if (url.origin===cfg.origin) {
        const f=ctl.faults.get(url.pathname)
        if (f && (read || write)) {
          if (f.abort) { aborted.add(req); return route.abort() }
          if (f.status) {
            ctl.injected.add(url.pathname+' '+f.status)
            return route.fulfill({status:f.status,contentType:'application/json',body:'{"error":"Injected fault"}'})
          }
          return void setTimeout(()=>route.continue().catch(()=>{}),f.delay)
        }
        if (read || write) return route.continue()
        if (item.explore) x.wrote=true
        if (ctl.tolerate) ctl.writes++
        else blocked++
      } else if (['http:','https:'].includes(url.protocol)) {
        const type=req.resourceType(), action=outside(url.origin,type)
        if (action==='allow' && (read || write)) return route.continue()
        if (action==='stub') return route.fulfill(read && ['script','stylesheet','font'].includes(type)
          ? {status:200,contentType:type==='script'?'text/javascript':type==='stylesheet'?'text/css':'font/woff2',body:''} : {status:204,body:''})
      } else blocked++
      aborted.add(req)
      return route.abort()
    })
    need(typeof context.routeWebSocket==='function','Use Playwright with WebSocket routing')
    await context.routeWebSocket('**/*',ws=>{
      const target=new URL(ws.url()).origin
      const own=cfg.origin.replace(/^http/,'ws')
      if (!item.explore && cfg.allowWrites && cfg.allowSocket && target===own) {
        ws.connectToServer()
      } else {
        if (target===own) blocked++
        else outside(target,'websocket')
        ws.close()
      }
    })
    if (item.budget) await context.addInitScript(()=>{
      window.__qa={lcp:0,cls:0,inp:0}
      try { new PerformanceObserver(l=>{ for (const e of l.getEntries()) window.__qa.inp=Math.max(window.__qa.inp,e.duration) }).observe({type:'event',buffered:true,durationThreshold:16}) } catch {}
      try {
        new PerformanceObserver(l=>{ for (const e of l.getEntries()) window.__qa.lcp=e.startTime }).observe({type:'largest-contentful-paint',buffered:true})
        new PerformanceObserver(l=>{ for (const e of l.getEntries()) if (!e.hadRecentInput) window.__qa.cls+=e.value }).observe({type:'layout-shift',buffered:true})
      } catch {}
    })
    const page=await context.newPage()
    film=page.video()
    if (item.network || item.cpu) {
      // Network and processor throttling use the Chromium debugging protocol.
      const speeds={slow4g:[150,1600,750],slow3g:[400,500,500]}
      need(!item.network || speeds[item.network],'Use slow4g or slow3g')
      let cdp
      try { cdp=await context.newCDPSession(page) } catch { throw new x.Blocked('Throttling needs the Chromium engine') }
      if (item.network) {
        const [latency,down,up]=speeds[item.network]
        await cdp.send('Network.emulateNetworkConditions',{offline:false,latency,downloadThroughput:down*1024/8,uploadThroughput:up*1024/8})
      }
      if (item.cpu) await cdp.send('Emulation.setCPUThrottlingRate',{rate:x.bound(item.cpu,1,20)})
    }
    const allowed=(path,status)=>(item.expectErrors || []).some(e=>e.path===path && e.status===status)
    page.on('pageerror',()=>errors++)
    page.on('console',m=>{
      if (m.type()!=='error') return
      const text=m.text()
      if (/^Failed to load resource/.test(text) || (item.ignoreConsole || []).some(r=>new RegExp(r).test(text))) return
      faults.push({kind:'console',text:text.slice(0,200)})
    })
    page.on('response',r=>{
      const status=r.status(), url=new URL(r.url())
      if (status<400 || url.origin!==cfg.origin || allowed(url.pathname,status) || ctl.injected.has(url.pathname+' '+status)) return
      const type=r.request().resourceType()
      faults.push({kind:status>=500 || critical.includes(type) || item.strictAssets ? 'http' : 'asset',path:url.pathname,status,type})
    })
    page.on('response',r=>{
      const url=new URL(r.url())
      if (url.origin!==cfg.origin || r.status()>=400 || ctl.pending.length>=80 ||
        !['document','script','fetch','xhr'].includes(r.request().resourceType())) return
      ctl.pending.push(r.text().then(t=>{ if (t.length<=2000000) ctl.bodies.set(url.pathname,t) }).catch(()=>{}))
    })
    page.on('requestfailed',r=>{
      const url=new URL(r.url()), why=r.failure()?.errorText || 'failed'
      if (url.origin!==cfg.origin || aborted.has(r) || ctl.offline || /abort|cancel/i.test(why)) return
      faults.push({kind:'network',path:url.pathname,text:why.slice(0,80)})
    })
    page.on('dialog',d=>{
      const next=ctl.armed.shift()
      if (!next) { blocked++; return d.dismiss().catch(()=>{}) }
      ctl.dialogs.push({type:d.type(),message:d.message().slice(0,200)})
      ;(next.action==='accept' ? d.accept(next.text) : d.dismiss()).catch(()=>{})
    })
    page.on('popup',p=>{
      if (ctl.allowPopup>0) { ctl.allowPopup--; ctl.popups.push(p); return }
      blocked++
      p.close().catch(()=>{})
    })
    const tracing=['on','retain-on-failure'].includes(cfg.trace) && !item.explore && x.attach
    if (tracing) await context.tracing.start({screenshots:true,snapshots:true}).catch(()=>{})
    const guard=()=>{
      need(!blocked && new URL(page.url()).origin===cfg.origin,'Blocked network, dialog, popup or navigation. Review fixture')
      // Exploration notes these and keeps looking. Only a page that fails to load ends a path.
      verify(item.explore || !errors,'Page error during interaction'+(x.external?.size ? '. An external origin was aborted. Allow or stub it if the app needs it' : ''))
      const f=faults.find(f=>f.kind!=='asset' && (!item.explore || f.type==='document'))
      verify(!f,f && (f.kind==='http' ? 'HTTP '+f.status+' on '+f.path : f.kind==='console' ? 'Console error on the page' : 'Request failed on '+f.path))
    }
    try {
      const response=await page.goto(local(cfg.origin,item.path),{waitUntil:'domcontentloaded'})
      guard()
      verify(response && response.ok(),'Page did not load')
      if (item.ready) await page.getByTestId(item.ready).waitFor({state:'visible'})
      await fn(page,guard,ctl)
      // Let late responses and console errors arrive before the final verdict. Bounded for apps that poll.
      await page.waitForLoadState('networkidle',{timeout:Math.min(item.explore ? 1200 : 3000,cfg.timeout)}).catch(()=>{})
      await Promise.race([Promise.allSettled(ctl.pending),new Promise(resolve=>setTimeout(resolve,1500))])
      const leaks=item.allowSecrets ? [] : secrets(ctl.bodies)
      for (const l of leaks) if (x.leaks && !x.leaks.some(o=>o.path===l.path && o.rule===l.rule)) x.leaks.push(l)
      // Exploration keeps going so one finding does not hide the rest. It fails at the end.
      verify(item.explore || !leaks.length,leaks.length && leaks[0].rule+' found in client code at '+leaks[0].path)
      guard()
      finished=true
    } finally {
      // A trace is kept for a failed case, or for every case when trace is on. Never after a secret was typed.
      if (tracing) {
        const file=path.join(require('node:os').tmpdir(),'qa-trace-'+process.pid+'-'+Date.now()+'.zip')
        const keep=!x.masked && (cfg.trace==='on' || !finished)
        await context.tracing.stop(keep ? {path:file} : {}).catch(()=>{})
        if (keep && fs.existsSync(file)) { x.attach('trace.zip',fs.readFileSync(file)); fs.rmSync(file,{force:true}) }
      }
      // Collect the full picture for the evidence file even when the case stopped at the first fault.
      if (!finished) await page.waitForLoadState('networkidle',{timeout:Math.min(1500,cfg.timeout)}).catch(()=>{})
      const said=new Set()
      if (item.explore && errors) said.add('Page error')
      for (const f of faults) {
        if (item.explore && f.kind!=='asset' && f.type!=='document') said.add(f.kind==='http' ? 'HTTP '+f.status+' on '+f.path :
          f.kind==='console' ? 'Console error: '+f.text.slice(0,100) : 'Request failed on '+f.path)
        x.net?.push(f)
        const key=f.path+' '+f.status
        if (f.kind==='asset' && x.assets && !x.assets.has(key)) { x.assets.add(key); x.queue('Broken asset',{path:f.path,status:f.status}) }
      }
      for (const text of said) {
        const known=x.troubles?.get(text)
        if (known) known.screens++
        else x.troubles?.set(text,{screens:1,first:new URL(page.url()).pathname})
      }
    }
  } finally {
    await context.close()
    if (film) {
      // The recording is complete only after the context closes. Never keep one for a case that typed a secret.
      const file=await film.path().catch(()=>null)
      if (file && fs.existsSync(file)) {
        if (!x.masked && (cfg.video==='on' || !finished)) x.attach('video.webm',fs.readFileSync(file))
        fs.rmSync(path.dirname(file),{recursive:true,force:true})
      }
    }
  }
}
async function shot(x,page,label) {
  if (x.cfg.screenshots && !x.masked) x.attach(label+'.png',await page.screenshot({animations:'disabled',timeout:x.cfg.timeout}))
}
// Submit a form empty, then with an invalid email. Writes are aborted and only counted. Valid data is never sent.
async function formCheck(x,browser,actions,index,mode) {
  let finding=null
  const fieldsOf='input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]),textarea,select'
  try {
    await isolated(x,browser,async(page,guard,ctl)=>{
      await page.waitForTimeout(200)
      for (const action of actions) {
        const c=(await snapshot(page)).find(c=>signature(c)===signature(action))
        x.need(c,'Control changed during replay')
        await page.locator(controls).nth(c.index).click({timeout:Math.min(4000,x.cfg.timeout)})
        await page.waitForTimeout(250)
      }
      ctl.tolerate=true
      const form=page.locator('form').nth(index)
      const fields=await form.locator(fieldsOf).evaluateAll(nodes=>nodes.map((n,i)=>({i,tag:n.localName,type:n.type,
        name:(n.name || n.id || '')+' '+(n.labels?.[0]?.innerText || '')+' '+(n.placeholder || '')})))
      const emailish=f=>f.type==='email' || /e-?mail/i.test(f.name)
      const guarded=f=>f.type==='password' || /pass|secret|otp|token|card|cvv|cvc/i.test(f.name)
      if (mode==='email') {
        if (!fields.some(emailish) || fields.some(guarded)) return
        for (const f of fields) {
          const el=form.locator(fieldsOf).nth(f.i)
          if (['checkbox','radio'].includes(f.type)) await el.check().catch(()=>{})
          else if (f.tag==='select') await el.selectOption({index:1}).catch(()=>{})
          else if (f.type!=='file') await el.fill(emailish(f) ? 'not-an-email' : f.type==='number' ? '1' : f.type==='date' ? '2030-01-01' :
            f.type==='url' ? 'https://example.invalid' : f.type==='tel' ? '0400000000' : 'QA sample').catch(()=>{})
        }
      }
      const submit=form.locator('button:not([type=button]):not([type=reset]),input[type=submit]').first()
      if (!fields.length || !await submit.count()) return
      const before=await form.evaluate(f=>f.innerText)
      await submit.click({timeout:3000}).catch(()=>{})
      await page.waitForTimeout(400)
      const after=await form.evaluate(f=>({invalid:f.querySelectorAll(':invalid,[aria-invalid=true]').length,text:f.innerText})).catch(()=>({invalid:1,text:''}))
      if (ctl.writes) finding=mode==='email' ? 'Form accepts an invalid email address' : 'Form submits with every field empty'
      else if (mode==='empty' && !after.invalid && after.text===before) finding='No visible validation when the empty form is submitted'
    })
  } catch {}
  return finding
}
async function explore(x,browser) {
  const {item,attach,queue,row,bound,need,verify}=x
  const depth=bound(item.depth??3,0,10), budget=bound(item.budget??25,1,200)
  const paths=item.resumeFrom ? JSON.parse(fs.readFileSync(item.resumeFrom,'utf8')) : [[]]
  need(Array.isArray(paths) && paths.every(Array.isArray) && paths.length,'The resume file holds no remaining paths')
  const first=paths[0]
  const seen=new Set(), screens=[], probes=[], audits=[], withForms=[]
  let attempts=0
  const looks=new Map()
  // Real apps repeat their navigation on every page. Follow each address once and sample lists of similar pages.
  const visited=new Set(), similar=new Map(), noted=new Set(), later=[]
  let skipped=0
  const shape=href=>{ const u=new URL(href); return u.pathname.split('/').map(p=>/^\d+$|^[0-9a-f]{8}-[0-9a-f-]{27}$|^[0-9a-f]{16,}$/i.test(p) ? ':id' : p).join('/') }
  const address=href=>{ const u=new URL(href); return u.pathname+u.search+u.hash }
  const known=c=>{
    if (!c.href) return false
    const at=address(c.href), form=shape(c.href)
    if (visited.has(at)) return true
    visited.add(at)
    if (!form.includes(':id')) return false
    const n=(similar.get(form) || 0)+1
    similar.set(form,n)
    if (n>3) skipped++
    return n>3
  }
  while(paths.length+later.length && attempts<budget) {
    if (!paths.length) paths.push(later.shift())
    const actions=paths.shift()
    attempts++
    x.wrote=false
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
        visited.add(address(page.url()))
        const state=await page.evaluate(()=>({route:location.pathname+location.hash.split('?')[0],
          frames:[...document.querySelectorAll('iframe')].map(f=>{
            try { const u=new URL(f.src,location.href); return u.origin===location.origin ? u.pathname : u.origin } catch { return 'unknown' } }),
          canvases:[...document.querySelectorAll('canvas')].filter(c=>c.width>100 && c.height>50).length,
          title:document.querySelector('h1,[role=heading]')?.textContent?.trim().slice(0,80),
          headings:[...document.querySelectorAll('h1,h2,h3,[role=heading]')].map(h=>h.textContent.trim().slice(0,60)).slice(0,12).join(' | '),
          overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1,
          dialogs:document.querySelectorAll('dialog[open],[role=dialog]').length}))
        const key=JSON.stringify([state,list])
        if (seen.has(key)) { queue('Repeated or unchanged state. Check intent',actions.map(c=>c.label));return }
        seen.add(key)
        const id='screen'+seen.size
        const screen={id,...state,actions:actions.map(c=>c.label),controls:list}
        screens.push(screen)
        await shot(x,page,id)
        if (state.overflow) queue('Review horizontal overflow',id)
        for (const f of state.frames) queue(f.startsWith('/') ? 'Embedded frame. Test its controls with a frame step' : 'Embedded third-party frame. The DOM pass cannot see inside it',{screen:id,frame:f})
        if (state.canvases) queue('Canvas content needs a visual or computer-use check',{screen:id,count:state.canvases})
        const found=await page.evaluate(pageAudit)
        for (const [kind,list] of Object.entries(found)) if (list.length) {
          audits.push({screen:id,kind,items:list})
          if (kind==='slop') {
            for (const s of list) { const [name,example]=s.split(' · '), had=looks.get(name); had ? had.screens++ : looks.set(name,{name,example,screens:1,first:state.route}) }
            continue
          }
          const mark=kind+list.join('|')
          if (!noted.has(mark)) { noted.add(mark); queue(labels[kind],{screen:id,count:list.length,first:list[0]}) }
        }
        const formCount=item.forms ? await page.locator('form').count() : 0
        if (formCount) withForms.push({actions,id,formCount})
        const once=(reason,c)=>{
          const key=[reason,c.tag,c.type,c.label].join('|')
          if (!noted.has(key)) { noted.add(key); queue(reason,{screen:id,index:c.index,label:c.label}) }
        }
        for (const c of list) {
          // A link to a section of this page is not another screen.
          if (c.jump) continue
          if (!(c.eligible || c.probe) || actions.length>=depth) {
            if (c.eligible && c.href && visited.has(address(c.href))) continue
            once(c.disabled?'Check disabled state':'Verify control and outcome',c)
          } else if (!known(c)) {
            // New addresses come first, then buttons and fields.
            ;(c.href ? paths : later).push([...actions,c])
            if(c.probe) once('Check validation, submission and persistent result',c)
          }
        }
      })
    } catch(e) {
      if (actions===first && !item.resumeFrom) throw e
      queue(e instanceof x.Mismatch ? e.message : x.wrote ? 'Control sends a write. Cover it in a plan with a readback' : 'Replay blocked. Inspect navigation',actions.map(c=>c.label))
      if (e instanceof x.Mismatch) row.errors=(row.errors||0)+1
    }
  }
  const left=[...paths,...later]
  if (left.length) {
    queue('Exploration budget reached. Continue with the resume file',{budget,left:left.length})
    attach('resume.json',left)
  }
  // Advice only. Taste never fails an exploration.
  if (looks.size>2) queue(labels.slop,[...looks.values()])
  else if (looks.size) queue('Design signs to consider',[...looks.values()])
  if (skipped) queue('Similar pages were sampled',{skipped,shapes:[...similar].filter(([,n])=>n>3).map(([s])=>s)})
  for (const [text,where] of x.troubles) { queue(text,where); row.errors=(row.errors || 0)+1 }
  const formFindings=[]
  for (const f of withForms) for (let index=0;index<Math.min(f.formCount,5);index++) for (const mode of ['empty','email']) {
    const finding=await formCheck(x,browser,f.actions,index,mode)
    if (finding) { formFindings.push({screen:f.id,form:index,finding}); queue(finding,{screen:f.id,form:index}) }
  }
  if (item.forms) attach('forms.json',formFindings)
  for (const route of ['/.env','/.git/config']) {
    try {
      const r=await fetch(x.cfg.origin+route,{signal:AbortSignal.timeout(3000),redirect:'manual'})
      if (r.status===200 && exposed(route,(await r.text()).slice(0,20000))) { queue('Sensitive file is publicly readable',route); row.errors=(row.errors || 0)+1 }
    } catch {}
  }
  for (const l of x.leaks) { queue(l.rule+' found in client code',l.path); row.errors=(row.errors || 0)+1 }
  if (audits.length) attach('audit.json',audits)
  attach('screens.json',screens)
  attach('probes.json',probes)
  queue('Inspect rendered states and generate outcome tests',screens.map(s=>s.id))
  verify(!row.errors,x.leaks.length ? 'Secret found in client code. Read secrets.json and the queue' : 'Page or server failures found in exploration')
  return screens.length+' unique rendered states in '+attempts+' attempts'
}
function control() { return {armed:[],dialogs:[],faults:new Map(),injected:new Set(),frame:null,offline:false,tolerate:false,writes:0,bodies:new Map(),pending:[],
  allowPopup:0,popups:[],active:null} }
// Open each protected route signed in, then as an anonymous visitor, and compare what comes back.
async function sweep(x,browser) {
  const {cfg,item,need,verify,local,attach,queue,row}=x
  const state=await session(x,browser)
  const open=async(storage,route)=>{
    const context=await browser.newContext({serviceWorkers:'block',ignoreHTTPSErrors:cfg.ignoreHTTPSErrors===true,...(storage ? {storageState:storage} : {})})
    try {
      await context.route('**/*',r=>new URL(r.request().url()).origin===cfg.origin && ['GET','HEAD'].includes(r.request().method()) ? r.continue() : r.abort())
      const page=await context.newPage()
      const response=await page.goto(local(cfg.origin,route),{waitUntil:'domcontentloaded',timeout:cfg.timeout}).catch(()=>null)
      await page.waitForLoadState('networkidle',{timeout:Math.min(3000,cfg.timeout)}).catch(()=>{})
      return {status:response?.status() ?? 0,final:new URL(page.url()).pathname,
        text:(await page.evaluate(()=>document.body?.innerText || '').catch(()=>'')).slice(0,20000)}
    } finally { await context.close() }
  }
  const rows=[]
  for (const route of item.sweep.paths || []) {
    const signed=await open(state,route)
    need(signed.status>0 && signed.status<400,'The role cannot open '+route+'. Check the path and the login')
    const anon=await open(null,route)
    const marker=(item.sweep.markers || []).some(m=>anon.text.includes(m))
    const same=anon.status>0 && anon.status<400 && anon.final===signed.final && similar(anon.text,signed.text)>0.8
    rows.push({path:route,signedIn:signed.status,anonymous:anon.status,landed:anon.final,open:Boolean(same || marker)})
    row.steps++
  }
  for (const route of item.sweep.api || []) {
    const r=await fetch(local(cfg.origin,route),{redirect:'manual',signal:AbortSignal.timeout(cfg.timeout)})
    rows.push({path:route,anonymous:r.status,open:r.status>=200 && r.status<300})
    row.steps++
  }
  attach('sweep.json',rows)
  const exposedRoutes=rows.filter(r=>r.open).map(r=>r.path)
  for (const route of exposedRoutes) queue('Signed-in content is readable without signing in',route)
  verify(!exposedRoutes.length,'Readable without signing in: '+exposedRoutes.join(', '))
  return rows.length+' protected routes refused an anonymous visitor'
}
// Synthetic upload samples. Real user files are never read.
function sample(name,need) {
  const files={
    'small.png':['image/png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==','base64')],
    'large.bin':['application/octet-stream',Buffer.alloc(5*1024*1024)],
    'empty.txt':['text/plain',Buffer.alloc(0)],
    'wrong.exe':['application/x-msdownload',Buffer.from('MZ synthetic sample')],
    'long-name':['text/plain',Buffer.from('synthetic')]}
  need(Object.hasOwn(files,name),'Use a built-in upload sample: '+Object.keys(files).join(', '))
  const [mimeType,buffer]=files[name]
  return {name:name==='long-name' ? 'a'.repeat(200)+'.txt' : name,mimeType,buffer}
}
function target(page,by,name) {
  if (by==='testid') return page.getByTestId(name)
  if (by==='label') return page.getByLabel(name,{exact:true})
  if (by==='text') return page.getByText(name,{exact:true})
  return page.getByRole(by,{name,exact:true})
}
// Let entrance animations end before measuring. Endless ones are left alone. Libraries such as GSAP
// fade through inline styles, which the browser does not list as animations, so watch those as well.
const settle=page=>page.evaluate(async()=>{
  const wait=ms=>new Promise(done=>setTimeout(done,ms)), end=Date.now()+4000
  await Promise.race([wait(3000),Promise.allSettled(document.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished))])
  const look=()=>[...document.querySelectorAll('[style*="opacity"]')].map(n=>n.style.opacity).join()
  let last=look(), same=0
  while (same<2 && Date.now()<end) { await wait(150); const now=look(); same=now===last ? same+1 : 0; last=now }
}).catch(()=>{})
async function steps(x,opened,guard,ctl=control()) {
  const {cfg,item,row,word,grade,need,verify}=x
  if (item.provider==='live') need(cfg.allowLiveModel && word(item.model),'Check live model permission')
  let assertion=false
  for (const s of item.steps || []) {
    need(Array.isArray(s) && s.every(word),'Invalid UI step')
    const [op,by,name]=s
    const page=ctl.active || opened
    const value=op==='fill' ? x.secret(s[3]) : s[3]
    if (value!==s[3]) x.masked=true
    assertion=false
    if (op==='dialog') {
      need(['accept','dismiss'].includes(by) && (by==='dismiss' || cfg.allowWrites),'Arm a dialog with accept or dismiss')
      ctl.armed.push({action:by,text:name})
    } else if (op==='dialogText') {
      need(by==='equals' && word(name),'Compare dialog text with equals')
      verify(ctl.dialogs.at(-1)?.message===name,'Dialog text mismatch')
      assertion=true
    } else if (op==='axe') {
      await settle(page)
      let source
      try { source=fs.readFileSync(require.resolve('axe-core/axe.min.js'),'utf8') }
      catch {
        try { source=fs.readFileSync(createRequire(path.resolve('package.json')).resolve('axe-core/axe.min.js'),'utf8') }
        catch { throw new x.Blocked('Install axe-core in the runner workspace to run accessibility rules') }
      }
      await page.evaluate(source)
      const result=await page.evaluate(()=>window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}))
      const issues=result.violations.map(v=>({id:v.id,impact:v.impact,help:v.help,nodes:v.nodes.length,target:String(v.nodes[0]?.target || '').slice(0,120)}))
      x.attach('axe-'+row.steps+'.json',issues)
      const severe=issues.filter(i=>['serious','critical'].includes(i.impact))
      for (const i of issues.filter(i=>!severe.includes(i))) x.queue('Accessibility review · '+i.help,{rule:i.id,nodes:i.nodes})
      verify(!severe.length,severe.length && 'Accessibility · '+severe[0].id+' · '+severe[0].help)
      assertion=true
    } else if (op==='vitals') {
      need(item.budget,'Set a budget on the case before measuring')
      await page.waitForLoadState('networkidle',{timeout:Math.min(3000,cfg.timeout)}).catch(()=>{})
      const measure=()=>page.evaluate(()=>{
        const n=performance.getEntriesByType('navigation')[0] || {}, r=performance.getEntriesByType('resource')
        return {lcp:Math.round(window.__qa?.lcp || 0),cls:Number((window.__qa?.cls || 0).toFixed(3)),ttfb:Math.round(n.responseStart || 0),
          inp:Math.round(window.__qa?.inp || 0),
          requests:r.length+1,transferKb:Math.round((r.reduce((s,e)=>s+(e.transferSize || 0),0)+(n.transferSize || 0))/1024)}
      })
      // The first reading keeps the interaction delay from the steps so far. Extra loads give a median for the load metrics.
      const readings=[await measure()]
      for (let n=1;n<x.bound(item.vitalsRuns ?? 1,1,5);n++) {
        await page.reload()
        await page.waitForLoadState('networkidle',{timeout:Math.min(3000,cfg.timeout)}).catch(()=>{})
        readings.push(await measure())
      }
      const median=k=>readings.map(r=>r[k]).sort((a,b)=>a-b)[Math.floor(readings.length/2)]
      const m={...readings[0],lcp:median('lcp'),cls:median('cls'),ttfb:median('ttfb'),loads:readings.length}
      x.attach('vitals-'+row.steps+'.json',m)
      const over=Object.entries(item.budget).filter(([k,v])=>m[k]>v).map(([k,v])=>k+' '+m[k]+' against a budget of '+v)
      verify(!over.length,'Over budget · '+over.join(', '))
      assertion=true
    } else if (op==='focusVisible') {
      await page.keyboard.press('Tab')
      verify(await page.evaluate(()=>{
        const n=document.activeElement
        if (!n || n===document.body) return false
        const s=getComputedStyle(n)
        return (s.outlineStyle!=='none' && parseFloat(s.outlineWidth)>0) || s.boxShadow!=='none'
      }),'Keyboard focus is not visible on the first control')
      assertion=true
    } else if (op==='tabOrder') {
      need(by==='equals','Compare the tab order with equals and a comma-separated list')
      const want=name.split(',').map(t=>t.trim()), got=[]
      for (let i=0;i<want.length;i++) {
        await page.keyboard.press('Tab')
        got.push(await page.evaluate(()=>{
          const n=document.activeElement
          return (n?.getAttribute('aria-label') || n?.labels?.[0]?.innerText || n?.innerText || n?.value || n?.localName || '').trim().slice(0,60)
        }))
      }
      verify(JSON.stringify(got)===JSON.stringify(want),'Tab order was '+got.join(', '))
      assertion=true
    } else if (op==='audit') {
      await settle(page)
      const found=await page.evaluate(pageAudit)
      need(Object.hasOwn(found,by),'Audit one of '+Object.keys(labels).join(', '))
      if (by==='slop') {
        if (found.slop.length) x.attach('slop-'+row.steps+'.json',found.slop)
        verify(found.slop.length<3,labels.slop+' · '+found.slop.length+' signs: '+found.slop.map(s=>s.split(' · ')[0]).join(', '))
        if (found.slop.length) x.queue('Design signs to consider',found.slop)
      } else verify(!found[by].length,labels[by]+(found[by][0] ? ' · '+found[by][0] : ''))
      assertion=true
    } else if (op==='fault') {
      need(cfg.allowWrites,'Approve sandbox interactions')
      if (by==='clear') ctl.faults.clear()
      else {
        need(/^\/(?!\/)/.test(by) && (name==='abort' || /^[45]\d\d$/.test(name || '') || (name==='delay' && /^\d{1,5}$/.test(s[3] || ''))),
          'Use fault PATH with abort, a 4xx or 5xx status, or delay and milliseconds')
        ctl.faults.set(by,name==='abort' ? {abort:true} : name==='delay' ? {delay:Number(s[3])} : {status:Number(name)})
      }
    } else if (op==='offline') {
      need(['on','off'].includes(by) && cfg.allowWrites,'Use offline on or off in an approved sandbox')
      ctl.offline=true
      await page.context().setOffline(by==='on')
    } else if (op==='keys') {
      need(cfg.allowWrites,'Approve sandbox interactions')
      await page.keyboard.press(by)
    } else if (op==='frame') {
      need(by==='main' || by.startsWith('title:') || /^\/(?!\/)/.test(by),'Name a frame by its path, by title:NAME, or main')
      ctl.frame=by==='main' ? null : by.startsWith('title:') ? 'iframe[title='+JSON.stringify(by.slice(6))+']' : 'iframe[src='+JSON.stringify(by)+']'
    } else if (op==='popup') {
      need(by==='allow' && cfg.allowWrites,'Use popup allow in an approved sandbox')
      ctl.allowPopup++
    } else if (op==='tab') {
      need(['main','popup'].includes(by),'Switch to the popup or back to main')
      if (by==='popup') {
        const end=Date.now()+cfg.timeout
        while (!ctl.popups.length && Date.now()<end) await opened.waitForTimeout(100)
        verify(ctl.popups.length,'The expected popup or new tab did not open')
        ctl.active=ctl.popups.at(-1)
        await ctl.active.waitForLoadState('domcontentloaded')
        verify(new URL(ctl.active.url()).origin===cfg.origin,'The popup opened another origin')
      } else ctl.active=null
    } else if (op==='clipboard') {
      need(by==='equals' && word(name),'Compare the clipboard with equals')
      try { await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:cfg.origin}) }
      catch { throw new x.Blocked('Clipboard checks need the Chromium engine') }
      verify(await page.evaluate(()=>navigator.clipboard.readText())===name,'Clipboard text differs')
      assertion=true
    } else if (op==='snapshot') {
      need(word(cfg.baseline) && /^[a-zA-Z0-9_-]{1,60}$/.test(by) && !x.masked,'Set baseline to a directory and name the snapshot with letters, digits, dash or underscore')
      const file=path.join(path.resolve(cfg.baseline),item.id+'-'+by+'.png')
      const now=await page.screenshot({animations:'disabled',caret:'hide',timeout:cfg.timeout})
      if (cfg.updateBaseline) {
        fs.mkdirSync(path.dirname(file),{recursive:true})
        fs.writeFileSync(file,now)
      } else {
        need(fs.existsSync(file),'No baseline for this snapshot. Review the screen, then run once with updateBaseline')
        const share=await page.evaluate(async([a,b])=>{
          const load=s=>createImageBitmap(new Blob([Uint8Array.from(atob(s),c=>c.charCodeAt(0))],{type:'image/png'}))
          const [p,q]=await Promise.all([load(a),load(b)])
          if (p.width!==q.width || p.height!==q.height) return 1
          const pixels=i=>{ const c=new OffscreenCanvas(i.width,i.height), g=c.getContext('2d'); g.drawImage(i,0,0); return g.getImageData(0,0,i.width,i.height).data }
          const u=pixels(p), v=pixels(q)
          let differ=0
          for (let i=0;i<u.length;i+=4) if (Math.abs(u[i]-v[i])+Math.abs(u[i+1]-v[i+1])+Math.abs(u[i+2]-v[i+2])>48) differ++
          return differ/(u.length/4)
        },[fs.readFileSync(file).toString('base64'),now.toString('base64')])
        if (share>(item.snapshotTolerance ?? 0.0001)) {
          x.attach('snapshot-'+by+'-actual.png',now)
          verify(false,'The screen differs from the baseline in '+(share*100).toFixed(2)+'% of its pixels')
        }
      }
      assertion=true
    } else if (op==='reload') {
      const r=await page.reload()
      verify(r && r.ok(),'Reload failed')
    } else if (op==='capture') await shot(x,page,'step'+row.steps)
    else if (op==='fits') {
      verify(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'Horizontal overflow')
      assertion=true
    } else {
      need(word(name) && word(by),'Missing control name')
      const root=ctl.frame ? page.frameLocator(ctl.frame) : page
      const el=target(root,by,name)
      if (['click','dblclick','check','uncheck','hover','fill','press','select','upload','download','drag'].includes(op)) {
        need(cfg.allowWrites || op==='hover','Approve sandbox interactions')
        if (['fill','press','select','upload','download','drag'].includes(op)) need(word(value),'Missing input')
        if (op==='select') await el.selectOption({label:value})
        else if (op==='upload') await el.setInputFiles(sample(value,need))
        else if (op==='drag') await el.dragTo(target(root,by,value))
        else if (op==='download') {
          const [file]=await Promise.all([page.waitForEvent('download'),el.click()])
          const named=file.suggestedFilename()
          const bytes=fs.readFileSync(await file.path())
          x.attach('download-'+row.steps+path.extname(named).replace(/[^.a-zA-Z0-9]/g,''),bytes)
          verify(named.toLowerCase().endsWith('.'+value.toLowerCase()) && bytes.length>0,'Download missing, empty or of another type')
          assertion=true
        }
        else if (op==='press' || op==='fill') await el[op](value)
        else await el[op]()
      } else {
        assertion=true
        await el.waitFor({state:'visible'})
        if (op==='equals') verify((await el.innerText()).trim()===value,'Visible text mismatch')
        else if (op==='value') verify(await el.inputValue()===value,'Field value mismatch')
        else if (op==='enabled') verify(await el.isEnabled(),'Control disabled')
        else if (op==='checked') verify(await el.isChecked(),'Control unchecked')
        else if (op==='sourced') {
          await page.waitForLoadState('networkidle',{timeout:Math.min(3000,cfg.timeout)}).catch(()=>{})
          await Promise.allSettled(ctl.pending)
          const body=ctl.bodies.get(value) || '', shown=(await el.innerText()).trim()
          const bare=t=>t.replace(/[^0-9a-zA-Z.]/g,'')
          verify(shown && (body.includes(shown) || (bare(shown) && bare(body).includes(bare(shown)))),'The displayed value does not come from '+value)
        }
        else need(op==='visible','Unknown action')
      }
    }
    row.steps++
    guard()
  }
  const page=ctl.active || opened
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
  verify(!ctl.armed.length,'Expected dialog did not appear')
  need(assertion,'End a journey with a positive outcome assertion')
  await shot(x,page,'final')
  return 'UI expectations matched'
}
async function web(x) {
  let browser
  try {
    const engine=x.item.engine ?? process.env.QA_ENGINE ?? 'chromium'
    x.need(['chromium','webkit','firefox'].includes(engine),'Unknown browser')
    try { browser=await playwright()[engine].launch({headless:true,timeout:x.cfg.timeout}) }
    catch { throw new x.Blocked('Install Playwright and the selected browser in the runner workspace') }
    if (x.item.explore) return await explore(x,browser)
    if (x.item.sweep) return await sweep(x,browser)
    let result
    await isolated(x,browser,async(page,guard,ctl)=>{
      try { result=await steps(x,page,guard,ctl) }
      catch(e) { await shot(x,page,'failure').catch(()=>{});guard();throw e }
    })
    return result
  } finally {
    if(browser) await browser.close()
    const seen=[...x.external.values()]
    if (seen.length) x.attach('external.json',seen)
    for (const origin of new Set(seen.filter(e=>e.action==='abort').map(e=>e.origin))) x.queue('Review external origin. Allow or stub it in the plan',origin)
    if (x.net.length) x.attach('network.json',x.net)
    if (x.leaks.length) x.attach('secrets.json',x.leaks)
  }
}
// Desktop apps built with Electron. The same steps run against the app's first window.
async function electron(x) {
  const {cfg,item,need,verify,word}=x
  need(cfg.allowDevice && word(item.main) && fs.existsSync(path.resolve(item.main)),'Approve device use and name the app entry file')
  let binary
  try { binary=require('electron') }
  catch {
    try { binary=createRequire(path.resolve('package.json'))('electron') }
    catch { throw new x.Blocked('Install electron in the runner workspace to drive a desktop app') }
  }
  let app
  try { app=await playwright()._electron.launch({executablePath:binary,args:[...(item.args || []),path.resolve(item.main)],timeout:cfg.timeout}) }
  catch { throw new x.Blocked('The Electron app did not start. It needs a display, such as xvfb-run on a server') }
  try {
    const page=await app.firstWindow()
    let errors=0
    page.on('pageerror',()=>errors++)
    await page.waitForLoadState('domcontentloaded')
    const result=await steps(x,page,()=>verify(!errors,'Page error in the app window'))
    return result.replace('UI','Desktop window')
  } finally { await app.close().catch(()=>{}) }
}
module.exports={web,electron,playwright,steps,explore,isolated,snapshot,session,stateFor}
