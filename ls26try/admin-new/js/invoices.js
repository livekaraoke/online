/* LiveSuite invoice manager. Owner-only collection; no invoice listeners or public writes. */
(() => {
'use strict';
const $=id=>document.getElementById(id);
const db=LK.db, auth=LK.auth, collection=()=>db.collection('invoices');
const money=cents=>new Intl.NumberFormat('en-MT',{style:'currency',currency:'EUR'}).format(cents/100);
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const text=v=>String(v??'');
const esc=v=>text(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fieldNames=['Number','Date','Due','Status','Project','GigDate','Issuer','IssuerAddress','IssuerEmail','IssuerTax','Client','ClientAddress','ClientEmail','ClientTax','Payment','Notes'];
const key=n=>n[0].toLowerCase()+n.slice(1);
const statusOf=r=>r.status==='issued'&&r.due&&r.due<today()?'overdue':r.status;
const stateLabel=s=>({draft:'Draft',issued:'Issued',paid:'Paid',void:'Void',overdue:'Overdue'}[s]||'Unknown');
const editor=$('invDialog'), preview=$('invPreviewDialog'), form=$('invForm');
let rows=[],cursor=null,more=false,busy=false,editing=null,bookingId='',bookings=null,bookingGeneration=0,dirty=false,saveBusy=false,sessionGeneration=0;
function notify(msg){$('invNotice').textContent=msg;}
function formMessage(msg){$('invFormMessage').textContent=msg;}
function errorMessage(e){return e?.code==='permission-denied'?'Access denied. The owner-only invoices Firestore rule must be installed before using this page.':e?.code==='resource-exhausted'?'Firebase read/write quota exceeded. Try again after quota resets.':e?.message||'Operation failed.';}
function calc(items){let subtotal=0,vat=0;for(const item of items){const line=Math.round(item.quantity*item.unitCents);subtotal+=line;vat+=Math.round(line*item.vatRate/100);}return {subtotalCents:subtotal,vatCents:vat,totalCents:subtotal+vat};}
function readItems(){return [...$('invItems').querySelectorAll('.inv-line')].map(row=>({description:row.querySelector('[data-desc]').value.trim(),quantity:Number(row.querySelector('[data-qty]').value),unitCents:Math.round(Number(row.querySelector('[data-price]').value)*100),vatRate:Number(row.querySelector('[data-vat]').value)}));}
function totals(){const t=calc(readItems());$('invSubtotal').textContent=money(t.subtotalCents);$('invVat').textContent=money(t.vatCents);$('invTotal').textContent=money(t.totalCents);}
function addLine(item={description:'',quantity:1,unitCents:0,vatRate:0}){if($('invItems').children.length>=50){formMessage('A maximum of 50 items is supported.');return;}const row=document.createElement('div');row.className='inv-line';row.innerHTML='<input data-desc required maxlength="500" aria-label="Description" placeholder="Performance services" value="'+esc(item.description)+'"><input data-qty required type="number" min="0.01" max="10000" step="0.01" aria-label="Quantity" value="'+esc(item.quantity)+'"><input data-price required type="number" min="0" max="1000000" step="0.01" aria-label="Unit price in euros" value="'+esc((item.unitCents/100).toFixed(2))+'"><input data-vat required type="number" min="0" max="100" step="0.01" aria-label="VAT percent" value="'+esc(item.vatRate)+'"><button type="button" aria-label="Remove item" title="Remove item">✕</button>';row.querySelector('button').onclick=()=>{if($('invItems').children.length>1){row.remove();dirty=true;totals();}};$('invItems').append(row);totals();}
function render(){
 const filter=$('invFilter').value, q=$('invSearch').value.trim().toLowerCase();
 const found=rows.filter(r=>(!filter||(filter==='issued'?r.status==='issued':statusOf(r)===filter))&&[r.number,r.client,r.project,r.date,r.gigDate].some(v=>text(v).toLowerCase().includes(q)));
 $('invCount').textContent=rows.length;
 $('invDrafts').textContent=rows.filter(r=>r.status==='draft').length;
 $('invOutstanding').textContent=money(rows.filter(r=>r.status==='issued').reduce((n,r)=>n+Number(r.totalCents||0),0));
 $('invPaid').textContent=money(rows.filter(r=>r.status==='paid').reduce((n,r)=>n+Number(r.totalCents||0),0));
 $('invOverdue').textContent=rows.filter(r=>statusOf(r)==='overdue').length;
 document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===filter)));
 $('invRows').innerHTML=found.length?found.map(r=>'<tr><td><strong>'+esc(r.number)+'</strong></td><td>'+esc(r.client)+'<small>'+esc(r.project||'')+'</small></td><td>'+esc(r.date)+'<small>'+esc(r.due?'Due '+r.due:'No due date')+'</small></td><td><span class="inv-tag" data-state="'+esc(statusOf(r))+'">'+esc(stateLabel(statusOf(r)))+'</span></td><td class="inv-right"><strong>'+money(Number(r.totalCents||0))+'</strong></td><td><button data-edit="'+esc(r.id)+'" type="button">Edit</button> <button data-view="'+esc(r.id)+'" type="button">View</button></td></tr>').join(''):'<tr><td colspan="6">No matching invoices.</td></tr>';
 $('invResult').textContent=found.length+' shown · '+rows.length+' loaded'+(more?' · load more to search older records':'');
 $('invMore').hidden=!more;$('invMore').disabled=busy;$('invRefresh').disabled=busy;
}
async function load(reset=true){
 if(busy)return;busy=true;const generation=sessionGeneration;notify('Loading invoices…');$('invMore').disabled=true;$('invRefresh').disabled=true;
 try{let q=collection().orderBy('date','desc').limit(50);if(!reset&&cursor)q=q.startAfter(cursor);
 const result=await q.get({source:'server'});if(generation!==sessionGeneration)return;
 const incoming=result.docs.map(d=>({...d.data(),id:d.id}));rows=reset?incoming:[...rows.filter(r=>!incoming.some(i=>i.id===r.id)),...incoming];cursor=result.docs.at(-1)||(!reset?cursor:null);more=result.size===50;notify('');
 }catch(e){if(generation===sessionGeneration)notify(errorMessage(e));}finally{busy=false;render();}
}
function fillBookingOptions(){const select=$('invBooking');select.innerHTML='<option value="">No linked gig</option>';if(bookingId&&!bookings){const o=new Option('Linked booking',bookingId);select.add(o);}for(const b of bookings||[]){select.add(new Option([b.date,b.name||b.venue||b.type].filter(Boolean).join(' · '),b.id));}if(bookingId&&![...select.options].some(o=>o.value===bookingId))select.add(new Option('Linked booking (not in list)',bookingId));select.value=bookingId;}
function openEditor(r=null){
 editing=r;bookingId=r?.bookingId||'';bookingGeneration++;dirty=false;form.reset();$('invItems').replaceChildren();fieldNames.forEach(n=>{$('inv'+n).value=r?.[key(n)]??'';});$('invDate').value=r?.date||today();$('invStatus').value=r?.status||'draft';$('invNumber').readOnly=!!r;$('invEditorTitle').textContent=r?'Edit '+r.number:'New invoice';(r?.items?.length?r.items:[{description:'Live music performance',quantity:1,unitCents:0,vatRate:0}]).forEach(addLine);fillBookingOptions();formMessage('');editor.showModal();
}
function closeEditor(){if(saveBusy)return;if(dirty&&!confirm('Discard unsaved invoice changes?'))return;bookingGeneration++;editor.close();editing=null;dirty=false;}
function collect(){
 if(!form.reportValidity())return null;
 const r={};fieldNames.forEach(n=>r[key(n)]=$('inv'+n).value.trim());r.number=r.number.toUpperCase();r.bookingId=bookingId;r.items=readItems();
 if(!/^[A-Z0-9][A-Z0-9_-]{0,59}$/.test(r.number)||!r.issuer||!r.client||!r.date||r.due&&r.due<r.date||r.items.length<1||r.items.length>50||r.items.some(i=>!i.description||!Number.isFinite(i.quantity)||i.quantity<=0||i.quantity>10000||!Number.isInteger(i.unitCents)||i.unitCents<0||i.unitCents>100000000||!Number.isFinite(i.vatRate)||i.vatRate<0||i.vatRate>100)){formMessage('Check the number, required details, due date and item amounts.');return null;}
 return {...r,...calc(r.items),currency:'EUR'};
}
async function save(e){
 e.preventDefault();if(saveBusy)return;const data=collect();if(!data)return;
 saveBusy=true;$('invSave').disabled=true;formMessage('Saving…');const original=editing, generation=sessionGeneration;
 try{const id=original?.id||data.number,ref=collection().doc(id);
 const saved=await db.runTransaction(async tx=>{const snap=await tx.get(ref);
 if(!original&&snap.exists)throw Error('This invoice number already exists. Choose another number.');
 if(original&&(!snap.exists||Number(snap.data().revision||0)!==Number(original.revision||0)))throw Error('This invoice changed elsewhere. Close, refresh and reopen it before editing.');
 const record={...data,revision:(original?.revision||0)+1,updatedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedBy:auth.currentUser.uid};if(!original)record.createdAt=firebase.firestore.FieldValue.serverTimestamp();
 tx.set(ref,record,{merge:!!original});return {...data,id,revision:record.revision};});
 if(generation!==sessionGeneration)return;
 rows=[saved,...rows.filter(r=>r.id!==saved.id)].sort((a,b)=>text(b.date).localeCompare(text(a.date)));dirty=false;editor.close();editing=null;notify('Invoice '+saved.number+' saved.');render();
 }catch(err){if(generation===sessionGeneration)formMessage(errorMessage(err));}finally{saveBusy=false;$('invSave').disabled=false;}
}
async function loadBookings(){
 const button=$('invBookings');button.disabled=true;const generation=sessionGeneration;
 try{const snap=await (window.LS26Data?.collection?LS26Data.collection('upcomingEvents'):db.collection('upcomingEvents').get());if(generation!==sessionGeneration)return;bookings=snap.docs.map(d=>({...d.data(),id:d.id})).filter(b=>text(b.status).toLowerCase()!=='cancelled').sort((a,b)=>text(b.date).localeCompare(text(a.date)));fillBookingOptions();formMessage('Choose a gig to prefill the invoice.');}
 catch(e){if(generation===sessionGeneration)formMessage(errorMessage(e));}finally{button.disabled=false;}
}
async function applyBooking(){
 const id=$('invBooking').value;const b=(bookings||[]).find(x=>x.id===id);
 if(!id){bookingId='';bookingGeneration++;dirty=true;return;}if(!b)return;
 if(!confirm('Apply this booking? This replaces client, project, performance date and invoice items.')){$('invBooking').value=bookingId;return;}
 const generation=++bookingGeneration;bookingId=id;dirty=true;
 $('invClient').value=b.venue||b.name||'';$('invClientAddress').value=b.address||'';$('invClientEmail').value=b.venueContactEmail||'';$('invProject').value=b.type||'';$('invGigDate').value=b.date||'';
 $('invItems').replaceChildren();addLine({description:b.name||'Live music performance',quantity:1,unitCents:0,vatRate:0});
 const line=$('invItems').firstElementChild,price=line.querySelector('[data-price]');formMessage('Checking private booking fee…');
 try{const snap=await db.collection('gigFinances').doc(id).get({source:'server'});if(generation!==bookingGeneration||!editor.open)return;const fee=Number(snap.exists?snap.data().agreedFee:NaN);if(Number.isFinite(fee)&&fee>=0&&price.isConnected&&Number(price.value)===0){price.value=fee.toFixed(2);totals();formMessage('Booking fee applied. Review VAT and billing details.');}else formMessage('Review and enter the fee if needed.');}
 catch(e){if(generation===bookingGeneration&&editor.open)formMessage('Private booking fee unavailable. Enter it manually.');}
}
function showPreview(r){
 const t=calc(r.items||[]);const party=(name,address,email,tax)=>'<strong>'+esc(name)+'</strong><div class="paper-text">'+esc(address)+'</div><div>'+esc(email)+'</div>'+(tax?'<div>VAT / tax ID: '+esc(tax)+'</div>':'');
 const status=r.status==='draft'||r.status==='void'?'<div class="paper-status">'+esc(stateLabel(r.status).toUpperCase())+'</div>':'';
 $('invPaper').innerHTML='<div class="paper-head"><div><h1>INVOICE</h1>'+status+'<strong>'+esc(r.number)+'</strong></div><div class="paper-date">Issued: '+esc(r.date)+(r.due?'<br>Due: '+esc(r.due):'')+'</div></div><div class="paper-parties"><div><h2>FROM</h2>'+party(r.issuer,r.issuerAddress,r.issuerEmail,r.issuerTax)+'</div><div><h2>BILL TO</h2>'+party(r.client,r.clientAddress,r.clientEmail,r.clientTax)+'</div></div><div><strong>'+esc(r.project)+'</strong>'+(r.gigDate?' · '+esc(r.gigDate):'')+'</div><table><thead><tr><th>Description</th><th>Qty</th><th>Price</th><th>VAT</th><th>Net</th></tr></thead><tbody>'+(r.items||[]).map(i=>'<tr><td>'+esc(i.description)+'</td><td>'+esc(i.quantity)+'</td><td>'+money(i.unitCents)+'</td><td>'+esc(i.vatRate)+'%</td><td>'+money(Math.round(i.quantity*i.unitCents))+'</td></tr>').join('')+'</tbody></table><div class="paper-totals"><div><span>Subtotal</span><span>'+money(t.subtotalCents)+'</span></div><div><span>VAT</span><span>'+money(t.vatCents)+'</span></div><div class="paper-total"><span>Total EUR</span><span>'+money(t.totalCents)+'</span></div></div>'+(r.payment?'<div class="paper-bottom"><h2>PAYMENT INSTRUCTIONS</h2><div class="paper-text">'+esc(r.payment)+'</div></div>':'')+(r.notes?'<div class="paper-bottom"><h2>NOTES</h2><div class="paper-text">'+esc(r.notes)+'</div></div>':'');
 preview.showModal();
}
$('invNew').onclick=()=>openEditor();$('invRefresh').onclick=()=>load(true);$('invMore').onclick=()=>load(false);$('invSearch').oninput=render;$('invFilter').onchange=render;
document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{$('invFilter').value=b.dataset.filter;render();});
$('invRows').onclick=e=>{const b=e.target.closest('button');if(!b)return;const r=rows.find(x=>x.id===(b.dataset.edit||b.dataset.view));if(r){if(b.dataset.edit)openEditor(r);else showPreview(r);}};
$('invClose').onclick=closeEditor;$('invCancel').onclick=closeEditor;editor.addEventListener('cancel',e=>{e.preventDefault();closeEditor();});form.addEventListener('input',()=>{dirty=true;totals();});form.addEventListener('change',()=>dirty=true);form.addEventListener('submit',save);
$('invAddLine').onclick=()=>{addLine();dirty=true;};$('invBookings').onclick=loadBookings;$('invBooking').onchange=applyBooking;
$('invPreview').onclick=()=>{const r=collect();if(r)showPreview(r);};$('invPreviewClose').onclick=()=>preview.close();$('invPrint').onclick=()=>window.print();
auth.onAuthStateChanged(user=>{
 sessionGeneration++;if(!user){rows=[];bookings=null;cursor=null;bookingGeneration++;if(preview.open)preview.close();if(editor.open)editor.close();$('invApp').hidden=true;$('invGate').hidden=false;location.replace('admin.html');return;}
 if(!window.isOwner()){rows=[];bookings=null;cursor=null;bookingGeneration++;if(preview.open)preview.close();if(editor.open)editor.close();$('invApp').hidden=true;$('invGate').hidden=false;$('invGate').textContent='Invoices are restricted to the LiveSuite owner. ';const a=document.createElement('a');a.href='admin.html';a.textContent='Return to Admin';$('invGate').append(a);return;}
 $('invGate').hidden=true;$('invApp').hidden=false;LK.sidebar?.loadSidebar();load(true);
});
})();