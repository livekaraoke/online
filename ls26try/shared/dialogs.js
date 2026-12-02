/* Copyright © 2026 LiveSuite. All rights reserved.
 * Promise-based app dialogs. Cancellation always resolves without approving an
 * action. Also adds a persistent close control to existing custom modals.
 * This module has no database access.
 */
(() => {
  'use strict';
  let sequence=0;
  function ask(kind,message,initial='',options={}){
    return new Promise(resolve=>{
      const d=document.createElement('dialog');d.className='ls26-dialog';if(options.compact)d.classList.add('ls26-confirm-dialog');
      const title=document.createElement('h2');title.id='ls26DialogTitle'+(++sequence);title.textContent=options.title||(kind==='confirm'?'Confirm action':kind==='prompt'?'Enter details':'LiveSuite');d.setAttribute('aria-labelledby',title.id);
      const text=document.createElement('p');text.textContent=String(message??'');text.className='ls26-dialog-message';
      const form=document.createElement('form');form.method='dialog';form.append(title,text);
      let input;if(kind==='prompt'){input=document.createElement('input');input.value=String(initial??'');input.setAttribute('aria-label',String(message));form.append(input);}
      const actions=document.createElement('div');actions.className='ls26-dialog-actions';
      const ok=document.createElement('button');ok.type='submit';ok.className='primary';ok.textContent=options.confirmText||(kind==='confirm'?'Confirm':kind==='prompt'?'Save':'OK');actions.append(ok);
      let result=['prompt','choice'].includes(kind)?null:false;
      if(kind==='choice'){
        actions.replaceChildren();
        for(const choice of options.choices||[]){const button=document.createElement('button');button.type='button';button.textContent=choice.label;button.dataset.choice=choice.value;button.onclick=()=>{result=choice.value;d.close();};actions.append(button);}
      }
      if(kind!=='alert'){const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancel';cancel.onclick=()=>d.close();actions.append(cancel);}
      form.append(actions);d.append(form);document.body.append(d);enhance(d);
      form.onsubmit=e=>{e.preventDefault();result=kind==='prompt'?input.value:kind==='choice'?null:true;d.close();};
      d.addEventListener('close',()=>{d.remove();resolve(result);},{once:true});d.showModal();(input||ok).focus({preventScroll:true});
    });
  }
  function fadeClose(dialog){
    if(dialog.dataset.closing)return;dialog.dataset.closing='true';dialog.classList.add('ls26-fading-out');
    setTimeout(()=>{dialog.close();dialog.classList.remove('ls26-fading-out');delete dialog.dataset.closing;},matchMedia('(prefers-reduced-motion: reduce)').matches?0:160);
  }
  window.LS26Dialogs={fadeClose,alert:message=>ask('alert',message),choose:(message,options)=>ask('choice',message,'',options),confirm:(message,options)=>ask('confirm',message,'',options),prompt:(message,initial)=>ask('prompt',message,initial)};
  const overlays='dialog,.confirm-modal,.suite-modal,.admin-modal,.creator-modal,.session-modal,.events-modal,.venues-modal,.signup-modal,.custom-dialog,[role="dialog"]';
  // A popup can provide its own header X (or explicitly mark a close control
  // with data-dialog-close). Only create a fallback when none exists.
  // Footer Cancel/Close actions do not count as header close controls.
  function ownControls(modal){
    return [...modal.querySelectorAll('button,[role="button"],[data-dialog-close]')].filter(control=>
      control.closest(overlays)===modal&&!control.closest('.ls26-modal-close-bar'));
  }
  function isNativeClose(control){
    if(control.hasAttribute('data-dialog-close'))return true;
    const label=(control.textContent||'').trim();
    if(/^[×✕✖✗✘⨉⨯x]$/i.test(label))return true;
    const hint=[control.id,control.getAttribute('class'),control.getAttribute('aria-label'),control.getAttribute('title'),control.getAttribute('data-action')].filter(Boolean).join(' ');
    if(!/close|dismiss/i.test(hint))return false;
    if(!label)return true;
    const header=control.closest('header,[class*="-head"],[class*="_head"],[class*="header"],[class*="Header"]');
    return Boolean(header&&/^(close|dismiss)(?:\s.*)?$/i.test(label));
  }
  function enhance(modal){
    const panel=modal.tagName==='DIALOG'?modal:(modal.querySelector('.suite-modal-box,.admin-modal-box,.creator-modal-box,.session-modal-box,.events-modal-card,.venues-modal-card,.signup-box,.dialog-box')||modal.firstElementChild);
    if(!panel)return;
    const bars=[...panel.children].filter(child=>child.classList.contains('ls26-modal-close-bar'));
    if(ownControls(modal).some(isNativeClose)){
      bars.forEach(bar=>bar.remove());
      modal.dataset.ls26Close='native';
      return;
    }
    // Reconcile rather than relying on a one-time flag: a header can be
    // rendered asynchronously, or a popup can replace its contents.
    if(bars.length){
      bars.slice(1).forEach(bar=>bar.remove());
      modal.dataset.ls26Close='true';
      return;
    }
    modal.dataset.ls26Close='true';
    const bar=document.createElement('div');bar.className='ls26-modal-close-bar';
    const x=document.createElement('button');x.type='button';x.className='ls26-modal-x';x.textContent='×';x.setAttribute('aria-label','Close dialog');bar.append(x);panel.prepend(bar);
    x.onclick=()=>{
      if(modal.tagName==='DIALOG'){fadeClose(modal);return;}
      // Preserve existing cancellation handlers and their Promise resolution.
      const cancel=ownControls(modal).find(b=>/cancel|close/i.test(b.id+' '+b.getAttribute('class')+' '+(b.getAttribute('aria-label')||''))||/^(cancel|close|back|no)$/i.test(b.textContent.trim()));
      if(cancel){cancel.click();return;}modal.classList.add('hidden');modal.setAttribute('aria-hidden','true');
    };
  }
  function scan(root,modals){
    if(root.nodeType!==1)return;
    const owner=root.closest(overlays);if(owner)modals.add(owner);
    root.querySelectorAll(overlays).forEach(modal=>modals.add(modal));
  }
  const start=()=>{
    const initial=new Set();scan(document.body,initial);initial.forEach(enhance);
    new MutationObserver(records=>{
      const modals=new Set();
      for(const record of records){
        const owner=record.target.closest?.(overlays);if(owner)modals.add(owner);
        record.addedNodes.forEach(node=>scan(node,modals));
      }
      modals.forEach(modal=>{if(modal.isConnected)enhance(modal);});
    }).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-label','title','data-dialog-close']});
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();

/* LyricsCreator: insert a spontaneous improvisation hold at the live caret.
 * It deliberately uses the existing lyrics-song-link class so Creator and
 * LyricView render the card with the same visual language as linked songs. */
(() => {
  'use strict';
  if(!/\/lyricscreator\.html$/i.test(location.pathname))return;

  const style=document.createElement('style');
  style.id='ls26CreatorImprovLinkStyle';
  style.textContent=`
    .creator-page .section-improv-link-btn{display:inline-flex!important;align-items:center!important;justify-content:center!important;gap:5px!important;min-height:32px!important;padding:5px 9px!important;border:1px solid rgba(0,202,250,.46)!important;border-radius:7px!important;background:rgba(0,202,250,.07)!important;color:#75e5ff!important;font-size:10px!important;font-weight:900!important;line-height:1!important;white-space:nowrap!important}
    .creator-page .section-improv-link-btn:hover{border-color:#00cafa!important;background:rgba(0,202,250,.13)!important}
    .creator-page .creator-rich-editor a.lyrics-improv-link{cursor:pointer!important}
  `;
  (document.head||document.documentElement).append(style);

  let savedRange=null,savedEditor=null;
  function editorFromNode(node){
    const el=node?.nodeType===1?node:node?.parentElement;
    return el?.closest?.('.creator-rich-editor[data-html]')||null;
  }
  function rememberSelection(){
    const selection=window.getSelection?.();
    if(!selection?.rangeCount)return;
    const editor=editorFromNode(selection.anchorNode);
    if(!editor)return;
    try{savedRange=selection.getRangeAt(0).cloneRange();savedEditor=editor;}catch(_){}
  }
  document.addEventListener('selectionchange',rememberSelection);
  document.addEventListener('keyup',rememberSelection,true);
  document.addEventListener('input',event=>{if(editorFromNode(event.target))rememberSelection();},true);

  function rangeFor(editor){
    const selection=window.getSelection?.();
    if(selection?.rangeCount){
      const live=selection.getRangeAt(0);
      if(editor.contains(live.commonAncestorContainer))return live.cloneRange();
    }
    if(savedRange&&savedEditor===editor&&editor.contains(savedRange.commonAncestorContainer))return savedRange.cloneRange();
    return null;
  }
  function notifyNoCaret(){
    window.LS26Dialogs?.alert?.('Place the typing cursor in this section first, then press INSERT IMPROV HOLD.');
  }
  function insertHold(editor){
    const range=rangeFor(editor);if(!range){notifyNoCaret();return;}
    const link=document.createElement('a');
    link.className='lyrics-song-link lyrics-improv-link';
    link.href='#';
    link.dataset.improvLink='1';
    link.setAttribute('contenteditable','false');
    link.setAttribute('role','button');
    link.setAttribute('aria-label','Improvisation hold. Tap during performance to continue to the next chord.');
    link.textContent='⏸ IMPROV — TAP TO CONTINUE';
    range.deleteContents();range.insertNode(link);
    const after=document.createTextNode('\u200b');link.parentNode.insertBefore(after,link.nextSibling);
    const selection=window.getSelection?.();
    if(selection){const next=document.createRange();next.setStartAfter(after);next.collapse(true);selection.removeAllRanges();selection.addRange(next);savedRange=next.cloneRange();savedEditor=editor;}
    editor.classList.remove('is-empty');
    try{editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertHTML',data:null}));}catch(_){editor.dispatchEvent(new Event('input',{bubbles:true}));}
    editor.focus({preventScroll:true});
    window.LS26?.toast?.('Improvisation hold inserted');
  }
  function addButton(strip){
    if(!strip||strip.querySelector('.section-improv-link-btn'))return;
    const index=strip.dataset.visibilityStrip;if(index==null)return;
    const editor=document.querySelector(`.creator-rich-editor[data-html="${index}"]`);if(!editor)return;
    const button=document.createElement('button');button.type='button';button.className='section-improv-link-btn';button.innerHTML='<span aria-hidden="true">⏸</span><span>IMPROV HOLD</span>';
    button.title='Insert an improvisation hold card at the current typing cursor';
    button.setAttribute('aria-label','Insert improvisation hold at the current typing cursor');
    button.addEventListener('pointerdown',event=>event.preventDefault());
    button.addEventListener('mousedown',event=>event.preventDefault());
    button.onclick=()=>insertHold(editor);
    const copy=strip.querySelector('.section-copy-btn');if(copy)strip.insertBefore(button,copy);else strip.append(button);
  }
  function scanCreator(root=document){
    if(root?.matches?.('.section-visibility-strip[data-visibility-strip]'))addButton(root);
    root?.querySelectorAll?.('.section-visibility-strip[data-visibility-strip]').forEach(addButton);
  }
  const start=()=>{
    scanCreator(document);
    new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(node=>{if(node.nodeType===1)scanCreator(node);}))).observe(document.body,{subtree:true,childList:true});
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();

/* Oldadmin lyric viewer compatibility. Keep this page-specific bridge outside
 * the legacy monolith so modern LiveSuite IDs and tablet input can be fixed
 * without changing the preserved old viewer's data format. */
(() => {
  'use strict';
  if(!/\/ls26try\/oldadmin\/host\/lyrics\/song\.html$/i.test(location.pathname))return;
  const src='song-compat.js?v=20261016-legacy-sync-scroll-v2';
  if(document.readyState==='loading'){
    document.write(`<script src="${src}"><\/script>`);
    return;
  }
  const script=document.createElement('script');
  script.src=src;
  script.async=false;
  document.head.append(script);
})();