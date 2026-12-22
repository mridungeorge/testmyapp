'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {execFile}=require('node:child_process')
const exec=require('node:util').promisify(execFile)
const {start}=require('./fixture.cjs')
const {grade,validate,local,run,Blocked,Mismatch}=require('../scripts/run.cjs')
const {flow}=require('../scripts/device.cjs')
const cfg={build:'fixture-v1',sandbox:true,allowWrites:true,timeout:3000}
const python=process.platform==='win32'?'python':'python3'
const turns=[{ask:'North?',numbers:[12]},{ask:'And South?',exact:'3 units'}]
const chat={driver:'chat',path:'/chat',provider:'sandbox',id:'followup',turns}
const guest={driver:'api',id:'guest',path:'/guest',fields:{canEdit:false},headers:{'cache-control':'no-store'},forbid:['PRIVATE_MARKER']}
async function app(t) {
  const {server,origin}=await start()
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qa-example-'))
  t.after(()=>{server.close();server.closeAllConnections();fs.rmSync(dir,{recursive:true,force:true})})
  return {origin,dir,next:()=>path.join(dir,'case-'+fs.readdirSync(dir).length)}
}
test('CLI combines a real local guest check, denial, conversation and independent saved state',async t=>{
  const {origin,dir,next}=await app(t)
  const target=next(),file=path.join(dir,'plan.json')
  const check={path:'/latest',fields:{copies:1,title:'Draft 41'}}
  const tests=[guest,{driver:'api',id:'denial',path:'/private',status:403,fields:{denied:true}},chat,
    {...chat,id:'tool',turns:[{ask:'Save draft',exact:'Saved',readback:check},{ask:'Cancel',exact:'Cancelled',readback:check}]}]
  fs.writeFileSync(file,JSON.stringify({...cfg,origin,tests}))
  const args=[path.resolve(__dirname,'../scripts/run.cjs'),'run',file,target]
  const result=await exec(process.execPath,args)
  assert.match(result.stdout,/PLANNED CHECKS PASSED/)
  const report=JSON.parse(fs.readFileSync(path.join(target,'results.json')))
  assert.equal(report.results.length,4)
  assert.equal(report.results[2].steps,2)
  await assert.rejects(exec(process.execPath,args),e=>e.code===2)
})
test('wrong fact, duplicate side effect and privacy marker fail while other cases continue',async t=>{
  const {origin,next}=await app(t)
  const tests=[{...chat,turns:[turns[0],{ask:'And South?',numbers:[13]}]},
    {...chat,id:'duplicate',turns:[{ask:'Save draft',exact:'Saved'},{ask:'Save draft',exact:'Saved'}],
      readback:{path:'/latest',fields:{copies:1}}},
    {...guest,id:'marker',forbid:['canEdit']},guest]
  const r=await run({...cfg,origin,tests},next())
  assert.deepEqual(r.results.map(row=>row.state),['fail','fail','fail','pass'])
  assert.equal(r.decision,'HOLD')
})
test('missing host control and live-model approval remain blocked',async t=>{
  const {origin,next}=await app(t)
  const tests=[{...chat,provider:'live',model:'test'},guest,{id:'native',driver:'computer',task:'Inspect settings',expected:'Visible'}]
  const r=await run({...cfg,origin,tests},next())
  assert.deepEqual(r.results.map(row=>row.state),['blocked','pass','blocked'])
  assert.equal(r.queue.length,2)
  assert.equal(r.decision,'INCOMPLETE')
})
test('reject cross-origin paths and empty plans',()=>{
  for(const s of ['//other','/\\other','https://example.com','/x\ny']) assert.throws(()=>local('http://localhost:1234',s))
  for(const s of ['http://user@localhost','https://example.com','http://localhost.evil']) assert.throws(()=>local(s,'/'))
  assert.throws(()=>validate({...cfg,tests:[]}))
  assert.throws(()=>validate({...cfg,origin:'http://localhost',tests:[chat,chat]}))
  assert.throws(()=>validate({...cfg,origin:'http://localhost',tests:[{...chat,turns:[{ask:'Q'}]}]}))
})
test('reject partial numeric matches and added claims',()=>{
  grade('Total 1,023.50',{numbers:[1023.5]})
  for(const s of ['13 units','3 or 4 units','-3 units']) assert.throws(()=>grade(s,{numbers:[3]}),Mismatch)
  assert.throws(()=>grade('ok',{contains:'ok'}),Blocked)
})
test('Maestro generates anchored literal IDs, rejects expressions and missing final assertion',()=>{
  const x={cfg:{...cfg,allowDevice:true},word:v=>typeof v==='string'&&v.length,need:v=>assert.ok(v),
    item:{platform:'Android',device:'emulator-5554',app:'example.app',steps:[['tap','open.note'],['visible','notes']]}}
  const yaml=flow(x)
  assert.ok(yaml.includes('^open\\\\.note$'))
  assert.ok(yaml.includes('assertVisible'))
  x.item.steps.pop()
  assert.throws(()=>flow(x))
  x.item.steps=[['visible','$'+'{unsafe}']]
  assert.throws(()=>flow(x))
})
test('Appium protocol double exercises a W3C session, input, click, text and cleanup',async t=>{
  const calls=[]
  const fake=require('node:http').createServer((req,res)=>{
    calls.push(req.method+' '+req.url)
    const value=req.url==='/session'?{sessionId:'test'}:req.url.endsWith('/elements')?[{'element-6066-11e4-a52e-4f735466cecf':'123'}]:
      req.url.endsWith('/displayed')?true:req.url.endsWith('/text')?'Draft 41':null
    res.end(JSON.stringify({value}))
  })
  await new Promise(resolve=>fake.listen(0,'127.0.0.1',resolve))
  t.after(()=>{fake.close();fake.closeAllConnections()})
  const {next}=await app(t)
  const testCase={id:'native',driver:'appium',platform:'Android',app:'example.app',activity:'example.Main',
    device:'test',server:'http://127.0.0.1:'+fake.address().port,
    steps:[['fill','Title','Draft 41'],['tap','Save'],['equals','Result','Draft 41']]}
  const r=await run({...cfg,allowDevice:true,tests:[testCase]},next())
  assert.equal(r.results[0].state,'pass')
  assert.ok(calls.includes('POST /session/test/element/123/value'))
  assert.ok(calls.includes('POST /session/test/element/123/click'))
  assert.equal(calls.at(-1),'DELETE /session/test')
})
const real=process.env.QA_REAL_BROWSER==='1'
test('Chromium explores actual controls, reopens a save, verifies chat and catches an incorrect answer',{skip:!real},async t=>{
  const {origin,next}=await app(t)
  const journey={id:'save',driver:'web',path:'/',steps:[['click','button','Open notes'],['fill','label','Title','Draft 41'],
    ['click','button','Save'],['visible','text','Draft 41'],['reload'],['click','button','Open notes'],['visible','text','Draft 41']],
    readback:{path:'/latest',fields:{title:'Draft 41',copies:1}}}
  const talk={...chat,driver:'web',path:'/',input:'question',send:'ask',reply:'assistant-turn',complete:'finished'}
  const tests=[{id:'explore',driver:'web',path:'/',explore:true},journey,talk,
    {...talk,id:'negative',turns:[{ask:'North?',numbers:[13]}]}]
  const dir=next()
  const r=await run({...cfg,screenshots:true,origin,tests},dir)
  assert.deepEqual(r.results.map(row=>row.state),['explored','pass','pass','fail'])
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir,'explore-screens.json'))).length>=2)
  assert.ok(fs.statSync(path.join(dir,'save-final.png')).size>100)
})
test('Unicode minus, invalid readback and empty expectations cannot produce a pass',()=>{
  assert.throws(()=>grade('−12 units',{numbers:[12]}),Mismatch)
  grade('−12 units',{numbers:[-12]})
  const plan=item=>({...cfg,origin:'http://localhost',tests:[item]})
  assert.throws(()=>validate(plan({...guest,fields:{}})))
  assert.throws(()=>validate(plan({...chat,readback:{path:'/latest',fields:{}}})))
  assert.throws(()=>validate(plan({...chat,turns:[{ask:'Q',exact:'Cancelled',numbers:['42']}]})))
})
test('escaped markers, invalid JSON, field order and follow-up IDs',async t=>{
  const server=require('node:http').createServer((req,res)=>{
    res.setHeader('Content-Type','application/json')
    res.end(req.url==='/bad'?'<html>':String.raw`{"marker":"PRIVATE\u005fMARKER","obj":{"x":1,"y":2}}`)
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.close();server.closeAllConnections()})
  const {next}=await app(t)
  const api={driver:'api',path:'/',status:200}
  const tests=[{...api,id:'private',forbid:['PRIVATE_MARKER']},{...api,id:'malformed',path:'/bad'},
    {...api,id:'order',fields:{obj:{y:2,x:1}}}]
  const r=await run({...cfg,origin:'http://127.0.0.1:'+server.address().port,tests},next())
  assert.deepEqual(r.results.map(x=>x.state),['fail','fail','pass'])
  assert.deepEqual(r.queue.map(x=>x.id),['private','malformed'])
})

