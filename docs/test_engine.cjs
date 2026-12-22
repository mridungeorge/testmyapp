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
