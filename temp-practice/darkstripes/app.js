/* Read-only Dark Stripes companion. No writes, polling reads, or global library listeners. */
(() => {
'use strict';
const $=id=>document.getElementById(id), status=s=>$('status').textContent=s;
const db=firebase.initializeApp(window.LKFirebaseProjects.PROJECTS.LIVEKARAOKESUITE).firestore();
const cache=new Map(), pending=new Map(), timingCache=new Map(), storageKey='darkstripes-library-v1';
let ids=new Set(), songs=[], loaded=false, loading=null, mode='library', current=null, currentId='', activeSection=-1, activeLine=-1, unsubscribe=null, epoch=0, liveState=null, livePendingId='', liveErrorId='', staleTimer=0, wake=null;
let events=[], total=0, meter=4, playing=false, elapsed=0, started=0, tickTimer=0, lastBeat=-1, audio=null, scoreFont=24, timingReady=false;
const num=(v,d=100)=>Number.isFinite(Number(v))&&Number(v)>0?Number(v):d;
const bpm=s=>Math.min(400,Math.max(20,num(s.userBpm,num(s.originalBpm))));
const getSong=id=>{
 if(cache.has(id))return Promise.resolve(cache.get(id));
 if(pending.has(id))return pending.get(id);
 const p=db.collection('lyrics').doc(id).get().then(doc=>{if(!doc.exists)throw Error('Song not found');const song={...doc.data(),id};cache.set(id,song);return song;}).finally(()=>pending.delete(id));
 pending.set(id,p);return p;
};
function renderLibrary(){
 const q=$('search').value.toLowerCase().trim(), list=songs.filter(s=>(s.title+' '+s.artist).toLowerCase().includes(q));
 $('count').textContent=list.length+' / '+ids.size+' songs';
 $('songs').replaceChildren();
 for(const song of list){
  const b=document.createElement('button');b.className='song';const left=document.createElement('span'), title=document.createElement('strong'), artist=document.createElement('small'), meta=document.createElement('span');
  title.textContent=song.title||'Untitled';artist.textContent=song.artist||'';meta.className='meta';meta.textContent=(song.key?song.key+' · ':'')+(song.userBpm||song.originalBpm||'—')+' BPM';left.append(title,artist);b.append(left,meta);b.onclick=()=>openPractice(song.id);$('songs').append(b);
 }
}
async function loadLibrary(force=false){
 if(loading)return loading;
 if(loaded&&!force)return;
 loading=(async()=>{
  if(force){cache.clear();timingCache.clear();try{sessionStorage.removeItem(storageKey);}catch(_){}}
  let saved=null;try{saved=JSON.parse(sessionStorage.getItem(storageKey)||'null');}catch(_){}
  if(!force&&saved&&Date.now()-saved.at<900000&&Array.isArray(saved.ids)&&Array.isArray(saved.songs)){
   ids=new Set(saved.ids);songs=saved.songs;loaded=true;renderLibrary();return;
  }
  const setlists=await db.collection('lyricsSetlists').where('name','==','The Dark Stripes').limit(2).get();
  if(setlists.size!==1)throw Error(setlists.empty?'Setlist "The Dark Stripes" was not found.':'More than one setlist is named "The Dark Stripes".');
  ids=new Set((setlists.docs[0].data().songIds||[]).filter(id=>typeof id==='string'&&id&&!id.includes('/')));
  songs=[];const queue=[...ids];
  for(let i=0;i<queue.length;i+=8){
   const results=await Promise.allSettled(queue.slice(i,i+8).map(getSong));
   for(const r of results)if(r.status==='fulfilled'){const {id,title,artist,key,userBpm,originalBpm}=r.value;songs.push({id,title,artist,key,userBpm,originalBpm});}
  }
  songs.sort((a,b)=>String(a.title||'').localeCompare(String(b.title||''))||String(a.artist||'').localeCompare(String(b.artist||'')));
  loaded=true;renderLibrary();if(songs.length===ids.size){try{sessionStorage.setItem(storageKey,JSON.stringify({at:Date.now(),ids:[...ids],songs}));}catch(_){}}
 })().finally(()=>loading=null);return loading;
}
function stopLive(){if(unsubscribe){unsubscribe();unsubscribe=null;}clearInterval(staleTimer);liveState=null;livePendingId='';liveErrorId='';}
function stopPractice(){if(playing){elapsed+=performance.now()-started;}playing=false;clearInterval(tickTimer);$('play').textContent='▶ Start';$('beat').className='';}
function clearPlayer(){current=null;currentId='';activeSection=-1;activeLine=-1;events=[];total=0;elapsed=0;lastBeat=-1;timingReady=false;$('score').replaceChildren();$('clock').textContent='0:00';$('player').hidden=true;}
function setMode(next){epoch++;stopPractice();stopLive();clearPlayer();mode=next;$('library').hidden=next!=='library';$('practiceControls').hidden=next==='live';$('liveControls').hidden=next!=='live';for(const [id,selected] of [['libraryMode',next!=='live'],['liveMode',next==='live']]){$(id).classList.toggle('selected',selected);$(id).setAttribute('aria-pressed',String(selected));}}
async function library(force=false){setMode('library');const token=epoch;status('Loading The Dark Stripes setlist…');try{await loadLibrary(force);if(token===epoch)status(songs.length===ids.size?'Choose a song to practise.':'Some setlist songs could not be loaded. Refresh to retry.');}catch(e){if(token===epoch)status('Library unavailable: '+e.message);}}
function renderScore(song){
 $('title').textContent=song.title||'Untitled';$('artist').textContent=song.artist||'';$('bpm').textContent=bpm(song);$('key').textContent=song.key||'—';$('tempoInput').value=bpm(song);$('score').replaceChildren();
 for(const [i,section] of (song.sections||[]).entries()){
  if(['hostnote','host-note','tab','separator'].includes(String(section.type||'').toLowerCase()))continue;
  const rows=LS26SingerLines.section({...section,visibleOnSingerScreen:true},document,{includeBlankLines:true,preservePerformanceNoteText:true});
  if(!rows.length&&!section.title)continue;
  const card=document.createElement('section');card.className='section';card.dataset.section=String(i);
  const title=document.createElement('h2');title.textContent=section.title||('Section '+(i+1));card.append(title);
  for(const row of rows){
   const line=document.createElement('div');line.className='line '+row.kind;line.dataset.line=String(row.sourceLineIndex);
   if(row.guitarHtml&&row.kind==='lyric'){const parsed=new DOMParser().parseFromString(row.guitarHtml,'text/html').body.textContent; if(parsed&&parsed!==row.text){line.dataset.chordtext='1';const a=document.createElement('span'),b=document.createElement('span');a.className='plain';a.textContent=row.text;b.className='full';b.textContent=parsed;line.append(a,b);}else line.textContent=row.text;}
   else line.textContent=row.text;
   card.append(line);
  }
  $('score').append(card);
 }
 $('player').hidden=false;$('score').scrollTop=0;activeSection=-1;activeLine=-1;
}
function activate(section,line=-1,force=false){
 if(!force&&section===activeSection&&line===activeLine)return;
 const target=$('score').querySelector('[data-section="'+Number(section)+'"]');if(!target)return;
 $('score').querySelectorAll('.active').forEach(el=>el.classList.remove('active'));target.classList.add('active');
 const rows=[...target.querySelectorAll('.line')], visible=rows.filter(r=>!r.classList.contains('blank')&&($('showChords').checked||!r.classList.contains('chord'))), exact=line>=0?(visible.find(r=>Number(r.dataset.line)===line&&!r.classList.contains('cue'))||visible.find(r=>Number(r.dataset.line)>=line&&!r.classList.contains('cue'))):null;
 if(exact)exact.classList.add('active');activeSection=section;activeLine=line;
 if($('autoFollow').checked||force){const el=exact||target, box=$('score');box.scrollTo({top:box.scrollTop+el.getBoundingClientRect().top-box.getBoundingClientRect().top-50,behavior:'auto'});}
}
async function openPractice(id){
 if(!ids.has(id))return;
 setMode('practice');const token=epoch;status('Loading song…');
 try{const song=await getSong(id);if(token!==epoch)return;current=song;currentId=id;renderScore(current);$('play').disabled=true;activate(Number($('score').firstElementChild?.dataset.section||0));status('Practice mode • Independent from LyricView');$('timingStatus').textContent='Loading saved timings…';
 let t=timingCache.get(id);if(!t){t=await LS26TimingStore.create({db,document}).load(id,song);if(['VALID','RECONCILED','UNTIMED','PARTIAL','NEEDS_REVIEW'].includes(t.status))timingCache.set(id,t);}if(token!==epoch)return;$('play').disabled=false;
 const valid=['VALID','RECONCILED'].includes(t.status);events=[];total=0;meter=num(t.timing?.meter?.beatsPerBar,4)*4/num(t.timing?.meter?.beatUnit,4);
 if(valid){for(const event of t.timing.events){events.push({start:total,end:total+event.durationBeats,...event.sourceAnchor});total+=event.durationBeats;}}
 timingReady=valid&&total>0;$('timingStatus').textContent=timingReady?'Saved timing • Auto-follow':'No complete timing • Manual section navigation';}
 catch(e){if(token===epoch)status('Song unavailable: '+e.message);}
}
function checkStale(){if(mode!=='live'||!liveState)return;const age=Date.now()-Number(liveState.updatedAtMs||0);if(age>10000&&liveState.playing){$('livePhase').textContent='Connection stale • Last known position';status('Waiting for fresh LyricView updates…');}}
function livePhase(s){const age=Date.now()-Number(s.updatedAtMs||0);if(s.playing&&age>10000)return 'Connection stale • Last known position';if(s.countingIn)return 'COUNT-IN';return ({preview:'READY',playing:'PLAYING',paused:'PAUSED',complete:'SONG COMPLETE'})[s.phase]||'WAITING';}
async function handleLive(s,token){
 if(token!==epoch||mode!=='live')return;
 liveState=s;
 if(!s||!s.songId){liveErrorId='';clearPlayer();status('Waiting for LyricView…');return;}
 if(!ids.has(s.songId)){liveErrorId='';clearPlayer();status('Current LyricView song is outside The Dark Stripes setlist.');return;}
 if(currentId!==s.songId){
  if(liveErrorId!==s.songId)liveErrorId='';
  if(livePendingId===s.songId||liveErrorId===s.songId)return;
  livePendingId=s.songId;clearPlayer();status('Loading live song…');
  try{const song=await getSong(s.songId);if(token!==epoch||liveState?.songId!==s.songId)return;current=song;currentId=s.songId;renderScore(song);}
  catch(e){if(token===epoch){liveErrorId=s.songId;status('Live song unavailable: '+e.message+' • Reopen Live Follow to retry.');}return;}
  finally{if(token===epoch&&livePendingId===s.songId)livePendingId='';}
 }
 if(token!==epoch||liveState?.songId!==currentId)return;
 const latest=liveState;$('bpm').textContent=Math.round(num(latest.bpm,bpm(current)));$('livePhase').textContent=livePhase(latest);
 status(latest.syncEnabled===false?'Live song connected • LyricView scroll sync is off.':latest.playing&&Date.now()-Number(latest.updatedAtMs||0)>10000?'Waiting for fresh LyricView updates…':'Live Follow • Read-only');
 if(latest.syncEnabled!==false&&latest.sync&&Number.isInteger(latest.sync.sourceIndex)){const sync=latest.sync;let line=Number(sync.activeLineIndex??-1);if(line<0)line=Number(sync.currentLyricLineIndex??-1);if(line<0&&Number.isFinite(sync.sectionProgress)){const rows=[...$('score').querySelectorAll('[data-section="'+sync.sourceIndex+'"] .line.lyric')];const row=rows[Math.min(rows.length-1,Math.max(0,Math.floor(sync.sectionProgress*rows.length)))];if(row)line=Number(row.dataset.line);}activate(sync.sourceIndex,line);}else if(activeSection<0)activate(Number($('score').firstElementChild?.dataset.section||0));
}
async function live(){setMode('live');const token=epoch;status('Connecting to LyricView…');try{await loadLibrary();if(token!==epoch)return;unsubscribe=db.collection('karaokeControl').doc('liveLyrics').onSnapshot(doc=>{const d=doc.data();void handleLive(d?.reset||!d?.singerV3?null:d.singerV3,token);},e=>{if(token===epoch)status('Live connection unavailable: '+e.message);});staleTimer=setInterval(checkStale,1000);}catch(e){if(token===epoch)status('Live Follow unavailable: '+e.message);}}
function jump(delta){const sections=[...$('score').querySelectorAll('.section')], index=sections.findIndex(el=>Number(el.dataset.section)===activeSection);const el=sections[Math.max(0,Math.min(sections.length-1,index+delta))];if(!el)return;const n=Number(el.dataset.section);if(timingReady){const e=events.find(e=>e.sectionIndex===n);if(e){elapsed=e.start*60000/num($('tempoInput').value);started=performance.now();lastBeat=-1;}}activate(n,-1,true);}
function click(beat){if(!$('sound').checked||!audio)return;try{const osc=audio.createOscillator(),gain=audio.createGain();osc.frequency.value=beat%meter===0?1000:700;gain.gain.setValueAtTime(.12,audio.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.06);osc.connect(gain);gain.connect(audio.destination);osc.start();osc.stop(audio.currentTime+.065);}catch(_){}}
function tick(){
 if(!playing)return;const ms=elapsed+performance.now()-started, beat=ms*num($('tempoInput').value)/60000, whole=Math.floor(beat);
 if(whole!==lastBeat){lastBeat=whole;$('beat').className=whole%meter===0?'downbeat':'flash';click(whole);setTimeout(()=>{if(lastBeat===whole)$('beat').className='';},100);}
 const seconds=Math.floor(ms/1000);$('clock').textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
 if(timingReady){if(beat>=total){stopPractice();elapsed=0;lastBeat=-1;$('play').textContent='▶ Restart';return;}const e=events.find(e=>beat>=e.start&&beat<e.end);if(e)activate(e.sectionIndex,e.lineIndex);}
}
$('play').onclick=()=>{if(mode!=='practice'||!current)return;if(playing){stopPractice();return;}if($('sound').checked){try{audio=audio||new (window.AudioContext||window.webkitAudioContext)();void audio.resume();}catch(_){}}started=performance.now();playing=true;$('play').textContent='Ⅱ Pause';tickTimer=setInterval(tick,35);tick();};
$('reset').onclick=()=>{stopPractice();elapsed=0;lastBeat=-1;$('clock').textContent='0:00';activate(Number($('score').firstElementChild?.dataset.section||0),-1,true);};
$('tempoInput').onchange=()=>{const old=Number($('bpm').textContent)||100;const next=Math.max(20,Math.min(400,num($('tempoInput').value,old)));stopPractice();elapsed*=old/next;$('tempoInput').value=next;$('bpm').textContent=next;lastBeat=-1;};
$('sound').onchange=()=>{if($('sound').checked)try{audio=audio||new (window.AudioContext||window.webkitAudioContext)();void audio.resume();}catch(_){}};
$('prev').onclick=()=>jump(-1);$('next').onclick=()=>jump(1);$('back').onclick=()=>library();$('libraryMode').onclick=()=>library();$('liveMode').onclick=live;$('refresh').onclick=()=>library(true);$('search').oninput=renderLibrary;
$('resumeFollow').onclick=()=>{$('autoFollow').checked=true;activate(activeSection,activeLine,true);};
$('showChords').onchange=()=>{$('score').classList.toggle('hide-chords',!$('showChords').checked);$('score').classList.toggle('show-chords',$('showChords').checked);if(activeSection>=0)activate(activeSection,activeLine,true);};
function font(delta){scoreFont=Math.min(48,Math.max(14,scoreFont+delta));document.documentElement.style.setProperty('--score',scoreFont+'px');try{localStorage.setItem('darkstripes-font',String(scoreFont));}catch(_){}}
try{scoreFont=Math.max(14,Math.min(48,num(localStorage.getItem('darkstripes-font'),24)));}catch(_){}font(0);
$('smaller').onclick=()=>font(-2);$('larger').onclick=()=>font(2);
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch(_){status('Fullscreen is not supported on this browser.');}};
async function wakeLock(){if(wake){try{await wake.release();}catch(_){}wake=null;}if($('keepAwake').checked&&document.visibilityState==='visible'&&navigator.wakeLock)try{wake=await navigator.wakeLock.request('screen');}catch(_){}}
$('keepAwake').onchange=wakeLock;document.addEventListener('visibilitychange',wakeLock);document.addEventListener('pointerdown',()=>{if(!wake)void wakeLock();},{passive:true});
window.addEventListener('pagehide',()=>{stopLive();stopPractice();if(wake)void wake.release();});void library();
})();