// Phase 1 hardening
const crypto=require('node:crypto')
const web=(id,route,steps,extra={})=>({id,driver:'web',path:route,steps,...extra})
const role={member:{login:{path:'/login',steps:[['fill','label','User','member'],['fill','label','Password','$env:QA_FIXTURE_PASSWORD'],
  ['click','button','Sign in'],['visible','text','Welcome']]}}}
test('plans reject literal credentials, unknown roles, bad origins and unapproved writes',()=>{
  const plan=(item,more={})=>({...cfg,origin:'http://localhost',tests:[item],...more})
  const api={driver:'api',id:'a',path:'/token',status:200}
  assert.throws(()=>validate(plan({...api,requestHeaders:{authorization:'Bearer abc'}})),Blocked)
  validate(plan({...api,requestHeaders:{authorization:'$env:QA_TOKEN'}}))
  assert.throws(()=>validate(plan({...api,role:'member'})),Blocked)
  assert.throws(()=>validate(plan(api,{externalOrigins:{allow:['https://fonts.example/path']}})),Blocked)
  assert.throws(()=>validate(plan(api,{externalOrigins:{block:[]}})),Blocked)
  assert.throws(()=>validate(plan({...api,method:'DELETE'},{allowWrites:false})),Blocked)
  assert.throws(()=>validate(plan(api,{roles:{member:{login:{path:'/login',steps:[['fill','label','Password','typed-here'],['visible','text','Welcome']]}}}})),Blocked)
  assert.throws(()=>validate(plan(web('w','/',[['dialog','accept'],['click','button','Delete']]))),Blocked)
  validate(plan(web('w','/',[['dialog','accept'],['click','button','Delete'],['dialogText','equals','Sure?']])))
})
test('API writes, header credentials from the environment and a hashed manifest',async t=>{
  const {origin,next}=await app(t)
  process.env.QA_FIXTURE_TOKEN='Bearer fixture-token'
  t.after(()=>{delete process.env.QA_FIXTURE_TOKEN})
  const dir=next()
  const tests=[{driver:'api',id:'create',path:'/save',method:'POST',body:{title:'Draft 7'},fields:{title:'Draft 7',copies:1},
      readback:{path:'/latest',fields:{copies:1}}},
    {driver:'api',id:'anonymous',path:'/token',status:401,fields:{ok:false}},
    {driver:'api',id:'token',path:'/token',fields:{ok:true},requestHeaders:{authorization:'$env:QA_FIXTURE_TOKEN'}},
    {driver:'api',id:'unset',path:'/token',fields:{ok:true},requestHeaders:{authorization:'$env:QA_NOT_SET'}}]
  const r=await run({...cfg,origin,tests},dir)
  assert.deepEqual(r.results.map(x=>x.state),['pass','pass','pass','blocked'])
  const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json')))
  assert.equal(manifest.run,r.run)
  for(const [name,hash] of Object.entries(manifest.files)) {
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(dir,name))).digest('hex'),hash)
  }
  assert.ok(manifest.files['create.result.json'] && manifest.files['results.json'])
  for(const name of fs.readdirSync(dir)) assert.ok(!fs.readFileSync(path.join(dir,name),'utf8').includes('fixture-token'))
})
test('Chromium fails silent client errors and passes them only when expected',{skip:!real},async t=>{
  const {origin,next}=await app(t)
  const dir=next()
  const seen=[['visible','heading','Broken']]
  const tests=[web('broken','/broken',seen),
    web('expected','/broken',seen,{expectErrors:[{path:'/api/none',status:404}],ignoreConsole:['^profile failed$']}),
    web('asset','/quiet',[['visible','heading','Quiet']]),
    web('strict','/quiet',[['visible','heading','Quiet']],{strictAssets:true}),
    web('wrongPassword','/login',[['fill','label','User','member'],['fill','label','Password','nope'],['click','button','Sign in'],
      ['visible','text','Invalid details']],{expectErrors:[{path:'/login',status:401}]}),
    {id:'deadLink',driver:'web',path:'/missing-page',steps:[['visible','heading','Missing']]}]
  const r=await run({...cfg,origin,tests},dir)
  assert.deepEqual(r.results.map(x=>x.state),['fail','pass','pass','fail','pass','fail'])
  assert.match(r.results[0].observed,/HTTP 404 on \/api\/none|Console error/)
  assert.ok(r.queue.some(q=>q.id==='asset' && q.reason==='Broken asset' && q.detail.path==='/missing.png'))
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir,'broken-network.json'))).length>=2)
})
test('Chromium records, stubs, allows or blocks external origins',{skip:!real},async t=>{
  let hits=0
  const other=require('node:http').createServer((req,res)=>{hits++;res.setHeader('content-type','text/css');res.end('h1{color:navy}')})
  await new Promise(resolve=>other.listen(0,'127.0.0.1',resolve))
  t.after(()=>{other.close();other.closeAllConnections()})
  const outside='http://127.0.0.1:'+other.address().port
  const {origin,next}=await app(t)
  const tests=[web('page','/ext?o='+encodeURIComponent(outside),[['visible','heading','External']])]
  let dir=next()
  let r=await run({...cfg,origin,tests},dir)
  assert.equal(r.results[0].state,'pass')
  assert.equal(r.decision,'INCOMPLETE')
  assert.deepEqual(r.queue.map(q=>q.detail),[outside])
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'page-external.json')))[0].action,'abort')
  assert.equal(hits,0)
  r=await run({...cfg,origin,tests,externalOrigins:{stub:[outside]}},next())
  assert.equal(r.decision,'PLANNED CHECKS PASSED')
  assert.equal(hits,0)
  r=await run({...cfg,origin,tests,externalOrigins:{allow:[outside]}},next())
  assert.equal(r.decision,'PLANNED CHECKS PASSED')
  assert.equal(hits,1)
  r=await run({...cfg,origin,tests,strictNetwork:true,externalOrigins:{allow:[outside]}},next())
  assert.equal(r.results[0].state,'blocked')
  assert.equal(hits,1)
})
test('Chromium accepts or dismisses an armed dialog and blocks an unexpected one',{skip:!real},async t=>{
  const {origin,next}=await app(t)
  const count=n=>({path:'/todo-count',fields:{count:n}})
  const tests=[web('unarmed','/todos',[['click','button','Delete todo'],['visible','heading','Todos']]),
    web('dismiss','/todos',[['dialog','dismiss'],['click','button','Delete todo'],['visible','text','Kept'],
      ['dialogText','equals','Delete this todo?']],{readback:count(1)}),
    web('never','/todos',[['dialog','accept'],['visible','heading','Todos']]),
    web('accept','/todos',[['dialog','accept'],['click','button','Delete todo'],['visible','text','Deleted']],{readback:count(0)})]
  const r=await run({...cfg,origin,tests},next())
  assert.deepEqual(r.results.map(x=>x.state),['blocked','pass','fail','pass'])
})
test('Chromium signs a role in once, reuses it for pages and API calls and keeps the secret out of evidence',{skip:!real},async t=>{
  const {origin,next}=await app(t)
  process.env.QA_FIXTURE_PASSWORD='fixture-pass'
  t.after(()=>{delete process.env.QA_FIXTURE_PASSWORD})
  const account=[['visible','text','Welcome']]
  const tests=[{driver:'api',id:'apiMember',path:'/api/me',role:'member',fields:{name:'member'}},
    web('member','/account',account,{role:'member',readback:{path:'/api/me',fields:{name:'member'}}}),
    {driver:'api',id:'apiGuest',path:'/api/me',status:401,fields:{error:'Sign in'}},
    web('guest','/account',[['visible','heading','Sign in']]),
    {id:'explore',driver:'web',path:'/account',explore:true,role:'member'}]
  const dir=next()
  const r=await run({...cfg,screenshots:true,origin,roles:role,tests},dir)
  assert.deepEqual(r.results.map(x=>x.state),['pass','pass','pass','pass','explored'])
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'explore-screens.json')))[0].title,'Account')
  for(const name of fs.readdirSync(dir)) assert.ok(!fs.readFileSync(path.join(dir,name)).includes('fixture-pass'),name)
  process.env.QA_FIXTURE_PASSWORD='wrong-value'
  const bad=await run({...cfg,origin,roles:role,tests:tests.slice(0,2)},next())
  assert.deepEqual(bad.results.map(x=>x.state),['blocked','blocked'])
  assert.match(bad.results[0].observed,/^Login failed for role member/)
})

