/* Copyright © 2026 LiveSuite. All rights reserved.
 * Shared navigation, theme manifest, mode routing, accessible Song Inbox popup.
 * Popup DOM never navigates or scrolls the lyric page.
 */
(() => {
  'use strict';
  const root=new URL('../',document.currentScript.src);
  const url=path=>new URL(path,root).href;
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const $=id=>document.getElementById(id);
  const params=new URLSearchParams(location.search);
  function toast(message){let el=$('ls26Toast');if(!el){el=document.createElement('div');el.id='ls26Toast';el.className='ls26-toast';el.setAttribute('role','status');document.body.append(el);}el.textContent=message;el.hidden=false;clearTimeout(el.timer);el.timer=setTimeout(()=>el.hidden=true,5000);}
  const currentId=params.get('id')||params.get('firebaseId');
  if(location.pathname.endsWith('/lyricview.html')&&currentId) sessionStorage.setItem('ls26:lastSong',location.href);
  window.LS26={url,escape,toast,themes:{blue:{label:'Blue',logo:url('assets/livesuite-logo-clean.png')}},openInbox:()=>openInbox()};
  if(!document.querySelector('script[data-ls26-settings]')){
    const settingsScript=document.createElement('script');
    settingsScript.dataset.ls26Settings='1';
    settingsScript.src=url('shared/app-settings.js?v=20261127-compact-nav-v13');
    document.head.append(settingsScript);
  }
  // Call synchronously from the initiating tap, before playback's async work.
  const fullscreenElement=()=>document.fullscreenElement||document.webkitFullscreenElement;
  async function enterFullscreen(){
    if(fullscreenElement())return;
    const element=document.documentElement;
    const request=element.requestFullscreen||element.webkitRequestFullscreen;
    if(!request){toast('Fullscreen is not supported in this browser.');return;}
    try{await request.call(element);}catch(error){toast('Fullscreen could not start. Try the fullscreen button.');}
  }
  window.LS26.enterFullscreen=enterFullscreen;
  function mountFullscreen(){
    const button=$('ls26Fullscreen');
    if(!button)return;

    const framed=window.self!==window.top;
    const exitPath='M3 8h5V3M16 3v5h5M21 16h-5v5M8 21v-5H3';

    function renderFramed(){
      button.disabled=false;
      button.setAttribute('aria-label','Exit fullscreen session');
      button.title='Exit fullscreen session';
      button.setAttribute('aria-pressed','true');
      button.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${exitPath}"/></svg>`;
    }

    if(framed){
      renderFramed();
      button.onclick=()=>{
        try{
          window.parent.postMessage({type:'ls26-session-exit',href:location.href},location.origin);
        }catch(_){}
      };
      return;
    }

    const supported=!!(document.documentElement.requestFullscreen||document.documentElement.webkitRequestFullscreen);
    button.disabled=false;
    button.setAttribute('aria-label','Open current page in fullscreen session');
    button.title='Open current page in fullscreen session';
    button.setAttribute('aria-pressed','false');
    button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5"/></svg>';
    button.onclick=()=>{
      const wrapper=url('session.html')+'?src='+encodeURIComponent(location.href);
      location.href=wrapper;
    };
  }
  function mount(){
    if(!document.querySelector('link[data-ls26-dialog-style]')){
      const dialogStyle=document.createElement('link');
      dialogStyle.rel='stylesheet';
      dialogStyle.dataset.ls26DialogStyle='1';
      dialogStyle.href=url('shared/dialogs.css?v=20260924-followup');
      document.head.append(dialogStyle);
    }
    if(document.body.dataset.ls26Mounted)return;document.body.dataset.ls26Mounted='true';
    // Cloudflare serves clean URLs without .html, often with a trailing slash.
    // Match both the clean routes and their .html equivalents from this one shared nav.
    const pagePath=location.pathname.replace(/\/+$/,'').replace(/\.html$/i,'');
    const isLyric=pagePath.endsWith('/host/lyricview');
    const isLibrary=pagePath.endsWith('/library')||pagePath.endsWith('/host/lyricsviewer');
    const tab=pagePath.endsWith('/host/setlist-editor')?'Setlists':isLibrary?'Library':isLyric?'LyricView':pagePath.endsWith('/requests')?'Requests':'';
    const nav=document.createElement('nav');nav.className='ls26-nav';nav.setAttribute('aria-label','LiveSuite navigation');
    nav.innerHTML=`<a class="ls26-brand ls26-brand-icon" href="${url('library.html')}" aria-label="LiveSuite Library"><svg viewBox="0 20 480 600" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><defs><clipPath id="ls26HeaderIconClip"><rect x="0" y="20" width="480" height="600"/></clipPath></defs><image clip-path="url(#ls26HeaderIconClip)" href="${url('assets/livesuite-logo-transparent.png')}" width="2048" height="683"/></svg></a>${[['Library','library.html','♫'],['LyricView','host/lyricview.html','▣'],['Setlists','host/setlist-editor.html','☷'],['Requests','requests.html','♟']].map(([label,path,icon])=>`<a ${label==='LyricView'?'id="ls26LyricLink"':''} ${label===tab?'aria-current="page"':''} class="${label===tab?'active':''} ${['Library','LyricView'].includes(label)?'ls26-primary-nav':''}" href="${url(path)}"><span class="ls26-nav-icon" aria-hidden="true">${icon}</span>${label}</a>`).join('')}<a class="ls26-admin-nav" href="${url('admin-new/admin.html')}" aria-label="Admin dashboard"><span class="ls26-nav-icon" aria-hidden="true">⚙</span></a><button id="ls26Fullscreen" type="button" aria-label="Enter fullscreen" aria-pressed="false" title="Enter fullscreen"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5"/></svg></button><button id="ls26More" type="button" aria-label="Host menu" aria-expanded="false" aria-controls="ls26HostMenu">▾</button><button id="ls26NavCollapse" type="button" aria-label="Collapse navigation" aria-expanded="true"><span class="ls26-collapsed-label"></span><span class="ls26-collapse-icon" aria-hidden="true">⌃</span></button>`;

    nav.classList.add('ls26-compact-nav');
    nav.querySelector('.ls26-collapsed-label').textContent=tab||'LiveSuite';
    const collapse=nav.querySelector('#ls26NavCollapse');
    const navPreference='ls26:navCollapsed:v1';
    function setCollapsed(collapsed,remember=false){
      nav.classList.toggle('is-nav-collapsed',collapsed);
      collapse.setAttribute('aria-expanded',String(!collapsed));
      collapse.setAttribute('aria-label',collapsed?'Expand navigation':'Collapse navigation');
      collapse.title=collapsed?'Expand navigation':'Collapse navigation';
      collapse.querySelector('.ls26-collapse-icon').textContent=collapsed?'⌄':'⌃';
      if(remember)try{localStorage.setItem(navPreference,collapsed?'1':'0');}catch(_){}
    }
    let collapsed=false;
    try{collapsed=localStorage.getItem(navPreference)==='1';}catch(_){}
    setCollapsed(collapsed);
    collapse.onclick=()=>{closeMenu();closeShortcuts();setCollapsed(!nav.classList.contains('is-nav-collapsed'),true);};
    let stack=$('ls26StickyHeader');
    if(!stack){stack=document.createElement('div');stack.id='ls26StickyHeader';document.body.prepend(stack);}
    stack.append(nav);const status=$('topStatusContainer');if(status)stack.append(status);
    new ResizeObserver(()=>document.documentElement.style.setProperty('--ls-header-h',stack.getBoundingClientRect().height+'px')).observe(stack);
    const menu=document.createElement('div');menu.id='ls26HostMenu';menu.hidden=true;menu.innerHTML='<button id="ls26HostModeOpen" type="button">Host Mode · Admin dashboard</button><button id="ls26InboxOpen" type="button">▣ Inbox</button><button id="ls26UpdatesOpen" type="button">✎ App Updates</button><button id="ls26ReminderOpen" type="button">☑ Add Reminder</button><button id="ls26SettingsOpen" type="button">⚙ App Settings</button>';document.body.append(menu);for(const [label,path] of [['Setlists','host/setlist-editor.html'],['Signup Kiosk','requests.html']].reverse()){const item=document.createElement('button');item.type='button';item.textContent=label;item.onclick=()=>{closeMenu();location.href=url(path);};menu.prepend(item);}

    // Keep the existing Signup Kiosk shortcut, swap its position with
    // Setlists, and turn the latter into a two-destination dropdown.
    const setlistsLink=[...nav.querySelectorAll('a[href]')].find(link=>link.href===url('host/setlist-editor.html'));
    const kioskLink=[...nav.querySelectorAll('a[href]')].find(link=>link.href===url('requests.html'));
    const shortcuts=document.createElement('div');shortcuts.id='ls26ShortcutMenu';shortcuts.hidden=true;shortcuts.setAttribute('aria-label','Setlists and Signup Kiosk');
    let shortcutToggle=null;
    if(setlistsLink&&kioskLink){
      kioskLink.setAttribute('aria-label','Signup Kiosk');kioskLink.title='Signup Kiosk';
      setlistsLink.before(kioskLink);
      shortcutToggle=document.createElement('button');shortcutToggle.type='button';shortcutToggle.id='ls26ShortcutToggle';shortcutToggle.className=setlistsLink.className;
      shortcutToggle.setAttribute('aria-label','Setlists and Signup Kiosk');shortcutToggle.title='Setlists / Signup Kiosk';shortcutToggle.setAttribute('aria-expanded','false');shortcutToggle.setAttribute('aria-controls',shortcuts.id);
      if(setlistsLink.hasAttribute('aria-current'))shortcutToggle.setAttribute('aria-current','page');
      shortcutToggle.innerHTML=setlistsLink.innerHTML;setlistsLink.replaceWith(shortcutToggle);
      const shortStyle=document.createElement('style');shortStyle.textContent=`
        #ls26ShortcutMenu{position:fixed;z-index:6000;width:min(210px,calc(100vw - 16px));box-sizing:border-box;padding:5px;background:var(--ls-panel,#071e2b);border:1px solid var(--ls-border,#315769);border-radius:8px;box-shadow:0 8px 24px #0007}
        #ls26ShortcutMenu[hidden]{display:none!important}
        #ls26ShortcutMenu a{display:flex;align-items:center;gap:9px;min-height:44px;padding:8px 10px;box-sizing:border-box;color:var(--ls-text,#e3f0f7);text-decoration:none;font-size:14px;font-weight:650;border-radius:5px}
        #ls26ShortcutMenu a+a{border-top:1px solid var(--ls-border,#315769)}
        #ls26ShortcutMenu a:hover,#ls26ShortcutMenu a:focus-visible{background:var(--ls-soft,#103545);color:var(--ls-accent,#55d4ec)}
        #ls26ShortcutMenu svg{width:20px;height:20px;flex:none}
        #ls26ShortcutToggle[aria-expanded="true"]{border-color:var(--ls-accent,#55d4ec)!important;color:var(--ls-accent,#55d4ec)!important}
        @media(max-width:640px){html body #ls26StickyHeader>.ls26-nav.ls26-compact-nav.ls26-priority-nav>#ls26ShortcutToggle,html body #ls26StickyHeader>.ls26-nav.ls26-compact-nav.ls26-priority-nav.is-nav-collapsed>#ls26ShortcutToggle{display:none!important}}
      `;document.head.append(shortStyle);
      for(const [label,source] of [['Setlists',setlistsLink],['Signup Kiosk',kioskLink]]){
        const link=document.createElement('a');link.href=source.href;
        const glyph=source.querySelector('svg,.ls26-nav-icon');if(glyph)link.append(glyph.cloneNode(true));
        const name=document.createElement('span');name.textContent=label;link.append(name);
        link.addEventListener('click',()=>closeShortcuts());shortcuts.append(link);
      }
      document.body.append(shortcuts);
      shortcutToggle.onclick=()=>{
        if(!shortcuts.hidden){closeShortcuts();return;}
        closeMenu();shortcuts.hidden=false;shortcutToggle.setAttribute('aria-expanded','true');
        const rect=shortcutToggle.getBoundingClientRect();shortcuts.style.top=(rect.bottom+5)+'px';
        shortcuts.style.left=Math.max(8,Math.min(rect.right-shortcuts.offsetWidth,window.innerWidth-shortcuts.offsetWidth-8))+'px';
        shortcuts.querySelector('a').focus({preventScroll:true});
      };
    }
    function closeShortcuts(){shortcuts.hidden=true;shortcutToggle?.setAttribute('aria-expanded','false');}
    function closeMenu(){menu.hidden=true;$('ls26More').setAttribute('aria-expanded','false');}
    $('ls26More').onclick=()=>{closeShortcuts();menu.hidden=!menu.hidden;$('ls26More').setAttribute('aria-expanded',String(!menu.hidden));const rect=nav.getBoundingClientRect();menu.style.top=(rect.bottom+4)+'px';if(!menu.hidden)menu.querySelector('button').focus();};
    $('ls26HostModeOpen').onclick=()=>{closeMenu();location.href=url('admin-new/admin.html');};
    $('ls26InboxOpen').onclick=()=>{closeMenu();openInbox();};
    $('ls26UpdatesOpen').onclick=()=>{closeMenu();window.LS26.openAppUpdates();};
    $('ls26ReminderOpen').onclick=()=>{closeMenu();window.LS26.openReminder();};
    $('ls26SettingsOpen').onclick=()=>{closeMenu();location.href=url('admin-new/app-settings.html');};
    document.addEventListener('click',e=>{if(!menu.contains(e.target)&&!$('ls26More').contains(e.target))closeMenu();if(!shortcuts.contains(e.target)&&!shortcutToggle?.contains(e.target))closeShortcuts();});
    document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if(!shortcuts.hidden){closeShortcuts();shortcutToggle?.focus();}else if(!menu.hidden){closeMenu();$('ls26More').focus();}});
    window.addEventListener('resize',()=>{closeMenu();closeShortcuts();});
    const notesScript=document.createElement('script');notesScript.src=url('shared/app-updates.js?v=20260930-release-preview-v2');document.head.append(notesScript);
    window.LS26.openAppUpdates=()=>toast('App Updates is loading. Please try again.');
    window.LS26.openReminder=()=>toast('Reminders is loading. Please try again.');
    const reminderStyle=document.createElement('link');reminderStyle.rel='stylesheet';reminderStyle.href=url('shared/tools.css?v=20260925-tools');document.head.append(reminderStyle);
    const reminderScript=document.createElement('script');reminderScript.src=url('shared/reminders.js?v=20261203-sidebar-count-v2');document.head.append(reminderScript);
    const creator=document.querySelector('.creator-topbar');if(creator)stack.append(creator);
    mountFullscreen();
    $('ls26LyricLink').onclick=e=>{e.preventDefault();const items=window.LK?.sessionTools?.getRunOrder?.()||[];const song=items.find(i=>i.status==='playing');const target=song?.songId?url('host/lyricview.html?id='+encodeURIComponent(song.songId)+(song.requestId?'&requestId='+encodeURIComponent(song.requestId):'')):sessionStorage.getItem('ls26:lastSong');if(target)location.href=target;else toast('Choose a song in Library first.');};


    if(location.pathname.includes('/admin-new/'))document.body.classList.add('ls26-admin');
    const footerVersion=()=>{
      const value=String(window.LS26Settings?.get?.().appVersion||"3.1.55").trim();
      return /^\d\.\d\.\d{2}$/.test(value)?value:"3.1.55";
    };
    const foot=document.createElement('footer');foot.className='ls26-footer';foot.innerHTML=`<div class="ls26-brand ls26-footer-brand" role="img" aria-label="LiveSuite"><img src="${url('assets/livesuite-logo-clean.png')}" alt="" width="2048" height="683"></div><span id="ls26VersionLabel" class="ls26-version-label" aria-label="LiveSuite version">v${footerVersion()}</span>`;document.body.append(foot);
    const syncFooterVersion=()=>{const label=$('ls26VersionLabel');if(label)label.textContent='v'+footerVersion();};
    window.addEventListener('ls26:settings-applied',syncFooterVersion);
    if(location.pathname.endsWith('/lyricscreator.html')){LS26Data.invalidate('lyrics');const title=params.get('inboxTitle'),artist=params.get('inboxArtist');if(title&&!params.get('firebaseId')){$('songTitleInput').value=title;$('artistInput').value=ArtistNames.display(artist);}}
    if(location.pathname.endsWith('/setlist-editor.html'))LS26Data.invalidate('lyricsSetlists');
  }
  function openInbox(){
    let dialog=$('ls26InboxDialog');
    if(!dialog){dialog=document.createElement('dialog');dialog.id='ls26InboxDialog';dialog.className='ls26-dialog';dialog.setAttribute('aria-labelledby','ls26InboxTitle');dialog.innerHTML=`<form id="ls26CaptureForm"><h2 id="ls26InboxTitle">Song Inbox</h2><p class="ls26-muted">A song to learn for another night.</p><label>Song title<input name="title" required maxlength="180" autocomplete="off"></label><label>Artist <small>(optional)</small><input name="artist" maxlength="140"></label><label>Requested by <small>(optional)</small><input name="requester" maxlength="140"></label><p id="ls26CaptureStatus" role="status"></p><div class="ls26-dialog-actions"><button class="primary" type="submit">Save to Inbox</button><button type="button" id="ls26CaptureClose">Close</button><a class="ls26-button" href="${url('song-inbox.html')}">Manage Song Inbox</a></div></form>`;document.body.append(dialog);$('ls26CaptureClose').onclick=()=>dialog.close();$('ls26CaptureForm').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('[type=submit]');button.disabled=true;try{const input=Object.fromEntries(new FormData(form));await window.LS26Inbox.capture(input);form.reset();$('ls26CaptureStatus').textContent='Saved to Song Inbox';form.elements.title.focus();}catch(err){$('ls26CaptureStatus').textContent=err.message;}finally{button.disabled=false;}};}
    dialog.showModal();dialog.querySelector('input').focus();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount);else mount();
})();
