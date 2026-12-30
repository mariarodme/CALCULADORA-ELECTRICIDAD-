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
const backend={electricitySettings:{privateHistory:false},electricityBackups:{},electricityPublic:{records:{}},electricityPublicAdmins:{admin:true},electricity:{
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
 database:{getDatabase:()=>({}),ref:(db,path)=>path||"",onValue:(path,cb)=>{listeners.push({path,cb});queueMicrotask(()=>cb(snap(path===".info/connected"?true:get(path))))},
 get:async path=>snap(get(path)),set:async(path,next)=>{if(failNext){failNext=false;throw Error("network");}const rid=path.split("/").at(-1);assert(permitted(account.uid,get(path),next,rid));backend.electricityPublic.records[rid]=copy(next);emit()},
 update:async(path,updates)=>{
 if(failNext){failNext=false;throw Error("network")}
 const entry=Object.entries(updates).find(([path])=>path.startsWith(publicPath+"/"));
 const [recPath,next]=entry,id=recPath.split("/").at(-1),old=get(recPath);
 assert(permitted(account.uid,old,next,id));
 assert.equal(next.revision,(old?.revision||0)+1);
 const [backupPath,backup]=Object.entries(updates).find(([path])=>path.startsWith("electricityBackups/"));
 const job=backupPath.split("/").at(-1);
 assert.equal(backup.actorUid,account.uid);assert.deepEqual(copy(backup.after),copy(next));
 if(backend.electricityBackups[id]?.[job])throw Error("immutable backup");
 backend.electricityPublic.records[id]=copy(next);
 (backend.electricityBackups[id]??={})[job]=copy(backup);
 emit();
 },
 remove:async path=>{const rid=path.split("/").at(-1);assert(permitted(account.uid,get(path),null,rid));delete backend.electricityPublic.records[rid];emit()},
 runTransaction:async(path,fn)=>{const old=get(path),next=fn(copy(old)),rid=path.split("/").at(-1);if(next===undefined)return {committed:false,snapshot:snap(old)};assert(permitted(account.uid,old,next,rid));backend.electricityPublic.records[rid]=copy(next);emit();return {committed:true,snapshot:snap(next)}}}};
 const window={ELECTRICITY_FIREBASE:{apiKey:"test",databaseURL:"mock"},electricityHistory:{refresh(){}}};
 const context={window,document:{getElementById:()=>({value:"es"})},localStorage,crypto:{randomUUID},fake,console};
 vm.runInNewContext(source,context);
 return {window,saved,rows:()=>JSON.parse(saved.get("mc_electricity_history:public:v1")||"[]"),cloud:()=>window.electricCloud};
}
const tick=()=>new Promise(r=>setTimeout(r,25));
(async()=>{
 const A=user("alice",false),B=user("bob",true);
 await tick();assert(A.cloud().schemaV2&&B.cloud().schemaV2);
 const rec={id:"invoice-a",clientName:"Synthetic",unitNumber:"4",checkIn:"2026-12-01",checkOut:"2026-12-30",date:"2026-12-30",updatedAt:"2026-12-30T13:00:00Z",totalUSD:100,consumption:500,createdBy:"Karen",updatedBy:"Karen",exchangeDate:"2026-12-30",status:"pending"};
 A.cloud().change({kind:"upsert",record:rec});await tick();
 const live=backend.electricityPublic.records[rec.id];
 assert.equal(live.revision,1);assert.equal(live.updatedByUid,"alice");assert.equal(live.exchangeDate,rec.exchangeDate);
 assert.equal(Object.values(backend.electricityBackups[rec.id]).length,1);
 assert.equal(B.rows()[0].id,rec.id);
 const change={...live,updatedAt:"2026-12-30T14:00:00Z",updatedBy:"Karen",payments:{p1:{cents:3000,date:"2026-12-30",method:"cash",reference:"TEST",by:"Karen"}}};
 A.cloud().change({kind:"upsert",record:change,expectedVersion:live.updatedAt});await tick();
 assert.equal(backend.electricityPublic.records[rec.id].revision,2);
 assert.equal(B.rows()[0].payments.p1.cents,3000);
 const versions=Object.values(backend.electricityBackups[rec.id]);assert.equal(versions.length,2);assert.equal(versions[1].before.revision,1);assert.equal(versions[1].after.revision,2);
 failNext=true;
 A.cloud().change({kind:"upsert",record:{...change,updatedAt:"2026-12-30T15:00:00Z"},expectedVersion:change.updatedAt});await tick();
 assert(A.cloud().localPending);assert.equal(Object.values(backend.electricityBackups[rec.id]).length,2);assert.equal(backend.electricityPublic.records[rec.id].revision,2);
 A.cloud().retry();await tick();assert(!A.cloud().localPending);assert.equal(backend.electricityPublic.records[rec.id].revision,3);
 // A stale payment cannot overwrite a payment made on another device.
 A.cloud().change({kind:"upsert",record:{...change,updatedAt:"2026-12-30T16:00:00Z"},expectedVersion:live.updatedAt});await tick();
 assert(A.cloud().localPending);assert.equal(backend.electricityPublic.records[rec.id].revision,3);
 assert.equal(Object.values(backend.electricityBackups[rec.id]).length,3);
 console.log("PASS: simulated v2 Firebase, atomic backups for create/update, shared payment data, retry after network failure, and rejection of stale changes.");
})().catch(e=>{console.error(e);process.exitCode=1});