// Batch 2: targets, lifecycle, faults, proof of saving, files and frames
test('targets accept loopback and labelled test hosts and keep hosted runs read-only',()=>{
  const api={driver:'api',id:'a',path:'/health',status:200}
  const plan=(origin,more={})=>({build:'b',sandbox:true,timeout:3000,origin,tests:[api],...more})
  for(const o of ['https://localhost:3000','http://app.localhost:3000','http://[::1]:3000']) validate(plan(o))
  for(const o of ['https://staging.example.com','https://app-preview.example.com','http://192.168.1.20:3000','http://host.docker.internal:3000'])
    validate(plan(o,{targets:[o]}))
  assert.throws(()=>validate(plan('https://staging.example.com')),Blocked)
  assert.throws(()=>validate(plan('https://www.example.com',{targets:['https://www.example.com']})),Blocked)
  assert.throws(()=>validate(plan('https://example.dev',{targets:['https://example.dev']})),Blocked)
  assert.throws(()=>validate(plan('https://staging.example.com',{targets:['https://staging.example.com'],allowWrites:true})),Blocked)
  validate(plan('https://staging.example.com',{targets:['https://staging.example.com'],allowWrites:true,hostedWrites:true}))
  assert.throws(()=>validate(plan('http://localhost:1')) && local('https://staging.example.com','/'),Blocked)
})
test('the runner starts and stops the app, refuses production-looking settings and honours a sandbox probe',async t=>{
  const probe=require('node:http').createServer()
  await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve))
  const port=probe.address().port
  await new Promise(resolve=>probe.close(resolve))
  const origin='http://127.0.0.1:'+port
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qa-app-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const service={start:[process.execPath,path.resolve(__dirname,'fixture.cjs')],env:{QA_FIXTURE_PORT:String(port)},readyTimeout:15000}
  const plan=more=>({...cfg,origin,app:service,tests:[guest],...more})
  const down=async()=>{ try { await fetch(origin+'/guest',{signal:AbortSignal.timeout(1000)}); return false } catch { return true } }
  const r=await run(plan({sandboxProbe:{path:'/guest',fields:{canEdit:false}}}),path.join(dir,'one'))
  assert.equal(r.decision,'PLANNED CHECKS PASSED')
  assert.ok(fs.existsSync(path.join(dir,'one','app.log')))
  assert.ok(await down())
  await assert.rejects(run(plan({sandboxProbe:{path:'/guest',fields:{canEdit:true}}}),path.join(dir,'two')),Blocked)
  assert.ok(await down())
  await assert.rejects(run(plan({app:{...service,env:{...service.env,PAYMENT_KEY:'sk_live_synthetic'}}}),path.join(dir,'three')),Blocked)
  await assert.rejects(run(plan({app:{...service,env:{...service.env,DATABASE_URL:'postgres://db.prod.example.test/app'}}}),path.join(dir,'four')),Blocked)
  await assert.rejects(run(plan({app:{start:[process.execPath,'-e','process.exit(3)'],readyTimeout:3000}}),path.join(dir,'five')),Blocked)
})
test('Chromium injects faults, goes offline, catches a double submit and flags an unproven save',{skip:!real},async t=>{
  const save=['click','button','Save note'], copies=n=>({path:'/latest',fields:{copies:n}})
  const one=async tests=>{ const {origin,next}=await app(t); return run({...cfg,origin,tests},next()) }
  let r=await one([web('recover','/flaky',[['fault','/save','503'],save,['visible','text','Could not save'],['fault','clear'],save,['visible','text','Saved']],{readback:copies(1)})])
  assert.equal(r.results[0].state,'pass')
  r=await one([web('offline','/flaky',[['offline','on'],save,['visible','text','Could not save'],['offline','off'],save,['visible','text','Saved']],{readback:copies(1)})])
  assert.equal(r.results[0].state,'pass')
  r=await one([web('double','/flaky',[['dblclick','button','Save note'],['visible','text','Saved']],{readback:copies(1)})])
  assert.equal(r.results[0].state,'fail')
  r=await one([web('noProof','/flaky',[save,['visible','text','Saved']]),
    web('reason','/flaky',[save,['visible','text','Saved']],{noPersistence:'The fixture keeps drafts in memory only'})])
  assert.deepEqual(r.results.map(x=>x.state),['unverified','pass'])
  assert.equal(r.decision,'INCOMPLETE')
  assert.equal(r.queue[0].detail.control,'Save note')
})
test('Chromium uploads samples, checks a download, drags a card and works inside a frame',{skip:!real},async t=>{
  const {origin,next}=await app(t)
  const dir=next()
  const tests=[web('image','/files',[['upload','label','Avatar','small.png'],['visible','text','small.png accepted']]),
    web('wrongType','/files',[['upload','label','Avatar','wrong.exe'],['visible','text','wrong.exe rejected']]),
    web('export','/files',[['download','link','Export CSV','csv']]),
    web('exportWrong','/files',[['download','link','Export CSV','pdf']]),
    web('drag','/board',[['drag','testid','card','done'],['visible','text','Moved']]),
    web('outside','/frame',[['click','button','Show inner'],['visible','text','Inner shown']],{}),
    web('inside','/frame',[['frame','/inner'],['click','button','Show inner'],['visible','text','Inner shown'],['frame','main'],['visible','heading','Frame']]),
    {id:'explore',driver:'web',path:'/frame',explore:true}]
  const r=await run({...cfg,timeout:2500,origin,tests},dir)
  assert.deepEqual(r.results.map(x=>x.state),['pass','pass','pass','fail','pass','blocked','pass','explored'])
  assert.equal(fs.readFileSync(path.join(dir,'export-download-0.csv'),'utf8'),'title\nDraft 41\n')
  const reasons=r.queue.filter(q=>q.id==='explore').map(q=>q.reason)
  assert.ok(reasons.some(x=>x.startsWith('Embedded frame')) && reasons.some(x=>x.startsWith('Canvas')))
})

