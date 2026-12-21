/* lookout: MCP server settings. Loaded only in Access & security. */
(() => {
const {call}=window.LOOKOUT_CALL, {esc,ago}=window.LOOKOUT_KIT;
const shell=document.createElement('div');
shell.id='mcpShell';
shell.innerHTML=`<dialog id="mc-wizard" aria-labelledby="mc-heading"><div class="card dlgc">
  <div class="whead">
    <div class="step"><span id="mc-progress"></span><button class="exit" data-do="exit" aria-label="Close"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="m5 5 10 10M15 5 5 15"/></svg></button></div>
    <h2 id="mc-heading" tabindex="-1"></h2>
  </div>
  <div id="mc-content" class="wbody"></div>
  <div id="mcpError" role="alert"></div><div id="mc-copyDock"></div>
  <div class="abar" id="mc-actions"></div>
</div></dialog>
<dialog id="mc-dlg" aria-labelledby="mc-dlgT" aria-describedby="mc-dlgB"><div class="card dlgc">
  <h2 id="mc-dlgT"></h2><p class="muted" id="mc-dlgB"></p><div class="dlgb" id="mc-confirmActions"></div>
</div></dialog>
`;
document.body.appendChild(shell);
const $=id=>id==='mcp'?document.getElementById(id):shell.querySelector('#'+id);
const command = 'curl -fsSL https://raw.githubusercontent.com/TheRohit/lookout/main/mcp/lookout-mcp.py -o lookout-mcp.py';
const button = (action,text,primary=false) => `<button class="btn${primary?' pri':''}" data-do="${action}">${text}</button>`;
const wizard=$('mc-wizard'), confirmBox=$('mc-dlg');

const groups=[
 ['Internet and router health','Internet status, speeds, outages, latency, router load and memory.',1],
 ['Devices','Names, addresses, online status, connection and signal.',1],
 ['Usage','Data used by each device and by the whole network.',1],
 ['Wi-Fi','Radios, channels, nearby networks, coverage and moves between access points.',1],
 ['Remote access and VPN','VPN status and assigned devices. Remote status may be unavailable.',1],
 ['Sites and apps','Sites devices look up, apps in use and where connections go.',1],
 ['Blocking','Blocked devices and what the ad blocker stopped.',1],
 ['Events and logs','Joins, leaves, warnings, recognised log messages and check-up results.',1]
];

const address = new URL('api/mcp',document.baseURI).href;
const ids = ['status','devices','usage','wifi','access','activity','blocking','events'];
const all = ids.map(()=>1);
let saved=all.slice(),draft=all.slice(),enabled=false,token='',first,last,busy=false;
let replacing=false,connected=false,timer,current,showToken=false;
const count=a=>a.filter(Boolean).length;
function row(note){
 const el=$('mcp');
 el.dataset.tip=note||(enabled?'On'+(count(saved)===8?'':' · '+count(saved)+' of 8 groups')+(last?' · Last used '+ago(last):' · Not used yet'):'Let an assistant ask about your network.');
 const html='<span class="k">MCP server</span>'+(note?'':'<span class="v"><button class="btn2 ghost" data-do="'+(enabled?'manage':'consent')+'">'+(enabled?'Manage':'Set up')+'</button></span>');
 if(el.innerHTML!==html)el.innerHTML=html;
}
let checked=0;
async function status(){
 if(busy||wizard.open||Date.now()-checked<15000)return;
 checked=Date.now();
 try{
   const st=await call('x','mcp_status');
   if(busy||wizard.open)return;
   enabled=st.enabled;last=st.last;
   saved=enabled?ids.map(k=>Number(st.groups.split(',').includes(k))):all.slice();
   draft=saved.slice();row();
 }catch(e){
   row(e.code==='feeder'?'Set up the MCP server on the main router.':e.code==='setup'?'Finish setting up Lookout first.':'Could not check the MCP server.');
 }
}
async function poll(){
 if(current!=='waiting'||!wizard.open||confirmBox.open)return;
 try{
   const st=await call('x','mcp_status');
   if(current!=='waiting'||!wizard.open||confirmBox.open)return;
   if(st.first){first=st.first;last=st.last;step('connected');return}
 }catch{}
 if(wizard.open&&current==='waiting')timer=setTimeout(poll,2500);
}
const messages={
 rotate:['Get a new MCP token?','The old MCP token stops working immediately. Give your assistant the new token to reconnect.','Get a new MCP token','replace'],
 disable:['Turn off the MCP server?','Your assistant will lose access to your network information immediately.','Turn off','off'],
 close:['Close setup?','The MCP server stays on. You won’t see this MCP token again. If you haven’t saved it, you’ll need to get a new token.','Close setup','finish']
};
function ask(key){
 clearTimeout(timer);
 const [title,body,ok,action]=messages[key];
 $('mc-dlgT').textContent=title;$('mc-dlgB').textContent=body;
 $('mc-confirmActions').innerHTML=button('cancel','Cancel')+button(action,ok,true);
 confirmBox.showModal();
}
function matrix(){
 const cell=(i,b,label)=>'<label class="cell"><input type="checkbox" data-index="'+i+'" data-bit="'+b+'" aria-label="'+label+'"></label>';
 let html='<div class="matrix list"><div class="mrow mtop"><label><input id="mc-all" type="checkbox">Select all</label></div>';
 groups.forEach(([name,desc,bits],i)=>{
   if(!i||i===5)html+='<h3>'+(i?'Activity':'Network')+'</h3>';
   html+='<div class="mrow"><button class="group" data-row="'+i+'">'+name+'<span>'+desc+'</span></button>';
   html+=cell(i,bits,name);
   html+='</div>';
 });
 return html+'</div><div class="never"><h3>Never shared</h3><p>Dashboard key, Wi-Fi and VPN passwords and keys, and sync credentials.</p><p>It cannot change settings or block devices.</p><p>Devices marked private stay private whatever you select.</p></div>';
}
function refresh(){
 const selected=count(draft);
 $('mc-all').checked=draft.every((v,i)=>v===all[i]);
 $('mc-all').indeterminate=!!selected&&!$('mc-all').checked;
 for(const el of wizard.querySelectorAll('[data-index]'))el.checked=!!(draft[el.dataset.index]&el.dataset.bit);
 for(const el of wizard.querySelectorAll('[data-row]'))el.setAttribute('aria-pressed',draft[el.dataset.row]===all[el.dataset.row]?'true':draft[el.dataset.row]?'mixed':'false');
 $('mc-actions').lastChild.disabled=!selected;
 $('mc-notice').textContent=!selected?'Select at least one group to continue.':draft[5]?'Your assistant and its service can read your selections, including browsing activity.':'Your assistant and its service can read everything selected here.';
}
wizard.addEventListener('change',e=>{
 const el=e.target;
 if(el.id==='mc-all')draft=el.checked?all.slice():all.map(()=>0);
 else if(el.dataset.index!==undefined)draft[el.dataset.index]^=Number(el.dataset.bit);
 else return;
 refresh();
});
function field(id,label,value,copyLabel='Copy'){
 return '<div class="mcField"><div><strong>'+label+'</strong><button class="btn" data-copy="'+id+'" aria-label="'+(copyLabel==='Copy'?'Copy '+label.toLowerCase():copyLabel)+'">'+copyLabel+'</button></div><pre class="code" tabindex="0" id="'+id+'">'+esc(value)+'</pre></div>';
}
const urlBox=()=>field('mc-url','Server address',address);
function examples(){
 const questions=['Is the internet working?','Which devices are online?','What used the most data today?','How strong is the Wi-Fi signal?','Is the VPN on?','Which sites are my devices connecting to?','What has the ad blocker stopped?','Which devices joined today?'];
 return '<ul class="questions">'+[0,1,5,2,7,3,4,6].filter(i=>saved[i]).slice(0,3).map(i=>'<li>'+questions[i]+'</li>').join('')+'</ul>';
}
function step(key){
 clearTimeout(timer);current=key;
 const manage=key==='manage',matrixOpen=manage||key==='consent';
 wizard.classList.toggle('wide',matrixOpen);
 const n=matrixOpen?1:key==='token'||key==='fallback'?2:3;
 let title,body,back='Back',prev='exit',next='Continue',action;
 if(matrixOpen){
   title=manage?'Manage the MCP server':'Set up the MCP server';
   body='<p>Choose what an assistant can read.</p>'+matrix();
   if(manage)body+=urlBox()+'<div class="manage">'+button('rotate','Get a new MCP token')+button('disable','Turn off')+'<a target="_blank" rel="noopener noreferrer" href="https://github.com/TheRohit/lookout/blob/main/docs-site/content/docs/mcp.mdx">Setup guide</a></div>';
   back=showToken?'Close':'Cancel';next=manage?'Save':showToken?'Continue':'Turn on';action=manage?'save':'enable';
 }else if(n===2){

   const config=JSON.stringify({mcpServers:{lookout:{url:address,headers:{Authorization:'Bearer '+token}}}},null,2);
   title='Connect your assistant';
   body='<p>In your assistant’s MCP settings, add a server and paste the address and MCP token.</p>'+urlBox()+field('mc-token','MCP token',token)+
     '<p>You’ll only see this MCP token during setup. Never give an assistant your dashboard key.</p>'+
     field('mc-config','Or use JSON',config,'Copy as configuration')+
     '<p class="muted">Outside your home network, use a secure address your assistant can reach.</p>'+
     '<details '+(key==='fallback'?'open':'')+'><summary>My assistant can only run a local command</summary><p>On the computer running your assistant, use Python 3.8 or later. No extra packages are needed.</p>'+field('mc-command','Download the helper',command)+'<p>Run <code>python3</code> with the full path to the helper. Set <code>LOOKOUT_URL</code> to the address above and <code>LOOKOUT_TOKEN</code> to the token.</p></details>';
   if(replacing)back='Close';else prev='consent';
   action=connected?'connected':'waiting';
 }else{
   prev='token';action='finish';connected=key==='connected';
   title=key==='examples'?'Try a question':'Check the connection';
   body=connected?'<div><p id="mc-connected" class="itx"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M5 8l2 2 4-4" fill="none" stroke="var(--card)" stroke-width="1.7"/></svg><span>Connected</span></p><p class="muted" style="margin:5px 0 0 24px">First read at '+new Date(first*1000).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})+'</p></div>':key==='waiting'?'<p role="status" class="itx"><span class="mcSpinner"></span><span>Waiting for your assistant’s first question…</span></p>':'';
   body+='<div><h3>Ask your assistant</h3>'+examples()+'</div>';
   if(key==='waiting'){
     body+='<p class="muted">Still waiting? Check that the address is reachable and that you pasted the whole token.</p>';
     timer=setTimeout(poll,500);
   }
   next=key==='waiting'?'Finish anyway':'Done';
 }
 $('mcpError').textContent='';
 $('mc-progress').textContent=manage?'Settings':'Step '+n+' of 3';
 $('mc-heading').textContent=title;$('mc-content').innerHTML=body;
 $('mc-copyDock').innerHTML=matrixOpen?'<p id="mc-notice" aria-live="polite"></p>':'';
 $('mc-actions').innerHTML=button(prev,back)+button(action,next,key!=='waiting');
 if(matrixOpen)refresh();
 if(!wizard.open)wizard.showModal();
 $('mc-heading').focus({preventScroll:true});$('mc-content').scrollTop=0;
 if(key==='fallback')$('mc-content').scrollTop=$('mc-content').scrollHeight;
 const details=wizard.querySelector('details');
 if(details)details.ontoggle=()=>{if(details.open)$('mc-content').scrollTop=$('mc-content').scrollHeight};
}
function finish(){
 checked=0;
 clearTimeout(timer);token='';current='';wizard.close();$('mc-content').replaceChildren();$('mc-copyDock').replaceChildren();row();replacing=connected=showToken=false;draft=saved.slice();
 $('mcp').querySelector('button')?.focus({preventScroll:true});
}
function exit(){if(busy)return;if(showToken&&!connected)ask('close');else finish()}
confirmBox.oncancel=()=>{if(wizard.open&&current==='waiting')step('waiting')};
wizard.oncancel=e=>{e.preventDefault();exit()};
async function copy(btn){
 const el=$(btn.dataset.copy),old=btn.textContent;
 let ok=false;
 try {await navigator.clipboard.writeText(el.textContent);ok=true}catch{}
 if(!ok){
   const range=document.createRange();range.selectNodeContents(el);
   getSelection().removeAllRanges();getSelection().addRange(range);
   try {ok=document.execCommand('copy')}catch{}
 }
 btn.textContent=ok?'Copied':'Copy selection';
 setTimeout(()=>btn.textContent=old,1400);
}
async function click(e){
 if(busy)return;
 const b=e.target.closest('button');if(!b)return;
 const {row:i,do:action}=b.dataset;
 if(i!==undefined){draft[i]=draft[i]===all[i]?0:all[i];return refresh()}
 if(b.dataset.copy)return copy(b);
 if(!action)return;
 if(confirmBox.open)confirmBox.close();
 if(action==='cancel'){if(wizard.open&&current==='waiting')step('waiting');return}
 if(action==='exit')return exit();
 if(action==='manage'||(action==='consent'&&!showToken))draft=saved.slice();
 if(action in messages)return ask(action);
 if(['off','replace','save','enable'].includes(action)){
   const op=action==='off'?'disable':action==='replace'?'rotate':action==='enable'&&showToken?'save':action;
   busy=true;wizard.inert=true;
   try{
     const r=await call('x','mcp_change',{op,groups:ids.filter((_,i)=>draft[i])});
     if(op==='rotate'||op==='enable'){
       if(!/^[0-9a-f]{32}$/.test(r.token))throw new Error();
       token=r.token;showToken=true;first=last=null;connected=false;replacing=op==='rotate';
     }
     if(op!=='rotate')saved=op==='disable'?all.slice():draft.slice();
     enabled=op!=='disable';draft=saved.slice();row();
   }catch{
     $('mcpError').textContent='Could not save the change. Check the connection and try again.';
     checked=0;return;
   }finally{busy=false;wizard.inert=false}
   if(action==='replace'||action==='enable')return step('token');
   return finish();
 }
 if(action==='finish')return finish();
 step(action);
}
shell.addEventListener('click',click);
$('mcp').addEventListener('click',click);
window.LK.mcp=status;
})();
