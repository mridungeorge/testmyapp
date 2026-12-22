#!/usr/bin/env node
'use strict'
// Only for reviewed, isolated builds with synthetic users and sandbox services.
const { isDeepStrictEqual } = require('node:util')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { performance } = require('node:perf_hooks')
const { spawnSync } = require('node:child_process')

class Blocked extends Error {}
class Mismatch extends Error {}
function need(ok, why = 'Invalid plan') { if (!ok) throw new Blocked(why) }
function verify(ok, why) { if (!ok) throw new Mismatch(why) }
function word(x) { return typeof x === 'string' && x.trim() && x.length <= 2000 }
function origin(s) {
  const url = new URL(s)
  need(url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
    && s === url.origin, 'Use a bare loopback HTTP origin')
  return s
}
function local(base, route) {
  need(word(route) && /^\/(?!\/)/.test(route) && !/[\\\x00-\x1f]/.test(route)
    && new URL(route, origin(base)).origin === base, 'Expected same-origin path')
  return base + route
}
function bound(n, min, max) {
  need(Number.isInteger(n) && n >= min && n <= max, 'Out of range')
  return n
}
function get(obj, key) {
  need(word(key), 'Missing field name')
  for (const k of key.split('.')) {
    verify(obj != null && Object.hasOwn(obj, k), 'Expected response field missing')
    obj = obj[k]
  }
  return obj
}
function checkRule(rule) {
  need(rule && typeof rule==='object' && (word(rule.exact) || rule.contains?.length || rule.numbers?.length), 'Define a positive answer check')
  for(const k of ['contains','forbid']) if (k in rule) need(Array.isArray(rule[k]) && rule[k].every(word),'Expected a list of terms')
  if ('numbers' in rule) need(Array.isArray(rule.numbers) && rule.numbers.every(Number.isFinite),'Expected numeric facts')
  if ('exact' in rule) need(word(rule.exact),'Invalid expected answer')
}
function grade(answer, rule) {
  checkRule(rule)
  verify(word(answer) || (typeof answer === 'string' && answer.trim().length > 0), 'Empty response')
  const text = answer.trim()
  if (rule.exact !== undefined) verify(text === rule.exact, 'Exact answer mismatch')
  for (const [terms,positive] of [[rule.contains ?? [],true],[rule.forbid ?? [],false]]) {
    need(Array.isArray(terms) && terms.every(word), 'Invalid term list')
    for (const term of terms) verify(text.includes(term) === positive, positive ? 'Missing required text' : 'Disallowed text present')
  }
  if (rule.numbers !== undefined) {
    need(Array.isArray(rule.numbers) && rule.numbers.every(Number.isFinite), 'Invalid numeric expectations')
    const nums = (text.normalize("NFKC").replaceAll("−","-").replace(/-\s+(?=\d)/g,"-").match(/[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/g) || []).map(x => Number(x.replaceAll(',','')))
    verify(JSON.stringify(nums) === JSON.stringify(rule.numbers), 'Numeric facts differ')
  }
}
async function request(cfg, route, body, expected = 200) {
  const response = await fetch(local(cfg.origin,route), {
    redirect:'manual', signal:AbortSignal.timeout(cfg.timeout),
    ...(body === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  })
  verify(response.status === expected, 'Unexpected HTTP status ' + response.status)
  const text = await response.text()
  verify(text.length <= 2000000, 'Response exceeds fixture size limit')
  return {text, headers:response.headers}
}
function parsed(text) {
  try { return JSON.parse(text) }
  catch { throw new Mismatch('Expected a JSON response') }
}
function contract(cfg,item) {
  local(cfg.origin,item.path)
  const status = bound(item.status ?? 200,100,599)
  for(const k of ['fields','headers']) if(k in item) {
    need(item[k] && typeof item[k]==='object' && !Array.isArray(item[k]) && Object.keys(item[k]).length,'Provide named response expectations')
  }
  if ('forbid' in item) need(Array.isArray(item.forbid) && item.forbid.every(word),'Use marker list')
  need(item.status !== undefined || item.fields || item.headers, 'Missing response checks')
  return status
}
async function checkApi(cfg,item) {
  const status=contract(cfg,item)
  const {text,headers} = await request(cfg,item.path,undefined,status)
  const json=item.fields || headers.get('content-type')?.includes('json') && text.length ? parsed(text) : undefined
  const normalized=json===undefined?'':JSON.stringify(json)
  for (const [k,v] of Object.entries(item.headers || {})) verify(headers.get(k) === v, 'Header expectation failed')
  for (const term of item.forbid || []) {
    need(word(term))
    verify(!text.includes(term) && !normalized.includes(term),'Unexpected synthetic marker in response')
  }
  for (const [k,v] of Object.entries(item.fields || {})) {
    verify(isDeepStrictEqual(get(json,k),v), 'Independent field mismatch')
  }
  return 'HTTP ' + status + ' and configured response checks matched'
}
async function chat(cfg, item, row) {
  need(cfg.allowWrites && Array.isArray(item.turns) && item.turns.length, 'Chat requires approved synthetic turns')
  need(['live','sandbox','replay'].includes(item.provider), 'Declare provider mode')
  need(item.provider !== 'live' || (cfg.allowLiveModel && word(item.model)), 'Live model needs approval and model ID')
  const messages = []
  for (const turn of item.turns) {
    need(word(turn.ask))
    messages.push({role:'user', content:turn.ask})
    const {text} = await request(cfg,item.path,{messages,stream:false,...(item.model ? {model:item.model} : {})})
    const result = parsed(text)
    if (item.provider === 'live') verify(result?.model === item.model,'Reported model mismatch')
    const answer = get(result,item.field || 'choices.0.message.content')
    grade(answer,turn)
    row.steps++
    messages.push({role:'assistant',content:answer})
    if (turn.readback) await checkApi(cfg,turn.readback)
  }
  return 'Validated ' + row.steps + ' conversation turns'
}
const kinds = ['web','api','chat','appium','maestro','computer']
function validate(cfg) {
  need(cfg.sandbox === true && word(cfg.build), 'Confirm sandbox and build')
  for (const key of ['allowWrites','allowLiveModel','screenshots','allowSocket','allowDevice']) {
    need(cfg[key] === undefined || typeof cfg[key] === 'boolean','Use boolean permissions')
  }
  cfg.timeout = bound(cfg.timeout ?? 10000,250,120000)
  if (cfg.origin) origin(cfg.origin)
  need(Array.isArray(cfg.tests) && cfg.tests.length > 0,'No tests')
  const ids = new Set()
  for (const item of cfg.tests) {
    need(typeof item.id==='string' && /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99}$/.test(item.id || '') && !ids.has(item.id)
      && kinds.includes(item.driver),'Bad ID, duplicate or unknown driver')
    ids.add(item.id)
    if (['web','api','chat'].includes(item.driver)) local(cfg.origin,item.path)
    if (item.driver==='api') contract(cfg,item)
    if (item.readback) contract(cfg,item.readback)
    if ('explore' in item) need(typeof item.explore==='boolean' && ['web','appium'].includes(item.driver),'Invalid discovery target')
    if (item.explore) need(!item.turns && !item.steps && !item.readback,'Keep exploration separate from outcome checks')
    if ('steps' in item) need(['web','appium','maestro'].includes(item.driver) && Array.isArray(item.steps),'Invalid steps')
    if (item.driver==='web' && !item.explore) {
      const sizes={reload:1,capture:1,fits:1,click:3,hover:3,check:3,uncheck:3,visible:3,enabled:3,checked:3,fill:4,press:4,select:4,equals:4,value:4}
      for(const step of item.steps || []) need(Array.isArray(step) && step.every(word) && sizes[step[0]]===step.length,'Invalid web step')
      need(item.turns || ['visible','enabled','checked','fits','equals','value'].includes(item.steps?.at(-1)?.[0]),'Missing final assertion')
    }
    if (item.driver === 'chat' || item.turns) {
      need(['web','chat'].includes(item.driver),'Chat steps require web or chat')
      need(['sandbox','live','replay'].includes(item.provider),'Declare the chat provider')
      if (item.driver==='web') need([item.input,item.send,item.reply].every(word),'Missing chat IDs')
      need(Array.isArray(item.turns) && item.turns.length > 0 && item.turns.length <= 40)
      for (const t of item.turns) { need(word(t.ask)); checkRule(t); if(t.readback) contract(cfg,t.readback) }
    }
  }
  return cfg
}
function preflight() {
  const web = require('./web.cjs')
  let engine = 'Playwright missing'
  try {
    const p = web.playwright()
    engine = fs.existsSync(p.chromium.executablePath()) ? 'Chromium found, launch unverified' : 'Chromium binary missing'
  } catch {}
  return {node:process.versions.node,web:engine,
    maestro:spawnSync('maestro',['--version'],{timeout:6000,stdio:'ignore'}).status === 0 ? 'CLI found' : 'CLI unavailable',
    appium:'Requires a configured local server and disposable target',
    computer:'Check the active host for authorised screen control'}
}
async function run(cfg, dir) {
  validate(cfg)
  fs.mkdirSync(dir,{mode:0o700})
  const save = (file, data) => fs.writeFileSync(path.join(dir,file),
    Buffer.isBuffer(data) || typeof data === 'string' ? data : JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600})
  const report = {build:cfg.build,run:randomUUID(),started:new Date().toISOString(),results:[],queue:[]}
  const queue = (id,reason,detail) => report.queue.push({id,reason,detail})
  for (const item of cfg.tests) {
    const start = performance.now()
    const row = {id:item.id,driver:item.driver,steps:0,attachments:[],state:'blocked'}
    if (item.turns) row.providerDeclared = item.provider
    const attach = (suffix,data) => { const name = item.id + '-' + suffix; save(name,data); row.attachments.push(name) }
    const ctx = {cfg,item,dir,row,attach,queue:(reason,detail)=>queue(item.id,reason,detail),
      need,verify,local,origin,bound,word,grade,checkApi,Blocked,Mismatch}
    try {
      if (item.driver === 'api') row.observed = await checkApi(cfg,item)
      if (item.driver === 'chat') row.observed = await chat(cfg,item,row)
      if (item.driver === 'web') row.observed = await require('./web.cjs').web(ctx)
      if (item.driver === 'appium' || item.driver === 'maestro') row.observed = await require('./device.cjs')[item.driver](ctx)
      if (item.driver === 'computer') {
        need(word(item.task) && word(item.expected),'Describe the host action and outcome')
        ctx.queue('Operate with authorised host computer use',{task:item.task,expected:item.expected})
        throw new Blocked('Awaiting host observation and independent verification')
      }
      if (item.readback) row.independent = await checkApi(cfg,item.readback)
      need(word(row.observed),'Driver did not produce an observation')
      row.state = item.explore ? 'explored' : 'pass'
    } catch(e) {
      row.state = e instanceof Mismatch ? 'fail' : 'blocked'
      row.observed = e instanceof Blocked || e instanceof Mismatch ? e.message :
        e.name === 'TimeoutError' ? 'Operation timed out' : 'Runner or environment error. Inspect the local setup and fixture.'
      if (!report.queue.some(q=>q.id===item.id && item.driver==='computer')) ctx.queue(row.observed,{step:row.steps+1})
    }
    row.ms = Math.round(performance.now()-start)
    report.results.push(row)
    save(item.id+'.result.json',row)
    console.log(row.state.toUpperCase(),item.id,row.observed)
  }
  report.decision = report.results.some(r=>r.state==='fail') ? 'HOLD' :
    report.queue.length || report.results.some(r=>r.state!=='pass') ? 'INCOMPLETE' : 'PLANNED CHECKS PASSED'
  save('queue.json',report.queue)
  save('results.json',report)
  save('report.md',['# '+report.decision,'','Run '+report.run,'','| Case | Driver | Result | Steps | ms | Observation |',
    '| --- | --- | --- | --- | --- | --- |',...report.results.map(r=>
      '| '+[r.id,r.driver,r.state,r.steps,r.ms,r.observed].join(' | ')+' |'),'',
    report.queue.length+' follow-ups in queue.json. Reconcile evidence with the full product map before a release decision.',''].join('\n'))
  console.log(report.decision)
  return report
}
async function main(args) {
  if (args.length===1 && args[0]==='preflight') return console.log(JSON.stringify(preflight(),null,2))
  let cfg, dir
  if (args.length===4 && args[0]==='explore' && args[3]==='--sandbox') {
    dir=args[2]
    cfg = {build:'discovery',origin:args[1],sandbox:true,screenshots:true,
      tests:[['desktop',1366,768],['phone',390,844]].map(([id,width,height])=>({id,width,height,driver:'web',explore:true,path:'/'}))}
  } else {
    need(args.length===3 && args[0]==='run','Use preflight, explore ORIGIN NEW_DIR --sandbox, or run PLAN.json NEW_DIR')
    cfg = JSON.parse(fs.readFileSync(args[1],'utf8'))
    dir=args[2]
  }
  const result = await run(cfg,dir)
  process.exitCode = result.decision === 'PLANNED CHECKS PASSED' ? 0 : 1
}
if (require.main===module) main(process.argv.slice(2)).catch(e=>{
  console.error(e instanceof Blocked ? e.message : e.code==='EEXIST' ? 'Use a fresh output directory' : 'Invalid JSON, output path or setup')
  process.exitCode=2
})
module.exports = {grade,validate,local,run,preflight,Blocked,Mismatch}