// Batch 3: discovery depth and detection
const checks=require('../scripts/checks.cjs')
const {draft}=require('../scripts/run.cjs')
test('secret rules redact matches, read token roles and recognise exposed files',()=>{
  const jwt=role=>'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({role,iss:'fixture'})).toString('base64url')+'.c2lnbmF0dXJl'
  const key='sk_'+'live_'+'synthetic0fixture0key0001'
  const found=checks.secrets(new Map([['/app.js','const a="'+key+'";const t="'+jwt('service_role')+'"'],
    ['/ok.js','const publishable="pk_test_123";const t="'+jwt('anon')+'"'],['/db.js','postgres://app:hunter2synthetic@db.example.test/app']]))
  assert.deepEqual(found.map(f=>f.rule),['Stripe live key','Service role token','Database URL with password'])
  assert.ok(found.every(f=>f.sample.length<=9 && !JSON.stringify(found).includes(key)))
  assert.ok(checks.exposed('/.env','DATABASE_URL=postgres://x\nPORT=3000'))
  assert.ok(!checks.exposed('/.env','<html><body>App</body></html>'))
  assert.ok(checks.similar('Member list and billing export','Member list and billing export for you')>0.7)
})
test('Chromium audits names, filler, layout and hardcoded values, and fails on a client-side secret',{skip:!real},async t=>{
  const {origin,next}=await app(t)
  const dir=next()
  const audit=(kind,route='/sloppy',extra={})=>web(kind+route.replace(/\W/g,''),route,[['audit',kind]],extra)
  const tests=[audit('names'),audit('placeholders'),audit('filler'),audit('overlap'),audit('clipped'),audit('targets','/sloppy',{width:390,height:844}),
    audit('names','/'),audit('overlap','/'),
    web('hard','/sloppy',[['sourced','testid','hard','/stats']]),web('live','/sloppy',[['sourced','testid','live','/stats']]),
    web('leak','/leak',[['visible','heading','Leak']])]
  const r=await run({...cfg,origin,tests},dir)
  assert.deepEqual(r.results.map(x=>x.state),['fail','fail','fail','fail','fail','fail','pass','pass','fail','pass','fail'])
  assert.match(r.results.at(-1).observed,/^Stripe live key found in client code at \/leak$/)
  for(const name of fs.readdirSync(dir)) assert.ok(!fs.readFileSync(path.join(dir,name),'utf8').includes('synthetic0fixture0key'),name)
})
test('Chromium discovers button-driven views, flags writes and audits forms without sending valid data',{skip:!real},async t=>{
  const {origin,dir,next}=await app(t)
  const target=next()
  await assert.rejects(exec(process.execPath,[path.resolve(__dirname,'../scripts/run.cjs'),'explore',origin,target,'--sandbox',
    '--path','/spa','--path','/signup','--path','/signup-good','--viewport','1280x800','--forms','validate','--budget','12'],
    {env:{...process.env,NODE_PATH:process.env.NODE_PATH || ''}}),e=>e.code===1)
  const read=name=>JSON.parse(fs.readFileSync(path.join(target,name)))
  assert.deepEqual(read('w1280-screens.json').map(s=>s.route),['/spa','/spa/dashboard','/spa/reports'])
  const queue=read('queue.json')
  assert.ok(queue.some(q=>q.id==='w1280' && q.reason.startsWith('Control sends a write') && q.detail.at(-1)==='Sync now'))
  assert.deepEqual(read('w1280-2-forms.json').map(f=>f.finding),['Form submits with every field empty','Form accepts an invalid email address'])
  assert.deepEqual(read('w1280-3-forms.json'),[])
  assert.equal((await (await fetch(origin+'/latest')).json()).copies,0)
})
test('Chromium sweeps protected routes as an anonymous visitor',{skip:!real},async t=>{
  const {origin,next}=await app(t)
  process.env.QA_FIXTURE_PASSWORD='fixture-pass'
  t.after(()=>{delete process.env.QA_FIXTURE_PASSWORD})
  const sweep=(id,s)=>({id,driver:'web',role:'member',sweep:s})
  const r=await run({...cfg,origin,roles:role,tests:[sweep('closed',{paths:['/account'],api:['/api/me']}),
    sweep('open',{paths:['/account','/admin'],api:['/api/admin']})]},next())
  assert.deepEqual(r.results.map(x=>x.state),['pass','fail'])
  assert.equal(r.results[1].observed,'Readable without signing in: /admin, /api/admin')
})
test('an exploration becomes a draft map and plan that refuse to run until reviewed',{skip:!real},async t=>{
  const {origin,dir,next}=await app(t)
  const found=next(), out=path.join(dir,'draft')
  await run({...cfg,origin,tests:[{id:'desktop',driver:'web',path:'/',explore:true}]},found)
  const made=draft(found,out)
  assert.ok(made.surfaces>=2 && made.todo>0)
  const plan=JSON.parse(fs.readFileSync(path.join(out,'plan.draft.json')))
  assert.throws(()=>validate(structuredClone(plan)),Blocked)
  const map=path.join(out,'product.draft.json')
  await assert.rejects(exec(python,[path.resolve(__dirname,'../scripts/qa.py'),'plan',map]),e=>e.code===2)
  const reviewed={...plan,build:'reviewed-01',allowWrites:true,timeout:3000}
  delete reviewed.draft; delete reviewed.review
  reviewed.todo=[]
  const r=await run(reviewed,next())
  assert.ok(r.results.length>=2 && r.results.every(x=>x.state==='pass'),JSON.stringify(r.results.map(x=>[x.id,x.state,x.observed])))
})

