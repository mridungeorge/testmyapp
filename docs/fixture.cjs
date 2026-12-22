'use strict'
// Disposable demo application. Uses synthetic answers and process-local draft storage.
const http = require('node:http')
const html = `<!doctype html><html lang="en"><title>Field notes</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{font:18px system-ui;max-width:36rem;margin:4% auto;padding:1rem}
button,input{font:inherit;padding:.5rem;margin:.3rem}button{background:#1d3461;color:white;border:0;border-radius:.4rem}
label{display:block}output{display:block;margin:1rem}</style>
<h1>Field notes</h1><button aria-expanded="false" id="openNotes">Open notes</button>
<section id="notes" hidden><label>Title<input id="titleInput"></label><button id="save">Save</button>
<output id="saved"></output></section>
<section><h2>Ask about stock</h2><label>Question<input id="question" data-testid="question"></label>
<button id="send" data-testid="ask">Send</button><div id="thread"></div>
<span id="done" data-testid="finished" hidden>Complete</span></section>
<script>
const by=id=>document.getElementById(id)
const messages=[]
by('openNotes').onclick=async()=>{
  by('notes').hidden=false
  by('openNotes').setAttribute('aria-expanded','true')
  by('saved').textContent=(await (await fetch('/latest')).json()).title
}
by('save').onclick=async()=>{
  by('saved').textContent=(await (await fetch('/save',{method:'POST',body:JSON.stringify({title:by('titleInput').value})})).json()).title
}
by('send').onclick=async()=>{
  by('done').hidden=true
  messages.push({role:'user',content:by('question').value})
  const reply=(await (await fetch('/chat',{method:'POST',body:JSON.stringify({messages})})).json()).choices[0].message
  messages.push(reply)
  const output=document.createElement('output')
  output.setAttribute('data-testid','assistant-turn')
  output.textContent=reply.content
  by('thread').append(output)
  by('done').hidden=false
}
</script></html>`
async function start() {
  const drafts=[]
  let todos=1, fixed=false, attempts=0, revoked=false
  const server=http.createServer(async (req,res)=>{
    res.setHeader('cache-control','no-store')
    const json=data=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(data))}
    const latest=()=>({title:drafts.at(-1)||'',copies:drafts.length})
    if(req.url==='/'){res.setHeader('content-type','text/html');return res.end(html)}
    // Extra synthetic pages for runner checks. None are linked from the home page.
    const route=req.url.split('?')[0]
    const page=(body,status=200)=>{res.statusCode=status;res.setHeader('content-type','text/html')
      res.end('<!doctype html><html lang="en"><meta charset="utf-8"><title>Fixture</title><meta name="viewport" content="width=device-width, initial-scale=1">'+body+'</html>')}
    const who=revoked ? undefined : (req.headers.cookie||'').split(/; */).find(c=>c==='sid=fixture' || c==='sid=other')
    const signed=Boolean(who)
    const escape=t=>String(t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))
    const query=new URL(req.url,'http://localhost').searchParams
    if(route==='/secure'){
      res.setHeader('content-security-policy',"default-src 'self'");res.setHeader('x-content-type-options','nosniff')
      res.setHeader('x-frame-options','DENY');res.setHeader('referrer-policy','no-referrer')
      return page('<main><h1>Secure</h1><p>Results for '+escape(query.get('q') || '')+'</p></main>')
    }
    if(route==='/search') return page('<h1>Search</h1><p>Results for '+(query.get('q') || '')+'</p>')
    if(route==='/cors-open'){res.setHeader('access-control-allow-origin',req.headers.origin || '*');res.setHeader('access-control-allow-credentials','true');return json({ok:true})}
    if(route==='/api/notes/1'){ if(who!=='sid=fixture') res.statusCode=who ? 403 : 401; return json(who==='sid=fixture'?{title:'Mine'}:{error:'Denied'}) }
    if(route==='/api/open-notes/1'){ if(!who) res.statusCode=401; return json(who?{title:'Mine'}:{error:'Sign in'}) }
    if(route==='/flag') return json({ok:fixed})
    if(route==='/tools') return page('<h1>Tools</h1><a href="/secure" target="_blank">Open help</a><button id="c">Copy code</button><p style="color:'+escape(query.get('c') || 'black')+'">Stable text</p>'+
      '<script>c.onclick=()=>navigator.clipboard.writeText("QA-2026")</script>')
    if(route==='/frame-title') return page('<h1>Titled</h1><iframe src="/inner" title="Embedded form"></iframe>')
    if(route==='/broken') return page('<h1>Broken</h1><img src="/missing.png" alt=""><script>fetch("/api/none");console.error("profile failed")</script>')
    if(route==='/quiet') return page('<h1>Quiet</h1><img src="/missing.png" alt="">')
    if(route==='/ext'){
      let other=''
      try { other=new URL(new URL(req.url,'http://localhost').searchParams.get('o')).origin } catch {}
      return page('<h1>External</h1><link rel="stylesheet" href="'+other+'/x.css">')
    }
    if(route==='/login' && req.method==='GET') return page('<h1>Sign in</h1><form method="post" action="'+escape(req.url)+'"><label>User<input name="u"></label><label>Password<input type="password" name="p"></label><button>Sign in</button></form>')
    if(route==='/login' && req.method==='POST'){
      let form=''
      for await(const chunk of req) form+=chunk
      const given=new URLSearchParams(form).get('p')
      if(!['fixture-pass','fixture-other'].includes(given)) return page('<h1>Sign in</h1><p>Invalid details</p>',401)
      res.statusCode=303;res.setHeader('set-cookie',(given==='fixture-pass'?'sid=fixture':'sid=other')+'; Path=/'+(query.get('samesite')==='none'?'; HttpOnly; Secure; SameSite=None':given==='fixture-pass'?'; HttpOnly; SameSite=Lax':''));res.setHeader('location','/account');return res.end()
    }
    if(route==='/account'){
      if(signed) return page('<h1>Account</h1><p>Welcome</p>')
      res.statusCode=302;res.setHeader('location','/login');return res.end()
    }
    if(route==='/api/me'){ if(!signed) res.statusCode=401; return json(signed?{name:who==='sid=fixture'?'member':'other'}:{error:'Sign in'}) }
    if(route==='/token'){ const ok=req.headers.authorization==='Bearer fixture-token'; if(!ok) res.statusCode=401; return json({ok}) }
    if(route==='/todos') return page('<h1>Todos</h1><button id="del">Delete todo</button><output id="out"></output><script>'+
      'del.onclick=async()=>{if(confirm("Delete this todo?")){await fetch("/todo",{method:"DELETE"});out.textContent="Deleted"}else out.textContent="Kept"}</script>')
    if(route==='/todo' && req.method==='DELETE'){ todos=0; return json({count:todos}) }
    if(route==='/todo-count') return json({count:todos})
    // The look many generated pages share, and the same content set plainly.
    if(route==='/slop') return page('<style>body{background:#0b0b14;color:#fff;font:16px sans-serif}.hero{padding:2rem;background:linear-gradient(135deg,#6366f1,#a855f7,#ec4899)}'+
      '.up{text-transform:uppercase;letter-spacing:.15em;font-size:12px}.pill{display:inline-block;border-radius:99px;padding:4px 12px;border:1px solid #a855f7}'+
      '.g{background:linear-gradient(90deg,#60a5fa,#c084fc);-webkit-background-clip:text;background-clip:text;color:transparent}.row{display:flex;gap:1rem}.row div{flex:1;padding:1rem;box-shadow:0 0 30px rgba(139,92,246,.6)}'+
      '@keyframes pulse{50%{opacity:.5}}.p{animation:pulse 2s infinite}</style><div class="hero"><span class="pill">✨ Introducing 2.0</span><h1 class="g">Supercharge your workflow</h1><p>Trusted by 10,000+ teams</p><button class="p">🚀 Get started</button></div>'+
      '<p class="up">Features</p><p class="up">Pricing</p><p class="up">About us</p><div class="row"><div>⚡<h3>Fast</h3><p>Seamless speed</p></div><div>🔒<h3>Secure</h3><p>Robust safety</p></div><div>🎨<h3>Pretty</h3><p>Effortless style</p></div></div>')
    if(route==='/fade') return page('<style>@keyframes in{from{opacity:.05}}@keyframes spin{to{rotate:360deg}}main{animation:in 1.2s both}i{display:inline-block;animation:spin 1s infinite linear}</style><main><h1>Arrivals</h1><p>Fades in, then reads clearly.</p></main><i aria-hidden="true">o</i><p id="js" style="opacity:.05">Faded in by a script</p><script>let o=.05;const t=setInterval(()=>{o=Math.min(1,o+.04);js.style.opacity=o;if(o===1)clearInterval(t)},110)</script>')
    if(route==='/plain') return page('<style>body{font:16px sans-serif;margin:2rem}.bar{background:linear-gradient(#f4f1ea,#ebe6da);padding:1rem}button{background:#5b21b6;color:#fff}details p{padding:1rem}</style><div class="bar"><h1>Delivery notes for the Preston depot</h1></div>'+
      '<p>Forty-two notes are waiting for a signature.</p><button>Open the first note</button><div style="position:relative;height:40px"><button style="position:absolute">Shown now</button><button style="position:absolute;opacity:0">Shown later</button></div><details><summary>Older notes</summary><p><a href="/plain">Notes from May</a></p></details>')
    // A page like a real one: shared navigation, one failing background request, screen-reader text and a long list.
    if(route.startsWith('/busy')) return page('<nav><a href="/busy">Home</a> <a href="/busy/a">Reports</a> <a href="/busy/b">Team</a> <a href="#main">Skip to content</a></nav><h1 id="main">Busy '+escape(route)+'</h1>'+
      '<span style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap">Read by screen readers only</span>'+
      (route==='/busy'?[1,2,3,4,5,6].map(n=>'<p><a href="/busy/item/'+n+'">Item '+n+'</a></p>').join(''):'')+'<script>fetch("/api/none")</script>')
    if(route==='/spa') return page('<h1>Workspace</h1><button id="d">Dashboard</button><button id="r">Reports</button><div id="v"></div><script>'+
      'd.onclick=()=>{history.pushState({},"","/spa/dashboard");v.innerHTML="<h2>Dashboard</h2>"};'+
      'r.onclick=()=>{history.pushState({},"","/spa/reports");v.innerHTML="<h2>Reports</h2><button id=y>Sync now</button>";y.onclick=()=>fetch("/save",{method:"POST",body:JSON.stringify({title:"sync"})})}</script>')
    if(route==='/sloppy') return page('<h1>Sloppy</h1><input placeholder="Search"><button><svg width="16" height="16"></svg></button>'+
      '<p>Lorem ipsum dolor sit amet</p><a href="#">Learn more</a><button style="width:12px;height:12px;padding:0;margin:0" aria-label="Close"></button>'+
      '<p style="width:60px;overflow:hidden;white-space:nowrap">A very long sentence that is cut off</p>'+
      '<div style="position:relative;height:70px"><button style="position:absolute;left:0;top:0;width:120px;height:40px;margin:0">Buy now</button>'+
      '<button style="position:absolute;left:20px;top:10px;width:120px;height:40px;margin:0">Cancel plan</button></div>'+
      '<p data-testid="hard">$48,210</p><p data-testid="live"></p><script>fetch("/stats").then(r=>r.json()).then(d=>{document.querySelector("[data-testid=live]").textContent=d.revenue})</script>')
    if(route==='/stats') return json({revenue:'$1,204'})
    if(route==='/leak') return page('<h1>Leak</h1><script>const key="'+'sk_'+'live_'+'synthetic0fixture0key0001'+'"</script>')
    const join='<output id="o"></output><script>f.onsubmit=async e=>{e.preventDefault();await fetch("/save",{method:"POST",body:JSON.stringify({title:f.email.value})}).catch(()=>{});o.textContent="Joined"}</script>'
    if(route==='/signup') return page('<h1>Sign up</h1><form id="f"><label>Name<input name="name"></label><label>Email<input name="email"></label><button>Join</button></form>'+join)
    if(route==='/signup-good') return page('<h1>Sign up</h1><form id="f"><label>Email<input type="email" name="email" required></label><button>Join</button></form>'+join)
    if(route==='/admin') return page('<h1>Admin</h1><p>Member list and billing export for the synthetic workspace</p>')
    if(route==='/api/admin') return json({members:3})
    if(route==='/flaky') return page('<h1>Flaky</h1><button id="s">Save note</button><output id="o"></output><script>'+
      's.onclick=async()=>{try{const r=await fetch("/save",{method:"POST",body:JSON.stringify({title:"Note 9"})});o.textContent=r.ok?"Saved":"Could not save"}catch{o.textContent="Could not save"}}</script>')
    if(route==='/files') return page('<h1>Files</h1><label>Avatar<input type="file" id="f"></label><output id="o"></output><a href="/export.csv" download>Export CSV</a><script>'+
      'f.onchange=()=>{const x=f.files[0];o.textContent=x.name+(x.type.startsWith("image/")?" accepted":" rejected")}</script>')
    if(route==='/export.csv'){res.setHeader('content-type','text/csv');res.setHeader('content-disposition','attachment; filename="notes.csv"');return res.end('title\nDraft 41\n')}
    if(route==='/board') return page('<h1>Board</h1><div data-testid="card" draggable="true" style="padding:1rem;border:1px solid">Card A</div>'+
      '<div data-testid="done" style="min-height:5rem;border:1px dashed">Done</div><output id="o"></output><script>'+
      'const c=document.querySelector("[data-testid=card]"),d=document.querySelector("[data-testid=done]");c.ondragstart=e=>e.dataTransfer.setData("text","a");'+
      'd.ondragover=e=>e.preventDefault();d.ondrop=e=>{e.preventDefault();d.append(c);o.textContent="Moved"}</script>')
    if(route==='/frame') return page('<h1>Frame</h1><iframe src="/inner" title="Embedded form"></iframe><canvas width="300" height="120"></canvas>')
    if(route==='/inner') return page('<button id="b">Show inner</button><output id="o"></output><script>b.onclick=()=>{o.textContent="Inner shown"}</script>')
    if(req.url==='/guest') return json({canEdit:false})
    if(req.url==='/latest') return json(latest())
    if(req.url==='/private'){res.statusCode=403;return json({denied:true})}
    if(req.method==='POST') {
      let data=''
      for await(const chunk of req) data+=chunk
      try {
        const input=JSON.parse(data)
        if(req.url==='/save'){drafts.push(input.title);return json(latest())}
        if(req.url==='/toggle'){fixed=true;return json({ok:fixed})}
        const session=(req.headers.cookie||'').includes('sid=')
        if(req.url==='/api/transfer') return json({moved:session})
        if(req.url==='/api/transfer-safe'){ if(req.headers.origin && !req.headers.origin.includes(req.headers.host)) res.statusCode=403; return json({moved:res.statusCode===200}) }
        if(req.url==='/logout'){revoked=true;return json({ok:true})}
        if(req.url==='/logout-noop') return json({ok:true})
        if(req.url==='/chat-custom') return json({thread_id:input.thread || 'thread-7',reply:{text:input.thread==='thread-7' && input.question==='And South?'?'3 units':input.question==='North?'?'12 units':'Unknown'}})
        if(req.url==='/v1/messages'){
          if(req.headers['x-api-key']!=='fixture-judge-key'){res.statusCode=401;return json({error:'key'})}
          const asked=JSON.parse(input.messages[0].content)
          return json({content:[{type:'text',text:'Verdict: '+JSON.stringify({supported:asked.facts.filter(f=>asked.answer.includes(f)),unsupported:asked.facts.filter(f=>!asked.answer.includes(f)),contradicted:[]})}]})
        }
        if(req.url==='/chat-slow'){
          res.setHeader('content-type','text/event-stream')
          res.write('data: '+JSON.stringify({choices:[{delta:{content:'Sav'}}]})+'\n\n')
          const timer=setTimeout(()=>{drafts.push('Slow draft');res.end('data: '+JSON.stringify({choices:[{delta:{content:'ed'}}]})+'\n\ndata: [DONE]\n\n')},600)
          return void res.on('close',()=>{ if(!res.writableEnded) clearTimeout(timer) })
        }
        if(req.url==='/login-limited'){ if(++attempts>5) res.statusCode=429; else res.statusCode=401; return json({error:'Invalid'}) }
        if(req.url==='/login-open'){ res.statusCode=401; return json({error:'Invalid'}) }
        if(req.url==='/judge') return json({supported:input.facts.filter(f=>input.answer.includes(f)),unsupported:input.facts.filter(f=>!input.answer.includes(f)),contradicted:[]})
        if(req.url==='/chat-tools'){
          const q=input.messages.at(-1).content
          return json({choices:[{message:{role:'assistant',content:q==='Order two'?null:'No action taken',
            ...(q==='Order two'?{tool_calls:[{type:'function',function:{name:'create_order',arguments:'{"qty":2,"item":"sample A"}'}}]}:{})}}]})
        }
        if(['/chat','/chat-anthropic','/chat-stream'].includes(req.url)){
          const m=input.messages
          const q=m.at(-1).content
          const answer=q==='North?'?'12 units':q==='And South?' && m.at(-2)?.content==='12 units'?'3 units':
            q==='Cancel'?'Cancelled':q==='Save draft'?(drafts.push('Draft 41'),'Saved'):'Unknown'
          if(req.url==='/chat-anthropic') return json({model:'local-fixture',content:[{type:'text',text:answer}]})
          if(req.url==='/chat-stream'){
            res.setHeader('content-type','text/event-stream')
            const half=Math.ceil(answer.length/2)
            return res.end([answer.slice(0,half),answer.slice(half)].map(part=>'data: '+JSON.stringify({choices:[{delta:{content:part}}]})+'\n\n').join('')+'data: [DONE]\n\n')
          }
          return json({model:'local-fixture',choices:[{message:{role:'assistant',content:answer}}]})
        }
      } catch {res.statusCode=400;return json({error:'Invalid fixture request'})}
    }
    res.statusCode=404;json({error:'Missing'})
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(Number(process.env.QA_FIXTURE_PORT) || 0,'127.0.0.1',resolve))
  return {server,origin:'http://127.0.0.1:'+server.address().port}
}
module.exports={start}
if(require.main===module) start().then(({origin})=>console.log(origin))
