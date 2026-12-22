'use strict'
// Starts, seeds, resets and stops the app under test. Refuses settings that look like production.
const {spawn,spawnSync}=require('node:child_process')
const fs=require('node:fs')
const path=require('node:path')
const live=[/sk_live_/,/rk_live_/,/pk_live_/,/\bprod(uction)?\b/i]
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function check(x) {
  const {cfg,need,word,local,bound}=x, app=cfg.app
  need(app && typeof app==='object' && !Array.isArray(app) && cfg.origin,'Describe the app with an origin')
  for (const k of ['start','seed','reset']) if (k in app) need(Array.isArray(app[k]) && app[k].length && app[k].every(word),'Give each command as a list of words')
  for (const k of ['forbiddenEnv','checkEnv']) if (k in app) need(Array.isArray(app[k]) && app[k].every(word),'Use a list for '+k)
  for (const r of app.forbiddenEnv || []) { try { new RegExp(r) } catch { need(false,'Invalid forbiddenEnv pattern') } }
  if ('env' in app) need(app.env && typeof app.env==='object' && Object.entries(app.env).every(([k,v])=>/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && word(v)),'Invalid app environment')
  if ('cwd' in app) need(word(app.cwd),'Invalid working directory')
  local(cfg.origin,app.readyPath || '/')
  bound(app.readyTimeout ?? 60000,1000,300000)
}
function environment(x) {
  const {cfg,need,secret}=x, app=cfg.app, env={}
  for (const [k,v] of Object.entries(app.env || {})) env[k]=secret(v)
  const rules=[...live,...(app.forbiddenEnv || []).map(r=>new RegExp(r))]
  const seen=[...Object.entries(env),...(app.checkEnv || []).map(k=>[k,process.env[k] || ''])]
  for (const [k,v] of seen) need(!rules.some(r=>r.test(v)),'The value of '+k+' looks like production. Use sandbox settings')
  return env
}
async function answers(url) {
  try { return (await fetch(url,{signal:AbortSignal.timeout(2000),redirect:'manual'})).status<500 }
  catch { return false }
}
async function start(x) {
  const {cfg,dir,need,Blocked}=x, app=cfg.app
  const env={...process.env,...environment(x)}
  const cwd=path.resolve(app.cwd || '.')
  const once=(list,label)=>{
    const r=spawnSync(list[0],list.slice(1),{cwd,env,stdio:'ignore',timeout:120000,shell:false})
    need(!r.error && r.status===0,label+' command failed')
  }
  let child
  const gone=()=>!child || child.exitCode!==null || child.signalCode!==null
  const signal=name=>{
    try { process.platform==='win32' ? child.kill(name) : process.kill(-child.pid,name) } catch {}
  }
  const stop=async()=>{
    if (gone()) return
    signal('SIGTERM')
    for (let i=0;i<30 && !gone();i++) await sleep(100)
    if (!gone()) signal('SIGKILL')
  }
  if (app.start) {
    const ready=cfg.origin+(app.readyPath || '/')
    need(!await answers(ready),'Something already answers on the origin. Stop it, or remove app.start to test the running app')
    const log=fs.openSync(path.join(dir,'app.log'),'wx',0o600)
    try {
      child=spawn(app.start[0],app.start.slice(1),{cwd,env,stdio:['ignore',log,log],detached:process.platform!=='win32',shell:false})
    } finally { fs.closeSync(log) }
    let failed=false
    child.once('error',()=>{failed=true})
    const end=Date.now()+(app.readyTimeout ?? 60000)
    let up=false
    while (!up && !failed && !gone() && Date.now()<end) {
      up=await answers(ready)
      if (!up) await sleep(200)
    }
    if (!up) { await stop(); throw new Blocked('The app did not become ready. Read app.log in the run directory') }
  }
  try { if (app.seed) once(app.seed,'Seed') }
  catch(e) { await stop(); throw e }
  return {stop,reset:()=>{ if (app.reset) once(app.reset,'Reset') }}
}
module.exports={start,check,environment}
