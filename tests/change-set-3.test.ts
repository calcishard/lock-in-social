import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { empty, type Data } from "@/app/model";
import { normalize, parseCalendar } from "@/app/sync/imports";
import { forecast } from "@/app/planner/pace";
import { collectVisible } from "../extension/collector.js";
import { parsePage } from "../extension/parser.js";
import { validPortalQuery } from "../extension/portal-link.js";

const fixture = (name: string) => readFileSync(new URL("./fixtures/change-set-3/" + name, import.meta.url), "utf8");
const data: Data = {...structuredClone(empty), courses: ["COMPSCI 1DM3", "MATH 1ZB3"], start: "2027-01-04", finish: "2027-04-22", zone: "America/Toronto"};
const cfg = {courses: data.courses, start: data.start, finish: data.finish, discover: true};
function dom(name: string, url: string) {
  const d = new JSDOM(fixture(name), {url});
  const win = d.window;
  Object.defineProperty(win.HTMLElement.prototype, "innerText", {get() {return this.textContent;}});
  win.Element.prototype.getClientRects = function () {return (this.closest("[hidden]") ? [] : [{}]) as unknown as DOMRectList;};
  for (const [k,v] of Object.entries({document: win.document, location: win.location, getComputedStyle: win.getComputedStyle.bind(win)}))
    Object.defineProperty(globalThis,k,{configurable:true,value:v});
  return {doc: win.document, close() {win.close(); for (const k of ["document","location","getComputedStyle"]) Reflect.deleteProperty(globalThis,k);}};
}
test("08 unknown release is blank and does not consume study budget; date-only test has no clock", () => {
  const item = normalize({course:data.courses[0], type:"Assignment", title:"Unreleased", date:"2027-02-15", source:"Avenue"},data);
  assert.equal(item.assigned,"");
  assert.equal(forecast({...data,items:[item]},"2027-02-01").dates.flatMap(d=>d.parts).length,0);
  const exam = normalize({course:data.courses[0],type:"Test",title:"Date only",date:"2027-02-12",source:"Avenue"},data);
  assert.equal(exam.time,"");
});
test("09 recurrence exceptions keep original identity, suppress cancellations, and honor DST", async () => {
  const rows = await parseCalendar(fixture("calendar.ics"),"Mosaic",-2,data);
  const a = rows.filter(i=>i.group==="section-a");
  assert.deepEqual(a.map(i=>[i.date,i.time,i.room]),[["2027-03-05","09:30","Room A"],["2027-03-20","10:30","Room B"],["2027-04-02","09:30","Room A"]]);
  assert.deepEqual(rows.filter(i=>i.group==="section-b").map(i=>i.time),["09:30","10:30","10:30"]);
  const before = await parseCalendar(fixture("calendar.ics").replace(/BEGIN:VEVENT\r?\nUID:section-a\r?\nRECURRENCE-ID[^]*?END:VEVENT\r?\n/g,""),"Mosaic",-2,data);
  assert.equal(a[1].external,before.find(i=>i.group==="section-a"&&i.date==="2027-03-19")?.external);
});
test("13 delayed TOC panel and Load More return all 107 topics, not 14 or 95", async () => {
  const {doc,close}=dom("avenue.html","https://avenue.cllmcmaster.ca/d2l/le/content/123/Home");
  try {
    const panel=doc.getElementById("panel")!;
    doc.getElementById("toc")!.addEventListener("click",()=>{
      doc.getElementById("lectures")!.setAttribute("aria-selected","false");
      doc.getElementById("toc")!.setAttribute("aria-selected","true");
      setTimeout(()=>{
        panel.setAttribute("aria-labelledby","toc");
        panel.innerHTML=doc.getElementById("toc-fixture")!.innerHTML;
        doc.getElementById("more")!.addEventListener("click",()=>setTimeout(()=>{
          doc.getElementById("more")?.remove();
          for(let i=96;i<=107;i++)panel.insertAdjacentHTML("beforeend",'<a href="/d2l/le/content/123/viewContent/'+i+'/View">Topic '+i+'</a>');
        },80));
      },80);
    });
    const page = await collectVisible("Avenue",true,data.start);
    assert.equal(page.materials?.length,107);
  } finally {close();}
});
test("14 ChildsMath recognizes only safe sample resource links, 9 due and 2 date-only tests", async () => {
  const {close}=dom("childsmath.html","https://www.childsmath.ca/childsa/forms/1zStuff/announce.php?comp=dates");
  try {
    const page=await collectVisible("ChildsMath");
    const rows=parsePage(page,cfg,"ChildsMath");
    assert.equal(rows.filter(i=>i.type==="Assignment").length,9);
    assert.deepEqual(rows.filter(i=>i.type==="Test").map(i=>i.time),["",""]);
    assert.equal(rows.filter(i=>i.type==="Material").length,2);
    assert.equal(parsePage(page,{...cfg,courses:[]},"ChildsMath").length,0);
    const base="https://www.childsmath.ca/childsa/forms/1zStuff/announce.php";
    assert.equal(validPortalQuery(new URL(base+"?get_group_content=4&group_number=2"),"ChildsMath"),true);
    assert.equal(validPortalQuery(new URL(base+"?get_content=23"),"ChildsMath"),true);
    assert.equal(validPortalQuery(new URL(base+"?get_content=23&token=x"),"ChildsMath"),false);
  } finally {close();}
});
