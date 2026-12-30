const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const js=fs.readFileSync(__dirname+'/../electricity-features.js','utf8');
const css=fs.readFileSync(__dirname+'/../electricity-features.css','utf8');
class Element {
  constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.dataset={};this.className='';this.hidden=false;this.value='';this.textContent='';this.classList={add:c=>{if(!this.className.split(' ').includes(c))this.className+=' '+c},toggle:(c,on)=>{this.className=this.className.split(' ').filter(x=>x!==c).join(' ');if(on)this.classList.add(c)}};}
  append(...elements){this.children.push(...elements);}
  replaceChildren(...elements){this.children=elements;}
  get childElementCount(){return this.children.length}
  setAttribute(k,v){this.attrs[k]=v}
  getAttribute(k){return this.attrs[k]}
  querySelectorAll(sel){const found=[];for(const c of this.children){if(c.className.split(' ').includes(sel.slice(1)))found.push(c);found.push(...c.querySelectorAll(sel))}return found;}
  querySelector(sel){return this.querySelectorAll(sel)[0]||null;}
}
const els=Object.fromEntries(['historySearch','historyMonth','historyStatus','historyCount','historyList'].map(id=>[id,new Element('div')]));
const rows=Array.from({length:50},(_,i)=>({id:'r'+i,clientName:'Guest '+i,unitNumber:'04',checkIn:'2026-12-01',checkOut:'2026-12-15',totalUSD:100+i,totalColones:44200+i,consumption:300,workflow:i===49?'draft':'issued',status:i%2===0?'paid':'pending',preparedName:'Beatriz',preparedTitle:'Reception',date:'2026-12-15',paymentMethod:'cash',paidAt:'2026-12-15'}));
const prints=[],duplicates=[],references=[];
const context={
 document:{createElement:tag=>new Element(tag)},window:{electricCloud:{canEdit:r=>r.id!=='r2'}},$:(id)=>els[id],getHistory:()=>rows.slice(),publishForUnified(){},expandedHistoryId:null,
 tr:(en,es)=>es,invoiceReferenceMatches:(r,s)=>[r.clientName,r.unitNumber,r.id].some(x=>x.toLowerCase().includes(s)),paymentStage:r=>r.workflow==='draft'?'draft':r.status,paymentLabel:s=>s,
 invoiceShortReference:r=>r.id,invoiceReference:r=>'MC-'+r.id,formatDate:s=>s,isClosed:()=>false,monthOf:r=>r.checkOut.slice(0,7),getLanguage:()=> 'es',
 previewRow:(k,v)=>{const e=new Element('div');e.textContent=k+': '+v;return e;},invoicePaymentSummary:r=>({paid:r.status==='paid',entries:[],receivedCents:r.status==='paid'?10000:0,receivedUSD:r.status==='paid'?100:0,balanceUSD:r.status==='paid'?0:100}),invoicePaymentMethodLabel:()=> 'Cash',
 formatUSD:x=>'$'+x,canAdminSave:()=>true,editRecord(){},issueDraft(){},updateRecord(){},deleteHistoryItem(){},duplicateRecord:id=>duplicates.push(id),showPaymentDialog:(r,ref)=>references.push([r.id,ref]),
 generatePrint:(r,staff,title)=>prints.push([r.id,staff,title])
};
vm.createContext(context);
vm.runInContext(js.slice(js.indexOf('  function buildHistoryInvoiceDetails('),js.indexOf('  ["historySearch","historyMonth","historyStatus"]')),context);
const list=els.historyList,items=()=>list.querySelectorAll('.history-item'),toggle=i=>items()[i].querySelector('.history-disclosure'),panel=i=>items()[i].querySelector('.history-detail-panel');
context.renderHistory();
assert.equal(items().length,50);
assert.equal(list.querySelectorAll('.history-print').length,49);
assert.ok(items().every(a=>a.querySelector('.history-detail-panel').hidden&&a.querySelector('.history-detail-panel').childElementCount===0));
items()[0].querySelector('.history-print').onclick();
assert.deepEqual(prints,[['r0','Beatriz','Reception']]);assert.equal(toggle(0).getAttribute('aria-expanded'),'false');
toggle(0).onclick();
assert.equal(toggle(0).getAttribute('aria-expanded'),'true');assert.equal(panel(0).hidden,false);assert.equal(panel(0).childElementCount,3);
const actions=panel(0).querySelector('.history-actions');assert.ok(actions.children.some(b=>b.textContent==='Referencia de pago'));assert.ok(actions.children.some(b=>b.textContent==='Duplicar'));assert.ok(!actions.children.some(b=>b.textContent==='Imprimir / PDF'));
actions.children.find(b=>b.textContent==='Referencia de pago').onclick();assert.deepEqual(references,[['r0',true]]);
toggle(1).onclick();assert.equal(panel(0).hidden,true);assert.equal(panel(0).childElementCount,0);assert.equal(panel(1).hidden,false);
context.renderHistory();assert.equal(panel(1).hidden,false,'Preserve expansion across cloud re-renders');
toggle(1).onclick();assert.equal(panel(1).hidden,true);
toggle(49).onclick();assert.equal(panel(49).hidden,false);assert.ok(panel(49).querySelector('.history-actions').children.some(b=>b.textContent==='Emitir factura'));assert.equal(items()[49].querySelector('.history-print'),null);
els.historySearch.value='Guest 0';context.renderHistory();assert.equal(items().length,1);assert.equal(panel(0).hidden,true);assert.equal(context.expandedHistoryId,null);
assert.ok(css.includes('.history-detail-panel[hidden]{display:none!important}'));
console.log('PASS: 50 compact invoices, quick PDF for issued only, single open row, lazy details, retained state on refresh, actions, and filter behavior.');
