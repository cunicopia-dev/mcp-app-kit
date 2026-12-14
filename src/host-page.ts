/** The dev host: runs the app in a sandboxed iframe and plays the host side of the protocol. */
export const HOST_PAGE = String.raw`<!doctype html><meta charset="utf-8"><title>mcp-app-kit dev host</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{--bg:#f6f7f9;--fg:#1b1f24;--line:#d9dde2;--mute:#5d6670;--acc:#0f8b8d}
.dark{--bg:#16191d;--fg:#e6e9ed;--line:#343a42;--mute:#9aa3ad}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:13px/1.4 system-ui,sans-serif}
header{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px 12px;border-bottom:1px solid var(--line)}
header b{margin-right:8px}button,select,input{font:inherit;color:inherit;background:transparent;border:1px solid var(--line);border-radius:6px;padding:3px 8px}
button{cursor:pointer}button.on{background:var(--acc);border-color:var(--acc);color:#fff}
#stage{border-bottom:1px solid var(--line);padding:12px}iframe{display:block;width:100%;border:0;outline:1px dashed var(--line);background:transparent}
.full #stage{position:fixed;inset:0;z-index:5;background:var(--bg);padding:0}.full iframe{height:100%!important;outline:0}
#panel{padding:8px 12px}.tabs{display:flex;gap:4px;margin-bottom:6px}
.log{font:12px ui-monospace,monospace;max-height:260px;overflow:auto;border:1px solid var(--line);border-radius:6px;padding:6px;white-space:pre-wrap}
.row{display:flex;gap:6px;margin:6px 0;flex-wrap:wrap;align-items:center}.bad{color:#c0392b}.ok{color:#2f855a}.m{color:var(--mute)}
</style>
<header><b>mcp-app-kit dev host</b><span id="srv" class="m"></span><span style="flex:1"></span>
<select id="theme" aria-label="Theme"><option>light</option><option>dark</option></select>
<button id="fs">Fullscreen</button><button id="reload">Reload app</button>
<label class="m"><input type="checkbox" id="strict"> strict sandbox</label></header>
<div id="stage"><iframe id="f" title="app"></iframe></div>
<div id="panel">
<div class="row"><span class="m">Run a tool as the model would, and send its input and result to the app:</span>
<select id="tool" aria-label="Tool"></select><input id="targs" placeholder='{"sides":6}' size="28" aria-label="Arguments"><button id="trun">Run</button></div>
<div class="tabs"><button data-t="calls" class="on">Tool calls</button><button data-t="diag">Diagnostics</button><button data-t="model">To the model</button></div>
<div id="calls" class="log"></div><div id="diag" class="log" hidden></div><div id="model" class="log" hidden></div></div>
<script>
var f=document.getElementById('f'),mode='inline'
var qs=new URLSearchParams(location.search)
document.getElementById('strict').checked=qs.get('strict')==='1'
document.getElementById('strict').onchange=function(){qs.set('strict',this.checked?'1':'0');location.search=qs.toString()}
function log(id,t,cls){var e=document.getElementById(id);var d=document.createElement('div');if(cls)d.className=cls;d.textContent=new Date().toLocaleTimeString()+'  '+t;e.appendChild(d);e.scrollTop=e.scrollHeight}
document.querySelectorAll('[data-t]').forEach(function(b){b.onclick=function(){document.querySelectorAll('[data-t]').forEach(function(x){x.classList.toggle('on',x===b)});['calls','diag','model'].forEach(function(k){document.getElementById(k).hidden=k!==b.dataset.t})}})
function ctx(){return{theme:document.getElementById('theme').value,displayMode:mode,availableDisplayModes:['inline','fullscreen'],platform:'web',userAgent:'mcp-app-kit-dev',locale:navigator.language,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone}}
function post(m){m.jsonrpc='2.0';f.contentWindow&&f.contentWindow.postMessage(m,'*')}
document.getElementById('theme').onchange=function(){document.documentElement.className=this.value==='dark'?'dark':'';post({method:'ui/notifications/host-context-changed',params:ctx()})}
function setMode(m){mode=m;document.body.classList.toggle('full',m==='fullscreen');document.getElementById('fs').textContent=m==='fullscreen'?'Exit fullscreen':'Fullscreen';post({method:'ui/notifications/host-context-changed',params:ctx()})}
document.getElementById('fs').onclick=function(){setMode(mode==='fullscreen'?'inline':'fullscreen')}
document.getElementById('reload').onclick=load
// Strict = what real hosts do: the built single file in an opaque-origin frame.
// Off = the live dev page, same origin, so HMR and devtools work normally.
function load(){
  f.style.height='160px'
  if(qs.get('strict')!=='1'){f.removeAttribute('srcdoc');f.setAttribute('sandbox','allow-scripts allow-same-origin');f.src='/?_='+Date.now();return}
  fetch('/__mcp/built').then(function(r){return r.text().then(function(t){return{r:r,t:t}})}).then(function(x){
    if(!x.r.ok){log('diag','strict sandbox: '+x.t,'bad');return}
    f.setAttribute('sandbox','allow-scripts');f.removeAttribute('src');f.srcdoc=x.t;log('diag','strict sandbox: running the last build','m')
  })
}
function callTool(name,args){
  var t0=performance.now()
  return fetch('/__mcp/call',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:name,arguments:args})})
    .then(function(r){return r.json().then(function(j){return{r:r,j:j}})}).then(function(x){
      var ms=Math.round(performance.now()-t0)
      if(!x.r.ok){log('calls',name+'  '+x.j.message,'bad');throw new Error(x.j.message)}
      log('calls',name+' '+JSON.stringify(args).slice(0,100)+'  '+ms+'ms  '+(x.j.isError?'ERROR':'ok'),x.j.isError?'bad':'ok');return x.j})
}
fetch('/__mcp/info').then(function(r){return r.json()}).then(function(i){
  document.getElementById('srv').textContent='server: '+i.server+(i.error?'  ('+i.error+')':'')
  var sel=document.getElementById('tool');(i.tools||[]).forEach(function(t){var o=document.createElement('option');o.value=t.name;o.textContent=t.name+(t.ui&&t.ui.resourceUri?'  [ui]':'');sel.appendChild(o)})
})
document.getElementById('trun').onclick=function(){
  var name=document.getElementById('tool').value,args={}
  try{args=JSON.parse(document.getElementById('targs').value||'{}')}catch(e){log('calls','arguments are not valid JSON','bad');return}
  post({method:'ui/notifications/tool-input',params:{arguments:args}})
  callTool(name,args).then(function(r){post({method:'ui/notifications/tool-result',params:r})},function(){})
}
window.addEventListener('message',function(ev){
  if(ev.source!==f.contentWindow)return
  var m=ev.data;if(!m||m.jsonrpc!=='2.0'||m.method===undefined)return
  var p=m.params||{}
  if(m.method==='mcp-app-kit/notifications/escape'){if(mode==='fullscreen')setMode('inline');return}
  if(m.method==='mcp-app-kit/notifications/diagnostic'){log('diag',p.kind+': '+p.message+(p.url?'  '+p.url:''),'bad');return}
  if(m.method==='ui/notifications/size-changed'){if(mode==='inline')f.style.height=Math.max(40,p.height)+'px';return}
  if(m.id===undefined)return
  function ok(r){post({id:m.id,result:r})}function bad(msg,code){post({id:m.id,error:{code:code||-32000,message:msg}})}
  if(m.method==='ui/initialize')return ok({protocolVersion:'2026-01-26',hostInfo:{name:'mcp-app-kit-dev',version:'0.1.0'},hostCapabilities:{},hostContext:ctx()})
  if(m.method==='ui/request-display-mode'){setMode(p.mode==='fullscreen'?'fullscreen':'inline');return ok({mode:mode})}
  if(m.method==='ui/update-model-context'){log('model','context: '+((p.content&&p.content[0]&&p.content[0].text)||JSON.stringify(p)));return ok({})}
  if(m.method==='ui/message'){log('model','message: '+((p.content&&p.content[0]&&p.content[0].text)||JSON.stringify(p)));return ok({})}
  if(m.method==='ui/open-link'){log('model','open link: '+p.url);return ok({})}
  if(m.method!=='tools/call')return bad('method not found: '+m.method,-32601)
  callTool(p.name,p.arguments||{}).then(ok,function(e){bad(e.message)})
})
load()
</script>`
