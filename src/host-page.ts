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
<select id="tool" aria-label="Tool"></select><input id="targs" placeholder='{}' size="28" aria-label="Arguments"><button id="trun">Run</button>
<select id="preset" aria-label="Preset"><option value="">presets</option></select><button id="psave" title="Save these arguments as a preset for this tool">Save</button><button id="pdel" title="Delete the selected preset">Delete</button></div>
<div class="tabs"><button data-t="calls" class="on">Tool calls</button><button data-t="diag">Diagnostics</button><button data-t="model">To the model</button></div>
<div id="calls" class="log"></div><div id="diag" class="log" hidden></div><div id="model" class="log" hidden></div></div>
<script>
var f=document.getElementById('f'),mode='inline',tools=[],lastRun=null,loadedBuild=0,pageMode='vite',pageUri=null
var qs=new URLSearchParams(location.search),strict=qs.get('strict')==='1'
var $=function(id){return document.getElementById(id)}
$('strict').checked=strict
if(pageMode==='server')$('strict').parentNode.hidden=true
$('strict').onchange=function(){qs.set('strict',this.checked?'1':'0');location.search=qs.toString()}
function log(id,t,cls){var e=$(id);var d=document.createElement('div');if(cls)d.className=cls;d.textContent=new Date().toLocaleTimeString()+'  '+t;e.appendChild(d);e.scrollTop=e.scrollHeight}
document.querySelectorAll('[data-t]').forEach(function(b){b.onclick=function(){document.querySelectorAll('[data-t]').forEach(function(x){x.classList.toggle('on',x===b)});['calls','diag','model'].forEach(function(k){$(k).hidden=k!==b.dataset.t})}})
function ctx(){return{theme:$('theme').value,displayMode:mode,availableDisplayModes:['inline','fullscreen'],platform:'web',userAgent:'mcp-app-kit-dev',locale:navigator.language,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone}}
function post(m){m.jsonrpc='2.0';f.contentWindow&&f.contentWindow.postMessage(m,'*')}
$('theme').onchange=function(){document.documentElement.className=this.value==='dark'?'dark':'';post({method:'ui/notifications/host-context-changed',params:ctx()})}
function setMode(m){mode=m;document.body.classList.toggle('full',m==='fullscreen');$('fs').textContent=m==='fullscreen'?'Exit fullscreen':'Fullscreen';post({method:'ui/notifications/host-context-changed',params:ctx()})}
$('fs').onclick=function(){setMode(mode==='fullscreen'?'inline':'fullscreen')}
$('reload').onclick=load
// Strict = what real hosts do: the built single file in an opaque-origin frame.
// Off = the live dev page, same origin, so HMR and devtools work normally.
function load(){
  f.style.height='160px'
  // page: 'server': the ui:// page the tool points at, read from the server, always sandboxed like a host.
  if(pageMode==='server'){
    if(!pageUri){log('diag','no tool on the server points at a ui:// page','bad');return}
    fetch('/__mcp/resource?uri='+encodeURIComponent(pageUri)).then(function(r){return r.text().then(function(t){return{r:r,t:t}})}).then(function(x){
      if(!x.r.ok){log('diag',x.t,'bad');return}
      f.setAttribute('sandbox','allow-scripts');f.removeAttribute('src');f.srcdoc=x.t;log('diag','page from the server: '+pageUri,'m')
    })
    return
  }
  if(!strict){f.removeAttribute('srcdoc');f.setAttribute('sandbox','allow-scripts allow-same-origin');f.src='/?_='+Date.now();return}
  fetch('/__mcp/built').then(function(r){return r.text().then(function(t){return{r:r,t:t}})}).then(function(x){
    if(!x.r.ok){log('diag','strict sandbox: '+x.t,'bad');return}
    loadedBuild=Math.max(loadedBuild,Number(x.r.headers.get('x-build')||0))
    f.setAttribute('sandbox','allow-scripts');f.removeAttribute('src');f.srcdoc=x.t;log('diag','strict sandbox: running build '+loadedBuild,'m')
  })
}
// Each save rebuilds the page; reload the strict frame when a newer build lands.
if(strict&&window.EventSource){new EventSource('/__mcp/build-events').onmessage=function(ev){
  var b=JSON.parse(ev.data)
  if(!b.ok){log('diag','rebuild failed: '+b.error,'bad');return}
  if(b.n>loadedBuild)load()
}}
function callTool(name,args){
  var t0=performance.now()
  return fetch('/__mcp/call',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:name,arguments:args})})
    .then(function(r){return r.json().then(function(j){return{r:r,j:j}})}).then(function(x){
      var ms=Math.round(performance.now()-t0)
      if(!x.r.ok){log('calls',name+'  '+x.j.message,'bad');throw new Error(x.j.message)}
      log('calls',name+' '+JSON.stringify(args).slice(0,100)+'  '+ms+'ms  '+(x.j.isError?'ERROR':'ok'),x.j.isError?'bad':'ok');return x.j})
}
// Arguments: the last ones used per tool, and named presets, kept in this browser.
function store(k,v){try{if(v===undefined)return JSON.parse(localStorage.getItem('mcp-app-kit:'+k)||'{}');localStorage.setItem('mcp-app-kit:'+k,JSON.stringify(v))}catch(e){return{}}}
function defaults(t){var o={},p=t&&t.inputSchema&&t.inputSchema.properties||{};for(var k in p)if(p[k]&&p[k].default!==undefined)o[k]=p[k].default;return o}
function showPresets(){
  var tool=$('tool').value,ps=store('presets')[tool]||{},sel=$('preset')
  sel.replaceChildren();var o=document.createElement('option');o.value='';o.textContent=Object.keys(ps).length?'presets':'no presets';sel.appendChild(o)
  Object.keys(ps).sort().forEach(function(n){var o=document.createElement('option');o.value=n;o.textContent=n;sel.appendChild(o)})
}
function pickTool(){
  var tool=$('tool').value,last=store('last')[tool]
  var t=tools.filter(function(x){return x.name===tool})[0]
  $('targs').value=last!==undefined?last:JSON.stringify(defaults(t))
  showPresets()
}
$('tool').onchange=function(){var all=store('last');all[':tool']=this.value;store('last',all);pickTool()}
$('preset').onchange=function(){var ps=store('presets')[$('tool').value]||{};if(this.value&&ps[this.value]!==undefined)$('targs').value=ps[this.value]}
$('psave').onclick=function(){
  var tool=$('tool').value;if(!tool)return
  try{JSON.parse($('targs').value||'{}')}catch(e){log('calls','arguments are not valid JSON','bad');return}
  var name=prompt('Preset name for '+tool,$('preset').value||'');if(!name)return
  var all=store('presets');(all[tool]=all[tool]||{})[name]=$('targs').value||'{}';store('presets',all);showPresets();$('preset').value=name
}
$('pdel').onclick=function(){var tool=$('tool').value,n=$('preset').value;if(!n)return;var all=store('presets');if(all[tool])delete all[tool][n];store('presets',all);showPresets()}
fetch('/__mcp/info').then(function(r){return r.json()}).then(function(i){
  tools=i.tools||[]
  $('srv').textContent='tools: '+i.server+(i.error?'  ('+i.error+')':'')
  if(i.error)log('calls',i.error,'bad')
  var sel=$('tool');tools.forEach(function(t){var o=document.createElement('option');o.value=t.name;o.textContent=t.name+(t.mock?'  [mock]':'')+(t.ui&&t.ui.resourceUri?'  [ui]':'');sel.appendChild(o)})
  var want=store('last')[':tool'];if(want&&tools.some(function(t){return t.name===want}))sel.value=want
  if(tools.length)pickTool()
  if(pageMode==='server'){
    var ui=tools.filter(function(t){return t.ui&&t.ui.resourceUri})[0];pageUri=ui?ui.ui.resourceUri:null
    load()
  }
})
function toolUri(name){var t=tools.filter(function(x){return x.name===name})[0];return t&&t.ui&&t.ui.resourceUri||null}
$('trun').onclick=function(){
  var name=$('tool').value,args={}
  try{args=JSON.parse($('targs').value||'{}')}catch(e){log('calls','arguments are not valid JSON','bad');return}
  var all=store('last');all[name]=$('targs').value;store('last',all)
  post({method:'ui/notifications/tool-input',params:{arguments:args}})
  var uri=pageMode==='server'?toolUri(name):null
  callTool(name,args).then(function(r){
    lastRun={args:args,result:r}
    // A tool with another page: load that page; it gets this run once it says it's initialized.
    if(uri&&uri!==pageUri){pageUri=uri;load();return}
    post({method:'ui/notifications/tool-result',params:r})
  },function(){})
}
$('targs').onkeydown=function(e){if(e.key==='Enter')$('trun').click()}
function download(contents){
  (contents||[]).forEach(function(c){
    var r=c.resource||c,name=decodeURIComponent(String(r.uri||c.name||'download').split('/').pop())||'download'
    if(!r.text&&!r.blob){log('model','download link: '+(r.uri||c.uri));return}
    var data=r.blob?Uint8Array.from(atob(r.blob),function(ch){return ch.charCodeAt(0)}):r.text
    var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:r.mimeType||'application/octet-stream'}));a.download=name;a.click()
    log('model','download: '+name)
  })
}
window.addEventListener('message',function(ev){
  if(ev.source!==f.contentWindow)return
  var m=ev.data;if(!m||m.jsonrpc!=='2.0'||m.method===undefined)return
  var p=m.params||{}
  if(m.method==='mcp-app-kit/notifications/escape'){if(mode==='fullscreen')setMode('inline');return}
  if(m.method==='mcp-app-kit/notifications/diagnostic'){log('diag',p.kind+': '+p.message+(p.url?'  '+p.url:''),'bad');return}
  if(m.method==='ui/notifications/size-changed'){if(mode==='inline')f.style.height=Math.max(40,p.height)+'px';return}
  // After a reload (a save in either mode), hand the app the last run again so it isn't empty.
  if(m.method==='ui/notifications/initialized'){if(lastRun){post({method:'ui/notifications/tool-input',params:{arguments:lastRun.args}});post({method:'ui/notifications/tool-result',params:lastRun.result})}return}
  if(m.method==='notifications/message'){log('diag','app log ['+p.level+']: '+(typeof p.data==='string'?p.data:JSON.stringify(p.data)),p.level==='error'?'bad':'m');return}
  if(m.method==='ui/notifications/request-teardown'){log('model','the app asked to close');post({id:'teardown-'+Date.now(),method:'ui/resource-teardown',params:{}});return}
  if(m.id===undefined)return
  function ok(r){post({id:m.id,result:r})}function bad(msg,code){post({id:m.id,error:{code:code||-32000,message:msg}})}
  if(m.method==='ui/initialize')return ok({protocolVersion:'2026-01-26',hostInfo:{name:'mcp-app-kit-dev',version:'0.2.0'},
    hostCapabilities:{openLinks:{},downloadFile:{},serverTools:{},logging:{},updateModelContext:{text:{},structuredContent:{}},message:{text:{}}},hostContext:ctx()})
  if(m.method==='ui/request-display-mode'){setMode(p.mode==='fullscreen'?'fullscreen':'inline');return ok({mode:mode})}
  if(m.method==='ui/update-model-context'){log('model','context: '+((p.content&&p.content[0]&&p.content[0].text)||'')+(p.structuredContent?'  '+JSON.stringify(p.structuredContent):''));return ok({})}
  if(m.method==='ui/message'){log('model','message: '+((p.content&&p.content[0]&&p.content[0].text)||JSON.stringify(p)));return ok({})}
  if(m.method==='ui/open-link'){log('model','open link: '+p.url);return ok({})}
  if(m.method==='ui/download-file'){download(p.contents);return ok({})}
  if(m.method==='tools/list')return ok({tools:tools.map(function(t){return{name:t.name,inputSchema:t.inputSchema||{type:'object'}}})})
  if(m.method!=='tools/call')return bad('method not found: '+m.method,-32601)
  callTool(p.name,p.arguments||{}).then(ok,function(e){bad(e.message)})
})
if(pageMode==='vite')load()
</script>`
