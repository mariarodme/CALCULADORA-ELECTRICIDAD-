const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const html=fs.readFileSync(__dirname+"/../index.html","utf8");
const extract=name=>html.split("// BEGIN "+name)[1].split("// END "+name)[0];
const c={invoiceText:(en,es)=>es};vm.createContext(c);vm.runInContext(extract("RESERVATION ESTIMATE 2026")+extract("MONTH STATISTICS"),c);
const r=c.reservationEstimate(2025,442);
assert.equal(r.totalColones,285654.96);assert.equal(r.totalUSD.toFixed(2),"646.28");
assert.equal(c.reservationTariffBlocks().length,5);
assert.equal(c.reservationEstimate(140.5,510).rateColones,63.47);
const input=[{unitNumber:"04",consumption:2025,totalUSD:646.28,totalColones:285654.96,workflow:"issued",status:"paid"},
 {unitNumber:"4",consumption:300,totalUSD:79.22,totalColones:40404.32,workflow:"issued",status:"pending"},
 {unitNumber:"2",consumption:100,totalUSD:15.97,totalColones:8146.33,workflow:"issued",status:"sent"},
 {unitNumber:"9",consumption:50,totalUSD:10,totalColones:5000,workflow:"draft"}];
const before=JSON.stringify(input);
const s=c.summarizeElectricityMonth(input);
assert.equal(s.count,3);assert.equal(s.totalUSD.toFixed(2),"741.47");assert.equal(s.paidUSD,646.28);assert.equal(s.avgConsumption,(2025+300+100)/3);
assert.equal(s.units.length,2);assert.equal(s.units[0].unit,"4");assert.equal(s.units[0].consumption,2325);
assert.equal(c.summarizeElectricityMonth([]).avgConsumption,null);assert.equal(JSON.stringify(input),before);
console.log("PASS: reference estimate, block table, issued/draft separation, paid totals, unit grouping and history immutability.");
