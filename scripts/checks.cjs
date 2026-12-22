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
  const seen=n=>{ const r=n.getBoundingClientRect(); return r.width>0 && r.height>0 && getComputedStyle(n).visibility==='visible' }
  const brief=n=>(n.outerHTML || '').replace(/\s+/g,' ').slice(0,90)
  const out={names:[],placeholders:[],filler:[],overlap:[],targets:[],clipped:[]}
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
  const boxes=controls.map(n=>[n,n.getBoundingClientRect()])
  for (let i=0;i<boxes.length;i++) for (let j=i+1;j<boxes.length;j++) {
    const [a,p]=boxes[i], [b,q]=boxes[j]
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
    if (n.scrollWidth>n.clientWidth+1 && ['hidden','clip'].includes(s.overflowX) && s.textOverflow!=='ellipsis') out.clipped.push(n.innerText.trim().slice(0,40))
  }
  for (const k of Object.keys(out)) out[k]=[...new Set(out[k])].slice(0,20)
  return out
}
const labels={names:'Control has no accessible name',placeholders:'Placeholder is used as the only label',filler:'Placeholder or unfinished content',
  overlap:'Controls overlap',targets:'Touch target is smaller than 24 pixels',clipped:'Text is cut off'}
module.exports={secrets,exposed,similar,pageAudit,labels}
