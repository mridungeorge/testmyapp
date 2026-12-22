'use strict'
// Report formats for people and for CI: a self-contained HTML page, JUnit XML and SARIF.
const fs=require('node:fs')
const path=require('node:path')
const esc=s=>String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
function junit(report) {
  const rows=report.results
  const count=state=>rows.filter(r=>r.state===state).length
  const body=rows.map(r=>{
    const open='  <testcase classname="'+esc(r.driver)+'" name="'+esc(r.id)+'" time="'+((r.ms || 0)/1000).toFixed(3)+'"'
    if (r.state==='pass' || r.state==='explored') return open+'/>'
    if (r.state==='fail') return open+'>\n    <failure message="'+esc(r.observed)+'"/>\n  </testcase>'
    return open+'>\n    <skipped message="'+esc(r.state+' · '+r.observed)+'"/>\n  </testcase>'
  }).join('\n')
  return '<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="test-my-app '+esc(report.build)+'" tests="'+rows.length+'" failures="'+count('fail')+
    '" skipped="'+rows.filter(r=>!['pass','explored','fail'].includes(r.state)).length+'">\n'+body+'\n</testsuite>\n'
}
// Findings come from the per-case security, secret and accessibility attachments.
function sarif(report,dir) {
  const results=[]
  const read=name=>{ try { return JSON.parse(fs.readFileSync(path.join(dir,name),'utf8')) } catch { return [] } }
  for (const r of report.results) for (const name of r.attachments || []) {
    const add=(ruleId,text,uri,level='error')=>results.push({ruleId,level,message:{text},
      locations:[{physicalLocation:{artifactLocation:{uri:String(uri || '/').replace(/^\//,'') || 'index'}}}],properties:{case:r.id}})
    if (name===r.id+'-security.json') for (const f of read(name)) add('security/'+f.rule,f.detail+(f.asvs ? ' (ASVS '+f.asvs+')' : ''),report.origin)
    if (name===r.id+'-secrets.json') for (const f of read(name)) add('secret/'+f.rule.toLowerCase().replace(/\W+/g,'-'),f.rule+' in client code',f.path)
    if (/-axe-\d+\.json$/.test(name)) for (const f of read(name)) add('a11y/'+f.id,f.help,f.target,['serious','critical'].includes(f.impact) ? 'error' : 'warning')
  }
  return {version:'2.1.0',$schema:'https://json.schemastore.org/sarif-2.1.0.json',
    runs:[{tool:{driver:{name:'test-my-app',informationUri:'https://github.com/mridungeorge/testmyapp',rules:[...new Set(results.map(r=>r.ruleId))].map(id=>({id}))}},results}]}
}
function html(report,dir) {
  let budget=6*1024*1024
  const picture=name=>{
    try {
      const bytes=fs.readFileSync(path.join(dir,name))
      if (bytes.length>400*1024 || bytes.length>budget) return '<p class="m">'+esc(name)+' (saved beside this report)</p>'
      budget-=bytes.length
      return '<figure><img alt="'+esc(name)+'" src="data:image/png;base64,'+bytes.toString('base64')+'"><figcaption>'+esc(name)+'</figcaption></figure>'
    } catch { return '' }
  }
  const tone={pass:'ok',explored:'ok',fail:'bad'}
  const cases=report.results.map(r=>'<details class="'+(tone[r.state] || 'wait')+'"'+(r.state==='fail' ? ' open' : '')+'><summary><b>'+esc(r.state.toUpperCase())+'</b> '+esc(r.id)+
    ' <span class="m">'+esc(r.driver)+' · '+(r.steps || 0)+' steps · '+(r.ms || 0)+' ms</span></summary><p>'+esc(r.observed)+'</p>'+
    (r.independent ? '<p class="m">Independent check · '+esc(r.independent)+'</p>' : '')+
    (r.attachments || []).filter(a=>a.endsWith('.png')).slice(0,4).map(picture).join('')+
    '<p class="m">'+(r.attachments || []).filter(a=>!a.endsWith('.png')).map(esc).join(' · ')+'</p></details>').join('\n')
  const queue=report.queue.map(q=>'<li><b>'+esc(q.id)+'</b> '+esc(q.reason)+' <span class="m">'+esc(JSON.stringify(q.detail ?? '').slice(0,160))+'</span></li>').join('\n')
  const n=s=>report.results.filter(r=>r.state===s).length
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>QA run '+esc(report.build)+'</title>'+
    '<style>body{font:16px/1.5 system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem;color:#1b1f24}h1{margin-bottom:.2rem}.m{color:#5b6470;font-size:.85rem}'+
    'details{border:1px solid #d0d7de;border-left-width:6px;border-radius:.4rem;padding:.5rem .8rem;margin:.5rem 0}.ok{border-left-color:#1a7f37}.bad{border-left-color:#cf222e}'+
    '.wait{border-left-color:#9a6700}img{max-width:100%;border:1px solid #d0d7de}figure{margin:.6rem 0}li{margin:.3rem 0}'+
    '.v{display:inline-block;padding:.2rem .7rem;border-radius:1rem;color:#fff;background:'+(report.decision==='HOLD' ? '#cf222e' : report.decision==='INCOMPLETE' ? '#9a6700' : '#1a7f37')+'}</style>'+
    '<h1>QA run <span class="v">'+esc(report.decision)+'</span></h1><p class="m">Build '+esc(report.build)+' · '+esc(report.origin || 'no web origin')+' · run '+esc(report.run)+' · started '+esc(report.started)+
    (report.runner ? ' · runner '+esc(report.runner) : '')+'</p><p>'+n('pass')+' passed · '+n('fail')+' failed · '+
    report.results.filter(r=>!['pass','fail','explored'].includes(r.state)).length+' blocked or unverified · '+n('explored')+' explored · '+report.queue.length+' follow-ups</p>'+
    '<h2>Cases</h2>'+cases+'<h2>Follow-ups</h2><ol>'+queue+'</ol>'+
    '<p class="m">This page covers the cases in this run only. Reconcile it with the full product map before a release decision.</p></html>\n'
}
module.exports={junit,sarif,html,esc}
