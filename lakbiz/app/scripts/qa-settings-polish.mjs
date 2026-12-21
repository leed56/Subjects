import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const origin = process.env.QA_ORIGIN || "http://127.0.0.1:3186";
const expectedSha = process.env.QA_SHA;
const dir = join(tmpdir(), "lakbiz-settings-polish-qa");
await mkdir(dir,{recursive:true});
const today = new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Colombo"}).format(new Date());
const future = new Date(Date.now()+365*86400000).toISOString();
const fixture = {
  business:{name:"Northwind Cooling",phone:"0770000000",address:"Test site, Colombo",vatRegistered:false},
  customers:[{id:"c1",name:"Synthetic Customer",phone:"0770000001",type:"individual",creditBalance:0}],
  acJobs:[{id:"ac-demo",jobNo:"JOB-QA-001",customerName:"Synthetic Customer",customerId:"c1",phone:"0770000001",address:"Test site",date:today,scheduledDate:today,scheduledTime:"09:30",jobType:"installation",status:"scheduled",brand:"Daikin",btu:18000,description:"Daikin 18000 BTU",unitCount:1,quotedAmount:10000,depositAmount:2000,assignedTechnician:"Ravi"}],
};
let resetRequests=0;
let members=[
  {userId:"owner",email:"owner@example.test",role:"owner",createdAt:today},
  {userId:"staff",email:"staff@example.test",role:"technician",createdAt:today},
];
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1364,height:686},serviceWorkers:"block"});
const issues=[];let screenshots=0;
await context.addCookies([{name:"lakbiz-demo-mode",value:"1",url:origin}]);
await context.route("**/*",async route=>{
  const req=route.request(), url=new URL(req.url());
  if(url.origin!==origin)return route.abort();
  const json=(data)=>route.fulfill({json:data});
  if(url.pathname.endsWith("/api/settings/team")){
    if(req.method()==="GET")return json({ok:true,members});
    if(req.method()==="POST"){
      const body=req.postDataJSON();
      if(body.action==="reset_password"){resetRequests++;return json({ok:true});}
      if(body.action==="remove_member"){members=members.filter(m=>m.userId!==body.userId);return json({ok:true});}
      if(body.action==="update_role"){members=members.map(m=>m.userId===body.userId?{...m,role:body.role}:m);return json({ok:true});}
      members.push({userId:"new",email:body.email,role:body.role,createdAt:today});return json({ok:true});
    }
  }
  if(url.pathname.endsWith("/api/messages/status"))return json({configured:true,whatsappConfigured:false});
  if(!["GET","HEAD"].includes(req.method())||url.pathname.includes("/api/"))return route.abort();
  return route.continue();
});
await context.routeWebSocket("**/*",socket=>socket.close());
await context.addInitScript(({fixture,future,today})=>{
  localStorage.setItem("lakbiz-org-demo",JSON.stringify({id:null,name:"Northwind Cooling",sector:"ac_hvac",role:"owner",isAuthenticated:false}));
  localStorage.setItem("lakbiz-subscription-demo",JSON.stringify({planId:"pro",status:"active",billingCycle:"annual",trialEndsAt:future,currentPeriodEnd:future,addons:[],isDemo:true}));
  localStorage.setItem("lakbiz-locale","en");
  if(!localStorage.getItem("lakbiz-app-data-v2-demo-ac_hvac"))localStorage.setItem("lakbiz-app-data-v2-demo-ac_hvac",JSON.stringify(fixture));
  if(!localStorage.getItem("lakbiz-notification-log-v1:demo:ac_hvac"))localStorage.setItem("lakbiz-notification-log-v1:demo:ac_hvac",JSON.stringify([
    {id:"sample-failed",channel:"api_sms",templateId:"job_service_due",recipientName:"Synthetic failed",recipientPhone:"0770000010",messageBody:"Reminder",contextType:"ac_job",sentAt:today+"T01:00:00Z",delivery:"api_failed"},
    {id:"sample-sent",channel:"api_sms",templateId:"job_service_due",recipientName:"Synthetic accepted",recipientPhone:"0770000011",messageBody:"Reminder",contextType:"ac_job",sentAt:today+"T01:01:00Z",delivery:"api_sent"}
  ]));
},{fixture,future,today});
const page=await context.newPage();
page.on("pageerror",err=>issues.push(err.message));
page.setDefaultTimeout(16000);
async function open(path) {
  await page.goto(origin+"/lakbiz/"+path,{waitUntil:"domcontentloaded"});
  await page.locator("main h1").first().waitFor({state:"visible"});
  if(expectedSha) assert.equal(await page.locator("body").getAttribute("data-lakbiz-build-sha"),expectedSha);
  await page.evaluate(()=>document.fonts.ready);
}
async function shot(name,width,height){
  await page.setViewportSize({width,height});
  await page.waitForTimeout(180);
  const bad=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2||document.body.innerText.includes("This page could not load"));
  if(bad)issues.push(name+" "+width+" overflow or recovery");
  await page.screenshot({path:join(dir,name+"-"+width+".png"),animations:"disabled"});screenshots++;
}
async function checkSizes(name){
  for(const [w,h] of [[1364,686],[1440,900],[375,812],[390,844]])await shot(name,w,h);
  await page.setViewportSize({width:1364,height:686});
}
try {
  await open("settings/team");
  await page.getByText("staff@example.test",{exact:true}).waitFor();
  await checkSizes("team");
  await page.getByRole("button",{name:"Add member"}).click();
  const add=page.locator("#new-team-member");
  await add.locator('input[type="email"]').fill("newstaff@example.test");
  await add.locator('input[type="password"]').first().fill("ExampleTest123!");
  await add.locator('input[type="password"]').nth(1).fill("ExampleTest123!");
  await shot("add-member",375,812);
  await page.getByRole("button",{name:"Create user",exact:true}).click();
  await page.getByText("newstaff@example.test",{exact:true}).waitFor();
  await page.setViewportSize({width:1364,height:686});
  await page.getByRole("searchbox").fill("newstaff");
  assert.equal(await page.getByText("staff@example.test",{exact:true}).count(),0);
  await page.getByRole("button",{name:"Reset password",exact:true}).click();
  await shot("reset",375,812);
  const resetDialog=page.getByRole("dialog").filter({hasText:"newstaff@example.test"});
  await resetDialog.locator('input[type="password"]').first().fill("SyntheticReset123!");
  await resetDialog.locator('input[type="password"]').nth(1).fill("SyntheticReset123!");
  await resetDialog.getByRole("button",{name:"Reset password",exact:true}).click();
  await resetDialog.waitFor({state:"hidden"});
  assert.equal(resetRequests,1);
  await page.setViewportSize({width:1364,height:686});
  await open("settings/plans");
  await page.getByText("Period ends",{exact:false}).waitFor();
  assert.equal(await page.getByText("Trial ends",{exact:true}).count(),0);
  await page.getByText("Annual reference price",{exact:true}).waitFor();
  await checkSizes("plans");
  await open("settings/shop");
  const name=page.locator('input[name="name"]');
  await name.waitFor();await name.fill("Northwind Cooling QA");
  await page.getByText("Northwind Cooling QA",{exact:true}).first().waitFor();
  await checkSizes("shop");
  await page.setViewportSize({width:375,height:812});
  await page.getByRole("button",{name:/Invoice preview/}).click();
  await page.getByText("Northwind Cooling QA",{exact:true}).first().waitFor();
  await shot("mobile-invoice-preview",375,812);
  await page.setViewportSize({width:1364,height:686});
  await page.getByRole("button",{name:"Save",exact:true}).first().click();
  await page.getByText("Saved on this device",{exact:true}).first().waitFor();
  await open("settings/shop");
  await page.waitForFunction(()=>document.querySelector('input[name="name"]')?.value==="Northwind Cooling QA");
  await open("settings/notifications");
  await page.getByText("Synthetic failed",{exact:true}).waitFor();
  await checkSizes("messages");
  const days=page.locator('[data-ui="ac-service-notification-settings"] input[type="number"]');
  await days.fill("5");
  await page.getByRole("button",{name:"Add",exact:true}).click();
  await page.getByRole("button",{name:"Save",exact:true}).first().click();
  await page.getByText("Settings saved",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Failed only",exact:true}).click();
  assert.equal(await page.getByText("Synthetic accepted",{exact:true}).count(),0);
  await open("jobs");
  await page.getByText("JOB-QA-001",{exact:true}).waitFor();
  await page.getByText("Quote balance",{exact:true}).waitFor();
  assert.match(await page.locator(".hv-dispatch").first().innerText(),/8,000/);
  await page.getByRole("link",{name:"Call Synthetic Customer"}).waitFor();
  await checkSizes("jobs");
  await page.getByRole("button",{name:"Assign / edit",exact:true}).click();
  await page.getByRole("navigation",{name:"Jump to section"}).waitFor();
  await shot("edit-job",375,812);
} finally {
  console.log(JSON.stringify({screenshots,dir,issues}));
  await browser.close();
}
assert.deepEqual(issues,[]);
