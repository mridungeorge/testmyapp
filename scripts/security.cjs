'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {spawnSync}=require('node:child_process')
// Defensive checks against the plan's own sandbox origin. Passive requests and assigned test roles only.
async function security(x) {
  const {cfg,item,need,verify,local,word,attach,queue,row}=x
  const kinds=['headers','cookies','cors','reflect','ratelimit','idor','csrf','logout','deps']
  need(Array.isArray(item.checks) && item.checks.length && item.checks.every(k=>kinds.includes(k)),'Choose checks from '+kinds.join(', '))
  const skip=new Set(item.skip || [])
  const found=[]
  const add=(check,rule,detail,asvs)=>{ if (!skip.has(rule)) found.push({check,rule,detail,asvs}) }
  const get=(route,headers={},init={})=>fetch(local(cfg.origin,route),{redirect:'manual',signal:AbortSignal.timeout(cfg.timeout),headers,...init})
  const route=item.path || '/'
  for (const check of item.checks) {
    if (check==='headers') {
      const h=(await get(route)).headers
      const csp=h.get('content-security-policy') || ''
      if (!csp) add(check,'content-security-policy','No Content-Security-Policy header','V14.4.3')
      else if (/script-src[^;]*'unsafe-inline'/.test(csp)) add(check,'csp-unsafe-inline','Content-Security-Policy allows inline scripts','V14.4.3')
      if ((h.get('x-content-type-options') || '').toLowerCase()!=='nosniff') add(check,'x-content-type-options','X-Content-Type-Options is not nosniff','V14.4.4')
      if (!h.get('x-frame-options') && !/frame-ancestors/.test(csp)) add(check,'frame-protection','The page can be framed by any site','V14.4.7')
      if (!h.get('referrer-policy')) add(check,'referrer-policy','No Referrer-Policy header','V14.4.6')
      if (cfg.origin.startsWith('https:') && !h.get('strict-transport-security')) add(check,'strict-transport-security','No Strict-Transport-Security header','V14.4.5')
    }
    if (check==='cookies') {
      need(item.role,'The cookie check needs a role')
      for (const c of (await x.state(item.role)).cookies) {
        if (!c.httpOnly) add(check,'cookie-httponly','Cookie '+c.name+' is readable by page scripts','V3.4.2')
        // Browsers report a missing SameSite attribute as Lax, so only an explicit None can be seen here.
        if (c.sameSite==='None') add(check,'cookie-samesite','Cookie '+c.name+' is sent on cross-site requests (SameSite=None)','V3.4.3')
        if (cfg.origin.startsWith('https:') && !c.secure) add(check,'cookie-secure','Cookie '+c.name+' is sent without Secure','V3.4.1')
      }
    }
    if (check==='cors') {
      const foreign='https://qa-foreign-origin.invalid'
      const h=(await get(route,{origin:foreign})).headers
      const allow=h.get('access-control-allow-origin')
      if ((allow===foreign || allow==='*') && h.get('access-control-allow-credentials')==='true') add(check,'cors-credentials','Any site can read credentialed responses','V14.5.3')
      else if (allow===foreign) add(check,'cors-reflect','The Origin header is reflected for any site','V14.5.3')
    }
    if (check==='reflect') {
      need(word(item.param),'The reflect check needs a query parameter name in param')
      const marker='qa7"><i id=qa7probe>'
      const body=await (await get(route+(route.includes('?') ? '&' : '?')+encodeURIComponent(item.param)+'='+encodeURIComponent(marker))).text()
      if (body.includes(marker)) add(check,'reflected-markup','The '+item.param+' parameter is written into the page without escaping','V5.3.3')
    }
    if (check==='ratelimit') {
      const l=item.login
      need(cfg.allowWrites && l && word(l.path) && l.body && typeof l.body==='object','The rate limit check needs approved writes and a login path and body')
      const attempts=x.bound(item.attempts ?? 30,3,100)
      let limited=false
      for (let i=0;i<attempts && !limited;i++) {
        const r=await get(l.path,{'content-type':'application/json'},{method:'POST',body:JSON.stringify(l.body)})
        limited=[423,429].includes(r.status)
        await r.arrayBuffer().catch(()=>{})
      }
      if (!limited) add(check,'login-rate-limit','No limit was reached within '+attempts+' failed sign-ins. Raise attempts if the app allows more','V2.2.1')
    }
    if (check==='idor') {
      const o=item.object
      need(o && word(o.owner) && word(o.other) && word(o.path),'The idor check needs object.owner, object.other and object.path')
      const as=async role=>(await get(o.path,{cookie:await x.cookie(role)})).status
      const mine=await as(o.owner)
      need(mine>=200 && mine<300,'The owner role cannot read the object. Check the path and seed data')
      const theirs=await as(o.other)
      if (theirs>=200 && theirs<300) add(check,'object-access','Role '+o.other+' can read an object that belongs to '+o.owner,'V4.2.1')
    }
    if (check==='csrf') {
      const q=item.request
      need(cfg.allowWrites && item.role && q && word(q.path),'The csrf check needs approved writes, a role and a request path')
      const r=await get(q.path,{cookie:await x.cookie(item.role),origin:'https://qa-foreign-origin.invalid','content-type':'application/json'},
        {method:q.method || 'POST',body:JSON.stringify(q.body || {})})
      if (r.status<400) {
        // This request carries the cookie by hand. A real browser sends it cross-site only when it is SameSite=None.
        const sent=(await x.state(item.role)).cookies.some(c=>c.sameSite==='None')
        if (sent) add(check,'cross-site-request','A request from another site with the session cookie was accepted','V4.2.2')
        else if (!skip.has('cross-site-request')) queue('Only the cookie setting stops cross-site requests. The server does not check the Origin',{path:q.path,asvs:'V4.2.2'})
      }
    }
    if (check==='logout') {
      need(cfg.allowWrites && item.role && item.logout && word(item.logout.path) && word(item.protected),'The logout check needs approved writes, a role, a logout path and a protected path')
      const cookie=await x.cookie(item.role)
      try {
        await (await get(item.logout.path,{cookie,'content-type':'application/json'},{method:item.logout.method || 'POST',body:'{}'})).arrayBuffer()
        const after=await get(item.protected,{cookie})
        if (after.status>=200 && after.status<300) add(check,'session-survives-logout','The old session cookie still works after signing out','V3.3.1')
      } finally { x.sessions.delete(item.role) }
    }
    if (check==='deps') {
      const dir=path.resolve(item.project || '.')
      need(fs.existsSync(path.join(dir,'package-lock.json')),'The dependency check needs a project directory with package-lock.json')
      const r=spawnSync('npm',['audit','--json','--omit=dev'],{cwd:dir,encoding:'utf8',timeout:120000,shell:false})
      let counts
      try { counts=JSON.parse(r.stdout).metadata.vulnerabilities } catch { throw new x.Blocked('npm audit did not return a report. Check the network and the lockfile') }
      const severe=(counts.high || 0)+(counts.critical || 0)
      if (severe) add(check,'vulnerable-dependencies',severe+' high or critical advisories in production dependencies','V14.2.1')
    }
    row.steps++
  }
  attach('security.json',found)
  for (const f of found) queue(f.detail,{rule:f.rule,asvs:f.asvs})
  verify(!found.length,found.length+' security finding'+(found.length>1 ? 's' : '')+'. First: '+found[0]?.detail)
  return item.checks.length+' security checks found nothing'
}
module.exports={security}
