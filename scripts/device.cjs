'use strict'
const {spawnSync}=require('node:child_process')
const path=require('node:path')
const fs=require('node:fs')
const safeId=s=>typeof s==='string' && /^[a-zA-Z0-9][a-zA-Z0-9._:!-]{0,199}$/.test(s)
function validate(x) {
  const {item,cfg,need,word}=x
  need(cfg.allowDevice && safeId(item.app),'Specify a disposable app and approve device use')
  if (item.platform!=='Windows') need(safeId(item.device),'Specify a simulator or emulator ID')
  const steps=item.steps || []
  need(Array.isArray(steps) && steps.length<=100)
  for (const s of steps) {
    const size={back:1,hideKeyboard:1,rotate:2,tap:2,visible:2,notVisible:2,equals:3,fill:3,contains:3}
    need(Array.isArray(s) && size[s[0]]===s.length && s.every(t=>word(t) && !t.includes('$'+'{')),'Invalid native step')
    if (s[0]==='rotate') need(['landscape','portrait'].includes(s[1]),'Rotate to landscape or portrait')
    if (['tap','fill','back','rotate','hideKeyboard'].includes(s[0])) need(cfg.allowWrites,'Approve fixture interactions')
  }
  need(item.explore ? steps.length===0 : ['visible','equals','notVisible','contains'].includes(steps.at(-1)?.[0]),'End with native assertion')
}
function capabilities(item) {
  const map={Android:['UiAutomator2','appPackage'],iOS:['XCUITest','bundleId'],Windows:['Windows','app']}
  const [name,key]=map[item.platform]
  const caps={platformName:item.platform,'appium:automationName':name,['appium:'+key]:item.app,
    'appium:noReset':true,'appium:fullReset':false}
  if (item.platform!=='Windows') caps['appium:udid']=item.device
  if (item.platform==='Android') caps['appium:appActivity']=item.activity
  return {capabilities:{alwaysMatch:caps,firstMatch:[{}]}}
}
async function appium(x) {
  const {cfg,item,need,verify,local,row,attach,queue}=x
  validate(x)
  need(['Android','iOS','Windows'].includes(item.platform) && item.app.toLowerCase()!=='root','Choose a single test app')
  if (item.platform==='Android') need(safeId(item.activity),'Specify fully qualified activity')
  const server=item.server||'http://127.0.0.1:4723'
  async function wd(method,route,body) {
    const r=await fetch(local(server,route),{method,redirect:'error',signal:AbortSignal.timeout(cfg.timeout),
      headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})
    const value=(await r.json()).value
    need(r.ok && !value?.error,'Appium command failed. Check session, device and locators')
    return value
  }
  const session=await wd('POST','/session',capabilities(item))
  need(safeId(session?.sessionId),'Appium session missing')
  const base='/session/'+session.sessionId
  async function capture(tag) {
    if (cfg.screenshots) {
      const png=Buffer.from(await wd('GET',base+'/screenshot'),'base64')
      need(png.subarray(0,8).toString('hex')==='89504e470d0a1a0a','Missing PNG')
      attach(tag+'.png',png)
    }
  }
  try {
    if (item.explore) {
      const xml=await wd('GET',base+'/source')
      const ids=[...new Set(Array.from(xml.matchAll(/\b(?:content-desc|resource-id|name|AutomationId|identifier)="([^"]{1,140})"/g),m=>m[1]))]
      attach('controls.json',ids)
      await capture('screen')
      if (item.walk) {
        // One level deep: tap each safely named control, note what appears, and go back.
        need(cfg.allowWrites,'Approve fixture interactions before walking the app')
        const found=[], known=new Set(ids)
        for (const id of ids.filter(i=>!/delete|remove|pay|buy|send|submit|log ?out|sign ?out|reset|erase|purchase/i.test(i)).slice(0,x.bound(item.walk,1,25))) {
          const matches=await wd('POST',base+'/elements',{using:'accessibility id',value:id})
          if (matches.length!==1) continue
          const el=base+'/element/'+encodeURIComponent(matches[0]['element-6066-11e4-a52e-4f735466cecf'] || matches[0].ELEMENT)
          await wd('POST',el+'/click',{})
          await new Promise(resolve=>setTimeout(resolve,300))
          const after=await wd('GET',base+'/source')
          const fresh=[...new Set(Array.from(after.matchAll(/\b(?:content-desc|resource-id|name|AutomationId|identifier)="([^"]{1,140})"/g),m=>m[1]))].filter(i=>!known.has(i))
          found.push({tapped:id,appeared:fresh})
          row.steps++
          await wd('POST',base+'/back',{})
          await new Promise(resolve=>setTimeout(resolve,200))
        }
        attach('walk.json',found)
        queue('Review what each tap revealed and write journeys',found.length)
      }
      queue('Inspect native controls and generate journeys',ids.length)
      return ids.length+' native labels or IDs sampled'
    }
    for (const [op,label,text] of item.steps) {
      if (['back','hideKeyboard','rotate','notVisible'].includes(op)) {
        if (op==='back') await wd('POST',base+'/back',{})
        if (op==='hideKeyboard') await wd('POST',base+'/appium/device/hide_keyboard',{})
        if (op==='rotate') await wd('POST',base+'/orientation',{orientation:label.toUpperCase()})
        if (op==='notVisible') {
          await new Promise(resolve=>setTimeout(resolve,300))
          const found=await wd('POST',base+'/elements',{using:item.locator==='id'?'id':'accessibility id',value:label})
          let shown=false
          for (const m of found) shown=shown || await wd('GET',base+'/element/'+encodeURIComponent(m['element-6066-11e4-a52e-4f735466cecf']||m.ELEMENT)+'/displayed')===true
          verify(!shown,'Native element is still visible')
        }
        row.steps++
        continue
      }
      const end=Date.now()+cfg.timeout
      let route
      do {
        const matches=await wd('POST',base+'/elements',{using:item.locator==='id'?'id':'accessibility id',value:label})
        need(matches.length<=1,'Ambiguous native control')
        if (matches.length) {
          const id=matches[0]['element-6066-11e4-a52e-4f735466cecf']||matches[0].ELEMENT
          need(typeof id==='string' && id.length && !['.','..'].includes(id))
          const candidate=base+'/element/'+encodeURIComponent(id)
          if (await wd('GET',candidate+'/displayed')===true) route=candidate
        }
        if (!route) await new Promise(resolve=>setTimeout(resolve,200))
      } while(!route && Date.now()<end)
      need(route,'Native element unavailable')
      if (op==='tap') await wd('POST',route+'/click',{})
      if (op==='fill') {
        await wd('POST',route+'/clear',{})
        await wd('POST',route+'/value',{text,value:[...text]})
      }
      if (op==='equals') verify(await wd('GET',route+'/text')===text,'Native value mismatch')
      if (op==='contains') verify(String(await wd('GET',route+'/text')).includes(text),'Native text does not contain the expected value')
      row.steps++
    }
    await capture('final')
    return 'Native assertions matched'
  } finally { await wd('DELETE',base) }
}
function flow(x) {
  validate(x)
  const {item,need}=x
  need(!item.explore && ['Android','iOS'].includes(item.platform),'Use Appium to discover native controls')
  const yaml=['appId: '+JSON.stringify(item.app),'---','- launchApp']
  for (const [op,label,text] of item.steps) {
    need(!['equals','contains','rotate'].includes(op),'Use Appium for text comparisons and rotation')
    if (op==='back' || op==='hideKeyboard') { yaml.push('- '+op); continue }
    const literal='^'+label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$'
    yaml.push('- '+(op==='visible'?'assertVisible':op==='notVisible'?'assertNotVisible':'tapOn')+':','    id: '+JSON.stringify(literal))
    if (op==='fill') yaml.push('- eraseText','- inputText: '+JSON.stringify(text))
  }
  if (x.cfg.screenshots) yaml.push('- takeScreenshot: final')
  return yaml.join('\n')+'\n'
}
async function maestro(x) {
  const {cfg,item,row,dir,need,attach}=x
  const yaml=flow(x)
  const out=path.resolve(dir,item.id+'-maestro')
  fs.mkdirSync(out,{mode:0o700})
  attach('flow.yaml',yaml)
  const file=path.resolve(dir,item.id+'-flow.yaml')
  const r=spawnSync('maestro',['--device',item.device,'test','--test-output-dir',out,'--debug-output',out,file],
    {cwd:out,timeout:cfg.timeout,stdio:'ignore',shell:false})
  need(!r.error && r.status===0,'Maestro did not complete successfully. Review private device output')
  row.steps=item.steps.length
  row.attachments.push(item.id+'-maestro')
  return 'Maestro flow completed with final visibility assertion'
}
module.exports={appium,maestro,flow,capabilities}