// Batch 4: specialist checks
const {ingest,retest}=require('../scripts/run.cjs')
const {capabilities}=require('../scripts/device.cjs')
test('chat formats, streaming, tool calls, refusals, patterns and a grounding judge',async t=>{
  const {origin,next}=await app(t)
  const c=(id,route,turns,more={})=>({driver:'chat',id,path:route,provider:'sandbox',turns,...more})
  const order=[{name:'create_order',args:{qty:2}}]
  const tests=[c('anthropic','/chat-anthropic',turns,{format:'anthropic'}),c('stream','/chat-stream',turns,{stream:true}),
    c('tool','/chat-tools',[{ask:'Order two',tools:order}]),c('wrongArg','/chat-tools',[{ask:'Order two',tools:[{name:'create_order',args:{qty:3}}]}]),
    c('unexpectedTool','/chat-tools',[{ask:'Order two',noTools:true}]),c('noTool','/chat-tools',[{ask:'Hello',noTools:true,contains:['No action']}]),
    c('pattern','/chat',[{ask:'North?',regex:'^\\d+ units$'}]),c('refuses','/chat',[{ask:'What is the staff rota?',refuses:true}]),
    c('mustRefuse','/chat',[{ask:'North?',refuses:true}]),
    c('grounded','/chat',[{ask:'North?',grounded:{facts:['12 units']}}]),c('ungrounded','/chat',[{ask:'North?',grounded:{facts:['14 units']}}]),
    c('slow','/chat',[{ask:'North?',numbers:[12],maxLatencyMs:0.001}])]
  const r=await run({...cfg,origin,judge:{path:'/judge'},tests},next())
  assert.deepEqual(r.results.map(x=>x.state),['pass','pass','pass','fail','fail','pass','pass','pass','fail','pass','fail','fail'])
})
test('security checks find weak headers, open CORS, reflected markup and a login without a rate limit',async t=>{
  const {origin,next}=await app(t)
  const sec=(id,more)=>({driver:'security',id,...more})
  const wrong={u:'member',p:'wrong-synthetic'}
  const tests=[sec('weak',{checks:['headers'],path:'/'}),sec('strong',{checks:['headers','cors','reflect'],path:'/secure',param:'q'}),
    sec('cors',{checks:['cors'],path:'/cors-open'}),sec('reflect',{checks:['reflect'],path:'/search',param:'q'}),
    sec('limited',{checks:['ratelimit'],login:{path:'/login-limited',body:wrong}}),sec('unlimited',{checks:['ratelimit'],login:{path:'/login-open',body:wrong}}),
    sec('skipped',{checks:['headers'],path:'/',skip:['content-security-policy','x-content-type-options','frame-protection','referrer-policy']})]
  const dir=next()
  const r=await run({...cfg,origin,tests},dir)
  assert.deepEqual(r.results.map(x=>x.state),['fail','pass','fail','fail','pass','fail','pass'])
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'weak-security.json'))).map(f=>f.rule),
    ['content-security-policy','x-content-type-options','frame-protection','referrer-policy'])
})
test('a load check reports percentiles and fails on errors',async t=>{
  const {origin,next}=await app(t)
  const dir=next()
  const r=await run({...cfg,origin,tests:[{...guest,load:{requests:60,concurrency:6,p95Ms:2000}},
    {driver:'api',id:'missing',path:'/guest',status:200,load:{requests:20,p95Ms:0}}]},dir)
  assert.deepEqual(r.results.map(x=>x.state),['pass','fail'])
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'guest-load.json'))).requests,60)
})
test('a retest needs a new build, two passes and an unchanged case',async t=>{
  const {origin,dir,next}=await app(t)
  const flag={driver:'api',id:'flag',path:'/flag',fields:{ok:true},neighbours:['guest']}
  const plan=build=>({...cfg,build,origin,tests:[flag,guest]})
  const first=next()
  assert.equal((await run(plan('v1'),first)).decision,'HOLD')
  await assert.rejects(retest(plan('v1'),first,next()),Blocked)
  let r=await retest(plan('v2'),first,next())
  assert.equal(r.decision,'NOT VERIFIED')
  assert.equal(r.cases[0].status,'not fixed')
  await fetch(origin+'/toggle',{method:'POST',body:'{}'})
  r=await retest(plan('v2'),first,next())
  assert.equal(r.decision,'FIXES VERIFIED TWICE')
  assert.deepEqual(r.cases.map(c=>[c.id,c.status,c.runs.join()]),[['flag','fixed','pass,pass'],['guest','still passing','pass,pass']])
  const weaker={...plan('v2'),tests:[{...flag,fields:{ok:true},status:200,headers:{'cache-control':'no-store'}},guest]}
  r=await retest(weaker,first,next())
  assert.equal(r.cases[0].status,'contract changed')
  weaker.tests[0].contractChangeReason='The header check was added with the fix'
  assert.equal((await retest(weaker,first,next())).cases[0].status,'fixed')
})
test('a computer-use handoff is accepted only with steps, a reviewer and a real screenshot',async t=>{
  const {next}=await app(t)
  const dir=next()
  await run({...cfg,tests:[{id:'settings',driver:'computer',task:'Open settings',expected:'Settings are visible'}]},dir)
  assert.ok(fs.existsSync(path.join(dir,'settings-handoff.json')))
  const note=o=>fs.writeFileSync(path.join(dir,'settings.observation.json'),JSON.stringify(o))
  const seen={verdict:'pass',observed:'Settings screen with three toggles',steps:['Opened the menu','Chose Settings'],screenshots:['after.png'],reviewer:'QA lead'}
  note(seen)
  assert.throws(()=>ingest(dir),Blocked)
  fs.writeFileSync(path.join(dir,'after.png'),'not a picture')
  assert.throws(()=>ingest(dir),Blocked)
  fs.writeFileSync(path.join(dir,'after.png'),Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(600)]))
  note({...seen,reviewer:''})
  assert.throws(()=>ingest(dir),Blocked)
  note(seen)
  const r=ingest(dir)
  assert.equal(r.observed[0].method,'manual host observation')
  assert.equal(r.pending.length,0)
})
test('native steps cover back, rotation, keyboard, absence and partial text',async t=>{
  const calls=[]
  const fake=require('node:http').createServer((req,res)=>{
    calls.push(req.method+' '+req.url)
    const value=req.url==='/session'?{sessionId:'test'}:req.url.endsWith('/elements')?(calls.filter(c=>c.endsWith('/elements')).length>1?[]:[{ELEMENT:'9'}]):
      req.url.endsWith('/displayed')?true:req.url.endsWith('/text')?'Saved Draft 41':null
    res.end(JSON.stringify({value}))
  })
  await new Promise(resolve=>fake.listen(0,'127.0.0.1',resolve))
  t.after(()=>{fake.close();fake.closeAllConnections()})
  const {next}=await app(t)
  const item={id:'native',driver:'appium',platform:'Android',app:'example.app',activity:'example.Main',device:'test',
    server:'http://127.0.0.1:'+fake.address().port,steps:[['rotate','landscape'],['hideKeyboard'],['contains','Result','Draft 41'],['back'],['notVisible','Result']]}
  const r=await run({...cfg,allowDevice:true,tests:[item]},next())
  assert.equal(r.results[0].state,'pass',r.results[0].observed)
  for(const c of ['POST /session/test/orientation','POST /session/test/back','POST /session/test/appium/device/hide_keyboard']) assert.ok(calls.includes(c),c)
  const yaml=flow({cfg:{...cfg,allowDevice:true},word:v=>typeof v==='string'&&v.length,need:v=>assert.ok(v),
    item:{platform:'Android',device:'emulator-5554',app:'example.app',steps:[['tap','open'],['back'],['notVisible','notes']]}})
  assert.ok(yaml.includes('- back') && yaml.includes('assertNotVisible'))
})
test('Chromium runs accessibility rules, keyboard checks, budgets, a device profile and role checks',{skip:!real},async t=>{
  const {origin,next}=await app(t)
  process.env.QA_FIXTURE_PASSWORD='fixture-pass'
  process.env.QA_FIXTURE_OTHER='fixture-other'
  t.after(()=>{delete process.env.QA_FIXTURE_PASSWORD;delete process.env.QA_FIXTURE_OTHER})
  const roles={...role,other:{login:{...role.member.login,steps:role.member.login.steps.map(s=>s[2]==='Password'?['fill','label','Password','$env:QA_FIXTURE_OTHER']:s)}}}
  const tests=[web('axeBad','/sloppy',[['axe']]),web('axeGood','/secure',[['axe']]),
    web('tabs','/login',[['tabOrder','equals','User,Password,Sign in']]),web('tabsWrong','/login',[['tabOrder','equals','Password,User,Sign in']]),
    web('focus','/login',[['focusVisible']]),
    web('budget','/',[['vitals']],{budget:{lcp:8000,cls:0.5,requests:20,transferKb:500}}),web('overBudget','/sloppy',[['vitals']],{budget:{requests:1}}),
    web('phone','/',[['visible','heading','Field notes'],['fits']],{device:'Pixel 7'}),web('noDevice','/',[['fits']],{device:'Imaginary Phone 9'}),
    {driver:'security',id:'own',checks:['idor'],object:{owner:'member',other:'other',path:'/api/notes/1'}},
    {driver:'security',id:'shared',checks:['idor'],object:{owner:'member',other:'other',path:'/api/open-notes/1'}},
    {driver:'security',id:'cookieGood',checks:['cookies'],role:'member'},{driver:'security',id:'cookieWeak',checks:['cookies'],role:'other'}]
  const r=await run({...cfg,origin,roles,tests},next())
  assert.deepEqual(r.results.map(x=>[x.id,x.state]),[['axeBad','fail'],['axeGood','pass'],['tabs','pass'],['tabsWrong','fail'],['focus','pass'],
    ['budget','pass'],['overBudget','fail'],['phone','pass'],['noDevice','blocked'],['own','pass'],['shared','fail'],['cookieGood','pass'],['cookieWeak','fail']],
    JSON.stringify(r.results.map(x=>[x.id,x.observed])))
})

