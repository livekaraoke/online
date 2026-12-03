/* Reads exactly one allowlisted projection; permission/network failures never
 * fall back to private lyrics. Activation follows verified host publication. */
(() => {
  'use strict';
  const databases=new WeakMap();
  function state(db){let s=databases.get(db);if(!s){s={pending:new Map(),cache:new Map()};databases.set(db,s);}return s;}
  async function load(db,act,{maxAgeMs=0}={}){
    if(!['live-karaoke','billy-lee','roxanna'].includes(act))throw Error('Unknown repertoire.');
    const {pending,cache}=state(db),key=act,age=Math.max(0,Math.min(300000,Number(maxAgeMs)||0));
    const previous=cache.get(key);if(age&&previous&&Date.now()-previous.at<age)return previous.value;
    if(pending.has(key))return pending.get(key);
    const work=(async()=>{
      const snap=await db.collection('publicSites').doc(act).collection('views').doc('catalogue').get();
      const value=snap.exists?snap.data():null;
      if(value?.schemaVersion!==1||value.act!==act||!Array.isArray(value.songs)||!value.setlist?.id)throw Error('The public repertoire is not published yet.');
      const result={songs:value.songs,setlist:value.setlist,diagnostics:{source:'sanitised public projection',setlistId:value.setlist.id,loadedSongs:value.songs.length}};
      cache.set(key,{at:Date.now(),value:result});return result;
    })();
    pending.set(key,work);
    try{return await work;}finally{pending.delete(key);}
  }
  window.LKPublicCatalogue=Object.freeze({load});
})();
