/* Independent, device-local Library display preferences. */
(function(root,factory){if(typeof module==="object"&&module.exports)module.exports=factory();else root.LS26LibraryColumns=factory(root);})(typeof window==="object"?window:this,function(win){
 const columns=[
  ["recency","Venue rotation","--lib-recency"],["plays","Play count","--lib-plays"],["key","Key","--lib-key"],["userBpm","User BPM","--lib-ubpm"],["originalBpm","Original BPM","--lib-bpm"],["capo","Capo","--lib-capo"],["decade","Decade","--lib-decade"],["energy","Energy","--lib-energy"],["genre","Genre","--lib-genre"]
 ];
 function initial(old={},history={},legacyRecency=true,saved={}){
  const wasVisible=old.recency!==false&&legacyRecency!==false;
  return {recency:wasVisible&&history.mode!=="count",plays:wasVisible&&history.mode==="count",key:old.key!==false,userBpm:old.userBpm!==false,originalBpm:old.originalBpm!==false,capo:old.capo!==false,decade:false,energy:false,genre:false,setlists:true,...saved};
 }
 function tracks(view){return ["var(--lib-star)","minmax(var(--lib-title-min),1fr)",...columns.filter(([key])=>view[key]===true).map(c=>"var("+c[2]+")"),"var(--lib-actions)"];}
 function minWidth(view){const active=columns.filter(([key])=>view[key]===true);return "calc(var(--lib-star) + var(--lib-title-min) + var(--lib-actions) + "+active.map(c=>"var("+c[2]+") + ").join("")+"var(--lib-column-gap) * "+(active.length+2)+" + 26px)";}
 if(!win)return {columns,initial,tracks,minWidth};
 const doc=win.document,$=id=>doc.getElementById(id),key="ls26:libraryColumns:v2";
 const read=(k,fallback)=>{try{return JSON.parse(win.localStorage.getItem(k)||"null")??fallback;}catch(_){return fallback;}};
 let view=initial(read("ls26:libraryViewColumnsV1",{}),read("ls26:libraryPlayCount:v1",{}),read("ls26:libraryRecencyVisible",true),read(key,{})),onChange=()=>{};
 function visible(k){return view[k]===true;}
 function paint(){
  const body=doc.body;body.classList.add("library-columns-v2");
  body.classList.remove("library-recency-hidden");for(let i=3;i<=7;i++)body.classList.remove("library-hide-column-"+i);
  for(const [k] of columns)body.classList.toggle("library-column-off-"+k,!visible(k));
  body.classList.toggle("library-tags-hidden",!visible("setlists"));
  body.classList.toggle("library-no-metadata",!columns.some(([k])=>visible(k)));
  body.style.setProperty("--lib-column-tracks",tracks(view).join(" "));
  body.style.setProperty("--lib-column-min-width",minWidth(view));
  for(const n of doc.querySelectorAll("[data-library-column-toggle]"))n.checked=visible(n.dataset.libraryColumnToggle);
  $("libraryRecencyToggle")?.classList.toggle("view-customized",columns.some(([k])=>!visible(k))||!visible("setlists"));
 }
 function update(){
  try{win.localStorage.setItem(key,JSON.stringify(view));}catch(_){}
  paint();win.LS26PlayCount?.syncVisibility?.();onChange();
 }
 function controls(container,includeHeading){
  if(!container)return;
  if(includeHeading){const head=doc.createElement("strong");head.textContent="VISIBLE COLUMNS";container.append(head);}
  for(const [k,label] of [...columns,["setlists","Setlist tags"]]){
   const l=doc.createElement("label"),n=doc.createElement("input"),t=doc.createElement("span");
   n.type="checkbox";n.dataset.libraryColumnToggle=k;n.checked=visible(k);t.textContent=label;
   n.addEventListener("change",()=>{view[k]=n.checked;update();});l.append(n,t);container.append(l);
  }
  const reset=doc.createElement("button");reset.type="button";reset.textContent="Show all columns";reset.addEventListener("click",()=>{for(const [k] of columns)view[k]=true;update();});container.append(reset);
 }
 function init(callback){onChange=callback;controls($("libraryColumnPreferences"),false);controls($("libraryViewMenu"),true);paint();}
 return {init,paint,visible};
});
