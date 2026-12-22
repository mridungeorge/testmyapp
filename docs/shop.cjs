'use strict'
// A small shop with seven planted defects, and the same shop with them fixed. Synthetic data only.
// Used by docs/shop-demo.cjs and the recording in the README. Run with --fixed to serve the repaired build.
const http=require('node:http')
const style=`*{box-sizing:border-box}body{font:17px/1.5 system-ui,sans-serif;margin:0;color:#1d2433;background:#f6f4ef}
header{display:flex;gap:1.4rem;flex-wrap:wrap;align-items:center;padding:1rem 2rem;background:#fff;border-bottom:1px solid #e3dfd5}
header b{font-size:1.2rem;margin-right:auto}a{color:#0b5c4a}main{max-width:64rem;margin:0 auto;padding:1.6rem 2rem}
h1{font-size:2.1rem;line-height:1.15;margin:.4rem 0 1rem}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(13rem,1fr));gap:1rem}
.card{background:#fff;border:1px solid #e3dfd5;border-radius:.7rem;padding:1.1rem}.pot{height:7rem;border-radius:.5rem;margin-bottom:.8rem}
form{background:#fff;border:1px solid #e3dfd5;border-radius:.7rem;padding:1.2rem;margin-top:1.2rem;display:flex;gap:.8rem;flex-wrap:wrap;align-items:end}
label{display:grid;gap:.2rem;font-size:.95rem}input{font:inherit;padding:.55rem .7rem;border:1px solid #9aa3a0;border-radius:.4rem;max-width:100%}
button{font:inherit;padding:.6rem 1.1rem;border:0;border-radius:.4rem;background:#0b5c4a;color:#fff}.big{font-size:2.6rem;font-weight:700;margin:0}
.banner{background:#f3d9a4;border-radius:.7rem;padding:1rem;margin-bottom:1rem}`
function start({fixed=false,port=0}={}) {
  const orders=[]
  const page=(title,body)=>'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>'+title+'</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+
    style+'</style></head><body><header><b>Fern &amp; Clay</b><a href="/">Shop</a><a href="/dashboard">Dashboard</a><a href="/billing">Billing</a><a href="/help">Help</a>'+
    // Defect 1: the admin page is linked and open to everyone.
    (fixed?'':'<a href="/admin">Admin</a>')+'</header><main>'+body+'</main></body></html>'
  const pots=[['Tall planter','$48','#c8795a'],['Low bowl','$32','#6f8f7a'],['Wall pot','$26','#d9b06a']].map(([n,p,c])=>
    '<div class="card"><div class="pot" style="background:'+c+'"></div><b>'+n+'</b><br>'+p+'</div>').join('')
  const home=page('Shop','<h1>Pots for small balconies</h1>'+
    // Defect 2: a fixed-width banner pushes the page sideways on a phone.
    '<div class="banner"'+(fixed?'':' style="width:760px"')+'>Free delivery on orders over $60 this week</div><div class="grid">'+pots+'</div><form id="f">'+
    // Defect 3: the only label is a placeholder.
    (fixed?'<label>Email<input type="email" name="email" required></label>':'<input name="email" placeholder="Email">')+'<button>Place order</button><output id="o"></output></form><script>'+
    // Defect 4: the page says the order was placed and never sends it.
    (fixed?'f.onsubmit=async e=>{e.preventDefault();const r=await fetch("/api/orders",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:f.email.value})});o.textContent=r.ok?"Order placed":"Could not place the order"}'
      :'f.onsubmit=e=>{e.preventDefault();o.textContent="Order placed"}')+'</script>')
  // Defect 5: the revenue figure is typed into the page.
  const dashboard=page('Dashboard','<h1>This week</h1><div class="card"><p class="big" data-testid="revenue">'+(fixed?'':'$48,210')+'</p>Revenue</div>'+
    (fixed?'<script>fetch("/api/stats").then(r=>r.json()).then(d=>{document.querySelector("[data-testid=revenue]").textContent=d.revenue})</script>':''))
  // Defect 6: a live-looking payment key in client code. Synthetic, and joined here so that scanners ignore this file.
  const billing=page('Billing','<h1>Billing</h1><div class="card">Card payments are on.</div>'+(fixed?'':'<script>const paymentKey="'+'sk_'+'live_'+'synthetic0shop0key00001'+'"</script>'))
  const server=http.createServer(async(req,res)=>{
    const send=(status,body,type='text/html')=>{res.writeHead(status,{'content-type':type,'cache-control':'no-store'});res.end(body)}
    const json=(status,data)=>send(status,JSON.stringify(data),'application/json')
    if(req.url==='/favicon.ico') return send(204,'')
    if(req.url==='/') return send(200,home)
    if(req.url==='/dashboard') return send(200,dashboard)
    if(req.url==='/billing') return send(200,billing)
    // Defect 7: the Help link in every header leads nowhere.
    if(req.url==='/help' && fixed) return send(200,page('Help','<h1>Help</h1><p>Orders leave the studio within two days.</p>'))
    if(req.url==='/admin') return fixed?json(401,{error:'Sign in'}):send(200,page('Admin','<h1>Customers</h1><div class="card">Sample Customer · sample@example.invalid · card ending 0000</div>'))
    if(req.url==='/api/stats') return json(200,{revenue:'$1,204'})
    if(req.url==='/api/orders' && req.method==='POST'){
      let data=''
      for await(const chunk of req) data+=chunk
      try { orders.push(JSON.parse(data).email) } catch { return json(400,{error:'Invalid order'}) }
      return json(201,{ok:true})
    }
    if(req.url==='/api/orders/latest') return json(200,{email:orders.at(-1) ?? null})
    send(404,page('Not found','<h1>Page not found</h1>'))
  })
  return new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',()=>resolve({server,origin:'http://127.0.0.1:'+server.address().port})))
}
const size={width:900,height:608}
const plan=(origin,build)=>({build,origin,sandbox:true,allowWrites:true,screenshots:true,timeout:5000,tests:[
  {id:'order.saved',driver:'web',...size,path:'/',steps:[['fill','textbox','Email','qa@example.invalid'],['click','button','Place order'],['visible','text','Order placed']],
    readback:{path:'/api/orders/latest',fields:{email:'qa@example.invalid'}}},
  {id:'revenue.real',driver:'web',...size,path:'/dashboard',steps:[['sourced','testid','revenue','/api/stats']]},
  {id:'admin.closed',driver:'api',path:'/admin',status:401},
  {id:'billing.secrets',driver:'web',...size,path:'/billing',steps:[['visible','heading','Billing']]},
  {id:'help.opens',driver:'web',...size,path:'/help',steps:[['visible','heading','Help']]},
  {id:'phone.fits',driver:'web',path:'/',device:'Pixel 7',steps:[['fits']]},
  {id:'form.labels',driver:'web',...size,path:'/',steps:[['audit','placeholders']]}]})
module.exports={start,plan}
if(require.main===module) start({fixed:process.argv.includes('--fixed'),port:Number(process.env.PORT) || 0}).then(({origin})=>console.log(origin))
