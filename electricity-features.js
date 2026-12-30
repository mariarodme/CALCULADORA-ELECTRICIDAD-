"use strict";
(() => {
  const LEGACY_KEY = "mc_electricity_history";
  const $ = (id) => document.getElementById(id);
  const tr = (en, es) => getLanguage() === "es" ? es : en;
  const themeKey="mc_electricity_theme";
  let darkMode=false;
  try{darkMode=localStorage.getItem(themeKey)==="dark"}catch{}
  function renderTheme(){
    document.documentElement.dataset.theme=darkMode?"dark":"light";
    $("themeToggle").setAttribute("aria-pressed",String(darkMode));
    $("themeToggle").textContent=darkMode?tr("Light mode","Modo claro"):tr("Dark mode","Modo oscuro");
  }
  $("themeToggle").onclick=()=>{
    darkMode=!darkMode;
    try{localStorage.setItem(themeKey,darkMode?"dark":"light")}catch{}
    renderTheme();
  };
  function paymentStage(record){
    return record.workflow==="draft"?"draft":invoicePaymentSummary(record).paid?"paid":invoicePaymentSummary(record).partial?"partial":record.status==="sent"?"sent":"pending";
  }
  function paymentLabel(status){
    return ({draft:tr("Draft","Borrador"),pending:tr("Pending","Pendiente"),sent:tr("Sent","Enviada"),paid:tr("Paid","Pagada"),partial:tr("Partial payment","Pago parcial")})[status]||tr("Pending","Pendiente");
  }
  let editingId = null;
  let activeRecord = null;
  let expandedHistoryId = null;
  let previewRecord = null, previewBaseVersion="";
  const paymentDrafts=new Map();
  const originalClearForm = clearForm;

  function storageKey() {
    return window.electricCloud?.storageKey || LEGACY_KEY + ":public:v1";
  }
  function read(key) {
    try {
      const value = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : [];
    } catch { return []; }
  }
  const isClosure = (item) => item?.kind === "month-close" && /^\d{4}-\d{2}$/.test(item.month || "");
  const rawHistory = () => window.electricCloud?.historyReady ? read(storageKey()) : [];
  const closures = () => rawHistory().filter(isClosure);
  const monthOf = (item) => String(item.checkOut || item.checkIn || "").slice(0,7);
  const isClosed = (month) => closures().some((item) => item.month === month);
  function writeAll(records) {
    localStorage.setItem(storageKey(), JSON.stringify(records));
    renderHistory(); renderOverview();
  }
  function write(records) {
    writeAll([...records.filter((item) => !isClosure(item)), ...closures()]);
  }
  getHistory = () => rawHistory().filter((item) => !isClosure(item));
  window.electricityHistory = {
    legacy: () => read(LEGACY_KEY),
    applyRemote(records) {
      if (!window.electricCloud?.uid) return;
      writeAll(records);
    },
    refresh() { if(window.electricCloud?.requiresLogin&&activeRecord&&editingId!==null){editingId=null;activeRecord=null;previewRecord=null;$("resultPanel").classList.remove("visible");} renderHistory(); renderOverview(); updateCloudControls(); },
  };

  const mount = document.createElement("div");
  mount.innerHTML = `
    <div class="workflow-note" id="workflowNote" hidden></div>
    <dialog class="invoice-preview" id="invoicePreview" aria-labelledby="previewTitle">
      <div class="preview-head"><div><small id="previewEyebrow"></small><h2 id="previewTitle"></h2></div>
        <button type="button" class="preview-close" id="previewClose" aria-label="Close / Cerrar">×</button></div>
      <div class="preview-grid" id="previewGrid"></div>
      <p class="duplicate-warning" id="duplicateWarning" hidden></p>
       <p class="workflow-note" id="publicPreviewNotice"></p>
      <div class="preview-actions"><button type="button" class="btn-secondary" id="previewBack"></button>
        <button type="button" class="btn-secondary" id="previewDraft"></button>
        <button type="button" class="btn-primary" id="previewSave"></button><button type="button" class="btn-primary" id="previewEstimate" hidden></button></div>
    </dialog>`;
  document.querySelector(".actions").before(mount.children[0]);
  const publicNotice=document.createElement("p"); publicNotice.className="workflow-note"; publicNotice.id="publicInvoiceNotice";
  document.querySelector(".actions").before(publicNotice);
  document.body.append(mount.children[0]);
  document.querySelector("#page-history .history-count").insertAdjacentHTML("beforebegin", `
    <section class="history-tools" aria-label="History filters / Filtros de historial">
      <label><span id="historySearchLabel"></span><input id="historySearch" type="search" autocomplete="off"></label>
      <label><span id="historyMonthLabel"></span><input id="historyMonth" type="month"></label>
      <label><span id="historyStatusLabel"></span><select id="historyStatus"></select></label>
    </section>
    <div class="report-tools">
      <div><strong id="reportHeading"></strong><p id="reportHint"></p></div>
      <button type="button" class="btn-download" id="downloadMonthly"></button>
    </div>
    <dialog id="paymentDialog" class="invoice-preview" aria-labelledby="paymentDialogTitle">
      <div class="preview-head"><div><small id="paymentDialogRef"></small><h2 id="paymentDialogTitle"></h2></div><button id="paymentDialogClose" class="preview-close" type="button" aria-label="Close / Cerrar">×</button></div>
      <p id="paymentDialogBalance" class="workflow-note"></p>
      <form id="paymentForm"><div class="admin-payment-grid">
       <label><span id="payAmountLabel"></span><input type="number" id="payAmount" min="0.01" step="0.01" required></label>
       <label><span id="payDateLabel"></span><input type="date" id="payDate" required></label>
       <label><span id="payMethodLabel"></span><select id="payMethod" required></select></label>
       <label><span id="payReferenceLabel"></span><input id="payReference" type="text" maxlength="120" autocomplete="off"></label>
       <label class="payment-operator"><span id="payOperatorLabel"></span><select id="payOperator" required></select></label>
      </div><p id="paySafetyHint" class="field-feedback"></p>
      <div class="preview-actions"><button id="payCancel" type="button" class="btn-secondary"></button><button id="paySubmit" type="submit" class="btn-primary"></button></div></form>
    </dialog>`);

  function formatAmount(n,digits=2){return Number(n).toLocaleString(tr("en-US","es-CR"),{minimumFractionDigits:digits,maximumFractionDigits:digits});}
  function formatUSD(n){return "$"+formatAmount(n);}
  function formatCRC(n){return "₡"+formatAmount(n);}
  function localDate(){return new Date().toLocaleDateString("sv-SE",{timeZone:"America/Costa_Rica"});}
  function operator(){
    return $("adminOperator")?.value || window.electricCloud?.displayName || $("preparedName")?.value.trim() || "";
  }
  function staffNames(){return [...new Set(["Beatriz","Karen","Cristian",window.electricCloud?.displayName,$("preparedName")?.value.trim()].filter(Boolean))];}
  function rememberOperator(who){const sel=$("adminOperator");if(![...sel.options].some(o=>o.value===who))sel.add(new Option(who,who));sel.value=who;localStorage.setItem("mc_electricity_operator",who);}
  const canAdminSave=()=>!!window.electricCloud?.schemaV2;
  function adminAudit(record,original,who){
    if(!canAdminSave())return record;
    return {...record,createdBy:original?.createdBy||original?.preparedName||who||"",updatedBy:who||""};
  }
  function downloadJSON(value,name){
    const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  $("downloadBackup").onclick=()=>{
    if(!window.electricCloud?.historyReady)return;
    downloadJSON({format:"monte-carlo-electricity-backup-v2",exportedAt:new Date().toISOString(),records:rawHistory()},"Respaldo_Electricidad_"+localDate()+".json");
  };
  $("downloadVersions").onclick=async()=>{
    if(!window.electricCloud?.admin)return;
    try{const versions=await window.electricCloud.downloadBackups();downloadJSON({format:"monte-carlo-version-history-v2",exportedAt:new Date().toISOString(),versions},"Versiones_Electricidad_"+localDate()+".json");}
    catch{error("Could not download the backups.","No se pudieron descargar los respaldos.");}
  };
  let paymentRecordId=null,legacyReferenceOnly=false;
  function showPaymentDialog(r,referenceOnly=false){
    if(!window.electricCloud?.schemaV2||!window.electricCloud?.canEdit(r)||isClosed(monthOf(r)))return;
    paymentRecordId=String(r.id);legacyReferenceOnly=referenceOnly;
    const b=invoicePaymentSummary(r);
    $("paymentDialogTitle").textContent=referenceOnly?tr("Payment reference","Referencia de pago"):tr("Record payment","Registrar abono / pago");
    $("paymentDialogRef").textContent=invoiceShortReference(r);
    $("paymentDialogBalance").textContent=tr("Outstanding: ","Saldo pendiente: ")+formatUSD(b.balanceUSD);
    $("payAmount").value=referenceOnly?formatAmount(b.totalCents/100,2):String(b.balanceCents/100);
    $("payAmount").max=String(b.balanceCents/100);
    $("payDate").value=r.paidAt||localDate();
    $("payMethod").replaceChildren(new Option(tr("Select payment method","Seleccioná el método"),""),...invoicePaymentMethods().map(([v,l])=>new Option(l,v)));
    $("payMethod").value=invoicePaymentMethodValid(r.paymentMethod)?r.paymentMethod:"";
    $("payReference").value=referenceOnly?(r.paymentReference||""):"";
    const names=staffNames(),current=operator();
    $("payOperator").replaceChildren(new Option(tr("Select staff member","Seleccioná colaborador"),""),...names.map(n=>new Option(n,n)));
    $("payOperator").value=names.includes(current)?current:"";
    for(const id of ["payAmount","payDate","payMethod"]) {$(id).disabled=referenceOnly;$(id).closest("label").hidden=referenceOnly;}
    $("payAmount").value=referenceOnly?"":String(b.balanceCents/100);
    $("paymentDialog").showModal();
  }
  $("paymentDialogClose").onclick=$("payCancel").onclick=()=>$("paymentDialog").close();
  $("paymentForm").onsubmit=event=>{
    event.preventDefault();
    const r=getHistory().find(x=>String(x.id)===paymentRecordId);
    if(!r||!window.electricCloud?.schemaV2||!window.electricCloud?.canEdit(r)||isClosed(monthOf(r)))return;
    const who=$("payOperator").value;
    if(!who){error("Select the staff member first.","Seleccioná quién registra el pago.","payOperator");return}
    const amount=Number($("payAmount").value),cents=Math.round(amount*100);
    const reference=$("payReference").value.trim();
    if(/(?:\d[ -]?){13,19}/.test(reference)){error("Do not enter card or bank account numbers.","No ingresés números de tarjeta ni de cuenta bancaria.","payReference");return}
    if(legacyReferenceOnly){rememberOperator(who);updateRecord(r.id,{paymentReference:reference},who);$("paymentDialog").close();return;}
    const next=invoiceAddPayment(r,{cents,date:$("payDate").value,method:$("payMethod").value,reference,by:who,id:crypto.randomUUID?.()||String(Date.now())});
    if(!next||!Number.isFinite(amount)||Math.abs(amount*100-cents)>0.000001){error("Enter a valid amount up to the balance and select the date and method.","Ingresá un monto válido hasta el saldo, elegí fecha y método.");return}
    if(!confirm(tr("Record "+formatUSD(cents/100)+" as received? This does not charge the guest.","¿Registrar "+formatUSD(cents/100)+" como recibido? Esto no realiza ningún cargo al huésped.")))return;
    rememberOperator(who);updateRecord(r.id,next,who);$("paymentDialog").close();
  };
  function updateAdminControls(){
    const c=window.electricCloud;
    $("administrationControls").hidden=false;
    $("payOperatorLabel").textContent=tr("Recorded by","Registrado por");
    $("adminHeading").textContent=tr("Responsible staff member","Colaborador responsable");
    $("adminOperatorLabel").textContent=tr("Select your name","Seleccioná tu nombre");
    const select=$("adminOperator");const value=select.value||localStorage.getItem("mc_electricity_operator")||"";
    const names=staffNames();
    select.replaceChildren(new Option(tr("Select staff member","Seleccioná colaborador"),""),...names.map(n=>new Option(n,n)));
    select.value=names.includes(value)?value:"";
    $("adminHint").textContent=tr("Choose who is using this computer. Your name is suggested when recording payments and changes. This does not grant access permissions.","Elegí quién utiliza esta computadora. Tu nombre se usará como sugerencia al registrar pagos y cambios. No cambia los permisos de acceso.");
    $("adminAvailability").hidden=!(c?.policyReady&&!c?.schemaV2);
    $("adminAvailability").textContent=tr("Detailed partial payments are not available at the moment.","Por ahora no están disponibles los abonos detallados.");
    $("backupHeading").textContent=tr("Backup copy","Copia de seguridad");
    $("backupDescription").textContent=tr("Download a copy of the available invoice history as a JSON file. Keep it in a safe place; downloading does not change your invoices.","Descargá una copia del historial de facturas disponible en formato JSON. Guardá el archivo en un lugar seguro; la descarga no modifica las facturas.");
    $("downloadBackup").disabled=!c?.historyReady;
    $("backupAvailability").hidden=!!c?.historyReady;
    $("backupAvailability").textContent=tr("Available once the invoice history has loaded.","Disponible cuando termine de cargar el historial.");
    const versions=!!c?.schemaV2&&!!c?.admin;
    $("backupVersions").hidden=!versions;
    $("downloadVersions").hidden=!versions;
    $("backupVersionsHint").textContent=tr("Administrators can also download the previous saved versions of invoices.","Los administradores también pueden descargar las versiones anteriores de las facturas.");
    $("downloadBackup").textContent=tr("Download copy (JSON)","Descargar copia (JSON)");
    $("downloadVersions").textContent=tr("Download change history","Descargar historial de cambios");
    $("previewDraft").hidden=c?.readyForSave===false;
    $("previewSave").hidden=c?.readyForSave===false;
    $("previewEstimate").hidden=c?.readyForSave!==false;
  }
  $("adminOperator").onchange=()=>{localStorage.setItem("mc_electricity_operator",$("adminOperator").value)};

  function syncStaffQuick(){
    const name=$("preparedName").value.trim().toLowerCase();
    document.querySelectorAll(".staff-quick button[data-staff]").forEach(button=>button.setAttribute("aria-pressed",String(button.dataset.staff.toLowerCase()===name)));
  }
  $("preparedName").addEventListener("input",syncStaffQuick);
  document.querySelectorAll(".staff-quick button[data-staff]").forEach(button=>{
    button.onclick=()=>{$("preparedName").value=button.dataset.staff;syncStaffQuick();};
  });
  function renderMonthStats(rows,previousRows){
    const s=summarizeElectricityMonth(rows),previous=summarizeElectricityMonth(previousRows);
    $("unitChartTitle").textContent=tr("Consumption by condo · comparison","Consumo por condominio · comparación");
    $("monthStatsTitle").textContent=tr("Monthly statistics","Estadísticas del mes");
    $("monthStatsHint").textContent=tr("Invoices for the selected check-out month, excluding drafts.","Facturas del mes de salida seleccionado, sin incluir borradores.");
    
    const entries=[
      [tr("Issued invoices","Facturas emitidas"),String(s.count),""],
      [tr("Total issued","Total emitido"),formatUSD(s.totalUSD),formatCRC(s.totalCRC)],
      [tr("Paid from these invoices","Pagado de estas facturas"),formatUSD(s.paidUSD),""],
      [tr("Outstanding balance","Saldo pendiente"),formatUSD(s.pendingUSD),formatCRC(s.pendingCRC)],
      [tr("Average consumption","Consumo promedio"),s.avgConsumption===null?"—":formatAmount(s.avgConsumption,1)+" kWh",""],
      [tr("Average invoice","Costo promedio"),s.avgUSD===null?"—":formatUSD(s.avgUSD),""]
    ];
    $("monthStats").replaceChildren();
    for(const [label,value,detail] of entries){
      const card=document.createElement("div");card.className="electric-stat";
      if(label===tr("Outstanding balance","Saldo pendiente"))card.classList.add("outstanding-stat");
      const l=document.createElement("span");l.textContent=label;
      const v=document.createElement("strong");v.textContent=value;card.append(l,v);
      if(detail){const d=document.createElement("small");d.textContent=detail;card.append(d);}
      $("monthStats").append(card);
    }
    const chart=$("unitChart");chart.replaceChildren();
    const lookup=new Map(previous.units.map(u=>[u.unit,u]));
    const units=[...s.units,...previous.units.filter(p=>!s.units.some(c=>c.unit===p.unit)).map(p=>({unit:p.unit,consumption:0,totalUSD:0}))];
    if(!units.length){const p=document.createElement("p");p.className="overview-empty";p.textContent=tr("No issued invoices in these two months.","No hay facturas emitidas en estos dos meses.");chart.append(p);return;}
    const max=Math.max(1,...units.map(u=>u.consumption),...previous.units.map(u=>u.consumption));
    const legend=document.createElement("div");legend.className="chart-legend";
    const currentKey=document.createElement("span");currentKey.className="chart-key";currentKey.textContent=tr("Selected month","Mes seleccionado");
    const previousKey=document.createElement("span");previousKey.className="chart-key previous";previousKey.textContent=tr("Previous month","Mes anterior");
    legend.append(currentKey,previousKey);chart.append(legend);
    for(const unit of units){
      const old=lookup.get(unit.unit)?.consumption||0;
      const row=document.createElement("div");row.className="unit-chart-row";
      const label=document.createElement("div");label.className="unit-chart-label";
      const name=document.createElement("strong");name.textContent=tr("Condo ","Condo ")+unit.unit;
      const value=document.createElement("span");value.textContent=formatAmount(unit.consumption,1)+" kWh · "+formatUSD(unit.totalUSD);
      label.append(name,value);row.append(label);
      for(const [amount,isPrevious] of [[unit.consumption,false],[old,true]]){
        const line=document.createElement("div");line.className="compare-bar";
        const track=document.createElement("div");track.className="unit-chart-track";track.setAttribute("aria-hidden","true");
        const bar=document.createElement("div");bar.className="unit-chart-bar"+(isPrevious?" previous":"");bar.style.width=(amount/max*100)+"%";track.append(bar);
        const val=document.createElement("span");val.textContent=formatAmount(amount,1)+" kWh";val.setAttribute("aria-label",(isPrevious?tr("Previous month","Mes anterior"):tr("Selected month","Mes seleccionado"))+": "+val.textContent);
        line.append(track,val);row.append(line);
      }
      chart.append(row);
    }
  }
  function renderTrend(rows,month){
    $("trendTitle").textContent=tr("Consumption · last six months","Consumo · últimos seis meses");
    $("trendHint").textContent=tr("Issued invoices grouped by check-out month; ending in the selected month.","Cobros emitidos por mes de salida, hasta el mes seleccionado.");
    const series=electricityMonthSeries(rows,month),box=$("monthlyTrend");box.replaceChildren();
    const max=Math.max(1,...series.map(m=>m.consumption));
    for(const item of series){
      const row=document.createElement("div");row.className="trend-row"+(item.month===month?" selected":"");
      const label=document.createElement("strong");label.textContent=new Date(item.month+"-02T12:00:00").toLocaleDateString(tr("en-US","es-CR"),{month:"short",year:"numeric"});
      const track=document.createElement("div");track.className="unit-chart-track";track.setAttribute("aria-hidden","true");
      const bar=document.createElement("div");bar.className="unit-chart-bar";bar.style.width=(item.consumption/max*100)+"%";track.append(bar);
      const amount=document.createElement("span");amount.textContent=formatAmount(item.consumption,1)+" kWh";
      row.append(label,track,amount);box.append(row);
    }
  }
  function renderTariffTable(consumption){
    const rows=$("tariffRows");rows.replaceChildren();
    const blocks=reservationTariffBlocks();
    const chosen=Number.isFinite(consumption)&&consumption>0?blocks.findIndex(b=>consumption<=b[0]):-1;
    for(let i=0;i<blocks.length;i++){
      const [limit,rate,fixed]=blocks[i],lower=i?blocks[i-1][0]:0;
      const label=i===0?"0 – 140":limit===Infinity?"> "+lower:"> "+lower+" – "+limit;
      const row=document.createElement("tr");
      if(i===chosen){row.className="tariff-selected";row.setAttribute("aria-current","true");}
      for(const value of [label,formatCRC(rate/100),formatCRC(fixed/100)]){
        const cell=document.createElement("td");cell.textContent=value;row.append(cell);
      }
      rows.append(row);
    }
  }
  function currentSimulation(){
    const consumption=Number($("simConsumption").value),exchange=Number($("simExchange").value);
    const r=$("simConsumption").value!==""&&$("simExchange").value!==""?reservationEstimate(consumption,exchange):null;
    return r&&Number.isFinite(r.totalUSD)&&Number.isFinite(r.totalColones)?{...r,exchangeRate:exchange}:null;
  }
  function simulationRows(r){
    return [
      [tr("Block rate per kWh","Tarifa del bloque por kWh"),formatCRC(r.rateColones)],
      [tr("Energy","Energía"),formatCRC(r.energy)],
      [tr("Fixed charge","Cargo fijo"),formatCRC(r.fixed)],
      [tr("Public lighting (6%)","Alumbrado (6%)"),formatCRC(r.lighting)],
      [tr("Firefighters (2.25%)","Bomberos (2,25%)"),formatCRC(r.firefighters)],
      [tr("Electricity VAT","IVA electricidad"),formatCRC(r.electricityVat)],
      [tr("Service (10%)","Servicio (10%)"),formatCRC(r.service)],
      [tr("Service VAT (13%)","IVA servicio (13%)"),formatCRC(r.serviceVat)]
    ];
  }
  function renderSimulator(){
    const r=currentSimulation();
    $("simPrint").disabled=!r;
    const detail=$("simDetails");detail.replaceChildren();
    $("simUSD").textContent=r&&Number.isFinite(r.totalUSD)?formatUSD(r.totalUSD):"—";
    $("simCRC").textContent=r&&Number.isFinite(r.totalColones)?formatCRC(r.totalColones):"—";
    renderTariffTable(r?.consumption);
    if(!r||!Number.isFinite(r.totalUSD)){
      $("simNote").textContent=tr("Enter a positive consumption and a valid exchange rate. Nothing is saved.","Ingresá un consumo mayor a cero y un tipo de cambio válido. No se guarda ningún registro.");return;
    }
    const entries=simulationRows(r);
    for(const [label,value] of entries)detail.append(previewRow(label,value));
    $("simNote").textContent=tr("Reservation estimate. This simulation does not create an invoice or modify the history.","Estimación de reserva. Esta simulación no crea facturas ni modifica el historial.");
  }
  // The print report is generated only from simulator values; it does not save or edit invoices.
  const simPrintReport=document.createElement("section");
  simPrintReport.id="simPrintReport";
  simPrintReport.className="sim-print-report";
  document.body.append(simPrintReport);
  function reportElement(tag,content,className){
    const element=document.createElement(tag);
    if(content!==undefined)element.textContent=content;
    if(className)element.className=className;
    return element;
  }
  function renderSimulationReport(r){
    const head=reportElement("header",undefined,"sim-print-head");
    head.append(reportElement("small","MONTE CARLO CONDOMINIUMS"),
      reportElement("h1",tr("Electricity estimate","Estimación de electricidad")),
      reportElement("p",new Date().toLocaleDateString(tr("en-US","es-CR"),{year:"numeric",month:"long",day:"numeric"})));
    const inputs=reportElement("div",undefined,"sim-print-inputs");
    inputs.append(previewRow(tr("Estimated consumption","Consumo estimado"),formatAmount(r.consumption)+" kWh"),
      previewRow(tr("Exchange rate","Tipo de cambio"),"₡"+formatAmount(r.exchangeRate)+" / $1"));
    const details=reportElement("table",undefined,"sim-print-table");
    const caption=reportElement("caption",tr("Charge breakdown","Desglose de cargos"));
    details.append(caption);
    const tbody=reportElement("tbody");
    for(const [label,value] of simulationRows(r)){
      const row=reportElement("tr");
      const th=reportElement("th",label);th.scope="row";
      row.append(th,reportElement("td",value));tbody.append(row);
    }
    details.append(tbody);
    const totals=reportElement("div",undefined,"sim-print-totals");
    for(const [label,value] of [[tr("Total in dollars","Total en dólares"),formatUSD(r.totalUSD)],[tr("Total in colones","Total en colones"),formatCRC(r.totalColones)]]){
      const card=reportElement("div");card.append(reportElement("span",label),reportElement("strong",value));totals.append(card);
    }
    const note=reportElement("p",tr("Reservation estimate · reference rates 2025–2026. This simulation does not create an invoice or modify the history.","Estimación de reserva · tarifas de referencia 2025–2026. Esta simulación no crea facturas ni modifica el historial."),"sim-print-foot");
    simPrintReport.replaceChildren(head,inputs,details,totals,note);
  }
  function finishSimulationPrint(){document.body.classList.remove("sim-printing");}
  window.addEventListener("afterprint",finishSimulationPrint);
  $("simPrint").onclick=()=>{
    const r=currentSimulation();if(!r)return;
    renderSimulationReport(r);
    document.body.classList.add("sim-printing");
    try{window.print();}catch(error){finishSimulationPrint();alert(tr("Unable to open printing.","No se pudo abrir la impresión."));}
  };
  const appliancePresets=[
    ["ac","Air conditioning","Aires acondicionados",180],
    ["fridge","Refrigerator","Refrigerador",45],
    ["laundry","Washer / dryer","Lavadora / secadora",60],
    ["tv","TV and electronics","TV y electrónicos",35],
    ["lights","Lighting","Iluminación",30],
    ["other","Other equipment","Otros equipos",50]
  ];
  function renderApplianceChoices(){
    const checked=new Set([...$("applianceChoices").querySelectorAll("input:checked")].map(input=>input.value));
    $("applianceChoices").replaceChildren();
    for(const [id,en,es,kwh] of appliancePresets){
      const label=document.createElement("label");
      const input=document.createElement("input");input.type="checkbox";input.value=id;input.checked=checked.has(id);
      const title=document.createElement("span");title.textContent=tr(en,es)+" · ~"+kwh+" kWh";
      label.append(input,title);$("applianceChoices").append(label);
    }
  }
  $("applyAppliances").onclick=()=>{
    const selected=new Set([...$("applianceChoices").querySelectorAll("input:checked")].map(input=>input.value));
    const total=appliancePresets.reduce((n,[id,,,kwh])=>n+(selected.has(id)?kwh:0),0);
    $("simConsumption").value=total>0?String(total):"";renderSimulator();
  };
  for(const id of ["simConsumption","simExchange"]) $(id).addEventListener("input",renderSimulator);
  $("simClear").onclick=()=>{$("simConsumption").value="";$("applianceChoices").querySelectorAll("input").forEach(input=>input.checked=false);renderSimulator();};
  function localeTools(){
    $("staffQuickLabel").textContent=tr("Quick selection","Selección rápida");
    $("toolsTab").textContent=tr("Simulator","Simulador");
    $("toolsTitle").textContent=tr("Simulator and rates","Simulador y tarifas");
    $("simHeading").textContent=tr("Consumption simulator","Simulador de consumo");
    $("simHint").textContent=tr("Estimate electricity without saving an invoice.","Estimá el consumo sin guardar una factura.");
    $("simConsumptionLabel").textContent=tr("Consumption (kWh)","Consumo (kWh)");
    $("simExchangeLabel").textContent=tr("Exchange rate (₡ per $1)","Tipo de cambio (₡ por $1)");
    $("simTotalLabel").textContent=tr("Estimated total","Total estimado");
    $("simClear").textContent=tr("Clear","Limpiar");
    $("simPrint").textContent=tr("Print / PDF","Imprimir / PDF");
    $("tariffTableTitle").textContent=tr("Rates by block","Tarifas por bloques");
    $("tariffTableHint").textContent=tr("2025–2026 reference rates used by the reservation estimator.","Tarifas de referencia 2025–2026 utilizadas en la estimación de reservas.");
    $("tariffBlockLabel").textContent=tr("Consumption (kWh)","Consumo (kWh)");
    $("tariffRateLabel").textContent="₡/kWh";
    $("tariffFixedLabel").textContent=tr("Fixed charge","Cargo fijo");
    $("tariffNote").textContent=tr("The block rate applies to the full estimated consumption; lighting, firefighters, service and applicable VAT are added separately.","La tarifa del bloque se aplica a todo el consumo estimado; se agregan alumbrado, bomberos, servicio e IVA aplicable.");
    $("applianceTitle").textContent=tr("Appliance estimate","Estimación por electrodomésticos");
    $("applianceHint").textContent=tr("Illustrative monthly values; actual use varies. Select equipment and adjust the resulting consumption if necessary.","Valores mensuales orientativos; el consumo real varía. Seleccioná equipos y ajustá el consumo resultante si es necesario.");
    $("applyAppliances").textContent=tr("Use estimated consumption","Usar consumo estimado");
    renderApplianceChoices();syncStaffQuick();renderSimulator();
  }
  function localeUI() {
    renderTheme();
    $("exchangeDateLabel").textContent=tr("Exchange rate date","Fecha del tipo de cambio");
    $("payAmountLabel").textContent=tr("Received (USD)","Monto recibido (USD)");
    $("payDateLabel").textContent=tr("Payment date","Fecha de pago");
    $("payMethodLabel").textContent=tr("Payment method","Método de pago");
    $("payReferenceLabel").textContent=tr("Transaction reference (optional)","Referencia de transacción (opcional)");
    $("paySafetyHint").textContent=tr("Record a payment already received. Any reference you save in the public history is visible to others. Never enter card or account numbers.","Registrá un pago ya recibido. La referencia guardada en el historial público será visible para otros. Nunca ingresés números de tarjeta ni de cuenta bancaria.");
    $("payCancel").textContent=tr("Cancel","Cancelar");$("paySubmit").textContent=tr("Save payment","Guardar pago");
    $("previewEstimate").textContent=tr("View estimate without saving","Ver estimación sin guardar");
    $("historySearchLabel").textContent = tr("Search client, unit or reference", "Buscar cliente, unidad o referencia");
    $("historySearch").placeholder = tr("Name, unit or reference", "Nombre, unidad o referencia");
    $("historyMonthLabel").textContent = tr("Month", "Mes");
    $("historyStatusLabel").textContent = tr("Payment status", "Estado del cobro");
    const selected = $("historyStatus").value;
    $("historyStatus").innerHTML = [
      ["", tr("All statuses", "Todos los estados")],
      ["draft", tr("Draft", "Borrador")],
      ["pending", tr("Pending", "Pendiente")],
      ["sent", tr("Sent", "Enviado")],
      ["partial",tr("Partial payment","Pago parcial")],
      ["paid", tr("Paid", "Pagado")],
    ].map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
    $("historyStatus").value = selected;
    $("reportHeading").textContent = tr("Monthly report", "Reporte mensual");
    $("reportHint").textContent = tr("Uses the month selected above. Download an Excel workbook.", "Usa el mes seleccionado arriba. Descargá el archivo de Excel.");
    $("downloadMonthly").textContent = tr("Download Excel", "Descargar Excel");
    $("publicInvoiceNotice").textContent = tr("Public invoices: anyone can see the information you save, including names, dates and amounts. Enter only information you are authorized to publish.", "Facturas públicas: cualquier persona puede ver los datos que guardés, incluidos nombres, fechas y montos. Ingresá solo información que estés autorizada a publicar.");
    $("publicPreviewNotice").textContent = tr("Saving this invoice makes its billing details publicly visible.", "Al guardar, los datos de este cobro serán públicos.");
    $("electricLogin").textContent = tr("Sign in with Google", "Iniciar sesión con Google");
    $("electricImport").textContent = window.electricCloud?.localPending
      ? tr("Sync pending changes", "Sincronizar cambios pendientes")
      : tr("Publish previous invoices", "Publicar facturas anteriores");
    $("electricLogout").textContent = tr("Sign out of Google", "Cerrar sesión de Google");
    $("previewDraft").textContent = tr("Save draft", "Guardar borrador");
    localeTools();
    renderOverview();
    updateCloudControls();
    syncRateFields();
    if(activeRecord)renderResult(activeRecord);
  }
  function updateCloudControls() {
    const cloud = window.electricCloud;
    const signed = !!cloud?.uid && !cloud?.anonymous;
    const privateMode=!!cloud?.privateMode;
    $("historyAccessRequired").hidden=!cloud?.requiresLogin;
    $("historyAccessMessage").textContent=tr("Sign in to access the staff history.","Ingresá para consultar el historial del personal.");
    $("cloudHeading").textContent=tr("Google account","Cuenta de Google");
    $("accountSession").textContent=signed?tr("Signed in","Sesión iniciada")+(cloud.displayName?" · "+cloud.displayName:""):tr("Not signed in with Google","Sin sesión de Google");
    $("accountPurpose").textContent=tr("Use your Google account to recover previous invoices or edit those linked to your account.","Usá tu cuenta de Google para recuperar facturas anteriores o modificar las que están vinculadas con tu cuenta.");
    $("publicInvoiceNotice").textContent=privateMode?tr("The calculator is public. Only authorized staff can save or view shared invoices.","La calculadora es pública. Solo el personal autorizado puede guardar o consultar cobros."):tr("Public invoices: anyone can see saved billing information.","Facturas públicas: cualquier persona puede consultar los datos guardados.");
    $("publicPreviewNotice").textContent=privateMode?tr("Saved invoices are available only to authorized staff.","Los cobros guardados solo están disponibles para el personal autorizado."):tr("Saving this invoice makes its billing details publicly visible.","Al guardar, los datos de este cobro serán públicos.");
    $("electricLogin").textContent=tr("Sign in with Google","Iniciar sesión con Google");
    updateAdminControls();
    const badge=$("headerCloudStatus");
    let state="connecting",label=tr("Connecting…","Conectando…");
    if(cloud?.localPending){state="pending";label=tr("Sync pending","Por sincronizar");}
    else if(cloud?.connected){state="connected";label="";}
    else if(cloud?.status){state="offline";label=tr("No connection","Sin conexión");}
    badge.hidden=state==="connected"||state==="connecting";
    badge.dataset.state=state;badge.textContent=badge.hidden?"":label;badge.title=badge.hidden?"":label;
    $("historyStorage").textContent=privateMode?tr("Only authorized staff can view this history.","Solo el personal autorizado puede consultar el historial."):tr("The invoice history is public and can be viewed without signing in.","El historial de facturas es público y se puede consultar sin iniciar sesión.");
    $("electricImport").textContent = cloud?.localPending
      ? tr("Sync pending changes", "Sincronizar cambios pendientes")
      : tr("Publish previous invoices", "Publicar facturas anteriores");
    $("electricLogin").hidden = signed;
    $("electricLogout").hidden = !signed;
    $("electricImport").hidden = !cloud?.historyReady || !cloud?.uid || !cloud?.connected || (!cloud?.localPending && !cloud?.importable()?.length);
    document.querySelector(".history-head .btn-danger").hidden=true;
    const note=$("electricCloudStatus"),status=cloud?.status||"";
    let message="";
    // Keep actionable feedback, without displaying technical identifiers or routine connection messages.
    if(/Sign-in was not completed|No se completó el ingreso|Online sign-in unavailable|No se puede ingresar en línea/i.test(status))
      message=tr("Sign-in could not be completed. Try again with your Google account.","No se pudo iniciar sesión. Intentá nuevamente con tu cuenta de Google.");
    else if(/Import paused|Importación pausada/i.test(status))
      message=tr("Previous invoices could not be imported. Try again.","No se pudieron recuperar las facturas anteriores. Intentá nuevamente.");
    else if(/Previous invoices published|Facturas anteriores publicadas/i.test(status))
      message=tr("Previous invoices were added to the shared history.","Las facturas anteriores se agregaron al historial compartido.");
    else if(cloud?.localPending)
      message=tr("Changes are pending. Wait for them to sync before switching accounts or closing this page.","Hay cambios pendientes de guardar. Esperá a que se sincronicen antes de cambiar de cuenta o cerrar esta página.");
    else if(cloud?.requiresLogin)
      message=tr("Sign in with an authorized account to view invoices.","Iniciá sesión con una cuenta autorizada para consultar las facturas.");
    else if(!cloud?.historyReady)
      message=status?tr("The invoice history is not available right now. Check your connection or sign in again.","El historial no está disponible por ahora. Revisá la conexión o iniciá sesión nuevamente."):tr("Loading invoice history…","Cargando historial de facturas…");
    else if(!cloud?.connected)
      message=tr("The connection is interrupted. The displayed invoices may be out of date.","Se interrumpió la conexión. Las facturas mostradas pueden estar desactualizadas.");
    note.hidden=!message;note.textContent=message;

  }
  window.electricityRefreshUI = () => { localeUI(); renderHistory(); };
  const originalSetLanguage = setLanguage;
  setLanguage = function (lang) { originalSetLanguage(lang); window.electricityRefreshUI(); };
  $("exchangeDate").value=localDate();
  $("overviewMonth").value = localDate().slice(0,7);
  $("overviewMonth").addEventListener("change",renderOverview);
  $("overviewNew").onclick = () => showPage("calculator",document.querySelector('.tab-btn[onclick*="calculator"]'));
  $("overviewHistory").onclick = () => showPage("history",document.querySelector('.tab-btn[onclick*="history"]'));
  localeUI();

  function error(en, es, id) {
    alert(tr(en, es));
    if (id) $(id)?.focus();
  }
  function inputNumber(id) { return Number($(id).value); }
  function previousInvoice() { return editingId==null?null:getHistory().find(item=>String(item.id)===String(editingId)); }
  function usesLegacyRate() { const old=previousInvoice(); return !!old && !isReservationEstimate(old); }
  function updateMeterAlert(){
    const a=$("prevReading"),b=$("currReading"),notice=$("meterAlert");
    const prev=Number(a.value),curr=Number(b.value);
    const invalidInitial=a.value!==""&&(!Number.isFinite(prev)||prev<0);
    const invalidFinal=b.value!==""&&(!Number.isFinite(curr)||curr<0||(a.value!==""&&curr<prev));
    const equal=a.value!==""&&b.value!==""&&prev===curr&&!usesLegacyRate();
    [a,b].forEach(el=>el.removeAttribute("aria-invalid"));
    if(invalidInitial)a.setAttribute("aria-invalid","true");
    if(invalidFinal||equal)b.setAttribute("aria-invalid","true");
    a.setAttribute("aria-describedby","meterAlert");b.setAttribute("aria-describedby","meterAlert");
    notice.hidden=!(invalidInitial||invalidFinal||equal);
    notice.textContent=invalidInitial?tr("The initial reading must be zero or greater.","La lectura de entrada debe ser cero o mayor."):
      invalidFinal?tr("The final reading must be at least the initial reading.","La lectura de salida no puede ser menor que la de entrada."):
      equal?tr("Enter a final reading greater than the initial reading.","Ingresá una lectura de salida mayor que la de entrada."):"";
  }
  function syncRateFields() {
    syncStaffQuick();updateMeterAlert();
    const legacy=usesLegacyRate();
    $("rateColones").readOnly=!legacy;
    $("vatRate").readOnly=!legacy;
    document.querySelector('label[for="rateColones"]').textContent=legacy?tr("Rate per kWh (₡)","Tarifa por kWh (₡)"):tr("Block rate per kWh (₡)","Tarifa del bloque (₡/kWh)");
    document.querySelector('label[for="vatRate"]').textContent=legacy?tr("VAT (%)","IVA (%)"):tr("Electricity VAT (%)","IVA electricidad (%)");
    document.querySelector("#rates .info-box").textContent=legacy
      ?tr("Editing a previous invoice: its original manual calculation is retained.","Editando un cobro anterior: se conserva su cálculo manual original.")
      :tr("Reservation estimate (2025–2026 reference rates). Includes fixed charge, lighting 6%, firefighters 2.25%, 10% service and applicable VAT. Exchange rate is editable.",
          "Estimación de reserva (tarifas de referencia 2025–2026). Incluye cargo fijo, alumbrado 6%, bomberos 2,25%, servicio 10% e IVA aplicable. El tipo de cambio se puede editar.");
    if(legacy) return;
    const valid=$("prevReading").value!=="" && $("currReading").value!=="" && inputNumber("prevReading")>=0;
    const estimate=valid?reservationEstimate(inputNumber("currReading")-inputNumber("prevReading")):null;
    $("rateColones").value=estimate?estimate.rateColones.toFixed(2):"";
    $("vatRate").value=estimate?String(estimate.vatRate):"";
  }
  for (const id of ["prevReading","currReading"]) $(id).addEventListener("input",syncRateFields);
  function makeDraft() {
    const clientName = $("clientName").value.trim(), unitNumber = $("unitNumber").value.trim();
    const checkIn = $("checkIn").value, checkOut = $("checkOut").value;
    const prevReading = inputNumber("prevReading"), currReading = inputNumber("currReading");
    const exchangeRate = inputNumber("exchangeRate"), previous=previousInvoice(), legacy=usesLegacyRate();
    if (!clientName) { error("Enter a client name.", "Ingresá el nombre del cliente.", "clientName"); return null; }
    if (!unitNumber) { error("Enter a unit number.", "Ingresá el número de unidad.", "unitNumber"); return null; }
    if (!checkIn || !checkOut) { error("Enter both stay dates.", "Ingresá las fechas de entrada y salida.", !checkIn ? "checkIn" : "checkOut"); return null; }
    if (checkOut < checkIn) { error("Check-out cannot be before check-in.", "La salida no puede ser anterior a la entrada.", "checkOut"); return null; }
    if ($("prevReading").value === "" || $("currReading").value === "" ||
        !Number.isFinite(prevReading) || !Number.isFinite(currReading) || prevReading < 0 || currReading < prevReading) {
      updateMeterAlert();
      error("The final reading cannot be lower than the initial reading. Check both readings.", "La lectura de salida no puede ser menor que la de entrada. Revisá ambas lecturas.", "currReading"); return null;
    }
    if ($("exchangeRate").value === "" || !Number.isFinite(exchangeRate) || exchangeRate <= 0) {
      error("Enter a valid exchange rate.", "Ingresá un tipo de cambio válido.", "exchangeRate"); return null;
    }
    let consumption, rateColones, vatRate, subtotalColones, vatAmount,totalColones,totalUSD;
    if(legacy){
      rateColones=inputNumber("rateColones");vatRate=inputNumber("vatRate");
      if ($("rateColones").value === "" || !Number.isFinite(rateColones) || rateColones <= 0) {
        error("Enter a valid rate per kWh.", "Ingresá una tarifa por kWh válida.", "rateColones"); return null;
      }
      if ($("vatRate").value === "" || !Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100) {
        error("Enter a VAT percentage between 0 and 100.", "Ingresá un IVA entre 0 y 100.", "vatRate"); return null;
      }
      consumption=currReading-prevReading;subtotalColones=consumption*rateColones;
      vatAmount=subtotalColones*vatRate/100;totalColones=subtotalColones+vatAmount;totalUSD=totalColones/exchangeRate;
    }else{
      const estimate=reservationEstimate(currReading-prevReading,exchangeRate);
      if(!estimate){error("Enter a positive consumption to estimate the stay.","Ingresá un consumo mayor a cero para estimar la reserva.","currReading");return null;}
      ({consumption,rateColones,vatRate,subtotalColones,vatAmount,totalColones,totalUSD}=estimate);
    }
    if(![consumption,subtotalColones,vatAmount,totalColones,totalUSD].every(Number.isFinite)){
      error("Check the readings and exchange rate.","Revisá las lecturas y el tipo de cambio.");return null;
    }
    return {
      ...(previous||{}),
      id: previous?.id ?? ((globalThis.crypto?.randomUUID?.() || String(Date.now()))+"-estimate26"),
      ownerUid: previous?.ownerUid || window.electricCloud?.uid || "",
      clientName, unitNumber, checkIn, checkOut, prevReading, currReading,
      rateColones, exchangeRate, vatRate, consumption, subtotalColones, vatAmount,
      ...(canAdminSave()&&$("exchangeDate").value?{exchangeDate:$("exchangeDate").value}:{}),
      totalColones, totalUSD,
      preparedName: $("preparedName").value.trim(), preparedTitle: $("preparedTitle").value.trim(),
      status: previous?.status || "pending", paidAt: previous?.paidAt || "",
      ...(invoicePaymentMethodValid(previous?.paymentMethod)?{paymentMethod:previous.paymentMethod}:{}),
      workflow: previous?.workflow || "issued",
      date: previous?.date || new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
  }
  function duplicateOf(record) {return findDuplicateInvoice(record,getHistory());}
  function approveDuplicate(record){
    const duplicate=duplicateOf(record);
    if(!duplicate)return true;
    return confirm(tr("A saved invoice already exists for this unit and stay ("+invoiceReference(duplicate)+"). Save another anyway?",
      "Ya existe un cobro para esta unidad y estadía ("+invoiceReference(duplicate)+"). ¿Querés guardar otro de todas formas?"));
  }
  function previewRow(label, value) {
    const row = document.createElement("div");
    const l = document.createElement("span"), v = document.createElement("strong");
    l.textContent = label; v.textContent = value;
    row.append(l, v); return row;
  }
  calculate = function () {
    const record = makeDraft(); if (!record) return;
    previewRecord = record;previewBaseVersion=String(previousInvoice()?.updatedAt||previousInvoice()?.date||"");
    $("previewEyebrow").textContent = tr("REVIEW BEFORE SAVING", "REVISÁ ANTES DE GUARDAR");
    $("previewTitle").textContent = tr("Invoice preview", "Vista previa del cobro");
    $("previewBack").textContent = tr("Back to form", "Volver al formulario");
    $("previewSave").textContent = editingId ? tr("Issue / save changes", "Emitir / guardar cambios") : tr("Issue invoice", "Emitir factura");
    $("previewDraft").textContent = tr("Save draft", "Guardar borrador");
    $("previewGrid").replaceChildren(
      previewRow(tr("Invoice reference","Referencia del cobro"),invoiceReference(record)),
      previewRow(tr("Client", "Cliente"), record.clientName),
      ...(record.preparedName?[previewRow(tr("Prepared by","Preparado por"),record.preparedName)]:[]),
      previewRow(tr("Unit", "Unidad"), record.unitNumber),
      previewRow(tr("Stay", "Estadía"), formatDate(record.checkIn) + " – " + formatDate(record.checkOut)),
      previewRow(tr("Meter readings", "Lecturas"), record.prevReading.toFixed(2) + " → " + record.currReading.toFixed(2) + " kWh"),
      previewRow(tr("Consumption", "Consumo"), record.consumption.toFixed(2) + " kWh"),
      previewRow(tr("Rate per kWh", "Tarifa por kWh"), "₡" + record.rateColones.toFixed(2)),
      ...reservationChargeRows(record).map(([label,amount])=>previewRow(label,"₡"+amount.toFixed(2))),
      previewRow(invoiceSubtotalLabel(record),"₡"+record.subtotalColones.toFixed(2)),
      previewRow(invoiceVatLabel(record),"₡"+record.vatAmount.toFixed(2)),
      previewRow(tr("Exchange rate", "Tipo de cambio"), "₡" + record.exchangeRate.toFixed(2)),
      previewRow(tr("Total CRC", "Total en colones"), "₡" + record.totalColones.toFixed(2)),
      previewRow(tr("Total USD", "Total en dólares"), "$" + record.totalUSD.toFixed(2)),
    );
    const duplicate = duplicateOf(record);
    $("duplicateWarning").hidden = !duplicate;
    $("duplicateWarning").textContent = duplicate
      ? tr("Possible duplicate: "+invoiceReference(duplicate)+". Review this invoice before saving.","Posible duplicado: "+invoiceReference(duplicate)+". Revisá ese cobro antes de guardar.") : "";
    $("invoicePreview").showModal();
  };
  $("previewClose").onclick = $("previewBack").onclick = () => $("invoicePreview").close();
  $("invoicePreview").addEventListener("click", (event) => {
    if (event.target === $("invoicePreview")) $("invoicePreview").close();
  });
  function savePreview(asDraft) {
    if (!previewRecord) return;
    if(!window.electricCloud?.readyForSave){error("Sign in with an authorized account to save.","Ingresá con una cuenta autorizada para guardar.");return;}
    if (editingId != null && !window.electricCloud?.canEdit(getHistory().find(r=>String(r.id)===String(editingId)))) {
      error("Only the author or an administrator can edit this invoice.", "Solo quien creó el cobro o un administrador puede editarlo."); return;
    }
    const who=operator()||previewRecord.preparedName;
    if(canAdminSave()&&!who){error("Enter the staff member preparing the invoice.","Ingresá el nombre de quien prepara el cobro.","preparedName");return;}
    const item = adminAudit({...previewRecord, workflow:asDraft ? "draft" : "issued"},previousInvoice(),who);
    if (isClosed(monthOf(item))) {
      error("This month is closed. Reopen it before saving.", "Este mes está cerrado. Reabrilo antes de guardar.");
      return;
    }
    if(!approveDuplicate(item))return;
    if(editingId!==null&&String(previousInvoice()?.updatedAt||previousInvoice()?.date||"")!==previewBaseVersion){error("This invoice changed. Reopen it to edit the latest version.","El cobro cambió. Volvé a abrirlo para editar la versión más reciente.");return;}
    const history = getHistory().filter((r) => String(r.id) !== String(item.id));
    history.unshift(item);
    write(history);
    window.electricCloud?.change({kind:"upsert", record:item, ...(canAdminSave()?{expectedVersion:previewBaseVersion}:{})});
    activeRecord = item; previewRecord = null; editingId = null;
    $("invoicePreview").close();
    $("workflowNote").hidden = true;
    syncRateFields();
    if (asDraft) {
      $("resultPanel").classList.remove("visible");
      $("historyMonth").value=monthOf(item);$("historyStatus").value="draft";$("historySearch").value="";expandedHistoryId=String(item.id);
      showPage("history",document.querySelector('.tab-btn[onclick*="history"]'));
      renderHistory();
    } else {
      renderResult(item);
      $("resultPanel").classList.add("visible");
      $("resultPanel").scrollIntoView({behavior:"smooth", block:"start"});
    }
  }
  $("previewSave").onclick = () => savePreview(false);
  $("previewDraft").onclick = () => savePreview(true);
  $("previewEstimate").onclick=()=>{if(!previewRecord)return;activeRecord={...previewRecord,workflow:"issued"};previewRecord=null;$("invoicePreview").close();renderResult(activeRecord);$("resultPanel").classList.add("visible");$("resultPanel").scrollIntoView({behavior:"smooth",block:"start"});};
  buildCurrentRecord = () => activeRecord;
  clearForm = function () {
    originalClearForm();
    editingId = null; activeRecord = null; previewRecord = null;$("exchangeDate").value=localDate();
    $("workflowNote").hidden = true;
    syncRateFields();
  };

  function renderResult(r) {
    $("rInvoiceReference").textContent=tr("Reference: ","Referencia: ")+invoiceShortReference(r);$("rInvoiceReference").title=invoiceReference(r);
    $("rClientName").textContent = r.clientName;
    $("rUnit").textContent = r.unitNumber;
    $("rPeriod").textContent = formatDate(r.checkIn) + " – " + formatDate(r.checkOut);
    $("rConsumption").textContent = r.consumption.toFixed(2) + " kWh";
    $("rRate").textContent = "₡" + r.rateColones.toLocaleString("en-US",{minimumFractionDigits:2});
    $("rSubtotal").textContent = "₡" + r.subtotalColones.toLocaleString("en-US",{minimumFractionDigits:2});
    $("rSubtotal").previousElementSibling.textContent=invoiceSubtotalLabel(r);
    $("rVatLabel").textContent = invoiceVatLabel(r);
    $("rVat").textContent = "₡" + r.vatAmount.toLocaleString("en-US",{minimumFractionDigits:2});
    $("rTotalColones").textContent = "₡" + r.totalColones.toLocaleString("en-US",{minimumFractionDigits:2});
    $("rExchange").textContent = "₡" + r.exchangeRate.toLocaleString("en-US") + " = $1.00";
    $("rTotalUSD").textContent = "$" + r.totalUSD.toFixed(2);
  }

  function editRecord(id) {
    const r = getHistory().find((item) => String(item.id) === String(id));
    if (!r) return;
    if (!window.electricCloud?.canEdit(r)) { error("This invoice belongs to another user.", "Esta factura pertenece a otro usuario."); return; }
    if (isClosed(monthOf(r))) { error("This month is closed.", "Este mes está cerrado."); return; }
    if(invoicePaymentSummary(r).receivedCents>0){error("Invoices with recorded payments cannot be recalculated.","Los cobros con pagos registrados no se pueden recalcular.");return;}
    editingId = r.id; activeRecord = null;$("exchangeDate").value=r.exchangeDate||"";
    for (const key of ["clientName","unitNumber","checkIn","checkOut","prevReading","currReading",
                       "rateColones","exchangeRate","vatRate","preparedName","preparedTitle"]) {
      if ($(key)) $(key).value = r[key] ?? "";
    }
    updateConsumption();syncRateFields();
    $("resultPanel").classList.remove("visible");
    $("workflowNote").hidden = false;
    $("workflowNote").textContent = tr("Editing a saved invoice. Calculate to review and save the changes, or Clear to cancel.",
      "Estás editando una factura. Tocá Calcular para revisar y guardar los cambios, o Limpiar para cancelar.");
    showPage("calculator", document.querySelector('.tab-btn[onclick*="calculator"]'));
    $("billing").scrollIntoView({behavior:"smooth", block:"start"});
  }
  function duplicateRecord(id) {
    const r=getHistory().find((item)=>String(item.id)===String(id)); if (!r) return;
    editingId=null;activeRecord=null;previewRecord=null;$("exchangeDate").value=localDate();
    for (const key of ["clientName","unitNumber","rateColones","exchangeRate","vatRate","preparedName","preparedTitle"]) {
      if ($(key)) $(key).value=r[key]??"";
    }
    for (const key of ["checkIn","checkOut","prevReading","currReading","consumption"]) if ($(key)) $(key).value="";
    syncRateFields();
    $("resultPanel").classList.remove("visible");
    $("workflowNote").hidden=false;
    $("workflowNote").textContent=tr("A new invoice was prepared from the previous one. Enter new dates and meter readings.",
      "Se preparó un cobro nuevo con los datos anteriores. Ingresá las fechas y lecturas nuevas.");
    showPage("calculator",document.querySelector('.tab-btn[onclick*="calculator"]'));
    $("checkIn").focus();
  }
  function issueDraft(id) {
    const r=getHistory().find((item)=>String(item.id)===String(id));
    if (!r || r.workflow!=="draft" || isClosed(monthOf(r))) return;
    if(!approveDuplicate(r))return;
    if (!confirm(tr("Issue this invoice? You can still edit it until the month is closed.",
      "¿Emitir esta factura? Podrás editarla mientras el mes siga abierto."))) return;
    updateRecord(id,{workflow:"issued"});
  }
  function updateRecord(id, patch, who=operator()) {
    const current = getHistory();
    const old = current.find((r) => String(r.id) === String(id)); if (!old || !window.electricCloud?.canEdit(old)) return;
    if (isClosed(monthOf(old))) { error("This month is closed.", "Este mes está cerrado."); return; }
    const record = adminAudit({...old, ...patch, updatedAt:new Date().toISOString()},old,who||old.preparedName);
    if((!invoicePaymentSummary(record).receivedCents&&record.status!=="paid")||!invoicePaymentMethodValid(record.paymentMethod))delete record.paymentMethod;
    write(current.map((r) => String(r.id) === String(id) ? record : r));
    window.electricCloud?.change({kind:"upsert", record, ...(canAdminSave()?{expectedVersion:String(old.updatedAt||old.date||"")}:{})});
  }
  deleteHistoryItem = function (id) {
    const item=getHistory().find((r)=>String(r.id)===String(id));
    if (!item || !window.electricCloud?.canEdit(item)) return;
    if (item && isClosed(monthOf(item))) { error("This month is closed.", "Este mes está cerrado."); return; }
    if(invoicePaymentSummary(item).receivedCents>0){error("Invoices with recorded payments cannot be deleted.","Los cobros con pagos registrados no se pueden eliminar.");return;}
    if (!confirm(tr("Delete this invoice?","¿Eliminar esta factura?"))) return;
    write(getHistory().filter((r) => String(r.id) !== String(id)));
    window.electricCloud?.change({kind:"delete", id});
  };
  clearHistory = function () {
    error("Bulk deletion is disabled for the public history.", "El borrado masivo está deshabilitado para proteger el historial público.");
  };

  function renderOverview() {
    const month=$("overviewMonth")?.value || new Date().toLocaleDateString("sv-SE").slice(0,7);
    const all=getHistory(),rows=all.filter((r)=>monthOf(r)===month);
    const series=electricityMonthSeries(all,month,2);
    const previousRows=all.filter(r=>monthOf(r)===series[0]?.month);
    renderMonthStats(rows,previousRows);renderTrend(all,month);
    const draft=rows.filter((r)=>r.workflow==="draft");
    const pending=rows.filter((r)=>["pending","partial"].includes(paymentStage(r)));
    const sent=rows.filter((r)=>paymentStage(r)==="sent");
    const paid=rows.filter((r)=>paymentStage(r)==="paid");
    const cards=$("overviewCards");if(!cards)return;
    $("overviewTitle").textContent=tr("Electricity overview","Resumen de electricidad");
    $("overviewSubtitle").textContent=tr("Invoices and tasks for the selected month.","Facturas y tareas del mes seleccionado.");
    $("overviewMonthLabel").textContent=tr("Month","Mes");
    $("overviewNew").textContent=tr("+ New invoice","+ Nuevo cobro");
    $("overviewTasksTitle").textContent=tr("To review","Por atender");
    $("overviewTasksHint").textContent=tr("Drafts and invoices awaiting payment.","Borradores y facturas pendientes de pago.");
    $("overviewHistory").textContent=tr("View history","Ver historial");
    $("closeTitle").textContent=tr("Monthly close","Cierre mensual");
    const items=[
      [tr("Drafts","Borradores"),draft.length,"draft"],
      [tr("Pending","Pendientes"),pending.length,"pending"],
      [tr("Sent","Enviadas"),sent.length,"sent"],
      [tr("Paid","Pagadas"),paid.length,"paid"],
    ];
    cards.replaceChildren();
    for(const [label,count,status] of items){
      const button=document.createElement("button");button.type="button";button.className="electric-overview-card";button.dataset.stage=status;
      const small=document.createElement("span");small.textContent=label;
      const strong=document.createElement("strong");strong.textContent=String(count);
      const arrow=document.createElement("span");arrow.textContent=tr("View invoices →","Ver facturas →");
      button.append(small,strong,arrow);
      button.onclick=()=>{
        $("historyMonth").value=month;$("historyStatus").value=status;
        showPage("history",document.querySelector('.tab-btn[onclick*="history"]'));
        renderHistory();
      };cards.append(button);
    }
    const tasks=$("overviewTasks");tasks.replaceChildren();
    const open=[...draft,...pending,...sent].sort((a,b)=>String(b.updatedAt||b.date||"").localeCompare(String(a.updatedAt||a.date||""))).slice(0,6);
    if(!open.length){const p=document.createElement("p");p.className="overview-empty";
      p.textContent=tr("Nothing to review this month.","No hay cobros por atender en este mes.");tasks.append(p);}
    for(const item of open){
      const button=document.createElement("button");button.type="button";button.className="overview-task";
      const title=document.createElement("strong");title.textContent=(item.clientName||"—")+" · #"+(item.unitNumber||"—");
      const meta=document.createElement("span");meta.textContent=(item.workflow==="draft"?tr("Draft","Borrador"):item.status==="sent"?tr("Sent","Enviado"):tr("Pending","Pendiente"))+" · $"+invoicePaymentSummary(item).balanceUSD.toFixed(2);
      button.append(title,meta);button.onclick=()=>{
        $("historyMonth").value=month;$("historyStatus").value="";
        $("historySearch").value=item.unitNumber||item.clientName||"";expandedHistoryId=String(item.id);
        showPage("history",document.querySelector('.tab-btn[onclick*="history"]'));
      };tasks.append(button);
    }
    const closed=isClosed(month);
    $("closeStatus").textContent=closed
      ? tr("Closed on ","Cerrado el ")+new Date(closures().find((c)=>c.month===month).closedAt).toLocaleString(getLanguage()==="es"?"es-CR":"en-US")
      : tr("Open month · invoices can be edited.","Mes abierto · se pueden editar los cobros.");
    $("closeHint").textContent=closed
      ? tr("Reopen the month to make corrections.","Reabrí el mes si necesitás corregir algo.")
      : tr("Review the report before closing. Editing and deleting invoices will be blocked.","Revisá el reporte antes de cerrar. Se bloqueará la edición y eliminación de facturas.");
    $("closeMonthButton").textContent=closed ? tr("Reopen month","Reabrir mes") : tr("Close month","Cerrar mes");
    $("closeMonthButton").disabled=!window.electricCloud?.admin;
    if (!window.electricCloud?.admin) $("closeHint").textContent=tr("Only the administrator can close or reopen months.", "Solo un administrador puede cerrar o reabrir meses.");
  }
  $("closeMonthButton").onclick=()=>{
    if (!window.electricCloud?.admin) return;
    const month=$("overviewMonth").value;
    if(!/^\d{4}-\d{2}$/.test(month)) { error("Select a month.","Elegí un mes.","overviewMonth");return; }
    const marker=closures().find((item)=>item.month===month);
    if(marker){
      if(!confirm(tr("Reopen this month and allow changes?","¿Reabrir este mes y permitir cambios?")))return;
      writeAll(rawHistory().filter((item)=>String(item.id)!==String(marker.id)));
      window.electricCloud?.change({kind:"delete",id:marker.id});
    } else {
      const open=getHistory().filter((item)=>monthOf(item)===month && item.workflow==="draft").length;
      const prompt=tr("Close this month? "+open+" drafts remain. Editing and deleting invoices for this month will be blocked.",
        "¿Cerrar este mes? Quedan "+open+" borradores. Se bloqueará la edición y eliminación de sus facturas.");
      if(!confirm(prompt))return;
      const record={id:"__electric_close__"+month,kind:"month-close",month,closedAt:new Date().toISOString()};
      writeAll([...rawHistory().filter((item)=>String(item.id)!==record.id),record]);
      window.electricCloud?.change({kind:"upsert",record});
    }
  };
  function publishForUnified() {
    if (window.electricCloud?.privateMode || window.parent === window || new URLSearchParams(location.search).get("embed") !== "1") return;
    const records = getHistory().map((r) => ({
      id:String(r.id), clientName:String(r.clientName||""), unitNumber:String(r.unitNumber||""),
      checkIn:String(r.checkIn||""), checkOut:String(r.checkOut||""),
      workflow:r.workflow==="draft"?"draft":"issued", status:String(r.status||"pending"),
      totalUSD:Number(r.totalUSD||0)
    }));
    window.parent.postMessage({type:"monte-carlo-electricity-records",records},location.origin);
  }
  // Build the full controls only when a row is expanded. Closed rows stay compact.
  function buildHistoryInvoiceDetails(r,panel) {
      const details = document.createElement("div"); details.className = "invoice-details";
      details.append(
        previewRow(tr("Consumption", "Consumo"), Number(r.consumption || 0).toFixed(2) + " kWh"),
        previewRow(tr("Total CRC", "Total en colones"), "₡" + Number(r.totalColones || 0).toLocaleString("en-US",{minimumFractionDigits:2})),
        previewRow(tr("Generated", "Generada"), new Date(r.date || Date.now()).toLocaleDateString(getLanguage()==="es"?"es-CR":"en-US"))
      );
      if(r.preparedName)details.append(previewRow(tr("Prepared by","Preparado por"),r.preparedName));
      const money=invoicePaymentSummary(r);
      if(money.paid)details.append(previewRow(tr("Payment method","Método de pago"),invoicePaymentMethodLabel(r.paymentMethod)));
      if(r.exchangeDate)details.append(previewRow(tr("Rate date","Fecha del tipo de cambio"),formatDate(r.exchangeDate)));
      if(r.createdBy||r.preparedName)details.append(previewRow(tr("Created by","Creado por"),r.createdBy||r.preparedName));
      if(r.updatedBy)details.append(previewRow(tr("Last change by","Último cambio por"),r.updatedBy+" · "+new Date(r.updatedAt).toLocaleString(tr("en-US","es-CR"),{timeZone:"America/Costa_Rica"})));
      if(r.paymentReference)details.append(previewRow(tr("Payment reference","Referencia de pago"),r.paymentReference));
      if(r.workflow!=="draft"){
        details.append(previewRow(tr("Received","Monto recibido"),formatUSD(money.receivedUSD)),previewRow(tr("Outstanding","Saldo pendiente"),formatUSD(money.balanceUSD)));
        if(money.entries.length){const panel=document.createElement("details");panel.className="payment-ledger-history";const heading=document.createElement("summary");heading.textContent=tr("Recorded payments","Abonos registrados")+" ("+money.entries.length+")";panel.append(heading);
        for(const p of money.entries){const row=document.createElement("div");row.className="ledger-row";row.textContent=[formatDate(p.date),formatUSD(p.cents/100),invoicePaymentMethodLabel(p.method),p.reference,p.by].filter(Boolean).join(" · ");panel.append(row)}details.append(panel);}
      }
      const editable=!!window.electricCloud?.canEdit(r) && !isClosed(monthOf(r));
      const payment = document.createElement("div"); payment.className = "payment-controls";
      if(!canAdminSave()&&!money.entries.length){
      const statusLabel = document.createElement("label"); statusLabel.textContent = tr("Payment status", "Estado del cobro");
      const statusSelect = document.createElement("select");
      [["pending",tr("Pending","Pendiente")],["sent",tr("Sent","Enviado")],["paid",tr("Paid","Pagado")]]
        .forEach(([value,label]) => statusSelect.add(new Option(label,value)));
      statusSelect.value = r.status || "pending";
      statusSelect.disabled = r.workflow === "draft" || !editable;
      const draftKey=String(r.id),draftPayment=editable&&r.status!=="paid"?paymentDrafts.get(draftKey):null;
      const dateLabel = document.createElement("label"); dateLabel.textContent = tr("Payment date", "Fecha de pago");
      const paidInput = document.createElement("input"); paidInput.type = "date"; paidInput.value = draftPayment?.date||r.paidAt||"";
      paidInput.setAttribute("aria-label", tr("Payment date", "Fecha de pago"));
      paidInput.disabled = r.workflow === "draft" || !editable;
      const methodLabel=document.createElement("label");methodLabel.textContent=tr("Payment method","Método de pago");
      const methodSelect=document.createElement("select");
      methodSelect.add(new Option(tr("Select payment method","Seleccioná el método"),""));
      invoicePaymentMethods().forEach(([value,label])=>methodSelect.add(new Option(label,value)));
      methodSelect.value=draftPayment?.method||(invoicePaymentMethodValid(r.paymentMethod)?r.paymentMethod:"");
      methodSelect.disabled=r.workflow==="draft"||!editable;
      methodSelect.setAttribute("aria-label",tr("Payment method","Método de pago"));
      function rememberPayment(){paymentDrafts.set(draftKey,{date:paidInput.value,method:methodSelect.value});}
      statusSelect.onchange = () => {
        const status=statusSelect.value;
        if (status === "paid" && !paidInput.value) {
          error("Select a payment date before marking this invoice paid.",
            "Elegí la fecha de pago antes de marcar la factura como pagada.");
          statusSelect.value = r.status || "pending"; paidInput.focus(); return;
        }
        if(status==="paid"&&!invoicePaymentMethodValid(methodSelect.value)){
          error("Select the payment method before marking this invoice paid.","Elegí el método de pago antes de marcar la factura como pagada.");
          statusSelect.value=r.status||"pending";methodSelect.focus();return;
        }
        paymentDrafts.delete(draftKey);
        updateRecord(r.id,{status,paidAt:status==="paid"?paidInput.value:"",paymentMethod:status==="paid"?methodSelect.value:""});
      };
      paidInput.onchange = () => {
        if (r.status === "paid") {
          if(paidInput.value)updateRecord(r.id,{paidAt:paidInput.value});
          else paidInput.value=r.paidAt||"";
        }else rememberPayment();
      };
      methodSelect.onchange=()=>{
        if(r.status==="paid"){
          if(invoicePaymentMethodValid(methodSelect.value))updateRecord(r.id,{paymentMethod:methodSelect.value});
          else methodSelect.value=invoicePaymentMethodValid(r.paymentMethod)?r.paymentMethod:"";
        }else rememberPayment();
      };
      statusLabel.append(statusSelect); dateLabel.append(paidInput);methodLabel.append(methodSelect);
      payment.append(statusLabel,dateLabel,methodLabel);
      if(editable&&r.workflow!=="draft"&&r.status!=="paid"){
        const hint=document.createElement("p");hint.className="payment-method-hint";hint.textContent=tr("Select a payment date and method, then mark Paid.","Elegí la fecha y el método de pago; luego marcá Pagado.");payment.append(hint);
      }
      } else if(editable&&r.workflow!=="draft"&&canAdminSave()){
        const info=document.createElement("p");info.className="payment-method-hint";info.textContent=money.paid?tr("Payment complete.","Pago registrado por completo."):tr("Record a full or partial payment using the button below.","Registrá un abono o el pago completo con el botón de abajo.");payment.append(info);
      }
      const actions = document.createElement("div"); actions.className = "history-actions";
      const button = (label,cls,fn) => {const b=document.createElement("button");b.type="button";b.className=cls;b.textContent=label;b.onclick=fn;actions.append(b)};
      if (editable) {
        if(!money.receivedCents)button(tr("Edit","Editar"),"btn-secondary",()=>editRecord(r.id));
        if(canAdminSave()&&r.workflow!=="draft"&&!money.paid){button(tr("Record payment","Registrar abono / pago"),"btn-primary",()=>showPaymentDialog(r));if(r.status!=="sent")button(tr("Mark sent","Marcar enviado"),"btn-secondary",()=>updateRecord(r.id,{status:"sent"}));}
        if(canAdminSave()&&r.workflow!=="draft"&&money.paid&&!money.entries.length)button(tr("Payment reference","Referencia de pago"),"btn-secondary",()=>showPaymentDialog(r,true));
        if (r.workflow === "draft") button(tr("Issue invoice","Emitir factura"),"btn-primary",()=>issueDraft(r.id));
      }
      button(tr("Duplicate","Duplicar"),"btn-secondary",()=>duplicateRecord(r.id));
      if (editable&&!money.receivedCents) button(tr("Delete","Eliminar"),"btn-danger",()=>deleteHistoryItem(r.id));

    panel.append(details,payment,actions);
  }
  function setExpandedHistory(id) {
    expandedHistoryId=id==null?null:String(id);
    const records=expandedHistoryId===null?[]:getHistory();
    $("historyList").querySelectorAll(".history-item").forEach(article=>{
      const open=article.dataset.invoiceId===expandedHistoryId;
      const toggle=article.querySelector(".history-disclosure"),panel=article.querySelector(".history-detail-panel");
      toggle.setAttribute("aria-expanded",String(open));
      article.classList.toggle("is-expanded",open);
      panel.hidden=!open;
      if(open&&!panel.childElementCount){
        const record=records.find(r=>String(r.id)===expandedHistoryId);
        if(record)buildHistoryInvoiceDetails(record,panel);
      }else if(!open&&panel.childElementCount)panel.replaceChildren();
    });
  }
  renderHistory = function () {
    const all = getHistory();
    publishForUnified();
    const search = $("historySearch").value.trim().toLocaleLowerCase();
    const month = $("historyMonth").value;
    const status = $("historyStatus").value;
    const filtered = all.filter((r) =>
      (!search || invoiceReferenceMatches(r,search)) &&
      (!month || (r.checkOut || r.checkIn || "").startsWith(month)) &&
      (!status || paymentStage(r)===status || status==="pending"&&paymentStage(r)==="partial"));
    $("historyCount").textContent = tr(`${filtered.length} of ${all.length} invoices`, `${filtered.length} de ${all.length} facturas`);
    const list = $("historyList");
    list.replaceChildren();
    if(expandedHistoryId!==null&&!filtered.some(r=>String(r.id)===expandedHistoryId))expandedHistoryId=null;
    if (!filtered.length) {
      const p = document.createElement("div"); p.className = "history-empty";
      p.textContent = window.electricCloud?.requiresLogin ? tr("Sign in from Settings to view invoices.","Ingresá desde Configuración para ver las facturas.") : all.length ? tr("No invoices match these filters.", "No hay facturas con esos filtros.")
        : tr("No invoices saved yet. Calculate a bill to see it here.", "Todavía no hay facturas. Calculá un cobro para verlo aquí.");
      list.append(p); return;
    }

    filtered.forEach((r,index) => {
      const article=document.createElement("article");article.className="history-item history-compact";
      const id=String(r.id);article.dataset.invoiceId=id;
      if(r.workflow==="draft")article.classList.add("is-draft");
      if(isClosed(monthOf(r)))article.classList.add("is-closed");
      const row=document.createElement("div");row.className="history-compact-row";
      const head=document.createElement("button");head.type="button";head.className="history-disclosure";
      const panel=document.createElement("div");panel.className="history-detail-panel";panel.id="history-detail-"+index;panel.hidden=true;
      head.setAttribute("aria-controls",panel.id);head.setAttribute("aria-expanded","false");
      const chevron=document.createElement("span");chevron.className="history-chevron";chevron.setAttribute("aria-hidden","true");
      const identity=document.createElement("span");identity.className="history-identity";
      const name=document.createElement("span");name.className="history-item-name";
      name.textContent=(r.clientName||"—")+" · #"+(r.unitNumber||"—");
      const meta=document.createElement("span");meta.className="history-compact-meta";
      const date=document.createElement("span");date.className="history-item-date";
      date.textContent=tr("Stay","Estadía")+": "+formatDate(r.checkIn)+" – "+formatDate(r.checkOut);
      const reference=document.createElement("span");reference.className="invoice-reference";reference.textContent=invoiceShortReference(r);reference.title=invoiceReference(r);
      meta.append(date,reference);identity.append(name,meta);
      const badges=document.createElement("span");badges.className="invoice-badges";
      const stage=document.createElement("span");stage.className="payment-badge";stage.dataset.stage=paymentStage(r);stage.textContent=paymentLabel(paymentStage(r));badges.append(stage);
      if(isClosed(monthOf(r))){const lock=document.createElement("span");lock.textContent=tr("MONTH CLOSED","MES CERRADO");badges.append(lock);}
      const amount=document.createElement("strong");amount.className="history-total-usd";amount.textContent="$"+Number(r.totalUSD||0).toFixed(2);
      head.append(chevron,identity,badges,amount);
      head.onclick=()=>setExpandedHistory(expandedHistoryId===id?null:id);
      row.append(head);
      if(r.workflow!=="draft"){
        const print=document.createElement("button");print.type="button";print.className="btn-primary history-print";
        print.textContent=tr("Print / PDF","Imprimir / PDF");
        print.setAttribute("aria-label",print.textContent+" · "+name.textContent);
        print.onclick=()=>generatePrint(r,r.preparedName||"",r.preparedTitle||"");
        row.append(print);
      }
      article.append(row,panel);list.append(article);
    });
    setExpandedHistory(expandedHistoryId);
  };
  ["historySearch","historyMonth","historyStatus"].forEach((id) => $(id).addEventListener("input",renderHistory));
  $("downloadMonthly").onclick = () => {
    const month = $("historyMonth").value;
    if (!month) { error("Select a month first.", "Primero escogé un mes.", "historyMonth"); return; }
    const rows = getHistory().filter((r) => (r.checkOut || r.checkIn || "").startsWith(month))
      .map((r) => [r.checkIn+" – "+r.checkOut,r.clientName,r.unitNumber,
        Number(r.consumption||0).toFixed(2),Number(r.rateColones||0).toFixed(2),
        Number(r.totalColones||0).toFixed(2),Number(r.totalUSD||0).toFixed(2),
        paymentLabel(paymentStage(r)),r.paidAt||"",invoicePaymentMethodValid(r.paymentMethod)?invoicePaymentMethodLabel(r.paymentMethod):"",invoiceShortReference(r),invoicePaymentSummary(r).receivedUSD.toFixed(2),invoicePaymentSummary(r).balanceUSD.toFixed(2),r.paymentReference||invoicePaymentEntries(r).map(p=>p.reference||"").filter(Boolean).join(" / "),r.exchangeDate||"",r.createdBy||r.preparedName||"",r.updatedBy||""]);
    if (!rows.length) { error("No invoices for this month.", "No hay facturas en ese mes."); return; }
    const blob = makeReportWorkbook({
      title:tr("Monthly electricity report","Reporte mensual de electricidad"), period:month,
      company:"Monte Carlo",headings:tr(
        ["Stay","Client","Unit","kWh","Rate CRC","Total CRC","Total USD","Status","Paid on","Payment method","Receipt","Received USD","Balance USD","Transaction reference","Exchange rate date","Created by","Last change by"],
        ["Estadía","Cliente","Unidad","kWh","Tarifa CRC","Total CRC","Total USD","Estado","Fecha de pago","Método de pago","Comprobante","Recibido USD","Saldo USD","Referencia de transacción","Fecha tipo de cambio","Creado por","Último cambio por"]),
      rows,
    });
    const url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download="Electricidad_Monte_Carlo_"+month+".xlsx";document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  };
  $("electricLogin").onclick = () => window.electricCloud?.signIn();
  $("electricLogout").onclick = () => window.electricCloud?.signOut();
  $("electricImport").onclick = () => {
    const cloud=window.electricCloud;
    if (!cloud) return;
    if (cloud.localPending) { cloud.retry(); return; }
    const count=cloud.importable().length;
    if (!count) return;
    if (confirm(cloud.privateMode?tr("Import "+count+" invoices to the staff history?","¿Importar "+count+" cobros al historial del personal?"):tr("Publish "+count+" previous invoices? Anyone on the Internet will be able to see their details. The private originals will remain.",
          "¿Publicar "+count+" facturas anteriores? Cualquier persona en Internet podrá consultar sus datos. Los originales privados se conservarán.")))
      cloud.importLocal();
  };
  window.addEventListener("message",(event)=>{
    if(event.origin!==location.origin || event.source!==window.parent || !event.data)return;
    if(event.data.type==="monte-carlo-electricity-request"){publishForUnified();return;}
    if(event.data.type!=="monte-carlo-electricity-open")return;
    const target=getHistory().find((r)=>String(r.id)===String(event.data.id));
    $("historyMonth").value=target ? String(target.checkOut||target.checkIn||"").slice(0,7) : (event.data.month||"");
    $("historySearch").value=target ? (target.clientName||target.unitNumber||"") : (event.data.search||"");
    $("historyStatus").value="";
    expandedHistoryId=target?String(target.id):null;
    showPage("history",document.querySelector('.tab-btn[onclick*="history"]'));
    if(target) requestAnimationFrame(()=>document.querySelectorAll(".history-item").forEach((item)=>{
      if(item.dataset.invoiceId===String(target.id))item.scrollIntoView({block:"center",behavior:"smooth"});
    }));
  });
  renderHistory();
})();
