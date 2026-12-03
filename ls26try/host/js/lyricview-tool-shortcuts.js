/* Mirrors the existing LyricView Tools visibility controls. No extra state or DB writes. */
(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const links=[
    {quick:'quickShowKaraokeTools',original:'ls26ShowKaraoke',key:'ls26:showKaraokeTools',off:'false',on:'true',event:'ls26:karaoke-tools-visibility'},
    {quick:'quickShowChordFollowControls',original:'lvMetroShowChordFollowControls',key:'ls26.lyricview.chordFollow.controlsVisible',off:'0',on:'1',event:'ls26:chord-follow-controls-visibility'}
  ];
  for(const item of links){
    const quick=$(item.quick);if(!quick)continue;
    const sync=()=>{
      const original=$(item.original);
      if(original){quick.checked=original.checked;return;}
      try{quick.checked=localStorage.getItem(item.key)!==item.off;}catch(_){quick.checked=true;}
    };
    sync();
    window.addEventListener(item.event,event=>{
      if(typeof event.detail?.visible==='boolean')quick.checked=event.detail.visible;
      else sync();
    });
    quick.addEventListener('change',()=>{
      const original=$(item.original);
      if(original){
        if(original.checked!==quick.checked)original.click();
        quick.checked=original.checked;
        return;
      }
      // The drawer can finish mounting after the shortcut; keep its existing
      // preference and visibility event consistent until that happens.
      try{localStorage.setItem(item.key,quick.checked?item.on:item.off);}catch(_){}
      if(item.quick==='quickShowKaraokeTools'&&$('performanceQuickInfo'))$('performanceQuickInfo').hidden=!quick.checked;
      window.dispatchEvent(new CustomEvent(item.event,{detail:{visible:quick.checked,source:'quick-tool-shortcut'}}));
    });
    document.addEventListener('DOMContentLoaded',sync,{once:true});
    window.addEventListener('pageshow',sync);
    window.addEventListener('ls26:song-ready',sync);
  }
})();
