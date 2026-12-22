#!/usr/bin/env node
'use strict'
// Only for reviewed, isolated builds with synthetic users and sandbox services.
const { isDeepStrictEqual } = require('node:util')
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { performance } = require('node:perf_hooks')
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')

class Blocked extends Error {}
class Mismatch extends Error {}
function need(ok, why = 'Invalid plan') { if (!ok) throw new Blocked(why) }
function verify(ok, why) { if (!ok) throw new Mismatch(why) }
function word(x) { return typeof x === 'string' && x.trim() && x.length <= 2000 }
// Hosted test environments are opt-in. validate() fills this from the plan's targets list.
const hosted = new Set()
const loopback = h => ['localhost','127.0.0.1','[::1]'].includes(h) || h.endsWith('.localhost')
const internal = h => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h === 'host.docker.internal' || /\.(test|local|internal)$/.test(h)
function origin(s) {
  const url = new URL(s)
  need(['http:','https:'].includes(url.protocol) && s === url.origin && !url.username &&
    (loopback(url.hostname) || hosted.has(s)), 'Use a bare loopback origin, or list a hosted test environment under targets')
  return s
}
function hostedTarget(s) {
  need(typeof s === 'string' && (() => { try { const u = new URL(s); return ['http:','https:'].includes(u.protocol) && s === u.origin && !u.username } catch { return false } })(),
    'List targets as bare origins')
  const h = new URL(s).hostname
  const labels = h.split('.').slice(0,-1).flatMap(l => l.split('-'))
  need(internal(h) || labels.some(l => ['staging','stage','dev','test','qa','sandbox','preview','uat'].includes(l)),
    'A hosted target needs a test environment label such as staging, preview or sandbox in its host name')
  return s
}
// A click on a control like Save proves nothing by itself. Require a readback or a reload and assertion.
const mutating = /\b(save|submit|send|confirm|delete|remove|pay|place|create|add|update|publish|order|checkout|register)\b/i
function unproven(cfg,item) {
  const steps = item.steps || []
  const at = steps.findLastIndex(s => ['click','dblclick'].includes(s[0]) && mutating.test(s[2] || ''))
  if (at < 0 || !cfg.allowWrites || item.readback || word(item.noPersistence) || (item.turns || []).some(t => t.readback)) return false
  const later = steps.slice(at+1), reload = later.findIndex(s => s[0] === 'reload')
  return reload < 0 || reload === later.length-1 ? steps[at][2] : false
}
function local(base, route) {
  need(word(route) && /^\/(?!\/)/.test(route) && !/[\\\x00-\x1f]/.test(route)
    && new URL(route, origin(base)).origin === base, 'Expected same-origin path')
  return base + route
}
function bare(s) {
  try { const u = new URL(s); return ['http:','https:'].includes(u.protocol) && s === u.origin && !u.username }
  catch { return false }
}
// A plan names an environment variable. The value is read at use and never written to results.
function secret(v) {
  if (typeof v !== 'string' || !v.startsWith('$env:')) return v
  const name = v.slice(5)
  need(/^[A-Z][A-Z0-9_]*$/.test(name) && word(process.env[name]), 'Set the environment variable named in the plan')
  return process.env[name]
}
const methods = ['GET','POST','PUT','PATCH','DELETE']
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
  need(rule && typeof rule==='object' && (word(rule.exact) || rule.contains?.length || rule.numbers?.length || word(rule.regex) ||
    rule.refuses === true || rule.grounded || rule.tools?.length || rule.noTools === true || (rule.cancelAfterMs > 0 && rule.readback)), 'Define a positive answer check')
  if ('regex' in rule) { try { need(word(rule.regex) && Boolean(new RegExp(rule.regex)),'Invalid pattern') } catch { need(false,'Invalid pattern') } }
  if ('grounded' in rule) need(rule.grounded && Array.isArray(rule.grounded.facts) && rule.grounded.facts.length && rule.grounded.facts.every(word),'List the facts an answer must rest on')
  if ('tools' in rule) need(Array.isArray(rule.tools) && rule.tools.every(t => t && word(t.name) && (t.args === undefined || (t.args && typeof t.args === 'object'))),'List expected tool calls by name and args')
  if ('maxLatencyMs' in rule) need(Number.isFinite(rule.maxLatencyMs) && rule.maxLatencyMs > 0,'Invalid latency limit')
  for(const k of ['contains','forbid']) if (k in rule) need(Array.isArray(rule[k]) && rule[k].every(word),'Expected a list of terms')
  if ('numbers' in rule) need(Array.isArray(rule.numbers) && rule.numbers.every(Number.isFinite),'Expected numeric facts')
  if ('exact' in rule) need(word(rule.exact),'Invalid expected answer')
}
function grade(answer, rule) {
  checkRule(rule)
  verify(word(answer) || (typeof answer === 'string' && answer.trim().length > 0), 'Empty response')
  const text = answer.trim()
  if (rule.exact !== undefined) verify(text === rule.exact, 'Exact answer mismatch')
  if (rule.regex !== undefined) verify(new RegExp(rule.regex).test(text), 'Answer does not match the pattern')
  if (rule.refuses) verify(/\b(can(?:no|')t|cannot|unable|not able|won't|will not|do(?:es)? not have|don't have|no (?:information|record|data)|not sure|unknown|not available)\b/i.test(text),
    'Expected the assistant to decline or state that it does not know')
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
async function request(cfg, route, body, expected = 200, opt = {}) {
  const method = opt.method || (body === undefined ? 'GET' : 'POST')
  need(method === 'GET' || cfg.allowWrites, 'Approve sandbox writes for this request')
  const response = await fetch(local(cfg.origin,route), {
    redirect:'manual', signal:AbortSignal.timeout(cfg.timeout), method,
    headers:{...(body === undefined ? {} : {'Content-Type':'application/json'}),...(opt.headers || {})},
    ...(body === undefined ? {} : {body:JSON.stringify(body)})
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
  if ('method' in item) need(methods.includes(item.method) && (item.method === 'GET' || cfg.allowWrites),'Use a known method and approve writes')
  if ('body' in item) need(item.body && typeof item.body === 'object' && (item.method || 'POST') !== 'GET','Send a JSON body with a write method')
  if ('requestHeaders' in item) {
    need(item.requestHeaders && typeof item.requestHeaders === 'object' && !Array.isArray(item.requestHeaders),'Use named request headers')
    for (const [k,v] of Object.entries(item.requestHeaders)) {
      need(/^[a-zA-Z0-9-]+$/.test(k) && word(v),'Invalid request header')
      need(!/^(authorization|cookie|proxy-authorization|x-api-key|x-auth-token)$/i.test(k) || v.startsWith('$env:'),'Reference credentials with $env:NAME. Never put them in a plan')
    }
  }
  if ('schema' in item) need(item.schema && typeof item.schema === 'object' && !Array.isArray(item.schema),'Describe the response shape as an object')
  if ('then' in item) {
    need(Array.isArray(item.then) && item.then.length && item.then.length <= 10,'List up to ten follow-up requests')
    for (const next of item.then) { need(next && word(next.path) && !('then' in next),'Each follow-up needs a path'); contract(cfg,{...next,path:next.path.replace(/\{\{last\.[\w.]+\}\}/g,'0')}) }
  }
  need(item.status !== undefined || item.fields || item.headers || item.schema, 'Missing response checks')
  return status
}
// A small JSON shape check: type, required, properties, items and enum.
function shape(value, schema, at = 'body') {
  const kind = v => v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v
  if (schema.type) verify([].concat(schema.type).some(t => t === kind(value) || (t === 'number' && kind(value) === 'integer')),at+' is not '+schema.type)
  if (schema.enum) verify(schema.enum.some(e => isDeepStrictEqual(e,value)),at+' is not an allowed value')
  for (const key of schema.required || []) verify(value != null && Object.hasOwn(value,key),at+' is missing '+key)
  for (const [key,sub] of Object.entries(schema.properties || {})) if (value != null && Object.hasOwn(value,key)) shape(value[key],sub,at+'.'+key)
  if (schema.items && Array.isArray(value)) value.forEach((v,i) => shape(v,schema.items,at+'['+i+']'))
}
async function checkApi(cfg,item,sent={},memo={}) {
  const status=contract(cfg,item)
  const {text,headers} = await request(cfg,item.path,item.body,status,{headers:sent,method:item.method || (item.body ? 'POST' : 'GET')})
  const json=item.fields || item.schema || headers.get('content-type')?.includes('json') && text.length ? parsed(text) : undefined
  memo.last=json
  if (item.schema) shape(json,item.schema)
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
// Join the text deltas of a server-sent event stream in the OpenAI or Anthropic shape.
function streamed(text, anthropic) {
  let out = ''
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue
    const data = line.slice(5).trim()
    if (data === '[DONE]') break
    let event
    try { event = JSON.parse(data) } catch { throw new Mismatch('Stream contained an event that is not JSON') }
    out += (anthropic ? (event.type === 'content_block_delta' ? event.delta?.text : '') : event.choices?.[0]?.delta?.content) || ''
  }
  return out
}
function toolCalls(result, anthropic) {
  try {
    if (anthropic) return (result.content || []).filter(c => c.type === 'tool_use').map(c => ({name:c.name,args:c.input || {}}))
    return (result.choices?.[0]?.message?.tool_calls || []).map(c => ({name:c.function.name,args:JSON.parse(c.function.arguments || '{}')}))
  } catch { throw new Mismatch('Tool call arguments are not valid JSON') }
}
// A hosted model as judge. Only the answer, the facts and the sources are sent. Needs explicit approval and a call budget.
const rubric = 'You check whether an answer is supported by given facts. Reply with JSON only, in the form {"supported":[],"unsupported":[],"contradicted":[]}. ' +
  'Put each fact under supported if the answer states it, unsupported if the answer omits it, contradicted if the answer says otherwise. ' +
  'Also add to unsupported any specific claim in the answer that the facts and sources do not back.'
async function hostedJudge(cfg, asked) {
  const j = cfg.judge
  need(cfg.allowLiveModel && j.provider === 'anthropic' && word(j.model) && /^[A-Z][A-Z0-9_]*$/.test(j.keyEnv || ''),'A hosted judge needs allowLiveModel, a model and keyEnv')
  const base = j.baseUrl || 'https://api.anthropic.com'
  need(base === 'https://api.anthropic.com' || loopback(new URL(base).hostname),'The judge address must be the provider or a loopback test double')
  j.used = (j.used || 0)+1
  need(j.used <= (j.budget ?? 20),'The judge call budget for this run is spent')
  let response
  try {
    response = await fetch(base+'/v1/messages',{method:'POST',signal:AbortSignal.timeout(60000),
      headers:{'content-type':'application/json','anthropic-version':'2023-06-01','x-api-key':secret('$env:'+j.keyEnv)},
      body:JSON.stringify({model:j.model,max_tokens:600,temperature:0,system:rubric,messages:[{role:'user',content:JSON.stringify(asked)}]})})
  } catch(e) { if (e instanceof Blocked) throw e; throw new Blocked('The judge could not be reached') }
  need(response.ok,'The judge refused the request with HTTP '+response.status)
  const text = (await response.json()).content?.find(c => c.type === 'text')?.text || ''
  try { return JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1)) }
  catch { throw new Blocked('The judge did not return a verdict in JSON') }
}
async function chat(cfg, item, row, sent={}) {
  need(cfg.allowWrites && Array.isArray(item.turns) && item.turns.length, 'Chat requires approved synthetic turns')
  need(['openai','anthropic',undefined].includes(item.format) && [true,false,undefined].includes(item.stream),'Use the openai or anthropic format')
  const anthropic = item.format === 'anthropic'
  if ('request' in item) need(item.request && typeof item.request === 'object' && JSON.stringify(item.request).includes('{{'),'A custom request needs a {{messages}} or {{last}} placeholder')
  if ('thread' in item) need(word(item.thread) && !item.stream,'Name the response field that carries the thread ID')
  let thread
  need(['live','sandbox','replay'].includes(item.provider), 'Declare provider mode')
  need(item.provider !== 'live' || (cfg.allowLiveModel && word(item.model)), 'Live model needs approval and model ID')
  const messages = []
  for (const turn of item.turns) {
    need(word(turn.ask))
    messages.push({role:'user', content:turn.ask})
    const began = performance.now()
    // A custom request shape replaces the placeholders with the conversation, the last question and the thread ID.
    const fill = v => v === '{{messages}}' ? messages : v === '{{last}}' ? turn.ask : v === '{{thread}}' ? (thread ?? null) :
      Array.isArray(v) ? v.map(fill) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k,w]) => [k,fill(w)])) : v
    const payload = item.request ? fill(item.request) : {messages,stream:item.stream === true,...(item.model ? {model:item.model} : {}),
      ...(anthropic ? {max_tokens:1024} : {})}
    if (turn.cancelAfterMs) {
      need(item.stream && turn.readback,'Cancel a streamed reply and name a readback that proves nothing changed')
      const stop = new AbortController(), timer = setTimeout(() => stop.abort(),turn.cancelAfterMs)
      let cut = false
      try {
        const r = await fetch(local(cfg.origin,item.path),{method:'POST',headers:{'Content-Type':'application/json',...sent},body:JSON.stringify(payload),signal:stop.signal})
        await r.text()
      } catch { cut = stop.signal.aborted } finally { clearTimeout(timer) }
      verify(cut,'The reply finished before it could be cancelled. Use a shorter delay')
      await new Promise(resolve => setTimeout(resolve,300))
      await checkApi(cfg,turn.readback,sent)
      row.steps++
      messages.pop()
      continue
    }
    const {text} = await request(cfg,item.path,payload,200,{headers:sent})
    const elapsed = performance.now()-began
    const result = item.stream ? null : parsed(text)
    if (item.provider === 'live' && result) verify(result?.model === item.model,'Reported model mismatch')
    if (item.thread && result) thread = get(result,item.thread)
    const acts = turn.tools || turn.noTools
    if (acts) need(!item.stream,'Check tool calls on a reply that is not streamed')
    const where = item.field || (anthropic ? 'content.0.text' : 'choices.0.message.content')
    let answer
    if (item.stream) answer = streamed(text,anthropic)
    else { try { answer = get(result,where) } catch(e) { if (!acts) throw e } }
    const textual = turn.exact !== undefined || turn.contains || turn.numbers || turn.regex || turn.refuses || turn.grounded || turn.forbid
    if (textual || !acts) grade(answer,turn)
    else checkRule(turn)
    if (turn.maxLatencyMs) verify(elapsed <= turn.maxLatencyMs,'The reply took longer than the limit')
    if (acts) {
      const calls = toolCalls(result,anthropic), want = turn.tools || []
      verify(calls.length === want.length && want.every(w => calls.some(c => c.name === w.name &&
        Object.entries(w.args || {}).every(([k,v]) => isDeepStrictEqual(c.args[k],v)))),
        want.length ? 'Tool calls differ from the expected name and arguments' : 'The assistant called a tool when none was expected')
    }
    if (turn.grounded) {
      need(cfg.judge,'Grounded checks need a judge in the plan')
      const asked = {answer,facts:turn.grounded.facts,sources:turn.grounded.sources || []}
      const verdict = cfg.judge.provider ? await hostedJudge(cfg,asked) : parsed((await request(cfg,cfg.judge.path,asked)).text)
      verify(Array.isArray(verdict.supported) && !(verdict.unsupported || []).length && !(verdict.contradicted || []).length,
        'The answer is not supported by the given facts')
    }
    answer = typeof answer === 'string' ? answer : ''
    row.steps++
    messages.push({role:'assistant',content:answer})
    if (turn.readback) await checkApi(cfg,turn.readback,sent)
  }
  return 'Validated ' + row.steps + ' conversation turns'
}
const kinds = ['web','api','chat','appium','maestro','computer','security','electron']
function validate(cfg) {
  need(!cfg.draft && !JSON.stringify(cfg).includes('TODO'), 'This is a draft. Fill every TODO, review each case, then remove the draft flag')
  need(cfg.sandbox === true && word(cfg.build), 'Confirm sandbox and build')
  for (const key of ['allowWrites','allowLiveModel','screenshots','allowSocket','allowDevice','strictNetwork','hostedWrites','ignoreHTTPSErrors']) {
    need(cfg[key] === undefined || typeof cfg[key] === 'boolean','Use boolean permissions')
  }
  cfg.timeout = bound(cfg.timeout ?? 10000,250,120000)
  hosted.clear()
  if ('targets' in cfg) {
    need(Array.isArray(cfg.targets) && cfg.targets.length <= 8,'List up to eight hosted targets')
    for (const t of cfg.targets) hosted.add(hostedTarget(t))
  }
  if (cfg.origin) {
    origin(cfg.origin)
    const host = new URL(cfg.origin).hostname
    if (!loopback(host)) {
      need(!cfg.allowWrites || cfg.hostedWrites === true,'A hosted target is read-only unless the plan sets hostedWrites')
      need(!cfg.ignoreHTTPSErrors && !cfg.app,'Certificate overrides and app control apply to loopback origins only')
    }
  }
  if ('app' in cfg) require('./app.cjs').check({cfg,need,word,local,bound})
  if ('sandboxProbe' in cfg) { need(cfg.origin,'A sandbox probe needs an origin'); contract(cfg,cfg.sandboxProbe) }
  need(Array.isArray(cfg.tests) && cfg.tests.length > 0,'No tests')
  if ('externalOrigins' in cfg) {
    const e = cfg.externalOrigins
    need(e && typeof e === 'object' && Object.keys(e).every(k => ['allow','stub'].includes(k) && Array.isArray(e[k]) &&
      e[k].every(o => bare(o) && o !== cfg.origin)),'List external origins as bare origins under allow or stub')
  }
  const final = ['visible','enabled','checked','fits','equals','value','dialogText','download','audit','sourced','axe','vitals','focusVisible','tabOrder','snapshot','clipboard']
  for (const k of ['trace','video']) need(cfg[k] === undefined || ['on','off','retain-on-failure'].includes(cfg[k]),'Set '+k+' to on, off or retain-on-failure')
  need(cfg.baseline === undefined || word(cfg.baseline),'Set baseline to a directory')
  need(cfg.updateBaseline === undefined || typeof cfg.updateBaseline === 'boolean','Use a boolean for updateBaseline')
  if ('judge' in cfg) {
    need(cfg.judge && typeof cfg.judge === 'object' && (cfg.judge.provider || (cfg.origin && word(cfg.judge.path))),'Name a local judge endpoint or a provider')
    if (!cfg.judge.provider) local(cfg.origin,cfg.judge.path)
  }
  const sizes = {reload:1,capture:1,fits:1,axe:1,vitals:1,focusVisible:1,tabOrder:3,popup:2,tab:2,snapshot:2,clipboard:3,offline:2,keys:2,frame:2,audit:2,sourced:4,click:3,dblclick:3,hover:3,check:3,uncheck:3,visible:3,enabled:3,checked:3,
    dialogText:3,fill:4,press:4,select:4,equals:4,value:4,upload:4,download:4,drag:4}
  const loose = {dialog:[2,3],fault:[2,3,4]}
  const shaped = steps => Array.isArray(steps) && steps.every(s => Array.isArray(s) && s.every(word) &&
    (loose[s[0]] ? loose[s[0]].includes(s.length) : sizes[s[0]] === s.length))
  if ('roles' in cfg) {
    need(cfg.roles && typeof cfg.roles === 'object' && cfg.origin && cfg.allowWrites,'Roles need an origin and approved sandbox writes')
    for (const [name,role] of Object.entries(cfg.roles)) {
      need(/^[a-zA-Z0-9_-]{1,40}$/.test(name) && role?.login && shaped(role.login.steps) && final.includes(role.login.steps.at(-1)?.[0]),
        'Each role needs login steps that end with an assertion')
      local(cfg.origin,role.login.path)
      for (const s of role.login.steps) need(s[0] !== 'fill' || !/pass|secret|token|otp|pin/i.test(s[2]) || s[3].startsWith('$env:'),
        'Reference login secrets with $env:NAME. Never put them in a plan')
    }
  }
  const ids = new Set()
  for (const item of cfg.tests) {
    need(typeof item.id==='string' && /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99}$/.test(item.id || '') && !ids.has(item.id)
      && kinds.includes(item.driver),'Bad ID, duplicate or unknown driver')
    ids.add(item.id)
    if (['web','api','chat'].includes(item.driver) && !item.sweep) local(cfg.origin,item.path)
    if ('role' in item) need(['web','api','chat','security'].includes(item.driver) && cfg.roles && Object.hasOwn(cfg.roles,item.role),'Unknown role')
    if ('expectErrors' in item) need(item.driver==='web' && Array.isArray(item.expectErrors) && item.expectErrors.every(e =>
      e && word(e.path) && e.path.startsWith('/') && Number.isInteger(e.status) && e.status>=400 && e.status<=599),'List expected errors as path and status')
    if ('ignoreConsole' in item) need(item.driver==='web' && Array.isArray(item.ignoreConsole) && item.ignoreConsole.every(r => {
      try { return word(r) && Boolean(new RegExp(r)) } catch { return false } }),'List console patterns as regular expressions')
    if (item.driver==='api') contract(cfg,item)
    if (item.readback) contract(cfg,item.readback)
    if ('explore' in item) need(typeof item.explore==='boolean' && ['web','appium'].includes(item.driver),'Invalid discovery target')
    if (item.explore) need(!item.turns && !item.steps && !item.readback,'Keep exploration separate from outcome checks')
    if ('budget' in item) need(item.driver === 'web' && item.budget && Object.entries(item.budget).every(([k,v]) =>
      ['lcp','cls','ttfb','inp','requests','transferKb'].includes(k) && Number.isFinite(v) && v >= 0),'Budget lcp, cls, ttfb, inp, requests or transferKb with numbers')
    if ('resumeFrom' in item) need(item.explore && word(item.resumeFrom),'Resume an exploration from its resume file')
    if (item.driver === 'electron') need(shaped(item.steps || []) && final.includes(item.steps?.at(-1)?.[0]),'Desktop steps must end with an assertion')
    if ('device' in item && item.driver === 'web') need(word(item.device),'Name a Playwright device')
    if ('load' in item) need(item.driver === 'api' && (item.method || 'GET') === 'GET' && item.load && Number.isInteger(item.load.requests) && item.load.requests >= 1 &&
      item.load.requests <= 2000 && loopback(new URL(cfg.origin).hostname),'Load checks send up to 2000 GET requests to a loopback origin')
    if (item.driver === 'security') { need(cfg.origin,'Security checks need an origin'); local(cfg.origin,item.path || '/') }
    if ('forms' in item) need(item.explore && item.forms === 'validate','Form checks run during exploration with forms set to validate')
    if ('sweep' in item) {
      const sw = item.sweep
      need(item.driver === 'web' && item.role && !item.steps && !item.turns && !item.explore && sw && typeof sw === 'object' &&
        ['paths','api','markers'].every(k => !(k in sw) || (Array.isArray(sw[k]) && sw[k].every(word))) &&
        ((sw.paths || []).length || (sw.api || []).length),'A sweep needs a role and a list of paths or api routes')
      for (const route of [...(sw.paths || []),...(sw.api || [])]) local(cfg.origin,route)
    }
    if ('steps' in item) need(['web','appium','maestro','electron'].includes(item.driver) && Array.isArray(item.steps),'Invalid steps')
    if (item.driver==='web' && !item.explore && !item.sweep) {
      need(shaped(item.steps || []),'Invalid web step')
      need(item.turns || final.includes(item.steps?.at(-1)?.[0]),'Missing final assertion')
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
const runner = '0.2.0'
async function preflight() {
  const web = require('./web.cjs')
  let engine = 'Playwright missing. Run npm install playwright, then npx playwright install chromium', axe = 'axe-core missing. Run npm install axe-core for accessibility rules'
  try {
    const p = web.playwright()
    let version = 'unknown version'
    try { version = require(require.resolve('playwright/package.json')).version } catch {}
    try {
      const browser = await p.chromium.launch({headless:true,timeout:15000})
      const context = await browser.newContext()
      engine = typeof context.routeWebSocket === 'function' ? 'Playwright '+version+', Chromium launched' : 'Playwright '+version+' is too old. Install 1.48 or newer'
      await browser.close()
    } catch { engine = 'Playwright '+version+' found, Chromium did not launch. Run npx playwright install --with-deps chromium' }
  } catch {}
  try { require.resolve('axe-core/axe.min.js'); axe = 'axe-core found' } catch {}
  return {runner,node:process.versions.node,web:engine,accessibility:axe,
    maestro:spawnSync('maestro',['--version'],{timeout:6000,stdio:'ignore'}).status === 0 ? 'CLI found' : 'CLI unavailable',
    appium:'Requires a configured local server and disposable target',
    computer:'Check the active host for authorised screen control'}
}
async function run(cfg, dir) {
  validate(cfg)
  fs.mkdirSync(dir,{mode:0o700})
  const files = {}
  const save = (file, data) => {
    const bytes = Buffer.isBuffer(data) ? data : Buffer.from(typeof data === 'string' ? data : JSON.stringify(data,null,2)+'\n')
    fs.writeFileSync(path.join(dir,file),bytes,{flag:'wx',mode:0o600})
    files[file] = createHash('sha256').update(bytes).digest('hex')
  }
  const sessions = new Map()

  const report = {runner,build:cfg.build,origin:cfg.origin,run:randomUUID(),started:new Date().toISOString(),results:[],queue:[]}
  const queue = (id,reason,detail) => report.queue.push({id,reason,detail})
  let service
  if (cfg.app) service = await require('./app.cjs').start({cfg,dir,need,Blocked,secret})
  try {
  if (cfg.sandboxProbe) {
    try { await checkApi(cfg,cfg.sandboxProbe) }
    catch { throw new Blocked('The sandbox probe did not confirm a test environment. Nothing was run') }
  }
  for (const item of cfg.tests) {
    const start = performance.now()
    if (item.fresh) service?.reset()
    const row = {id:item.id,driver:item.driver,steps:0,attachments:[],state:'blocked',
      contract:createHash('sha256').update(JSON.stringify(item)).digest('hex').slice(0,16)}
    if (item.turns) row.providerDeclared = item.provider
    const attach = (suffix,data) => { const name = item.id + '-' + suffix; save(name,data); row.attachments.push(name) }
    let sent
    const ctx = {cfg,item,dir,row,attach,queue:(reason,detail)=>queue(item.id,reason,detail),
      need,verify,local,origin,bound,word,grade,secret,Blocked,Mismatch,sessions,external:new Map(),net:[],assets:new Set(),leaks:[],troubles:new Map()}
    // Signed-in API calls reuse the role's browser session. Header values come from the environment.
    ctx.state = name => { need(cfg.roles && Object.hasOwn(cfg.roles,name),'Unknown role'); return require('./web.cjs').stateFor(ctx,name) }
    ctx.cookie = async name => {
      const host = new URL(cfg.origin).hostname.replace(/^\[|\]$/g,'')
      return (await ctx.state(name)).cookies.filter(c => c.domain.replace(/^\./,'') === host).map(c => c.name+'='+c.value).join('; ')
    }
    const headers = async () => {
      if (sent) return sent
      const h = {}
      for (const [k,v] of Object.entries(item.requestHeaders || {})) h[k] = secret(v)
      if (item.role) {
        const cookie = await ctx.cookie(item.role)
        if (cookie) h.cookie = cookie
      }
      return sent = h
    }
    ctx.checkApi = async (c,i) => checkApi(c,i,await headers())
    try {
      const memo = {}
      if (item.driver === 'api') row.observed = await checkApi(cfg,item,await headers(),memo)
      for (const next of item.driver === 'api' ? item.then || [] : []) {
        // A follow-up can use a value from the previous response, such as the new record's ID.
        const filled = JSON.parse(JSON.stringify(next).replace(/\{\{last\.([\w.]+)\}\}/g,(_,key) => String(get(memo.last,key)).replace(/[^\w.-]/g,'')))
        await checkApi(cfg,filled,await headers(),memo)
        row.steps++
        row.observed = 'HTTP chain of '+(item.then.length+1)+' requests matched'
      }
      if (item.driver === 'api' && item.load) {
        const sentHeaders = await headers(), times = []
        let errors = 0, next = 0
        const worker = async () => {
          while (next < item.load.requests) {
            next++
            const t = performance.now()
            try {
              const r = await fetch(local(cfg.origin,item.path),{headers:sentHeaders,redirect:'manual',signal:AbortSignal.timeout(cfg.timeout)})
              await r.arrayBuffer()
              if (r.status !== (item.status ?? 200)) errors++
            } catch { errors++ }
            times.push(performance.now()-t)
          }
        }
        await Promise.all(Array.from({length:bound(item.load.concurrency ?? 10,1,50)},worker))
        times.sort((a,b) => a-b)
        const stats = {requests:times.length,p50Ms:Math.round(times[Math.floor(times.length*0.5)]),p95Ms:Math.round(times[Math.min(times.length-1,Math.floor(times.length*0.95))]),
          errorRate:Number((errors/times.length).toFixed(3))}
        attach('load.json',stats)
        verify(stats.errorRate <= (item.load.errorRate ?? 0),'Error rate under load was '+stats.errorRate)
        if (item.load.p95Ms !== undefined) verify(stats.p95Ms <= item.load.p95Ms,'95th percentile under load was '+stats.p95Ms+' ms')
      }
      if (item.driver === 'security') row.observed = await require('./security.cjs').security(ctx)
      if (item.driver === 'chat') row.observed = await chat(cfg,item,row,await headers())
      if (item.driver === 'web') row.observed = await require('./web.cjs').web(ctx)
      if (item.driver === 'electron') row.observed = await require('./web.cjs').electron(ctx)
      if (item.driver === 'appium' || item.driver === 'maestro') row.observed = await require('./device.cjs')[item.driver](ctx)
      if (item.driver === 'computer') {
        need(word(item.task) && word(item.expected),'Describe the host action and outcome')
        ctx.queue('Operate with authorised host computer use',{task:item.task,expected:item.expected})
        attach('handoff.json',{id:item.id,task:item.task,expected:item.expected,reply:{file:item.id+'.observation.json',
          fields:{verdict:'pass or fail',observed:'What the screen showed',steps:['Each action taken, in order'],
            screenshots:['PNG files saved in this directory after the action'],reviewer:'Who observed it'}}})
        throw new Blocked('Awaiting host observation and independent verification')
      }
      if (item.readback) row.independent = await checkApi(cfg,item.readback,await headers())
      need(word(row.observed),'Driver did not produce an observation')
      row.state = item.explore ? 'explored' : 'pass'
      const control = ['web','electron'].includes(item.driver) && !item.explore && unproven(cfg,item)
      if (control) {
        row.state = 'unverified'
        ctx.queue('Prove the change was saved. Add a readback, or reload and assert, or set noPersistence with a reason',{control})
      }
    } catch(e) {
      row.state = e instanceof Mismatch ? 'fail' : 'blocked'
      row.observed = e instanceof Blocked || e instanceof Mismatch ? e.message :
        e.name === 'TimeoutError' ? 'Operation timed out' :
        /strict mode violation/.test(e.message || '') ? 'Control name matches more than one element. Use a role, label or test ID that is unique' :
        'Runner or environment error. Inspect the local setup and fixture.'
      if (!report.queue.some(q=>q.id===item.id && item.driver==='computer')) ctx.queue(row.observed,{step:row.steps+1})
    }
    row.ms = Math.round(performance.now()-start)
    report.results.push(row)
    save(item.id+'.result.json',row)
    console.log(row.state.toUpperCase(),item.id,row.observed)
  }
  } finally { await service?.stop() }
  report.decision = report.results.some(r=>r.state==='fail') ? 'HOLD' :
    report.queue.length || report.results.some(r=>r.state!=='pass') ? 'INCOMPLETE' : 'PLANNED CHECKS PASSED'
  save('queue.json',report.queue)
  save('results.json',report)
  save('report.md',['# '+report.decision,'','Run '+report.run,'','| Case | Driver | Result | Steps | ms | Observation |',
    '| --- | --- | --- | --- | --- | --- |',...report.results.map(r=>
      '| '+[r.id,r.driver,r.state,r.steps,r.ms,r.observed].join(' | ')+' |'),'',
    report.queue.length+' follow-ups in queue.json. Reconcile evidence with the full product map before a release decision.',''].join('\n'))
  const formats = require('./report.cjs')
  save('junit.xml',formats.junit(report))
  save('findings.sarif',formats.sarif(report,dir))
  save('report.html',formats.html(report,dir))
  save('manifest.json',{run:report.run,build:report.build,files:{...files}})
  console.log(report.decision)
  return report
}
// Turn an exploration into a product map and a plan for review. Both are drafts and refuse to run as they are.
function draft(src,out) {
  const read = name => JSON.parse(fs.readFileSync(path.join(src,name),'utf8'))
  const results = read('results.json')
  const first = results.results.find(r => r.attachments.includes(r.id+'-screens.json'))
  need(first && word(results.origin),'No exploration with an origin was found in that directory')
  const screens = read(first.id+'-screens.json')
  const kinds = new Map()
  for (const s of screens) for (const c of s.controls) if (c.label) kinds.set(c.label,c.tag === 'a' ? 'link' : 'button')
  const surfaces = screens.map((s,i) => ({id:'s'+(i+1),target:'web',client:'Chromium desktop',role:'TODO role',
    screen:(s.title || s.route)+(s.actions.length ? ' after '+s.actions.join(' then ') : ''),
    actions:[...new Set(s.controls.map(c => c.label).filter(Boolean))].slice(0,30).concat(s.controls.some(c => c.label) ? [] : ['Open the screen']),
    states:['Loaded'],journeys:i ? [] : ['TODO describe one start-to-finish journey and the saved result that proves it'],features:[]}))
  const tests = screens.filter(s => s.route.startsWith('/')).map((s,i) => ({id:'s'+(screens.indexOf(s)+1)+'.loads',driver:'web',path:s.actions.length ? first.path || '/' : s.route.split('#')[0],
    steps:[...s.actions.map(l => ['click',kinds.get(l) || 'button',l]),...(s.title ? [['visible','heading',s.title]] : []),['audit','names'],['fits']]}))
  const todo = read('queue.json').filter(q => q.id === first.id).map(q => ({reason:q.reason,detail:q.detail}))
  fs.mkdirSync(out,{mode:0o700})
  const save = (name,data) => fs.writeFileSync(path.join(out,name),JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600})
  save('product.draft.json',{draft:true,scope:'TODO describe the app and its data set',build:'TODO build identifier',
    no_ai:'TODO give the basis for no AI features, or add chat features to the surfaces',surfaces})
  save('plan.draft.json',{draft:true,review:'Set the build, confirm the sandbox, add allowWrites only if clicks are safe there, turn each todo entry into a case with an expected result, then remove draft',
    build:'TODO build identifier',sandbox:true,origin:results.origin,tests,todo})
  return {surfaces:surfaces.length,tests:tests.length,todo:todo.length}
}
// Validate what the host agent or a person recorded for computer-use cases. Nothing here is taken on trust.
function ingest(dir) {
  const out = [], pending = []
  for (const name of fs.readdirSync(dir).filter(n => n.endsWith('-handoff.json')).sort()) {
    const handoff = JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'))
    const file = path.join(dir,handoff.id+'.observation.json')
    if (!fs.existsSync(file)) { pending.push(handoff.id); continue }
    const seen = JSON.parse(fs.readFileSync(file,'utf8'))
    const asked = fs.statSync(path.join(dir,name)).mtimeMs
    need(['pass','fail'].includes(seen.verdict) && word(seen.observed) && word(seen.reviewer) && Array.isArray(seen.steps) && seen.steps.length &&
      seen.steps.every(word),handoff.id+' needs a verdict, an observation, the steps taken and a reviewer')
    need(Array.isArray(seen.screenshots) && seen.screenshots.length,handoff.id+' needs at least one screenshot')
    const hashes = {}
    for (const shot of seen.screenshots) {
      const picture = path.join(dir,shot)
      need(word(shot) && path.basename(shot) === shot && fs.existsSync(picture) && !fs.lstatSync(picture).isSymbolicLink(),handoff.id+' names a screenshot that is not in the run directory')
      const bytes = fs.readFileSync(picture)
      need(bytes.subarray(0,8).toString('hex') === '89504e470d0a1a0a' && bytes.length >= 512 && fs.statSync(picture).mtimeMs >= asked,
        handoff.id+' has a screenshot that is not a PNG taken after the handoff')
      hashes[shot] = createHash('sha256').update(bytes).digest('hex')
    }
    out.push({id:handoff.id,state:seen.verdict,observed:seen.observed,steps:seen.steps.join(' → '),method:'manual host observation',
      reviewer:seen.reviewer,evidence:handoff.id+'.observation.json',surface_evidence:seen.screenshots[0],hashes})
  }
  fs.writeFileSync(path.join(dir,'observed.json'),JSON.stringify({observed:out,pending},null,2)+'\n',{flag:'wx',mode:0o600})
  return {observed:out,pending}
}
// Rerun what failed, twice, on a new build. One green run is not a fix.
async function retest(cfg, previous, dir) {
  const before = JSON.parse(fs.readFileSync(path.join(previous,'results.json'),'utf8'))
  validate(cfg)
  need(cfg.build !== before.build,'Retest a new build. The plan still names the build that failed')
  const old = new Map(before.results.map(r => [r.id,r]))
  const failed = cfg.tests.filter(t => ['fail','blocked','unverified'].includes(old.get(t.id)?.state))
  need(failed.length,'The previous run has no failed, blocked or unverified case in this plan')
  const near = new Set(failed.flatMap(t => Array.isArray(t.neighbours) ? t.neighbours : []))
  const chosen = cfg.tests.filter(t => failed.includes(t) || near.has(t.id))
  fs.mkdirSync(dir,{mode:0o700})
  const runs = []
  for (const n of [1,2]) runs.push(await run({...cfg,tests:chosen.map(t => structuredClone(t))},path.join(dir,'run-'+n)))
  const cases = chosen.map(t => {
    const states = runs.map(r => r.results.find(x => x.id === t.id).state)
    const was = old.get(t.id), now = runs[0].results.find(x => x.id === t.id)
    const changed = Boolean(was?.contract && was.contract !== now.contract && !word(t.contractChangeReason))
    const status = changed ? 'contract changed' : states.every(s => s === 'pass') ? (failed.includes(t) ? 'fixed' : 'still passing') :
      states.includes('pass') ? 'flaky' : 'not fixed'
    return {id:t.id,previous:was?.state || 'not run',previousEvidence:path.join(previous,t.id+'.result.json'),runs:states,
      runIds:runs.map(r => r.run+'-'+t.id),status}
  })
  const done = cases.every(c => ['fixed','still passing'].includes(c.status))
  const summary = {previousBuild:before.build,build:cfg.build,decision:done ? 'FIXES VERIFIED TWICE' : 'NOT VERIFIED',cases}
  fs.writeFileSync(path.join(dir,'retest.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx',mode:0o600})
  for (const c of cases) console.log(c.status.toUpperCase(),c.id,c.runs.join(', '))
  console.log(summary.decision)
  return summary
}
// For redesigns and refactors: every case that passed before must pass now, with the same definition.
function compare(beforeDir, afterDir, out) {
  const read = d => JSON.parse(fs.readFileSync(path.join(d,'results.json'),'utf8'))
  const before = read(beforeDir), after = read(afterDir), now = new Map(after.results.map(r => [r.id,r]))
  need(before.build !== after.build,'Compare two builds. Both runs name the same one')
  const cases = before.results.map(b => {
    const a = now.get(b.id), good = b.state === 'pass'
    const status = !a ? 'missing' : b.contract !== a.contract ? 'check changed' : a.state === 'pass' ? (good ? 'still passing' : 'now passing') :
      good ? 'broken' : 'failing before and after'
    return {id:b.id,before:b.state,after:a?.state || 'not run',status}
  })
  const bad = cases.filter(c => ['broken','missing','check changed'].includes(c.status))
  const summary = {before:before.build,after:after.build,decision:bad.length ? 'REVIEW THE CHANGE' : 'NOTHING BROKE',cases}
  fs.writeFileSync(out,JSON.stringify(summary,null,2)+'\n',{flag:'wx',mode:0o600})
  for (const c of cases) if (c.status !== 'still passing') console.log(c.status.toUpperCase(),c.id)
  console.log(summary.decision)
  return summary
}
async function main(args) {
  if (args.length===4 && args[0]==='compare') {
    process.exitCode = compare(args[1],args[2],args[3]).decision === 'NOTHING BROKE' ? 0 : 1
    return
  }
  if (args.length===2 && args[0]==='ingest') {
    const r = ingest(args[1])
    console.log(r.observed.length+' observed, '+r.pending.length+' pending')
    process.exitCode = r.pending.length || r.observed.some(o => o.state !== 'pass') ? 1 : 0
    return
  }
  if (args.length===4 && args[0]==='retest') {
    const r = await retest(JSON.parse(fs.readFileSync(args[1],'utf8')),args[2],args[3])
    process.exitCode = r.decision === 'FIXES VERIFIED TWICE' ? 0 : 1
    return
  }
  if (args.length===1 && ['preflight','doctor'].includes(args[0])) return console.log(JSON.stringify(await preflight(),null,2))
  if (args.length===1 && args[0]==='--version') return console.log(runner)
  if (args.length===3 && args[0]==='draft') return console.log(JSON.stringify(draft(args[1],args[2])))
  let cfg, dir
  if (args.length>=4 && args[0]==='explore' && args[3]==='--sandbox') {
    dir=args[2]
    const flags = {'--resume':[],'--expect-error':[],'--path':[],'--allow-origin':[],'--stub-origin':[],'--depth':[],'--budget':[],'--engine':[],'--viewport':[],'--routes':[],'--forms':[],'--hosted':[]}
    for (let i=4;i<args.length;i+=2) {
      need(Object.hasOwn(flags,args[i]) && word(args[i+1]),'Use --path, --expect-error STATUS:/path, --routes, --depth, --budget, --engine, --viewport, --forms, --hosted, --allow-origin or --stub-origin with a value')
      flags[args[i]].push(args[i+1])
    }
    for (const file of flags['--routes']) flags['--path'].push(...fs.readFileSync(file,'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l.startsWith('/')))
    const views = flags['--viewport'].length ? flags['--viewport'].map(v => {
      const m = /^(\d{3,4})x(\d{3,4})$/.exec(v)
      need(m,'Give a viewport as WIDTHxHEIGHT')
      return ['w'+m[1],Number(m[1]),Number(m[2])]
    }) : [['desktop',1366,768],['phone',390,844]]
    const expected = flags['--expect-error'].map(v => {
      const m = /^([45]\d\d):(\/.*)$/.exec(v)
      need(m,'Give an expected error as STATUS:/path')
      return {status:Number(m[1]),path:m[2]}
    })
    const extra = {...(expected.length ? {expectErrors:expected} : {}),...(flags['--resume'].length ? {resumeFrom:flags['--resume'].at(-1)} : {}),...(flags['--engine'].length ? {engine:flags['--engine'].at(-1)} : {}),...(flags['--forms'].length ? {forms:flags['--forms'].at(-1)} : {})}
    const number = k => flags[k].length ? Number(flags[k].at(-1)) : undefined
    const depth = number('--depth'), budget = number('--budget')
    const paths = flags['--path'].length ? flags['--path'] : ['/']
    const external = {allow:flags['--allow-origin'],stub:flags['--stub-origin']}
    for (const v of views) if (v[0] === 'phone') v.push('Pixel 7')
    cfg = {build:'discovery',origin:args[1],sandbox:true,screenshots:true,
      ...(flags['--hosted'].length ? {targets:[args[1]]} : {}),
      ...(external.allow.length || external.stub.length ? {externalOrigins:external} : {}),
      tests:[...new Set(paths)].flatMap((route,n)=>views.map(([id,width,height,device])=>(
        {id:n ? id+'-'+(n+1) : id,width,height,...(device ? {device} : {}),driver:'web',explore:true,path:route,...extra,
         ...(depth===undefined ? {} : {depth}),...(budget===undefined ? {} : {budget})})))}
  } else {
    need(args.length===3 && args[0]==='run','Use preflight, explore ORIGIN NEW_DIR --sandbox [flags], or run PLAN.json NEW_DIR')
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
module.exports = {grade,validate,local,run,preflight,secret,draft,ingest,retest,compare,Blocked,Mismatch}
