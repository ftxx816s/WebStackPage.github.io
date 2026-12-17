/* V22.28 · in-capsule stage fill, no popup; retain sync API and Web Locks. */
(()=>{'use strict';
const selectors=['#studioSyncStatus','#cloudStatus','#compactCloudStatus'];
const labels={syncing:'同步中',weak:'同步中',synced:'D1 已同步',guest:'访客只读',offline:'本地缓存',stale:'等待验证',error:'同步异常',conflict:'修改待同步','auth-required':'需要登录'};
let state={mode:'offline',stage:0,detail:'等待云端验证',last:0},start=0,timer=0,finishTimer=0,completion=null;
const targets=()=>selectors.map(s=>document.querySelector(s)).filter(Boolean);
const isBusy=m=>m==='syncing'||m==='weak';
const isDone=m=>m==='synced'||m==='guest';
const stageWidth=s=>[.12,.22,.48,.76,.90][Math.max(0,Math.min(4,Math.floor(Number(s)||0)))];
function visualMode(){return state.mode==='syncing'&&start&&Date.now()-start>=4000?'weak':state.mode}
function draw(){
 const completing=!!completion, m=completing?completion.mode:visualMode(), label=isBusy(m)?labels.syncing:(labels[m]||'等待验证');
 for(const el of targets()){
  el.classList.add('fxsync27');el.dataset.syncVisual=m;el.setAttribute('role','status');el.setAttribute('aria-label',m==='weak'?'弱网同步中':(state.label&&!isBusy(m)?state.label:label));el.removeAttribute('tabindex');el.removeAttribute('aria-haspopup');el.removeAttribute('aria-expanded');el.removeAttribute('title');
  let cap=el.querySelector('#cloudStatusText,.fxsync27-label');if(!cap&&el.id!=='compactCloudStatus'){cap=document.createElement('span');cap.className='fxsync27-label';el.append(cap)}if(cap&&cap.textContent!==label)cap.textContent=label;
  let fill=el.querySelector('.fxsync27-fill');if(!fill){fill=document.createElement('span');fill.className='fxsync27-fill';fill.setAttribute('aria-hidden','true');el.prepend(fill);fill.getBoundingClientRect();}
  const phase=completing?'complete':isBusy(m)?'active':'idle';
  if(completing)fill.style.setProperty('--sync-from',String(completion.from));
  fill.style.setProperty('--sync-progress',String(completing?1:isBusy(m)?stageWidth(state.stage):0));
  if(el.dataset.syncFill!==phase)el.dataset.syncFill=phase;
 }
}
function set(mode,stage=0,detail='',last,label=''){
 const was=state.mode,previous=visualMode(),previousStage=state.stage;
 if(isBusy(mode)&&isBusy(was))stage=Math.max(Number(previousStage)||0,Number(stage)||0);
 state={mode,stage,detail:detail||labels[mode]||'等待验证',last:last??state.last,label};
 if(isBusy(mode)){
  if(!isBusy(was)){start=Date.now();completion=null;clearTimeout(finishTimer)}
  clearTimeout(timer);if(mode==='syncing'&&Date.now()-start<4000)timer=setTimeout(draw,4000-(Date.now()-start));
 }else{
  start=0;clearTimeout(timer);
  if(isDone(mode)&&isBusy(was)){
   completion={mode:previous,from:stageWidth(previousStage)};clearTimeout(finishTimer);
   finishTimer=setTimeout(()=>{completion=null;draw()},900);
  }else if(!isDone(mode)){completion=null;clearTimeout(finishTimer)}
 }
 draw();
}
// Web Locks only deduplicates simultaneous read cycles per module; never shares auth data or suppresses explicit writes.
async function backgroundLock(name,job){if(!navigator.locks?.request)return job();let entered=false;try{return await navigator.locks.request('fxnav-read-'+name,{ifAvailable:true},lock=>{if(!lock)return false;entered=true;return job()})}catch(e){if(entered)throw e;return job()}}
window.FXSync26={set,draw,backgroundLock};
})();
