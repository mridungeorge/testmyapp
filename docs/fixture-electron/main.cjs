'use strict'
// Minimal Electron window for the desktop driver test. No network, no files.
const {app,BrowserWindow}=require('electron')
const page='<!doctype html><html lang="en"><title>Desk notes</title><h1>Desk notes</h1><label>Title<input id="t"></label>'+
  '<button id="s">Keep</button><output id="o"></output><script>s.onclick=()=>{o.textContent="Kept "+t.value}</script></html>'
app.whenReady().then(()=>{
  const win=new BrowserWindow({width:900,height:640,webPreferences:{sandbox:false}})
  win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(page))
})
app.on('window-all-closed',()=>app.quit())
