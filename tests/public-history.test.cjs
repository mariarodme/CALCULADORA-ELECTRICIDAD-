const vm=require("node:vm");
const fs=require("node:fs");
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const source=fs.readFileSync(__dirname+"/../electricity-cloud.js","utf8")
  .replace(/import\(\x60https:\/\/www\.gstatic\.com\/firebasejs\/\$\{version\}\/firebase-app\.js\x60\)/,"Promise.resolve(fake.app)")
  .replace(/import\(\x60https:\/\/www\.gstatic\.com\/firebasejs\/\$\{version\}\/firebase-auth\.js\x60\)/,"Promise.resolve(fake.auth)")
  .replace(/import\(\x60https:\/\/www\.gstatic\.com\/firebasejs\/\$\{version\}\/firebase-database\.js\x60\)/,"Promise.resolve(fake.database)");
assert(!source.includes("import(\x60https"),"all dynamic imports stubbed");
const rules=JSON.parse(fs.readFileSync(__dirname+"/../database.rules.json","utf8")).rules;
const oldPath="electricity",publicPath="electricityPublic/records";
const backend={electricityPublic:{records:{}},electricityPublicAdmins:{admin:true},electricity:{
  alice:{revision:3,records:[{id:10,clientName:"Previous",unitNumber:"1",checkIn:"2026-01-01",checkOut:"2026-01-02",date:"2026-01-02",consumption:5,totalUSD:4,paymentInstructions:"not public"}]},
}};
const copy=x=>x==null?null:JSON.parse(JSON.stringify(x));
const get=(path,root=backend)=>path.split("/").reduce((value,k)=>value?.[k],root)??null;
function snap(value){return {val:()=>copy(value),exists:()=>value!=null,child:key=>snap(value?.[key]??null)}}
const listeners=[];
function emit(){
 for(const l of listeners) if(l.path===publicPath) l.cb(snap(get(publicPath)));
}
let failNext=false;
const writeRule=new Function("auth","data","newData","root","$id","return "+rules.electricityPublic.records.$id[".write"]);
const valRule=new Function("newData","$id","return "+rules.electricityPublic.records.$id[".validate"].replace(/newData.hasChildren/g,"newData.hasChildren"));
function permitted(uid,old,next,id){return writeRule(uid?{uid}:null,snap(old),snap(next),snap(backend),id)}
function user(id,anon=true,initial={}) {
 const saved=new Map(Object.entries(initial));let account={uid:id,isAnonymous:anon};let authCB;
 const localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)};
 const fake={
 app:{initializeApp:()=>({})},
 auth:{getAuth:()=>({}),onAuthStateChanged:(a,cb)=>{authCB=cb;queueMicrotask(()=>cb(account))},
 signInAnonymously:async()=>{account={uid:id,isAnonymous:true};authCB(account)},GoogleAuthProvider:class{}},
 database:{getDatabase:()=>({}),ref:(db,path)=>path,onValue:(path,cb)=>{listeners.push({path,cb});queueMicrotask(()=>cb(snap(path===".info/connected"?true:get(path))))},
 get:async path=>{if(path==="electricitySettings")throw Error("permission denied");return snap(get(path))},set:async(path,next)=>{if(failNext){failNext=false;throw Error("network");}const rid=path.split("/").at(-1);assert(permitted(account.uid,get(path),next,rid));backend.electricityPublic.records[rid]=copy(next);emit()},
 remove:async path=>{const rid=path.split("/").at(-1);assert(permitted(account.uid,get(path),null,rid));delete backend.electricityPublic.records[rid];emit()},
 runTransaction:async(path,fn)=>{const old=get(path),next=fn(copy(old)),rid=path.split("/").at(-1);if(next===undefined)return {committed:false,snapshot:snap(old)};assert(permitted(account.uid,old,next,rid));backend.electricityPublic.records[rid]=copy(next);emit();return {committed:true,snapshot:snap(next)}}}};
 const window={ELECTRICITY_FIREBASE:{apiKey:"test",databaseURL:"mock"},electricityHistory:{refresh(){}}};
 const context={window,document:{getElementById:()=>({value:"es"})},localStorage,crypto:{randomUUID},fake,console};
 vm.runInNewContext(source,context);
 return {window,saved,rows:()=>JSON.parse(saved.get("mc_electricity_history:public:v1")||"[]"),cloud:()=>window.electricCloud};
}
const tick=()=>new Promise(r=>setTimeout(r,20));
(async()=>{
 const A=user("alice",false),B=user("bob",true);
 await tick(); assert(A.cloud().connected); assert(B.cloud().connected);
 assert.equal(A.cloud().importable().length,1);assert.equal(A.rows().length,0);
 await A.cloud().importLocal(); await tick();
 assert.equal(B.rows().length,1);assert.equal(B.rows()[0].clientName,"Previous");
 assert(!("paymentInstructions" in B.rows()[0]));
 assert.equal(backend.electricity.alice.records.length,1);
 assert.equal(A.cloud().importable().length,0);
 const newInvoice={id:"new-id",clientName:"New",unitNumber:"2",checkIn:"2026-01-03",checkOut:"2026-01-04",date:"2026-01-04",totalUSD:12,consumption:9,paymentInstructions:"private"};
 B.cloud().change({kind:"upsert",record:newInvoice}); await tick();
 assert.equal(A.rows().length,2);assert(!A.cloud().canEdit(A.rows().find(r=>r.id==="new-id")));assert(B.cloud().canEdit(B.rows().find(r=>r.id==="new-id")));
 assert(!("paymentInstructions" in backend.electricityPublic.records["new-id"]));
 assert(!permitted("alice",backend.electricityPublic.records["new-id"],null,"new-id"));
 assert(permitted("admin",backend.electricityPublic.records["new-id"],null,"new-id"));
 assert(!permitted(null,null,{id:"other",ownerUid:"bob"},"other"));
 assert(!permitted("bob",null,{id:"other",ownerUid:"alice"},"other"));
 assert(!permitted("bob",null,{id:"month",kind:"month-close",ownerUid:"bob"},"month"));
 failNext=true; B.cloud().change({kind:"upsert",record:{...newInvoice,id:"failed"}});await tick();assert(B.cloud().localPending);assert(!backend.electricityPublic.records.failed);
 B.cloud().retry();await tick();assert(!B.cloud().localPending);assert(backend.electricityPublic.records.failed);
 B.cloud().change({kind:"delete",id:"new-id"});await tick();assert(!A.rows().some(r=>r.id==="new-id"));
 B.cloud().change({kind:"clear"});await tick();assert.equal(A.rows().length,2);
 console.log("PASS: two clients, explicit import, original preserved, owner protection, anonymous creation, network retry, and no bulk deletion (mock Firebase; not a live test).");
})().catch(e=>{console.error(e);process.exitCode=1});
