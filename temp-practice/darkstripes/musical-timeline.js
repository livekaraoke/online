/* Musical timeline for the persistent fullscreen prompter.
 * All scrolling and manual rebasing are local; no Firestore transport here. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.LS26PrompterTimeline=factory();})(typeof window==='object'?window:globalThis,function(){
 'use strict';
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 function fallbackBeats(meter,bars=2){return clamp(Number(bars)||2,1,4)*(Number(meter?.beatsPerBar)||4)*4/(Number(meter?.beatUnit)||4);}
 function build(sections,timing,options={}){
   const meter=timing?.meter||options.meter||{beatsPerBar:4,beatUnit:4},fallback=fallbackBeats(meter,options.bars),events=options.mode==='estimated'?[]:(timing?.events||[]);
   const points=[];let beat=0,timed=0,estimated=0;
   for(const section of sections){
     const rows=section.rows||[],byLine=new Map();
     for(const event of events){if(event.sourceAnchor?.sectionIndex!==section.index)continue;const line=event.sourceAnchor.lineIndex;const group=byLine.get(line)||[];group.push(event);byLine.set(line,group);}
     const lyricRows=rows.filter(r=>r.kind==='lyric'),lyricIndices=lyricRows.map(r=>r.sourceLineIndex);
     // A standalone chord row immediately before lyrics belongs to the next
     // lyric line. Chord-only tails retain their own musical duration.
     const units=new Map();
     for(const row of lyricRows)units.set(row.sourceLineIndex,{row,events:[]});
     for(const [line,group] of byLine){
       const target=lyricIndices.find(i=>i>=line)??line;
       const unit=units.get(target)||{row:rows.find(r=>r.sourceLineIndex===target),events:[]};
       unit.events.push(...group);units.set(target,unit);
     }
     if(!lyricRows.length&&!units.size){for(const row of rows.filter(r=>r.kind==='chord'))units.set(row.sourceLineIndex,{row,events:[]});}
     for(const [line,unit] of [...units].sort((a,b)=>a[0]-b[0])){
       const known=unit.events.filter(e=>Number.isFinite(e.durationBeats)&&e.durationBeats>0),sum=known.reduce((n,e)=>n+e.durationBeats,0);
       const complete=known.length>0&&known.length===unit.events.length;
       const duration=complete?sum:Math.max(fallback,sum+(unit.events.length-known.length)*0.5);
       if(complete)timed++;else estimated++;
       if(section.visible!==false&&unit.row?.kind==='lyric')points.push({key:section.index+':'+line,beat,duration});
       beat+=duration;
     }
   }
   return {points,totalBeats:beat,timed,estimated};
 }
 function position(points,beat){if(!points.length)return 0;if(beat<=points[0].beat)return points[0].y;for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i];if(beat<=b.beat){const f=clamp((beat-a.beat)/Math.max(.001,b.beat-a.beat),0,1);return a.y+(b.y-a.y)*f;}}return points.at(-1).y;}
 function beatAt(points,y,current=0){if(!points.length)return 0;let best={distance:Infinity,beat:current};const consider=(b,p)=>{const distance=Math.abs(p-y);if(distance<best.distance-0.01||Math.abs(distance-best.distance)<.01&&Math.abs(b-current)<Math.abs(best.beat-current))best={distance,beat:b};};for(let i=0;i<points.length;i++){const a=points[i];consider(a.beat,a.y);if(i){const p=points[i-1];if(a.y>p.y){const f=clamp((y-p.y)/(a.y-p.y),0,1);consider(p.beat+f*(a.beat-p.beat),p.y+f*(a.y-p.y));}else if(Math.abs(y-a.y)<.5)consider(clamp(current,p.beat,a.beat),a.y);}}return best.beat;}
 return Object.freeze({build,fallbackBeats,position,beatAt});
});