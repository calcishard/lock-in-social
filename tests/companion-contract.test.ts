import assert from "node:assert/strict";
import test from "node:test";
import { empty, type Data } from "@/app/model";
import { approveCompanion, stageCompanion, reviewKey } from "@/app/sync/companion-review";
import { ingestCompanion, type Report } from "@/app/sync/companion";
import { removeItems } from "@/app/sync/exclusions";
import { parsePage, discoverPage } from "../extension/parser.js";

const setup = (): Data => ({
  ...structuredClone(empty), autoCourses: true, school: "McMaster",
  term: "Winter", start: "2027-01-04", finish: "2027-04-30", zone: "America/Toronto",
});
const code = "COMPSCI 1DM3";
const report = (source: Report["source"], courses = [code]): Report => ({ source, outcome: "partial", courses, items: [] });
const failure = (source: Report["source"]): Report => ({source, outcome:"unavailable", items:[]});
const slides = [200, 201].map(n => ({course:code, title:"Slides", type:"Material",sourceId:"slides",url:"https://avenue.cllmcmaster.ca/d2l/le/content/100/viewContent/"+n+"/View"}));
test("three failed checks cannot authorize onboarding", () => {
  const result = stageCompanion(setup(), ["Avenue","Mosaic","ChildsMath"].map(s => failure(s as Report["source"])));
  assert.throws(() => approveCompanion(result.data, result.data.companionDraft!.id, [], []));
});
test("two useful sources can be approved without third source", () => {
  const result = stageCompanion(setup(), [report("Avenue"), report("Mosaic")]);
  const approved = approveCompanion(result.data,result.data.companionDraft!.id,[],[]);
  assert.deepEqual(approved.data.courses,[code]);
});
test("zero-unit courses require explicit server-side opt-in", () => {
  const staged = stageCompanion(setup(), [report("Avenue",[code,"WHMIS 1A00"]),report("Mosaic"),failure("ChildsMath")]);
  assert.deepEqual(approveCompanion(staged.data,staged.data.companionDraft!.id,[],[]).data.courses,[code]);
});
test("same-title materials have independent selections, permanent IDs and exclusions", () => {
  const source: Report = {...report("Avenue"),items:slides};
  const staged = stageCompanion(setup(),[source,report("Mosaic"),failure("ChildsMath")]);
  const rows = staged.data.companionDraft!.reports.find(r=>r.source==="Avenue")!.items;
  assert.equal(rows.length,2);
  assert.notEqual(reviewKey(rows[0]),reviewKey(rows[1]));
  const approved=approveCompanion(staged.data,staged.data.companionDraft!.id,[],[]).data;
  assert.equal(approved.items.length,2);
  const removed=removeItems(approved,[approved.items[0].id]);
  const again=ingestCompanion(removed,[source]).data;
  assert.deepEqual(again.items.map(i=>i.id),[approved.items[1].id]);
});
test("parser does not silently truncate 399, 400 or 401 material rows", () => {
  const cfg={start:"2027-01-04",finish:"2027-04-30",courses:[code],discover:true};
  for(const count of [399,400,401]){
    const page={status:"visible",title:code+" Winter 2027",verifiedCourse:code,materials:Array.from({length:count},(_,i)=>({title:"Slides "+i,href:"https://avenue.cllmcmaster.ca/d2l/le/content/100/viewContent/"+(200+i)+"/View"}))};
    assert.equal(parsePage(page,cfg,"Avenue").length,count);
  }
});
test("fresh semester scope rejects an old report even when dates match",async()=>{
  const { initializeContract, assertScope } = await import("@/app/sync/companion-contract");
  const a=initializeContract(setup()), b=initializeContract(setup());
  assert.notEqual(a.semesterId,b.semesterId);
  assert.throws(()=>assertScope(b,a),/semester changed/i);
});
test("batch accounting handles 401 rows, 17 courses, interruption and repeated acknowledgement",async()=>{
  const { initializeContract }=await import("@/app/sync/companion-contract");
  const { acceptBatch }=await import("@/app/sync/companion-batches");
  const data=initializeContract(setup());
  const courses=Array.from({length:17},(_,i)=>"COMPSCI 1"+String.fromCharCode(65+i)+"A3");
  const rows=Array.from({length:401},(_,i)=>({...slides[0],course:courses[0],sourceId:"s"+i,url:"https://avenue.cllmcmaster.ca/d2l/le/content/100/viewContent/"+(200+i)+"/View"}));
  const common={semesterId:data.semesterId!,syncConfigVersion:data.syncConfigVersion!,scanId:crypto.randomUUID(),source:"Avenue" as const,outcome:"partial" as const,coverage:{complete:false,reasons:["timeout"],rows:401,courses:17}};
  const first={...common,sequence:0,final:false,items:rows.slice(0,200),courses};
  const a=acceptBatch(data,"device",first);
  assert.equal(a.receipt.pending,undefined);
  assert.deepEqual(acceptBatch(a.data,"device",first).receipt,a.receipt);
  const last={...common,sequence:2,final:true,items:rows.slice(400),courses:[]};
  assert.throws(()=>acceptBatch(a.data,"device",last),/sequence/i);
  const mid=acceptBatch(a.data,"device",{...common,sequence:1,final:false,items:rows.slice(200,400),courses:[]});
  const end=acceptBatch(mid.data,"device",last);
  assert.equal(end.data.companionDraft!.reports[0].items.length,401);
  assert.equal(end.data.companionDraft!.reports[0].courses!.length,17);
  assert.equal(end.receipt.coverage!.complete,false);
  assert.deepEqual(acceptBatch(end.data,"device",last).receipt,end.receipt);
});