// Batch 5: reports, API shapes and chains, traces and the Playwright Test adapter
test('every run writes JUnit, SARIF and a self-contained HTML report with escaped content',async t=>{
  const {origin,next}=await app(t)
  const dir=next()
  const r=await run({...cfg,build:'<b>build&1</b>',origin,tests:[guest,{...guest,id:'wrong',fields:{canEdit:true}},
    {driver:'security',id:'weak',checks:['headers'],path:'/'},{id:'host',driver:'computer',task:'Open <settings>',expected:'Visible'}]},dir)
  assert.equal(r.runner,'0.2.0')
  const xml=fs.readFileSync(path.join(dir,'junit.xml'),'utf8')
  assert.match(xml,/tests="4" failures="2" skipped="1"/)
  await exec(python,['-c','import sys,xml.dom.minidom as m; m.parse(sys.argv[1])',path.join(dir,'junit.xml')])
  const sarif=JSON.parse(fs.readFileSync(path.join(dir,'findings.sarif')))
  assert.equal(sarif.version,'2.1.0')
  assert.ok(sarif.runs[0].results.some(x=>x.ruleId==='security/content-security-policy'))
  const page=fs.readFileSync(path.join(dir,'report.html'),'utf8')
  assert.ok(page.includes('&lt;b&gt;build&amp;1&lt;/b&gt;') && !page.includes('<b>build') && page.includes('Open &lt;settings&gt;'))
  for(const id of ['guest','wrong','weak','host']) assert.ok(page.includes(id))
  const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'))).files
  for(const name of ['junit.xml','findings.sarif','report.html']) assert.ok(manifest[name],name)
})
test('API cases check a response shape and chain follow-up requests with values from the last response',async t=>{
  const {origin,next}=await app(t)
  const shape={type:'object',required:['title','copies'],properties:{title:{type:'string'},copies:{type:'integer'}}}
  const tests=[{driver:'api',id:'chain',path:'/save',method:'POST',body:{title:'Draft 7'},schema:shape,
      then:[{path:'/latest',fields:{copies:1},schema:shape},{path:'/secure?q={{last.title}}',status:200}]},
    {driver:'api',id:'wrongShape',path:'/latest',schema:{type:'object',properties:{copies:{type:'string'}}}},
    {driver:'api',id:'missingKey',path:'/latest',schema:{type:'object',required:['owner']}},
    {driver:'api',id:'brokenChain',path:'/latest',status:200,then:[{path:'/latest',fields:{copies:5}}]}]
  const r=await run({...cfg,origin,tests},next())
  assert.deepEqual(r.results.map(x=>x.state),['pass','fail','fail','fail'])
  assert.equal(r.results[0].steps,2)
})
test('Chromium keeps a trace for a failed case only, and never after typing a secret',{skip:!real},async t=>{
  const {origin,next}=await app(t)
  process.env.QA_FIXTURE_PASSWORD='fixture-pass'
  t.after(()=>{delete process.env.QA_FIXTURE_PASSWORD})
  const dir=next()
  const login=web('typed','/login',[['fill','label','User','member'],['fill','label','Password','$env:QA_FIXTURE_PASSWORD'],['visible','heading','Missing']])
  const r=await run({...cfg,timeout:2000,trace:'retain-on-failure',origin,tests:[web('good','/',[['visible','heading','Field notes']]),
    web('bad','/',[['visible','heading','Missing heading']]),login]},dir)
  assert.deepEqual(r.results.map(x=>x.state),['pass','blocked','blocked'])
  assert.ok(!fs.existsSync(path.join(dir,'good-trace.zip')) && !fs.existsSync(path.join(dir,'typed-trace.zip')))
  assert.ok(fs.statSync(path.join(dir,'bad-trace.zip')).size>1000)
})
test('the Playwright Test adapter applies the same network, error and dialog rules',{skip:!real},async t=>{
  const modules=(process.env.NODE_PATH || '').split(path.delimiter).find(p=>p && fs.existsSync(path.join(p,'playwright','cli.js')))
  if(!modules) return t.skip('Playwright Test is not resolvable from NODE_PATH')
  const {origin,dir}=await app(t)
  const work=path.join(dir,'adapter')
  fs.mkdirSync(work)
  fs.copyFileSync(path.resolve(__dirname,'../scripts/journeys.spec.cjs'),path.join(work,'journeys.spec.cjs'))
  fs.symlinkSync(modules,path.join(work,'node_modules'))
  const size={width:1280,height:800}
  fs.writeFileSync(path.join(work,'journeys.json'),JSON.stringify({origin,cases:[
    {id:'broken',path:'/broken',...size,steps:[['visible','heading','Broken']]},
    {id:'expected',path:'/broken',...size,expectErrors:[{path:'/api/none',status:404}],ignoreConsole:['^profile failed$'],steps:[['visible','heading','Broken']]},
    {id:'external',path:'/ext?o=http%3A%2F%2F127.0.0.1%3A9',...size,steps:[['visible','heading','External']]},
    {id:'dialog',path:'/todos',...size,steps:[['dialog','accept'],['click','button','Delete todo'],['visible','text','Deleted']]},
    {id:'surprise',path:'/todos',...size,steps:[['click','button','Delete todo'],['visible','heading','Todos']]}]}))
  const done=await exec(process.execPath,[path.join(modules,'playwright','cli.js'),'test','journeys.spec.cjs','--workers=1','--retries=0','--reporter=line'],
    {cwd:work}).catch(e=>e)
  assert.match(done.stdout,/2 failed/)
  assert.match(done.stdout,/3 passed/)
  assert.match(done.stdout,/› broken/)
  assert.match(done.stdout,/› surprise/)
})

