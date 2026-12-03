/* LiveSuite: opt-in, date-filtered counts of recorded song performances.
   Archive reads occur only in count mode, never on a per-song basis. */
(function(root,factory){if(typeof module==="object"&&module.exports)module.exports=factory();else root.LS26PlayCount=factory(root);})(typeof window==="object"?window:this,function(root){
  "use strict";
  const ms=v=>v?.toMillis?v.toMillis():v?.toDate?+v.toDate():typeof v==="number"?v:v&&typeof v==="object"&&Number.isFinite(v.seconds)?v.seconds*1000:Date.parse(v)||0;
  const norm=v=>String(v||"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
  const arr=v=>Array.isArray(v)?v:[];
  const playedStatuses=new Set(["played","completed","finished","playing","abandoned"]);
  const dateOf=r=>ms(r.startedAt||r.playedAt||r.playingAtMs||r.createdAt||r.playedAtMs||r.endedAt);
  function compactRecord(r,sessionDate=0){return {songId:String(r.songId||""),title:String(r.songTitle||r.title||""),artist:String(r.songArtist||r.artist||""),at:dateOf(r)||sessionDate,performanceId:String(r.performanceId||""),requestId:String(r.requestId||""),runOrderId:String(r.runOrderId||""),status:norm(r.status)};}
  function sessionEntries(s,actual){
    const sessionDate=ms(s.actualStartedAt||s.startedAt||s.createdAt||s.endedAt);
    const out=[];
    const songKey=r=>r.songId||norm(r.title)+"|"+norm(r.artist);
    const same=(a,b)=>{if(songKey(a)!==songKey(b))return false;if(a.performanceId&&b.performanceId)return a.performanceId===b.performanceId;if(a.runOrderId&&b.runOrderId)return a.runOrderId===b.runOrderId;if(a.requestId&&b.requestId)return a.requestId===b.requestId;return a.at===b.at;};
    const sources=actual?[actual]:[arr(s.performanceLogSnapshot),arr(s.playedSongsSnapshot),arr(s.rehearsalSnapshot)];
    for(const records of sources){
      const previous=out.slice(),used=new Set();
      for(const row of records){
        const r=compactRecord(row,sessionDate);
        if(!r.songId&&!r.title)continue;
        if(r.status&&!playedStatuses.has(r.status))continue;
        if(r.status==="abandoned"&&!dateOf(row))continue;
        const match=previous.findIndex((p,i)=>!used.has(i)&&same(p,r));
        if(match>=0){used.add(match);continue;}
        out.push(r);
      }
    }
    const used=new Set();
    for(const row of arr(s.runOrderSnapshot)){
      const r=compactRecord(row,sessionDate);
      if(!["played","completed","finished"].includes(r.status)||(!r.songId&&!r.title))continue;
      if(!r.runOrderId)r.runOrderId=String(row.id||"");
      let match=out.findIndex((p,i)=>!used.has(i)&&same(p,r));
      if(match<0)match=out.findIndex((p,i)=>!used.has(i)&&songKey(p)===songKey(r));
      if(match>=0){used.add(match);continue;}out.push(r);used.add(out.length-1);
    }
    return out.map(({songId,title,artist,at})=>({songId,title,artist,at}));
  }
  function bounds(period,from,to,now=new Date()){
    const midnight=new Date(now.getFullYear(),now.getMonth(),now.getDate());
    const next=new Date(midnight);next.setDate(next.getDate()+1);
    if(period==="all")return [-Infinity,Infinity];
    if(period==="custom"){const parse=d=>{if(!d)return null;const p=d.split("-").map(Number);return new Date(p[0],p[1]-1,p[2]);};const a=parse(from),b=parse(to);if(b)b.setDate(b.getDate()+1);return [a?+a:-Infinity,b?+b:Infinity];}
    if(period==="year")return [+new Date(now.getFullYear(),0,1),+next];
    if(period==="month")return [+new Date(now.getFullYear(),now.getMonth(),1),+next];
    if(period==="today")return [+midnight,+next];
    const start=new Date(midnight);start.setDate(start.getDate()-(Number(period)||30)+1);return [+start,+next];
  }
  function count(songs,records,range){
    const ids=new Set(),names=new Map(),counts=new Map();
    for(const s of songs){const id=String(s.firebaseId||s.id||"");if(!id)continue;ids.add(id);const k=norm(s.title)+"|"+norm(s.artist);names.set(k,names.has(k)?null:id);}
    for(const r of records){if(r.at<range[0]||r.at>=range[1]||(!r.at&&Number.isFinite(range[0])))continue;const id=ids.has(r.songId)?r.songId:names.get(norm(r.title)+"|"+norm(r.artist));if(id)counts.set(id,(counts.get(id)||0)+1);}
    return counts;
  }
  if(!root)return {sessionEntries,bounds,count};
  const $=id=>root.document.getElementById(id),storageKey="ls26:libraryPlayCount:v1";
  let opts={mode:"rotation",period:"all",from:"",to:""},archive=null,pending=null,loadedKey="",attemptKey="",error="",counts=new Map(),available=false,partial=false,render=()=>{},authHooked=false;
  try{const saved=JSON.parse(root.localStorage.getItem(storageKey)||"{}");opts={...opts,...saved};}catch(_){}
  if(!["rotation","count"].includes(opts.mode))opts.mode="rotation";
  if(!["all","today","7","30","90","365","month","year","custom"].includes(opts.period))opts.period="all";
  const active=()=>root.LK?.sessionTools?.getSessionId?.()||"";
  const uid=()=>root.firebase?.auth?.().currentUser?.uid||"";
  const key=()=>uid()?root.firebase.app().options.projectId+":"+uid()+":"+active():"";
  const cacheKey=k=>"ls26:recordedPlayCount:v1:"+k;
  function paintStatus(){
    const node=$("playCountStatus");if(!node)return;
    const invalid=opts.period==="custom"&&opts.from&&opts.to&&opts.from>opts.to;
    node.textContent=invalid?"Start date must be before end date.":error||(!archive?(uid()?"Loading recorded history…":"Sign in to load recorded history."):archive.failures?"Some sessions could not load; counts are partial.":archive.unknown?"Some historical plays have no date; only included in all-time totals.":"Counts across all acts, venues and recorded practice sessions.");
    if($("playCountRefresh"))$("playCountRefresh").disabled=!!pending||!uid();
  }
  async function load(force=false){
    if(opts.mode!=="count")return;
    const k=key();if(!k){paintStatus();return;}
    if(pending?.key===k)return pending.promise;
    if(!force&&attemptKey===k)return;
    attemptKey=k;archive=null;error="";paintStatus();
    if(!force)try{const cached=JSON.parse(root.sessionStorage.getItem(cacheKey(k))||"null");if(cached&&Date.now()-cached.at<15*60000&&Array.isArray(cached.records)){archive=cached;loadedKey=k;paintStatus();render();return;}}catch(_){}
    const promise=(async()=>{
      try{
        const db=root.db||root.LK?.db||root.firebase.firestore(),snap=await db.collection("performanceSessions").get();
        const sessions=snap.docs.map(d=>({...d.data(),id:d.id})).filter(s=>s.id!==active()&&(s.status==="ended"||s.endedAt||s.actualEndedAt||s.closedAt));
        const records=[];let failures=0;
        for(let i=0;i<sessions.length;i+=6){
          const batch=await Promise.all(sessions.slice(i,i+6).map(async s=>{
            const hasArchive=["performanceLogSnapshot","playedSongsSnapshot","rehearsalSnapshot"].some(f=>Array.isArray(s[f])&&s[f].length);
            if(hasArchive)return sessionEntries(s);
            try{const p=await db.collection("performanceSessions").doc(s.id).collection("performedSongs").get();return sessionEntries(s,p.docs.map(d=>({...d.data(),performanceId:d.id})));}catch(_){failures++;return sessionEntries(s);}
          }));for(const rows of batch)records.push(...rows);
        }
        if(key()!==k)return;
        archive={at:Date.now(),records,failures,unknown:records.some(r=>!r.at)};loadedKey=k;
        try{root.sessionStorage.setItem(cacheKey(k),JSON.stringify(archive));}catch(_){}
      }catch(e){if(key()===k){error="History unavailable. Tap Refresh history to retry.";console.warn("Play count history:",e);}}
    })();
    pending={key:k,promise};paintStatus();
    try{await promise;}finally{if(pending?.promise===promise)pending=null;if(key()===k){paintStatus();render();}}
  }
  function save(){try{root.localStorage.setItem(storageKey,JSON.stringify(opts));}catch(_){}}
  function sync(){
    const mode=$("playCountMode"),period=$("playCountPeriod"),dates=$("playCountDates"),options=$("playCountOptions");
    if(mode)mode.value=opts.mode;if(period)period.value=opts.period;if(dates)dates.hidden=opts.period!=="custom";if(options)options.hidden=opts.mode!=="count";
    const head=root.document.querySelector(".library-placeholder-heading");
    if(head){if(!head.dataset.rotationTitle){head.dataset.rotationTitle=head.title||"Venue rotation";head.dataset.rotationLabel=head.getAttribute("aria-label")||"Venue rotation";}const label=head.querySelector("[data-history-label]")||head;label.textContent=opts.mode==="count"?"PLAYS":"●";head.title=opts.mode==="count"?"Recorded plays in selected period":head.dataset.rotationTitle;head.setAttribute("aria-label",opts.mode==="count"?"Recorded play count":head.dataset.rotationLabel);}
    root.document.body.classList.toggle("library-count-plays",opts.mode==="count");
    paintStatus();
  }
  function init(refresh){
    render=refresh;const mode=$("playCountMode");if(!mode)return;
    $("playCountFrom").value=opts.from;$("playCountTo").value=opts.to;
    const changed=()=>{opts.mode=mode.value;opts.period=$("playCountPeriod").value;opts.from=$("playCountFrom").value;opts.to=$("playCountTo").value;save();sync();if(opts.mode==="count"){const visible=$("refineShowRecency");if(visible&&!visible.checked){visible.checked=true;visible.dispatchEvent(new Event("change"));}void load();}render();};
    for(const id of ["playCountMode","playCountPeriod","playCountFrom","playCountTo"])$(id).addEventListener("change",changed);
    $("playCountRefresh").onclick=()=>{void load(true);render();};
    if(!authHooked&&root.firebase?.auth){authHooked=true;root.firebase.auth().onAuthStateChanged(()=>{if(key()!==loadedKey){archive=null;error="";}sync();if(opts.mode==="count"){void load();render();}});}
    sync();if(opts.mode==="count")void load();
  }
  function prepare(songs){
    if(opts.mode!=="count")return;
    const k=key();if(k!==attemptKey)void load();
    const range=bounds(opts.period,opts.from,opts.to),valid=range[0]<range[1];
    available=!!archive&&loadedKey===k&&valid;partial=!!archive?.failures;
    if(!available){counts=new Map();return;}
    const live=root.LS26BestNext?.getSessionPerformances?.(),sid=active();
    const current=sid&&live?.sessionId===sid?sessionEntries({startedAt:root.LK?.sessionTools?.getSession?.()?.startedAt},live.records):[];
    counts=count(songs,archive.records.concat(current),range);
  }
  function cell(song,fallback){
    if(opts.mode!=="count")return fallback;
    if(!available)return '<span class="library-play-total" title="Recorded history not available">—</span>';
    const n=counts.get(String(song.firebaseId||song.id))||0;
    return '<span class="library-play-total'+(n?" has-plays":"")+'" title="'+(partial?"Partial count: ":"Recorded plays: ")+n+'">'+(partial?"≥":"")+n+'</span>';
  }
  function value(song){return opts.mode==="count"&&available?(counts.get(String(song.firebaseId||song.id))||0):null;}
  return {init,prepare,cell,value,isCountMode:()=>opts.mode==="count",sessionEntries,bounds,count};
});
