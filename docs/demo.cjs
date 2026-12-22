'use strict'
// No external services, AI calls or files outside the fresh output directory.
const {start}=require('./fixture.cjs')
const {run}=require('../scripts/run.cjs')
const fs=require('node:fs')
const path=require('node:path')

async function main() {
  const [dir,mode]=process.argv.slice(2)
  if (!dir || (mode && mode!=='--browser')) throw Error('usage')
  const {server,origin}=await start()
  try {
    const turns=[{ask:'North?',numbers:[12]},{ask:'And South?',exact:'3 units'}]
    const saved={path:'/latest',fields:{copies:1,title:'Draft 41'}}
    const tests=[
      {driver:'api',id:'guest',path:'/guest',fields:{canEdit:false},headers:{'cache-control':'no-store'}},
      {driver:'api',id:'denied',path:'/private',status:403,fields:{denied:true}},
      {driver:'chat',id:'followup',path:'/chat',provider:'sandbox',turns},
      {driver:'chat',id:'cancel',path:'/chat',provider:'sandbox',
        turns:[{ask:'Cancel',exact:'Cancelled',readback:{path:'/latest',fields:{copies:0}}}]}
    ]
    if (mode) {
      tests.push({driver:'web',id:'desktop',path:'/',steps:[['click','button','Open notes'],['fill','label','Title','Draft 41'],
        ['click','button','Save'],['visible','text','Draft 41'],['reload'],['click','button','Open notes'],['visible','text','Draft 41']],readback:saved},
      {driver:'web',id:'mobileViewport',path:'/',width:390,height:844,provider:'sandbox',input:'question',send:'ask',
        reply:'assistant-turn',complete:'finished',turns})
    } else {
      tests.push({driver:'chat',id:'save',path:'/chat',provider:'sandbox',turns:[{ask:'Save draft',exact:'Saved'}],readback:saved})
    }
    const plan={origin,build:'notes-fixture-v1',allowWrites:true,sandbox:true,screenshots:true,tests}
    const report=await run(plan,dir)
    fs.writeFileSync(path.join(dir,'plan.json'),JSON.stringify(plan,null,2)+'\n',{flag:'wx',mode:0o600})
    if(report.decision!=='PLANNED CHECKS PASSED') process.exitCode=1
  } finally { server.close();server.closeAllConnections() }
}
main().catch(()=>{console.error('Use node docs/demo.cjs NEW_DIRECTORY [--browser] with a fresh path and Node 22+');process.exitCode=2})
