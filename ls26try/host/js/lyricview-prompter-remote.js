/* LyricView -> legacy fullscreen Prompter remote.
 * Same-device fast path: BroadcastChannel/localStorage.
 * Cross-device: stage controls use liveLyrics; scroll arrows use the isolated
 * karaokeControl/prompterScroll document (one merge write per press).
 * Cloud writes confirm delivery to Firestore, not execution on another tablet.
 */
(() => {
  'use strict';
  const CHANNEL='ls26-prompter-remote-v1',STORAGE='ls26:prompter-remote-command-v1';
  const POSITION_KEY='ls26:prompter-remote-bottom-position-v4';
  const FIXED_TOP_POSITION_KEY='ls26:prompter-remote-fixed-position-v3';
  const PAGE_POSITION_KEY='ls26:prompter-remote-page-position-v2';
  const OLD_POSITION_KEY='ls26:prompter-remote-position-v1';
  const $=id=>document.getElementById(id);
  const SPEED_INCREMENT_KEY='ls26:prompterRemoteSpeedIncrement';
  const DEFAULT_SPEED_INCREMENT=0.10;
  const START_SPEED='0.80x';
  let speedStartId='',speedStartAt=0;
  const matchesSpeedStart=report=>!speedStartId||report?.speedStartId===speedStartId;
  const rememberSpeedStart=(id,at)=>{
    if(!id||Number(at||0)<speedStartAt)return;
    if(id!==speedStartId){speedStartId=id;setScrollSpeed(START_SPEED);}
    speedStartAt=Number(at||0);
  };
  const validSpeedIncrement=value=>Number.isFinite(value)&&value>=0.01&&value<=1;
  const normalizeSpeedIncrement=value=>Math.round(value*100)/100;
  let speedIncrement=DEFAULT_SPEED_INCREMENT;
  try{
    const saved=Number(localStorage.getItem(SPEED_INCREMENT_KEY));
    if(validSpeedIncrement(saved))speedIncrement=normalizeSpeedIncrement(saved);
  }catch(_){}
  function bindSpeedIncrement(){
    const input=$('ls26PrompterSpeedIncrement');
    if(!input)return;
    const show=()=>{input.value=speedIncrement.toFixed(2);};
    const save=()=>{
      const value=Number(input.value);
      if(!validSpeedIncrement(value))return;
      speedIncrement=normalizeSpeedIncrement(value);
      try{localStorage.setItem(SPEED_INCREMENT_KEY,String(speedIncrement));}catch(_){}
    };
    show();
    input.addEventListener('input',save);
    input.addEventListener('change',()=>{save();show();});
    input.addEventListener('blur',show);
  }
  window.addEventListener('storage',event=>{
    if(event.key!==SPEED_INCREMENT_KEY)return;
    const value=Number(event.newValue);
    speedIncrement=validSpeedIncrement(value)?normalizeSpeedIncrement(value):DEFAULT_SPEED_INCREMENT;
    const input=$('ls26PrompterSpeedIncrement');
    if(input)input.value=speedIncrement.toFixed(2);
  });
  let channel=null,lastRequest='',timeout=null,cloudWriteChain=Promise.resolve(),unsubscribeCloud=null;
  let loadedSong={songId:'',title:'',artist:'',year:''},lastSongSignature='',lastCueToken='';
  let drag=null,customPosition=false,positionRestored=false,userMoved=false;
  // Height-only resizes often mean Chrome's address/navigation bars hid on scroll.
  // They must never shift the remote or rewrite its saved screen position.
  let placementWidth=window.innerWidth;
  const panel=document.createElement('aside');
  panel.id='ls26PrompterRemote';
  panel.setAttribute('aria-label','Fullscreen Prompter remote');
  panel.hidden=true;
  panel.innerHTML=`
    <div class="ls26-prompter-remote-head" title="Drag to move Prompter Remote"><strong>PROMPTER REMOTE</strong>
      <span id="ls26PrompterRemoteSpeed" aria-label="Current singer scroll speed" aria-live="polite" style="font-size:12px;font-weight:800;color:#e3f8ff;white-space:nowrap;font-variant-numeric:tabular-nums">Speed: —</span>
      <span id="ls26PrompterRemoteStatus" role="status">Open Prompter tab</span>
    </div>
    <div class="ls26-prompter-remote-controls">
      <button type="button" data-remote="toggle" id="ls26PrompterRemotePlay" aria-pressed="false" aria-label="Play Prompter autoscroll">▶</button>
      <button type="button" data-remote="slower" aria-label="Decrease Prompter scroll speed">−</button>
      <button type="button" data-remote="faster" aria-label="Increase Prompter scroll speed">+</button>
      <button type="button" class="ls26-prompter-remote-arrow" data-remote="up" aria-label="Scroll Prompter up" title="Scroll Prompter up"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15l7-7 7 7"/></svg></button>
      <button type="button" class="ls26-prompter-remote-arrow" data-remote="down" aria-label="Scroll Prompter down" title="Scroll Prompter down"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg></button>
    </div>
    <div class="ls26-prompter-remote-stage-actions">
      <button type="button" data-remote="song" id="ls26PrompterSongCue">START SONG</button>
      <button type="button" data-remote="instrumental" id="ls26PrompterInstrumental" aria-pressed="false" disabled>INSTRUMENTAL / HOLD</button>
    </div>`;
  // LyricView only: move the existing arrow buttons, keeping their command path.
  const FLOATING_ARROWS_KEY='ls26:showPrompterFloatingArrows';
  let floatingArrows=null,arrowsToggle=null,arrowsVisible=true;
  try{arrowsVisible=localStorage.getItem(FLOATING_ARROWS_KEY)!=='false';}catch(_){}
  // Each floating arrow has its own drag handle and device-local position.
  const ARROW_POSITIONS_KEY='ls26:prompterArrowPositions:v1';
  let arrowPositions={};
  try{const saved=JSON.parse(localStorage.getItem(ARROW_POSITIONS_KEY)||'{}');if(saved&&typeof saved==='object')arrowPositions=saved;}catch(_){}
  const arrowWidgets=new Map();
  function placeArrow(widget,x,bottom){
    const rect=widget.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    const left=Math.max(6,Math.min(x,Math.max(6,window.innerWidth-rect.width-6)));
    const offset=Math.max(6,Math.min(bottom,Math.max(6,window.innerHeight-rect.height-6)));
    Object.assign(widget.style,{left:left+'px',right:'auto',top:'auto',bottom:offset+'px',transform:'none'});
  }
  function restoreArrowPositions(){
    if(!floatingArrows||floatingArrows.hidden)return;
    for(const [direction,widget] of arrowWidgets){
      const p=arrowPositions[direction];
      if(Number.isFinite(p?.x)&&Number.isFinite(p?.bottom))placeArrow(widget,p.x,p.bottom);
    }
  }
  function saveArrowPosition(direction,widget){
    const r=widget.getBoundingClientRect();
    if(!r.width||!r.height)return;
    arrowPositions[direction]={x:r.left,bottom:window.innerHeight-r.bottom};
    try{localStorage.setItem(ARROW_POSITIONS_KEY,JSON.stringify(arrowPositions));}catch(_){}
  }
  function wrapFloatingArrow(button){
    const direction=button.dataset.remote;
    const widget=document.createElement('div');widget.className='ls26-prompter-arrow-widget';widget.dataset.arrowDirection=direction;
    const handle=document.createElement('button');handle.type='button';handle.className='ls26-prompter-arrow-grip';
    handle.setAttribute('aria-label','Move Prompter '+direction+' arrow');handle.title='Hold and drag to reposition';
    handle.innerHTML='<span aria-hidden="true"></span>';
    widget.append(button,handle);arrowWidgets.set(direction,widget);floatingArrows.append(widget);
    let moving=null;
    handle.addEventListener('pointerdown',event=>{
      if(event.button!==0||moving)return;
      const r=widget.getBoundingClientRect();
      moving={id:event.pointerId,x:event.clientX,y:event.clientY,left:r.left,bottom:window.innerHeight-r.bottom,moved:false};
      handle.setPointerCapture(event.pointerId);event.preventDefault();event.stopPropagation();
    });
    handle.addEventListener('pointermove',event=>{
      if(moving?.id!==event.pointerId)return;
      const dx=event.clientX-moving.x,dy=event.clientY-moving.y;
      if(!moving.moved&&Math.hypot(dx,dy)<4)return;
      moving.moved=true;widget.classList.add('is-arrow-dragging');
      placeArrow(widget,moving.left+dx,moving.bottom-dy);event.preventDefault();
    });
    const finish=event=>{
      if(moving?.id!==event.pointerId)return;
      const moved=moving.moved;moving=null;widget.classList.remove('is-arrow-dragging');
      if(moved)saveArrowPosition(direction,widget);
      if(handle.hasPointerCapture(event.pointerId))handle.releasePointerCapture(event.pointerId);
    };
    for(const type of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(type,finish);
    handle.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();});
    handle.addEventListener('keydown',event=>{
      const delta={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,12],ArrowDown:[0,-12]}[event.key];
      if(!delta)return;event.preventDefault();event.stopPropagation();
      const r=widget.getBoundingClientRect();placeArrow(widget,r.left+delta[0],window.innerHeight-r.bottom+delta[1]);saveArrowPosition(direction,widget);
    });
  }
  const syncFloatingArrows=()=>{
    if(floatingArrows)floatingArrows.hidden=panel.hidden||!arrowsVisible;
    if(arrowsToggle)arrowsToggle.checked=arrowsVisible;
    if(floatingArrows&&!floatingArrows.hidden)restoreArrowPositions();
  };
  const setFloatingArrows=visible=>{
    arrowsVisible=Boolean(visible);
    try{localStorage.setItem(FLOATING_ARROWS_KEY,String(arrowsVisible));}catch(_){}
    syncFloatingArrows();
  };
  const closeFloatingRemote=()=>{
    // Use the same preference and visibility event as TOOLS and the quick strip.
    const toggle=$('ls26ShowPrompterRemote');
    if(toggle?.checked){toggle.click();return;}
    if(toggle)toggle.checked=false;
    try{localStorage.setItem('ls26:showPrompterRemote','false');}catch(_){}
    window.dispatchEvent(new CustomEvent('ls26:prompter-remote-visibility',{detail:{visible:false}}));
  };
  const setupFloatingControls=()=>{
    panel.classList.add('ls26-lyricview-remote');
    floatingArrows=document.createElement('div');
    floatingArrows.id='ls26PrompterFloatingArrows';
    floatingArrows.setAttribute('role','group');
    floatingArrows.setAttribute('aria-label','Singer Prompter scroll controls');
    floatingArrows.hidden=true;
    panel.querySelectorAll('.ls26-prompter-remote-arrow').forEach(wrapFloatingArrow);
    document.body.append(floatingArrows);
    window.addEventListener('resize',restoreArrowPositions);
    floatingArrows.addEventListener('click',event=>{
      const action=event.target.closest('button[data-remote]')?.dataset.remote;
      if(action==='up'||action==='down')send(action);
    });
    const head=panel.querySelector('.ls26-prompter-remote-head');
    const options=document.createElement('label');
    options.className='ls26-prompter-arrows-toggle';
    options.innerHTML='<input type="checkbox" id="ls26PrompterShowFloatingArrows" aria-label="Show floating Prompter scroll buttons"><span>ARROWS</span>';
    head.append(options);
    arrowsToggle=options.querySelector('input');
    arrowsToggle.addEventListener('change',()=>setFloatingArrows(arrowsToggle.checked));
    const close=document.createElement('button');
    close.type='button';close.id='ls26PrompterRemoteClose';close.textContent='×';
    close.title='Close Prompter Remote and floating scroll buttons';
    close.setAttribute('aria-label',close.title);
    close.addEventListener('click',closeFloatingRemote);
    head.append(close);
    window.addEventListener('storage',event=>{
      if(event.key===FLOATING_ARROWS_KEY){arrowsVisible=event.newValue!=='false';syncFloatingArrows();}
    });
    syncFloatingArrows();
  };
  let singerMode='waiting';
  const setScrollSpeed=speed=>{
    const label=$('ls26PrompterRemoteSpeed');
    if(!label)return;
    const value=String(speed||'').trim();
    const next=/^\d+(?:\.\d+)?[x×]$/.test(value)?'Speed: '+value.replace(/x$/,'×'):'Speed: —';
    if(label.textContent!==next)label.textContent=next;
  };
  const setSingerMode=mode=>{
    if(!['idle','waiting','running','instrumental','ended'].includes(mode))return;
    singerMode=mode;
    const hold=$('ls26PrompterInstrumental'),song=$('ls26PrompterSongCue');
    if(hold){
      hold.disabled=mode==='idle'||mode==='waiting'||mode==='ended';
      hold.setAttribute('aria-pressed',String(mode==='instrumental'));
      hold.textContent=mode==='instrumental'?'RESUME LYRICS':'INSTRUMENTAL / HOLD';
    }
    if(song){song.disabled=mode==='idle';song.textContent=mode==='running'||mode==='instrumental'?'END SONG':mode==='ended'?'START AGAIN':'START SONG';}
  };

  const setPlayState=playing=>{
    const button=$('ls26PrompterRemotePlay');
    if(!button)return;
    button.textContent=playing?'■':'▶';
    button.setAttribute('aria-pressed',String(playing));
    button.setAttribute('aria-label',playing?'Stop Prompter autoscroll':'Play Prompter autoscroll');
  };
  // Android Chrome collapses its top browser chrome as lyrics scroll. A
  // fixed TOP coordinate then moves up with that chrome in the physical screen,
  // unlike the bottom playback dock. Anchor the remote by BOTTOM instead.
  // All drag and persisted coordinates use the viewport's bottom edge.
  const viewportBottom=rect=>window.innerHeight-rect.bottom;
  const place=(x,bottomOffset)=>{
    const rect=panel.getBoundingClientRect();
    const left=Math.max(8,Math.min(x,Math.max(8,innerWidth-rect.width-8)));
    const bottom=Math.max(8,Math.min(bottomOffset,Math.max(8,innerHeight-rect.height-8)));
    Object.assign(panel.style,{left:left+'px',top:'auto',right:'auto',bottom:bottom+'px',transform:'none'});
    customPosition=true;
  };
  const savePosition=()=>{
    if(!customPosition)return;
    const r=panel.getBoundingClientRect();
    try{localStorage.setItem(POSITION_KEY,JSON.stringify({x:r.left,bottom:viewportBottom(r)}));}catch(_){}
  };
  const placeDefault=()=>{
    // Leave the fixed pixel bottom CSS anchor live, just like the playback dock.
    // In particular NEVER freeze the initial top pixel coordinate.
    Object.assign(panel.style,{left:'',top:'',right:'',bottom:'',transform:''});
    customPosition=false;
  };
  const restorePosition=()=>{
    if(positionRestored)return;
    positionRestored=true;
    try{
      const saved=JSON.parse(localStorage.getItem(POSITION_KEY)||'null');
      if(Number.isFinite(saved?.x)&&Number.isFinite(saved?.bottom)){
        userMoved=true;place(saved.x,saved.bottom);return;
      }
      // Convert earlier top-anchored saved positions once to bottom offsets.
      // This preserves user placement while avoiding subsequent Chrome jumps.
      const topSaved=JSON.parse(localStorage.getItem(FIXED_TOP_POSITION_KEY)||'null');
      if(Number.isFinite(topSaved?.x)&&Number.isFinite(topSaved?.y)){
        userMoved=true;
        place(topSaved.x,innerHeight-topSaved.y-panel.getBoundingClientRect().height);
        savePosition();return;
      }
      const page=JSON.parse(localStorage.getItem(PAGE_POSITION_KEY)||'null');
      if(Number.isFinite(page?.x)&&Number.isFinite(page?.y)){
        userMoved=true;
        place(page.x,innerHeight-(page.y-window.scrollY)-panel.getBoundingClientRect().height);
        savePosition();return;
      }
      const old=JSON.parse(localStorage.getItem(OLD_POSITION_KEY)||'null');
      if(Number.isFinite(old?.x)&&Number.isFinite(old?.y)){
        userMoved=true;
        place(old.x,innerHeight-old.y-panel.getBoundingClientRect().height);
        savePosition();return;
      }
    }catch(_){}
    placeDefault();
  };
  const enableDragging=()=>{
    const bar=panel.querySelector('.ls26-prompter-remote-head');
    bar.addEventListener('pointerdown',e=>{
      // The title is draggable; stage controls are independent touch actions.
      if(e.target.closest('button,input,label'))return;
      if(e.pointerType==='mouse'&&e.button!==0)return;
      const r=panel.getBoundingClientRect();
      drag={id:e.pointerId,startX:e.clientX,startY:e.clientY,left:r.left,bottom:viewportBottom(r)};
      bar.setPointerCapture(e.pointerId);
      bar.classList.add('is-dragging');
      e.preventDefault();
    });
    bar.addEventListener('pointermove',e=>{
      if(drag?.id!==e.pointerId)return;
      place(drag.left+e.clientX-drag.startX,drag.bottom-(e.clientY-drag.startY));
    });
    const end=e=>{
      if(drag?.id!==e.pointerId)return;
      drag=null;userMoved=true;bar.classList.remove('is-dragging');savePosition();
      if(bar.hasPointerCapture(e.pointerId))bar.releasePointerCapture(e.pointerId);
    };
    bar.addEventListener('pointerup',end);
    bar.addEventListener('pointercancel',end);
    bar.addEventListener('lostpointercapture',e=>{
      if(drag?.id===e.pointerId){
        drag=null;userMoved=true;bar.classList.remove('is-dragging');savePosition();
      }
    });
  };
  const show=visible=>{
    panel.hidden=!visible;
    syncFloatingArrows();
    if(visible)restorePosition();
    if(visible){$('ls26PrompterRemoteStatus').textContent='Cross-tablet ready';observeCloud();send('status');}
    else if(unsubscribeCloud){unsubscribeCloud();unsubscribeCloud=null;}
  };
  const getCurrentState=id=>({
    v:1,kind:'state',id,at:Date.now(),origin:'remote',
    mode:singerMode,playing:$('ls26PrompterRemotePlay')?.getAttribute('aria-pressed')==='true',
    songId:loadedSong.songId,title:loadedSong.title,artist:loadedSong.artist
  });
  const songFromDoc=data=>{
    if(!data||typeof data!=='object')return {songId:'',title:'',artist:'',year:''};
    const modern=data.prompterLyricsSource==='modern';
    const songId=String(modern?(data.prompterSongId||''):(data.currentSongId||data.currentLyricsSongId||data.songId||'')).trim();
    if(!songId)return {songId:'',title:'',artist:'',year:''};
    const song=data.song||{};
    return {
      songId,
      title:String(data.prompterSongTitle||data.songTitle||data.title||song.title||'').trim(),
      artist:String(data.prompterSongArtist||data.songArtist||data.artist||song.artist||'').trim(),
      year:String(data.prompterSongYear||data.songYear||data.year||song.year||'').trim()
    };
  };
  const syncSong=next=>{
    const signature=JSON.stringify(next);
    if(signature===lastSongSignature)return;
    loadedSong=next;lastSongSignature=signature;
    window.LS26PrompterRemoteCurrentSong={...next};
    window.dispatchEvent(new CustomEvent('ls26:prompter-remote-song',{detail:{...next}}));
  };
  const observeCloud=()=>{
    if(unsubscribeCloud)return;
    const sharedDb=window.db||window.LK?.db;
    if(!sharedDb?.collection)return;
    try{
      unsubscribeCloud=sharedDb.collection('karaokeControl').doc('liveLyrics')
        .onSnapshot(snapshot=>{
          if(!snapshot.exists)return;
          const data=snapshot.data()||{};
          syncSong(songFromDoc(data));
          const cueToken=String(data.prompterRequestToken||'');
          const newCue=Boolean(cueToken&&lastCueToken&&cueToken!==lastCueToken);
          lastCueToken=cueToken;
          if(newCue){speedStartId='';speedStartAt=0;setScrollSpeed('');}
          const start=data.prompterSpeedStart;
          if(start&&String(start.cueToken||'')===cueToken)rememberSpeedStart(start.id,start.at);
          const state=data.prompterRemoteState;
          if(state?.v===1&&state.kind==='state'&&
             ['idle','waiting','running','instrumental','ended'].includes(state.mode)){
            if(!loadedSong.songId&&state.songId)
              syncSong({songId:String(state.songId),title:String(state.title||''),
                artist:String(state.artist||''),year:''});
            // A reopening remote must honour the current song's last state,
            // not reset it merely because a different cue token was seen.
            // Conversely, ignore stale stages belonging to another song.
            const matchingSong=!state.songId||!loadedSong.songId||state.songId===loadedSong.songId;
            if(matchingSong&&(!newCue||state.mode==='waiting'||Boolean(state.songId&&state.songId===loadedSong.songId)))
              receive(state);
            else {setSingerMode('waiting');setPlayState(false);}
          }else if(newCue || (loadedSong.songId&&singerMode==='idle')){
            setSingerMode('waiting');setPlayState(false);
          }
          // The receiver publishes its measured speed separately from stage commands.
          const speed=data.prompterScrollSpeed;
          if(speed&&String(speed.cueToken||'')===cueToken&&matchesSpeedStart(speed))setScrollSpeed(speed.value);
        },error=>{console.warn('Prompter remote state subscription failed:',error);
          const status=$('ls26PrompterRemoteStatus');if(status)status.textContent='Sync unavailable';});
    }catch(error){console.warn('Prompter remote state unavailable:',error);}
  };
  const post=packet=>{
    try{channel?.postMessage(packet);}catch(_){}
    try{localStorage.setItem(STORAGE,JSON.stringify(packet));}catch(_){}
  };
  const send=action=>{
    if(panel.hidden)return;
    const id=String(Date.now())+'-'+Math.random().toString(36).slice(2,8);
    lastRequest=id;
    const wasPlaying=$('ls26PrompterRemotePlay')?.getAttribute('aria-pressed')==='true';
    const previousMode=singerMode;
    const previousSpeedStart={id:speedStartId,at:speedStartAt,label:$('ls26PrompterRemoteSpeed')?.textContent||''};
    const restoreStart=()=>{
      if(speedStartId!==id)return;
      speedStartId=previousSpeedStart.id;speedStartAt=previousSpeedStart.at;
      const label=$('ls26PrompterRemoteSpeed');if(label)label.textContent=previousSpeedStart.label;
    };
    if(action==='toggle'&&singerMode==='running')setPlayState(!wasPlaying);
    if(action==='song'){
      const next=singerMode==='running'||singerMode==='instrumental'?'ended':'running';
      setSingerMode(next);
      // Revealing lyrics is not the same as starting autoscroll.
      setPlayState(false);
    }
    if(action==='instrumental'){
      const next=singerMode==='instrumental'?'running':'instrumental';
      setSingerMode(next);setPlayState(next==='running');
    }
    const packet={v:1,kind:'command',id,action,at:Date.now()};
    // Carry the sender's saved increment to the singer tablet; no settings
    // document, extra read or write is needed for a remote speed adjustment.
    if(action==='slower'||action==='faster')packet.speedIncrement=speedIncrement;
    const projected=getCurrentState(id);
    // Optional idempotent targets prevent two controllers starting or ending
    // the same song twice when they tap at nearly the same moment.
    if(action==='song'||action==='instrumental')packet.targetMode=projected.mode;
    const starting=action==='song'&&packet.targetMode==='running';
    if(starting){
      packet.resetSpeed=true;
      packet.speedStartId=id;
      rememberSpeedStart(id,packet.at);
      projected.speed=START_SPEED;
      projected.speedStartId=id;
    }
    const startUpdate=starting?{
      prompterSpeedStart:{id,at:packet.at,cueToken:lastCueToken},
      prompterScrollSpeed:{value:START_SPEED,cueToken:lastCueToken,speedStartId:id,origin:'remote'}
    }:{};
    if(action==='toggle')packet.targetPlaying=projected.playing;
    post(packet);
    clearTimeout(timeout);
    const status=$('ls26PrompterRemoteStatus');
    if(action==='status'){
      // Local-tab discovery is free; remote availability cannot be verified here.
      timeout=setTimeout(()=>{if(lastRequest===id)status.textContent='Cross-tablet ready';},1500);
      return;
    }
    status.textContent='Sending…';
    const sharedDb=window.db||window.LK?.db;
    if(!sharedDb?.collection){
      if(['toggle','song','instrumental'].includes(action))setPlayState(wasPlaying);
      setSingerMode(previousMode);
      if(starting)restoreStart();
      status.textContent='Cloud sync unavailable';return;
    }
    // Serialize taps to prevent ordered +/-/Play commands overtaking each other.
    // Never write on autoscroll frames or touch singer lyrics/scroll sync fields.
    const arrow=action==='up'||action==='down';
    cloudWriteChain=cloudWriteChain.catch(()=>{}).then(async()=>{
      const control=sharedDb.collection('karaokeControl');
      if(arrow){
        // Arrow taps change position only. Do not rewrite song/cue or play state
        // and do not wake every liveLyrics subscriber on each adjustment.
        try{
          await control.doc('prompterScroll').set({prompterRemoteCommand:packet},{merge:true});
          return;
        }catch(error){
          // A denied write cannot have delivered the command. Keep compatibility
          // with a deployment using a narrower set of Firestore permissions.
          if(error?.code!=='permission-denied'&&error?.code!=='firestore/permission-denied')throw error;
          await control.doc('liveLyrics').set({prompterRemoteCommand:packet},{merge:true});
          return;
        }
      }
      await sharedDb.collection('karaokeControl').doc('liveLyrics').set({prompterRemoteCommand:packet,prompterRemoteState:projected,...startUpdate},{merge:true});
    }).then(()=>{
      if(lastRequest===id&&!status.textContent.startsWith('Connected'))
        status.textContent='Sent via Firestore';
    }).catch(error=>{
      console.warn('Prompter cross-tablet command failed:',error);
      if(lastRequest===id&&!status.textContent.startsWith('Connected')){
        if(['toggle','song','instrumental'].includes(action))setPlayState(wasPlaying);
        setSingerMode(previousMode);
        if(starting)restoreStart();
        status.textContent='Sync failed — check sign-in';
      }
    });
  };
  const receive=packet=>{
    if(!packet||packet.v!==1||packet.kind!=='state'||!packet.id)return;
    // A singer countdown from a previous cue cannot reset the new remote.
    if(packet.cueToken&&lastCueToken&&packet.cueToken!==lastCueToken)return;
    // The Prompter also broadcasts a ready status with no matching request.
    const status=$('ls26PrompterRemoteStatus'),play=$('ls26PrompterRemotePlay');
    if(!status||!play)return;
    // State from a Firestore command is an intended state, not a singer-device
    // acknowledgement. Only the singer's direct state message confirms it.
    if(packet.origin==='prompter'||packet.origin==null){
      clearTimeout(timeout);
      lastRequest='';
      status.textContent='Connected';
    }
    if(packet.speed&&packet.origin==='prompter'&&matchesSpeedStart(packet))setScrollSpeed(packet.speed);
    setPlayState(Boolean(packet.playing));
    if(packet.mode)setSingerMode(packet.mode);
    window.LS26PrompterRemoteCurrentState={...packet};
    window.dispatchEvent(new CustomEvent('ls26:prompter-remote-state',{detail:{...packet}}));
  };
  function start(){
    bindSpeedIncrement();
    // Standalone Admin phone controller embeds this exact remote rather than
    // maintaining a duplicate set of Firestore command handlers.
    const phoneMount=document.getElementById('phonePrompterRemoteMount');
    (phoneMount||document.body).append(panel);
    if(!phoneMount){setupFloatingControls();enableDragging();}
    window.addEventListener('resize',()=>{
      const width=window.innerWidth;
      // Ignore height-only browser UI changes, including Chrome on Android
      // showing/hiding its address bar when scrolling the lyrics.
      if(Math.abs(width-placementWidth)<24)return;
      placementWidth=width;
      if(panel.hidden)return;
      if(!userMoved){placeDefault();return;}
      if(customPosition){
        const r=panel.getBoundingClientRect();
        place(r.left,viewportBottom(r));
        savePosition();
      }
    });
    panel.addEventListener('click',event=>{
      const action=event.target.closest('button[data-remote]')?.dataset.remote;
      if(action&&['toggle','slower','faster','up','down','instrumental','song'].includes(action))send(action);
    });
    try{
      channel=new BroadcastChannel(CHANNEL);
      channel.onmessage=e=>receive(e.data);
    }catch(_){channel=null;}
    window.addEventListener('storage',event=>{
      if(event.key!==STORAGE||!event.newValue)return;
      try{receive(JSON.parse(event.newValue));}catch(_){}
    });
    window.addEventListener('ls26:prompter-remote-visibility',event=>show(event.detail?.visible===true));
    window.addEventListener('ls26:prompter-lyrics-sent',event=>{
      speedStartId='';speedStartAt=0;
      setSingerMode('waiting');setPlayState(false);setScrollSpeed('');
      // The sender's liveLyrics SEND LYRICS write is the authoritative cue.
      // This local reset is immediate while the Firestore snapshot arrives.
    });
    // The host's actual song-completion action must also finish the singer
    // stage when it is running, regardless of which remote is visible.
    window.addEventListener('ls26:song-finished',()=>{
      if(singerMode==='running'||singerMode==='instrumental')send('song');
    });
    // This setting is owned by performance.js; Karaoke Tools is separate.
    // Preserve the old default when a standalone/older page lacks the toggle.
    show($('ls26ShowPrompterRemote')?.checked ?? $('ls26ShowKaraoke')?.checked===true);
    window.addEventListener('pagehide',()=>{clearTimeout(timeout);channel?.close();unsubscribeCloud?.();},{once:true});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});
  else start();
})();
