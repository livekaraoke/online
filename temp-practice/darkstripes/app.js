/* Dark Stripes companion. Read-only live follow; owner-only shared drum-cue edits. */
(() => {
'use strict';
const $=id=>document.getElementById(id), status=s=>$('status').textContent=s;
const db=firebase.initializeApp(window.LKFirebaseProjects.PROJECTS.LIVEKARAOKESUITE).firestore();
const cache=new Map(), pending=new Map(), timingCache=new Map(), storageKey='darkstripes-library-v1';
let ids=new Set(), songs=[], loaded=false, loading=null, mode='library', current=null, currentId='', activeSection=-1, activeLine=-1, unsubscribe=null, epoch=0, liveState=null, livePendingId='', liveErrorId='', staleTimer=0, wake=null;
let events=[], total=0, meter=4, playing=false, elapsed=0, started=0, tickTimer=0, lastBeat=-1, audio=null, scoreFont=24, timingReady=false;

let sectionPlan=new Map(), timedResult=null, manualTimeline=false, cueIndex=-1, editing=false, countTimer=0, countFlash=0, lastProgressKey='';
const prefsKey='darkstripes-display-v4', localCueKey='darkstripes-cues-v1';
function readJSON(key,fallback){try{return JSON.parse(localStorage.getItem(key)||'null')??fallback;}catch(_){return fallback;}}
function writeJSON(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true;}catch(_){return false;}}
const defaults={lyrics:'partial',chords:true,follow:true,awake:true,focus:true,stage:true,lyric:48,heading:36,chord:36,cue:36,bar:24,library:23};
const previousPrefs=readJSON(prefsKey,{});const prefs={...defaults,...previousPrefs};
// One-time migration: upgrade unchanged old defaults, retain deliberate adjustments.
if(!previousPrefs.blackThemeV1){const oldDefaults={lyric:34,heading:25,chord:27,cue:30,chords:false,focus:false};for(const [k,v] of Object.entries(oldDefaults))if(previousPrefs[k]===v||previousPrefs[k]===undefined)prefs[k]=defaults[k];prefs.blackThemeV1=true;}let localCues=readJSON(localCueKey,{});
const sizeDefs=[['lyric','Lyrics','--score',18,80],['heading','Section titles','--heading-size',16,60],['chord','Chords','--chord-size',14,64],['cue','Drum cues','--cue-size',16,64],['bar','Bar counts','--bar-size',14,40],['library','Library titles','--library-size',16,34]];
const presets={compact:{lyric:36,heading:27,chord:28,cue:28,bar:19,library:20},large:{lyric:48,heading:36,chord:36,cue:36,bar:24,library:23},xl:{lyric:58,heading:42,chord:40,cue:42,bar:28,library:26}};
function positive(v,max=256){const n=Number(v);return Number.isInteger(n)&&n>0&&n<=max?n:null;}
function cleanCue(raw={},section){if(!raw||typeof raw!=='object'||(raw.sectionTitle&&raw.sectionTitle!==String(section?.title||'')))return {};return raw;}
function cueFor(song,index){const section=song.sections[index];return {...cleanCue(song.darkStripesDrums?.[index],section),...cleanCue(localCues[song.id]?.[index],section)};}
function formatBars(n){return Number.isInteger(n)?String(n):String(Math.round(n*100)/100);}
function meterOf(song,timing){const m=timing?.meter,parts=String(song?.timeSignature||'').match(/^(\d+)\s*\/\s*(\d+)$/);const top=positive(m?.beatsPerBar,64)||positive(parts?.[1],64)||4,bottom=positive(m?.beatUnit,64)||positive(parts?.[2],64)||4;return {top,bottom,unit:4/bottom,bar:top*4/bottom};}
let musicalPoints=[],layoutPoints=[],layoutDirty=true,practiceBeat=0,liveFrame=0,liveAnchor=null,liveSignature='',liveLocalOffset=0,liveFollowY=null,liveDisconnected=false;
const timeline=window.LS26PrompterTimeline;
function sectionData(song,t){
 const m=meterOf(song,t?.timing),valid=['VALID','RECONCILED','PARTIAL'].includes(t?.status),timing=valid?t.timing:null;
 const plans=new Map(),points=[];let start=0,estimated=false;
 for(const [i,s] of (song.sections||[]).entries()){
  if(['hostnote','host-note','tab','separator','performancenote','performance-note'].includes(String(s.type||'').toLowerCase()))continue;
  const rows=drumSectionRows(s),cue=cueFor(song,i),manual=positive(cue.barCount),repeats=positive(cue.repeatCount,32)||1;
  const source={index:i,visible:true,rows};
  const part=timeline.build([source],timing,{meter:{beatsPerBar:m.top,beatUnit:m.bottom},bars:2});
  const raw=part.totalBeats||2*m.bar,beats=manual?manual*repeats*m.bar:raw;
  const scale=beats/raw;
  if(!manual&&(part.estimated||!part.totalBeats))estimated=true;
  const p={index:i,title:s.title||('Section '+(i+1)),cue,manual,repeats,bars:beats/m.bar,start,beats,timedBeats:part.timed?raw:0,meter:m};
  plans.set(i,p);
  points.push({sectionIndex:i,lineIndex:-1,beat:start});
  for(const row of part.points)points.push({sectionIndex:i,lineIndex:Number(row.key.split(':')[1]),beat:start+row.beat*scale});
  start+=beats;
 }
 return {plans,points,total:start,m,estimated};
}
function rebuildTimeline(t){
 timedResult=t||null;const data=sectionData(current,t);sectionPlan=data.plans;meter=data.m.bar;total=data.total;musicalPoints=data.points;
 events=[...sectionPlan.values()].map(p=>({start:p.start,end:p.start+p.beats,sectionIndex:p.index,lineIndex:-1}));
 timingReady=total>0&&events.length>0;manualTimeline=data.estimated||[...sectionPlan.values()].some(p=>p.manual);layoutDirty=true;
 updatePracticeStatus();
}
function measureMusical(){
 if(!layoutDirty)return;layoutDirty=false;
 const box=$('score'),bounds=box.getBoundingClientRect(),max=Math.max(0,box.scrollHeight-box.clientHeight),focus=box.clientHeight*.5;
 const points=[];let lastY=0;
 for(const p of musicalPoints){
  const card=box.querySelector('[data-section="'+p.sectionIndex+'"]');
  if(!card)continue;
  const line=p.lineIndex<0?null:[...card.querySelectorAll('.line.lyric')].find(el=>Number(el.dataset.line)===p.lineIndex&&!el.hidden&&el.getClientRects().length);
  // Hidden lyrics keep their time; the next displayed line or heading is
  // the next geometric anchor. Section-only mode still follows the headings.
  if(p.lineIndex>=0&&!line)continue;
  const rect=(line||card.querySelector('.section-header')||card).getBoundingClientRect();
  const y=Math.max(lastY,Math.min(max,Math.max(0,box.scrollTop+rect.top-bounds.top+rect.height/2-focus)));
  if(points.length&&Math.abs(points.at(-1).beat-p.beat)<.00001){points[points.length-1]={beat:p.beat,y};}else points.push({beat:p.beat,y});
  lastY=y;
 }
 if(points.length&&points.at(-1).beat<total)points.push({beat:total,y:points.at(-1).y});
 layoutPoints=points;
}
function applyMusical(beat,{follow=true}={}){
 if(!current||!timingReady)return;
 measureMusical();const pos=Math.max(0,Math.min(total,beat)),event=events.find(e=>pos>=e.start&&pos<e.end)||events.at(-1);
 if(event){activate(event.sectionIndex,-1,false,true);showProgress(event.sectionIndex,pos);}
 if(follow&&layoutPoints.length){const box=$('score');box.scrollTop=timeline.position(layoutPoints,pos);lastWrittenScroll=box.scrollTop;}
}
function anchorBeat(anchor,now=Date.now()){if(!anchor)return 0;return Number(anchor.beat||0)+(anchor.playing?Math.max(0,now-anchor.atMs)*anchor.bpm/60000:0);}
function stopLiveFrame(){if(liveFrame)cancelAnimationFrame(liveFrame);liveFrame=0;}
function renderLiveFrame(){
 liveFrame=0;if(mode!=='live'||!current||!liveAnchor)return;
 const beat=anchorBeat(liveAnchor)+liveLocalOffset,box=$('score');
 if(liveFollowY!==null&&!layoutDirty&&Math.abs(box.scrollTop-liveFollowY)>3){measureMusical();liveLocalOffset=timeline.beatAt(layoutPoints,box.scrollTop,beat)-anchorBeat(liveAnchor);}
 const position=anchorBeat(liveAnchor)+liveLocalOffset;
 applyMusical(position,{follow:$('autoFollow').checked});
 liveFollowY=box.scrollTop;
 $('livePhase').textContent=position<0?'COUNT-IN':position>=total&&liveAnchor.playing?'TIMELINE COMPLETE':livePhase(liveState);
 if(liveAnchor.playing&&position<total&&!liveDisconnected)liveFrame=requestAnimationFrame(renderLiveFrame);
}
function resumeMusicalFollow(){liveLocalOffset=0;liveFollowY=null;stopLiveFrame();renderLiveFrame();}
function cueKind(text){return /\b(stop|drop out|break|cut|re-enter|reenter|ending|half.time|double.time|crash|fill|build|no snare)\b/i.test(text);}
function appendCue(parent,label,text,bar=null){if(!text)return;const el=document.createElement('div');el.className='drum-cue'+(cueKind(text)?' special':'');if(bar!==null)el.dataset.bar=String(bar);const tag=document.createElement('small');tag.textContent=label;const content=document.createElement('span');content.textContent=text;el.append(tag,content);parent.append(el);}
function sectionHeader(card,s,i){
 const p=sectionPlan.get(i),head=document.createElement('div');head.className='section-header';const title=document.createElement('h2');title.textContent=s.title||('Section '+(i+1));head.append(title);
 if(p){const tag=document.createElement('span');tag.className='bar-tag'+(p.bars===null?' unknown':'');tag.textContent=p.bars===null?'BARS —':p.manual&&p.repeats>1?p.manual+' × '+p.repeats+' = '+formatBars(p.bars)+' BARS':formatBars(p.bars)+' BARS';tag.title=p.manual?'Manually entered':p.timedBeats?'Saved timing / estimates':'Estimated two bars per lyric line';head.append(tag);
 const edit=document.createElement('button');edit.className='edit-section';edit.textContent='Edit';edit.onclick=()=>openCue(i);head.append(edit);}
 card.append(head);
 if(p){const cues=document.createElement('div');cues.className='drum-cues';appendCue(cues,'GROOVE',p.cue.pattern);appendCue(cues,'ENTRY',p.cue.entry,1);for(const marker of Array.isArray(p.cue.markers)?p.cue.markers:[]){if(positive(marker.bar,8192))appendCue(cues,'BAR '+marker.bar,marker.text,marker.bar);}appendCue(cues,'EXIT',p.cue.exit,p.bars===null?null:Math.ceil(p.bars));card.append(cues);}
}
function applyLyrics(){layoutDirty=true;
 const mode=prefs.lyrics;
 for(const card of $('score').querySelectorAll('.section')){
  const rows=[...card.querySelectorAll('.line.lyric')], chorus=/chorus|refrain/i.test(card.querySelector('h2')?.textContent||'');
  for(const el of card.querySelectorAll('.lyric-omission'))el.remove();
  for(let i=0;i<rows.length;i++){const row=rows[i];row.hidden=mode==='none'||(mode==='partial'&&!chorus&&i>=2&&i<rows.length-2);}
  for(const row of card.querySelectorAll('.line.blank'))row.hidden=mode!=='full';
  if(mode==='partial'&&!chorus&&rows.length>4){const gap=document.createElement('div');gap.className='lyric-omission';gap.textContent='···';rows[1].after(gap);}
 }
}
function refreshScore(){if(!current)return;layoutDirty=true;const index=activeSection,line=activeLine;renderScore(current);activate(index<0?Number($('score').firstElementChild?.dataset.section||0):index,line,true);}
function showProgress(section,beat=null){
 const card=$('score').querySelector('[data-section="'+Number(section)+'"]'),hidden=!card;const p=hidden?null:sectionPlan.get(section),nextCard=nextVisibleSection(section),next=nextCard?{title:nextCard.querySelector('h2')?.textContent}:null;const fallback=hidden?(visibleScoreCards().length?'Section hidden':'—'):card.querySelector('h2')?.textContent;
 let value=p?.bars===null||!p?'—':formatBars(p.bars)+' bars',frac=0,bar=null;
 if(p&&Number.isFinite(beat)&&p.beats!==null){const offset=Math.max(0,Math.min(p.beats-0.00001,beat-p.start));bar=Math.floor(offset/p.meter.bar)+1;const within=Math.floor((offset%p.meter.bar)/p.meter.unit)+1;value=bar+'/'+formatBars(p.bars)+' · '+within+'/'+p.meter.top;frac=offset/p.beats;}
 const key=section+'|'+value+'|'+next?.title+'|'+fallback;
 if(key!==lastProgressKey){lastProgressKey=key;$('currentSection').textContent=p?.title||fallback||'—';$('barBeat').textContent=value;$('nextSection').textContent=next?.title||'—';$('score').querySelectorAll('.drum-cue.now').forEach(el=>el.classList.remove('now'));if(bar!==null){for(const el of $('score').querySelectorAll('[data-section="'+section+'"] .drum-cue[data-bar]'))if(Number(el.dataset.bar)===bar)el.classList.add('now');}}
 $('barProgress').style.width=(frac*100)+'%';
}
function stopCount(){clearTimeout(countTimer);clearTimeout(countFlash);countTimer=0;$('countIn').classList.remove('pulse','down');$('countIn').classList.add('faded');$('countInLabel').textContent='TAP FOR 4-BAR VISUAL COUNT-IN';}
function countIn(){
 if(!current)return;if(countTimer){stopCount();return;}
 const m=meterOf(current,timedResult?.timing),rate=mode==='live'?num(liveState?.bpm,bpm(current)):num($('tempoInput').value,bpm(current)),interval=60000/rate*m.unit,limit=m.top*4,origin=performance.now();
 let count=0;$('countIn').classList.remove('faded');
 function flash(){if(count>=limit){stopCount();return;}const beat=count%m.top,bar=Math.floor(count/m.top)+1;$('countInLabel').textContent='BAR '+bar+'/4  ·  BEAT '+(beat+1)+'/'+m.top;$('countIn').classList.add(beat===0?'down':'pulse');countFlash=setTimeout(()=>$('countIn').classList.remove('pulse','down'),Math.min(120,interval*.45));count++;countTimer=setTimeout(flash,Math.max(0,origin+count*interval-performance.now()));}
 flash();
}
function updatePrefs(){layoutDirty=true;for(const [key,,css,min,max] of sizeDefs){const v=Math.max(min,Math.min(max,num(prefs[key],defaults[key])));prefs[key]=v;document.documentElement.style.setProperty(css,v+'px');if(key==='lyric'||key==='heading')document.documentElement.style.setProperty('--stage-'+key,v+'px');const r=$('size-'+key),o=$('value-'+key);if(r)r.value=v;if(o)o.textContent=v+'px';}for(const [name,id] of [['compact','presetCompact'],['large','presetLarge'],['xl','presetXL']])$(id).classList.toggle('selected',Object.entries(presets[name]).every(([k,v])=>prefs[k]===v));writeJSON(prefsKey,prefs);}
function applyPrefs(){layoutDirty=true;
 $('lyricsMode').value=$('lyricsSetting').value=prefs.lyrics;$('showChords').checked=prefs.chords;$('autoFollow').checked=prefs.follow;$('keepAwake').checked=prefs.awake;$('focusView').checked=prefs.focus;$('stageDefault').checked=prefs.stage;
 $('score').classList.toggle('hide-chords',!prefs.chords);$('score').classList.toggle('show-chords',prefs.chords);$('score').classList.toggle('focus-view',prefs.focus);applyLyrics();updatePrefs();
}
function openCue(i){
 if(!current||mode!=='practice')return;stopPractice();const p=sectionPlan.get(i);if(!p)return;cueIndex=i;$('cueTitle').textContent='Drum cues · '+p.title;$('cueBars').value=p.manual||'';$('cueBars').placeholder=p.bars===null?'Unknown':formatBars(p.bars)+' (timed)';$('cueRepeats').value=p.repeats||1;$('cuePattern').value=p.cue.pattern||'';$('cueEntry').value=p.cue.entry||'';$('cueExit').value=p.cue.exit||'';$('cueMarkers').value=(Array.isArray(p.cue.markers)?p.cue.markers:[]).map(x=>x.bar+' | '+x.text).join('\n');$('cueMessage').textContent='';$('authFields').hidden=true;$('cueDialog').showModal();
}
function getCue(){
 const bars=$('cueBars').value.trim(),repeats=positive($('cueRepeats').value,32),barCount=bars?positive(bars):null;if((bars&&!barCount)||!repeats)throw Error('Use whole positive bars and repeats (1–256 bars, 1–32 repeats).');
 const markers=[];for(const line of $('cueMarkers').value.split('\n')){if(!line.trim())continue;const match=line.match(/^\s*(\d+)\s*\|\s*(.+)$/);if(!match||!positive(match[1],8192)||barCount&&Number(match[1])>barCount*repeats)throw Error('Use bar | cue, within the section total: '+line);markers.push({bar:Number(match[1]),text:match[2].trim().slice(0,300)});}
 markers.sort((a,b)=>a.bar-b.bar);return {sectionTitle:String(current.sections[cueIndex].title||''),barCount,repeatCount:repeats,pattern:$('cuePattern').value.trim().slice(0,500),entry:$('cueEntry').value.trim().slice(0,300),exit:$('cueExit').value.trim().slice(0,300),markers:markers.slice(0,80)};
}
async function saveCue(shared){
 const song=current,id=currentId,index=cueIndex;try{const cue=getCue();if(shared){
 const auth=firebase.auth();if(!auth.currentUser){$('authFields').hidden=false;$('cueMessage').textContent='Sign in, then select Save shared.';return;}
 await db.collection('lyrics').doc(id).update({['darkStripesDrums.'+index]:cue});song.darkStripesDrums={...(song.darkStripesDrums||{}),[index]:cue};if(localCues[id])delete localCues[id][index];writeJSON(localCueKey,localCues);
 }else{localCues[id]={...(localCues[id]||{}),[index]:cue};if(!writeJSON(localCueKey,localCues))throw Error('Device storage unavailable. Use shared saving.');}
 if(currentId!==id||mode!=='practice')return;stopPractice();elapsed=0;practiceBeat=0;lastBeat=-1;$('clock').textContent='0:00';rebuildTimeline(timedResult);lastProgressKey='';refreshScore();$('cueDialog').close();status(shared?'Shared drum cues saved.':'Drum cues saved on this device only.');
 }catch(e){$('cueMessage').textContent=e.message;}
}
async function getTiming(id,song){let t=timingCache.get(id);if(!t){t=await LS26TimingStore.create({db,document}).load(id,song);if(['VALID','RECONCILED','UNTIMED','PARTIAL','NEEDS_REVIEW'].includes(t.status))timingCache.set(id,t);}return t;}


let scrollKind='scroll',scrollRate=1,scrollFrame=0,scrollLast=0,scrollY=0,lastWrittenScroll=0,videoPlayer=null,videoGeneration=0,videoId='',videoReady=false,videoPlaying=false,youtubeAPI=null;
const speedKey='darkstripes-scroll-speeds-v1';
let savedSpeeds=readJSON(speedKey,{});
const clampRate=v=>Math.max(.1,Math.min(10,Number.isFinite(Number(v))&&Number(v)>0?Number(v):1));
function updateScrollRate(save=false){$('speedReset').textContent=scrollRate.toFixed(2)+'×';$('speedDown').disabled=scrollRate<=.1;$('speedUp').disabled=scrollRate>=10;if(save&&currentId){savedSpeeds[currentId]=scrollRate;writeJSON(speedKey,savedSpeeds);}}
function setScrollRate(v){scrollRate=clampRate(v);updateScrollRate(true);}
function updatePracticeStatus(){
 if(mode!=='practice')return;
 if(scrollKind==='scroll')$('timingStatus').textContent='BPM-based auto-scroll • '+(manualTimeline?'Saved timing / estimated bars':'Saved musical timing')+' • Adjustable speed';
 else $('timingStatus').textContent=timingReady?(manualTimeline?'Section bar timing • Auto-follow':'Saved timing • Auto-follow'):'No complete timing • Use auto-scroll or manual sections';
}
function setScrollKind(v){scrollKind=v==='timed'?'timed':'scroll';$('practiceFollow').value=scrollKind;$('speedDown').disabled=scrollKind==='timed'||scrollRate<=.1;$('speedUp').disabled=scrollKind==='timed'||scrollRate>=10;$('speedReset').disabled=scrollKind==='timed';updatePracticeStatus();if(playing&&scrollKind==='scroll')startSmooth();else stopSmooth();}
function stopSmooth(){if(scrollFrame)cancelAnimationFrame(scrollFrame);scrollFrame=0;scrollLast=0;}
function scrollAnchor(){
 const box=$('score'),y=box.getBoundingClientRect().top+Math.min(100,box.clientHeight*.2);
 let active=null;for(const card of box.querySelectorAll('.section')){if(!active)active=card;if(card.getBoundingClientRect().top<=y+1)active=card;else break;}
 if(active)activate(Number(active.dataset.section),-1,false,true);
}
function startSmooth(){
 stopSmooth();const box=$('score');measureMusical();if(Math.abs(box.scrollTop-lastWrittenScroll)>3&&layoutPoints.length)practiceBeat=timeline.beatAt(layoutPoints,box.scrollTop,practiceBeat);lastWrittenScroll=box.scrollTop;
 function frame(now){
  if(!playing||mode!=='practice'||scrollKind!=='scroll'){stopSmooth();return;}
  const dt=scrollLast?Math.min(250,now-scrollLast):0;scrollLast=now;
  measureMusical();
  if(Math.abs(box.scrollTop-lastWrittenScroll)>3&&layoutPoints.length)practiceBeat=timeline.beatAt(layoutPoints,box.scrollTop,practiceBeat);
  practiceBeat=Math.min(total,practiceBeat+dt*num($('tempoInput').value,bpm(current))/60000*scrollRate);
  applyMusical(practiceBeat,{follow:$('autoFollow').checked});lastWrittenScroll=box.scrollTop;
  if(timingReady&&practiceBeat>=total&&!videoId){stopPractice();$('play').textContent='▶ Restart';return;}
  scrollFrame=requestAnimationFrame(frame);
 }
 scrollFrame=requestAnimationFrame(frame);
}
function startPractice(fromVideo=false){
 if(mode!=='practice'||!current||playing)return;
 if(!fromVideo&&$('play').disabled)return;
 if(scrollKind==='timed'&&!timingReady){setScrollKind('scroll');}
 if($('sound').checked&&!fromVideo){try{audio=audio||new (window.AudioContext||window.webkitAudioContext)();void audio.resume();}catch(_){}}
 started=performance.now();playing=true;$('play').textContent='Ⅱ Pause';tickTimer=setInterval(tick,35);if(scrollKind==='scroll')startSmooth();tick();
}
function youtubeLinks(song){
 const raw=Array.isArray(song?.youtubeLinks)&&song.youtubeLinks.length?song.youtubeLinks:[song?.youtubeLink||''],labels=Array.isArray(song?.youtubeLinkLabels)?song.youtubeLinkLabels:[],seen=new Set(),result=[];
 for(let i=0;i<raw.length;i++){try{const u=new URL(String(raw[i]||'').trim());if(!['http:','https:'].includes(u.protocol))continue;const host=u.hostname.toLowerCase(),yt=['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','youtu.be','www.youtube-nocookie.com','youtube-nocookie.com'].includes(host);if(!yt)continue;let id=host==='youtu.be'?u.pathname.split('/')[1]:u.pathname==='/watch'?u.searchParams.get('v'):/^\/(shorts|embed|live|v)\//.test(u.pathname)?u.pathname.split('/')[2]:null;if(!/^[A-Za-z0-9_-]{11}$/.test(id||''))id=null;const key=id||u.href;if(seen.has(key))continue;seen.add(key);result.push({id,url:u.href,label:String(labels[i]||'').trim()||'YouTube '+(i+1)});}catch(_){}}
 return result;
}
function renderYoutube(song){
 const panel=$('youtubePanel'),links=$('youtubeLinks');links.replaceChildren();panel.hidden=mode!=='practice';if(panel.hidden)return;const items=youtubeLinks(song);
 if(!items.length){const empty=document.createElement('span');empty.className='no-links';empty.textContent='No YouTube links saved for this song.';links.append(empty);return;}
 for(const item of items){const el=document.createElement(item.id?'button':'a');el.textContent=item.label;if(item.id){el.type='button';el.dataset.video=item.id;el.onclick=()=>selectVideo(item);}else{el.href=item.url;el.target='_blank';el.rel='noopener noreferrer';}links.append(el);}
}
function loadYoutubeAPI(){
 if(window.YT?.Player)return Promise.resolve(window.YT);
 if(youtubeAPI)return youtubeAPI;
 youtubeAPI=new Promise((resolve,reject)=>{let timer;const previous=window.onYouTubeIframeAPIReady;window.onYouTubeIframeAPIReady=()=>{clearTimeout(timer);try{previous?.();}catch(_){}if(window.YT?.Player)resolve(window.YT);else reject(Error('YouTube player unavailable.'));};const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';script.async=true;script.onerror=()=>{clearTimeout(timer);reject(Error('YouTube could not load.'));};timer=setTimeout(()=>reject(Error('YouTube player timed out.')),15000);document.head.append(script);}).catch(e=>{youtubeAPI=null;throw e;});
 return youtubeAPI;
}
function closeYoutube(pausePractice=true){
 videoGeneration++;videoPlaying=false;videoReady=false;videoId='';if(pausePractice&&playing)stopPractice(false);try{videoPlayer?.destroy();}catch(_){}videoPlayer=null;
 $('videoFrame').replaceChildren();const mount=document.createElement('div');mount.id='youtubeMount';$('videoFrame').append(mount);$('videoArea').hidden=true;$('youtubeLinks').querySelectorAll('button').forEach(b=>b.classList.remove('selected'));
}
async function selectVideo(item){
 if(mode!=='practice'||!current||!item.id)return;
 closeYoutube();stopPractice(false);setScrollKind('scroll');$('sound').checked=false;practiceBeat=0;elapsed=0;lastBeat=-1;$('clock').textContent='0:00';activate(Number($('score').firstElementChild?.dataset.section||0),-1,true);$('score').scrollTop=0;
 const generation=videoGeneration;videoId=item.id;$('videoArea').hidden=false;$('openYoutube').href=item.url;$('videoStatus').textContent='Loading video…';$('youtubeLinks').querySelectorAll('button').forEach(b=>b.classList.toggle('selected',b.dataset.video===item.id));
 try{const YT=await loadYoutubeAPI();if(generation!==videoGeneration||mode!=='practice')return;videoPlayer=new YT.Player('youtubeMount',{width:'100%',height:'100%',videoId:item.id,playerVars:{autoplay:1,playsinline:1,rel:0,origin:location.origin},events:{
 onReady:e=>{if(generation!==videoGeneration)return;videoReady=true;$('videoStatus').textContent='Press play if video does not start automatically.';try{e.target.playVideo();}catch(_){}},
 onStateChange:e=>{if(generation!==videoGeneration||mode!=='practice')return;const state=e.data;if(state===YT.PlayerState.PLAYING){videoPlaying=true;$('videoStatus').textContent='Playing • Lyrics scrolling';if(scrollKind!=='scroll')setScrollKind('scroll');startPractice(true);}
 else if(state===YT.PlayerState.PAUSED||state===YT.PlayerState.BUFFERING||state===YT.PlayerState.ENDED||state===YT.PlayerState.CUED){videoPlaying=false;stopPractice(false);$('videoStatus').textContent=state===YT.PlayerState.ENDED?'Video finished':state===YT.PlayerState.BUFFERING?'Buffering • Scroll paused':'Video paused • Scroll paused';}},
 onError:()=>{if(generation!==videoGeneration)return;videoPlaying=false;stopPractice(false);$('videoStatus').textContent='Video unavailable for embedded playback. Use Open YouTube or close video.';},
 onAutoplayBlocked:()=>{if(generation===videoGeneration)$('videoStatus').textContent='Tap play in the video to start scrolling.';}
 }});}catch(e){if(generation===videoGeneration)$('videoStatus').textContent=e.message+' Use Open YouTube or close video.';}
}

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
  title.textContent=song.title||'Untitled';artist.textContent=song.artist||'';meta.className='meta';const key=document.createElement('span'),tempo=document.createElement('span');key.className='song-key';key.textContent=song.key||'—';key.setAttribute('aria-label','Key '+(song.key||'unknown'));tempo.className='song-bpm';tempo.textContent=(song.userBpm||song.originalBpm||'—')+' BPM';meta.append(key,tempo);left.append(title,artist);b.append(left,meta);b.onclick=()=>openPractice(song.id);$('songs').append(b);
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
function stopLive(){stopLiveFrame();liveAnchor=null;liveSignature='';liveLocalOffset=0;liveFollowY=null;liveDisconnected=false;if(unsubscribe){unsubscribe();unsubscribe=null;}clearInterval(staleTimer);liveState=null;livePendingId='';liveErrorId='';}
function stopPractice(pauseVideo=true){stopSmooth();if(pauseVideo&&videoPlaying){try{videoPlayer?.pauseVideo();}catch(_){}videoPlaying=false;}if(playing){elapsed+=performance.now()-started;}playing=false;clearInterval(tickTimer);$('play').textContent='▶ Start';$('beat').className='';}
function setStage(on){layoutDirty=true;document.body.classList.toggle('performance',on);$('performanceMode').textContent=on?'Exit stage':'Stage mode';$('performanceMode').setAttribute('aria-pressed',String(on));if(on){editing=false;document.body.classList.remove('editing');$('editMode').setAttribute('aria-pressed','false');}}
function clearPlayer(){stopLiveFrame();layoutPoints=[];musicalPoints=[];layoutDirty=true;practiceBeat=0;lastWrittenScroll=0;liveAnchor=null;liveSignature='';liveLocalOffset=0;liveFollowY=null;closeYoutube(false);stopCount();sectionPlan=new Map();timedResult=null;lastProgressKey='';manualTimeline=false;editing=false;document.body.classList.remove('editing');setStage(false);$('editMode').setAttribute('aria-pressed','false');$('currentSection').textContent=$('barBeat').textContent=$('nextSection').textContent='—';$('barProgress').style.width='0%';current=null;currentId='';activeSection=-1;activeLine=-1;events=[];total=0;elapsed=0;lastBeat=-1;timingReady=false;$('score').replaceChildren();$('clock').textContent='0:00';$('player').hidden=true;}
function setMode(next){epoch++;stopPractice();stopLive();clearPlayer();mode=next;document.body.dataset.mode=next;$('editMode').hidden=next!=='practice';$('library').hidden=next!=='library';$('practiceControls').hidden=next==='live';$('liveControls').hidden=next!=='live';for(const [id,selected] of [['libraryMode',next!=='live'],['liveMode',next==='live']]){$(id).classList.toggle('selected',selected);$(id).setAttribute('aria-pressed',String(selected));}}
async function library(force=false){setMode('library');const token=epoch;status('Loading The Dark Stripes setlist…');try{await loadLibrary(force);if(token===epoch)status(songs.length===ids.size?'Choose a song to practise.':'Some setlist songs could not be loaded. Refresh to retry.');}catch(e){if(token===epoch)status('Library unavailable: '+e.message);}}
function sectionVisibleOnDrumPrompter(section) {
 const type=String(section?.type||'lyrics').toLowerCase();
 if(type==='separator')return false;
 if(section&&Object.prototype.hasOwnProperty.call(section,'visibleOnDrumPrompter'))return section.visibleOnDrumPrompter===true;
 return !['tab','hostnote','host-note'].includes(type);
}
function visibleScoreCards(){return [...$('score').querySelectorAll('.section[data-section]')];}
function nextVisibleSection(index){return visibleScoreCards().find(card=>Number(card.dataset.section)>Number(index))||null;}
function drumSectionRows(section){
 const type=String(section.type||'lyrics').toLowerCase();
 if(['hostnote','host-note','tab'].includes(type)){
  let text=String(section.text||'');
  if(type==='tab'||!text.trim()){
   const parsed=new DOMParser().parseFromString(String(section.html||''),'text/html');
   parsed.body.querySelectorAll('script,style,button,select,textarea').forEach(el=>el.remove());
   parsed.body.querySelectorAll('br').forEach(el=>el.replaceWith(parsed.createTextNode('\n')));
   parsed.body.querySelectorAll('div,p,li,tr').forEach(el=>el.append(parsed.createTextNode('\n')));
   text=parsed.body.textContent||text;
  }
  return text.split(/\r?\n/).filter(line=>line.trim()).map((line,i)=>({kind:type==='tab'?'drum-tab':'cue',text:line,sourceLineIndex:i}));
 }
 return LS26SingerLines.section({...section,visibleOnSingerScreen:true},document,{includeBlankLines:true,preservePerformanceNoteText:true});
}
function renderScore(song){layoutDirty=true;
 $('title').textContent=song.title||'Untitled';$('artist').textContent=song.artist||'';$('bpm').textContent=bpm(song);$('key').textContent=song.key||'—';$('tempoInput').value=bpm(song);$('score').replaceChildren();
 for(const [i,section] of (song.sections||[]).entries()){
  if(!sectionVisibleOnDrumPrompter(section))continue;
  const rows=drumSectionRows(section);
  if(!rows.length&&!section.title)continue;
  const card=document.createElement('section');card.className='section';card.dataset.section=String(i);
  sectionHeader(card,section,i);
  for(const row of rows){
   const line=document.createElement('div');line.className='line '+row.kind;line.dataset.line=String(row.sourceLineIndex);
   if(row.guitarHtml&&row.kind==='lyric'){const parsed=new DOMParser().parseFromString(row.guitarHtml,'text/html').body.textContent; if(parsed&&parsed!==row.text){line.dataset.chordtext='1';const a=document.createElement('span'),b=document.createElement('span');a.className='plain';a.textContent=row.text;b.className='full';b.textContent=parsed;line.append(a,b);}else line.textContent=row.text;}
   else line.textContent=row.text;
   card.append(line);
  }
  $('score').append(card);
 }
 if(!visibleScoreCards().length){const empty=document.createElement('p');empty.className='score-empty';empty.textContent='No sections enabled for DRUM PROMPTER. Enable sections in LyricsCreator and save.';$('score').append(empty);}
 applyLyrics();$('player').hidden=false;$('score').scrollTop=0;activeSection=-1;activeLine=-1;lastProgressKey='';
}
function activate(section,line=-1,force=false,noScroll=false){
 // Smooth practice scrolling highlights sections only, including after display changes.
 line=-1;
 if(!force&&section===activeSection&&line===activeLine)return;
 const target=$('score').querySelector('[data-section="'+Number(section)+'"]');if(!target){$('score').querySelectorAll('.active').forEach(el=>el.classList.remove('active'));activeSection=section;activeLine=-1;showProgress(section);return;}
 $('score').querySelectorAll('.active').forEach(el=>el.classList.remove('active'));target.classList.add('active');
 const rows=[...target.querySelectorAll('.line')], visible=rows.filter(r=>!r.hidden&&!r.classList.contains('blank')&&($('showChords').checked||!r.classList.contains('chord'))), exact=line>=0?(visible.find(r=>Number(r.dataset.line)===line&&!r.classList.contains('cue'))||visible.find(r=>Number(r.dataset.line)>=line&&!r.classList.contains('cue'))):null;
 if(exact)exact.classList.add('active');activeSection=section;activeLine=line;showProgress(section);
 if(!noScroll&&($('autoFollow').checked||force)){const el=exact||target, box=$('score');box.scrollTo({top:box.scrollTop+el.getBoundingClientRect().top-box.getBoundingClientRect().top-Math.min(100,box.clientHeight*.2),behavior:'auto'});}
}
async function openPractice(id){
 if(!ids.has(id))return;
 setMode('practice');const token=epoch;status('Loading song…');
 try{const song=await getSong(id);if(token!==epoch)return;current=song;currentId=id;setStage(Boolean(prefs.stage));scrollRate=clampRate(savedSpeeds[id]??song.hostScrollSpeed??1);setScrollKind('scroll');updateScrollRate();rebuildTimeline(null);renderScore(current);renderYoutube(song);$('play').disabled=false;activate(Number($('score').firstElementChild?.dataset.section||0));status('Practice mode • Independent from LyricView');$('timingStatus').textContent='Loading saved timings…';
 const t=await getTiming(id,song).catch(()=>null);if(token!==epoch)return;const tempo=num($('tempoInput').value,bpm(song));rebuildTimeline(t);const box=$('score'),position=box.scrollTop;refreshScore();$('tempoInput').value=tempo;$('bpm').textContent=tempo;if(playing&&scrollKind==='scroll'){box.scrollTop=position;layoutDirty=true;measureMusical();practiceBeat=timeline.beatAt(layoutPoints,position,practiceBeat);lastWrittenScroll=box.scrollTop;}$('play').disabled=false;updatePracticeStatus();}
 catch(e){if(token===epoch)status('Song unavailable: '+e.message);}
}
function livePhase(s){if(s?.countingIn&&anchorBeat(liveAnchor)<0)return 'COUNT-IN';return ({preview:'READY',playing:'PLAYING',paused:'PAUSED',complete:'SONG COMPLETE'})[s?.phase]||'WAITING';}
async function handleLive(s,token){
 if(token!==epoch||mode!=='live')return;
 liveState=s;
 if(!s||!s.songId){liveErrorId='';clearPlayer();status('Waiting for LyricView…');return;}
 if(!ids.has(s.songId)){liveErrorId='';clearPlayer();status('Current LyricView song is outside The Dark Stripes setlist.');return;}
 if(currentId!==s.songId){
  if(liveErrorId!==s.songId)liveErrorId='';
  if(livePendingId===s.songId||liveErrorId===s.songId)return;
  livePendingId=s.songId;clearPlayer();status('Loading live song…');
  try{const song=await getSong(s.songId);if(token!==epoch||liveState?.songId!==s.songId)return;
    const t=await getTiming(s.songId,song).catch(()=>null);if(token!==epoch||liveState?.songId!==s.songId)return;
    current=song;currentId=s.songId;setStage(Boolean(prefs.stage));rebuildTimeline(t);renderScore(song);
  }catch(e){if(token===epoch){liveErrorId=s.songId;status('Live song unavailable: '+e.message+' • Reopen Live Follow to retry.');}return;}
  finally{if(token===epoch&&livePendingId===s.songId)livePendingId='';}
 }
 if(token!==epoch||liveState?.songId!==currentId)return;
 const latest=liveState,rate=Math.max(20,Math.min(400,num(latest.bpm,bpm(current)))),clock=latest.clock;
 const signature=JSON.stringify([latest.songId,latest.phase,latest.updatedAtMs,clock?.sequence,clock?.atMs]);
 if(signature===liveSignature){if(liveAnchor?.playing&&!liveFrame&&!liveDisconnected&&anchorBeat(liveAnchor)+liveLocalOffset<total)renderLiveFrame();return;}liveSignature=signature;
 const previous=anchorBeat(liveAnchor);
 const position=Number.isFinite(clock?.beat)?clock.beat:Number.isFinite(latest.sync?.logicalBeat)?latest.sync.logicalBeat:latest.phase==='preview'?0:liveAnchor?previous:sectionPlan.get(latest.sync?.sourceIndex)?.start||0;
 liveAnchor={beat:position,atMs:Number(clock?.atMs||latest.updatedAtMs)||Date.now(),bpm:rate,playing:latest.phase==='playing'&&latest.playing===true&&clock?.playing!==false&&!latest.sync?.improvHeld};
 if(latest.phase==='preview'||latest.phase==='complete')liveLocalOffset=0;
 $('bpm').textContent=Math.round(rate);$('livePhase').textContent=livePhase(latest);liveFollowY=null;
 status('Live Follow • Locally calculated musical scroll • No periodic Firebase updates');
 stopLiveFrame();renderLiveFrame();
}
async function live(){setMode('live');const token=epoch;status('Connecting to LyricView…');try{await loadLibrary();if(token!==epoch)return;unsubscribe=db.collection('karaokeControl').doc('liveLyrics').onSnapshot(doc=>{const d=doc.data();liveDisconnected=false;void handleLive(d?.reset||!d?.singerV3?null:d.singerV3,token);},e=>{if(token===epoch){liveDisconnected=true;stopLiveFrame();status('Live connection unavailable: '+e.message);}});}catch(e){if(token===epoch)status('Live Follow unavailable: '+e.message);}}
function jump(delta){const sections=[...$('score').querySelectorAll('.section')], index=sections.findIndex(el=>Number(el.dataset.section)===activeSection);const el=index<0?(delta>0?sections.find(card=>Number(card.dataset.section)>activeSection):[...sections].reverse().find(card=>Number(card.dataset.section)<activeSection)):sections[Math.max(0,Math.min(sections.length-1,index+delta))];if(!el)return;const n=Number(el.dataset.section);if(timingReady&&scrollKind==='timed'){const e=events.find(e=>e.sectionIndex===n);if(e){elapsed=e.start*60000/num($('tempoInput').value);started=performance.now();lastBeat=-1;}}if(mode==='practice'&&scrollKind==='scroll'){practiceBeat=sectionPlan.get(n)?.start||0;layoutDirty=true;applyMusical(practiceBeat);lastWrittenScroll=$('score').scrollTop;}else activate(n,-1,true);}
function click(beat){if(!$('sound').checked||!audio||videoId)return;try{const osc=audio.createOscillator(),gain=audio.createGain();osc.frequency.value=beat%meter===0?1000:700;gain.gain.setValueAtTime(.12,audio.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.06);osc.connect(gain);gain.connect(audio.destination);osc.start();osc.stop(audio.currentTime+.065);}catch(_){}}
function tick(){
 if(!playing)return;const ms=elapsed+performance.now()-started, beat=ms*num($('tempoInput').value)/60000, whole=Math.floor(beat);
 if(whole!==lastBeat){lastBeat=whole;$('beat').className=whole%meter===0?'downbeat':'flash';click(whole);setTimeout(()=>{if(lastBeat===whole)$('beat').className='';},100);}
 const seconds=Math.floor(ms/1000);$('clock').textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
 if(timingReady&&scrollKind==='timed'){if(beat>=total){stopPractice();elapsed=0;lastBeat=-1;$('play').textContent='▶ Restart';return;}const e=events.find(e=>beat>=e.start&&beat<e.end);if(e){activate(e.sectionIndex,e.lineIndex);showProgress(e.sectionIndex,beat);}}
}
$('play').onclick=()=>{if(mode!=='practice'||!current)return;if(playing){stopPractice();return;}if(videoId){if(videoReady){try{videoPlayer.playVideo();}catch(_){}}return;}const box=$('score');if(scrollKind==='scroll'&&practiceBeat>=total){box.scrollTop=0;practiceBeat=0;elapsed=0;lastBeat=-1;}startPractice();};
$('practiceFollow').onchange=()=>{if(videoId){$('practiceFollow').value='scroll';return;}stopPractice();elapsed=0;lastBeat=-1;practiceBeat=sectionPlan.get(activeSection)?.start||0;setScrollKind($('practiceFollow').value);if(scrollKind==='timed'&&timingReady){const e=events.find(e=>e.sectionIndex===activeSection);if(e)elapsed=e.start*60000/num($('tempoInput').value);} };
$('speedDown').onclick=()=>setScrollRate(Math.round((scrollRate-.1)*100)/100);$('speedUp').onclick=()=>setScrollRate(Math.round((scrollRate+.1)*100)/100);$('speedReset').onclick=()=>setScrollRate(current?.hostScrollSpeed??1);$('closeVideo').onclick=()=>closeYoutube();
$('reset').onclick=()=>{stopCount();stopPractice();if(videoReady){try{videoPlayer.seekTo(0,true);videoPlayer.pauseVideo();}catch(_){}}elapsed=0;lastBeat=-1;$('clock').textContent='0:00';activate(Number($('score').firstElementChild?.dataset.section||0),-1,true);$('score').scrollTop=0;};
$('tempoInput').onchange=()=>{stopCount();const old=Number($('bpm').textContent)||100;const next=Math.max(20,Math.min(400,num($('tempoInput').value,old)));stopPractice();elapsed*=old/next;$('tempoInput').value=next;$('bpm').textContent=next;lastBeat=-1;};
$('sound').onchange=()=>{if($('sound').checked)try{audio=audio||new (window.AudioContext||window.webkitAudioContext)();void audio.resume();}catch(_){}};
$('prev').onclick=()=>jump(-1);$('next').onclick=()=>jump(1);$('back').onclick=()=>library();$('libraryMode').onclick=()=>library();$('liveMode').onclick=live;$('refresh').onclick=()=>library(true);$('search').oninput=renderLibrary;
$('resumeFollow').onclick=()=>{prefs.follow=true;applyPrefs();if(mode==='live')resumeMusicalFollow();else activate(activeSection,activeLine,true);};

for(const [key,label,,min,max] of sizeDefs){const row=document.createElement('label');row.className='range';const text=document.createElement('span');text.textContent=label;const r=document.createElement('input');r.type='range';r.min=min;r.max=max;r.id='size-'+key;r.oninput=()=>{prefs[key]=Number(r.value);updatePrefs();};const out=document.createElement('span');out.id='value-'+key;row.append(text,r,out);$('sizeControls').append(row);}
function lyrics(v){prefs.lyrics=v;applyPrefs();if(activeSection>=0)activate(activeSection,activeLine,true);}
$('lyricsMode').onchange=()=>lyrics($('lyricsMode').value);$('lyricsSetting').onchange=()=>lyrics($('lyricsSetting').value);
$('showChords').onchange=()=>{prefs.chords=$('showChords').checked;applyPrefs();if(activeSection>=0)activate(activeSection,activeLine,true);};
$('autoFollow').onchange=()=>{prefs.follow=$('autoFollow').checked;applyPrefs();};
$('focusView').onchange=()=>{prefs.focus=$('focusView').checked;applyPrefs();};
$('displayButton').onclick=()=>$('settingsDialog').showModal();$('closeDisplay').onclick=()=>$('settingsDialog').close();
$('resetSizes').onclick=()=>{Object.assign(prefs,presets.large);updatePrefs();};
$('smaller').onclick=()=>{for(const [k,, ,min] of sizeDefs)prefs[k]=Math.max(min,prefs[k]-2);updatePrefs();};$('larger').onclick=()=>{for(const [k,,, ,max] of sizeDefs)prefs[k]=Math.min(max,prefs[k]+2);updatePrefs();};
$('performanceMode').onclick=()=>{const on=!document.body.classList.contains('performance');prefs.stage=on;setStage(on);updatePrefs();};
$('stageDefault').onchange=()=>{prefs.stage=$('stageDefault').checked;updatePrefs();};
for(const [name,id] of [['compact','presetCompact'],['large','presetLarge'],['xl','presetXL']])$(id).onclick=()=>{Object.assign(prefs,presets[name]);updatePrefs();};
$('stageSmaller').onclick=()=>$('smaller').click();$('stageLarger').onclick=()=>$('larger').click();$('stageFull').onclick=()=>$('full').click();
$('editMode').onclick=()=>{editing=!editing;document.body.classList.toggle('editing',editing);$('editMode').setAttribute('aria-pressed',String(editing));};
$('countIn').onclick=countIn;
$('cancelCue').onclick=()=>$('cueDialog').close();$('saveLocal').onclick=()=>saveCue(false);$('saveCue').onclick=()=>saveCue(true);
$('ownerLogin').onclick=async()=>{try{await firebase.auth().signInWithEmailAndPassword($('ownerEmail').value.trim(),$('ownerPassword').value);$('ownerPassword').value='';$('authFields').hidden=true;$('cueMessage').textContent='Signed in. Select Save shared.';}catch(e){$('ownerPassword').value='';$('cueMessage').textContent=e.message;}};
applyPrefs();
window.addEventListener('resize',()=>{layoutDirty=true;});document.fonts?.ready?.then(()=>{layoutDirty=true;});
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch(_){status('Fullscreen is not supported on this browser.');}};
async function wakeLock(){if(wake){try{await wake.release();}catch(_){}wake=null;}if($('keepAwake').checked&&document.visibilityState==='visible'&&navigator.wakeLock)try{wake=await navigator.wakeLock.request('screen');}catch(_){}}
$('keepAwake').onchange=()=>{prefs.awake=$('keepAwake').checked;applyPrefs();void wakeLock();};document.addEventListener('visibilitychange',wakeLock);document.addEventListener('pointerdown',()=>{if(!wake)void wakeLock();},{passive:true});
window.addEventListener('pagehide',()=>{stopLive();stopPractice();closeYoutube(false);stopCount();if(wake)void wake.release();});void library();
})();