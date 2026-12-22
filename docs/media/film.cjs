'use strict'
// Film the README recordings from the files docs/shop-demo.cjs leaves behind. Needs Playwright, Chromium and ffmpeg.
//   node docs/shop-demo.cjs RUN_DIR > RUN.txt && node docs/media/film.cjs RUN_DIR RUN.txt
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {execFileSync}=require('node:child_process')
const {chromium}=require('playwright')
const [dir,log]=process.argv.slice(2)
const png=f=>{ const p=path.join(dir,f); return fs.existsSync(p) ? 'data:image/png;base64,'+fs.readFileSync(p).toString('base64') : null }
const text=fs.readFileSync(log,'utf8')
const part=(from,to)=>text.slice(text.indexOf(from)+from.length,to ? text.indexOf(to) : undefined).trim().split('\n')
const explored=part('Explore the broken shop','Run the plan on'), first=part('Run the plan on build shop-1','Retest on'), again=part('Retest on the repaired build shop-2','Open ')
const cases=first.filter(l=>l.startsWith('FAIL')).map(l=>l.split(' ')[1])
if(cases.length!==7 || !again.includes('FIXES VERIFIED TWICE')) throw Error('Unexpected demo output')
const say={'order.saved':'It says “Order placed”. The server never got it.','revenue.real':'The revenue figure is typed into the page.','admin.closed':'Customer details, no sign-in needed.',
  'billing.secrets':'Looks fine. A live payment key is in the page source.','help.opens':'The Help link goes to a missing page.','phone.fits':'The banner runs off the side of a phone.','form.labels':'The email field has no real label.'}
const shot=(run,id)=>png(run+'/'+id+'-failure.png') || png(run+'/'+id+'-final.png')
const scenes=[]
const add=(stage,secs,image,note,line,extra={})=>scenes.push({stage,secs,image,note,line,...extra})
const screens=JSON.parse(fs.readFileSync(path.join(dir,'explore/desktop-screens.json')))
const finds=[...new Set(explored.filter(l=>l.startsWith('  -') || l.startsWith('- ')).map(l=>l.replace(/^\s*- /,'')))]
screens.forEach((s,i)=>add(0,.8,png('explore/desktop-'+s.id+'.png'),'Opening '+s.route,finds[i] && '- '+finds[i]))
add(0,1.4,png('explore/phone-screen1.png'),'Same shop on a phone',finds.slice(screens.length).map(f=>'- '+f).join('\n') || null,{phone:true})
for(const id of cases) add(1,1.45,id==='admin.closed' ? png('explore/desktop-'+screens.find(s=>s.route==='/admin').id+'.png') : shot('before',id),say[id],first.find(l=>l.startsWith('FAIL '+id)),{phone:id==='phone.fits',missing:'/help returned 404'})
add(1,1.3,'keep','Seven checks, seven real problems.','HOLD')
for(const id of cases) add(2,.7,shot('after/run-2',id),'Repaired build, both runs passed.',again.find(l=>l.startsWith('FIXED '+id)),{phone:id==='phone.fits',missing:id==='admin.closed' ? '/admin now returns 401' : ''})
add(2,3,'keep','Each fix passed twice on the new build.','FIXES VERIFIED TWICE')
let at=0
for(const s of scenes) { s.at=at; at+=s.secs; if(s.image==='keep') { const p=scenes[scenes.indexOf(s)-1]; s.image=p.image; s.phone=p.phone; s.missing=p.missing } }
const html=`<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;width:1100px;height:600px;background:#0b0e14;color:#f3f5f9;font-family:Inter,sans-serif;overflow:hidden}
#view{position:absolute;left:28px;top:28px;width:560px;height:408px;border-radius:10px;overflow:hidden;background:#141922;border:1px solid #2b3342}
#view i{display:block;height:28px;border-bottom:1px solid #2b3342;padding:9px 12px}#view i b{display:inline-block;width:9px;height:9px;border-radius:9px;background:#3a4456;margin-right:6px}
#pic{height:379px;background-repeat:no-repeat;background-position:top center;display:grid;place-items:center;font-size:24px;color:#ff8a7a;font-weight:600}
#note{position:absolute;left:28px;top:456px;width:560px;font-size:21px;font-weight:500;line-height:1.35}
#term{position:absolute;left:612px;top:28px;width:460px;height:476px;border-radius:10px;background:#141922;border:1px solid #2b3342;padding:20px;font:14.5px/1.45 "DejaVu Sans Mono",monospace;white-space:pre-wrap;overflow:hidden}
#term p{margin:0 0 8px;color:#a9b3c3}#term .bad b{color:#ff8a7a}#term .good b{color:#45d699}#term .end{font-size:19px;margin-top:14px}#term b{font-weight:700}
#bar{position:absolute;left:28px;right:28px;bottom:26px;display:grid;grid-template-columns:repeat(3,1fr);gap:14px}#bar div{border-top:3px solid #2b3342;padding-top:9px;font-size:16px;color:#7d889a;position:relative}
#bar .on{color:#f3f5f9;font-weight:600}#bar u{position:absolute;left:0;top:-3px;height:3px;background:#5aa2ff}</style>
<div id="view"><i><b></b><b></b><b></b></i><div id="pic"></div></div><div id="note"></div><div id="term"></div>
<div id="bar"><div>Explore on its own<u></u></div><div>Run the plan<u></u></div><div>Retest the fix, twice<u></u></div></div>
<script>const S=${JSON.stringify(scenes)};const cmd=['Explore the broken shop','Run the plan on build shop-1','Retest on the repaired build shop-2']
const esc=t=>t.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));let shown=-1
window.draw=t=>{let n=S.findIndex(s=>t<s.at+s.secs);if(n<0)n=S.length-1;const s=S[n]
 document.querySelectorAll('#bar div').forEach((d,i)=>{const g=S.filter(x=>x.stage===i),a=g[0].at,b=g.at(-1).at+g.at(-1).secs;d.className=i===s.stage?'on':'';d.querySelector('u').style.width=Math.max(0,Math.min(1,(t-a)/(b-a)))*100+'%'})
 if(n===shown)return;shown=n
 pic.style.backgroundImage=s.image?'url('+s.image+')':'none';pic.style.backgroundSize=s.phone?'290px auto':'560px auto';pic.style.backgroundColor=s.image?(s.phone?'#141922':'#f6f4ef'):'#141922'
 pic.style.color=s.stage===2?'#45d699':'#ff8a7a';pic.textContent=s.image?'':s.missing;note.textContent=s.note
 term.innerHTML='<p style="color:#f3f5f9">'+cmd[s.stage]+'</p>'+S.slice(0,n+1).filter(x=>x.stage===s.stage&&x.line).map(x=>{
  const m=/^(FAIL|FIXED|HOLD|FIXES VERIFIED TWICE)\\b ?([\\s\\S]*)/.exec(x.line);const l=m?'<b>'+m[1]+'</b> '+esc(m[2].length>76?m[2].slice(0,75)+'…':m[2]):esc(x.line)
  return '<p class="'+(m&&/^FI/.test(m[1])?'good':'bad')+(m&&!m[2]?' end':'')+'">'+l+'</p>'}).join('')}</script>`