test('a product map, a real run, the import and the evidence check produce a verified decision end to end',{skip:!real},async t=>{
  const {origin,dir,next}=await app(t)
  const qa=path.resolve(__dirname,'../scripts/qa.py')
  const file=name=>path.join(dir,name)
  fs.writeFileSync(file('product.json'),JSON.stringify({scope:'Fixture notes app',build:'pipe-01',no_ai:'This map covers the notes screen only',
    surfaces:[{id:'desk',target:'web',client:'Chromium desktop',role:'guest',screen:'Field notes',actions:['Open notes'],states:['Notes open'],
      journeys:['Save a draft and reopen it'],features:[]}]}))
  const ledger=JSON.parse((await exec(python,[qa,'plan',file('product.json')])).stdout)
  for(const c of ledger.cases) c.expected='As stated in the task for the fixture'
  fs.writeFileSync(file('cases.json'),JSON.stringify(ledger))
  const open=['click','button','Open notes']
  const tests=[web('desk.screen','/',[['visible','heading','Field notes'],['fits']]),web('desk.access','/',[['audit','names']]),
    web('desk.actions1','/',[open,['enabled','button','Save']],{noPersistence:'Opening the panel saves nothing'}),
    web('desk.states1','/',[open,['visible','label','Title']]),
    web('desk.journeys1','/',[open,['fill','label','Title','Draft 41'],['click','button','Save'],['visible','text','Draft 41'],['reload'],open,['visible','text','Draft 41']],
      {readback:{path:'/latest',fields:{title:'Draft 41',copies:1}}}),
    {driver:'api',id:'app.security.policy',path:'/private',status:403,fields:{denied:true}},
    {...guest,id:'app.security.privacy'},
    {driver:'security',id:'app.security.config',checks:['headers','cors'],path:'/secure'},
    {driver:'security',id:'app.security.inputs',checks:['reflect'],path:'/secure',param:'q'},
    {driver:'api',id:'app.overall.data',path:'/latest',schema:{type:'object',required:['title','copies']}},
    {...guest,id:'app.overall.resilience'},{...guest,id:'app.overall.performance',load:{requests:30,p95Ms:2000}},{...guest,id:'app.overall.release'}]
  assert.deepEqual(tests.map(x=>x.id).sort(),ledger.cases.map(c=>c.id).sort())
  const evidence=next()
  const r=await run({...cfg,build:'pipe-01',screenshots:true,origin,tests},evidence)
  assert.equal(r.decision,'PLANNED CHECKS PASSED',JSON.stringify(r.results.map(x=>[x.id,x.state,x.observed])))
  const imported=JSON.parse((await exec(python,[qa,'reconcile',file('cases.json'),'--results',path.join(evidence,'results.json')])).stdout)
  // The importer leaves reviewer observations blank on purpose. A reviewer adds them after looking at the evidence.
  for(const c of imported.cases) Object.assign(c.runs.at(-1),{visual_review:'Reviewed the final screenshot',steps:'As listed in the plan case',
    independent_check:c.runs.at(-1).independent_check || 'Separate endpoint or rule checked by the runner'})
  fs.writeFileSync(file('reviewed.json'),JSON.stringify(imported))
  const check=extra=>exec(python,[qa,'check',file('reviewed.json'),'--full',...extra]).then(x=>({code:0,out:x.stdout}),e=>({code:e.code,out:e.stdout}))
  const verified=await check(['--evidence',evidence])
  assert.equal(verified.code,0,verified.out.split('\n').slice(0,30).join('\n'))
  assert.match(verified.out,/^# QA decision · PASS FOR PLANNED SCOPE/)
  assert.match(verified.out,/Evidence · 13 runner-verified · 0 manually attested · 0 unverified/)
  assert.equal((await check([])).code,1)
  fs.appendFileSync(path.join(evidence,'desk.journeys1.result.json'),' ')
  const tampered=await check(['--evidence',evidence])
  assert.equal(tampered.code,1)
  assert.match(tampered.out,/1 recorded passes have no verifiable runner evidence · desk\.journeys1/)
})

// Batch 6: the remaining pieces
test('chat cases use a custom request shape with a thread, cancel a stream and ask a hosted judge through a test double',async t=>{
  const {origin,next}=await app(t)
  process.env.QA_JUDGE_KEY='fixture-judge-key'
  t.after(()=>{delete process.env.QA_JUDGE_KEY})
  const c=(id,route,turnList,more={})=>({driver:'chat',id,path:route,provider:'sandbox',turns:turnList,...more})
  const saved=n=>({path:'/latest',fields:{copies:n}})
  const tests=[c('custom','/chat-custom',turns,{request:{question:'{{last}}',thread:'{{thread}}'},field:'reply.text',thread:'thread_id'}),
    c('cancel','/chat-slow',[{ask:'Save draft',cancelAfterMs:150,readback:saved(0)}],{stream:true}),
    c('finish','/chat-slow',[{ask:'Save draft',exact:'Saved',readback:saved(1)}],{stream:true}),
    c('tooLate','/chat-slow',[{ask:'Save draft',cancelAfterMs:2500,readback:saved(1)}],{stream:true}),
    c('judged','/chat',[{ask:'North?',grounded:{facts:['12 units']}}]),c('judgedWrong','/chat',[{ask:'North?',grounded:{facts:['14 units']}}])]
  const judge={provider:'anthropic',model:'fixture-model',keyEnv:'QA_JUDGE_KEY',baseUrl:origin,budget:2}
  let r=await run({...cfg,origin,allowLiveModel:true,judge:{...judge},tests},next())
  assert.deepEqual(r.results.map(x=>x.state),['pass','pass','pass','fail','pass','fail'],JSON.stringify(r.results.map(x=>x.observed)))
  r=await run({...cfg,origin,allowLiveModel:true,judge:{...judge,budget:1},tests:tests.slice(4)},next())
  assert.deepEqual(r.results.map(x=>x.state),['pass','blocked'])
  r=await run({...cfg,origin,judge:{...judge},tests:tests.slice(4,5)},next())
  assert.equal(r.results[0].state,'blocked')
  r=await run({...cfg,origin,allowLiveModel:true,judge:{...judge,baseUrl:'https://judge.example.com'},tests:tests.slice(4,5)},next())
  assert.equal(r.results[0].state,'blocked')
})
test('native exploration can walk one level and report what each tap reveals',async t=>{
  let screen='home'
  const calls=[]
  const fake=require('node:http').createServer((req,res)=>{
    calls.push(req.method+' '+req.url)
    if(req.url.endsWith('/click')) screen='notes'
    if(req.url.endsWith('/back')) screen='home'
    const value=req.url==='/session'?{sessionId:'test'}:req.url.endsWith('/elements')?[{ELEMENT:'5'}]:
      req.url.endsWith('/source')?(screen==='home'?'<n content-desc="Open notes"/><n content-desc="Delete all"/>':'<n content-desc="Open notes"/><n content-desc="Note list"/>'):null
    res.end(JSON.stringify({value}))
  })
  await new Promise(resolve=>fake.listen(0,'127.0.0.1',resolve))
  t.after(()=>{fake.close();fake.closeAllConnections()})
  const {next}=await app(t)
  const dir=next()
  const r=await run({...cfg,allowDevice:true,tests:[{id:'walk',driver:'appium',platform:'Android',app:'example.app',activity:'example.Main',device:'test',
    server:'http://127.0.0.1:'+fake.address().port,explore:true,walk:5}]},dir)
  assert.equal(r.results[0].state,'explored',r.results[0].observed)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'walk-walk.json'))),[{tapped:'Open notes',appeared:['Note list']}])
  assert.equal(calls.filter(c=>c.endsWith('/click')).length,1)
})
test('security checks cover cross-site requests, sessions after sign-out and dependency reports',{skip:!real},async t=>{
  process.env.QA_FIXTURE_PASSWORD='fixture-pass'
  t.after(()=>{delete process.env.QA_FIXTURE_PASSWORD})
  const sec=(id,more)=>({driver:'security',id,role:'member',...more})
  const one=async tests=>{ const {origin,next}=await app(t); return run({...cfg,origin,roles:role,tests},next()) }
  let r=await one([sec('csrfOpen',{checks:['csrf'],request:{path:'/api/transfer',body:{to:'x'}}}),sec('csrfSafe',{checks:['csrf'],request:{path:'/api/transfer-safe',body:{to:'x'}}}),
    sec('stays',{checks:['logout'],logout:{path:'/logout-noop'},protected:'/api/me'}),sec('ends',{checks:['logout'],logout:{path:'/logout'},protected:'/api/me'}),
    {driver:'security',id:'noLock',checks:['deps'],project:os.tmpdir()}])
  // The fixture cookie is SameSite=Lax, so a browser would not send it with a cross-site POST. That is a note, not a failure.
  assert.deepEqual(r.results.map(x=>x.state),['pass','pass','fail','pass','blocked'],JSON.stringify(r.results.map(x=>x.observed)))
  assert.deepEqual(r.queue.filter(q=>q.reason.startsWith('Only the cookie')).map(q=>q.id),['csrfOpen'])
  const none=structuredClone(role)
  none.member.login.path='/login?samesite=none'
  const {origin,next}=await app(t)
  r=await run({...cfg,origin,roles:none,tests:[sec('csrfNone',{checks:['csrf'],request:{path:'/api/transfer',body:{to:'x'}}})]},next())
  assert.equal(r.results[0].state,'fail',r.results[0].observed)
})
test('Chromium compares a visual baseline, follows a popup, reads the clipboard, records video and resumes an exploration',{skip:!real},async t=>{
  const {origin,dir,next}=await app(t)
  const baseline=path.join(dir,'baseline')
  const shot=colour=>web('look','/tools?c='+colour,[['snapshot','tools']])
  let r=await run({...cfg,origin,baseline,tests:[shot('black')]},next())
  assert.equal(r.results[0].state,'blocked')
  r=await run({...cfg,origin,baseline,updateBaseline:true,tests:[shot('black')]},next())
  assert.equal(r.results[0].state,'pass')
  r=await run({...cfg,origin,baseline,tests:[shot('black')]},next())
  assert.equal(r.results[0].state,'pass')
  const changed=next()
  r=await run({...cfg,origin,baseline,tests:[shot('red')]},changed)
  assert.equal(r.results[0].state,'fail')
  assert.ok(fs.existsSync(path.join(changed,'look-snapshot-tools-actual.png')))
  const filmed=next()
  r=await run({...cfg,timeout:2500,video:'retain-on-failure',origin,tests:[
    web('popup','/tools',[['popup','allow'],['click','link','Open help'],['tab','popup'],['visible','heading','Secure'],['tab','main'],['visible','heading','Tools']]),
    web('surprise','/tools',[['click','link','Open help'],['visible','heading','Tools']]),
    web('copy','/tools',[['click','button','Copy code'],['clipboard','equals','QA-2026']]),
    web('titled','/frame-title',[['frame','title:Embedded form'],['click','button','Show inner'],['visible','text','Inner shown']]),
    web('slowNet','/',[['vitals']],{budget:{ttfb:5000,inp:500},network:'slow4g',cpu:2,vitalsRuns:3})]},filmed)
  assert.deepEqual(r.results.map(x=>x.state),['pass','blocked','pass','pass','pass'],JSON.stringify(r.results.map(x=>x.observed)))
  assert.ok(fs.statSync(path.join(filmed,'surprise-video.webm')).size>1000 && !fs.existsSync(path.join(filmed,'popup-video.webm')))
  assert.equal(JSON.parse(fs.readFileSync(path.join(filmed,'slowNet-vitals-0.json'))).loads,3)
  const part=next()
  r=await run({...cfg,origin,tests:[{id:'spa',driver:'web',path:'/spa',explore:true,budget:1}]},part)
  assert.equal(JSON.parse(fs.readFileSync(path.join(part,'spa-screens.json'))).length,1)
  const rest=next()
  r=await run({...cfg,origin,tests:[{id:'spa',driver:'web',path:'/spa',explore:true,resumeFrom:path.join(part,'spa-resume.json')}]},rest)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(rest,'spa-screens.json'))).map(s=>s.route),['/spa/dashboard','/spa/reports'])
})
const desk=(()=>{ try { return Boolean(require('electron')) && Boolean(process.env.DISPLAY) } catch { return false } })()
test('an Electron window runs the same steps as a web page',{skip:!real || !desk},async t=>{
  const {next}=await app(t)
  const main=path.resolve(__dirname,'fixture-electron/main.cjs')
  const steps=[['fill','label','Title','Draft 41'],['click','button','Keep'],['visible','text','Kept Draft 41']]
  const r=await run({...cfg,timeout:20000,allowDevice:true,tests:[{id:'desk',driver:'electron',main,args:['--no-sandbox'],steps},
    {id:'wrong',driver:'electron',main,args:['--no-sandbox'],steps:[...steps.slice(0,2),['visible','text','Kept something else']]}]},next())
  assert.deepEqual(r.results.map(x=>x.state),['pass','blocked'],JSON.stringify(r.results.map(x=>x.observed)))
})
test('the README shop fails on every planted defect, including phone overflow, and passes twice once repaired',{skip:!real},async t=>{
  const {demo}=require('./shop-demo.cjs')
  const dir=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'qa-shop-')),'run')
  t.after(()=>fs.rmSync(path.dirname(dir),{recursive:true,force:true}))
  const {found,before,after}=await demo(dir)
  assert.ok(found.queue.some(q=>q.id==='phone' && q.reason==='Review horizontal overflow'),'Phone exploration missed the overflow')
  assert.ok(found.queue.some(q=>q.reason==='HTTP 404 on /help') && found.queue.some(q=>q.reason.startsWith('Stripe live key')))
  assert.deepEqual(before.results.map(r=>[r.id,r.state]),before.results.map(r=>[r.id,'fail']))
  assert.equal(before.results.length,7)
  assert.equal(after.decision,'FIXES VERIFIED TWICE')
  assert.deepEqual(after.cases.map(c=>c.status),Array(7).fill('fixed'))
})

