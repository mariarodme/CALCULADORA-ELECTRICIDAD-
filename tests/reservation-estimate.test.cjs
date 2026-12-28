const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const html=fs.readFileSync(__dirname+"/../index.html","utf8");
const source=html.split("// BEGIN RESERVATION ESTIMATE 2026")[1].split("// END RESERVATION ESTIMATE 2026")[0];
const c={invoiceText:(en,es)=>es};vm.createContext(c);vm.runInContext(source,c);
const expected=[[100,8146.33,"15.97"],[140,10851.87,"21.28"],[141,13389.19,"26.25"],[280,33689.03,"66.06"],[281,38185.39,"74.87"],[300,40404.32,"79.22"],[1114,161999,"317.65"]];
for(const [kwh,crc,usd] of expected){
 const r=c.reservationEstimate(kwh,510);assert.equal(r.totalColones,crc);assert.equal(r.totalUSD.toFixed(2),usd);
 assert.equal(Math.round((r.subtotalColones+r.vatAmount)*100),Math.round(crc*100));
 assert.equal(r.vatRate,kwh>280?13:0);
 assert(r.serviceVat>0);
}
const r=c.reservationEstimate(300,510);
assert.equal(r.energy,25734);assert.equal(r.fixed,3943.42);assert.equal(r.lighting,1780.65);assert.equal(r.firefighters,667.74);
assert.equal(r.electricityVat,4176.36);assert.equal(r.service,3630.22);assert.equal(r.serviceVat,471.93);
assert.equal(c.reservationEstimate(140.5).rateColones,63.47);
assert.equal(c.reservationEstimate(195.5).rateColones,73.79);
assert.equal(c.reservationEstimate(250.5).rateColones,85.78);
assert.equal(c.reservationEstimate(370.5).rateColones,99.70);
assert.equal(c.reservationEstimate(0),null);assert.equal(c.reservationEstimate(-1),null);
assert.equal(c.reservationEstimate(300,0),null);
assert.equal(c.reservationEstimate(300,500).totalUSD,40404.32/500);
assert.equal(c.isReservationEstimate({id:123}),false);assert.equal(c.reservationDetails({id:"manual"}),null);
assert.equal(c.isReservationEstimate({id:"test-estimate26"}),true);
assert.equal(c.invoiceVatLabel({id:"old",vatRate:13}),"IVA (13%)");
assert.equal(c.invoiceVatLabel({id:"test-estimate26",vatRate:0}),"IVA total");
console.log("PASS: seven reference calculator amounts, rounding, VAT threshold, fractional readings, editable exchange and historical compatibility.");
