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
  const server=http.createServer(async (req,res)=>{
    res.setHeader('cache-control','no-store')
    const json=data=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(data))}
    const latest=()=>({title:drafts.at(-1)||'',copies:drafts.length})
    if(req.url==='/'){res.setHeader('content-type','text/html');return res.end(html)}
    if(req.url==='/guest') return json({canEdit:false})
    if(req.url==='/latest') return json(latest())
    if(req.url==='/private'){res.statusCode=403;return json({denied:true})}
    if(req.method==='POST') {
      let data=''
      for await(const chunk of req) data+=chunk
      try {
        const input=JSON.parse(data)
        if(req.url==='/save'){drafts.push(input.title);return json(latest())}
        if(req.url==='/chat'){
          const m=input.messages
          const q=m.at(-1).content
          const answer=q==='North?'?'12 units':q==='And South?' && m.at(-2)?.content==='12 units'?'3 units':
            q==='Cancel'?'Cancelled':q==='Save draft'?(drafts.push('Draft 41'),'Saved'):'Unknown'
          return json({model:'local-fixture',choices:[{message:{role:'assistant',content:answer}}]})
        }
      } catch {res.statusCode=400;return json({error:'Invalid fixture request'})}
    }
    res.statusCode=404;json({error:'Missing'})
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  return {server,origin:'http://127.0.0.1:'+server.address().port}
}
module.exports={start}
if(require.main===module) start().then(({origin})=>console.log(origin))
