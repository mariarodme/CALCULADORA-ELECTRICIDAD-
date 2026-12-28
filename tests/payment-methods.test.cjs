const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const h=fs.readFileSync(__dirname+"/../index.html","utf8");
const cloud=fs.readFileSync(__dirname+"/../electricity-cloud.js","utf8");
const rules=JSON.parse(fs.readFileSync(__dirname+"/../database.rules.json","utf8"));
const ctx={invoiceText:(en,es)=>es};vm.createContext(ctx);vm.runInContext(h.split("// BEGIN PAYMENT METHODS")[1].split("// END PAYMENT METHODS")[0],ctx);
const methods=ctx.invoicePaymentMethods();
assert.equal(methods.length,6);assert.equal(ctx.invoicePaymentMethodLabel("cash"),"Cash / Efectivo");assert.equal(ctx.invoicePaymentMethodLabel("cc_onvo"),"CC ONVO");assert.equal(ctx.invoicePaymentMethodLabel(""),"Sin registrar");assert.equal(ctx.invoicePaymentMethodValid("unknown"),false);
const validation=rules.rules.electricityPublic.records["$id"].paymentMethod[".validate"];
for (const [code] of methods){assert.ok(validation.includes("'"+code+"'"));assert.equal(ctx.invoicePaymentMethodValid(code),true);}
const clean=new Function(cloud.slice(cloud.indexOf("  const recordFields ="),cloud.indexOf("  function apply("))+"\nreturn clean;")();
assert.equal(clean({id:"test",paymentMethod:"cash",cardNumber:"sensitive"}).paymentMethod,"cash");assert.equal("cardNumber" in clean({cardNumber:"sensitive"}),false);
console.log("PASS: six valid methods, labels, Firebase validation and sanitized sync field.");
