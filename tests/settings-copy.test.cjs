const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/../index.html','utf8'),js=fs.readFileSync(__dirname+'/../electricity-features.js','utf8');
const settings=html.slice(html.indexOf('id="page-settings"'),html.indexOf('<footer>'));
assert.ok(settings.indexOf('id="adminHeading"')<settings.indexOf('id="backupHeading"'));
assert.ok(settings.indexOf('id="backupHeading"')<settings.indexOf('id="cloudHeading"'));
assert.ok(!settings.includes('adminAccount'));assert.ok(!js.includes('UID de la cuenta'));
const makeEl=()=>({value:'',textContent:'',hidden:false,disabled:false,dataset:{},replaceChildren(...children){this.options=children;}});
const ids=['administrationControls','payOperatorLabel','adminHeading','adminOperatorLabel','adminOperator','adminHint','adminAvailability','backupHeading','backupDescription','downloadBackup','backupAvailability','backupVersions','downloadVersions','backupVersionsHint','previewDraft','previewSave','previewEstimate','historyAccessRequired','historyAccessMessage','cloudHeading','accountSession','accountPurpose','publicInvoiceNotice','publicPreviewNotice','electricLogin','headerCloudStatus','historyStorage','electricImport','electricLogout','electricCloudStatus'];
const els=Object.fromEntries(ids.map(id=>[id,makeEl()]));
const cloud={uid:'TECHNICAL-UID-DO-NOT-SHOW',anonymous:false,displayName:'Beatriz',privateMode:false,policyReady:true,schemaV2:true,historyReady:true,connected:true,admin:false,readyForSave:true,localPending:false,status:'Historial · guardado en Firebase',importable:()=>[]};
const ctx={window:{electricCloud:cloud},document:{querySelector:()=>makeEl()},$:(id)=>els[id],tr:(en,es)=>es,localStorage:{getItem:()=> 'Beatriz'},staffNames:()=>['Beatriz','Karen','Cristian'],Option:function(label,value){this.textContent=label;this.value=value}};
vm.createContext(ctx);
for(const [start,end] of [['  function updateAdminControls(){','  $("adminOperator").onchange'],['  function updateCloudControls() {','  window.electricityRefreshUI =']]){
  vm.runInContext(js.slice(js.indexOf(start),js.indexOf(end,js.indexOf(start))),ctx)
}
ctx.updateCloudControls();
assert.equal(els.adminHeading.textContent,'Colaborador responsable');
assert.equal(els.adminOperator.value,'Beatriz');
assert.equal(els.backupHeading.textContent,'Copia de seguridad');
assert.equal(els.cloudHeading.textContent,'Cuenta de Google');
assert.equal(els.accountSession.textContent,'Sesión iniciada · Beatriz');
assert.ok(els.historyStorage.textContent.includes('público'));
assert.ok(els.electricCloudStatus.hidden);
assert.ok(els.downloadVersions.hidden);
assert.ok(!els.downloadBackup.disabled);
assert.ok(els.electricLogin.hidden);assert.ok(!els.electricLogout.hidden);
assert.ok(!Object.values(els).some(el=>el.textContent.includes(cloud.uid)));
cloud.admin=true;ctx.updateCloudControls();assert.ok(!els.downloadVersions.hidden);assert.ok(!els.backupVersions.hidden);
cloud.localPending=true;ctx.updateCloudControls();assert.ok(!els.electricCloudStatus.hidden);assert.ok(els.electricCloudStatus.textContent.includes('pendientes'));assert.ok(!els.electricImport.hidden);
cloud.localPending=false;cloud.anonymous=true;ctx.updateCloudControls();assert.equal(els.accountSession.textContent,'Sin sesión de Google');assert.ok(!els.electricLogin.hidden);assert.ok(els.electricLogout.hidden);
cloud.privateMode=true;cloud.requiresLogin=true;cloud.historyReady=false;cloud.schemaV2=false;cloud.connected=false;ctx.updateCloudControls();assert.ok(els.downloadBackup.disabled);assert.ok(!els.backupAvailability.hidden);assert.ok(els.downloadVersions.hidden);assert.ok(els.historyStorage.textContent.includes('autorizado'));assert.ok(!els.historyAccessRequired.hidden);
cloud.status='No se completó el ingreso: technical-error';ctx.updateCloudControls();assert.ok(els.electricCloudStatus.textContent.includes('No se pudo iniciar sesión'));assert.ok(!els.electricCloudStatus.textContent.includes('technical-error'));
console.log('PASS: three clearer settings, no account UID, conditional backup and admin permissions, public/private access and actionable messages.');
