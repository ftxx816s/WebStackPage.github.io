/* V22.26 · actual sync stages; no estimated download percentages. */
(()=>{'use strict';
const selectors=['#studioSyncStatus','#cloudStatus','#compactCloudStatus'];
const labels={syncing:'后台同步中',weak:'弱网同步中',synced:'D1 已同步',guest:'访客只读',offline:'本地缓存',stale:'等待验证',error:'同步异常',conflict:'修改待同步','auth-required':'需要登录'};
let state={mode:'offline',stage:0,detail:'等待云端验证',last:0},start=0,timer=0,pop=null,anchor=null,pinned=false;
const targets=()=>selectors.map(s=>document.querySelector(s)).filter(Boolean);
function visualMode(){return state.mode==='syncing'&&start&&Date.now()-start>=4000?'weak':state.mode}
function draw(){const m=visualMode(),label=state.label||labels[m]||'等待验证';for(const el of targets()){
 el.classList.add('fxsync26');el.dataset.syncVisual=m;el.tabIndex=0;el.setAttribute('role','button');el.setAttribute('aria-haspopup','dialog');el.setAttribute('aria-expanded',String(anchor===el&&!!pop));el.setAttribute('aria-label',label+'，查看同步详情');
 let cap=el.querySelector('#cloudStatusText,.fxsync26-label');if(!cap&&el.id!=='compactCloudStatus'){cap=document.createElement('span');cap.className='fxsync26-label';el.append(cap)}if(cap&&cap.textContent!==label)cap.textContent=label;
 let rail=el.querySelector('.fxsync26-rail');if(!rail){rail=document.createElement('span');rail.className='fxsync26-rail';rail.setAttribute('aria-hidden','true');rail.append(document.createElement('b'));el.append(rail)}
 const value=m==='synced'||m==='guest'?100:m==='syncing'||m==='weak'?Math.max(12,Math.min(88,state.stage*25)):0;rail.style.setProperty('--sync-progress',value+'%');
 el.title=label+' · '+state.detail;
 }
 if(pop){if(!anchor?.isConnected){const id=anchor?.id;anchor=document.getElementById(id);if(!anchor){close();return}}paintPop();position()}
}
function position(){if(!pop||!anchor)return;const r=anchor.getBoundingClientRect(),w=pop.offsetWidth,h=pop.offsetHeight;pop.style.left=Math.max(8,Math.min(innerWidth-w-8,r.right-w))+'px';pop.style.top=(r.bottom+h+12<=innerHeight?r.bottom+7:Math.max(8,r.top-h-7))+'px'}
function paintPop(){const m=visualMode();pop.dataset.syncVisual=m;pop.querySelector('strong').textContent=state.label||labels[m]||'等待验证';pop.querySelector('.fxsync26-detail').textContent=state.detail;pop.querySelector('.fxsync26-phase').textContent=state.mode==='syncing'?'阶段 '+Math.max(1,state.stage)+'/4 · '+(['','本地内容就绪','连接 / 等待云端','校验返回数据','更新本地内容'][state.stage]||'等待云端'):state.mode==='synced'||state.mode==='guest'?'本轮检查完成':'保留当前可用数据';pop.querySelector('.fxsync26-last').textContent='最近成功同步：'+(state.last?new Date(state.last).toLocaleString('zh-CN',{hour12:false}):'尚未确认');pop.querySelector('.fxsync26-rail').style.setProperty('--sync-progress',(state.mode==='synced'||state.mode==='guest'?100:state.mode==='syncing'?Math.max(12,Math.min(88,state.stage*25)):0)+'%')}
function open(el,pin=false){if(pop&&anchor===el&&pin&&pinned){close();return}close();anchor=el;pinned=pin;pop=document.createElement('div');pop.className='fxsync26-pop';pop.setAttribute('role','dialog');pop.setAttribute('aria-label','同步详情');pop.innerHTML='<div class="fxsync26-head"><strong></strong><button type="button" aria-label="关闭同步详情">×</button></div><div class="fxsync26-detail"></div><span class="fxsync26-rail" aria-hidden="true"><b></b></span><div class="fxsync26-phase"></div><div class="fxsync26-last"></div>';document.body.append(pop);pop.querySelector('button').addEventListener('click',close);draw()}
function close(){if(anchor)anchor.setAttribute('aria-expanded','false');pop?.remove();pop=null;anchor=null;pinned=false}
function hit(e){return e.target.closest?.(selectors.join(','))}
document.addEventListener('pointerover',e=>{const el=hit(e);if(el&&e.pointerType==='mouse'&&!pinned&&anchor!==el)open(el)});document.addEventListener('pointerout',e=>{if(!pinned&&anchor&&hit(e)===anchor&&!(e.relatedTarget instanceof Node&&anchor.contains(e.relatedTarget))&&!(e.relatedTarget instanceof Node&&pop?.contains(e.relatedTarget)))close()});document.addEventListener('click',e=>{const el=hit(e);if(el){open(el,true);return}if(pop&&!pop.contains(e.target))close()});document.addEventListener('keydown',e=>{const el=hit(e);if(el&&(e.key==='Enter'||e.key===' ')){e.preventDefault();open(el,true)}else if(e.key==='Escape')close()});addEventListener('resize',position);addEventListener('scroll',position,true);
function set(mode,stage=0,detail='',last, label=''){const was=state.mode;state={mode,stage,detail:detail||labels[mode]||'等待验证',last:last??state.last,label};if(mode==='syncing'){if(was!=='syncing')start=Date.now();clearTimeout(timer);timer=setTimeout(draw,Math.max(0,4000-(Date.now()-start)))}else{start=0;clearTimeout(timer)}draw()}
// Web Locks only deduplicates simultaneous read cycles per module; never shares auth data or suppresses explicit writes.
async function backgroundLock(name,job){if(!navigator.locks?.request)return job();let entered=false;try{return await navigator.locks.request('fxnav-read-'+name,{ifAvailable:true},lock=>{if(!lock)return false;entered=true;return job()})}catch(e){if(entered)throw e;return job()}}
window.FXSync26={set,draw,backgroundLock};
})();
