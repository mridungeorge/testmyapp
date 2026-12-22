'use strict'
// Passive checks shared by the browser runner: client-side secrets, page audits and text similarity.
const rules=[
  ['Stripe live key',/\b[sr]k_live_[0-9a-zA-Z_]{10,}/],
  ['AWS access key',/\bAKIA[0-9A-Z]{16}\b/],
  ['Google API key',/\bAIza[0-9A-Za-z_-]{35}\b/],
  ['GitHub token',/\b(?:gh[pousr]_[0-9A-Za-z]{36,}|github_pat_[0-9A-Za-z_]{40,})/],
  ['Slack token',/\bxox[baprs]-[0-9A-Za-z-]{10,}/],
  ['Anthropic key',/\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI key',/\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/],
  ['Private key',/-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ['Database URL with password',/\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s"'`/]+:[^@\s"'`]+@/]
]
function elevated(token) {
  try { return /"role"\s*:\s*"service_role"/.test(Buffer.from(token.split('.')[1],'base64url').toString('utf8')) }
  catch { return false }
}
// Returns redacted findings. The full match is never kept.
function secrets(bodies) {
  const found=[]
  for (const [where,text] of bodies) {
    for (const [rule,pattern] of rules) {
      const m=text.match(pattern)
      if (m) found.push({path:where,rule,sample:m[0].slice(0,8)+'…'})
    }
    for (const m of text.matchAll(/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g)) {
      if (elevated(m[0])) { found.push({path:where,rule:'Service role token',sample:m[0].slice(0,8)+'…'}); break }
    }
  }
  return found
}
function exposed(route,text) {
  if (route==='/.env') return /^[A-Z][A-Z0-9_]*=.+/m.test(text) && !/<html/i.test(text)
  if (route==='/.git/config') return /\[core\]/.test(text)
  return false
}
function similar(a,b) {
  const words=s=>new Set(s.toLowerCase().split(/\W+/).filter(w=>w.length>2))
  const x=words(a), y=words(b)
  if (!x.size || !y.size) return 0
  let both=0
  for (const w of x) if (y.has(w)) both++
  return both/(x.size+y.size-both)
}
// Runs inside the page. Keep it self-contained.
function pageAudit() {
  // checkVisibility also leaves out fully transparent content and anything inside a closed details element.
  const seen=n=>{ if (n.checkVisibility && !n.checkVisibility({contentVisibilityAuto:true,opacityProperty:true})) return false; const r=n.getBoundingClientRect(); return r.width>0 && r.height>0 && getComputedStyle(n).visibility==='visible' }
  const brief=n=>(n.outerHTML || '').replace(/\s+/g,' ').slice(0,90)
  const out={names:[],placeholders:[],filler:[],overlap:[],targets:[],clipped:[],slop:[]}
  const named=n=>{
    const ref=(n.getAttribute('aria-labelledby') || '').split(/\s+/).map(id=>document.getElementById(id)?.textContent || '').join(' ')
    return (n.getAttribute('aria-label') || ref || n.labels?.[0]?.innerText || n.innerText || n.querySelector?.('img[alt]')?.alt ||
      n.getAttribute('title') || (['submit','button','reset'].includes(n.type) ? n.value : '') || '').trim()
  }
  const controls=[...document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=link]')].filter(seen)
  for (const n of controls) {
    if (named(n)) continue
    if (n.getAttribute('placeholder')) out.placeholders.push(brief(n))
    else out.names.push(brief(n))
  }
  const text=document.body ? document.body.innerText : ''
  for (const [label,re] of [['Lorem ipsum text',/lorem ipsum|dolor sit amet/i],['Placeholder person',/\b(john|jane) doe\b/i],
    ['Placeholder email',/\b(test@test\.com|user@example\.com|email@example\.com)\b/i],['Unfinished marker',/\b(coming soon|todo:|placeholder text|your text here)\b/i]]) {
    const m=text.match(re)
    if (m) out.filler.push(label+' · '+m[0])
  }
  for (const a of document.querySelectorAll('a[href="#"],a[href^="javascript:"]')) if (seen(a)) out.filler.push('Link goes nowhere · '+(a.innerText.trim().slice(0,40) || brief(a)))
  for (const i of document.querySelectorAll('img')) if (/placehold\.co|via\.placeholder|picsum\.photos|placekitten|dummyimage/.test(i.src)) out.filler.push('Placeholder image · '+new URL(i.src).hostname)
  const layer=n=>{ for (let e=n;e && e!==document.body;e=e.parentElement) if (['fixed','sticky'].includes(getComputedStyle(e).position) || e.matches('dialog,[role=dialog],[popover]')) return e; return null }
  const boxes=controls.map(n=>[n,n.getBoundingClientRect()]).filter(([,r])=>r.width>2 && r.height>2)
  for (let i=0;i<boxes.length;i++) for (let j=i+1;j<boxes.length;j++) {
    const [a,p]=boxes[i], [b,q]=boxes[j]
    // Floating panels and sticky cards are meant to cover what is behind them.
    if (layer(a)!==layer(b)) continue
    if (a.contains(b) || b.contains(a) || a.closest('label')?.contains(b) || b.closest('label')?.contains(a)) continue
    const w=Math.min(p.right,q.right)-Math.max(p.left,q.left), h=Math.min(p.bottom,q.bottom)-Math.max(p.top,q.top)
    if (w>4 && h>4) out.overlap.push((named(a) || brief(a)).slice(0,40)+' overlaps '+(named(b) || brief(b)).slice(0,40))
  }
  // Inline text links and native form fields are exempt, as in WCAG 2.5.8.
  if (document.documentElement.clientWidth<500) for (const [n,r] of boxes) {
    if ((r.width<24 || r.height<24) && !['input','select','textarea'].includes(n.localName) && getComputedStyle(n).display!=='inline') out.targets.push((named(n) || brief(n)).slice(0,40)+' is '+Math.round(r.width)+'x'+Math.round(r.height))
  }
  for (const n of document.querySelectorAll('h1,h2,h3,p,span,td,th,li,button,a,label')) {
    if (!seen(n) || !n.childNodes.length || [...n.children].length) continue
    const s=getComputedStyle(n)
    // Text kept for screen readers is clipped to a pixel on purpose.
    if (n.clientWidth>2 && !/inset\(50%|rect\(/.test(s.clipPath+s.clip) && n.scrollWidth>n.clientWidth+1 && ['hidden','clip'].includes(s.overflowX) && s.textOverflow!=='ellipsis') out.clipped.push(n.innerText.trim().slice(0,40))
  }
  // Signs of a generic generated design. Written for this runner, informed by Hallmark (MIT) and Unslop by Damir Sokolovsky (CC BY 4.0).
  // One sign means little. A brand may use any of them on purpose, so the slop audit fails only on three or more.
  const signs=new Map(), sign=(name,example)=>{ if (!signs.has(name)) signs.set(name,name+' · '+String(example).trim().replace(/\s+/g,' ').slice(0,60)) }
  const brush=Object.assign(document.createElement('canvas'),{width:1,height:1}).getContext('2d',{willReadFrequently:true}), mixed=new Map()
  const colour=text=>{
    if (mixed.has(text)) return mixed.get(text)
    brush.clearRect(0,0,1,1); brush.fillStyle='#000'; brush.fillStyle=text; brush.fillRect(0,0,1,1)
    const [r,g,b,a]=brush.getImageData(0,0,1,1).data, hi=Math.max(r,g,b), lo=Math.min(r,g,b), d=hi-lo
    const hue=!d ? 0 : hi===r ? 60*(((g-b)/d+6)%6) : hi===g ? 60*((b-r)/d+2) : 60*((r-g)/d+4)
    const c={hue,vivid:a>60 && hi>70 && d/hi>.35}
    mixed.set(text,c)
    return c
  }
  const colours=text=>(text.match(/(?:rgba?|hsla?|oklch|oklab|lch|lab|color)\([^()]*\)|#[0-9a-f]{3,8}/gi) || []).map(colour).filter(c=>c.vivid)
  const emoji=/\p{Emoji_Presentation}|\uFE0F/u, capitals=[]
  for (const n of [...document.body.querySelectorAll('*')].slice(0,6000)) {
    if (!seen(n) || n.closest('svg')) continue
    const s=getComputedStyle(n), r=n.getBoundingClientRect(), own=[...n.childNodes].filter(c=>c.nodeType===3).map(c=>c.data).join('').trim()
    if (s.backgroundImage.includes('gradient(')) {
      const hues=colours(s.backgroundImage).map(c=>c.hue)
      if ((s.backgroundClip || s.webkitBackgroundClip)==='text') { if (hues.length>1) sign('Gradient text',n.innerText) }
      else if (r.width*r.height>1500 && hues.some(h=>h>235 && h<335) && Math.max(...hues)-Math.min(...hues)>18) sign('Purple or blue-to-pink gradient',n.innerText || n.className || n.localName)
    }
    // A glow has no offset, a wide blur and a vivid colour.
    for (const layer of s.boxShadow.split(/,(?![^(]*\))/)) {
      const px=layer.replace(/\([^)]*\)/g,'').match(/-?[\d.]+px/g)
      if (px && !parseFloat(px[0]) && !parseFloat(px[1]) && parseFloat(px[2])>=12 && !/inset/.test(layer) && colours(layer).length) sign('Coloured glow',n.innerText || n.localName)
    }
    if (own && emoji.test(own) && (n.closest('nav,button,a,h1,h2,h3,label,li,[role=button]') || own.replace(/\p{Emoji_Presentation}|\uFE0F|\s/gu,'').length<3)) sign('Emoji used as an icon',n.innerText)
    if (own.length>2 && parseFloat(s.fontSize)<=14 && parseFloat(s.letterSpacing)>=parseFloat(s.fontSize)*.05 && (s.textTransform==='uppercase' || (own===own.toUpperCase() && /[A-Z]{3}/.test(own)))) capitals.push(own)
  }
  if (capitals.length>2) sign('Small tracked capitals',capitals.slice(0,3).join(', '))
  const top=document.querySelector('h1'), above=top && top.previousElementSibling
  if (above && seen(above) && above.innerText && above.innerText.length<60) {
    const badge=[above,...above.querySelectorAll('*')].find(n=>{ const h=n.getBoundingClientRect().height; return h>0 && h<48 && parseFloat(getComputedStyle(n).borderRadius)>=h/2-1 })
    if (badge) sign('Badge above the headline',above.innerText)
  }
  for (const box of document.querySelectorAll('div,ul,section')) {
    const cards=[...box.children]
    if (cards.length<3 || cards.length>4 || !seen(box)) continue
    const same=cards.every(c=>Math.abs(c.offsetWidth-cards[0].offsetWidth)<3 && Math.abs(c.offsetTop-cards[0].offsetTop)<3 && c.offsetWidth<box.offsetWidth/2)
    const iconFirst=cards.every(c=>{ const h=c.querySelector('h2,h3,h4'); if (!h) return false; const lead=c.innerText.trim().slice(0,3); const i=c.querySelector('svg,img'); return emoji.test(lead) || (i && i.getBoundingClientRect().height<=64 && i.getBoundingClientRect().bottom<=h.getBoundingClientRect().top+4) })
    if (same && iconFirst) { sign('Three matching icon cards',cards.map(c=>c.querySelector('h2,h3,h4').innerText).join(', ')); break }
  }
  for (const a of document.getAnimations ? document.getAnimations() : []) if (a.effect?.getTiming().iterations===Infinity && /pulse|ping|glow|float|bounce|shimmer/i.test(a.animationName || '') &&
    !a.effect.target?.closest('[role=status],[role=progressbar],[aria-busy=true]')) sign('Endless decorative motion',a.animationName)
  const hype=text.match(/\b(supercharge|seamless(?:ly)?|effortless(?:ly)?|unleash|game[- ]chang(?:er|ing)|revolutioni[sz]e|next[- ]generation|cutting[- ]edge|world[- ]class|robust|elevate your|unlock the)\b/gi)
  if (hype && new Set(hype.map(h=>h.toLowerCase())).size>1) sign('Hype words',[...new Set(hype.map(h=>h.toLowerCase()))].join(', '))
  const claim=text.match(/\b(?:trusted|loved|used) by (?:over |more than )?[\d,.]+[k+m]*\+? \w+/i)
  if (claim) sign('Unsourced popularity claim',claim[0])
  const order=['Purple or blue-to-pink gradient','Gradient text','Coloured glow','Emoji used as an icon','Small tracked capitals','Badge above the headline','Three matching icon cards','Endless decorative motion','Hype words','Unsourced popularity claim']
  out.slop=order.filter(k=>signs.has(k)).map(k=>signs.get(k))
  for (const k of Object.keys(out)) out[k]=[...new Set(out[k])].slice(0,20)
  return out
}
const labels={names:'Control has no accessible name',placeholders:'Placeholder is used as the only label',filler:'Placeholder or unfinished content',
  overlap:'Controls overlap',targets:'Touch target is smaller than 24 pixels',clipped:'Text is cut off',slop:'Looks like a generic AI design'}
module.exports={secrets,exposed,similar,pageAudit,labels}
