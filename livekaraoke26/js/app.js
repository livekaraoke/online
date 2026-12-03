(() => {
  "use strict";
  const db = window.BillyLeeDB;
  const $ = id => document.getElementById(id);
  const terminalStatuses = new Set(["played","completed","abandoned","left","deleted","deletedbyhost","declined","cancelled"]);
  let activeSessionId = "";
  let activeSession = null;
  let controlData = {};
  let runOrder = [];
  let performedRunRows = [];
  let sessionUnsub = null;
  let songs = [];
  let requestSubmitting = false;
  let catalogueLoading = false;
  let catalogueError = false;
  let cataloguePromise = null;
  const debugCatalogue = new URLSearchParams(location.search).has("debugCatalogue");
  let publicSetlist = null;
  let requestListeners = [];
  let sessionRequests = [];
  let sessionRequestsUnsub = null;
  let watchedRequestSessionId = "";
  let latestEvents = [];
  let selectedRequestSongId = "";
  let elapsedTimer = null;
  const ARTIST_BROWSE_CATEGORY = "__artist__";
  const DEFAULT_REQUEST_CATEGORIES = [
    {id:"80s",label:"80s",subtitle:"1980–1989",enabled:true,mode:"rule",rule:"80s",songIds:[]},
    {id:"90s",label:"90s",subtitle:"1990–1999",enabled:true,mode:"rule",rule:"90s",songIds:[]},
    {id:"rock",label:"ROCK",subtitle:"Rock songs",enabled:true,mode:"rule",rule:"rock",songIds:[]},
    {id:"pop",label:"POP",subtitle:"Pop songs",enabled:true,mode:"rule",rule:"pop",songIds:[]}
  ];
  const DEFAULT_REQUEST_FAQS = [
    {id:"how-request",question:"How do I request a song?",answer:"Open SONGS, search or scroll through the list, then tap REQUEST SONG. Add an optional note and tap SEND REQUEST. Browsing is available anytime, but requests require a live event."},
    {id:"after-send",question:"What happens after I send it?",answer:"Your request starts as pending. When accepted it appears in LiveSuite Run Order and MY REQUESTS shows your live queue position."},
    {id:"change-request",question:"Can I change my request?",answer:"You can edit your note while the request is still waiting or queued. You can also cancel your own request before it starts playing."},
    {id:"rejected",question:"Why was my request rejected?",answer:"If the host rejects or removes a request, MY REQUESTS shows REJECTED together with the reason supplied by the host."},
    {id:"queue",question:"Queue position",answer:"Queue positions follow LiveSuite Run Order and may change when the host reorders the performance."},
    {id:"tips",question:"Tips",answer:"Add a note if you need a different key, want to sing with someone, or want the host to know something before your turn."}
  ];
  const DEFAULT_WEBSITE_CONTENT = {
    categoryCardSize:82,
    instagramUrl:"https://www.instagram.com/billylee.mt",
    facebookUrl:"https://www.facebook.com/billylee.mt",
    aboutShort:"Billy Lee is a Malta-based singer, guitarist and live performer with over 20 years of experience on stage. His solo performances combine guitar, vocals and live looping to build arrangements in real time, ranging from stripped-back acoustic songs to a fuller, layered sound.\n\nHaving performed at venues, concerts and festivals in Malta and the UK, Billy brings a broad repertoire and an adaptable approach to every show. Alongside his solo work, he is the frontman and guitarist of hard rock band Roxanna and also provides Live Karaoke, an interactive live music experience built around audience song requests and live performance.",
    aboutDetailed:"Billy Lee is a singer, guitarist and live performer based in Malta, with more than two decades of experience performing at venues, concerts, festivals and private events in Malta and the UK.\n\nHis solo setup is centred around guitar, vocals and live looping. Using a loop station, parts are recorded and layered live — rhythm guitar, lead parts, percussion and vocal harmonies can all be built into an arrangement in real time. This allows a solo performance to develop naturally from a simple acoustic foundation into a much fuller sound, without relying on a fixed backing arrangement.\n\nThe repertoire covers a wide range of material, with a strong foundation in rock alongside acoustic and contemporary favourites. Rather than reproducing every song in exactly the same way, arrangements can be adapted to the setting, the audience and the pace of the night. Requests and spontaneous changes are part of that approach, keeping the performance flexible and genuinely live.\n\nBilly is also behind Live Karaoke, an interactive live music experience that puts the audience at the centre of the performance. Guests choose and request songs to sing live, backed by Billy on guitar and vocals. It combines the accessibility of karaoke with the spontaneity and interaction of a live musician, allowing each performance to adapt to the singer and the room.\n\nBilly has also worked extensively in band settings. He currently fronts Roxanna, a Malta-based hard rock band formed in 2023, performing as lead vocalist and guitarist alongside Billy B on bass and backing vocals and Salvo on drums. The band draws from classic and modern hard rock, with elements of grunge and alternative rock, and also performs acoustic material in more intimate settings.\n\nWhether performing solo, hosting Live Karaoke or playing with Roxanna, the focus remains on musicianship, strong arrangements and audience connection - adapting each show to the setting and the people in the room."
  };
  let websiteRequestSettings = {
    enableLiveRequestTestMode:false,
    requestTestSessionId:"",
    showCategoryCards:true,
    showArtistSearchCard:true,
    categoryCardSize:DEFAULT_WEBSITE_CONTENT.categoryCardSize,
    categories:DEFAULT_REQUEST_CATEGORIES.map(item=>({...item})),
    faqs:DEFAULT_REQUEST_FAQS.map(item=>({...item})),
    instagramUrl:DEFAULT_WEBSITE_CONTENT.instagramUrl,
    facebookUrl:DEFAULT_WEBSITE_CONTENT.facebookUrl,
    aboutShort:DEFAULT_WEBSITE_CONTENT.aboutShort,
    aboutDetailed:DEFAULT_WEBSITE_CONTENT.aboutDetailed
  };
  let editingRequestNoteId = "";
  const DEFAULT_TYPE_COLORS = {"Live Karaoke":"#36a9e1","Roxanna":"#d96ce0","Solo":"#53c985","Texanna":"#f08a45","Other":"#a5adb3"};
  let eventTypeColors = {...DEFAULT_TYPE_COLORS};

  function escapeHTML(v){return String(v ?? "").replace(/[&<>\"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));}
  function dateFromEvent(e){
    if (e?.scheduledStartAt?.toDate) return e.scheduledStartAt.toDate();
    if (!e?.date) return null;
    const d = new Date(`${e.date}T${e.startTime || "00:00"}:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  function eventIsUpcoming(e){
    if(!e || e.status === "Cancelled" || e.completedAt) return false;
    const ss=String(e.sessionStatus||"").toLowerCase();
    if(ss === "active" || ss === "ended") return false;
    if(activeSessionId && (e.linkedSessionId===activeSessionId || e.id===controlData.eventId)) return false;
    return true;
  }
  function eventSort(a,b){return (dateFromEvent(a)?.getTime() || 9e15) - (dateFromEvent(b)?.getTime() || 9e15);}
  function formatDateParts(e){
    const d = dateFromEvent(e);
    if (!d) return {dow:"",day:"—",month:""};
    return {dow:d.toLocaleDateString("en-GB",{weekday:"short"}).toUpperCase(),day:String(d.getDate()).padStart(2,"0"),month:["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"][d.getMonth()]};
  }
  function formatTime(e){
    const raw=e?.startTime || ""; if(!raw) return "TBC";
    const [h,m]=raw.split(":").map(Number); if(!Number.isFinite(h)) return raw;
    return new Date(2000,0,1,h,m||0).toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit",hour12:false});
  }
  function typeClass(type){return String(type||"Other").toLowerCase().replace(/[^a-z0-9]+/g,"-");}
  function typeColor(type){return eventTypeColors[type] || DEFAULT_TYPE_COLORS[type] || "#a5adb3";}
  function typePillStyle(type){const c=typeColor(type);return `--event-type-color:${escapeHTML(c)}`;}
  function eventLocality(e){
    return e?.venueLocality || e?.locality || e?.location || "";
  }
  function eventCard(e, compact=false){
    const d=formatDateParts(e);
    const type=e.type||"Other";
    const venue=e.venue||e.name||"Event";
    const locality=eventLocality(e);
    if(compact){
      return `<button class="hero-gig" data-event-id="${escapeHTML(e.id)}"><div class="date"><small>${d.dow}</small><strong>${d.day}</strong><small>${d.month}</small></div><div class="event-copy hero-event-copy"><b>${escapeHTML(venue)}</b>${locality?`<span class="hero-locality">${escapeHTML(locality)}</span>`:""}</div><div class="event-time"><span class="clock-icon" aria-hidden="true">◷</span>${escapeHTML(formatTime(e))}</div><span class="chev">›</span></button>`;
    }
    const time12 = (()=>{const raw=e?.startTime||"";if(!raw)return "TBC";const [h,m]=raw.split(":").map(Number);if(!Number.isFinite(h))return raw;return new Date(2000,0,1,h,m||0).toLocaleTimeString("en-US",{hour:"numeric",minute:"2-digit",hour12:true});})();
    return `<button class="gig-row" data-event-id="${escapeHTML(e.id)}"><div class="gig-date"><small>${d.dow}</small><strong>${d.day}</strong><small>${d.month}</small></div><div class="gig-copy"><b>${escapeHTML(venue)}</b>${locality?`<span>${escapeHTML(locality)}</span>`:""}<div class="gig-meta"><span class="gig-clock" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5l3.5 2"/></svg></span><time>${escapeHTML(time12)}</time></div>${type?`<em class="type-pill type-${escapeHTML(typeClass(type))}" style="${typePillStyle(type)}">${escapeHTML(type)}</em>`:""}</div></button>`;
  }

  function allGigsTableRow(e){
    const d=formatDateParts(e);
    const type=e.type||"Other";
    const venue=e.venue||e.name||"Event";
    const locality=eventLocality(e);
    const time12=(()=>{const raw=e?.startTime||"";if(!raw)return "TBC";const [h,m]=raw.split(":").map(Number);if(!Number.isFinite(h))return raw;return new Date(2000,0,1,h,m||0).toLocaleTimeString("en-US",{hour:"numeric",minute:"2-digit",hour12:true});})();
    return `<button class="all-gigs-row" data-event-id="${escapeHTML(e.id)}" data-from-all-gigs="1"><span class="all-gigs-date"><small>${d.dow}</small><strong>${d.day}</strong><small>${d.month}</small></span><span class="all-gigs-venue"><b>${escapeHTML(venue)}</b>${locality?`<small>${escapeHTML(locality)}</small>`:""}</span><span class="all-gigs-time"><b>${escapeHTML(time12)}</b>${type?`<small class="all-gigs-type type-${escapeHTML(typeClass(type))}" style="${typePillStyle(type)}">${escapeHTML(type)}</small>`:""}</span><span class="all-gigs-chev" aria-hidden="true">›</span></button>`;
  }

  function renderHeroGig(){
    const active=controlData.active===true && !!activeSessionId;
    const hero=$('heroGigs');
    const watch=$('watchLiveBtn');
    if(!active&&liveRequestTestMode()){
      const upcoming=latestEvents.filter(eventIsUpcoming).sort(eventSort);
      hero.innerHTML = upcoming.length ? eventCard(upcoming[0],true) : `<div class="empty-inline">No upcoming gig published.</div>`;
      watch.innerHTML='<span class="button-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></svg></span><span>TEST REQUESTS →</span>';
      watch.classList.add('is-live','is-test-mode');
      watch.setAttribute('href','#requestSongSection');
      return;
    }
    watch.classList.remove('is-test-mode');
    if(active){
      const venue=controlData.venue || activeSession?.venue || controlData.eventSnapshot?.venue || 'Live Performance';
      const locality=controlData.venueLocality || controlData.locality || activeSession?.venueLocality || activeSession?.locality || controlData.eventSnapshot?.venueLocality || controlData.eventSnapshot?.locality || '';
      const activeEventId=String(controlData.eventId || controlData.upcomingEventId || controlData.linkedEventId || activeSession?.eventId || activeSession?.upcomingEventId || activeSession?.linkedEventId || "").trim();
      hero.innerHTML=`<button class="hero-gig live-now" type="button" ${activeEventId?`data-event-id="${escapeHTML(activeEventId)}"`:`data-current-event="1"`}><div class="live-label">LIVE NOW</div><div class="event-copy hero-event-copy"><b>${escapeHTML(venue)}</b>${locality?`<span class="hero-locality">${escapeHTML(locality)}</span>`:''}</div><span class="chev">›</span></button>`;
      watch.innerHTML='<span class="button-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></svg></span><span>REQUEST A SONG →</span>';
      watch.classList.add('is-live');
      watch.setAttribute('href','#requestSongSection');
      return;
    }
    const upcoming=latestEvents.filter(eventIsUpcoming).sort(eventSort);
    hero.innerHTML = upcoming.length ? eventCard(upcoming[0],true) : `<div class="empty-inline">No upcoming gig published.</div>`;
    watch.textContent='WATCH LIVE →';
    watch.classList.remove('is-live');
    watch.setAttribute('href','#gigs');
  }

  function renderEvents(){
    const upcoming=latestEvents.filter(eventIsUpcoming).sort(eventSort);
    renderHeroGig();
    $("nextGigs").innerHTML = upcoming.slice(0,3).map(e=>eventCard(e,false)).join("") || `<div class="empty-box">No upcoming gigs published.</div>`;
  }

  function listenEvents(){
    db.collection("upcomingEvents").onSnapshot(snap=>{
      latestEvents=snap.docs.map(doc=>({id:doc.id,...(doc.data()||{})})); renderEvents();
    }, err=>console.error("Upcoming events listener failed",err));
  }

  function listenEventTypes(){
    db.collection("karaokeControl").doc("eventTypes").onSnapshot(doc=>{
      const data=doc.exists?(doc.data()||{}):{};
      const colors=(data.colors && typeof data.colors==="object")?data.colors:{};
      eventTypeColors={...DEFAULT_TYPE_COLORS,...colors};
      renderEvents();
    },err=>console.warn("Event type colours listener failed",err));
  }

  function normaliseRequestCategories(raw){
    if(!Array.isArray(raw)||!raw.length)return DEFAULT_REQUEST_CATEGORIES.map(item=>({...item}));
    return raw.slice(0,8).map((item,index)=>{
      const fallback=DEFAULT_REQUEST_CATEGORIES[index]||{};
      return {
        id:String(item?.id||fallback.id||`category-${index+1}`).replace(/[^a-z0-9_-]+/gi,"-").toLowerCase(),
        label:String(item?.label||fallback.label||`CATEGORY ${index+1}`).trim().slice(0,24),
        subtitle:String(item?.subtitle||fallback.subtitle||"").trim().slice(0,40),
        enabled:item?.enabled!==false,
        mode:String(item?.mode||fallback.mode||"custom"),
        rule:String(item?.rule||fallback.rule||""),
        songIds:Array.isArray(item?.songIds)?[...new Set(item.songIds.map(String).filter(Boolean))]:[]
      };
    });
  }

  function normaliseRequestFaqs(raw){
    if(!Array.isArray(raw)||!raw.length)return DEFAULT_REQUEST_FAQS.map(item=>({...item}));
    return raw.slice(0,20).map((item,index)=>({
      id:String(item?.id||`faq-${index+1}`),
      question:String(item?.question||"Question").trim().slice(0,120),
      answer:String(item?.answer||"").trim().slice(0,800)
    })).filter(item=>item.question&&item.answer);
  }

  function renderRequestInfo(){
    const list=$("requestInfoList");
    if(!list)return;
    list.innerHTML=websiteRequestSettings.faqs.map((item,index)=>`
      <details ${index===0?"open":""}>
        <summary>${escapeHTML(item.question)}</summary>
        <p>${escapeHTML(item.answer)}</p>
      </details>
    `).join("") || '<p class="muted">No information has been added yet.</p>';
  }

  function renderPlainParagraphs(target,text){
    if(!target)return;
    const parts=String(text||"").split(/\n\s*\n/).map(part=>part.trim()).filter(Boolean);
    target.innerHTML=parts.map(part=>`<p>${escapeHTML(part).replace(/\n/g,"<br>")}</p>`).join("");
  }

  function safeWebsiteUrl(value,fallback){
    const raw=String(value||"").trim();
    if(!raw)return fallback;
    try{
      const url=new URL(/^https?:\/\//i.test(raw)?raw:`https://${raw}`);
      return /^https?:$/.test(url.protocol)?url.href:fallback;
    }catch{return fallback;}
  }

  function applyWebsiteContent(){
    const instagram=safeWebsiteUrl(websiteRequestSettings.instagramUrl,DEFAULT_WEBSITE_CONTENT.instagramUrl);
    const facebook=safeWebsiteUrl(websiteRequestSettings.facebookUrl,DEFAULT_WEBSITE_CONTENT.facebookUrl);
    if($("footerInstagramLink"))$("footerInstagramLink").href=instagram;
    if($("footerFacebookLink"))$("footerFacebookLink").href=facebook;
    renderPlainParagraphs($("aboutShortText"),websiteRequestSettings.aboutShort||DEFAULT_WEBSITE_CONTENT.aboutShort);
    renderPlainParagraphs($("aboutDetailedText"),websiteRequestSettings.aboutDetailed||DEFAULT_WEBSITE_CONTENT.aboutDetailed);
  }

  function applyWebsiteRequestSettings(data={}){
    websiteRequestSettings={
      enableLiveRequestTestMode:data.enableLiveRequestTestMode===true,
      requestTestSessionId:String(data.requestTestSessionId||""),
      showCategoryCards:data.showCategoryCards!==false,
      showArtistSearchCard:data.showArtistSearchCard!==false,
      categoryCardSize:Math.max(60,Math.min(120,Number(data.categoryCardSize)||DEFAULT_WEBSITE_CONTENT.categoryCardSize)),
      categories:normaliseRequestCategories(data.categories),
      faqs:normaliseRequestFaqs(data.faqs),
      instagramUrl:String(data.instagramUrl||DEFAULT_WEBSITE_CONTENT.instagramUrl),
      facebookUrl:String(data.facebookUrl||DEFAULT_WEBSITE_CONTENT.facebookUrl),
      aboutShort:String(data.aboutShort||DEFAULT_WEBSITE_CONTENT.aboutShort),
      aboutDetailed:String(data.aboutDetailed||DEFAULT_WEBSITE_CONTENT.aboutDetailed)
    };
    renderRequestCategoryCards();
    applyWebsiteContent();
    renderRequestInfo();
    if(requestCategory!=="all"){
      const artistModeValid=
        requestCategory===ARTIST_BROWSE_CATEGORY &&
        websiteRequestSettings.showCategoryCards!==false &&
        websiteRequestSettings.showArtistSearchCard!==false;
      const categoryValid=websiteRequestSettings.categories.some(category=>category.id===requestCategory&&category.enabled);
      if(!artistModeValid&&!categoryValid){
        requestCategory="all";
        if($("clearSongCategoryBtn"))$("clearSongCategoryBtn").hidden=true;
      }
    }
    syncSessionRequestsWatcher();
    renderLive();
    if($("requestDialog")?.open&&$("requestBrowser")&&!$("requestBrowser").hidden)renderSongResults();
  }

  function listenWebsiteRequestSettings(){
    db.collection("karaokeControl").doc("billyLeeWebsiteSettings").onSnapshot(doc=>{
      applyWebsiteRequestSettings(doc.exists?(doc.data()||{}):{});
    },error=>{
      console.warn("Billy Lee website settings unavailable; using defaults.",error);
      applyWebsiteRequestSettings({});
    });
  }

  function hasRealLiveSession(){
    return controlData.active===true && !!activeSessionId && !!window.LKRequestGate?.sessionId();
  }

  function liveRequestTestMode(){
    return false; // Internal tests stay in authenticated LiveSuite; never open public requests.
  }

  function requestSessionId(){ return window.LKRequestGate?.sessionId() || ''; }

  function syncSessionRequestsWatcher(){
    if(window.LK_PUBLIC_LIVE_V1?.['live-karaoke']===true)return;
    const next=requestSessionId();
    if(next===watchedRequestSessionId)return;
    watchedRequestSessionId=next;
    attachSessionRequests(next);
    if($("requestDialog")?.open)void renderMyRequests();
  }

  function testRequestQueueCount(){
    const activeStatuses=new Set(["active","pending","waiting","queued","accepted","requested"]);
    return sessionRequests.filter(request=>activeStatuses.has(String(request.status||"active").toLowerCase())).length;
  }

  function queuedRequestCount(){
    return runOrder.filter(item=>item?.requestId && !terminalStatuses.has(String(item.status||"queued").toLowerCase()) && String(item.status||"").toLowerCase()!=="playing").length;
  }
  function playingItem(){return runOrder.find(item=>String(item.status||"").toLowerCase()==="playing")||null;}
  function playingStartedMs(item){
    const raw=item?.playingAtMs ?? item?.startedAtMs ?? item?.songStartedAtMs;
    if(Number.isFinite(Number(raw))) return Number(raw);
    const ts=item?.playingAt || item?.startedAt;
    if(ts?.toMillis) return ts.toMillis();
    if(ts?.toDate) return ts.toDate().getTime();
    return 0;
  }
  function formatElapsed(ms){const total=Math.max(0,Math.floor(ms/1000));const m=Math.floor(total/60);const sec=total%60;return `${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}`;}
  function startElapsed(item){
    clearInterval(elapsedTimer); elapsedTimer=null;
    const el=$("elapsedTime"); const started=playingStartedMs(item);
    if(!item || !started){el.textContent="00:00";return;}
    const tick=()=>{el.textContent=formatElapsed(Date.now()-started);}; tick(); elapsedTimer=setInterval(tick,1000);
  }

  function renderLive(){
    const active=hasRealLiveSession();
    const testMode=liveRequestTestMode();
    renderHeroGig();
    const playing=active?playingItem():null;
    const breakOpen=active&&activeSession?.breakOpen===true;
    const livePanel=$("livePanel");
    livePanel?.classList.toggle("is-test-mode",testMode);
    $("queueCount").textContent=String(active?queuedRequestCount():(testMode?testRequestQueueCount():0));
    $("requestSongBtn").disabled=!(active||testMode);
    $("sessionVenue").textContent=active
      ? (controlData.venue || activeSession?.venue || controlData.eventSnapshot?.venue || "Live")
      : (testMode?"Billy Lee Website":"—");
    $("sessionType").textContent=active
      ? (controlData.sessionType || controlData.type || activeSession?.sessionType || activeSession?.type || "Performance")
      : (testMode?"TEST MODE":"—");
    $("progressBar").style.width="0%";
    startElapsed(playing);
    const label=$("liveStateLabel");
    const title=$("currentSongTitle");
    label.classList.remove("is-playing","is-test-mode");
    title.classList.remove("between-songs-title");
    if(testMode){
      label.textContent="TEST MODE";
      label.classList.add("is-test-mode");
      title.textContent="- LIVE REQUEST PLAYER TEST -";
      title.classList.add("between-songs-title");
      $("currentSongArtist").textContent="Request A Song is enabled for website testing.";
      $("stateIcon").textContent="⚙";
      return;
    }
    if(!active){
      label.textContent="NOT LIVE";
      title.textContent="No active session";
      $("currentSongArtist").textContent="Check the upcoming gigs below.";
      $("stateIcon").textContent="♪";
      return;
    }
    if(breakOpen){
      label.textContent="ON BREAK";
      title.textContent="- WE'LL BE BACK SHORTLY -";
      title.classList.add("between-songs-title");
      $("currentSongArtist").textContent="Requests remain open during the break.";
      $("stateIcon").textContent="☕";
      return;
    }
    if(playing){
      label.textContent="NOW PLAYING";
      label.classList.add("is-playing");
      title.textContent=playing.songTitle||playing.title||"Current song";
      $("currentSongArtist").textContent=ArtistNames.display(playing.artist||playing.songArtist||"");
      $("stateIcon").innerHTML='<span class="pause-bars"><i></i><i></i></span>';
      return;
    }
    label.textContent="LIVE NOW";
    title.textContent="- BETWEEN SONGS -";
    title.classList.add("between-songs-title");
    $("currentSongArtist").textContent="The next song will start shortly.";
    $("stateIcon").textContent="♪";
  }

  function attachSessionDoc(id){
    if(sessionUnsub){sessionUnsub();sessionUnsub=null;} activeSession=null;
    if(!id){renderLive();return;}
    sessionUnsub=db.collection("performanceSessions").doc(id).onSnapshot(doc=>{activeSession=doc.exists?(doc.data()||{}):null;renderLive();},err=>console.error("Session listener failed",err));
  }

  function attachSessionRequests(id){
    if(sessionRequestsUnsub){try{sessionRequestsUnsub();}catch{} sessionRequestsUnsub=null;}
    watchedRequestSessionId=String(id||"");
    sessionRequests=[];
    if(!id){
      if($("requestDialog")?.open && !$("requestBrowser")?.hidden)renderSongResults();
      return;
    }
    sessionRequestsUnsub=db.collection("publicSongRequests")
      .where("sessionId","==",id)
      .limit(500)
      .onSnapshot(snapshot=>{
        sessionRequests=snapshot.docs.map(doc=>({id:doc.id,...(doc.data()||{})}));
        renderLive();
        if($("requestDialog")?.open && !$("requestBrowser")?.hidden)renderSongResults();
      },error=>{
        console.warn("Could not watch session request availability:",error);
        sessionRequests=[];
      });
  }

  function listenLiveState(){
    const unsubscribe=LKPublicStore.subscribe(state=>{
      const visible=LKPublicVisibility.sessionVisible(state.control,state.session,state.event)&&!state.error;
      controlData=visible?state.control:{active:false};
      const next=visible?String(state.control.sessionId||state.control.activeSessionId):'';
      const changed=next!==activeSessionId;
      activeSessionId=next;activeSession=visible?state.session:null;
      runOrder=LKPublicVisibility.runItems(state.run,next);
      performedRunRows=next&&state.run?.sessionId===next?(state.run.items||[]).filter(row=>row&&(!row.sessionId||row.sessionId===next)&&["played","completed","finished"].includes(String(row.status||"").toLowerCase())):[];
      if(state.projected)sessionRequests=Array.isArray(state.availability)?state.availability:[];
      applyWebsiteRequestSettings(state.settings);
      syncSessionRequestsWatcher();renderLive();
      if($("requestDialog")?.open){
        if(!$("requestBrowser")?.hidden)renderSongResults();
        if(changed)renderMyRequests();
      }
    });
    addEventListener('pagehide',unsubscribe,{once:true});
    LKPublicStore.start(db);
  }

  async function loadPublicSongs(){
    if(cataloguePromise)return cataloguePromise;
    catalogueLoading=true;
    catalogueError=false;
    cataloguePromise=(async()=>{
      try{
        const result=await window.LiveKaraokeCatalogue.load(db);
        songs=result.songs;
        publicSetlist=result.setlist;
        if(debugCatalogue)console.info("Live Karaoke catalogue loaded", JSON.stringify({
          ...result.diagnostics,
          firebaseApps:firebase.apps.map(app=>({name:app.name,projectId:app.options.projectId})),
          dbWrapperReceived:!!db,
          artistHelperLoaded:typeof ArtistNames!=="undefined",
          firstSongs:songs.slice(0,3).map(({id,title,artist})=>({id,title,artist}))
        }));
      }catch(error){
        catalogueError=true;
        throw error;
      }finally{
        catalogueLoading=false;
        cataloguePromise=null;
        // The singer may already be viewing the song list while the catalogue
        // finishes loading. Replace the loading placeholder immediately, but
        // never navigate away from the name gate or another selected tab.
        if($("requestDialog")?.open && $("requestBrowser") && !$("requestBrowser").hidden){
          renderSongResults();
        }
      }
    })();
    return cataloguePromise;
  }

  function normaliseSongIdentity(value){return String(value||"").toLowerCase().replace(/[^a-z0-9]+/g,"").trim();}
  function sameSong(item,song){
    if(!item||!song)return false;
    if(item.songId && item.songId===song.id)return true;
    const a=normaliseSongIdentity(item.songTitle||item.title);
    const b=normaliseSongIdentity(song.title);
    if(!a||a!==b)return false;
    const ia=normaliseSongIdentity(ArtistNames.display(item.artist||item.songArtist));
    const sa=normaliseSongIdentity(ArtistNames.display(song.artist));
    return !ia||!sa||ia===sa;
  }
  function songSessionState(song){
    const releasedStatuses=new Set(["cancelled","declined","deleted","deletedbyhost","abandoned","left","rejected"]);
    const playedStatuses=new Set(["played","completed","finished"]);
    const activeRequestStatuses=new Set(["active","pending","waiting","queued","accepted","playing","requested"]);

    const requestMatches=sessionRequests.filter(request=>sameSong(request,song));
    if(requestMatches.some(request=>playedStatuses.has(String(request.status||"").toLowerCase())))return "played";

    const runMatches=runOrder.filter(item=>sameSong(item,song));
    if(runMatches.some(item=>playedStatuses.has(String(item.status||"").toLowerCase())))return "played";
    if(runMatches.some(item=>String(item.status||"").toLowerCase()==="playing"))return "playing";
    if(performedRunRows.some(item=>sameSong(item,song)))return "played";
    if(activeSessionId&&controlData.requestBlockedSessionId===activeSessionId&&Array.isArray(controlData.requestBlockedSongIds)&&controlData.requestBlockedSongIds.includes(song.id))return "played";
    if(activeSessionId&&Array.isArray(activeSession?.requestBlockedSongIds)&&activeSession.requestBlockedSongIds.includes(song.id))return "played";

    if(requestMatches.some(request=>{
      const status=String(request.status||"active").toLowerCase();
      return activeRequestStatuses.has(status)&&!releasedStatuses.has(status);
    }))return "requested";

    const requestById=new Map(sessionRequests.map(request=>[String(request.id||""),request]));
    const activeRunMatch=runMatches.some(item=>{
      const status=String(item.status||"queued").toLowerCase();
      if(playedStatuses.has(status)||status==="playing")return false;
      if(["cancelled","declined","deleted","deletedbyhost","abandoned","left"].includes(status))return false;
      if(item.requestId){
        const request=requestById.get(String(item.requestId));
        const requestStatus=String(request?.status||"").toLowerCase();
        if(request&&releasedStatuses.has(requestStatus))return false;
      }
      return true;
    });
    return activeRunMatch?"requested":"available";
  }
  function runOrderStatusForRequest(requestId){
    const item=runOrder.find(row=>row?.requestId===requestId);
    return item?String(item.status||"").toLowerCase():"";
  }

  const REQUEST_PROFILE_KEY="billylee26.requestProfile.v1";
  const REQUEST_REVIEW_ID_KEY="billylee26.reviewId";
  const REQUEST_DEVICE_ID_KEY="billylee26.requestDeviceId.v1";
  const REQUEST_FAVOURITES_KEY="billylee26.favouriteSongIds.v1";
  const DIRECT_REVIEW_MODE=new URLSearchParams(location.search).get("directReview")==="1";
  let requestCategory="all";
  let showFavouriteSongsOnly=false;
  let showNewSongsOnly=false;
  function isNewSong(song){return Array.isArray(publicSetlist?.newSongIds)&&publicSetlist.newSongIds.includes(String(song.id));}
  let currentHistoryRecords=[];
  let currentHistorySessions=new Map();

  function requestDeviceId(){
    let id=String(localStorage.getItem(REQUEST_DEVICE_ID_KEY)||"").trim();
    if(id)return id;
    id=globalThis.crypto?.randomUUID?.()||("dev-"+Date.now()+"-"+Math.random().toString(36).slice(2,12));
    localStorage.setItem(REQUEST_DEVICE_ID_KEY,id);
    return id;
  }


  async function requestEmailHash(email){
    const normalized=String(email||"").trim().toLowerCase();
    if(!normalized)return "";
    if(globalThis.crypto?.subtle&&globalThis.TextEncoder){
      const bytes=new TextEncoder().encode(normalized);
      const digest=await crypto.subtle.digest("SHA-256",bytes);
      return [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,"0")).join("");
    }
    let hash=2166136261;
    for(let i=0;i<normalized.length;i++){
      hash^=normalized.charCodeAt(i);
      hash=Math.imul(hash,16777619);
    }
    return "legacy-"+(hash>>>0).toString(16);
  }

  function favouriteSongIds(){
    try{
      const ids=JSON.parse(localStorage.getItem(REQUEST_FAVOURITES_KEY)||"[]");
      return Array.isArray(ids)?[...new Set(ids.map(String))]:[];
    }catch{return[];}
  }

  function saveFavouriteSongIds(ids){
    localStorage.setItem(REQUEST_FAVOURITES_KEY,JSON.stringify([...new Set((ids||[]).map(String))].slice(0,500)));
  }

  function isFavouriteSong(songId){
    return favouriteSongIds().includes(String(songId||""));
  }

  async function syncRecoveryProfile(profile=requestProfile()){
    if(!profile.email)return false;
    const emailHash=await requestEmailHash(profile.email);
    if(!emailHash)return false;
    const data={
      source:"live-karaoke-website",
      name:profile.name||"",
      country:profile.country||"",
      ageRange:profile.ageRange||"",
      gender:profile.gender||"",
      rating:profile.rating?Number(profile.rating):null,
      review:profile.review||"",
      reviewPrivate:profile.reviewPrivate===true,
      favouriteSongIds:favouriteSongIds(),
      requesterDeviceId:requestDeviceId(),
      updatedAt:firebase.firestore.FieldValue.serverTimestamp()
    };
    await db.collection("websiteRequesterProfiles").doc(emailHash).set(data,{merge:true});
    return true;
  }

  async function recoverRequestProfile(){
    const status=$("requestProfileStatus");
    const email=String($("requestProfileEmail")?.value||"").trim();
    if(!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
      if(status)status.textContent="Enter the email address used with your profile.";
      $("requestProfileEmail")?.focus();
      return;
    }

    const button=$("recoverRequestProfileBtn");
    if(button)button.disabled=true;
    if(status)status.textContent="Looking for your saved profile…";

    try{
      const emailHash=await requestEmailHash(email);
      let cloudProfile=null;
      try{
        const profileSnap=await db.collection("websiteRequesterProfiles").doc(emailHash).get();
        if(profileSnap.exists)cloudProfile=profileSnap.data()||{};
      }catch(error){
        console.info("Recovery profile document unavailable:",error?.code||error);
      }

      let requestDocs=[];
      try{
        const requestSnap=await db.collection("publicSongRequests")
          .where("requesterEmailHash","==",emailHash)
          .limit(250)
          .get();
        requestDocs=requestSnap.docs.map(doc=>({id:doc.id,...(doc.data()||{})}));
      }catch(error){
        console.info("Email-linked request lookup unavailable:",error?.code||error);
      }

      if(!cloudProfile&&!requestDocs.length){
        if(status)status.textContent="No saved profile or request history was found for that email yet.";
        return;
      }

      const latest=requestDocs.slice().sort((a,b)=>
        requestTimestampMs(b.createdAt||b.requestedAt)-requestTimestampMs(a.createdAt||a.requestedAt)
      )[0]||{};

      const recovered={
        name:String(cloudProfile?.name||latest.singerName||latest.name||"").trim(),
        email,
        country:String(cloudProfile?.country||latest.requesterCountry||"").trim(),
        ageRange:String(cloudProfile?.ageRange||latest.requesterAgeRange||""),
        gender:String(cloudProfile?.gender||latest.requesterGender||""),
        rating:cloudProfile?.rating!=null?String(cloudProfile.rating):"",
        review:String(cloudProfile?.review||""),
        reviewPrivate:cloudProfile?.reviewPrivate===true
      };

      localStorage.setItem(REQUEST_PROFILE_KEY,JSON.stringify(recovered));
      if(recovered.name)localStorage.setItem("billylee26.requestName",recovered.name);
      if(requestDocs.length)saveTrackedRequestIds([...trackedRequestIds(),...requestDocs.map(record=>record.id)]);
      const recoveredFavourites=Array.isArray(cloudProfile?.favouriteSongIds)
        ? cloudProfile.favouriteSongIds
        : (Array.isArray(latest.requesterFavouriteSongIds)?latest.requesterFavouriteSongIds:[]);
      if(recoveredFavourites.length)saveFavouriteSongIds(recoveredFavourites);
      populateProfileForm();
      if(status){
        status.textContent="Recovered "+requestDocs.length+" request"+(requestDocs.length===1?"":"s")+(recovered.name?" for "+recovered.name:"")+".";
      }
    }catch(error){
      console.error("Could not recover request profile:",error);
      if(status)status.textContent="Could not recover the profile right now. Please try again.";
    }finally{
      if(button)button.disabled=false;
    }
  }

  function requestProfile(){
    let stored={};
    try{stored=JSON.parse(localStorage.getItem(REQUEST_PROFILE_KEY)||"{}")||{};}catch(_){}
    const legacyName=String(localStorage.getItem("billylee26.requestName")||"").trim();
    return {
      name:String(stored.name||legacyName||"").trim(),
      email:String(stored.email||"").trim(),
      country:String(stored.country||"").trim(),
      ageRange:String(stored.ageRange||""),
      gender:String(stored.gender||""),
      rating:String(stored.rating||""),
      review:String(stored.review||""),
      reviewPrivate:stored.reviewPrivate===true
    };
  }

  function syncRequesterUi(){
    const profile=requestProfile();
    if($("requesterNameLabel"))$("requesterNameLabel").textContent=profile.name||"Set profile";
    if($("requestConfirmName"))$("requestConfirmName").textContent=profile.name||"Guest";
  }

  function paintReviewStars(){
    const rating=Number($("requestReviewRating")?.value||0);
    document.querySelectorAll("[data-review-rating]").forEach(button=>{
      const value=Number(button.dataset.reviewRating||0);
      button.classList.toggle("active",value>0&&value<=rating);
      button.setAttribute("aria-pressed",String(value===rating));
    });
  }

  function setReviewRating(value){
    if($("requestReviewRating"))$("requestReviewRating").value=value?String(value):"";
    paintReviewStars();
  }

  function prepareDirectReviewMode(){
    if(!DIRECT_REVIEW_MODE)return;
    document.documentElement.classList.add("direct-review-mode");
    document.title="Rate Your Experience | Live Karaoke";
    const directHeading=document.querySelector("#requestReviewPanel .request-review-panel-heading");
    const directEyebrow=directHeading?.querySelector(".eyebrow");
    if(directEyebrow)directEyebrow.textContent="AFTER YOUR VISIT";
    directHeading?.querySelector("p")?.remove();

    const reviewCard=document.querySelector("#requestReviewPanel .request-review-card");
    if(reviewCard&&!$("directReviewIdentity")){
      const identity=document.createElement("div");
      identity.id="directReviewIdentity";
      identity.className="request-profile-grid request-primary-profile-grid direct-review-identity";
      identity.innerHTML=`
        <div class="request-field request-name-field">
          <label for="directReviewName" class="direct-review-field-label">YOUR NAME</label>
          <div class="request-name-control"><input id="directReviewName" type="text" maxlength="60" placeholder="Your name" autocomplete="name" required></div>
        </div>
        <label class="request-field request-country-field">
          <span class="direct-review-field-label">COUNTRY</span>
          <input id="directReviewCountry" type="text" maxlength="80" placeholder="e.g. Malta" autocomplete="country-name" required>
        </label>
      `;
      reviewCard.insertBefore(identity,reviewCard.firstChild);
    }

    if($("directReviewName"))$("directReviewName").value="";
    if($("directReviewCountry"))$("directReviewCountry").value="";
    if($("singerName"))$("singerName").value="";
    if($("requestProfileCountry"))$("requestProfileCountry").value="";
    if($("requestReviewRating"))$("requestReviewRating").value="";
    if($("requestReviewText"))$("requestReviewText").value="";
    if($("requestReviewPrivate"))$("requestReviewPrivate").checked=false;
    paintReviewStars();
    document.querySelector("#requestReviewPanel .request-review-private")?.remove();

    if(!$("directReviewModeStyles")){
      const style=document.createElement("style");
      style.id="directReviewModeStyles";
      style.textContent=`
        html.direct-review-mode{
          --bg:#050505!important;
          --panel:#090909!important;
          --panel2:#111111!important;
          --cyan:#ff2b2b!important;
          --cyan2:#ff5a5a!important;
          --line:rgba(255,43,43,.58)!important;
          --text:#fff!important;
          --muted:#bdbdbd!important;
          --warm:#ffb1b1!important;
          color-scheme:dark!important;
          background:#050505!important;
        }
        html.direct-review-mode body{
          background:radial-gradient(circle at 50% 0,rgba(115,0,0,.16),transparent 34%),#050505!important;
          color:#fff!important;
        }
        html.direct-review-mode #requestDialog{
          box-sizing:border-box!important;
          width:min(920px,calc(100% - 28px))!important;
          height:auto!important;
          max-height:100%!important;
          margin:0 auto!important;
          background:linear-gradient(180deg,rgba(13,13,13,.99),rgba(4,4,4,.995))!important;
          border:1px solid rgba(255,43,43,.48)!important;
          border-radius:14px!important;
          box-shadow:0 12px 40px rgba(0,0,0,.72),0 0 22px rgba(255,0,0,.10)!important;
          color:#fff!important;
        }
        html.direct-review-mode #requestDialog[open]{
          display:flex!important;
          flex-direction:column!important;
        }
        html.direct-review-mode #requestDialog .request-modal-top{display:none!important}
        html.direct-review-mode #requestDialog .request-song-step,
        html.direct-review-mode #requestDialog .request-tab-stage{
          min-height:0!important;
          height:auto!important;
          flex:0 1 auto!important;
        }
        html.direct-review-mode #requestDialog [data-close="requestDialog"],
        html.direct-review-mode #requestMobileBack,
        html.direct-review-mode #requestMobileHeading,
        html.direct-review-mode #requestReviewPanel>.request-profile-back,
        html.direct-review-mode .request-bottom-tabs{display:none!important}
        html.direct-review-mode #requestReviewPanel{
          box-sizing:border-box!important;
          height:auto!important;
          max-height:100%!important;
          padding:16px 20px max(20px,env(safe-area-inset-bottom))!important;
          overflow-y:auto!important;
          overscroll-behavior-y:contain!important;
        }
        html.direct-review-mode #requestReviewPanel .request-review-panel-heading{
          margin:0 0 10px!important;
        }
        html.direct-review-mode #requestReviewPanel .request-review-panel-heading h3{
          display:block!important;
          margin:0 0 4px!important;
          font-size:24px!important;
          line-height:1.18!important;
        }
        html.direct-review-mode #requestReviewPanel .eyebrow,
        html.direct-review-mode #requestReviewPanel .request-field,
        html.direct-review-mode #requestReviewPanel .request-field>label,
        html.direct-review-mode #requestReviewPanel .request-review-label,
        html.direct-review-mode #requestReviewPanel .request-review-text>span{
          color:#ff3434!important;
          text-shadow:0 0 10px rgba(255,0,0,.22)!important;
        }
        html.direct-review-mode #requestReviewPanel .request-panel-heading{
          border-bottom-color:rgba(255,43,43,.22)!important;
        }
        html.direct-review-mode #requestReviewPanel .request-panel-heading .eyebrow{
          font-size:13px!important;
          letter-spacing:.18em!important;
        }
        html.direct-review-mode #requestReviewPanel .request-review-card{
          margin:0!important;
          padding:14px 16px!important;
          background:#0a0a0a!important;
          border:1px solid rgba(255,43,43,.30)!important;
          border-radius:10px!important;
          box-shadow:inset 0 0 24px rgba(255,0,0,.025)!important;
        }
        html.direct-review-mode #requestReviewPanel .request-primary-profile-grid{
          margin-bottom:12px!important;
          gap:12px!important;
        }
        html.direct-review-mode #requestReviewPanel .request-field{
          gap:6px!important;
          font-size:13px!important;
        }
        html.direct-review-mode #requestReviewPanel .direct-review-field-label{
          display:block!important;
          min-height:18px!important;
          margin:0!important;
          color:#ff3434!important;
          font-size:14px!important;
          font-weight:900!important;
          line-height:18px!important;
          letter-spacing:.12em!important;
          text-shadow:0 0 10px rgba(255,0,0,.22)!important;
        }
        html.direct-review-mode #requestReviewPanel .request-field input{
          min-height:46px!important;
          padding:9px 12px!important;
          font-size:16px!important;
        }
        html.direct-review-mode #requestReviewPanel .request-review-rating{margin:0 0 8px!important}
        html.direct-review-mode #requestReviewPanel .request-review-label{
          margin-bottom:6px!important;
          font-size:15px!important;
        }
        html.direct-review-mode #requestReviewPanel .request-review-text>span{
          font-size:14px!important;
        }
        html.direct-review-mode #requestReviewPanel .clear-rating-btn{
          font-size:13px!important;
        }
        html.direct-review-mode #requestReviewStatus{
          font-size:13px!important;
          line-height:1.4!important;
        }
        html.direct-review-mode #requestReviewPanel .request-review-text textarea{
          min-height:88px!important;
          max-height:140px!important;
          padding:10px 12px!important;
          font-size:16px!important;
        }
        html.direct-review-mode #requestReviewPanel .request-review-private{display:none!important}
        html.direct-review-mode #requestReviewPanel input,
        html.direct-review-mode #requestReviewPanel textarea,
        html.direct-review-mode #requestReviewPanel select{
          background:#050505!important;
          color:#fff!important;
          border-color:rgba(255,43,43,.38)!important;
          caret-color:#ff3434!important;
        }
        html.direct-review-mode #requestReviewPanel input:focus,
        html.direct-review-mode #requestReviewPanel textarea:focus,
        html.direct-review-mode #requestReviewPanel select:focus{
          outline:none!important;
          border-color:#ff3434!important;
          box-shadow:0 0 0 1px rgba(255,43,43,.30),0 0 15px rgba(255,0,0,.10)!important;
        }
        html.direct-review-mode #requestReviewPanel input[type="checkbox"]{accent-color:#ff2b2b!important}
        html.direct-review-mode #requestReviewPanel .request-review-private{
          background:#0b0b0b!important;
          border-color:rgba(255,43,43,.20)!important;
        }
        html.direct-review-mode #requestReviewPanel .request-star-row button{
          border-color:rgba(255,190,47,.55)!important;
          background:#17120a!important;
        }
        html.direct-review-mode #requestReviewPanel .request-star-row button.active{
          border-color:#ffbf2f!important;
          background:#2a1c05!important;
          box-shadow:0 0 12px rgba(255,191,47,.22)!important;
        }
        html.direct-review-mode #submitRequestReviewBtn{
          width:100%!important;
          min-height:50px!important;
          margin:12px 0 0!important;
          padding:10px 14px!important;
          font-size:15px!important;
          background:linear-gradient(180deg,#ffd95a,#e0a900)!important;
          color:#17100a!important;
          border:1px solid #ffe27a!important;
          box-shadow:0 0 14px rgba(255,198,41,.24)!important;
          text-shadow:0 1px 0 rgba(0,0,0,.35)!important;
        }
        html.direct-review-mode #submitRequestReviewBtn:hover,
        html.direct-review-mode #submitRequestReviewBtn:focus-visible{
          background:linear-gradient(180deg,#ffe477,#efb900)!important;
          box-shadow:0 0 18px rgba(255,198,41,.34)!important;
        }
        html.direct-review-mode #requestReviewPanel .direct-review-identity{
          display:grid!important;
          grid-template-columns:repeat(2,minmax(0,1fr))!important;
          gap:12px!important;
          margin-bottom:16px!important;
        }
        html.direct-review-mode #requestReviewPanel .direct-review-identity .request-field{
          grid-column:auto!important;
          min-width:0!important;
          margin:0!important;
        }
        html.direct-review-mode #requestReviewPanel .direct-review-identity .request-name-field{
          grid-column:auto!important;
        }
        html.direct-review-mode #requestReviewPanel .direct-review-identity input{
          width:100%!important;
          min-width:0!important;
          box-sizing:border-box!important;
        }
        html.direct-review-mode .direct-review-thanks{
          margin:22px 0 4px!important;
          text-align:center!important;
          color:#d7d7d7!important;
          font-size:15px!important;
          font-weight:700!important;
          letter-spacing:.02em!important;
        }
        @media(max-width:699px){
          html.direct-review-mode #requestDialog{
            width:calc(100% - 16px)!important;
            border-radius:12px!important;
          }
          html.direct-review-mode #requestReviewPanel{
            padding:12px 12px max(14px,env(safe-area-inset-bottom))!important;
          }
          html.direct-review-mode #requestReviewPanel .request-review-panel-heading h3{font-size:23px!important}
          html.direct-review-mode #requestReviewPanel .direct-review-identity{gap:8px!important}
          html.direct-review-mode #requestReviewPanel .direct-review-identity .request-field{font-size:11px!important}
          html.direct-review-mode #requestReviewPanel .direct-review-identity input{font-size:15px!important;padding-left:10px!important;padding-right:10px!important}
          html.direct-review-mode #requestReviewPanel .request-review-card{padding:12px 13px!important}
          html.direct-review-mode #requestReviewPanel .request-review-text textarea{min-height:82px!important}
          html.direct-review-mode .direct-review-thanks{font-size:15px!important;margin-top:20px!important}
        }
        @media(max-height:720px){
          html.direct-review-mode #requestReviewPanel{padding-top:9px!important;padding-bottom:10px!important}
          html.direct-review-mode #requestReviewPanel .request-review-panel-heading{margin-bottom:6px!important}
          html.direct-review-mode #requestReviewPanel .request-review-panel-heading .eyebrow{font-size:12px!important}
          html.direct-review-mode #requestReviewPanel .request-review-card{padding:9px 11px!important}
          html.direct-review-mode #requestReviewPanel .request-primary-profile-grid{margin-bottom:7px!important;gap:7px!important}
          html.direct-review-mode #requestReviewPanel .request-field input{min-height:42px!important;padding:7px 10px!important}
          html.direct-review-mode #requestReviewPanel .request-review-details .request-star-row [data-review-rating],
          html.direct-review-mode #requestReviewPanel .request-review-details .clear-rating-btn{min-height:38px!important;height:38px!important}
          html.direct-review-mode #requestReviewPanel .request-review-text textarea{min-height:72px!important}
          html.direct-review-mode #submitRequestReviewBtn{min-height:42px!important;margin-top:8px!important}
          html.direct-review-mode .direct-review-thanks{margin-top:14px!important}
        }
        html.direct-review-mode .direct-review-success{
          padding:34px 24px 28px!important;
          text-align:center!important;
        }
        html.direct-review-mode .direct-review-success[hidden]{display:none!important}
        html.direct-review-mode .direct-review-success-heart{
          font-size:48px!important;
          line-height:1!important;
          margin-bottom:12px!important;
          filter:drop-shadow(0 0 12px rgba(255,201,70,.22))!important;
        }
        html.direct-review-mode .direct-review-success h2{
          margin:0 0 12px!important;
          color:#fff!important;
          font-size:30px!important;
          letter-spacing:.08em!important;
        }
        html.direct-review-mode .direct-review-success p{
          width:min(100%,650px)!important;
          margin:0 auto 14px!important;
          color:#d7d7d7!important;
          font-size:17px!important;
          line-height:1.55!important;
        }
        html.direct-review-mode .direct-review-success strong{
          display:block!important;
          color:#ffd45e!important;
          font-size:16px!important;
          margin-bottom:24px!important;
        }
        html.direct-review-mode .direct-review-success-actions{
          display:flex!important;
          flex-wrap:wrap!important;
          justify-content:center!important;
          gap:10px!important;
        }
        html.direct-review-mode .direct-review-success-actions a{
          display:inline-flex!important;
          align-items:center!important;
          justify-content:center!important;
          min-height:44px!important;
          padding:10px 18px!important;
          border:1px solid rgba(255,255,255,.18)!important;
          border-radius:8px!important;
          background:#111!important;
          color:#fff!important;
          text-decoration:none!important;
          font-size:13px!important;
          font-weight:900!important;
          letter-spacing:.04em!important;
        }
        html.direct-review-mode .direct-review-success-actions .direct-review-home{
          background:linear-gradient(180deg,#42c8ff,#1479cc)!important;
          border-color:#61d4ff!important;
        }
        html.direct-review-mode ::selection{background:#9d0000!important;color:#fff!important}
        html.direct-review-mode *{scrollbar-color:#8d1717 #080808}
      `;
      document.head.appendChild(style);
    }

    const submitButton=$("submitRequestReviewBtn");
    if(submitButton&&!$("directReviewThanks")){
      const thanks=document.createElement("p");
      thanks.id="directReviewThanks";
      thanks.className="direct-review-thanks";
      thanks.textContent="Thanks for supporting Live Music! 💛";
      submitButton.insertAdjacentElement("afterend",thanks);
    }
    if(!$("directReviewSuccess")&&$("requestReviewPanel")){
      const success=document.createElement("section");
      success.id="directReviewSuccess";
      success.className="direct-review-success";
      success.hidden=true;
      success.innerHTML=`
        <div class="direct-review-success-heart" aria-hidden="true">💛</div>
        <h2>THANK YOU</h2>
        <p>Thank you for taking a moment to share your experience. Your support genuinely means a lot and helps Live Karaoke keep growing - more songs, more singers and more live music.</p>
        <strong>Hope to see you singing with us again soon.</strong>
        <div class="direct-review-success-actions">
          <a class="direct-review-home" href="https://livekaraoke.eu/">BACK TO LIVE KARAOKE</a>
          <a href="https://livekaraoke.eu/facebook">FACEBOOK</a>
          <a href="https://livekaraoke.eu/instagram">INSTAGRAM</a>
        </div>
      `;
      $("requestReviewPanel").appendChild(success);
    }

    const bottomTabs=document.querySelector(".request-bottom-tabs");
    if(bottomTabs)bottomTabs.hidden=true;
    if($("requestMobileBack"))$("requestMobileBack").hidden=true;
    if($("requestMobileHeading"))$("requestMobileHeading").hidden=true;
    document.querySelectorAll("#requestReviewPanel>.request-profile-back").forEach(button=>button.hidden=true);
  }

  function populateProfileForm({includeReview=true}={}){
    if(DIRECT_REVIEW_MODE){
      if($("singerName"))$("singerName").value="";
      if($("requestProfileEmail"))$("requestProfileEmail").value="";
      if($("requestProfileCountry"))$("requestProfileCountry").value="";
      if($("requestProfileAge"))$("requestProfileAge").value="";
      if($("requestProfileGender"))$("requestProfileGender").value="";
      if(includeReview){
        if($("requestReviewRating"))$("requestReviewRating").value="";
        if($("requestReviewText"))$("requestReviewText").value="";
        if($("requestReviewPrivate"))$("requestReviewPrivate").checked=false;
        paintReviewStars();
      }
      if($("requestReviewStatus"))$("requestReviewStatus").textContent="";
      return;
    }
    const profile=requestProfile();
    if($("singerName"))$("singerName").value=profile.name;
    if($("requestProfileEmail"))$("requestProfileEmail").value=profile.email;
    if($("requestProfileCountry"))$("requestProfileCountry").value=profile.country;
    if($("requestProfileAge"))$("requestProfileAge").value=profile.ageRange;
    if($("requestProfileGender"))$("requestProfileGender").value=profile.gender;
    if(includeReview){
      if($("requestReviewRating"))$("requestReviewRating").value=profile.rating;
      if($("requestReviewText"))$("requestReviewText").value=profile.review;
      if($("requestReviewPrivate"))$("requestReviewPrivate").checked=profile.reviewPrivate;
      paintReviewStars();
    }
    if($("requestProfileStatus"))$("requestProfileStatus").textContent=profile.name?"Changes save automatically":"Enter your name to request a song.";
    if($("requestEmailFeedback"))$("requestEmailFeedback").textContent="";
    if(includeReview&&$("requestReviewStatus"))$("requestReviewStatus").textContent="";
    syncRequesterUi();
  }

  let requestActionConfirmResolve=null;

  function showRequestActionConfirm({title="CONFIRM",message="",confirmLabel="CONFIRM",cancelLabel="KEEP",danger=true}={}){
    const dialog=$("requestActionConfirmDialog");
    if(!dialog)return Promise.resolve(false);
    if(requestActionConfirmResolve){
      requestActionConfirmResolve(false);
      requestActionConfirmResolve=null;
    }
    $("requestActionConfirmTitle").textContent=title;
    $("requestActionConfirmMessage").textContent=message;
    $("requestActionConfirmOkBtn").textContent=confirmLabel;
    $("requestActionConfirmCancelBtn").textContent=cancelLabel;
    $("requestActionConfirmOkBtn").classList.toggle("danger",danger);
    if(!dialog.open)dialog.showModal();
    return new Promise(resolve=>{requestActionConfirmResolve=resolve;});
  }

  function finishRequestActionConfirm(result){
    if($("requestActionConfirmDialog")?.open)$("requestActionConfirmDialog").close();
    const resolve=requestActionConfirmResolve;
    requestActionConfirmResolve=null;
    if(resolve)resolve(!!result);
  }

  async function forgetRequestProfile(){
    const name=requestProfile().name||"this user";
    const confirmed=await showRequestActionConfirm({
      title:"FORGET USER?",
      message:`Forget ${name} on this device? This clears the saved profile and this device's My Requests history.`,
      confirmLabel:"FORGET USER",
      cancelLabel:"KEEP USER",
      danger:true
    });
    if(!confirmed)return;
    clearRequestListeners();
    lastRecoverySyncSnapshot="";
    localStorage.removeItem(REQUEST_PROFILE_KEY);
    localStorage.removeItem("billylee26.requestName");
    localStorage.removeItem("billylee26.requestIds");
    localStorage.removeItem(REQUEST_REVIEW_ID_KEY);
    localStorage.removeItem(REQUEST_DEVICE_ID_KEY);
    localStorage.removeItem(REQUEST_FAVOURITES_KEY);
    selectedRequestSongId="";
    populateProfileForm();
    if($("myRequests"))$("myRequests").innerHTML='<p class="muted">Requests you make in this session will appear here.</p>';
    if($("requestProfileStatus"))$("requestProfileStatus").textContent="Saved user forgotten on this device.";
    $("singerName")?.focus();
  }


  // Keep profile edits on this device immediately. Only explicit review submissions
  // write reviews; optional recovery sync runs after a field is completed, not per key.
  const editableProfileFields=["singerName","requestProfileEmail","requestProfileCountry","requestProfileAge","requestProfileGender"];
  const validProfileEmail=value=>!value||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  let lastRecoverySyncSnapshot=(()=>{
    const profile=requestProfile();
    return JSON.stringify([profile.name,profile.email,profile.country,profile.ageRange,profile.gender]);
  })();
  function saveProfileFieldsLocally({validateEmail=false}={}){
    const previous=requestProfile();
    const enteredName=String($("singerName")?.value||"").trim();
    const enteredEmail=String($("requestProfileEmail")?.value||"").trim();
    const emailOk=validProfileEmail(enteredEmail);
    const emailFeedback=$("requestEmailFeedback");
    if(emailFeedback){
      emailFeedback.textContent=validateEmail&&!emailOk?"Enter a valid email address to save it.":"";
      emailFeedback.classList.toggle("error",validateEmail&&!emailOk);
    }
    const updated={
      ...previous,
      name:enteredName||previous.name,
      email:emailOk?enteredEmail:previous.email,
      country:String($("requestProfileCountry")?.value||"").trim(),
      ageRange:String($("requestProfileAge")?.value||""),
      gender:String($("requestProfileGender")?.value||"")
    };
    const changed=JSON.stringify(updated)!==JSON.stringify(previous);
    if(changed){
      localStorage.setItem(REQUEST_PROFILE_KEY,JSON.stringify(updated));
      if(updated.name)localStorage.setItem("billylee26.requestName",updated.name);
      syncRequesterUi();
    }
    const status=$("requestProfileStatus");
    if(status){
      status.textContent=!enteredName?"Enter your name to continue.":changed?"Saved automatically":"Changes save automatically";
    }
    return !!enteredName;
  }

  function syncCompletedProfileFields(){
    const profile=requestProfile();
    const enteredEmail=String($("requestProfileEmail")?.value||"").trim();
    // Never sync an incomplete/invalid email and never write on every keystroke.
    if(!profile.name||!profile.email||enteredEmail!==profile.email||!validProfileEmail(profile.email))return;
    const snapshot=JSON.stringify([profile.name,profile.email,profile.country,profile.ageRange,profile.gender]);
    if(snapshot===lastRecoverySyncSnapshot)return;
    lastRecoverySyncSnapshot=snapshot;
    void syncRecoveryProfile(profile).catch(error=>{
      if(lastRecoverySyncSnapshot===snapshot)lastRecoverySyncSnapshot="";
      console.info("Recovery profile sync unavailable:",error?.code||error);
    });
  }

  let reviewSubmissionInProgress=false;
  function localReviewSubmitted(){
    return String(localStorage.getItem(REQUEST_REVIEW_ID_KEY)||"").startsWith("review_");
  }

  // Both the quick stars and the full review use the SAME moderated review
  // documents consumed by LiveSuite. Never write to a second websiteReviews
  // collection or publish feedback directly from this public page.
  async function submitModeratedReview(profile){
    if(reviewSubmissionInProgress)return false;
    const rating=profile.rating?Number(profile.rating):null;
    const review=String(profile.review||"").trim().slice(0,1200);
    if((rating===null||!Number.isInteger(rating)||rating<1||rating>5)&&!review)return false;
    if(!String(profile.name||"").trim())return false;
    const reviewPrivate=profile.reviewPrivate===true;
    const deviceId=requestDeviceId();
    const safeDeviceKey=deviceId.replace(/[^A-Za-z0-9_-]/g,"").slice(0,72)||"guest";
    const storedRecordId=String(localStorage.getItem(REQUEST_REVIEW_ID_KEY)||"");
    let reviewKey=storedRecordId.startsWith("review_")?storedRecordId.slice(7,127):safeDeviceKey;
    const serverTime=firebase.firestore.FieldValue.serverTimestamp();

    const makeData=key=>({
      source:"livekaraoke26-request-popup",
      reviewRecord:true,
      reviewKey:key,
      name:String(profile.name||"").trim().slice(0,80),
      country:String(profile.country||"").trim().slice(0,80),
      rating:Number.isInteger(rating)&&rating>=1&&rating<=5?rating:null,
      review,
      reviewPrivate,
      reviewApproved:false,
      reviewStatus:reviewPrivate?"private":"pending",
      requesterDeviceId:deviceId,
      submittedAt:serverTime,
      updatedAt:serverTime
    });
    const writeReview=async key=>{
      const recordId="review_"+key;
      await db.collection("websiteRequesterProfiles").doc(recordId).set(makeData(key),{merge:true});
      return recordId;
    };
    const freshKey=()=>(
      safeDeviceKey+"_"+Date.now().toString(36)+"_"+Math.random().toString(36).slice(2,9)
    ).slice(0,120);

    reviewSubmissionInProgress=true;
    try{
      let recordId;
      try{
        recordId=await writeReview(reviewKey);
      }catch(error){
        const denied=/permission-denied/i.test(String(error?.code||""))||/permission/i.test(String(error?.message||""));
        if(!denied)throw error;
        // Published reviews are immutable to public users in Firestore. If the
        // previous local review has since been published, start a new moderated
        // review instead of overwriting the approved one.
        reviewKey=freshKey();
        recordId=await writeReview(reviewKey);
      }
      localStorage.setItem(REQUEST_REVIEW_ID_KEY,recordId);
      if(!DIRECT_REVIEW_MODE){
        localStorage.setItem(REQUEST_PROFILE_KEY,JSON.stringify({
          ...requestProfile(),rating:rating?String(rating):"",review,reviewPrivate
        }));
      }
      return true;
    }finally{
      reviewSubmissionInProgress=false;
    }
  }

  async function saveRequestReview(){
    const status=$("requestReviewStatus");
    let profile;
    if(DIRECT_REVIEW_MODE){
      const directName=String($("directReviewName")?.value||"").trim();
      const directCountry=String($("directReviewCountry")?.value||"").trim();
      const directRating=String($("requestReviewRating")?.value||"");
      const directReview=String($("requestReviewText")?.value||"").trim();
      if(!directName){
        if(status)status.textContent="Please enter your name.";
        $("directReviewName")?.focus();
        return false;
      }
      if(!directCountry){
        if(status)status.textContent="Please enter your country.";
        $("directReviewCountry")?.focus();
        return false;
      }
      if(!directRating){
        if(status)status.textContent="Please choose a star rating.";
        document.querySelector('[data-review-rating="1"]')?.focus();
        return false;
      }
      if(!directReview){
        if(status)status.textContent="Please write a short review.";
        $("requestReviewText")?.focus();
        return false;
      }
      profile={
        name:directName,
        email:"",
        country:directCountry,
        ageRange:"",
        gender:"",
        rating:directRating,
        review:directReview,
        reviewPrivate:false
      };
    }else{
      if(!saveProfileFieldsLocally({validateEmail:true})){
        if(status)status.textContent="Enter your name before sending your review.";
        return false;
      }
      profile={
        ...requestProfile(),
        rating:String($("requestReviewRating")?.value||""),
        review:String($("requestReviewText")?.value||"").trim(),
        reviewPrivate:$("requestReviewPrivate")?.checked===true
      };
    }
    if(!profile.rating&&!profile.review){
      if(status)status.textContent="Choose a star rating or write a review first.";
      document.querySelector('[data-review-rating="1"]')?.focus();
      return false;
    }
    if(status)status.textContent="Sending your review…";
    try{
      const saved=await submitModeratedReview(profile);
      if(!saved){if(status)status.textContent="Please complete all required fields.";return false;}
      if(DIRECT_REVIEW_MODE){
        const panel=$("requestReviewPanel");
        const success=$("directReviewSuccess");
        panel?.querySelector(".request-review-panel-heading")?.setAttribute("hidden","");
        panel?.querySelector(".request-review-card")?.setAttribute("hidden","");
        $("submitRequestReviewBtn")?.setAttribute("hidden","");
        $("directReviewThanks")?.setAttribute("hidden","");
        if(status){status.textContent="";status.setAttribute("hidden","");}
        if(success){success.hidden=false;success.scrollIntoView({block:"start",behavior:"smooth"});}
      }else if(status){
        status.textContent="Review sent for approval. Thank you!";
      }
      return true;
    }catch(error){
      console.warn("Could not submit moderated review:",error);
      if(status)status.textContent="Review could not be sent. Please try again.";
      return false;
    }
  }

  function showQuickRatingIfEligible(){
    const card=$("requestQuickRating");
    if(!card)return;
    card.hidden=localReviewSubmitted();
    const status=$("requestQuickRatingStatus");
    if(status)status.textContent="";
  }

  async function submitQuickRating(stars){
    const rating=Number(stars);
    const card=$("requestQuickRating");
    const status=$("requestQuickRatingStatus");
    if(!card||reviewSubmissionInProgress||!Number.isInteger(rating)||rating<1||rating>5)return;
    const profile={...requestProfile(),rating:String(rating),review:""};
    if(!profile.name){if(status)status.textContent="Enter your name in Profile to leave a rating.";return;}
    const buttons=[...card.querySelectorAll("[data-quick-review-rating]")];
    buttons.forEach(button=>button.disabled=true);
    if(status)status.textContent="Sending your rating…";
    try{
      const saved=await submitModeratedReview(profile);
      if(!saved)throw Error("Review not saved");
      setReviewRating(rating);
      if($("requestReviewText"))$("requestReviewText").value="";
      if(status)status.textContent="Thank you! Your "+rating+"-star rating was sent for approval.";
      buttons.forEach(button=>button.classList.toggle("active",Number(button.dataset.quickReviewRating)<=rating));
    }catch(error){
      console.warn("Quick rating could not be submitted:",error);
      if(status)status.textContent="Could not send your rating. Please try again.";
    }finally{buttons.forEach(button=>button.disabled=false);}
  }


  // Align the mobile title or the Back to Profile action with the X button.
  // The original panel headings and back buttons remain available on desktop.
  function setRequestMobileToolbar(screen){
    const title=$("requestMobileHeading"),back=$("requestMobileBack");
    if(!title||!back)return;
    const isBackScreen=screen==="review"||screen==="data";
    back.hidden=!isBackScreen;
    title.hidden=isBackScreen;
    if(!isBackScreen){
      const labels={
        profile:"YOUR PROFILE",
        songs:"CHOOSE A SONG",
        requests:"MY REQUESTS",
        info:"HELP",
        name:"REQUEST A SONG",
        confirm:"CONFIRM SONG",
        success:"REQUEST SENT"
      };
      title.textContent=labels[screen]||"LIVE KARAOKE";
    }
  }


  // A single, always visible-on-overflow indicator for the active mobile
  // Profile/Requests panel. The Requests list itself never scrolls separately.
  let requestScrollRaf=0;
  function updateRequestScrollIndicator(){
    const rail=$("requestScrollRail"),thumb=$("requestScrollThumb");
    if(!rail||!thumb)return;
    const panel=["profile","requests"].map(id=>document.querySelector('[data-request-panel="'+id+'"]'))
      .find(node=>node&&!node.hidden);
    if(!panel||!$("requestDialog")?.open){
      rail.hidden=true;
      return;
    }
    const available=panel.scrollHeight-panel.clientHeight;
    if(available<=12){rail.hidden=true;return;}
    rail.hidden=false;
    const railHeight=rail.clientHeight;
    if(railHeight<=0)return;
    const height=Math.min(railHeight,Math.max(36,Math.round(railHeight*panel.clientHeight/panel.scrollHeight)));
    const travel=Math.max(0,railHeight-height);
    thumb.style.height=height+"px";
    thumb.style.transform="translateY("+Math.round(travel*panel.scrollTop/available)+"px)";
  }
  function scheduleRequestScrollIndicator(){
    if(requestScrollRaf)return;
    requestScrollRaf=requestAnimationFrame(()=>{
      requestScrollRaf=0;
      updateRequestScrollIndicator();
    });
  }

  function switchRequestTab(tab){
    const valid=new Set(["profile","songs","requests","data","review","info"]);
    const target=valid.has(tab)?tab:"songs";
    setRequestMobileToolbar(target);

    if($("requestNameGate"))$("requestNameGate").hidden=true;
    const bottomTabs=document.querySelector(".request-bottom-tabs");
    if(bottomTabs)bottomTabs.hidden=false;
    document.querySelectorAll("[data-request-panel]").forEach(panel=>{
      panel.hidden=panel.dataset.requestPanel!==target;
    });
    if($("requestConfirmPanel"))$("requestConfirmPanel").hidden=true;
    if($("requestSuccess"))$("requestSuccess").hidden=true;

    document.querySelectorAll("[data-request-tab]").forEach(button=>{
      const active=button.dataset.requestTab===((target==="data"||target==="review")?"profile":target);
      button.classList.toggle("active",active);
      button.setAttribute("aria-selected",String(active));
    });

    // Opening a tab always reveals its heading rather than a stale scroll position.
    const visiblePanel=document.querySelector('[data-request-panel="'+target+'"]');
    if(visiblePanel)visiblePanel.scrollTop=0;
    if(target==="profile")populateProfileForm({includeReview:false});
    if(target==="songs"){
      renderRequestCategoryCards();
      const selected=requestCategoryById(requestCategory);
      if($("requestNotice")){
        if(requestCategory==="all")$("requestNotice").textContent="Scroll through the songs or search above."
        else if(requestCategory===ARTIST_BROWSE_CATEGORY)$("requestNotice").textContent="Browse by artist. Use the letters or search bar to jump through the list.";
        else $("requestNotice").textContent=`${selected?.label||"Category"} · tap REQUEST SONG to continue.`;
      }
      renderSongResults();
    }
    if(target==="requests")void renderMyRequests();
    if(target==="data")void openRequestHistory();
    scheduleRequestScrollIndicator();
  }

  function songGenres(song){
    const values=[];
    if(song?.genre)values.push(song.genre);
    if(Array.isArray(song?.genres))values.push(...song.genres);
    if(Array.isArray(song?.tags))values.push(...song.tags);
    return values.map(value=>String(value||"").toLowerCase());
  }

  function requestCategoryById(id){
    return websiteRequestSettings.categories.find(category=>category.id===id)||null;
  }

  function songMatchesCategory(song,categoryId){
    if(categoryId==="all"||categoryId===ARTIST_BROWSE_CATEGORY)return true;
    const category=requestCategoryById(categoryId);
    if(!category||category.enabled===false)return false;

    // Admin-managed categories are explicit, including intentionally empty ones.
    if(String(category.mode||"").toLowerCase()==="custom"){
      return Array.isArray(category.songIds)&&category.songIds.includes(String(song.id));
    }
    if(Array.isArray(category.songIds)&&category.songIds.length){
      return category.songIds.includes(String(song.id));
    }

    const rule=String(category.rule||category.id||"").toLowerCase();
    const year=Number(song?.year);
    if(rule==="80s")return Number.isFinite(year)&&year>=1980&&year<=1989;
    if(rule==="90s")return Number.isFinite(year)&&year>=1990&&year<=1999;
    const genres=songGenres(song).join(" ");
    if(rule==="rock")return /rock|grunge|metal|alternative/.test(genres);
    if(rule==="pop")return /pop/.test(genres);
    return false;
  }


  function renderRequestCategoryCards(){
    const grid=$("requestCategoryGrid");
    if(!grid||grid.hidden)return;
    const categories=websiteRequestSettings.categories.filter(category=>category.enabled!==false);
    const showArtistCard=websiteRequestSettings.showArtistSearchCard!==false;
    const size=Math.max(60,Math.min(120,Number(websiteRequestSettings.categoryCardSize)||82));
    grid.style.setProperty("--request-category-size",size+"px");
    const hasCards=categories.length>0||showArtistCard;
    grid.hidden=websiteRequestSettings.showCategoryCards===false||!hasCards;
    if(grid.hidden){
      grid.innerHTML="";
      return;
    }
    const categoryCards=categories.map(category=>`
      <button type="button" data-song-category="${escapeHTML(category.id)}" class="${requestCategory===category.id?"active":""}">
        <strong>${escapeHTML(category.label)}</strong>
        ${category.subtitle?`<span>${escapeHTML(category.subtitle)}</span>`:""}
      </button>
    `).join("");
    const artistLabel=requestCategory===ARTIST_BROWSE_CATEGORY?"SEARCH BY SONG":"SEARCH BY ARTIST";
    const artistCard=showArtistCard?`
      <button type="button" data-song-category="${ARTIST_BROWSE_CATEGORY}" class="artist-search-card ${requestCategory===ARTIST_BROWSE_CATEGORY?"active":""}">
        <strong>${artistLabel}</strong>
      </button>
    `:"";
    grid.innerHTML=categoryCards+artistCard;
  }

  function alphabetKey(value){
    const text=String(value||"").trim();
    if(!text)return "#";
    const first=text.charAt(0).toUpperCase();
    return /^[A-Z]$/.test(first)?first:"#";
  }

  function renderAlphabetJump(containerId,list,{artistMode=false,attribute="data-alpha",scrollTargetId="songResults"}={}){
    const row=$(containerId);
    if(!row||row.hidden)return;
    const present=new Set();
    list.forEach(song=>{
      const value=artistMode?artistBrowseDisplayName(ArtistNames.display(song.artist||"")):(song.title||"");
      present.add(alphabetKey(value));
    });
    const letters=["#","A","B","C","D","E","F","G","H","I","J","K","L","M","N","O","P","Q","R","S","T","U","V","W","X","Y","Z"];
    row.innerHTML=letters.map(letter=>`
      <button type="button" data-alpha-jump="${letter}" data-alpha-target="${scrollTargetId}" data-alpha-attribute="${attribute}" ${present.has(letter)?"":"disabled"}>${letter}</button>
    `).join("");
  }

  function jumpToAlphabet(containerId,attribute,letter){
    const container=$(containerId);
    if(!container)return;
    const target=[...container.querySelectorAll("["+attribute+"]")].find(node=>node.getAttribute(attribute)===letter);
    if(!target)return;
    const containerRect=container.getBoundingClientRect();
    const targetRect=target.getBoundingClientRect();
    const top=container.scrollTop+(targetRect.top-containerRect.top);
    container.scrollTo({top:Math.max(0,top-3),behavior:"smooth"});
  }

  function jumpToArtistAlphabet(letter){
    const container=$("songResults");
    if(!container)return;
    const target=[...container.querySelectorAll(".artist-song-group[data-artist-alpha]")]
      .find(group=>group.dataset.artistAlpha===letter);
    if(!target)return;

    let top=0;
    let node=target;
    let reachedContainer=false;
    while(node&&node!==container){
      top+=Number(node.offsetTop)||0;
      node=node.offsetParent;
    }
    reachedContainer=node===container;

    if(!reachedContainer){
      const containerRect=container.getBoundingClientRect();
      const targetRect=target.getBoundingClientRect();
      top=container.scrollTop+(targetRect.top-containerRect.top);
    }

    container.scrollTo({top:Math.max(0,top-2),behavior:"smooth"});
  }

  function setSongCategory(category){
    let next=String(category||"all").toLowerCase();
    if(next===ARTIST_BROWSE_CATEGORY&&requestCategory===ARTIST_BROWSE_CATEGORY)next="all";
    requestCategory=next;
    renderRequestCategoryCards();
    if($("clearSongCategoryBtn"))$("clearSongCategoryBtn").hidden=requestCategory==="all";
    const selected=requestCategoryById(requestCategory);
    if($("requestNotice")){
      if(requestCategory==="all"){
        $("requestNotice").textContent="Scroll through the songs or search above.";
      }else if(requestCategory===ARTIST_BROWSE_CATEGORY){
        $("requestNotice").textContent="Browse by artist. Use the letters or search bar to jump through the list.";
      }else{
        $("requestNotice").textContent=`${selected?.label||"Category"} · tap REQUEST SONG to continue.`;
      }
    }
    renderSongResults();
    const results=$("songResults");
    if(results)results.scrollTop=0;
    const filters=$("requestSongFilters");
    if(filters)filters.open=false;
  }

  function renderSongResultRow(song,{artistGrouped=false}={}){
    const state=songSessionState(song);
    let action="REQUEST SONG",disabled="",stateClass="";
    if(state==="playing"){action="NOW PLAYING";disabled=" disabled";stateClass=" is-playing";}
    else if(state==="played"){action="ALREADY PLAYED";disabled=" disabled";stateClass=" is-played";}
    else if(state==="requested"){action="ALREADY REQUESTED";disabled=" disabled";stateClass=" is-requested";}
    const artist=ArtistNames.display(song.artist||"");
    const year=String(song.year||"").trim();
    const meta=artistGrouped?[year].filter(Boolean).join(" • "):[artist,year].filter(Boolean).join(" • ");
    const alpha=alphabetKey(song.title||"");
    const favourite=isFavouriteSong(song.id);
    return `<div class="song-row${stateClass}" data-song-row-id="${escapeHTML(song.id)}" data-alpha="${alpha}">
      <span class="song-row-info"><strong>${escapeHTML(song.title||"Untitled")}${isNewSong(song)?' <span class="song-new-badge">NEW!</span>':""}</strong>${meta?`<small>${escapeHTML(meta)}</small>`:""}</span>
      <div class="song-row-actions">
        <button type="button" class="request-favourite-btn ${favourite?"is-favourite":""}" data-toggle-favourite="${escapeHTML(song.id)}" aria-pressed="${favourite}" title="${favourite?"Remove from":"Add to"} favourites" aria-label="${favourite?"Remove from":"Add to"} favourites"><svg class="request-fav-heart" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" fill="currentColor" stroke="currentColor" stroke-width=".6" stroke-linejoin="round"/></svg></button>
        <button class="song-action" type="button" data-song-id="${escapeHTML(song.id)}"${disabled} aria-label="${disabled?escapeHTML(action):`Request ${escapeHTML(song.title||"song")} by ${escapeHTML(artist)}`}">${escapeHTML(action)}</button>
      </div>
    </div>`;
  }

  function artistBrowseDisplayName(value){
    const name=String(value||"").trim()||"Unknown Artist";
    const match=name.match(/^the\s+(.+)$/i);
    return match?`${match[1]}, The`:name;
  }

  function renderArtistGroupedResults(list){
    const groups=new Map();
    list.forEach(song=>{
      const artist=ArtistNames.display(song.artist||"").trim()||"Unknown Artist";
      if(!groups.has(artist))groups.set(artist,[]);
      groups.get(artist).push(song);
    });
    const artists=[...groups.keys()].sort((a,b)=>
      artistBrowseDisplayName(a).localeCompare(artistBrowseDisplayName(b),undefined,{sensitivity:"base"})
    );
    return artists.map(artist=>{
      const displayArtist=artistBrowseDisplayName(artist);
      const artistSongs=groups.get(artist).slice().sort((a,b)=>String(a.title||"").localeCompare(String(b.title||""),undefined,{sensitivity:"base"}));
      return `
        <section class="artist-song-group" data-artist-alpha="${alphabetKey(displayArtist)}">
          <div class="artist-song-group-heading">
            <strong>${escapeHTML(displayArtist)}</strong>
            <span>${artistSongs.length} song${artistSongs.length===1?"":"s"}</span>
          </div>
          <div class="artist-song-group-list">
            ${artistSongs.map(song=>renderSongResultRow(song,{artistGrouped:true})).join("")}
          </div>
        </section>
      `;
    }).join("");
  }

  function renderSongResults(){
    if(catalogueLoading||catalogueError){
      $("songResults").innerHTML=`<div class="empty-box" role="status">${catalogueLoading?"Loading songs…":"Could not load the song list. Please reopen it to retry."}</div>`;
      return;
    }
    const q=String($("songSearch")?.value||"").trim().toLowerCase();
    const favourites=new Set(favouriteSongIds());
    if(showFavouriteSongsOnly&&!favourites.size)showFavouriteSongsOnly=false;
    const favButton=$("requestFavouriteOnlyBtn");
    if(favButton){
      favButton.hidden=favourites.size===0;
      favButton.textContent=showFavouriteSongsOnly?"SHOW ALL SONGS":"FAVOURITES";
      favButton.classList.toggle("is-active",showFavouriteSongsOnly);
      favButton.setAttribute("aria-pressed",String(showFavouriteSongsOnly));
    }
    const newButton=$("requestNewOnlyBtn");
    if(newButton){
      newButton.classList.toggle("is-active",showNewSongsOnly);
      newButton.setAttribute("aria-pressed",String(showNewSongsOnly));
      newButton.textContent=showNewSongsOnly?"SHOW ALL SONGS":"NEW ADDED SONGS";
    }
    const list=songs.filter(song=>
      (!showNewSongsOnly||isNewSong(song))&&
      (!showFavouriteSongsOnly||favourites.has(String(song.id)))&&
      songMatchesCategory(song,requestCategory)&&(!q||ArtistNames.matchesSong(song,q))
    );
    if(debugCatalogue)console.info("Live Karaoke catalogue render", JSON.stringify({songs:songs.length,requestCategory,search:q,matches:list.length}));
    const artistMode=requestCategory===ARTIST_BROWSE_CATEGORY;
    // No public A-Z jump row: the alphabetical song list is scrollable as-is.

    if(artistMode){
      $("songResults").classList.add("artist-browse-results");
      $("songResults").innerHTML=renderArtistGroupedResults(list)||`<div class="empty-box">No matching artists or songs.</div>`;
      document.dispatchEvent(new Event("public-request-rendered"));
      return;
    }

    $("songResults").classList.remove("artist-browse-results");
    const sorted=list.slice().sort((a,b)=>String(a.title||"").localeCompare(String(b.title||""),undefined,{sensitivity:"base"}));
    $("songResults").innerHTML=sorted.map(song=>renderSongResultRow(song)).join("")||`<div class="empty-box">${showNewSongsOnly?(q?"No new songs match your search.":"No newly added songs at the moment."):"No songs found in this category."}</div>`;
    document.dispatchEvent(new Event("public-request-rendered"));
  }

  function showRequestBrowser(){
    selectedRequestSongId="";
    requestCategory="all";
    if($("songSearch"))$("songSearch").value="";
    document.querySelectorAll("[data-song-category]").forEach(button=>button.classList.remove("active"));
    if($("clearSongCategoryBtn"))$("clearSongCategoryBtn").hidden=true;
    switchRequestTab("songs");
  }

  function showRequestConfirmation(song){
    if(!song)return;
    syncRequesterUi();
    document.querySelectorAll("[data-request-panel]").forEach(panel=>panel.hidden=true);
    document.querySelectorAll("[data-request-tab]").forEach(button=>button.classList.remove("active"));
    $("requestConfirmPanel").hidden=false;
    setRequestMobileToolbar("confirm");
    $("requestSuccess").hidden=true;
    $("requestConfirmSongTitle").textContent=song.title||"Song";
    $("requestConfirmSongArtist").textContent=ArtistNames.display(song.artist||"");
    $("requestConfirmName").textContent=requestProfile().name||"Guest";
    $("requestNote").value="";
    $("requestConfirmPanel").scrollTop=0;
    $("requestConfirmSongTitle")?.focus({preventScroll:true});
  }

  async function enterSongRequestStep(name){
    const profile=requestProfile();
    profile.name=String(name||profile.name||"").trim();
    localStorage.setItem(REQUEST_PROFILE_KEY,JSON.stringify(profile));
    localStorage.setItem("billylee26.requestName",profile.name);
    syncRequesterUi();
    try{
      if(!songs.length)await loadPublicSongs();
      await renderMyRequests();
      switchRequestTab("songs");
    }catch(error){
      console.error(error);
      $("requestNotice").textContent="Could not load the public song list.";
    }
  }

  function showRequestNameGate(){
    document.querySelectorAll("[data-request-panel]").forEach(panel=>panel.hidden=true);
    if($("requestConfirmPanel"))$("requestConfirmPanel").hidden=true;
    if($("requestSuccess"))$("requestSuccess").hidden=true;
    document.querySelectorAll("[data-request-tab]").forEach(button=>button.classList.remove("active"));
    const gate=$("requestNameGate");
    if(gate)gate.hidden=false;
    setRequestMobileToolbar("name");
    const bottomTabs=document.querySelector(".request-bottom-tabs");
    if(bottomTabs)bottomTabs.hidden=true;
    const name=requestProfile().name||"";
    if($("requestStartName"))$("requestStartName").value=name;
    setTimeout(()=>$("requestStartName")?.focus(),30);
  }

  function continueFromRequestName(){
    const name=String($("requestStartName")?.value||"").trim();
    if(!name){
      $("requestStartName")?.focus();
      return;
    }
    const profile=requestProfile();
    profile.name=name;
    localStorage.setItem(REQUEST_PROFILE_KEY,JSON.stringify(profile));
    localStorage.setItem("billylee26.requestName",name);
    syncRequesterUi();
    switchRequestTab("songs");
  }

  async function openRequestDialog(){
    selectedRequestSongId="";
    requestCategory="all";
    $("requestDialog").showModal();
    window.parent?.postMessage({type:"live-karaoke-request-ready"},location.origin);
    populateProfileForm();

    if(DIRECT_REVIEW_MODE){
      switchRequestTab("review");
      prepareDirectReviewMode();
      return;
    }

    // Show the name gate before any asynchronous song/request loading.
    // Loading must never replace it with the song list until the singer
    // explicitly continues with a non-empty name. Returning singers who
    // already saved a name can go straight to their songs.
    // Browsing is always public, including for first-time visitors.
    // Only ask for a singer name when someone can actually submit a request.
    if (requestProfile().name || !window.LKRequestGate?.canSubmit()) switchRequestTab("songs");
    else showRequestNameGate();

    try{
      if(!songs.length)await loadPublicSongs();
      await renderMyRequests();
    }catch(error){
      console.error(error);
    }

    renderRequestCategoryCards();
    renderRequestInfo();
  }

  function continueToSongs(){
    if(!saveProfileFieldsLocally({validateEmail:true}))return;
    // Email is optional. A partially entered address must not block song selection.
    switchRequestTab("songs");
  }

  function trackedRequestIds(){
    try{return JSON.parse(localStorage.getItem("billylee26.requestIds")||"[]");}
    catch{return[];}
  }
  function saveTrackedRequestIds(ids){
    localStorage.setItem("billylee26.requestIds",JSON.stringify([...new Set(ids)].slice(-250)));
  }
  function clearRequestListeners(){
    requestListeners.forEach(fn=>{try{fn();}catch{}});
    requestListeners=[];
  }

  function statusLabel(status){
    const s=String(status||"active").toLowerCase();
    if(s==="queued")return "ACCEPTED - IN QUEUE";
    if(s==="playing")return "NOW PLAYING";
    if(["completed","played","finished"].includes(s))return "COMPLETED";
    if(["declined","deleted","deletedbyhost","abandoned","left"].includes(s))return "REJECTED";
    if(s==="cancelled")return "CANCELLED";
    return "SENT - PENDING";
  }

  function runOrderItemForRequest(requestId){
    return runOrder.find(row=>String(row?.requestId||"")===String(requestId||""))||null;
  }

  function queuePositionForRequest(requestId){
    const item=runOrderItemForRequest(requestId);
    if(!item)return 0;
    const status=String(item.status||"").toLowerCase();
    if(status==="playing")return -1;
    const active=runOrder.filter(row=>{
      const s=String(row?.status||"").toLowerCase();
      return !terminalStatuses.has(s)&&s!=="playing";
    });
    const index=active.findIndex(row=>String(row?.requestId||"")===String(requestId||""));
    return index>=0?index+1:0;
  }

  function requestReason(record,runItem){
    return String(
      record?.reason ||
      runItem?.reason ||
      runItem?.abandonReason ||
      ""
    ).trim();
  }

  function requestCanCancel(status){
    return ["active","pending","queued"].includes(String(status||"").toLowerCase());
  }

  async function renderMyRequests(){
    clearRequestListeners();
    const ids=trackedRequestIds();
    const box=$("myRequests");
    if(!box)return;
    scheduleRequestScrollIndicator();
    const currentRequestSessionId=requestSessionId();
    if(!currentRequestSessionId){
      box.innerHTML=`<p class="muted">Requests from previous sessions are hidden.</p>`;
      return;
    }
    if(!ids.length){
      box.innerHTML=`<p class="muted">No requests yet. Open Songs to choose one.</p>`;
      return;
    }

    const records=new Map();
    const paint=()=>{
      scheduleRequestScrollIndicator();
      const current=ids.slice().reverse()
        .map(id=>records.get(id))
        .filter(record=>record&&String(record.sessionId||"")===String(currentRequestSessionId));

      if(!current.length){
        box.innerHTML=`<p class="muted">No requests yet. Open Songs to choose one.</p>`;
        return;
      }

      box.innerHTML=current.map(record=>{
        const id=record.id;
        const runItem=runOrderItemForRequest(id);
        const runStatus=runItem?String(runItem.status||"").toLowerCase():"";
        const effectiveStatus=runStatus||String(record.status||"active").toLowerCase();
        const playing=effectiveStatus==="playing";
        const position=queuePositionForRequest(id);
        const reason=requestReason(record,runItem);
        const note=String(record.note||record.comment||"").trim();
        const queueText=position===-1
          ?"NOW PLAYING"
          :(position>0?`POSITION ${position} IN QUEUE`:(effectiveStatus==="active"?"AWAITING APPROVAL":""));
        const canCancel=requestCanCancel(effectiveStatus);

        return `<article class="my-request${playing?" is-playing":""}" data-my-request-id="${escapeHTML(id)}">
          <div class="my-request-song">
            <strong>${escapeHTML(record.songTitle||"Song")}</strong>
            <small>${escapeHTML(ArtistNames.display(record.songArtist||record.artist||""))}</small>
          </div>
          <div class="my-request-state">
            <em class="request-status status-${escapeHTML(effectiveStatus)}">${statusLabel(effectiveStatus)}</em>
            ${canCancel?`<button type="button" class="cancel-request" data-cancel-request="${escapeHTML(id)}">CANCEL REQUEST</button>`:""}
          </div>
          <div class="my-request-detail">
            ${queueText?`<b>${escapeHTML(queueText)}</b>`:""}
            ${reason?`<span class="request-reason">${escapeHTML(reason)}</span>`:""}
            ${note?`<span class="request-user-note">Note: ${escapeHTML(note)}</span>`:""}
          </div>
        </article>`;
      }).join("");
    };

    paint();
    ids.forEach(id=>{
      const unsub=db.collection("publicSongRequests").doc(id).onSnapshot(doc=>{
        if(doc.exists)records.set(id,{id,...doc.data()});
        paint();
      },error=>console.warn("Could not watch request",id,error));
      requestListeners.push(unsub);
    });
  }


  function requestTimestampMs(value){
    if(value?.toMillis)return value.toMillis();
    if(value?.toDate)return value.toDate().getTime();
    const n=Number(value);
    if(Number.isFinite(n)&&n>0)return n;
    const parsed=Date.parse(String(value||""));
    return Number.isFinite(parsed)?parsed:0;
  }

  function requestDateLabel(record,withTime=true){
    const ms=requestTimestampMs(record?.createdAt)||requestTimestampMs(record?.requestedAt)||requestTimestampMs(record?.updatedAt);
    if(!ms)return "Date unavailable";
    const options=withTime
      ? {day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"}
      : {day:"2-digit",month:"short",year:"numeric"};
    return new Date(ms).toLocaleString("en-GB",options);
  }

  function analyticsStatusClass(status){
    const value=String(status||"active").toLowerCase();
    if(["played","completed","finished"].includes(value))return "played";
    if(["declined","deleted","deletedbyhost","abandoned","left","rejected"].includes(value))return "rejected";
    if(value==="cancelled")return "cancelled";
    if(["queued","accepted"].includes(value))return "accepted";
    if(value==="playing")return "playing";
    return "pending";
  }

  function countBy(records,keyFn){
    const counts=new Map();
    records.forEach(record=>{
      const key=String(keyFn(record)||"").trim();
      if(!key)return;
      counts.set(key,(counts.get(key)||0)+1);
    });
    return [...counts.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],undefined,{sensitivity:"base"}));
  }

  async function loadRequestHistoryRecords(){
    const ids=trackedRequestIds().slice(-250);
    const records=new Map();
    const chunks=[];
    for(let i=0;i<ids.length;i+=10)chunks.push(ids.slice(i,i+10));

    await Promise.all(chunks.map(async chunk=>{
      if(!chunk.length)return;
      try{
        const snap=await db.collection("publicSongRequests")
          .where(firebase.firestore.FieldPath.documentId(),"in",chunk)
          .get();
        snap.docs.forEach(doc=>records.set(doc.id,{id:doc.id,...(doc.data()||{})}));
      }catch(error){
        console.warn("Could not load a request-history batch:",error);
        await Promise.all(chunk.map(async id=>{
          try{
            const doc=await db.collection("publicSongRequests").doc(id).get();
            if(doc.exists)records.set(id,{id,...(doc.data()||{})});
          }catch(_){}
        }));
      }
    }));

    const deviceId=String(localStorage.getItem(REQUEST_DEVICE_ID_KEY)||"").trim();
    if(deviceId){
      try{
        const snap=await db.collection("publicSongRequests")
          .where("requesterDeviceId","==",deviceId)
          .limit(250)
          .get();
        snap.docs.forEach(doc=>records.set(doc.id,{id:doc.id,...(doc.data()||{})}));
      }catch(error){
        console.info("Device-linked history query unavailable; using locally tracked requests.",error?.code||error);
      }
    }

    return [...records.values()].sort((a,b)=>
      requestTimestampMs(b.createdAt||b.requestedAt)-requestTimestampMs(a.createdAt||a.requestedAt)
    );
  }

  async function loadRequestHistorySessions(records){
    const ids=[...new Set(records.map(record=>String(record.sessionId||"").trim()).filter(Boolean))]
      .filter(id=>!id.startsWith("billylee-test-"))
      .slice(0,60);
    const sessions=new Map();
    await Promise.all(ids.map(async id=>{
      try{
        const snap=await db.collection("performanceSessions").doc(id).get();
        if(snap.exists)sessions.set(id,{id,...(snap.data()||{})});
      }catch(_){}
    }));
    return sessions;
  }

  function sessionAnalyticsLabel(id,records,sessions){
    const session=sessions.get(id)||{};
    const name=String(session.name||session.sessionName||session.eventName||session.venue||"").trim();
    if(name)return name;
    if(String(id).startsWith("billylee-test-"))return "Website Test Session";
    const first=records.slice().sort((a,b)=>requestTimestampMs(a.createdAt)-requestTimestampMs(b.createdAt))[0];
    return first?"Session · "+requestDateLabel(first,false):"Session";
  }


  function personalFavouriteSongs(){
    const ids=new Set(favouriteSongIds());
    return songs.filter(song=>ids.has(String(song.id))).slice().sort((a,b)=>
      String(a.title||"").localeCompare(String(b.title||""),undefined,{sensitivity:"base"})
    );
  }

  function personalFavouritesAnalyticsCard(){
    const favourites=personalFavouriteSongs();
    return '<section class="personal-favourites-card">'+
      '<div class="request-history-section-title"><span>♥</span><strong>MY FAVOURITES</strong></div>'+
      (favourites.length
        ? '<div class="personal-favourite-list">'+favourites.map(song=>
            '<div><span><strong>'+escapeHTML(song.title||"Untitled")+'</strong><small>'+escapeHTML(ArtistNames.display(song.artist||""))+'</small></span><button type="button" data-toggle-favourite="'+escapeHTML(song.id)+'" class="is-favourite" aria-label="Remove '+escapeHTML(song.title||"song")+' from favourites">♥</button></div>'
          ).join("")+'</div>'
        : '<p class="personal-favourites-empty">Mark songs with ♥ in the SONG LIST tab and they will appear here.</p>')+
    '</section>';
  }

  async function toggleFavouriteSong(songId){
    const id=String(songId||"");
    if(!id)return;
    const ids=new Set(favouriteSongIds());
    if(ids.has(id))ids.delete(id);else ids.add(id);
    saveFavouriteSongIds([...ids]);
    renderSongResults();
    renderRequestHistoryAnalytics(currentHistoryRecords,currentHistorySessions);
    const profile=requestProfile();
    if(profile.email){
      try{await syncRecoveryProfile(profile);}catch(error){console.info("Favourite sync unavailable:",error?.code||error);}
    }
  }

  function renderRequestHistoryAnalytics(records,sessions){
    const overview=$("requestHistoryOverview");
    const history=$("requestHistoryHistory");
    const favourites=$("requestHistoryFavourites");
    const sessionsPanel=$("requestHistorySessions");
    if(!overview||!history||!favourites||!sessionsPanel)return;

    if(!records.length){
      const empty='<div class="request-history-empty"><strong>No saved request history yet.</strong><span>Requests made from this device will build your stats here.</span></div>';
      overview.innerHTML=empty;
      history.innerHTML=empty;
      favourites.innerHTML=personalFavouritesAnalyticsCard()+empty;
      sessionsPanel.innerHTML=empty;
      return;
    }

    const played=records.filter(record=>analyticsStatusClass(record.status)==="played").length;
    const cancelled=records.filter(record=>analyticsStatusClass(record.status)==="cancelled").length;
    const rejected=records.filter(record=>analyticsStatusClass(record.status)==="rejected").length;
    const uniqueSongs=new Set(records.map(record=>normaliseSongIdentity(record.songTitle||record.title)).filter(Boolean)).size;
    const uniqueSessions=new Set(records.map(record=>String(record.sessionId||"")).filter(Boolean)).size;
    const songCounts=countBy(records,record=>record.songTitle||record.title||"Untitled");
    const artistCounts=countBy(records,record=>ArtistNames.display(record.songArtist||record.artist||""));
    const latest=records[0];
    const earliest=records[records.length-1];

    overview.innerHTML=
      '<div class="request-history-stat-grid">'+
        '<article><span>TOTAL REQUESTS</span><strong>'+records.length+'</strong></article>'+
        '<article><span>PLAYED</span><strong>'+played+'</strong></article>'+
        '<article><span>UNIQUE SONGS</span><strong>'+uniqueSongs+'</strong></article>'+
        '<article><span>SESSIONS</span><strong>'+uniqueSessions+'</strong></article>'+
      '</div>'+
      '<div class="request-history-highlight-grid">'+
        '<article><span>MOST REQUESTED SONG</span><strong>'+escapeHTML(songCounts[0]?.[0]||"—")+'</strong><small>'+
          (songCounts[0]?(songCounts[0][1]+' request'+(songCounts[0][1]===1?'':'s')):'No requests yet')+
        '</small></article>'+
        '<article><span>MOST REQUESTED ARTIST</span><strong>'+escapeHTML(artistCounts[0]?.[0]||"—")+'</strong><small>'+
          (artistCounts[0]?(artistCounts[0][1]+' request'+(artistCounts[0][1]===1?'':'s')):'No requests yet')+
        '</small></article>'+
      '</div>'+
      '<div class="request-history-summary">'+
        '<div><span>First request</span><strong>'+escapeHTML(requestDateLabel(earliest))+'</strong></div>'+
        '<div><span>Latest request</span><strong>'+escapeHTML(requestDateLabel(latest))+'</strong></div>'+
        '<div><span>Cancelled</span><strong>'+cancelled+'</strong></div>'+
        '<div><span>Rejected / left</span><strong>'+rejected+'</strong></div>'+
      '</div>';

    history.innerHTML=
      '<div class="request-history-list">'+
      records.map(record=>{
        const statusClass=analyticsStatusClass(record.status);
        const note=String(record.note||record.comment||"").trim();
        return '<article class="request-history-row">'+
          '<div class="request-history-row-main">'+
            '<strong>'+escapeHTML(record.songTitle||record.title||"Untitled")+'</strong>'+
            '<span>'+escapeHTML(ArtistNames.display(record.songArtist||record.artist||""))+'</span>'+
            '<small>'+escapeHTML(requestDateLabel(record))+'</small>'+
            (note?'<em>“'+escapeHTML(note)+'”</em>':'')+
          '</div>'+
          '<span class="request-history-status status-'+statusClass+'">'+escapeHTML(statusLabel(record.status))+'</span>'+
        '</article>';
      }).join("")+
      '</div>';

    favourites.innerHTML=
      personalFavouritesAnalyticsCard()+
      '<div class="request-history-favourites-grid">'+
        '<section>'+
          '<div class="request-history-section-title"><span>♫</span><strong>TOP SONGS</strong></div>'+
          '<div class="request-ranking-list">'+
            songCounts.slice(0,12).map(([name,count],index)=>
              '<div><b>'+(index+1)+'</b><span>'+escapeHTML(name)+'</span><strong>'+count+'×</strong></div>'
            ).join("")+
          '</div>'+
        '</section>'+
        '<section>'+
          '<div class="request-history-section-title"><span>♬</span><strong>TOP ARTISTS</strong></div>'+
          '<div class="request-ranking-list">'+
            artistCounts.slice(0,10).map(([name,count],index)=>
              '<div><b>'+(index+1)+'</b><span>'+escapeHTML(name)+'</span><strong>'+count+'×</strong></div>'
            ).join("")+
          '</div>'+
        '</section>'+
      '</div>'+
      '<div class="request-history-fun-stat"><span>REPEAT FAVOURITES</span><strong>'+
        songCounts.filter(([,count])=>count>1).length+
      '</strong><small>songs you have requested more than once</small></div>';

    const bySession=new Map();
    records.forEach(record=>{
      const id=String(record.sessionId||"unknown");
      if(!bySession.has(id))bySession.set(id,[]);
      bySession.get(id).push(record);
    });

    const sessionRows=[...bySession.entries()].sort((a,b)=>{
      const aMs=Math.max(...a[1].map(record=>requestTimestampMs(record.createdAt)||0));
      const bMs=Math.max(...b[1].map(record=>requestTimestampMs(record.createdAt)||0));
      return bMs-aMs;
    });

    sessionsPanel.innerHTML=
      '<div class="request-session-history">'+
      sessionRows.map(([id,list])=>{
        const playedCount=list.filter(record=>analyticsStatusClass(record.status)==="played").length;
        const top=countBy(list,record=>record.songTitle||record.title||"")[0];
        const newest=list.slice().sort((a,b)=>requestTimestampMs(b.createdAt)-requestTimestampMs(a.createdAt))[0];
        return '<article>'+
          '<div><strong>'+escapeHTML(sessionAnalyticsLabel(id,list,sessions))+'</strong><span>'+escapeHTML(requestDateLabel(newest,false))+'</span></div>'+
          '<div class="request-session-numbers"><span><b>'+list.length+'</b> requests</span><span><b>'+playedCount+'</b> played</span></div>'+
          (top?'<small>Most requested here: '+escapeHTML(top[0])+(top[1]>1?' · '+top[1]+'×':'')+'</small>':'')+
        '</article>';
      }).join("")+
      '</div>';
  }

  function switchRequestHistoryTab(tab){
    const target=["overview","history","favourites","sessions"].includes(tab)?tab:"overview";
    document.querySelectorAll("[data-request-history-tab]").forEach(button=>{
      const active=button.dataset.requestHistoryTab===target;
      button.classList.toggle("active",active);
      button.setAttribute("aria-selected",String(active));
    });
    document.querySelectorAll("[data-request-history-panel]").forEach(panel=>{
      panel.hidden=panel.dataset.requestHistoryPanel!==target;
    });
    if(target==="favourites"){
      renderRequestHistoryAnalytics(currentHistoryRecords,currentHistorySessions);
    }
  }

  async function openRequestHistory(){
    const loading=$("requestHistoryLoading");
    if(!loading)return;
    loading.hidden=false;
    loading.textContent="Loading your request history…";
    document.querySelectorAll("[data-request-history-panel]").forEach(panel=>{
      panel.hidden=true;
      panel.innerHTML="";
    });

    try{
      if(!songs.length)await loadPublicSongs();
      const records=await loadRequestHistoryRecords();
      const sessions=await loadRequestHistorySessions(records);
      currentHistoryRecords=records;
      currentHistorySessions=sessions;
      renderRequestHistoryAnalytics(records,sessions);
      loading.hidden=true;
      switchRequestHistoryTab("overview");
    }catch(error){
      console.error("Could not load request history:",error);
      loading.hidden=false;
      loading.textContent="Could not load your request history right now.";
    }
  }

  async function cancelMyRequest(requestId){
    if(!requestId||!trackedRequestIds().includes(requestId))return;
    const confirmed=await showRequestActionConfirm({
      title:"CANCEL REQUEST?",
      message:"Cancel this song request? The host will see that you cancelled it.",
      confirmLabel:"CANCEL REQUEST",
      cancelLabel:"KEEP REQUEST",
      danger:true
    });
    if(!confirmed)return;

    try{
      const requestRef=db.collection("publicSongRequests").doc(requestId);
      await requestRef.set({
        status:"cancelled",
        reason:"Cancelled by requester",
        cancelledAt:firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt:firebase.firestore.FieldValue.serverTimestamp()
      },{merge:true});


    }catch(error){
      console.error("Could not cancel request:",error);
      alert("Could not cancel this request. Please try again.");
    }
  }

  async function editMyRequestNote(requestId){
    if(!requestId||!trackedRequestIds().includes(requestId))return;
    const dialog=$("requestNoteDialog");
    const input=$("requestNoteDialogInput");
    const status=$("requestNoteDialogStatus");
    try{
      const snap=await db.collection("publicSongRequests").doc(requestId).get();
      if(!snap.exists)return;
      const current=snap.data()||{};
      editingRequestNoteId=requestId;
      if(input)input.value=String(current.note||current.comment||"");
      if(status)status.textContent="";
      if($("requestNoteDialogSong"))$("requestNoteDialogSong").textContent=`${current.songTitle||"Song"}${current.songArtist||current.artist?` · ${ArtistNames.display(current.songArtist||current.artist||"")}`:""}`;
      if(dialog&&!dialog.open)dialog.showModal();
      setTimeout(()=>input?.focus(),25);
    }catch(error){
      console.error(error);
      alert("Could not open the note editor. Please try again.");
    }
  }

  async function saveMyRequestNote(){
    if(!editingRequestNoteId||!trackedRequestIds().includes(editingRequestNoteId))return;
    const button=$("requestNoteDialogSaveBtn");
    const status=$("requestNoteDialogStatus");
    const note=String($("requestNoteDialogInput")?.value||"").trim().slice(0,240);
    if(button)button.disabled=true;
    if(status)status.textContent="Saving…";
    try{
      await db.collection("publicSongRequests").doc(editingRequestNoteId).set({
        note,
        comment:note,
        updatedAt:firebase.firestore.FieldValue.serverTimestamp()
      },{merge:true});
      if(status)status.textContent="Note saved.";
      setTimeout(()=>{
        if($("requestNoteDialog")?.open)$("requestNoteDialog").close();
        editingRequestNoteId="";
      },220);
    }catch(error){
      console.error(error);
      if(status)status.textContent="Could not save the note. Please try again.";
    }finally{
      if(button)button.disabled=false;
    }
  }

  function closeMyRequestNoteEditor(){
    editingRequestNoteId="";
    if($("requestNoteDialog")?.open)$("requestNoteDialog").close();
  }

  function selectRequestSong(songId){
    const song=songs.find(item=>item.id===songId);
    if(!song)return;
    if(songSessionState(song)!=="available")return;
    if(!requestProfile().name){
      switchRequestTab("profile");
      $("requestProfileStatus").textContent="Enter your name before requesting a song.";
      return;
    }
    selectedRequestSongId=songId;
    showRequestConfirmation(song);
  }

  async function sendSelectedRequest(){
    if(requestSubmitting || !window.LKRequestGate?.canSubmit())return;
    const profile=requestProfile();
    const name=profile.name;
    const song=songs.find(item=>item.id===selectedRequestSongId);
    const currentRequestSessionId=requestSessionId();
    if(!name||!song||!currentRequestSessionId)return;

    if(songSessionState(song)!=="available"){
      switchRequestTab("songs");
      $("requestNotice").textContent="That song is already requested, playing, or has already been played in this session.";
      selectedRequestSongId="";
      renderSongResults();
      return;
    }

    const button=$("sendRequestBtn");
    requestSubmitting=true;
    if(button){button.disabled=true;button.textContent="SENDING…";}

    try{
      const note=String($("requestNote")?.value||"").trim();
      const requesterEmailHash=profile.email?await requestEmailHash(profile.email):"";
      // Recheck the existing public session document immediately before sending.
      // No additional live listeners or polling; this also catches stale confirmation screens.
      if(activeSessionId===currentRequestSessionId){
        const snapshot=await db.collection("karaokeControl").doc("currentSession").get({source:"server"});
        const latest=snapshot.data()||{};
        if(latest.active!==true||(latest.sessionId||latest.activeSessionId)!==currentRequestSessionId)throw Error("The session has changed. Please choose a song again.");
        if(latest.requestBlockedSessionId===currentRequestSessionId&&Array.isArray(latest.requestBlockedSongIds)&&latest.requestBlockedSongIds.includes(song.id)){
          controlData={...controlData,requestBlockedSessionId:latest.requestBlockedSessionId,requestBlockedSongIds:latest.requestBlockedSongIds};
          selectedRequestSongId="";switchRequestTab("songs");renderSongResults();
          $("requestNotice").textContent="That song has already been played or is currently playing.";return;
        }
      }
      if(songSessionState(song)!=="available")throw Error("That song is no longer available in this session.");
      const ref=await db.collection("publicSongRequests").add({
        listId:publicSetlist?.id||"venue-main-public-song-list",
        publicSetlistId:publicSetlist?.id||"",
        publicSetlistName:publicSetlist?.name||"",
        sessionId:currentRequestSessionId,
        isTestSession:liveRequestTestMode(),
        requestTestMode:liveRequestTestMode(),
        status:"active",
        singerName:name,
        name,
        requesterCountry:profile.country,
        requesterAgeRange:profile.ageRange,
        requesterGender:profile.gender,
        requesterDeviceId:requestDeviceId(),
        requesterEmailHash,
        requesterFavouriteSongIds:favouriteSongIds(),
        note,
        comment:note,
        source:"live-karaoke-website",
        songId:song.id,
        songTitle:song.title||"",
        artist:song.artist||"",
        songArtist:song.artist||"",
        year:song.year||"",
        createdAt:firebase.firestore.FieldValue.serverTimestamp()
      });

      const ids=trackedRequestIds();
      ids.push(ref.id);
      saveTrackedRequestIds(ids);
      selectedRequestSongId="";
      $("requestConfirmPanel").hidden=true;
      document.querySelectorAll("[data-request-panel]").forEach(panel=>panel.hidden=true);
      $("requestSuccess").hidden=false;
      setRequestMobileToolbar("success");
      showQuickRatingIfEligible();
      $("requestSuccessText").textContent=`${song.title||"Your song"} has been sent to the host. Check Requests to see whether it has been accepted.`;
      // The request is already committed. A later status-refresh failure must
      // not undo the success screen or make the customer resend the song.
      try{await renderMyRequests();}
      catch(error){console.warn("Request sent, but status refresh failed:",error);}
    }catch(error){
      console.error("Song request was not sent:",error);
      // Tab switching overwrites the notice, so return first and THEN show
      // the actual failure. Do not silently return to a green REQUEST SONG.
      switchRequestTab("songs");
      const notice=$("requestNotice");
      if(notice){
        const code=String(error?.code||"").toLowerCase();
        notice.textContent=error?.message==="Requests are closed."
          ?"Request not sent: requests are closed."
          :(code==="permission-denied"||code==="firestore/permission-denied")
            ?"Request not sent: the venue or session is not authorised for website requests. Please tell the host."
            :"Request not sent. Check your connection and try again.";
        notice.setAttribute("role","alert");
      }
    }finally{
      requestSubmitting=false;
      if(button){button.disabled=!window.LKRequestGate?.canSubmit();button.textContent="SEND REQUEST";}
    }
  }

  function beginEditRequesterName(){
    switchRequestTab("profile");
    $("singerName")?.focus();
  }

  function saveRequesterName(){
    continueToSongs();
  }

  // Gig snapshots already include these fields. Fetch a venue only when it
  // can supply missing public information; never use this cache for writes.
  const venueReadFlights=new Map(),venueReadCache=new Map();
  async function publicVenueDetails(e){
    if(!e.venueId||(e.venue&&e.address&&(e.venueLocality||e.locality)&&(e.venueWebsite||e.website)&&(e.venueMapUrl||e.mapUrl)))return {};
    const id=String(e.venueId),cached=venueReadCache.get(id);
    if(cached&&Date.now()-cached.at<300000)return cached.value;
    if(venueReadFlights.has(id))return venueReadFlights.get(id);
    const work=(async()=>{
      const snap=await db.collection('venues').doc(id).get();
      const value=snap.exists?snap.data()||{}:{};
      venueReadCache.set(id,{at:Date.now(),value});return value;
    })();
    venueReadFlights.set(id,work);
    try{return await work;}finally{if(venueReadFlights.get(id)===work)venueReadFlights.delete(id);}
  }
  async function showEventDetails(eventData, options={}){
    const e=eventData||{};
    let venueDoc={};
    if(e.venueId){
      try{
        venueDoc=await publicVenueDetails(e);
      }catch(error){console.warn("Could not load venue details",error);}
    }
    const venueName=e.venue||venueDoc.name||e.name||"Live Gig";
    const type=e.type||e.sessionType||"";
    const address=e.address||venueDoc.address||"";
    const locality=e.venueLocality||e.locality||venueDoc.locality||"";
    const website=e.venueWebsite||e.website||venueDoc.website||"";
    const mapUrl=e.venueMapUrl||e.mapUrl||venueDoc.mapUrl||"";
    const d=dateFromEvent(e);
    const dateText=d?d.toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric"}):"";
    const timeText=(e.startTime||e.scheduledStartAt)?formatTime(e):"";
    const safeUrl=value=>{
      const raw=String(value||"").trim();
      if(!raw)return "";
      return /^https?:\/\//i.test(raw)?raw:`https://${raw}`;
    };
    const rows=[];
    if(address) rows.push(`<div><dt>ADDRESS</dt><dd>${escapeHTML(address)}</dd></div>`);
    if(locality) rows.push(`<div><dt>LOCALITY</dt><dd>${escapeHTML(locality)}</dd></div>`);
    if(dateText) rows.push(`<div><dt>DATE</dt><dd>${escapeHTML(dateText)}</dd></div>`);
    if(timeText) rows.push(`<div><dt>START TIME</dt><dd>${escapeHTML(timeText)}</dd></div>`);
    const notes=String(e.notes||"").trim();
    if(notes) rows.push(`<div><dt>GIG NOTES</dt><dd>${escapeHTML(notes)}</dd></div>`);
    const links=[];
    if(website){ const href=safeUrl(website); links.push(`<a class="event-detail-action event-detail-action-yellow" href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer">WEBSITE ↗</a>`); }
    if(mapUrl){ const href=safeUrl(mapUrl); links.push(`<a class="event-detail-action event-detail-action-yellow" href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer">LOCATION ↗</a>`); }
    const back=options.fromAllGigs?`<button type="button" class="event-back-all" id="eventBackAllBtn" aria-label="Back to all gigs"><span aria-hidden="true">←</span> BACK TO ALL GIGS</button>`:"";
    const typeBadge=type?`<span class="event-detail-type type-${escapeHTML(typeClass(type))}" style="${typePillStyle(type)}">${escapeHTML(type)}</span>`:"";
    $("eventDialogBody").innerHTML=`${back}<div class="event-detail-heading"><span class="eyebrow">GIG DETAILS</span><h2>${escapeHTML(venueName)}</h2>${typeBadge}</div><dl class="event-detail-list">${rows.join("")}</dl>${links.length?`<div class="event-detail-actions">${links.join("")}</div>`:""}`;
    $("eventDialog").showModal();
  }

  async function showEvent(id, options={}){
    const e=latestEvents.find(x=>x.id===id);
    if(e) return showEventDetails(e, options);
    if(controlData.active===true && activeSessionId) return showCurrentEvent(options);
  }

  async function showCurrentEvent(options={}){
    const eventId=String(controlData.eventId || controlData.upcomingEventId || controlData.linkedEventId || activeSession?.eventId || activeSession?.upcomingEventId || activeSession?.linkedEventId || "").trim();
    const fromList=eventId?latestEvents.find(x=>x.id===eventId):latestEvents.find(x=>x.linkedSessionId===activeSessionId);
    if(fromList) return showEventDetails(fromList, options);
    const snapshot=controlData.eventSnapshot||activeSession?.eventSnapshot||{};
    const merged={
      ...snapshot,
      venueId: snapshot.venueId || controlData.venueId || activeSession?.venueId || "",
      venue: snapshot.venue || controlData.venue || activeSession?.venue || "",
      address: snapshot.address || controlData.address || activeSession?.address || "",
      venueLocality: snapshot.venueLocality || snapshot.locality || controlData.venueLocality || controlData.locality || activeSession?.venueLocality || activeSession?.locality || "",
      venueWebsite: snapshot.venueWebsite || snapshot.website || controlData.venueWebsite || controlData.website || activeSession?.venueWebsite || activeSession?.website || "",
      venueMapUrl: snapshot.venueMapUrl || snapshot.mapUrl || controlData.venueMapUrl || controlData.mapUrl || activeSession?.venueMapUrl || activeSession?.mapUrl || "",
      date: snapshot.date || controlData.date || activeSession?.date || "",
      startTime: snapshot.startTime || controlData.startTime || activeSession?.startTime || "",
      scheduledStartAt: snapshot.scheduledStartAt || controlData.scheduledStartAt || activeSession?.scheduledStartAt || null,
      notes: snapshot.notes || controlData.notes || activeSession?.notes || "",
      type: snapshot.type || snapshot.sessionType || controlData.sessionType || controlData.type || activeSession?.sessionType || activeSession?.type || ""
    };
    return showEventDetails(merged, options);
  }
  function showAllGigs(){
    const upcoming=latestEvents.filter(eventIsUpcoming).sort(eventSort);
    $("allGigsList").innerHTML=upcoming.length?upcoming.map(allGigsTableRow).join(""):`<div class="empty-box">No upcoming gigs published.</div>`;
    $("allGigsDialog").showModal();
  }

  let enquirySubmitting=false;
  async function submitBookingEnquiry(event){
    if(enquirySubmitting){event.preventDefault();return;}
    event.preventDefault();
    const form=$("bookingForm");
    const status=$("bookingStatus");
    const button=$("bookingSubmitBtn");
    if(!form.reportValidity()) return;
    const name=$("enquiryName").value.trim();
    const email=$("enquiryEmail").value.trim();
    const phone=$("enquiryPhone").value.trim();
    const eventType=$("enquiryEventType").value.trim();
    const preferredDate=$("enquiryDate").value;
    const venueOrLocality=$("enquiryVenue").value.trim();
    const company=$("enquiryCompany").value.trim();
    const guestsRaw=$("enquiryGuests").value;
    const message=$("enquiryMessage").value.trim();
    enquirySubmitting=true;
    button.disabled=true;
    status.className="booking-status";
    status.textContent="Sending enquiry…";
    try{
      await LKBooking.submit(db, {
        status:"pending",
        source:"Live Karaoke Website",
        sourceKey:"live-karaoke",
        type:"Live Karaoke",
        performerType:"Live Karaoke",
        name,
        email,
        phone,
        eventType,
        preferredDate:preferredDate||"",
        venueOrLocality,
        company,
        estimatedGuests:guestsRaw?Number(guestsRaw):null,
        message,
        pageUrl:"https://livekaraoke.eu/",
        createdAt:firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt:firebase.firestore.FieldValue.serverTimestamp()
      });
      form.reset();
      status.className="booking-status success";
      status.textContent="";
      form.hidden=true;
      $("bookingSuccessMessage").textContent=`Thanks ${name}! Your enquiry has been sent successfully.`;
      $("bookingSuccess").hidden=false;
    }catch(error){
      console.error("Could not send booking enquiry",error);
      status.className="booking-status error";
      status.textContent="Could not send the enquiry. Please try again.";
    }finally{
      enquirySubmitting=false;
      button.disabled=false;
    }
  }


  const youtubeVideos=(Array.isArray(window.BILLY_LEE_YOUTUBE_VIDEOS)?window.BILLY_LEE_YOUTUBE_VIDEOS:[])
    .map((video,index)=>{
      const raw=String(video?.url||video?.id||"").trim();
      let id="";
      if(/^[A-Za-z0-9_-]{11}$/.test(raw)) id=raw;
      else {
        try{
          const u=new URL(raw);
          if(u.hostname.includes("youtu.be")) id=u.pathname.split("/").filter(Boolean)[0]||"";
          else if(u.pathname.startsWith("/shorts/")) id=u.pathname.split("/")[2]||"";
          else if(u.pathname.startsWith("/embed/")) id=u.pathname.split("/")[2]||"";
          else id=u.searchParams.get("v")||"";
        }catch{}
      }
      if(!/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
      return {
        id,
        title:String(video?.title||`Video ${index+1}`),
        duration:String(video?.duration||""),
        thumbnail:`https://i.ytimg.com/vi/${id}/hqdefault.jpg`
      };
    }).filter(Boolean);

  let currentVideoIndex=0;
  let videoPaused=false;

  function videoCardHTML(video,index,all=false){
    return `<button class="video-card${all?" all-video-card":""}" type="button" data-video-index="${index}" aria-label="Play ${escapeHTML(video.title)}">
      <div class="thumb youtube-thumb" style="background-image:linear-gradient(#00101733,#00101733),url('${video.thumbnail}')"><span>▶</span></div>
      <div><b>${escapeHTML(video.title)}</b>${video.duration?`<small>${escapeHTML(video.duration)}</small>`:""}</div>
    </button>`;
  }

  function renderVideos(){
    const preview=$("videoPreviewGrid");
    const all=$("allVideosGrid");
    if(preview){
      preview.innerHTML=youtubeVideos.length
        ? youtubeVideos.slice(0,3).map((v,i)=>videoCardHTML(v,i)).join("")
        : `<div class="video-empty">Videos coming soon.</div>`;
    }
    if(all){
      all.innerHTML=youtubeVideos.length
        ? youtubeVideos.map((v,i)=>videoCardHTML(v,i,true)).join("")
        : `<div class="video-empty">Videos coming soon.</div>`;
    }
    const more=$("viewMoreVideosBtn");
    if(more) more.hidden=youtubeVideos.length<=3;
  }

  function sendVideoCommand(func){
    const frame=$("youtubePlayerFrame");
    try{
      frame?.contentWindow?.postMessage(JSON.stringify({event:"command",func,args:[]}),"*");
    }catch{}
  }

  function openVideo(index){
    const video=youtubeVideos[Number(index)];
    if(!video)return;
    currentVideoIndex=Number(index);
    videoPaused=false;
    $("videoPlayerTitle").textContent=video.title;
    const frame=$("youtubePlayerFrame");
    frame.src=`https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&playsinline=1&rel=0&modestbranding=1&enablejsapi=1`;
    $("videoPlayPauseBtn").textContent="❚❚";
    $("videoPlayPauseBtn").setAttribute("aria-label","Pause video");
    if($("allVideosDialog")?.open) $("allVideosDialog").close();
    if(!$("videoPlayerDialog").open) $("videoPlayerDialog").showModal();
  }

  function closeVideoPlayer(){
    const frame=$("youtubePlayerFrame");
    if(frame) frame.src="";
  }


  const galleryPhotos=[
    {src:"assets/photos/gallery-billy-01.jpg",alt:"Billy Lee performing live on stage"},
    {src:"assets/photos/gallery-billy-02.jpg",alt:"Billy Lee singing live"},
    {src:"assets/photos/gallery-billy-03.jpg",alt:"Billy Lee live performance"}
  ];
  let currentPhotoIndex=0;
  function renderAllPhotos(){
    const grid=$("allPhotosGrid");
    if(!grid)return;
    grid.innerHTML=galleryPhotos.map((photo,index)=>`<button class="all-photo-thumb" type="button" data-photo-index="${index}" aria-label="Open photo ${index+1}"><img src="${photo.src}" alt="${photo.alt}"></button>`).join("");
  }
  function openPhoto(index){
    currentPhotoIndex=(Number(index)+galleryPhotos.length)%galleryPhotos.length;
    const photo=galleryPhotos[currentPhotoIndex];
    $("lightboxPhoto").src=photo.src;
    $("lightboxPhoto").alt=photo.alt;
    $("lightboxCaption").textContent=`${currentPhotoIndex+1} / ${galleryPhotos.length}`;
    if($("allPhotosDialog")?.open)$("allPhotosDialog").close();
    if(!$("photoLightboxDialog").open)$("photoLightboxDialog").showModal();
  }
  function stepPhoto(delta){openPhoto(currentPhotoIndex+delta);}

  document.addEventListener("click",e=>{
    const eventBtn=e.target.closest("[data-event-id]");
    if(eventBtn){
      const fromAll=eventBtn.dataset.fromAllGigs==="1";
      if($("allGigsDialog")?.open) $("allGigsDialog").close();
      showEvent(eventBtn.dataset.eventId,{fromAllGigs:fromAll});
    }
    const currentEventBtn=e.target.closest("[data-current-event]");
    if(currentEventBtn) showCurrentEvent();
    const backAll=e.target.closest("#eventBackAllBtn");
    if(backAll){
      if($("eventDialog")?.open) $("eventDialog").close();
      showAllGigs();
    }
    const video=e.target.closest("[data-video-index]"); if(video)openVideo(Number(video.dataset.videoIndex));
    const photo=e.target.closest("[data-photo-index]"); if(photo)openPhoto(Number(photo.dataset.photoIndex));
    const song=e.target.closest("[data-song-id]"); if(song)selectRequestSong(song.dataset.songId);
    const tab=e.target.closest("[data-request-tab]"); if(tab)switchRequestTab(tab.dataset.requestTab);
    const historyTab=e.target.closest("[data-request-history-tab]"); if(historyTab)switchRequestHistoryTab(historyTab.dataset.requestHistoryTab);
    const category=e.target.closest("[data-song-category]"); if(category)setSongCategory(category.dataset.songCategory);
    const alphaJump=e.target.closest("[data-alpha-jump]");
    if(alphaJump){
      const letter=alphaJump.dataset.alphaJump;
      if(requestCategory===ARTIST_BROWSE_CATEGORY && alphaJump.dataset.alphaTarget==="songResults"){
        jumpToArtistAlphabet(letter);
      }else{
        jumpToAlphabet(alphaJump.dataset.alphaTarget,alphaJump.dataset.alphaAttribute||"data-alpha",letter);
      }
    }
    const favourite=e.target.closest("[data-toggle-favourite]"); if(favourite)void toggleFavouriteSong(favourite.dataset.toggleFavourite);
    const rating=e.target.closest("[data-review-rating]"); if(rating)setReviewRating(Number(rating.dataset.reviewRating||0));
    const cancelRequest=e.target.closest("[data-cancel-request]"); if(cancelRequest)void cancelMyRequest(cancelRequest.dataset.cancelRequest);
    const editRequestNote=e.target.closest("[data-edit-request-note]"); if(editRequestNote)void editMyRequestNote(editRequestNote.dataset.editRequestNote);
    const close=e.target.closest("[data-close]");
    if(close){
      const dialogId=close.dataset.close;
      $(dialogId)?.close();
      if(dialogId==="videoPlayerDialog") closeVideoPlayer();
      if(dialogId==="requestNoteDialog") editingRequestNoteId="";
    }
  });
  // Capture the popup height once, before any text field opens the keyboard.
  // Keyboard resize events must never reduce the dialog's outer dimensions.
  let capturedRequestWidth=window.innerWidth;
  function captureRequestOpenHeight(){
    const height=Math.round(window.innerHeight);
    if(height>0)document.documentElement.style.setProperty("--request-open-height",height+"px");
  }
  captureRequestOpenHeight();
  window.addEventListener("resize",()=>{
    // Recalculate for a real orientation change, not soft-keyboard resizes.
    if(Math.abs(window.innerWidth-capturedRequestWidth)<48)return;
    capturedRequestWidth=window.innerWidth;
    captureRequestOpenHeight();
  },{passive:true});

  // Keep the focused field within the visible area above the keyboard while
  // scrolling only its panel. The popup/frame itself remains full-height.
  function keepRequestFieldAboveKeyboard(){
    if(!$("requestDialog")?.open)return;
    const field=document.activeElement;
    if(!field||!field.matches("input:not([type=hidden]),textarea"))return;
    const panel=field.closest(".request-tab-panel,.request-name-gate");
    if(!panel)return;
    let visibleBottom=window.innerHeight;
    try{
      const viewport=window.parent?.visualViewport;
      if(viewport&&viewport.height>0)visibleBottom=Math.min(visibleBottom,viewport.offsetTop+viewport.height);
    }catch(_){}
    const rect=field.getBoundingClientRect();
    if(rect.bottom>visibleBottom-24)panel.scrollTop+=rect.bottom-(visibleBottom-44);
  }
  window.visualViewport?.addEventListener("resize",keepRequestFieldAboveKeyboard,{passive:true});
  try{
    if(window.parent!==window)window.parent.visualViewport?.addEventListener("resize",keepRequestFieldAboveKeyboard,{passive:true});
  }catch(_){}

  $("songSearch").addEventListener("input",renderSongResults);
  $("requestFavouriteOnlyBtn").addEventListener("click",()=>{
    showFavouriteSongsOnly=!showFavouriteSongsOnly;
    if(showFavouriteSongsOnly)showNewSongsOnly=false;
    if(showFavouriteSongsOnly&&requestCategory!=="all"){
      requestCategory="all";
      renderRequestCategoryCards();
    }
    renderSongResults();
    $("songResults").scrollTop=0;
    if(requestCategory==="all")$("requestNotice").textContent=showFavouriteSongsOnly
      ?"Your saved favourite songs."
      :"Scroll through the songs or search above.";
  });
  $("requestNewOnlyBtn")?.addEventListener("click",()=>{
    showNewSongsOnly=!showNewSongsOnly;
    if(showNewSongsOnly){
      showFavouriteSongsOnly=false;
      requestCategory="all";
      renderRequestCategoryCards();
      if($("clearSongCategoryBtn"))$("clearSongCategoryBtn").hidden=true;
      $("songSearch").value="";
    }
    renderSongResults();
    $("songResults").scrollTop=0;
  });
  for(const id of ["requestProfilePanel","requestMyRequestsPanel"]){
    $(id).addEventListener("scroll",updateRequestScrollIndicator,{passive:true});
  }
  $("requestProfileMore").addEventListener("toggle",scheduleRequestScrollIndicator);
  document.addEventListener("public-request-queue-rendered",scheduleRequestScrollIndicator);
  window.addEventListener("resize",scheduleRequestScrollIndicator,{passive:true});
  $("requestStartContinueBtn").addEventListener("click",continueFromRequestName);
  $("requestStartName").addEventListener("keydown",e=>{if(e.key==="Enter")continueFromRequestName();});
  $("requestNoteDialogSaveBtn").addEventListener("click",saveMyRequestNote);
  $("requestNoteDialogCancelBtn").addEventListener("click",closeMyRequestNoteEditor);
  $("requestActionConfirmOkBtn").addEventListener("click",()=>finishRequestActionConfirm(true));
  $("requestActionConfirmCancelBtn").addEventListener("click",()=>finishRequestActionConfirm(false));
  $("requestActionConfirmDialog").addEventListener("cancel",event=>{event.preventDefault();finishRequestActionConfirm(false);});
  $("requestActionConfirmDialog").addEventListener("close",()=>{if(requestActionConfirmResolve)finishRequestActionConfirm(false);});
  $("requestNoteDialogInput").addEventListener("keydown",e=>{if((e.ctrlKey||e.metaKey)&&e.key==="Enter")saveMyRequestNote();});
  $("submitRequestReviewBtn").addEventListener("click",()=>void saveRequestReview());
  document.querySelectorAll("[data-quick-review-rating]").forEach(button=>{
    button.addEventListener("click",()=>void submitQuickRating(button.dataset.quickReviewRating));
  });
  $("quickFullReviewBtn").addEventListener("click",()=>{
    populateProfileForm({includeReview:true});
    switchRequestTab("review");
  });
  editableProfileFields.forEach(id=>{
    const field=$(id);
    if(!field)return;
    if(field.tagName==="SELECT"){
      field.addEventListener("change",()=>{
        saveProfileFieldsLocally();
        syncCompletedProfileFields();
      });
    }else{
      field.addEventListener("input",()=>saveProfileFieldsLocally());
      field.addEventListener("blur",()=>{
        saveProfileFieldsLocally({validateEmail:true});
        syncCompletedProfileFields();
      });
    }
  });
  $("singerName").addEventListener("keydown",e=>{if(e.key==="Enter")continueToSongs();});
  $("editRequesterNameBtn").addEventListener("click",beginEditRequesterName);
  $("forgetRequestProfileBtn").addEventListener("click",forgetRequestProfile);
  $("clearReviewRatingBtn").addEventListener("click",()=>setReviewRating(""));
  $("clearSongCategoryBtn").addEventListener("click",()=>setSongCategory("all"));
  $("backToSongListBtn").addEventListener("click",()=>switchRequestTab("songs"));
  $("sendRequestBtn").addEventListener("click",sendSelectedRequest);
  $("requestAnotherBtn").addEventListener("click",showRequestBrowser);
  $("viewMyRequestsBtn").addEventListener("click",()=>switchRequestTab("requests"));
  $("viewAllGigsBtn").addEventListener("click",showAllGigs);
  $("requestSongBtn").addEventListener("click",openRequestDialog);
  $("openBookingDialogBtn").addEventListener("click",()=>{
    $("bookingStatus").className="booking-status";
    $("bookingStatus").textContent="";
    $("bookingForm").hidden=false;
    $("bookingSuccess").hidden=true;
    $("bookingDialog").showModal();
  });
  $("bookingForm").addEventListener("submit",submitBookingEnquiry);
  $("aboutReadMoreBtn").addEventListener("click",()=>$("aboutDialog").showModal());
  $("viewMoreVideosBtn").addEventListener("click",()=>{renderVideos();$("allVideosDialog").showModal();});
  $("videoPlayPauseBtn").addEventListener("click",()=>{
    videoPaused=!videoPaused;
    sendVideoCommand(videoPaused?"pauseVideo":"playVideo");
    $("videoPlayPauseBtn").textContent=videoPaused?"▶":"❚❚";
    $("videoPlayPauseBtn").setAttribute("aria-label",videoPaused?"Play video":"Pause video");
  });
  $("videoPlayerDialog").addEventListener("close",closeVideoPlayer);
  $("viewMorePhotosBtn").addEventListener("click",()=>{renderAllPhotos();$("allPhotosDialog").showModal();});
  $("photoPrevBtn").addEventListener("click",()=>stepPhoto(-1));
  $("photoNextBtn").addEventListener("click",()=>stepPhoto(1));
  document.addEventListener("keydown",e=>{if(!$("photoLightboxDialog")?.open)return;if(e.key==="ArrowLeft")stepPhoto(-1);if(e.key==="ArrowRight")stepPhoto(1);});
  renderVideos();
  renderAllPhotos();
  populateProfileForm();
  syncRequesterUi();
  $("shareBtn").addEventListener("click",async()=>{try{if(navigator.share)await navigator.share({title:document.title,url:location.href});else{await navigator.clipboard.writeText(location.href);alert("Link copied.");}}catch{}});

  window.addEventListener("pagehide",()=>{try{sessionRequestsUnsub?.();}catch{}});
  if(!DIRECT_REVIEW_MODE){
    listenLiveState(); renderRequestCategoryCards(); renderRequestInfo(); renderLive();
  }
  window.addEventListener("DOMContentLoaded",openRequestDialog,{once:true});
})();
