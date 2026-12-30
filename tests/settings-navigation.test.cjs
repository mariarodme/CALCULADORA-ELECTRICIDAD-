const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const html=fs.readFileSync(__dirname+'/../index.html','utf8');
const features=fs.readFileSync(__dirname+'/../electricity-features.js','utf8');
const between=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
const nav=between('<nav class="tabs"','</nav>');
assert.ok(nav.indexOf('id="settingsTab"')>nav.indexOf('id="historyTab"'));
assert.ok(nav.includes("showPage('settings',this)"));
const settings=between('id="page-settings"','<footer>');
const overview=between('id="page-overview"','id="page-calculator"');
const history=between('id="page-history"','id="page-settings"');
for(const id of ['historyStorage','electricLogin','electricLogout','electricImport','adminOperator','downloadBackup','downloadVersions']){
  assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
  assert.ok(settings.includes('id="'+id+'"'),id);
  assert.ok(!history.includes('id="'+id+'"'),id);
  assert.ok(!overview.includes('id="'+id+'"'),id);
}
for(const id of ['invoiceSettingsTitle','billingContact','paymentInstructions'])assert.ok(!settings.includes('id="'+id+'"'),id);
assert.ok(!features.includes('mc_electricity_invoice_settings'));
assert.ok(!html.includes('mc_electricity_invoice_settings'));
assert.ok(!features.includes('historySettingsPanel'));
assert.ok(!features.includes('historySettingsToggle'));
assert.ok(overview.includes('id="monthlyClosePanel"'));
assert.ok(features.includes('id="downloadMonthly"'));
assert.ok(html.includes("['#settingsTab','Configuración']"));
assert.ok(features.includes('$("historyAccessRequired").hidden=!cloud?.requiresLogin'));
const mockEl=()=>({classes:new Set(),attrs:{},classList:{add(x){this.owner.classes.add(x)},remove(x){this.owner.classes.delete(x)}},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]}});
const pages=['overview','calculator','tools','history','settings'];
const els={};
for(const name of pages)for(const id of ['page-'+name,name+'Tab']){els[id]=mockEl();els[id].classList.owner=els[id]}
let rendered=0;
const ctx={document:{querySelectorAll(sel){return pages.map(n=>els[sel==='.page'?'page-'+n:n+'Tab'])},getElementById(id){return els[id]}},renderHistory(){rendered++}};
vm.createContext(ctx);vm.runInContext(between('function showPage(name,btn){',"document.getElementById('prevReading').addEventListener"),ctx);
ctx.showPage('settings',els.settingsTab);
assert.ok(els['page-settings'].classes.has('active'));assert.equal(els.settingsTab.attrs['aria-current'],'page');
ctx.showPage('history',els.historyTab);
assert.ok(!els['page-settings'].classes.has('active'));assert.ok(els['page-history'].classes.has('active'));assert.equal(rendered,1);assert.equal(els.settingsTab.attrs['aria-current'],undefined);
console.log('PASS: separate Settings navigation, unique settings controls, bilingual label, preserved history and monthly close.');