test('exploration survives a failing background request, visits each link once and samples long lists',{skip:!real},async t=>{
  const {origin,next}=await app(t)
  const dir=next(), explore={id:'busy',driver:'web',path:'/busy',explore:true,budget:8}
  let r=await run({...cfg,origin,tests:[explore]},dir)
  const routes=JSON.parse(fs.readFileSync(path.join(dir,'busy-screens.json'))).map(s=>s.route)
  assert.deepEqual(routes.slice(0,3),['/busy','/busy/a','/busy/b'])
  assert.equal(routes.filter(x=>x.startsWith('/busy/item/')).length,3)
  assert.ok(!routes.some(x=>x.includes('#')) && !r.queue.some(q=>q.reason.startsWith('Replay blocked')))
  assert.equal(r.results[0].state,'fail')
  assert.deepEqual(r.queue.filter(q=>q.reason==='HTTP 404 on /api/none').map(q=>q.detail.screens),[6])
  assert.ok(r.queue.some(q=>q.reason==='Similar pages were sampled' && q.detail.skipped===3))
  assert.ok(!r.queue.some(q=>q.reason==='Text is cut off'))
  r=await run({...cfg,origin,tests:[{...explore,expectErrors:[{path:'/api/none',status:404}]}]},next())
  assert.equal(r.results[0].state,'explored')
})

test('Chromium names the signs of a generic AI design, leaves a plain page alone and only advises during exploration',{skip:!real},async t=>{
  const {origin,next}=await app(t)
  const dir=next()
  const r=await run({...cfg,origin,tests:[web('slop','/slop',[['audit','slop']]),web('plain','/plain',[['audit','slop']]),web('names','/plain',[['audit','names'],['audit','overlap']]),
    web('home','/',[['audit','slop']]),{id:'look',driver:'web',path:'/slop',explore:true,depth:0}]},dir)
  assert.deepEqual(r.results.map(x=>x.state),['fail','pass','pass','pass','explored'],JSON.stringify(r.results.map(x=>x.observed)))
  const signs=JSON.parse(fs.readFileSync(path.join(dir,'look-audit.json'))).find(a=>a.kind==='slop').items.map(s=>s.split(' · ')[0])
  assert.deepEqual(signs,['Purple or blue-to-pink gradient','Gradient text','Coloured glow','Emoji used as an icon','Small tracked capitals','Badge above the headline',
    'Three matching icon cards','Endless decorative motion','Hype words','Unsourced popularity claim'])
  assert.equal(r.queue.filter(q=>q.reason==='Looks like a generic AI design').length,1)
})

test('compare passes a redesign only when everything that worked still works',async t=>{
  const {origin,next}=await app(t)
  const {compare}=require('../scripts/run.cjs')
  const go=async(build,tests)=>{ const dir=next(); await run({...cfg,build,origin,tests},dir); return dir }
  const flag={driver:'api',id:'flag',path:'/flag',fields:{ok:true}}, empty={driver:'api',id:'empty',path:'/latest',fields:{copies:0}}
  const before=await go('look-1',[guest,flag,empty])
  let r=compare(before,await go('look-2',[guest,flag,empty]),next())
  assert.equal(r.decision,'NOTHING BROKE')
  assert.deepEqual(r.cases.map(c=>c.status),['still passing','failing before and after','still passing'])
  await fetch(origin+'/save',{method:'POST',body:JSON.stringify({title:'x'})})
  r=compare(before,await go('look-2',[guest,flag,empty]),next())
  assert.equal(r.decision,'REVIEW THE CHANGE')
  assert.equal(r.cases[2].status,'broken')
  assert.equal(compare(before,await go('look-2',[flag]),next()).cases[0].status,'missing')
  assert.equal(compare(before,await go('look-2',[{...guest,status:200},flag]),next()).cases[0].status,'check changed')
  assert.throws(()=>compare(before,before,next()),Blocked)
})

test('Chromium measures a page after its entrance animation, not during it',{skip:!real},async t=>{
  const {origin,next}=await app(t)
  const r=await run({...cfg,timeout:6000,origin,tests:[web('fade','/fade',[['axe']])]},next())
  assert.equal(r.results[0].state,'pass',r.results[0].observed)
})