async function film(name,page,seconds,frame,fps=10) {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'film-'))
  const count=Math.round(seconds*fps)
  for(let i=0;i<count;i++) { await frame(i/fps); await page.screenshot({path:path.join(tmp,String(i).padStart(4,'0')+'.png')}) }
  execFileSync('ffmpeg',['-v','error','-y','-framerate',String(fps),'-i',path.join(tmp,'%04d.png'),'-filter_complex',
    '[0]split[a][b];[a]palettegen=max_colors=160:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle','assets/'+name+'.gif'])
  fs.rmSync(tmp,{recursive:true,force:true})
}
;(async()=>{
  const browser=await chromium.launch()
  const page=await browser.newPage({viewport:{width:1100,height:600}})
  await page.setContent(html)
  await film('demo',page,at,t=>page.evaluate(t=>draw(t),t))
  await page.screenshot({path:'assets/demo-still.png'})
  const report=await browser.newPage({viewport:{width:1000,height:560}})
  await report.goto(pathToFileURL(path.resolve(dir,'before/report.html')).href)
  const stops=await report.evaluate(()=>[0,...[...document.querySelectorAll('details')].slice(0,3).map(d=>d.getBoundingClientRect().top+scrollY-14)])
  await report.screenshot({path:'assets/report-still.png'})
  // Hold at the top and at each failure, and glide between them.
  const ease=t=>t<.5 ? 4*t*t*t : 1-Math.pow(-2*t+2,3)/2
  const step=2.4
  await film('report',report,step*stops.length,t=>report.evaluate(y=>scrollTo(0,y),(()=>{ const i=Math.min(stops.length-1,Math.floor(t/step)), u=(t-i*step-1.6)/.8
    return i===stops.length-1 || u<=0 ? stops[i] : stops[i]+(stops[i+1]-stops[i])*ease(u) })()),12)
  await browser.close()
})().catch(e=>{console.error(e);process.exitCode=1})
