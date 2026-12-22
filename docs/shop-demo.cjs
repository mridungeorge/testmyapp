'use strict'
// Find seven planted defects, then prove the repaired build twice. Needs Playwright and Chromium. Nothing leaves this machine.
const fs=require('node:fs')
const path=require('node:path')
const {start,plan}=require('./shop.cjs')
const {run,retest}=require('../scripts/run.cjs')
async function demo(dir) {
  fs.mkdirSync(dir,{mode:0o700})
  const at=name=>path.join(dir,name)
  const stop=s=>{s.close();s.closeAllConnections()}
  let shop=await start()
  const port=Number(new URL(shop.origin).port)
  let found,before
  try {
    console.log('\nExplore the broken shop')
    found=await run({build:'discovery',origin:shop.origin,sandbox:true,screenshots:true,tests:[
      {id:'desktop',driver:'web',explore:true,path:'/',width:900,height:608,depth:1,forms:'validate'},
      {id:'phone',driver:'web',explore:true,path:'/',device:'Pixel 7',depth:1}]},at('explore'))
    for(const q of found.queue.filter(q=>!/^(Verify control|Inspect|Repeated|Check validation|Secret found|Exploration budget)/.test(q.reason)))
      console.log('  -',q.reason)
    console.log('\nRun the plan on build shop-1')
    before=await run(plan(shop.origin,'shop-1'),at('before'))
  } finally { stop(shop.server) }
  shop=await start({fixed:true,port})
  try {
    console.log('\nRetest on the repaired build shop-2')
    const after=await retest(plan(shop.origin,'shop-2'),at('before'),at('after'))
    return {found,before,after}
  } finally { stop(shop.server) }
}
module.exports={demo}
if(require.main===module) {
  const dir=process.argv[2]
  if(!dir || fs.existsSync(dir)) { console.error('Use node docs/shop-demo.cjs NEW_DIRECTORY'); process.exitCode=2 }
  else demo(dir).then(r=>{ console.log('\nOpen '+path.join(dir,'before','report.html')); if(r.after.decision!=='FIXES VERIFIED TWICE') process.exitCode=1 })
}
