/* LyricView direction-sensitive strips, completion scroll boundary, return-to-top.
 * Presentation only: does not write song, session or performance data. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else factory(root);})(typeof window==='object'?window:this,function(win){
  'use strict';
  function endLimit(y,rect,height,completed){return completed||!rect||!rect.height?Infinity:Math.max(0,y+rect.top+rect.height/2-height/2);}
  function direction(y,anchor,threshold=10){return y-anchor>=threshold?1:anchor-y>=threshold?-1:0;}
  function arrowBottom(height,headerBottom,rects,buttonHeight=44){
    let bottom=12;
    for(const r of rects)if(r.bottom>0&&r.top<height&&r.width>0&&r.height>0)bottom=Math.max(bottom,height-r.top+10);
    return Math.max(12,Math.min(bottom,Math.max(12,height-headerBottom-buttonHeight-8)));
  }
  if(!win)return {endLimit,direction,arrowBottom};
  const doc=win.document,$=id=>doc.getElementById(id);
  const chromeClass='ls26-lyric-compact-chrome';
  const selector='.host-bottom-dock,.ls26-footer,#ls26PrompterRemote,#chordFollowFloatCard,#ls26StartHereCard,.host-nav-pad,#ls26PrompterFloatingArrows>.ls26-prompter-arrow-widget';
  let button,ready=false,anchor=0,lastY=0,frame=0,returning=false,clamping=false,compact=false,upward=false,layoutUntil=0,watched=new Set(),observer;
  const scrollY=()=>Math.max(0,win.scrollY||0);
  const completed=()=>{const panel=$('endCompletionPanel');return !panel||!panel.hidden;};
  function limit(){
    const end=$('endCompleteSongBtn');
    if(!ready||!end||end.hidden||completed())return Infinity;
    return endLimit(scrollY(),end.getBoundingClientRect(),win.innerHeight,false);
  }
  function clamp(){
    if(clamping)return false;
    const maximum=limit(),y=scrollY();
    if(y<=maximum+1)return false;
    clamping=true;
    win.scrollTo({top:maximum,behavior:'instant'});
    lastY=anchor=scrollY();clamping=false;
    return true;
  }
  function setCompact(value){
    if(compact===value)return;
    compact=value;doc.body.classList.toggle(chromeClass,value);
    // Ignore layout/scroll-anchor adjustments from the changing header height.
    layoutUntil=win.performance.now()+120;anchor=lastY=scrollY();
    schedule();
  }
  function visibleRect(el){
    if(el.hidden||el.closest('[hidden]'))return null;
    const style=win.getComputedStyle(el);
    if(style.display==='none'||style.visibility==='hidden'||Number(style.opacity)===0)return null;
    const r=el.getBoundingClientRect();
    return r.width>0&&r.height>0?r:null;
  }
  function positionButton(){
    if(!button||button.hidden)return;
    const middle=win.innerWidth/2,rects=[];
    for(const el of doc.querySelectorAll(selector)){
      if(!watched.has(el)&&observer){watched.add(el);observer.observe(el);}
      const r=visibleRect(el);
      if(!r)continue;
      // The remote and main bottom dock should always be cleared. Other
      // movable controls only matter if they occupy the centre button lane.
      const main=el.matches('.host-bottom-dock,.ls26-footer,#ls26PrompterRemote');
      if((main||r.left<middle+30&&r.right>middle-30)&&r.top>=0)rects.push(r);
    }
    const header=$('ls26StickyHeader')||$('hostStickyStack');
    const headerBottom=header?Math.max(0,header.getBoundingClientRect().bottom):0;
    button.style.bottom=arrowBottom(win.innerHeight,headerBottom,rects,button.offsetHeight||44)+'px';
  }
  function paint(){
    frame=0;clamp();
    if(!button)return;
    button.hidden=!ready||returning||!upward||scrollY()<45;
    positionButton();
  }
  function schedule(){if(!frame)frame=win.requestAnimationFrame(paint);}
  function handleScroll(){
    if(clamp()){schedule();return;}
    const y=scrollY();
    if(returning){
      if(y<=2){returning=false;upward=false;setCompact(false);}
      anchor=lastY=y;schedule();return;
    }
    // Lead-in owns the scroll position. Compact on genuine forward travel,
    // but ignore reverse movement caused by sticky-header reflow until it ends.
    if(win.LS26LyricLeadInActive?.()){
      if(y>10&&y>anchor+10)setCompact(true);
      upward=false;anchor=lastY=y;schedule();return;
    }
    if(win.performance.now()<layoutUntil){anchor=lastY=y;schedule();return;}
    if(y<=2){upward=false;setCompact(false);anchor=lastY=y;schedule();return;}
    const d=direction(y,anchor);
    if(d){
      upward=d<0;anchor=y;setCompact(d>0);
    }
    lastY=y;schedule();
  }
  function cancelReturn(){if(!returning)return;returning=false;anchor=lastY=scrollY();schedule();}
  function start(){
    button=$('lyricBackToTop');
    if(!button||!$('hostLyricsStage'))return;
    anchor=lastY=scrollY();
    ready=!!doc.querySelector('#lyricsContent .host-section');
    if(win.ResizeObserver)observer=new win.ResizeObserver(schedule);
    if(observer){
      for(const el of [$('hostLyricsStage'),$('ls26StickyHeader'),$('hostStickyStack'),$('endCompleteSongBtn')].filter(Boolean))observer.observe(el);
    }
    button.addEventListener('click',()=>{
      if(returning)return;
      returning=true;upward=false;button.hidden=true;
      win.dispatchEvent(new CustomEvent('ls26:back-to-top'));
      setCompact(false);
      win.scrollTo({top:0,behavior:win.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
      if(scrollY()<=2){returning=false;anchor=lastY=0;}
      schedule();
    });
    win.addEventListener('scroll',handleScroll,{passive:true});
    win.addEventListener('resize',schedule,{passive:true});
    win.visualViewport?.addEventListener('resize',schedule,{passive:true});
    win.addEventListener('ls26:song-ready',()=>{ready=true;anchor=lastY=scrollY();if(lastY<=2){upward=false;setCompact(false);}schedule();});
    // Playback does not change strip size; only actual scroll direction does.
    win.addEventListener('ls26:completion-state',schedule);
    win.addEventListener('ls26:karaoke-tools-visibility',schedule);
    win.addEventListener('ls26:prompter-remote-visibility',schedule);
    win.addEventListener('ls26:chord-follow-controls-visibility',schedule);
    win.addEventListener('pointermove',()=>{if(!button.hidden)schedule();},{passive:true});
    for(const type of ['wheel','touchstart'])win.addEventListener(type,cancelReturn,{passive:true});
    win.addEventListener('scrollend',()=>{if(returning){returning=false;anchor=lastY=scrollY();schedule();}});
    if(win.MutationObserver)new win.MutationObserver(records=>{
      if(!button.hidden&&records.some(r=>r.type==='childList'||r.target!==button&&r.target.matches?.(selector)))schedule();
    }).observe(doc.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','style','class']});
    schedule();
  }
  if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',start,{once:true});else start();
  return {endLimit,direction,arrowBottom};
});
