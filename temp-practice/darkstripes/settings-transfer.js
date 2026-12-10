/* Portable device settings. Never include Firebase credentials, lyrics or sessions. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.LS26DrumSettingsTransfer=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const KEYS=['darkstripes-display-v4','darkstripes-cues-v1','darkstripes-scroll-speeds-v1'],FORMAT='livesuite-drum-settings-v1',MAX=2000000;
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=k=>typeof k==='string'&&k.length>0&&k.length<=200&&!['__proto__','prototype','constructor'].includes(k)&&!k.includes('/');
const num=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const text=(v,max)=>typeof v==='string'&&v.length<=max;
function validate(input){
 if(!obj(input)||input.format!==FORMAT||!obj(input.settings)||Object.keys(input.settings).some(k=>!KEYS.includes(k)))throw Error('Not a valid LiveSuite drum settings backup.');
 const result={};
 for(const [k,v] of Object.entries(input.settings)){
  if(!obj(v))throw Error('Invalid settings object.');
  if(k===KEYS[0]){
   const limits={lyric:[18,80],heading:[16,60],chord:[14,64],cue:[16,64],bar:[14,40],library:[16,34]},bools=['chords','follow','awake','focus','stage','blackThemeV1'],clean={};
   for(const [name,value] of Object.entries(v)){if(name==='lyrics'&&['partial','full','none'].includes(value))clean[name]=value;else if(bools.includes(name)&&typeof value==='boolean')clean[name]=value;else if(Object.hasOwn(limits,name)&&num(value,...limits[name]))clean[name]=value;}
   result[k]=clean;
  }else if(k===KEYS[2]){
   if(Object.keys(v).length>3000)throw Error('Too many saved speeds.');
   const clean={};for(const [song,rate] of Object.entries(v)){if(!id(song)||!num(rate,.1,10))throw Error('Invalid saved scroll speed.');clean[song]=rate;}result[k]=clean;
  }else{
   if(Object.keys(v).length>3000)throw Error('Too many saved drum cues.');
   const clean={};
   for(const [song,sections] of Object.entries(v)){if(!id(song)||!obj(sections)||Object.keys(sections).length>1000)throw Error('Invalid drum cue song.');const out={};
    for(const [i,c] of Object.entries(sections)){if(!/^\d{1,4}$/.test(i)||!obj(c)||!text(c.sectionTitle,500)||c.barCount!==null&&c.barCount!==undefined&&(!Number.isInteger(c.barCount)||!num(c.barCount,1,256))||!Number.isInteger(c.repeatCount)||!num(c.repeatCount,1,32))throw Error('Invalid drum cue section.');
     const row={sectionTitle:c.sectionTitle,barCount:c.barCount??null,repeatCount:c.repeatCount};
     for(const [field,max] of [['pattern',500],['entry',300],['exit',300]]){if(c[field]!==undefined&&!text(c[field],max))throw Error('Invalid drum cue text.');row[field]=c[field]||'';}
     if(c.markers!==undefined&&(!Array.isArray(c.markers)||c.markers.length>80||c.markers.some(m=>!obj(m)||!Number.isInteger(m.bar)||!num(m.bar,1,8192)||!text(m.text,300))))throw Error('Invalid drum cue markers.');
     row.markers=(c.markers||[]).map(m=>({bar:m.bar,text:m.text}));out[i]=row;
    }clean[song]=out;
   }result[k]=clean;
  }
 }
 if(!Object.keys(result).length)throw Error('Backup contains no drum settings.');
 return {format:FORMAT,settings:result};
}
function fromStorage(storage){const settings={};for(const key of KEYS){const raw=storage.getItem(key);if(raw!==null){if(raw.length>MAX)throw Error('Settings backup exceeds size limit.');settings[key]=JSON.parse(raw);}}return validate({format:FORMAT,settings});}
function parse(raw){if(typeof raw!=='string'||raw.length>MAX)throw Error('Settings backup exceeds size limit.');return validate(JSON.parse(raw));}
function apply(storage,backup){const data=validate(backup),old=new Map();for(const k of Object.keys(data.settings))old.set(k,storage.getItem(k));try{for(const [k,v] of Object.entries(data.settings))storage.setItem(k,JSON.stringify(v));}catch(e){for(const [k,v]of old){try{if(v===null)storage.removeItem(k);else storage.setItem(k,v);}catch(_){}}throw Error('Could not write settings. Existing values restored where possible.');}return Object.keys(data.settings).length;}
return {KEYS,FORMAT,fromStorage,parse,apply};
});
if(typeof window!=='undefined')(()=>{
'use strict';
const $=id=>document.getElementById(id),exportBtn=$('drumSettingsExport'),importBtn=$('drumSettingsImport'),file=$('drumSettingsFile'),status=$('drumSettingsTransferStatus');
if(!exportBtn||!status)return;
const api=window.LS26DrumSettingsTransfer;
exportBtn.onclick=()=>{try{const backup=api.fromStorage(localStorage),blob=new Blob([JSON.stringify(backup,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='LiveSuite-Drum-Settings.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);status.textContent='Settings backup created. Keep it on your device.';}catch(e){status.textContent=e.message;}};
if(importBtn&&file){importBtn.onclick=()=>file.click();file.onchange=async()=>{try{const f=file.files[0];if(!f)return;if(f.size>2000000)throw Error('Settings backup exceeds size limit.');const backup=api.parse(await f.text());if(!confirm('Replace the saved drum settings, cues and speeds included in this backup? Export your current settings first if you need them.'))return;api.apply(localStorage,backup);status.textContent='Settings imported. Reopening the Drum Prompter.';location.reload();}catch(e){status.textContent=e.message;}finally{file.value='';}};}
})();