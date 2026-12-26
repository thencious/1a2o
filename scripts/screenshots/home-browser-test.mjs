import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "../../apps/web/node_modules/@playwright/test/index.mjs";
import { mocks as messageMocks } from "./fixtures/message-mocks.mjs";
import { basics, bundle, html } from "./shared.mjs";
import { editorDocument } from "../../apps/web/utils/todo/editor-document.ts";

const manifest = JSON.parse(readFileSync("apps/web/public/open-todo-zero/offline-assets.json", "utf8"));

const destination = ".context/qa/home";
mkdirSync(destination, {recursive:true});
const script=await bundle({
  source: `
    import React,{useState} from "react";
    import {createRoot} from "react-dom/client";
    import {SWRConfig} from "swr";
    import {PathnameContext,SearchParamsContext} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
    import {NuqsTestingAdapter} from "nuqs/adapters/testing";
    import {ComposeModalProvider} from "@/providers/ComposeModalProvider";
    import {TooltipProvider} from "@/components/ui/tooltip";
    import {MailAccountThemeProvider} from "@/providers/MailAccountThemeProvider";
    import {WorkspaceRetentionProvider, WorkspaceRetentionOutlet, RetainedWorkspaceRoute} from "@/components/WorkspaceRetention";
    import {ThemeProvider} from "@/components/theme-provider";
    import {UnifiedMonthCalendar} from "@/app/(app)/[emailAccountId]/calendars/UnifiedMonthCalendar";
    import {HomeWorkspace} from "./apps/web/app/(app)/[emailAccountId]/home/HomeWorkspace";
    import {TodoWorkspace} from "./apps/web/app/(app)/[emailAccountId]/todo/TodoWorkspace";
    import Agents from "./apps/web/app/(app)/[emailAccountId]/agents/page";
    import {MessagesWorkspace} from "./apps/web/app/(app)/[emailAccountId]/messages/MessagesWorkspace";
    const calendars=["Studio","Personal","Projects"].map((name,i)=>({
      id:"cal"+i,connectionId:"g",calendarId:name,name,accountEmail:"studio@example.com",provider:"google",writable:true,primary:i===0
    }));
    const today=new Date();
    const at=(hour)=>new Date(today.getFullYear(),today.getMonth(),today.getDate(),Math.floor(hour),hour*60%60).toISOString();
    const offset=Math.min(19, Math.max(0,today.getHours()-1));
    const events=["Design review","Weekly planning","Lunch with Mina","Revised samples","Team check-in"].map((title,i)=>({
      id:"event"+i,calendarKey:"cal"+(i%3),title,location:"Studio",description:"",guests:[],etag:"v1",editable:true,recurring:false,
      allDay:false,start:at(offset+i),end:at(offset+i+(i===2?.5:1)),descriptionLocked:false
    }));
    const data={calendars,events,warnings:[]};
    const swr={fetcher:async()=>({...data,opens:{}})};
    function App(){
      const [href,go]=useState("/showcase-account/home?accountScope=all");
      const [path,query]=href.split("?");
      const search=React.useMemo(()=>new URLSearchParams(query||"accountScope=all"),[query]);
      window.navigate=go;
      return <PathnameContext.Provider value={path}><SearchParamsContext.Provider value={search}>
        <ComposeModalProvider><WorkspaceRetentionProvider><WorkspaceRetentionOutlet>
        {path.endsWith("/home")?<RetainedWorkspaceRoute><HomeWorkspace userId="demo"/></RetainedWorkspaceRoute>
         :path.endsWith("/calendars")?<RetainedWorkspaceRoute><UnifiedMonthCalendar userId="demo"/></RetainedWorkspaceRoute>
         :path.endsWith("/messages")?<RetainedWorkspaceRoute><MessagesWorkspace/></RetainedWorkspaceRoute>
         :path.endsWith("/notes")?<RetainedWorkspaceRoute><TodoWorkspace workspace="notes"/></RetainedWorkspaceRoute>
         :path.endsWith("/todo")?<RetainedWorkspaceRoute><TodoWorkspace/></RetainedWorkspaceRoute>
         :path.endsWith("/agents")?<Agents/>:<RetainedWorkspaceRoute><p>Another workspace</p></RetainedWorkspaceRoute>}
        </WorkspaceRetentionOutlet></WorkspaceRetentionProvider></ComposeModalProvider>
      </SearchParamsContext.Provider></PathnameContext.Provider>;
    }
    window.saves=[];window.completed=[];window.mailActions=[];
    window.saveItems=async (workspace,input)=>{
      const response=await fetch("/test/save?workspace="+workspace,{method:"POST",body:JSON.stringify(input)});
      return {data:await response.json()};
    };
    window.fixture={sent:[],send:async input=>{
      window.fixture.sent.push(input);
      return {data:{pendingMessageID:"sent"+window.fixture.sent.length,chatID:input.chatId}};
    }};
    localStorage.setItem("1a2o.default-agent-editor",JSON.stringify("chat"));
    createRoot(document.getElementById("root")).render(<SWRConfig value={swr}><ThemeProvider attribute="class" defaultTheme="dark" disableTransitionOnChange><NuqsTestingAdapter><TooltipProvider><MailAccountThemeProvider><div className="workspace-root contents mail-account-theme" style={{"--mail-hue":0,"--mail-saturation":"0%"}}><App/></div></MailAccountThemeProvider></TooltipProvider></NuqsTestingAdapter></ThemeProvider></SWRConfig>);
  `,
  mocks:{
    ...basics,
    ...messageMocks,
    "@/providers/EmailAccountProvider":`
      import React from "react";
      const Account=React.createContext({emailAccountId:"studio",userEmail:"studio@example.com",provider:"google",emailAccount:{email:"studio@example.com",id:"studio",name:"Studio",account:{provider:"google"}}});
      export const EmailAccountSnapshotProvider=({children})=>children;
      export const EmailAccountScopeProvider=({children,emailAccount})=><Account.Provider value={{emailAccount,emailAccountId:emailAccount.id,userEmail:emailAccount.email,provider:"google"}}>{children}</Account.Provider>;
      export const useAccount=()=>React.useContext(Account);`,
    "@/hooks/useThread":`
      import {useAccount} from "@/providers/EmailAccountProvider";
      export function useThread({id,emailAccountId}){
        if(emailAccountId!==useAccount().emailAccountId)throw new Error("reader mailbox mismatch");
        const i=Number(id.slice(4));const account=emailAccountId+"@example.com";
        const message={id:"message"+i,threadId:id,labelIds:["INBOX"],date:new Date().toISOString(),internalDate:String(Date.now()),
          headers:{from:"Avery Reed <avery@example.com>",to:account,subject:"New samples",date:new Date().toUTCString(),"message-id":"<msg1@example.com>"},
          textPlain:"These are the new finish options for the studio. Which one should we use for the prototype?",snippet:"New finishes",attachments:[]};
        return {data:{thread:{id,messages:[message]}},mutate:()=>{}};
      }`,
    "../mail/use-thread-actions":`export function useThreadActions({rows,emailAccountId}){
      const act=op=>async ([key],value)=>{
        if(rows.get(key).selection.emailAccountId!==emailAccountId)throw new Error("wrong action account");
        window.mailActions.push({key,emailAccountId,op,value});return [key];
      };return {markRead:act("read"),setStarredState:act("star"),setReadState:act("toggle"),archive:act("archive"),trash:act("trash")}
    }`,
    "@/utils/actions/mail":'export const deleteDraftAction=async()=>({});;export const discardComposeDraftAction=async()=>({data:{}}),saveComposeDraftAction=async()=>({data:{}}),updateDraftAction=async()=>({data:{}});',
    "@/utils/actions/scheduled-email":'export const createScheduledEmailAction=async()=>({});;export const cancelScheduledEmailAction=async()=>({data:{}}),cancelEmailReminderAction=async()=>({data:{}}),retryScheduledEmailAction=async()=>({data:{}}),scheduleEmailAction=async()=>({data:{}});',
    "@/utils/actions/translate":'export const translateEmailAction=async()=>({});;export const translateThreadAction=async()=>({data:{}});',
    "@/utils/actions/calendar-invitation":'export const respondToCalendarInvitationAction=async()=>({});',
    "@/utils/actions/snippet":'export const createSnippetAction=async()=>({});;export const updateSnippetAction=async()=>({data:{}});',
    "@/components/LoadingContent":basics["@/components/LoadingContent"],
    "@/utils/error":basics["@/utils/error"]+"export const UNEXPECTED_ACTION_ERROR_MESSAGE='Error';export class SafeError extends Error{};",
    "@/utils/hash":"export const hash=()=> 'fixture';",
    "next/navigation":`
      import { useContext } from "react";
      import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
      export const usePathname=()=>useContext(PathnameContext), useSearchParams=()=>useContext(SearchParamsContext), useSelectedLayoutSegments=()=>null, useRouter=()=>({push:window.navigate,replace:window.navigate});`,
    "next/dynamic":`import React from "react";export default load=>React.lazy(()=>load().then(component=>({default:component})))`,
    "next/link":`export default function Link({children,href,prefetch,onNavigate,...props}){
      return <a href={href} onClick={event=>{
        if(event.ctrlKey || event.metaKey)return;
        onNavigate?.(event);
        if(event.defaultPrevented)return;
        event.preventDefault();
        window.navigate(href);
      }} {...props}>{children}</a>}`,
    "@/hooks/useUser":'export const useUser=()=>({data:{id:"demo"}});',
    "@/hooks/useAccounts":`
      const data={emailAccounts:["studio","personal","team"].map((id)=>({id,name:id,email:id+"@example.com",account:{provider:"google",disconnectedAt:null},includeInAllAccounts:true}))};
      export const useAccounts=()=>({data}), combinedMailAccounts=()=>data.emailAccounts;`,
    "@/utils/mail-engine/MailEngineHost":"export const useMailEngineDemand=()=>{};export const MailCoverageGate=({children})=>children;",
    "../mail/use-combined-mail-threads":`
      const user={todo:{id:"todo",name:"To Reply"},updates:{id:"updates",name:"Notification"},ads:{id:"ads",name:"Marketing"}};
      export const useLabelsByAccount=()=>({studio:user,team:user,personal:user});`,
    "../mail/use-engine-mail-threads":`
      const senders=["Mina Park","Lucas Chen","Avery Reed","Jun Wei","Arden Studio","Kate Young","Sam Wright","Leah Wilson","Kit Avery","Reese Stone"];
      const subjects=["Prototype drawings ready for review","Next week’s planning session","Re: New samples and finish options","Updated proposal for January","Invoice for the studio booking","Seating plan and room access","Project wrap-up and next steps","Follow-up from yesterday","Design notes","Invitation to exhibit"];
      const threads=senders.map((from,i)=>({
        account:{id:["studio","team","personal"][i%3],email:["studio","team","personal"][i%3]+"@example.com"},
        id:"mail"+i,messages:[{id:"message"+i,internalDate:String(Date.now()-60000*(i*13+1)),labelIds:["INBOX",["todo","updates","ads"][i%3],...(i===0||i===2||i===3?["UNREAD"]:[])],
        headers:{from:from+" <demo"+i+"@example.com>",subject:subjects[i],to:"studio@example.com"}}]
      }));
      export const useEngineMailThreads=({query})=>({threads:query.q?threads.filter(t=>JSON.stringify(t).toLowerCase().includes(query.q.toLowerCase())):threads});`,
    "@/utils/actions/calendar-visibility":"export const saveCalendarVisibilityAction=async()=>({data:{}});",
    "@/utils/actions/calendar-month":'export const saveMonthEventAction=async()=>({data:{id:"new"}});export const deleteMonthEventAction=async()=>({data:{success:true}});',
    "@/utils/actions/notes":`export const saveQuickNoteAction=async d=>{window.saves.push(d);await new Promise(r=>setTimeout(r,220));return window.failSave?{serverError:"failed"}:{data:{id:d.id}}}; export const saveNotesAction=d=>window.saveItems("notes",d), noteToTaskAction=async()=>({}), taskToNoteAction=async()=>({}),analyzeNotesAction=async()=>({});`,
    "@/utils/actions/todo":`export const setTaskCompletionAction=async d=>{await fetch("/test/complete?"+new URLSearchParams(d));window.completed.push(d.id);return {data:{revision:"2"}}}; export const saveTodoAction=d=>window.saveItems("tasks",d), confirmTaskTitleAction=async()=>({data:{}}), analyzeTodoAction=async()=>({data:{}}),getTodoPreferencesAction=async()=>({data:{pending:[]}}), saveTodoPreferencesAction=async()=>({}), syncTodoCalendarAction=async()=>({data:{kind:"skipped"}}),runTodoRemindersAction=async()=>({data:{}});;export const resolveTodoCalendarAction=async()=>({data:{}});`,
    "@/utils/actions/agents":`export async function agentCommandAction(input){if(input.op==="prepare")return {data:await (await fetch("/test/agent")).json()};return {data:input.op==="connect"?{url:"ws://localhost:3996/terminal?"+new URLSearchParams(input)}:{}}}`,
    "@/utils/fetch":'export const fetchWithAccount=async()=>({ok:true,json:async()=>({})});',
    "@/utils/redirect":"export const redirectToSafeUrl=()=>{};",
    "@/components/Toast":"export const toastError=()=>{},toastInfo=()=>{},toastSuccess=()=>{};;export const toastUndo=async()=>({data:{}});",
    "@/hooks/useProductAnalytics":"export const useProductAnalytics=()=>({captureAction(){}});",
  },
});
const fixture=html(script,"#root{height:100dvh;display:flex;flex-direction:column}");
const panels=["Studio launch","Weekly planning"].map((chat_title,i)=>({id:`p${i}`,chat_id:`thread${i}`,chat_title,cwd:"/demo",model:"",effort:"Default"}));
const now=Date.now();
const tasks=["Send final artwork","Approve sample delivery","Review the launch checklist","Prepare sketches","Book train tickets","Set up workshop"].map((title,i)=>({id:`task${i}`,title,createdAt:i+1,completedAt:null,priority:i<2?"Urgent":i<4?"Important":"Unimportant",due:i===4?null:now+(i*12-1)*3_600_000}));
const records={
  tasks:{revision:"1",tasks:tasks.map((task,order)=>({...task,priority:"important",notes:"",order}))},
  notes:{revision:"1",tasks:Array.from({length:65},(_,i)=>({id:`note${i}`,order:i,createdAt:Date.now()-i*86_400_000,title:i?`Review ${i}`:"Production notes",notes:`# ${i?"Review "+i:"Production notes"}\n${i===11?"Zinnia packaging sample":"Shared sample ideas for the studio"}`}))},
};
if(process.argv.includes("--editor")){
  for(const entry of [records.tasks.tasks[2],records.notes.tasks[11]])
    entry.notes+="\n![Studio preview](http://localhost:3996/example.svg)\n";
}
const items=["Project group","Mina Park","Lucas Chen","Studio team","Avery Reed","Kai Wood","Reese Stone","Alex Huang"].map((title,i)=>({
  readOnly:i===3,account:"studio@example.com",id:`chat${i}`,accountId:"app",title,network:["WhatsApp","LinkedIn","Discord","SMS"][i%4],
  ruleLabel:["Business","Casual","Notification",null][i%4],
  preview:["The finishes look great!","Can we meet a little earlier?","Sent you the revised model.","See you at the studio.","Thanks for getting back to me.","The samples just arrived.","Coffee tomorrow?","I’ll send it over."][i],
  group:i===0,unread:i===0||i===1?1:0,time:new Date(now-60_000*(i*7+2)).toISOString()
}));
const browser=await chromium.launch({channel:process.argv[2]||"chrome"});
try {
  const page=await browser.newPage({viewport:{width:1310,height:834}});
  page.setDefaultTimeout(8000);
  const errors=[];
  page.on("pageerror",error=>{errors.push(error.message);console.error(error.message)});
  page.on("console",msg=>{if(msg.type()==="error")console.error(msg.text().slice(0,210))});
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.origin!=="http://localhost:3996")return route.abort();
    if(url.pathname==="/test")return route.fulfill({contentType:"text/html",body:fixture});
    if(url.pathname==="/example.svg")return route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="140" height="60"><rect width="140" height="60" fill="#578193"/></svg>'});
    const workspace=url.searchParams.get("workspace")==="notes"?"notes":"tasks";
    const record=records[workspace];
    const legacy=process.argv.includes("--stale-editor");
    const editorPath=url.pathname.replace(`/workspace-editor/${manifest.version}/`,"/open-todo-zero/");
    if(/^\/open-todo-zero\/(?:vendor\/)?[\w.-]+\.(?:js|mjs|css|woff2)$/.test(editorPath)){
      const path="apps/web/public"+editorPath;
      if (url.pathname==="/open-todo-zero/app.js") {
        // A prior worker returns bytes that predate editor selection confirmation.
        const body=readFileSync(path,"utf8").replace('document.documentElement.dataset.editorItem = task?.id ?? "";','');
        return route.fulfill({body,contentType:"text/javascript"});
      }
      return route.fulfill({path,contentType:url.pathname.endsWith(".css")?"text/css":url.pathname.endsWith(".woff2")?"font/woff2":"text/javascript"});
    }
    if(url.pathname==="/api/user/todo/app"){
      const template=readFileSync("apps/web/public/open-todo-zero/"+(workspace==="notes"?"notes":"index")+".html","utf8");
      const bootstrap={...record,workspace,aiAvailable:false,windowsNotifications:false,preferences:{}};
      const doc=editorDocument(template,manifest.version,bootstrap);
      return route.fulfill({contentType:"text/html",body:legacy?doc.replace(`/workspace-editor/${manifest.version}/`,"/open-todo-zero/"):doc});
    }
    if(url.pathname==="/test/save"){
      const payload=route.request().postDataJSON();
      assert.equal(payload.revision,record.revision);
      record.tasks=payload.tasks;
      record.revision=String(Number(record.revision)+1);
      return route.fulfill({json:{revision:record.revision}});
    }
    if(url.pathname==="/test/complete"){
      const id=url.searchParams.get("id");
      const task=tasks.find(t=>t.id===id);
      task.completedAt=url.searchParams.get("done")==="true"?Date.now():null;
      return route.fulfill({json:{}});
    }
    if(url.pathname==="/test/agent"){
      const added={...panels[0],id:"p2",chat_id:"thread2",chat_title:"New Codex chat"};
      panels.push(added);
      return route.fulfill({json:added});
    }
    if(url.pathname==="/api/user/messages/receipt"){
      const id=url.searchParams.get("pendingId");
      const chatId=url.searchParams.get("chatId");
      const text=chatId==="chat8"?"Reply on LinkedIn":"Updated from the full tab";
      return route.fulfill({json:{id,chatId,text,sender:"You",outgoing:true,deleted:false,time:new Date().toISOString(),status:"SENT",attachments:[]}});
    }
    if(url.pathname==="/api/user/messages/thread"){
      const item=items.find(row=>row.id===url.searchParams.get("chatId"));
      const lines=["Can you send me the design files?","I uploaded them to the project folder.",item.preview];
      const messages=lines.map((text,i)=>({id:item.id+"-m"+i,chatId:item.id,text,sender:i===1?"You":"Mina",time:new Date(now-60_000*(5-i)).toISOString(),outgoing:i===1,canReply:!item.readOnly,canReact:!item.readOnly,deleted:false,attachments:[]}));
      return route.fulfill({json:{items:messages,hasMore:false,cursor:null}});
    }
    const json={
      "/api/user/todo/state":url.searchParams.has("view")?record.tasks:record,
      "/api/user/todo/priorities":tasks,
      "/api/user/agents":{panels,tasks:[]},
      "/api/user/agents/metadata":{chats:panels.map((p,i)=>({id:p.chat_id,title:p.chat_title,lastEndedAt:100-i})),levels:{}},
      "/api/user/calendar/defaults":{defaultCalendarId:"cal0",meetingProvider:"google_meet",zoomMeetingUrl:""},
      "/api/user/calendar/visibility":{visibleIds:["cal0","cal1","cal2"]},
      "/api/user/automation/workflows":url.searchParams.has("view")?[]:{revision:"1",rules:[
        {id:"draft",enabled:true,trigger:"messages.command",name:"Draft a reply",command:"/draft",actions:[{kind:"general.input"}]}
      ]},
      "/api/user/automation":{enabled:true,rules:[]},
      "/api/user/messages/participants":{supported:false,participants:[]},
      "/api/user/messages/status":{running:true,accounts:[]},
      "/api/user/messages/groups":[{id:"chat4",title:"Avery Reed",members:[items[4],{...items[4],id:"chat8",network:"LinkedIn"}]}],
      "/api/user/messages/conversations":url.searchParams.has("cursor")
        ? {items:[{...items[7],id:"chat7",title:"Older studio contact",time:new Date(now-8_640_000).toISOString()}],hasMore:false,cursor:null}
        : {items:items.slice(0,7),cursor:"older",hasMore:true},
    }[url.pathname]??[];
    return route.fulfill({json});
  });
  const counts={cli:0,chat:0};
  let sends=0;
  await page.routeWebSocket("**/*", socket=>{
    const params=new URL(socket.url()).searchParams;
    if(params.get("view")!=="app"){
      counts.cli++;
      socket.send(JSON.stringify({type:"output",data:"Review the next milestones.\r\n\u001b[32mConfirm the meeting time\u001b[0m\r\n› ",cols:80,rows:24,managedResize:true}));return;
    }
    counts.chat++;
    socket.onMessage(data=>{
      const {type,token}=JSON.parse(data);
      if(type==="send"||type==="steer")sends++;
      socket.send(JSON.stringify({type:"result",action:type,token,result:{data:[]}}));
    });
    const turn={id:"turn",status:"completed",items:[
      {id:"prompt",type:"userMessage",content:[{type:"text",text:"What’s left for the launch this week?"}]},
      {id:"response",type:"agentMessage",text:"The drawings and event schedule are ready. Two items still need your review.\n\n- Approve the sample delivery window.\n- Send the final artwork to the studio.\n\nI’ve updated the checklist with both deadlines."}
    ]};
    socket.send(JSON.stringify({type:"ready",threadId:params.get("threadId"),turns:[turn]}));
  });
  await page.goto("http://localhost:3996/test");
  const section=tab=>page.locator(`[data-home-section="${tab}"]`);
  const prompt=page.locator('[data-agent-editor="chat"] textarea[data-agent-input]:visible:enabled');
  const note=section("notes").getByRole("textbox",{name:"Note",exact:true});
  const divider=key=>page.locator(`[data-home-resize="${key}"]`);
  const box=tab=>section(tab).boundingBox();
  const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1,`Expected ${expected}, got ${actual}`);
  const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  async function checkMail(){
    const mail=section("mail");
    await mail.getByRole("button",{name:"Compose email"}).click();
    await page.getByRole("dialog",{name:"New Message"}).waitFor();
    await page.locator('[data-compose-expanded] [contenteditable=true]').first().waitFor();
    await snapshot("mini-compose",1280,788);
    await page.getByRole("button",{name:"Close compose"}).click();
    await mail.getByRole("button",{name:"Search mail"}).click();
    await mail.getByRole("searchbox",{name:"Search mail"}).fill("Avery Reed");
    await mail.getByText("Mina Park").waitFor({state:"hidden"});
    await mail.getByText("Avery Reed",{exact:true}).click();
    await mail.locator('[data-mail-reader-account-id="personal"]').waitFor();
    await mail.getByText(/These are the new finish/).waitFor();
    await snapshot("mini-mail",1280,788);
    await mail.getByRole("button",{name:"Reply",exact:true}).first().click();
    const reply=mail.locator('[data-inline-reply] [contenteditable=true]').first();
    await reply.waitFor();
    await reply.click();
    await page.keyboard.type("Thanks for the sample.");
    await snapshot("mini-mail-reply",1280,788);
    await smallPanel("mail","mini-mail-small");
    assert.match(await reply.innerText(),/Thanks for the sample/);
    await page.setViewportSize({width:1280,height:788});
    await mail.getByRole("button",{name:"Pop out draft"}).click();
    await page.locator('[data-compose-expanded]').waitFor();
    await snapshot("mini-mail-pop",1280,788);
    assert.match(await page.locator("[data-compose-expanded]").innerText(),/Thanks for the sample/);
    await page.getByRole("button",{name:"Close compose"}).click();
    await mail.getByRole("button",{name:"Star",exact:true}).click();
    await mail.getByRole("button",{name:"Archive",exact:true}).click();
    await mail.getByRole("button",{name:"Close mail search"}).click();
    assert.deepEqual(await page.evaluate(()=>window.mailActions.map(({op,key,emailAccountId})=>[op,key,emailAccountId])),["read","star","archive"].map(op=>[op,"personal:mail2","personal"]));
  }
  async function smallPanel(tab,name){
    await page.setViewportSize({width:312,height:725});
    await frame();
    const panel=section(tab);
    await panel.scrollIntoViewIfNeeded();
    await frame();
    await panel.screenshot({path:`${destination}/${name}.png`});
    const overflow=await panel.evaluate(el=>{
      const header=el.querySelector("[data-home-header]:not([style*='display: none'])");
      return {panel:el.scrollWidth-el.clientWidth, header:header?header.scrollWidth-header.clientWidth:0};
    });
    assert.ok(overflow.panel<2 && overflow.header<2,tab+" overflow: "+JSON.stringify(overflow));
  }
  async function resize(key,dx,dy,cancel=false){
    const handle=divider(key);
    await handle.scrollIntoViewIfNeeded();
    const rect=await handle.boundingBox();
    const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
    const saved=()=>page.evaluate(()=>localStorage.getItem("1a2o:home:layout:demo"));
    const initial=await saved();
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:6});
    await frame();
    assert.equal(await saved(),initial);
    assert.equal(await handle.getAttribute("data-active"),"true");
    if(cancel)await page.keyboard.press("Escape");
    await page.mouse.up();
    await frame();
    if(cancel)assert.equal(await saved(),initial);
    assert.equal(await handle.getAttribute("data-active"),null);
  }
  async function snapshot(name,width,height){
    await page.setViewportSize({width,height});
    await page.evaluate(async()=>{await document.fonts.ready; await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
    await page.screenshot({path:`${destination}/${name}.png`});
  }
  try {
    if(process.argv.includes("--themes")){
      const { checkWorkspaceThemes } = await import("./workspace-themes.mjs");
      await checkWorkspaceThemes(page,snapshot);
      assert.deepEqual(errors,[]);
      assert.equal(sends,0);
    } else if(process.argv.includes("--stale-editor") || process.argv.includes("--editor")){
      await section("todo").getByText(tasks[2].title).click();
      const frame=section("todo").frameLocator("iframe");
      if(process.argv.includes("--stale-editor")){
        await section("todo").getByText(/Couldn’t open task/).waitFor({timeout:18000});
        console.log("Reproduced the old cached editor failure");
      }else{
        await frame.locator("#detail-title").waitFor();
        assert.equal(await frame.locator("#detail-title").inputValue(),tasks[2].title);
        for(const i of [4,1,2]){
          await frame.locator("#detail-title").press("Escape");
          await section("todo").getByText(tasks[i].title).click();
          await frame.locator(`html[data-home-editor][data-editor-item=task${i}]`).waitFor();
          assert.equal(await frame.locator("#detail-title").inputValue(),tasks[i].title);
        }
        console.log("Opened, closed, switched and reopened tasks despite the cached legacy script");
        async function checkMarkdownImage(editorFrame) {
          const photo=editorFrame.getByAltText("Studio preview");
          await photo.hover();
          await editorFrame.getByRole("button",{name:"Enlarge image"}).click();
          const viewer=page.locator("[data-image-viewport]");
          await viewer.waitFor();
          assert.ok((await viewer.boundingBox()).width>1000);
          await viewer.hover();
          await page.mouse.wheel(0,-180);
          await page.locator('[data-image-viewport][data-zoomed="true"]').waitFor();
          await page.keyboard.press("Escape");
          await viewer.waitFor({state:"hidden"});
          await photo.click();
          await editorFrame.locator(".cm-line").filter({hasText:"![Studio preview]"}).first().waitFor();
        }
        await checkMarkdownImage(frame);
        await section("notes").getByRole("button",{name:"Browse and search notes"}).click();
        await page.getByRole("searchbox",{name:"Search notes"}).fill("zinnia");
        await section("notes").getByText("Review 11",{exact:true}).click();
        await checkMarkdownImage(section("notes").frameLocator("iframe"));
        assert.deepEqual(errors,[]);
        console.log("Both Home editors opened full-window images and retained Markdown source editing");
      }
    } else if(process.argv.includes("--mail")){
      await checkMail();
      assert.deepEqual(errors,[]);
    } else {
    await prompt.first().waitFor();
    await section("messages").getByText("Project group").waitFor();
    await section("mail").getByText("Mina Park").waitFor();
    await section("todo").getByText(tasks[0].title).waitFor();
    await section("calendars").getByTitle(/Weekly planning/).waitFor();
    assert.equal(await page.locator("[data-home-section]").count(),6);
    for (const [tab,icon] of Object.entries({mail:"mail",messages:"messages-square",calendars:"calendar",todo:"list-checks",notes:"file-text"})) {
      const header=section(tab).locator("[data-home-header] h2 a");
      assert.equal(await header.locator("svg").first().evaluate((el,name)=>el.classList.contains("lucide-"+name),icon),true,tab+" tab icon");
    }
    await section("notes").getByRole("link",{name:"Note",exact:true}).waitFor();
    assert.equal(await prompt.count(),1);
    await snapshot("desktop",1310,834);
    const mailRows=section("mail").locator(".mail-account-row");
    const colorOf=locator=>locator.evaluate(el=>getComputedStyle(el).color);
    const backgroundOf=locator=>locator.evaluate(el=>getComputedStyle(el).backgroundColor);
    assert.notEqual(await backgroundOf(mailRows.nth(0)),await backgroundOf(mailRows.nth(1)),"The mailbox owns the row tint");
    assert.notEqual(await colorOf(mailRows.first()),await colorOf(section("mail").locator(".mail-marketing-row").first()),"Marketing stays muted on Home");
    const priorityColor=async index=>colorOf(section("todo").getByText(tasks[index].title,{exact:true}));
    assert.notEqual(await priorityColor(0),await priorityColor(1),"Overdue and urgent have distinct colors");
    assert.notEqual(await priorityColor(1),await priorityColor(2),"Important keeps the normal text color");
    const businessColor=await colorOf(section("messages").getByText("Business",{exact:true}).first());
    assert.notEqual(businessColor,await colorOf(section("messages").getByText("Casual",{exact:true}).first()));
    const stripeOf=locator=>locator.evaluate(el=>getComputedStyle(el).borderLeftColor);
    const homeStripe=await stripeOf(section("messages").locator('a[href*="chatId=chat0"]').first());
    const left=await box("mail"), middle=await box("calendars"), right=await box("agents");
    const row=await box("messages");
    const initialConnections={...counts};
    assert.equal(await page.locator("[data-home-resize]").count(),5);
    await resize("wide:6:x:0",52,0);
    near((await box("mail")).width,left.width+52);
    near((await box("messages")).width,left.width+52);
    near((await box("calendars")).width,middle.width-52);
    near((await box("agents")).width,right.width);
    await resize("wide:6:y0:0",0,-61);
    near((await box("mail")).height,left.height-61);
    near((await box("messages")).height,row.height+61);
    near((await box("calendars")).height,middle.height);
    await resize("wide:6:y1:0",0,43,true);
    near((await box("calendars")).height,middle.height);
    await divider("wide:6:y1:0").press("ArrowUp");
    near((await box("calendars")).height,middle.height-12);
    await divider("wide:6:y1:0").dblclick();
    near((await box("calendars")).height,middle.height);
    await resize("wide:6:x:1",-36,0);
    near((await box("agents")).width,right.width+36);
    await resize("wide:6:y2:0",0,-74);
    near((await box("agents")).height,right.height-74);
    await page.mouse.move(1,1);
    await snapshot("resized",1310,834);
    assert.deepEqual(counts,initialConnections);
    await page.reload();
    await prompt.waitFor();
    near((await box("agents")).width,right.width+36);
    near((await box("mail")).height,left.height-61);
    await section("notes").getByRole("button",{name:"Close Note"}).click();
    await resize("wide:5:x:0",-36,0);
    await page.getByRole("button",{name:"Add or remove panels"}).click();
    await page.getByRole("button",{name:"Note",exact:true}).click();
    await page.keyboard.press("Escape");
    await page.getByText("Reset layout").waitFor({state:"hidden"});
    near((await box("mail")).width,left.width+52);
    near((await box("agents")).height,right.height-74);
    const header = section("messages").locator("header");
    const prev=await section("calendars").evaluate(el=>el.style.order);
    await header.dragTo(section("calendars"));
    await frame();
    assert.equal(await section("messages").evaluate(el=>el.style.order),prev);
    await section("messages").locator("[data-home-grip]").press("ArrowLeft");
    await page.getByRole("button",{name:"Add or remove panels"}).click();
    await page.getByText("Reset layout").click();
    await page.keyboard.press("Escape");
    near((await box("mail")).width,left.width);
    near((await box("agents")).height,right.height);
    await snapshot("laptop",1040,626);
    await snapshot("tablet",782,1010);
    const tablet=await box("calendars");
    await resize("medium:6:y0:1",0,42);
    near((await box("calendars")).height,tablet.height+42);
    await snapshot("small",794,660);
    await snapshot("mobile",362,760);
    const mobile=await box("mail");
    await resize("stack:mail",0,55);
    near((await box("mail")).height,mobile.height+55);
    near((await box("messages")).height,mobile.height);
    await page.setViewportSize({width:1280,height:788});
    await divider("wide:6:y2:0").waitFor();
    const navigate=name=>page.evaluate(name=>window.navigate(`/showcase-account/${name}`),name);
    await note.fill("Keep this idea\nfor tomorrow");
    await prompt.fill("Unsent studio prompt");
    const noteSize=await box("notes");
    await resize("wide:6:y2:0",0,-38);
    near((await box("notes")).height,noteSize.height+38);
    assert.equal(await prompt.inputValue(),"Unsent studio prompt");
    assert.equal(await note.inputValue(),"Keep this idea\nfor tomorrow");
    await navigate("agents");
    await prompt.nth(1).waitFor();
    assert.equal(await prompt.first().inputValue(),"Unsent studio prompt");
    await prompt.nth(1).fill("Another unsent prompt");
    const first={...counts};
    await navigate("home");
    await section("agents").locator('[data-agent-panel=p1]:visible').waitFor();
    assert.equal(await note.inputValue(),"Keep this idea\nfor tomorrow");
    assert.equal(await prompt.inputValue(),"Another unsent prompt");
    await prompt.fill("Updated on Home");
    await section("agents").getByRole("button",{name:"Open Agents",exact:true}).click();
    await prompt.nth(1).waitFor();
    assert.equal(await prompt.nth(1).inputValue(),"Updated on Home");
    await navigate("home");
    await note.waitFor();
    assert.deepEqual(counts,first);
    assert.equal(sends,0);
    await page.reload();
    await prompt.waitFor();
    assert.equal(await prompt.inputValue(),"Updated on Home");
    assert.equal(await note.inputValue(),"Keep this idea\nfor tomorrow");
    await section("mail").getByText("To Reply").first().waitFor();
    const grip=tab=>section(tab).locator("[data-home-grip]");
    const area=tab=>section(tab).evaluate(el=>el.style.order);
    const prior=await area("mail");
    near((await box("notes")).height,noteSize.height+38);
    await grip("mail").dragTo(section("messages"));
    assert.equal(await area("messages"),prior);
    await section("agents").getByRole("button",{name:"Close Agents"}).click();
    assert.equal(await section("agents").isVisible(),false);
    await page.reload();
    await section("mail").getByText("To Reply").first().waitFor();
    assert.equal(await area("messages"),prior);
    assert.equal(await section("agents").isVisible(),false);
    await page.getByRole("button",{name:"Add or remove panels"}).click();
    await page.getByRole("button",{name:"Agents",exact:true}).click();
    await page.keyboard.press("Escape");
    await section("agents").locator('[data-agent-panel=p1]:visible').waitFor();
    await section("notes").getByRole("button",{name:"Browse and search notes"}).click();
    const search=page.getByRole("searchbox",{name:"Search notes"});
    await section("notes").getByText("Review 39",{exact:true}).scrollIntoViewIfNeeded();
    await section("notes").getByText("Review 64",{exact:true}).waitFor({state:"attached"});
    await search.fill("zinnia");
    await snapshot("search",1280,788);
    await section("notes").getByText("Review 11",{exact:true}).click();
    const notesFrame=section("notes").frameLocator("iframe");
    await notesFrame.locator("html[data-home-editor][data-editor-item=note11]").waitFor();
    const editor=notesFrame.locator("#editor-mount [contenteditable=true]").first();
    await editor.waitFor();
    await snapshot("mini-note",1280,788);
    assert.equal(await notesFrame.locator("#detail-pane").evaluate(el=>el.clientHeight===el.ownerDocument.defaultView.innerHeight),true);
    assert.ok(await notesFrame.locator("#delete-note").evaluate(el=>el.getBoundingClientRect().right<=el.ownerDocument.defaultView.innerWidth));
    assert.match(await editor.innerText(),/Zinnia packaging sample/);
    await smallPanel("notes","mini-note-small");
    await page.setViewportSize({width:1280,height:788});
    await editor.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" from Home");
    await notesFrame.locator("html").evaluate(el=>el.ownerDocument.defaultView.homeMarker="retained");
    const fullNote=section("notes").getByRole("link",{name:"Open in Notes"});
    assert.match(await fullNote.getAttribute("href"),/noteId=note11/);
    await fullNote.click();
    const fullFrame=page.frameLocator("iframe[data-workspace-editor]:visible");
    await fullFrame.locator("html:not([data-home-editor])[data-editor-item=note11]").waitFor();
    assert.equal(await fullFrame.locator("html").evaluate(el=>el.ownerDocument.defaultView.homeMarker),"retained");
    await page.evaluate(()=>window.navigate("/showcase-account/home?accountScope=all"));
    await notesFrame.locator("html[data-home-editor][data-editor-item=note11]").waitFor();
    assert.match(await editor.innerText(),/from Home/);
    await section("notes").getByRole("button",{name:"Back to saved notes"}).click();
    assert.equal(await search.inputValue(),"zinnia");
    await section("notes").getByText(/Zinnia packaging sample from Home/).waitFor();
    await section("notes").getByRole("button",{name:"Back to Note"}).click();
    assert.equal(await note.inputValue(),"Keep this idea\nfor tomorrow");
    await note.press("Control+Enter");
    await page.waitForFunction(()=>window.saves.length===1);
    await note.fill("Newer text");
    await page.waitForFunction(()=>document.querySelector("[data-home-section=notes] button[aria-keyshortcuts]:enabled")!==null);
    assert.equal(await note.inputValue(),"Newer text");
    await note.press("Control+Enter");
    await page.waitForFunction(()=>document.querySelector('textarea[aria-label="Note"]').value==="");
    await page.evaluate(()=>window.failSave=true);
    await note.fill("Keep failed note");
    await note.press("Control+Enter");
    await section("notes").getByText("Couldn’t save").waitFor();
    assert.equal(await note.inputValue(),"Keep failed note");
    await section("mail").getByRole("button",{name:"3 unread"}).click();
    assert.equal(await section("mail").locator("a[href*='thread-id=']").count(),3);
    assert.match(await section("mail").locator("a[href*='thread-id=']").first().getAttribute("href"),/thread-account-id=studio/);
    await section("messages").getByRole("button",{name:"2 unread"}).click();
    assert.equal(await section("messages").locator("a[href*='chatId=']").count(),2);
    const mini=section("messages");
    const back=mini.getByRole("button",{name:"Back to conversations"});
    const expand=mini.getByRole("link",{name:"Open in Messages"});
    const miniInput=mini.getByRole("textbox",{name:"Reply to conversation"});
    const full=page.getByRole("region",{name:"Unified messages"});
    const fullInput=full.getByRole("textbox",{name:"Reply to conversation"});
    const sent=()=>page.evaluate(()=>window.fixture.sent);
    const attach=async()=>mini.getByLabel("Attach message files").setInputFiles({
      name:"sample.txt",mimeType:"text/plain",buffer:Buffer.from("Demo attachment")
    });
    await mini.getByText("Project group",{exact:true}).click();
    await mini.getByRole("log").getByText("The finishes look great!").waitFor();
    assert.equal(await note.isVisible(),true);
    assert.match(await expand.getAttribute("href"),/chatId=chat0/);
    assert.equal(await mini.getByRole("separator",{name:"Resize message input"}).count(),0);
    await miniInput.pressSequentially("/");
    await mini.getByRole("option",{name:/draft/i}).waitFor();
    await miniInput.press("Escape");
    assert.ok(await miniInput.isVisible());
    await miniInput.fill("");
    await miniInput.pressSequentially("Thanks for the feedback.");
    assert.equal(await miniInput.inputValue(),"Thanks for the feedback.");
    await snapshot("mini-thread",1280,788);
    const homeThreadColor=await backgroundOf(mini.locator("[data-message-network]"));
    assert.equal(await mini.locator("[data-message-network] [data-home-header]").count(),1);
    await back.click();
    assert.equal(await mini.getByRole("button",{name:"2 unread"}).getAttribute("aria-pressed"),"true");
    await mini.getByText("[Draft]",{exact:true}).waitFor();
    await mini.getByText("Mina Park",{exact:true}).click();
    await miniInput.waitFor();
    assert.equal(await miniInput.inputValue(),"");
    await miniInput.press("Escape");
    await mini.getByText("Project group",{exact:true}).click();
    await miniInput.waitFor();
    assert.equal(await miniInput.inputValue(),"Thanks for the feedback.");
    const newest=mini.locator('[data-message-id="chat0-m2"]');
    await newest.hover();
    await newest.getByRole("button",{name:"Reply to message"}).click();
    await attach();
    await mini.getByText("sample.txt").waitFor();
    assert.equal((await sent()).length,0);
    await expand.click();
    await fullInput.waitFor();
    assert.equal(await fullInput.inputValue(),"Thanks for the feedback.");
    const fullRow=full.getByRole("button",{name:/^Project group:/});
    assert.equal(await stripeOf(fullRow),homeStripe,"Home and Messages share network accents");
    assert.equal(await colorOf(fullRow.getByText("Business",{exact:true})),businessColor);
    assert.equal(await backgroundOf(full.locator("[data-message-network]")),homeThreadColor);
    await full.getByText("sample.txt").waitFor();
    await full.getByRole("status",{name:"Replying to message"}).waitFor();
    await fullInput.fill("Updated from the full tab");
    await navigate("home");
    await miniInput.waitFor();
    assert.equal(await miniInput.inputValue(),"Updated from the full tab");
    await mini.getByRole("status",{name:"Replying to message"}).waitFor();
    await mini.getByText("sample.txt").waitFor();
    await snapshot("mini-reply",1280,788);
    await mini.getByRole("button",{name:"Send message",exact:true}).click();
    await page.waitForFunction(()=>window.fixture.sent.length===1);
    const [delivered]=await sent();
    assert.equal(delivered.text,"Updated from the full tab");
    assert.equal(delivered.chatId,"chat0");
    assert.equal(delivered.attachment.name,"sample.txt");
    assert.equal(delivered.replyToMessageId,"chat0-m2");
    assert.equal(await miniInput.inputValue(),"");
    await expand.click();
    await fullInput.waitFor();
    assert.equal(await fullInput.inputValue(),"");
    assert.equal(await full.getByRole("status",{name:"Replying to message"}).count(),0);
    assert.equal(await full.getByRole("button",{name:"Remove message attachment"}).count(),0);
    await navigate("home");
    await back.click();
    await mini.getByRole("button",{name:"2 unread"}).click();
    await mini.getByRole("button",{name:"Search conversations"}).click();
    const finder=mini.getByRole("searchbox",{name:"Search conversations"});
    await finder.fill("older studio");
    await mini.getByText("Older studio contact",{exact:true}).waitFor();
    await finder.press("Enter");
    await mini.locator('textarea[data-rule-chat="chat7"]').waitFor();
    await back.click();
    assert.equal(await finder.inputValue(),"older studio");
    await finder.press("Escape");
    await mini.getByText("Studio team",{exact:true}).click();
    assert.ok(await miniInput.isDisabled());
    assert.ok(await mini.getByRole("button",{name:"Send message",exact:true}).isDisabled());
    await back.click();
    await mini.getByText("Avery Reed",{exact:true}).click();
    await mini.getByRole("combobox",{name:"Send via"}).selectOption("chat8");
    await miniInput.fill("Two lines\nin the composer");
    await frame();
    assert.ok(await miniInput.evaluate(field=>field.offsetHeight>=52 && field.scrollHeight<=field.clientHeight+1));
    await miniInput.fill("Reply on LinkedIn");
    await expand.click();
    await full.locator('textarea[data-rule-chat="chat8"]').waitFor();
    assert.equal(await fullInput.inputValue(),"Reply on LinkedIn");
    await navigate("home");
    await snapshot("mini-narrow",968,575);
    assert.ok(await miniInput.evaluate(el=>el.clientWidth>85 && el.closest("[data-message-input-row]").scrollWidth<=el.closest("[data-message-input-row]").clientWidth));
    await miniInput.press("Enter");
    await page.waitForFunction(()=>window.fixture.sent.length===2);
    assert.equal((await sent())[1].chatId,"chat8");
    await miniInput.fill("Last check");
    await expand.click();
    await full.locator('textarea[data-rule-chat="chat8"]').waitFor();
    assert.equal(await fullInput.inputValue(),"Last check");
    await fullInput.press("Enter");
    await page.waitForFunction(()=>window.fixture.sent.length===3);
    await navigate("home");
    assert.equal(await miniInput.inputValue(),"");
    assert.deepEqual((await sent()).map(({chatId,text})=>[chatId,text]),[
      ["chat0","Updated from the full tab"],["chat8","Reply on LinkedIn"],["chat8","Last check"]
    ]);
    await page.setViewportSize({width:1280,height:788});
    await back.click();
    await section("todo").getByRole("checkbox").first().click();
    await page.waitForFunction(()=>window.completed.length===1);
    assert.equal(await section("todo").getByRole("checkbox").count(),tasks.length-1);
    await section("todo").getByText("Unimportant").waitFor();
    await section("todo").getByRole("button",{name:"Completed"}).click();
    await section("todo").getByRole("checkbox",{name:/Reopen/}).click();
    await page.waitForFunction(()=>window.completed.length===2);
    const taskPanel=section("todo");
    await taskPanel.getByRole("button",{name:"Completed"}).click();
    await taskPanel.getByText("Review the launch checklist").click();
    const taskFrame=taskPanel.frameLocator("iframe");
    const taskTitle=taskFrame.locator("#detail-title");
    await taskFrame.locator("html[data-home-editor][data-editor-item=task2]").waitFor();
    assert.equal(await taskTitle.inputValue(),"Review the launch checklist");
    await taskFrame.getByLabel("Task priority").selectOption("unimportant");
    await taskFrame.locator("#edit-deadline").click();
    await taskFrame.getByRole("button",{name:"Tomorrow"}).click();
    await taskFrame.locator("#due-time").fill("11:45");
    await snapshot("mini-deadline",1280,788);
    await taskFrame.locator("#deadline-form button[type=submit]").click();
    await snapshot("mini-task",1280,788);
    await smallPanel("todo","mini-task-small");
    await page.setViewportSize({width:1280,height:788});
    await taskTitle.fill("Review the new launch checklist");
    await taskTitle.press("Escape");
    await taskPanel.getByRole("button",{name:"Add task"}).click();
    const addTitle=taskPanel.getByRole("textbox",{name:"New task title"});
    await addTitle.fill("New task from the Home panel");
    await addTitle.press("Enter");
    await taskFrame.locator('html[data-home-editor]:not([data-editor-item="task2"])').waitFor();
    assert.equal(await taskTitle.inputValue(),"New task from the Home panel");
    await taskPanel.getByRole("link",{name:"Open in Tasks"}).click();
    await fullFrame.locator("html:not([data-home-editor])").waitFor();
    assert.equal(await fullFrame.locator("#detail-title").inputValue(),"New task from the Home panel");
    await navigate("home");
    await taskFrame.locator("#detail-status").check();
    await taskPanel.getByRole("button",{name:"Add task"}).waitFor();
    const jump=section("calendars").getByLabel("Jump to date");
    await jump.fill("2027-02-10");
    await section("calendars").getByText("Feb 10",{exact:true}).waitFor();
    await smallPanel("calendars","mini-calendar-small");
    await page.setViewportSize({width:1280,height:788});
    await section("calendars").getByRole("button",{name:"Next day"}).press("ArrowRight");
    await section("calendars").getByText("Feb 11",{exact:true}).waitFor();
    await section("calendars").getByRole("button",{name:"Go to today"}).click();
    await section("calendars").getByRole("button",{name:"Next day"}).click();
    await section("calendars").getByText("Weekly planning").waitFor({state:"hidden"});
    await section("calendars").getByRole("button",{name:"Go to today"}).click();
    await section("calendars").getByTitle(/Weekly planning/).press("e");
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await section("calendars").getByTitle(/Weekly planning/).press("Delete");
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await section("calendars").getByRole("button",{name:"New event"}).click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    const switcher=section("agents").getByRole("button",{name:"Switch agent"});
    await switcher.click();
    await page.getByRole("menuitemradio",{name:"Studio launch"}).click();
    await section("agents").locator('[data-agent-panel=p0]:visible').waitFor();
    await switcher.click();
    await page.getByRole("menuitem",{name:"Scheduler", exact:true}).click();
    await section("agents").getByRole("searchbox",{name:"Search scheduled tasks"}).waitFor();
    await snapshot("mini-scheduler",1280,788);
    await smallPanel("agents","mini-scheduler-small");
    await page.setViewportSize({width:1280,height:788});
    await section("agents").getByRole("button",{name:/^Panels/}).click();
    await switcher.click();
    await page.getByRole("menuitemradio",{name:"Weekly planning"}).click();
    await section("agents").locator('[data-agent-panel=p1]:visible').waitFor();
    assert.equal(await prompt.inputValue(),"Updated on Home");
    await checkMail();
    assert.equal(records.tasks.tasks.filter(t=>t.title==="New task from the Home panel").length,1);
    assert.ok(records.tasks.tasks.find(t=>t.title==="New task from the Home panel").completedAt);
    const edited=records.tasks.tasks.find(t=>t.id==="task2");
    assert.equal(edited.title,"Review the new launch checklist");
    assert.equal(edited.priority,"unimportant");
    assert.equal(new Date(edited.deadline.at).getMinutes(),45);
    await section("agents").getByRole("button",{name:"Add agent"}).click();
    await page.getByText("New agent",{exact:true}).first().click();
    await section("agents").locator('[data-agent-panel=p2]:visible').waitFor();
    for(const id of ["todo","notes","agents","calendars","messages","mail"]){
      await section(id).getByRole("button",{name:/^Close /}).first().click();
      assert.equal(await section(id).isVisible(),false);
    }
    await page.getByText("Restore all panels").click();
    assert.equal(await page.locator("[data-home-section]:visible").count(),6);
    near((await box("notes")).height,noteSize.height);
    assert.equal(await note.inputValue(),"Keep failed note");
    assert.deepEqual(errors,[]);
    assert.equal(sends,0);
    console.log("Home dashboard checks passed, initial socket counts",first);
    }
  }catch(error){
    console.log("Record of test saves",await page.evaluate(()=>window.saves.map(d=>d.text)));
    console.log((await page.locator("body").innerText()).slice(0,1000));
    await page.screenshot({path:`${destination}/failure.png`});
    throw error;
  }
}finally{await browser.close()}
