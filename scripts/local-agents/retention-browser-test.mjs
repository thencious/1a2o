// Run after a web build with node scripts/local-agents/retention-browser-test.mjs.
// Use the real workspace, editor, and router retention boundary, with no live agents.
import assert from "node:assert/strict";
import { chromium } from "../../apps/web/node_modules/@playwright/test/index.mjs";
import { basics, bundle, html } from "../screenshots/shared.mjs";

const script = await bundle({
  source: `
    import React, { useState } from "react";
    import { createRoot } from "react-dom/client";
    import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
    import { TooltipProvider } from "@/components/ui/tooltip";
    import { MailAccountThemeProvider } from "@/providers/MailAccountThemeProvider";
    import { WorkspaceRetentionProvider, WorkspaceRetentionOutlet, RetainedWorkspaceRoute, useRevealWorkspace } from "@/components/WorkspaceRetention";
    import Agents from "./apps/web/app/(app)/[emailAccountId]/agents/page";
    const search = new URLSearchParams();
    function Tabs({ go }) {
      const reveal = useRevealWorkspace();
      const show = to => {
        reveal(to);
        requestAnimationFrame(() => requestAnimationFrame(() => go(to)));
      };
      return <nav>
        <button onClick={() => show("/a/notes")}>Notes</button>
        <button onClick={() => show("/a/agents")}>Agents</button>
        <button onClick={() => go(null)}>Close</button>
      </nav>;
    }
    function App() {
      const [path, go] = useState("/a/agents");
      if (!path) return null;
      return <PathnameContext.Provider value={path}><SearchParamsContext.Provider value={search}>
        <WorkspaceRetentionProvider>
          <Tabs go={go}/>
          <WorkspaceRetentionOutlet>
            {path === "/a/agents" ? <Agents/> : <RetainedWorkspaceRoute><textarea aria-label="Note"/></RetainedWorkspaceRoute>}
          </WorkspaceRetentionOutlet>
        </WorkspaceRetentionProvider>
      </SearchParamsContext.Provider></PathnameContext.Provider>;
    }
    localStorage.setItem("1a2o.default-agent-editor", JSON.stringify("chat"));
    document.getElementById("root").classList.add("mail-account-theme");
    document.documentElement.style.setProperty("--mail-hue","0");
    document.documentElement.style.setProperty("--mail-saturation","0%");
    createRoot(document.getElementById("root")).render(<TooltipProvider><MailAccountThemeProvider><App/></MailAccountThemeProvider></TooltipProvider>);
  `,
  mocks: {
    ...basics,
    "next/navigation": `
      import { useContext } from "react";
      import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
      export const usePathname=()=>useContext(PathnameContext), useSearchParams=()=>useContext(SearchParamsContext), useSelectedLayoutSegments=()=>null, useRouter=()=>({});`,
    "next/dynamic": `import React from "react"; export default load=>React.lazy(()=>load().then(component=>({default:component})))`,
    "@/hooks/useAccounts": "export const useAccounts=()=>({data:{emailAccounts:[]}})",
    "@/utils/actions/agents": `export async function agentCommandAction(input) {
      return {data:input.op==="connect" ? {url:"ws://127.0.0.1:3011/terminal?"+new URLSearchParams(input)} : {}};
    }`,
  },
});
const fixture = html(script,"#root{height:100dvh;display:flex;flex-direction:column}");
const threadId = "sample-thread";
const panel = { id:"panel", chat_id:threadId, chat_title:"Checklist",cwd:"/demo", model:"", effort:"Default" };
const summary = {id:"reply",type:"agentMessage",text:"Review complete."};
const items = Array.from({length:24},(_,n)=>[
  {id:`text${n}`,type:"agentMessage",text:`Checking page ${n+1}`},
  {id:`tool${n}`,type:"commandExecution",status:"completed",command:"inspect page"},
]).flat();
const prompt=(id,text)=>({id,type:"userMessage",content:[{type:"text",text}]});
const coverInstructions = "Check the entire page before publishing. ".repeat(8);
items.splice(24,0,prompt("second",`Check the cover too.\n${coverInstructions}`));
items.splice(2,0,{id:"short-summary",type:"reasoning",summary:["**Cover** checked.","Reviewing the contents."]});
items.unshift(prompt("first","Review the launch checklist."));
items.push({id:"image",type:"imageView",path:"C:/sample/chart.svg"},summary);
const image = {name:"chart.svg",mime:"image/svg+xml",data:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="150" height="35"><rect width="100%" height="100%" fill="#336699"/></svg>').toString("base64")};
// Keep the scroll track visible so the prompt also covers its gutter on Windows.
const browser = await chromium.launch({ignoreDefaultArgs:["--hide-scrollbars"],channel:process.argv[2] || "msedge"});
const grid = process.argv.includes("--grid");
const rename = process.argv.includes("--rename");
const reading = grid || process.argv.includes("--reading");
const testOrigin = grid ? "http://localhost:3000" : "http://localhost:3996";
const panels = grid ? Array.from({length:7},(_,i)=>({...panel,id:`p${i}`,chat_id:`c${i}`,chat_title:`Draft ${i}`})) : [panel];
if (rename) panels.push({...panel,id:"cli",chat_id:"terminal",chat_title:"Terminal project"});
const names={};
const renames=[];
const chapter = (n) => ({
  id:`chapter${n}`,status:"completed",itemsView:"full",
  items:[prompt(`question${n}`,`Check section ${n}`),{
    id:`answer${n}`,type:"agentMessage",text:Array.from({length:160},(_,i)=>`Section ${n} paragraph ${i}.`).join(" ")
  }]
});
const chapters=Array.from({length:8},(_,i)=>chapter(i));
let pageStart=0;
let unavailable=false;
try {
  const page=await browser.newPage({serviceWorkers:"block",hasTouch:rename,viewport:grid?{width:1480,height:930}:{width:720,height:610}});
  if(rename) {
    await page.setViewportSize({width:1260,height:720});
    await page.addInitScript(()=>sessionStorage.setItem("1a2o.agents.reading:editor:cli:terminal",JSON.stringify("cli")));
  }
  page.setDefaultTimeout(9000);
  const errors=[];
  page.on("pageerror",error=>{errors.push(error.message);console.error(error.message)});
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!==testOrigin)return route.abort();
    if(url.pathname==="/test") return route.fulfill({contentType:"text/html",body:fixture,
      headers:{"Content-Security-Policy":"connect-src 'self' ws://127.0.0.1:3011/terminal ws://localhost:3996"}});
    if(url.pathname==="/api/user/agents")return unavailable
      ? route.fulfill({status:503,json:{error:"Temporarily unavailable"}})
      : route.fulfill({json:{panels,tasks:[],names}});
    if(url.pathname==="/api/user/agents/metadata")return route.fulfill({json:{chats:[],levels:{}}});
    return route.fulfill({json:[]});
  });
  const counts={cli:0,chat:0,history:0,images:0};
  let chat, cli;
  let terminalReplay="";
  let terminalRows=0;
  let submissions=0;
  const stops=[];
  const opened=new Set();
  const endpoints=new Set();
  await page.routeWebSocket("**/*",socket=>{
    const url=new URL(socket.url());
    const app=url.searchParams.get("view")==="app";
    endpoints.add(url.origin+url.pathname);
    opened.add(socket);
    socket.onClose(()=>opened.delete(socket));
    if(!app){
      counts.cli++;
      cli=socket;
      if(reading) {
        terminalRows=0;
        socket.onMessage(raw=>{
          const {type,cols,rows}=JSON.parse(raw);
          if(type==="resize") {
            terminalRows=rows;
            socket.send(JSON.stringify({type,cols,rows}));
          }
        });
      }
      const sent = text => `\x1b[48;2;68;68;68m\x1b[1;2m›\x1b[22m ${text}\x1b[0m\r\n`;
      const reply = Array.from({length:80},(_,i)=>`A long result that wraps when the panel gets narrower. Sample row ${i}.\r\n`).join("");
      const history = `${sent("Review the launch checklist.")}${reply}${sent("Check the cover too.")}${reply}`;
      const data = `${history}\x1b[1m›\x1b[22m ${terminalReplay}`;
      socket.send(JSON.stringify({type:"output",data,cols:80,rows:24,managedResize:true}));
      return;
    }
    chat=socket;
    counts.chat++;
    socket.onMessage(data=>{
      const {type,token,turnId,name}=JSON.parse(data);
      if(type==="rename"){
        const target=url.searchParams.get("threadId");
        renames.push([target,name]);
        names[target]=name;
      }
      if(type==="send" || type==="steer") submissions++;
      if(type==="stop") {
        stops.push(turnId);
        socket.send(JSON.stringify({type:"event",event:{method:"turn/completed",params:{
          turn:{id:turnId,status:"interrupted",items:[]},
        }}}));
      }
      if(type==="turnItems") counts.history++;
      if(type==="artifact") counts.images++;
      const detail=grid && type==="turnItems" && chapters.find(chapter=>chapter.id===turnId);
      const result=detail ? {data:detail.items.slice().reverse()} :
        type==="artifact"?image:type==="older"?{data:chapters.slice(0,pageStart).reverse()}:
        {data:type==="turnItems"?items.slice().reverse():[]};
      socket.send(JSON.stringify({type:"result",action:type,token,result}));
    });
    const pageTurns=chapters.slice(pageStart);
    const summaries=pageTurns.map(turn=>({...turn,itemsView:"summary",items:turn.items.slice(0,1)}));
    socket.send(JSON.stringify({type:"ready",threadId:url.searchParams.get("threadId"),turns:grid?summaries:reading?pageTurns:[],cursor:pageStart?"older":undefined}));
  });
  await page.addInitScript((id)=>{
    const request=indexedDB.open("1a2o-codex-composers",1);
    request.onupgradeneeded=()=>{
      const store=request.result.createObjectStore("drafts");
      store.put({version:4,draft:{text:"Work in progress",files:[]},earlier:["Previous idea"],queue:[]},id);
    };
    request.onsuccess=()=>request.result.close();
  },threadId);
  await page.goto(`${testOrigin}/test`);
  const turn=page.locator('[data-agent-turn="turn"]');
  const input=page.getByRole("textbox",{name:"Message Codex",exact:true});
  const open=name=>page.locator("nav").getByRole("button",{name,exact:true}).click();
  const greeting=page.getByText("What can I help you with today?",{exact:true});
  async function expectInputStatus(name, color) {
    const panel=page.locator("[data-agent-panel]");
    const status=panel.locator(`header [role="status"][aria-label="${name}"]`);
    await status.waitFor();
    const ring=await status.evaluate(el=>{
      const outline=el.querySelector(":scope > svg > rect[stroke]");
      const css=getComputedStyle(outline);
      const {width,height}=outline.ownerSVGElement.getBoundingClientRect();
      return [css.strokeWidth,css.stroke,width,height,el.offsetWidth,el.offsetHeight,getComputedStyle(el).borderTopLeftRadius];
    });
    assert.deepEqual(ring,["1.4px",color,25,25,25,25,"5px"],"The rounded-square avatar outline should show status without changing size");
    const editor=panel.locator("[data-agent-editor]:visible");
    const mode=await editor.getAttribute("data-agent-editor");
    const frame=editor.locator("[data-agent-input-border]");
    await frame.waitFor();
    const actual=await frame.evaluate((el,{cli,color})=>{
      const css=getComputedStyle(el);
      const focused=(cli?el.closest("[data-agent-editor]"):el).matches(":focus-within");
      const sample=document.createElement("span");
      sample.style.color="var(--agent-status-color)";
      sample.style.borderColor=focused?"currentColor":"color-mix(in srgb, currentColor 60%, transparent)";
      el.append(sample);
      const {color:statusColor,borderTopColor:expected}=getComputedStyle(sample);
      sample.remove();
      return [cli?css.outlineWidth:css.borderTopWidth,statusColor===color && (cli?css.outlineColor:css.borderTopColor)===expected,css.boxShadow];
    },{cli:mode==="cli",color});
    assert.deepEqual(actual,["1px",true,"none"],`${mode} ${name}`);
    if(process.env.AGENT_RING_DIR)
      await panel.screenshot({path:`${process.env.AGENT_RING_DIR}/${mode}-${name}.png`});
  }
  const green="rgb(34, 197, 94)", amber="rgb(251, 191, 36)";
  if(rename) {
    const first=page.locator("[data-agent-panel=panel]");
    const second=page.locator("[data-agent-panel=cli]");
    const title=first.locator("[data-agent-title]");
    const cliTitle=second.locator("[data-agent-title]");
    const editor=page.getByRole("textbox",{name:"Rename agent"});
    const slow=async label=>{
      await label.click();
      await page.waitForTimeout(660);
      await label.click();
      await editor.waitFor();
      assert.ok(await editor.evaluate(el=>document.activeElement===el && el.selectionStart===0 && el.selectionEnd===el.value.length));
    };
    await input.fill("Do not send this draft");
    await title.dblclick();
    const restore=first.getByRole("button",{name:"Restore panel grid"});
    await restore.waitFor();
    assert.equal(await editor.count(),0);
    await restore.click();
    await title.click();
    await input.press("End");
    await page.waitForTimeout(660);
    await title.click();
    assert.equal(await editor.count(),0);
    await slow(title);
    assert.equal(await editor.inputValue(),"Checklist");
    await editor.fill("Cancel me");
    await editor.press("Escape");
    assert.equal(await title.innerText(),"Checklist");
    assert.deepEqual(renames,[]);
    await slow(title);
    await editor.fill("  Plan 冬  ");
    if(process.env.AGENT_RENAME_SCREENSHOT) await page.screenshot({path:process.env.AGENT_RENAME_SCREENSHOT});
    await editor.press("Enter");
    await first.getByText("Plan 冬",{exact:true}).waitFor();
    assert.equal(await input.inputValue(),"Do not send this draft");
    assert.equal(counts.chat,1,"Chat must reuse the existing connection");
    await slow(cliTitle);
    await editor.fill("New terminal");
    await input.click();
    await second.getByText("New terminal",{exact:true}).waitFor();
    await second.getByRole("button",{name:"Show Chat editor"}).waitFor();
    assert.deepEqual(renames,[[threadId,"Plan 冬"],["terminal","New terminal"]]);
    await title.dragTo(cliTitle);
    await page.waitForFunction(()=>document.querySelector("[data-agent-panel]").dataset.agentPanel==="cli");
    await page.reload();
    await first.getByText("Plan 冬",{exact:true}).waitFor();
    await second.getByText("New terminal",{exact:true}).waitFor();
    const session=await page.context().newCDPSession(page);
    const {x,y,width,height}=await cliTitle.boundingBox();
    const point={x:x+width/2,y:y+height/2};
    const touch=(type,point)=>session.send("Input.dispatchTouchEvent",{type,touchPoints:point?[point]:[]});
    await touch("touchStart",point);
    await touch("touchMove",{...point,x:point.x+40});
    await page.waitForTimeout(610);
    await touch("touchEnd");
    assert.equal(await editor.count(),0);
    await touch("touchStart",point);
    await editor.waitFor({timeout:2000});
    await touch("touchEnd");
    await page.waitForTimeout(100);
    assert.ok(await editor.evaluate(el=>document.activeElement===el));
    await editor.fill("    ");
    await editor.press("Enter");
    assert.equal(await cliTitle.innerText(),"New terminal");
    assert.equal(renames.length,2);
    assert.equal(submissions,0);
    assert.deepEqual(errors,[]);
    console.log("Title gestures, saves, cancellation, ordering and draft retention passed",counts);
  } else if(grid) {
    const ready=()=>page.waitForFunction(()=>document.querySelectorAll('[data-agent-panel] [aria-label="Connected"]').length===7);
    const boxes=page.locator('[data-agent-editor="chat"] [data-workspace-scroll="managed"]');
    const paint=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    const photo=async name=>{
      if(process.env.AGENT_READING_DIR)await page.screenshot({path:`${process.env.AGENT_READING_DIR}/${name}.png`});
    };
    const readOffsets=()=>boxes.evaluateAll(nodes=>nodes.map((box,i)=>{
      const item=box.querySelector(`[data-agent-message="answer${i+1}"]`);
      return item?Math.round(item.getBoundingClientRect().top-box.getBoundingClientRect().top):null;
    }));
    await ready();
    assert.deepEqual([...endpoints],["ws://127.0.0.1:3011/terminal"]);
    assert.equal(counts.chat,7);
    assert.equal(counts.cli,7);
    const readAll=()=>page.waitForFunction(()=>[...document.querySelectorAll('[data-agent-editor="chat"] [data-workspace-scroll="managed"]')].every((box,i)=>box.querySelector(`[data-agent-message="answer${i+1}"]`)));
    await readAll();
    await paint();
    await boxes.evaluateAll(nodes=>nodes.forEach((box,i)=>{
      const item=box.querySelector(`[data-agent-message="answer${i+1}"]`);
      box.scrollTop+=item.getBoundingClientRect().top-box.getBoundingClientRect().top+40+i*24;
    }));
    await paint();
    const offsets=await readOffsets();
    assert.ok(offsets.every(value=>typeof value==="number" && value<0));
    await photo("grid-before");
    const draft=page.locator('[data-agent-panel=p3] textarea[data-agent-input]:visible');
    await draft.fill("Keep this draft");
    const checkGrid=async name=>{
      await ready();
      await readAll();
      await paint();
      await photo(name);
      assert.deepEqual(await readOffsets(),offsets,name);
      assert.equal(await draft.inputValue(),"Keep this draft");
      assert.equal(submissions,0);
    };
    // The data refresh can fail during a web update while local sockets
    // remain available. It must never unmount all the mounted panels.
    const refresh=async status=>{
      unavailable=status===503;
      const response=page.waitForResponse(r=>r.url()===`${testOrigin}/api/user/agents`&&r.status()===status);
      await page.getByRole("button",{name:"Refresh agents"}).click();
      await response;
      await paint();
    };
    await refresh(503);
    await checkGrid("grid-offline");
    await refresh(200);
    assert.equal(counts.chat,7);
    assert.equal(counts.cli,7);
    await Promise.all([...opened].map(socket=>socket.close()));
    await page.waitForFunction(()=>document.querySelectorAll('[data-agent-panel] [aria-label="Reconnecting"]').length>0);
    await checkGrid("grid-reconnected");
    assert.equal(counts.chat,14);
    assert.equal(counts.cli,14);
    await page.reload();
    await checkGrid("grid-reloaded");
    const selected=page.locator("[data-agent-panel=p3]");
    const restore=selected.getByRole("button",{name:"Restore panel grid"});
    await selected.locator("[data-agent-title]").dblclick();
    await restore.waitFor();
    await paint();
    await page.reload();
    await restore.waitFor();
    await selected.locator('[data-agent-message="answer4"]').waitFor();
    await paint();
    await restore.click();
    await checkGrid("grid-restored");
    // A second panel can finish a turn while its lower priority stream
    // updates are pending. Both the response and the foreground edit must survive.
    const source=[...opened].find(socket=>{
      const query=new URL(socket.url()).searchParams;
      return query.get("view")==="app" && query.get("threadId")==="c0";
    });
    assert.ok(source);
    const emit=(method,params)=>source.send(JSON.stringify({type:"event",event:{method,params}}));
    const turnId="concurrent";
    emit("turn/started",{turn:{id:turnId,status:"inProgress",items:[prompt("latest","Check the appendix.")] }});
    await draft.press("End");
    let expected="";
    for(const key of " intact"){
      for(let i=0;i<8;i++){
        const delta=String(i);
        expected+=delta;
        emit("item/agentMessage/delta",{turnId,itemId:"streamed",delta});
      }
      await page.keyboard.type(key);
    }
    emit("turn/completed",{turn:{id:turnId,status:"completed",items:[]}});
    const streamingPanel=page.locator("[data-agent-panel=p0]");
    await streamingPanel.getByText(expected,{exact:true}).waitFor();
    assert.equal(await draft.inputValue(),"Keep this draft intact");
    assert.deepEqual(await readOffsets(),offsets);
    const otherDraft=streamingPanel.locator("textarea[data-agent-input]:visible");
    await otherDraft.press("ArrowUp");
    assert.equal(await otherDraft.inputValue(),"Check the appendix.");
    assert.equal(submissions,0);
    assert.deepEqual(errors,[]);
    console.log("Seven panels recovered, drafts unchanged, no submissions",counts);
  } else if (reading) {
    await input.and(page.locator(":enabled")).waitFor();
    assert.deepEqual([...endpoints],["ws://localhost:3996/api/local-agents-terminal"]);
    const transcript=page.locator('[data-agent-editor="chat"] [data-workspace-scroll="managed"]');
    const at=page.locator('[data-agent-message="answer2"]');
    const paint=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    await at.waitFor();
    await paint();
    await at.evaluate(el=>{
      const box=el.closest('[data-workspace-scroll="managed"]');
      box.scrollTop+=el.getBoundingClientRect().top-box.getBoundingClientRect().top+110;
    });
    await paint();
    const offset=()=>at.evaluate(el=>el.getBoundingClientRect().top-el.closest('[data-workspace-scroll="managed"]').getBoundingClientRect().top);
    const expected=await offset();
    const samePage=async(label)=>{
      await paint();
      const top=await offset();
      assert.ok(Math.abs(top-expected)<2,`${label}: moved from ${expected} to ${top}`);
    };
    const snap=async(label)=>{
      if (process.env.AGENT_READING_DIR) await page.screenshot({path:`${process.env.AGENT_READING_DIR}/${label}.png`});
    };
    await snap("before");
    const disconnect=async()=>{
      const previous=counts.chat;
      await Promise.all([chat.close(),cli.close()]);
      await expectInputStatus("Reconnecting","rgb(168, 168, 168)");
      await expectInputStatus("Connected",green);
      assert.equal(counts.chat,previous+1);
    };
    chapters.push(chapter(8));
    await disconnect();
    await samePage("Socket reconnect");
    console.log("Socket reconnect kept reading position");
    await page.reload();
    await at.waitFor();
    await paint();
    await snap("reload");
    await samePage("Document reload");
    pageStart=6;
    await page.reload();
    await at.waitFor();
    await samePage("Reload an older page");
    await snap("older");
    pageStart=chapters.length;
    for (let i=0;i<4;i++) chapters.push(chapter(chapters.length));
    await disconnect();
    await at.waitFor();
    await samePage("Reconnect with a completely new page");
    await transcript.evaluate(el=>el.scrollTop=el.scrollHeight);
    await paint();
    await page.reload();
    await page.locator('[data-agent-message="answer12"]').waitFor();
    await paint();
    assert.ok(await transcript.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop<2));
    await page.getByRole("button",{name:"Show CLI editor"}).click();
    const terminal=page.getByRole("group",{name:"Agent terminal"});
    const fitted=async()=>{
      await terminal.locator(".xterm-rows").waitFor();
      await page.locator('[data-agent-panel] header [role="status"][aria-label="Connected"]').waitFor();
      await paint();
      assert.ok(terminalRows>0);
      await page.waitForFunction(rows=>document.querySelectorAll(".xterm-rows > div").length===rows,terminalRows);
      await paint();
    };
    await fitted();
    await expectInputStatus("Connected",green);
    const promptFrame=terminal.locator("[data-agent-input-border]");
    const rowHeight=await terminal.locator(".xterm-rows > div").first().evaluate(el=>el.getBoundingClientRect().height);
    const frameHeight=()=>promptFrame.evaluate(el=>el.getBoundingClientRect().height);
    assert.equal(await frameHeight(),rowHeight);
    cli.send(JSON.stringify({type:"output",data:"First line\r\n  Second line"}));
    await page.waitForFunction(height=>document.querySelector('[data-agent-editor="cli"] [data-agent-input-border]')?.getBoundingClientRect().height===height*2,rowHeight);
    await snap("cli-multiline");
    cli.send(JSON.stringify({type:"output",data:"\r\x1b[2K\x1b[1A\r\x1b[2K› "}));
    await page.waitForFunction(height=>document.querySelector('[data-agent-editor="cli"] [data-agent-input-border]')?.getBoundingClientRect().height===height,rowHeight);
    await terminal.hover();
    await page.mouse.wheel(0,-850);
    await paint();
    await promptFrame.waitFor({state:"hidden"});
    const rows=()=>terminal.locator(".xterm-rows > div").evaluateAll(rows=>rows.slice(-4).map(row=>row.textContent.trim()).join(""));
    const original=await rows();
    assert.match(original,/Sample row/);
    await snap("cli-before");
    await cli.close();
    await page.locator('[data-agent-panel] header [role="status"][aria-label="Reconnecting"]').waitFor();
    await fitted();
    assert.equal(await rows(),original,"CLI should reconnect on the same rows");
    await page.reload();
    await page.getByRole("button",{name:"Show Chat editor"}).waitFor();
    await fitted();
    await snap("cli-after");
    assert.equal(await rows(),original,"CLI should reopen on the same rows");
    assert.equal(submissions,0);
    assert.deepEqual(errors,[]);
    console.log("Chat, older history, live following and CLI reload recovery passed",counts);
  } else {
  await greeting.waitFor();
  await expectInputStatus("Connected",green);
  await input.press("Escape");
  const emitTurn=(method,turn)=>chat.send(JSON.stringify({type:"event",event:{method,params:{turn}}}));
  emitTurn("turn/completed",{id:"turn",status:"completed",itemsView:"summary",items:[summary]});
  await turn.locator("img").waitFor();
  assert.equal(await greeting.count(),0);
  const completed=turn.getByText("Completed 2 actions",{exact:true});
  await completed.click();
  await turn.getByText("inspect page",{exact:true}).waitFor();
  assert.ok(await turn.getByText("Reviewing the contents.",{exact:true}).isVisible());
  assert.ok(await turn.getByText("Cover",{exact:true}).isVisible());
  assert.equal(await turn.locator("summary",{hasText:/^Summary$/}).count(),0);
  await completed.click();
  await turn.getByText("Reviewing the contents.",{exact:true}).waitFor({state:"detached"});
  const drafts=page.getByRole("button",{name:"Earlier drafts"});
  await drafts.waitFor();
  const composerSize=()=>input.evaluate(el=>[el.offsetHeight,el.parentElement.clientHeight]);
  const size=await composerSize();
  assert.equal(size[0],32);
  await drafts.click();
  await page.getByRole("button",{name:"Previous idea"}).click();
  assert.equal(await input.inputValue(),"Previous idea");
  await drafts.click();
  await page.getByRole("button",{name:"Work in progress"}).waitFor();
  await page.getByRole("button",{name:"Discard earlier draft"}).click();
  await drafts.waitFor({state:"detached"});
  assert.deepEqual(await composerSize(),size);
  assert.equal(await input.evaluate(el=>el===document.activeElement),true);
  // A transcript selection must not resize the composer or move the text
  // being highlighted. Use real mouse input to cover focus and pointer events.
  const reply=turn.locator('[data-agent-message="reply"]');
  const quote=page.getByRole("button",{name:"Quote selection",exact:true});
  const highlight=async()=>{
    const rect=await reply.evaluate(el=>{
      const range=document.createRange();
      range.selectNodeContents(document.createTreeWalker(el,NodeFilter.SHOW_TEXT).nextNode());
      const rect=range.getClientRects()[0];
      return {left:rect.left,right:rect.right,y:rect.top+rect.height/2};
    });
    await page.mouse.move(rect.left+1,rect.y);
    await page.mouse.down();
    await page.mouse.move(rect.right-1,rect.y,{steps:6});
    await page.mouse.up();
    assert.equal(await page.evaluate(()=>getSelection().toString()),"Review complete.",JSON.stringify(rect));
    await quote.waitFor();
    if (process.env.AGENT_QUOTE_SCREENSHOT) await page.screenshot({path:process.env.AGENT_QUOTE_SCREENSHOT});
    return rect;
  };
  await reply.scrollIntoViewIfNeeded();
  const beforeQuote=await reply.boundingBox();
  const tip=await highlight();
  assert.deepEqual(await composerSize(),size,"Highlighting a reply expanded the composer");
  assert.deepEqual(await reply.boundingBox(),beforeQuote,"Highlighting moved the reply");
  const quoteBox=await quote.boundingBox();
  assert.ok(quoteBox.x>=tip.right-1 && quoteBox.x<=tip.right+10);
  assert.ok(quoteBox.y<=tip.y && quoteBox.y+quoteBox.height>=tip.y);
  await page.keyboard.press("Escape");
  await quote.waitFor({state:"hidden"});
  assert.equal(await input.inputValue(),"Previous idea");
  await input.fill("Keep this");
  await input.evaluate(el=>el.setSelectionRange(0,0));
  await highlight();
  await quote.click();
  await quote.waitFor({state:"hidden"});
  await page.waitForFunction(()=>document.activeElement?.matches("textarea[data-agent-input]"));
  assert.equal(await input.inputValue(),"> Review complete.\n\nKeep this");
  assert.equal(await input.evaluate(el=>el.selectionStart),"> Review complete.\n\n".length);
  // Click the inside edge of the composer, just outside the textarea.
  // Keyboard input here must go to the draft, not the surrounding panel.
  await input.fill("");
  const field=await input.boundingBox();
  await page.mouse.click(field.x+94,field.y-2);
  await page.keyboard.type("Unsent draft");
  assert.equal(await input.inputValue(),"Unsent draft");
  assert.ok(await input.evaluate(el=>el===document.activeElement && !el.matches(":placeholder-shown")));
  await input.evaluate(el=>el.setSelectionRange(2,5));
  await turn.evaluate(el=>{
    const box=el.closest('[data-workspace-scroll="managed"]');
    box.scrollTop=120;
    window.startImage=el.querySelector("img").src;
    window.lostDetail=false;
    const observer=new MutationObserver(()=>{if(el.querySelectorAll("details").length!==24)window.lostDetail=true});
    observer.observe(el,{childList:true,subtree:true});
  });
  const nextPaint=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))));
  await nextPaint();
  for (const following of [false,true]){
    if(following)await turn.evaluate(el=>{const box=el.closest('[data-workspace-scroll="managed"]');box.scrollTop=box.scrollHeight});
    await nextPaint();
    await open("Notes");
    await page.getByLabel("Note",{exact:true}).fill("Reading notes");
    await nextPaint();
    const text=`Received in background ${following}`;
    chat.send(JSON.stringify({type:"event",event:{method:"item/completed",params:{turnId:"turn",item:{id:text,type:"agentMessage",text}}}}));
    await open("Agents");
    await turn.getByText(text).waitFor();
    await nextPaint();
    const view=await turn.evaluate(el=>{
      const box=el.closest('[data-workspace-scroll="managed"]');
      return {lost:window.lostDetail, image:window.startImage===el.querySelector("img")?.src,
        y:box.scrollTop,max:box.scrollHeight-box.clientHeight};
    });
    const sticky=turn.locator(`[data-agent-prompt="${following?"second":"first"}"]`);
    assert.ok(await sticky.evaluate(el=>{
      const full=getComputedStyle(el.previousElementSibling.firstElementChild);
      const pinned=getComputedStyle(el);
      const editor=el.closest('[data-agent-editor="chat"]');
      const input=getComputedStyle(editor.querySelector('[data-agent-input-border]'));
      return full.backgroundColor===pinned.backgroundColor && full.color===pinned.color &&
        input.backgroundColor===full.backgroundColor && input.backgroundColor!==getComputedStyle(editor).backgroundColor;
    }),"A pinned prompt, user bubble and composer should share a tint distinct from the panel");
    assert.ok(await sticky.evaluate(el=>{
      const viewport=el.closest('[data-workspace-scroll="managed"]');
      const bounds=viewport.getBoundingClientRect();
      const rect=el.getBoundingClientRect();
      const styles=getComputedStyle(el);
      return Math.abs(rect.top-bounds.top)<1 &&
        Math.abs(rect.left-bounds.left)<1 && Math.abs(rect.right-bounds.right)<1 &&
        rect.height === Number.parseFloat(styles.lineHeight) &&
        styles.whiteSpace==="nowrap" && styles.textOverflow==="ellipsis" &&
        (el.dataset.agentPrompt!=="second" || el.scrollWidth>el.clientWidth);
    }),"Each pinned prompt should occupy one full-width line, including after a resize");
    assert.equal(view.lost,false);
    assert.equal(view.image,true);
    assert.ok(view.max>120);
    assert.equal(view.y,following?view.max:120);
    assert.deepEqual(await input.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,document.activeElement===el]),["Unsent draft",2,5,true]);
    assert.deepEqual(counts,{cli:1,chat:1,history:1,images:1});
  }
  const transcript=page.locator('[data-agent-editor="chat"] [data-workspace-scroll="managed"]');
  const chatPin=turn.locator('[data-agent-prompt="second"]');
  await chatPin.hover();
  await page.mouse.wheel(0,-80);
  await page.waitForFunction(el=>el.scrollTop<el.scrollHeight-el.clientHeight,await transcript.elementHandle());
  await transcript.evaluate(el=>{el.scrollTop=el.scrollHeight});
  await nextPaint();
  // Keep the last visible character when a long paragraph changes width or
  // the Markdown renderer replaces its text node. Measure an individual glyph
  // independently of the application's scroll code.
  const text = Array.from({length:1000},(_,i)=>`word${String(i).padStart(4,"0")}`).join(" ");
  const sendText = (text) => chat.send(JSON.stringify({
    type:"event",event:{method:"item/completed",params:{
      turnId:"turn",item:{id:"paragraph",type:"agentMessage",text},
    }},
  }));
  sendText(text);
  const paragraph=turn.locator('[data-agent-message="paragraph"]');
  await paragraph.waitFor();
  await nextPaint();
  const gapFromEnd=()=>turn.evaluate(el=>{
    const box=el.closest('[data-workspace-scroll="managed"]');
    return box.scrollHeight-box.clientHeight-box.scrollTop;
  });
  const drag=async()=>{
    for(const width of [930,810,1120,740,680,950,740,1060,820,710,940,1200,650,830,720]){
      await page.setViewportSize({width,height:Math.round(430+width/4)});
    }
    await nextPaint();
  };
  await drag();
  assert.equal(await gapFromEnd(),0);
  // End a wrapped highlight near the panel edge, then shorten the selection.
  // Neither a wrapped range nor a scroll should send the button to the input.
  const selectLines=async (atEdge)=>paragraph.evaluate((el,atEdge)=>{
    const node=document.createTreeWalker(el,NodeFilter.SHOW_TEXT).nextNode();
    const range=document.createRange();
    range.selectNodeContents(node);
    const lines=range.getClientRects();
    const row=lines[lines.length-4];
    const point=document.caretRangeFromPoint(atEdge?row.right-2:row.left+50,row.top+row.height/2);
    if(!point || point.startContainer!==node) throw new Error("Missing highlight endpoint");
    range.setStart(node,point.startOffset-100);
    range.setEnd(node,point.startOffset);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    const tip=Array.from(range.getClientRects()).at(-1);
    return {right:tip.right,top:tip.top,bottom:tip.bottom};
  },atEdge);
  const end=await selectLines(true);
  await quote.waitFor();
  const edge=await quote.boundingBox();
  const viewport=await transcript.boundingBox();
  assert.ok(edge.x+edge.width<=viewport.x+viewport.width && edge.x>=viewport.x);
  assert.ok(edge.y>=end.bottom || edge.y+edge.height<=end.top);
  assert.deepEqual(await composerSize(),size);
  const shorter=await selectLines(false);
  await nextPaint();
  const compact=await quote.boundingBox();
  assert.ok(compact.x>=shorter.right-1 && compact.x<=shorter.right+10);
  await transcript.evaluate(el=>{el.scrollTop-=20});
  await nextPaint();
  assert.ok(Math.abs((await quote.boundingBox()).y-compact.y-20)<1);
  await input.click();
  await quote.waitFor({state:"hidden"});
  assert.equal(await input.inputValue(),"Unsent draft");
  await transcript.evaluate(el=>{el.scrollTop=el.scrollHeight});
  await nextPaint();
  const index=await paragraph.evaluate(el=>{
    const box=el.closest('[data-workspace-scroll="managed"]');
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    const node=walker.nextNode();
    const range=document.createRange();
    function glyph(i){
      range.setStart(node,i);
      range.setEnd(node,i+1);
      return range.getBoundingClientRect();
    }
    let i=3900;
    const row=glyph(i).bottom;
    while(i<node.length-1 && glyph(i+1).bottom===row)i++;
    while(node.data[i]===" ")i--;
    box.scrollTop+=glyph(i).bottom-box.getBoundingClientRect().bottom+5;
    return i;
  });
  const checkReading=async()=>{
    await nextPaint();
    const gap=await paragraph.evaluate((el,i)=>{
      const node=document.createTreeWalker(el,NodeFilter.SHOW_TEXT).nextNode();
      const range=document.createRange();
      range.setStart(node,i);
      range.setEnd(node,i+1);
      return el.closest('[data-workspace-scroll="managed"]').getBoundingClientRect().bottom-range.getBoundingClientRect().bottom;
    },index);
    assert.ok(Math.abs(gap-5)<2,`Last character moved to ${gap}px from the bottom`);
  };
  await checkReading();
  await page.setViewportSize({width:490,height:500});
  await checkReading();
  sendText(`**${text}**`);
  await paragraph.locator('strong, [data-streamdown="strong"]').waitFor();
  await checkReading();
  await turn.locator("img").first().evaluate(image=>{image.style.height="110px"});
  await checkReading();
  await drag();
  await checkReading();
  await open("Notes");
  await page.getByLabel("Note",{exact:true}).waitFor();
  await page.setViewportSize({width:995,height:728});
  await open("Agents");
  await paragraph.waitFor();
  await checkReading();
  await page.setViewportSize({width:720,height:610});
  await checkReading();
  // While the end of the original prompt is still visible, don't show a
  // second, partially covered prompt at the top of the panel.
  await chatPin.evaluate(el=>{
    const box=el.closest('[data-workspace-scroll="managed"]');
    box.scrollTop+=el.previousElementSibling.getBoundingClientRect().bottom-box.getBoundingClientRect().top-9;
  });
  await nextPaint();
  assert.equal(await chatPin.isVisible(),false);
  await transcript.evaluate(el=>{el.scrollTop+=12});
  await nextPaint();
  assert.equal(await chatPin.isVisible(),true);
  await chatPin.click();
  await nextPaint();
  assert.equal(await chatPin.isVisible(),false);
  assert.ok(await chatPin.evaluate(el=>{
    const top=el.closest('[data-workspace-scroll="managed"]').getBoundingClientRect().top;
    return Math.abs(el.previousElementSibling.getBoundingClientRect().top-top)<1;
  }),"The Chat pin should jump to its own full prompt");
  // Escape dismisses suggestions first. Another Escape interrupts just the
  // running turn, preserving text that hasn't been submitted.
  emitTurn("turn/started",{id:"active",status:"inProgress",items:[]});
  const stop=page.getByRole("button",{name:"Stop Codex"});
  await stop.waitFor();
  await expectInputStatus("Working",amber);
  // Codex can retry the response stream without losing the Chat connection.
  const notify=(method,params)=>chat.send(JSON.stringify({
    type:"event", event:{method,params:{threadId,turnId:"active",...params}},
  }));
  const retryResponse=()=>notify("error",{willRetry:true,error:{message:"Reconnecting... 1/5"}});
  const retryNotice=page.getByText(/Reconnecting\.\.\. 1\/5/);
  retryResponse();
  await retryNotice.waitFor();
  assert.equal(await page.getByRole("alert").filter({hasText:"Reconnecting"}).count(),0);
  notify("item/completed",{turnId:"turn",item:{id:"earlier",type:"agentMessage",text:"Earlier result"}});
  await page.getByText("Earlier result",{exact:true}).waitFor({state:"attached"});
  assert.ok(await retryNotice.isVisible(),"An earlier turn cannot resolve the current retry");
  if(process.env.AGENT_RETRY_SCREENSHOT) {
    await retryNotice.scrollIntoViewIfNeeded();
    await nextPaint();
    await page.screenshot({path:process.env.AGENT_RETRY_SCREENSHOT});
  }
  for(const delta of ["Work"," res","umed."])
    notify("item/agentMessage/delta",{itemId:"progress",delta});
  await retryNotice.waitFor({state:"hidden"});
  await page.getByText("Work resumed.",{exact:true}).waitFor();
  assert.ok(await stop.isVisible(),"Stream recovery must not stop the turn");
  for(const delta of ["First ","reply"]) notify("item/agentMessage/delta",{itemId:"one",delta});
  for(const delta of ["Next ","reply"]) notify("item/agentMessage/delta",{itemId:"two",delta});
  await input.pressSequentially(" in progress");
  await page.getByText("First reply",{exact:true}).waitFor();
  await page.getByText("Next reply",{exact:true}).waitFor();
  assert.equal(await input.inputValue(),"Unsent draft in progress");
  await open("Notes");
  await page.getByLabel("Note",{exact:true}).waitFor();
  await nextPaint();
  for (const delta of ["Background ", "reply ", "arrived"]) {
    notify("item/agentMessage/delta",{itemId:"hidden-stream",delta});
    await nextPaint();
  }
  const background=page.locator('[data-agent-message="hidden-stream"]');
  assert.equal(await background.count(),0,"Hidden chat should not render partial text");
  await open("Agents");
  await background.waitFor();
  assert.equal(await background.innerText(),"Background reply arrived");
  assert.equal(await input.inputValue(),"Unsent draft in progress");
  await input.fill("Unsent draft");
  retryResponse();
  await retryNotice.waitFor();
  notify("item/completed",{item:{id:"progress",type:"agentMessage",text:"Work resumed."}});
  await retryNotice.waitFor({state:"hidden"});
  assert.equal(counts.chat,1);
  assert.equal(await input.inputValue(),"Unsent draft");
  // Renaming is visible in the title. Other command results are temporary
  // and should never resize the composer or interrupt the active turn.
  const runCommand=async text=>{
    await input.fill(text);
    await input.press("Enter");
    await page.waitForFunction(el=>el.value==="",await input.elementHandle());
    await nextPaint();
  };
  const report=input.locator("..").getByRole("status");
  const beforeRename=await composerSize();
  await runCommand("/rename Project notes");
  await page.locator("[data-agent-panel] header").getByText("Project notes",{exact:true}).waitFor();
  assert.equal(await report.count(),0);
  assert.deepEqual(await composerSize(),beforeRename);
  if(process.env.AGENT_RENAME_SCREENSHOT) await page.screenshot({path:process.env.AGENT_RENAME_SCREENSHOT});
  await runCommand("/goal Check the launch checklist");
  await report.waitFor();
  assert.deepEqual(await composerSize(),beforeRename);
  if(process.env.AGENT_NOTICE_SCREENSHOT) await page.screenshot({path:process.env.AGENT_NOTICE_SCREENSHOT});
  await report.waitFor({state:"detached",timeout:4000});
  await runCommand("/status");
  await report.waitFor();
  await input.press("Escape");
  await report.waitFor({state:"hidden"});
  assert.deepEqual(stops,[],"Closing a report must not interrupt the running agent");
  await runCommand("/mcp");
  await report.waitFor();
  await input.fill("/");
  await report.waitFor({state:"hidden"});
  const suggestions=page.getByRole("listbox",{name:"Composer suggestions"});
  await suggestions.waitFor();
  await input.press("Escape");
  await suggestions.waitFor({state:"hidden"});
  assert.deepEqual(stops,[]);
  await input.fill("Unsent draft");
  retryResponse();
  await retryNotice.waitFor();
  await input.press("Escape");
  await stop.waitFor({state:"hidden"});
  await retryNotice.waitFor({state:"hidden"});
  assert.deepEqual(stops,["active"]);
  await expectInputStatus("Connected",green);
  assert.equal(await input.inputValue(),"Unsent draft");
  emitTurn("turn/started",{id:"failed",status:"inProgress",items:[]});
  notify("error",{turnId:"failed",willRetry:false,error:{message:"Response failed."}});
  emitTurn("turn/completed",{id:"failed",status:"failed",items:[]});
  await page.getByRole("alert").filter({hasText:"Response failed."}).waitFor();
  assert.equal(await page.locator(".xterm-rows").count(),0,"Chat-only panels should keep only the terminal buffer");
  await page.getByRole("button",{name:"Show CLI editor"}).click();
  const pin=page.locator("[data-terminal-prompt]");
  await pin.waitFor();
  assert.equal(await pin.textContent(),"› Check the cover too.");
  const terminal=page.getByRole("group",{name:"Agent terminal"});
  const pinnedBackgrounds=await page.locator("[data-terminal-prompt], [data-agent-prompt]").evaluateAll(
    nodes=>nodes.map(el=>getComputedStyle(el).backgroundColor)
  );
  assert.ok(pinnedBackgrounds.length>1 && new Set(pinnedBackgrounds).size===1,"Chat and CLI pins should use the same opaque panel tint");
  assert.ok(await pin.evaluate(el=>{
    const box=el.closest('[role="group"]').getBoundingClientRect();
    const rect=el.getBoundingClientRect();
    return Math.abs(rect.top-box.top)<1 && Math.abs(rect.left-box.left)<1 && Math.abs(rect.right-box.right)<1;
  }),"The terminal prompt should sit flush against the header and both edges");
  await terminal.hover();
  const height=await terminal.evaluate(el=>el.clientHeight);
  await pin.click();
  await pin.waitFor({state:"hidden"});
  await nextPaint();
  const topLine=await terminal.locator(".xterm-rows > div").first().textContent();
  assert.match(topLine.replace(/\s/g,""),/›Checkthecovertoo\./);
  await terminal.hover();
  await page.mouse.wheel(0,5000);
  await pin.waitFor();
  await page.mouse.wheel(0,-4*height);
  await page.waitForFunction(()=>document.querySelector("[data-terminal-prompt]")?.textContent==="› Review the launch checklist.");
  const lastLines=()=>terminal.locator(".xterm-rows > div").evaluateAll(rows=>
    rows.slice(-5).map(row=>row.textContent).join("").replace(/\s/g,""));
  const original=(await lastLines()).slice(-20);
  assert.match(original,/Samplerow\d+\.$/);
  for(const [cols,rows] of [[37,28],[96,17],[80,24]]){
    cli.send(JSON.stringify({type:"resize",cols,rows}));
    await page.waitForFunction(count=>document.querySelectorAll(".xterm-rows > div").length===count,rows);
    await nextPaint();
    assert.ok((await lastLines()).endsWith(original),"Terminal lost the last character on resize");
  }
  await page.mouse.wheel(0,-5000);
  await pin.waitFor({state:"hidden"});
  await page.mouse.wheel(0,5000);
  await pin.waitFor();
  assert.equal(await pin.textContent(),"› Check the cover too.");
  const writeCli = data => cli.send(JSON.stringify({type:"output",data}));
  writeCli("\r\x1b[2K• Working (2s • esc to interrupt)\r\n› ");
  await expectInputStatus("Working",amber);
  writeCli("\r\x1b[2K\x1b[1A\r\x1b[2K› ");
  await expectInputStatus("Connected",green);
  // A previously opened CLI keeps receiving scrollback in Chat. The DOM
  // renderer must stay asleep, including the scroll-triggered selection path.
  await page.getByRole("button",{name:"Show Chat editor"}).click();
  await input.waitFor();
  await nextPaint();
  const rowChanges = await page.locator(".xterm-rows").evaluateHandle(el=>{
    let changes=0;
    const observer=new MutationObserver(events=>{changes+=events.length});
    observer.observe(el,{subtree:true,childList:true});
    return ()=>{observer.disconnect();return changes};
  });
  writeCli("\r\nHidden terminal output\r\n• Working (3s • esc to interrupt)\r\n› ");
  await expectInputStatus("Working",amber);
  await nextPaint();
  assert.equal(await rowChanges.evaluate(stop=>stop()),0,"Hidden terminal repainted its rows");
  await rowChanges.dispose();
  await page.getByRole("button",{name:"Show CLI editor"}).click();
  await page.waitForFunction(()=>document.querySelector(".xterm-rows")?.textContent.includes("Hidden terminal output"));
  assert.equal(counts.cli,1,"Switching view should not reconnect the CLI");
  cli.send(JSON.stringify({type:"exit",code:1}));
  await expectInputStatus("CLI exited","rgb(239, 68, 68)");
  await page.getByRole("button",{name:"Show Chat editor"}).click();
  await open("Notes");
  await page.getByLabel("Note",{exact:true}).waitFor();
  await open("Close");
  await page.locator("nav").waitFor({state:"detached"});
  await nextPaint();
  assert.equal(opened.size,0);
  // Interrupt the last transaction in this document only. A real reload
  // then has to recover the exact text before the hidden CLI replays.
  const reloadChat=async()=>{
    await page.reload();
    await input.and(page.locator(":enabled")).waitFor();
    await greeting.waitFor();
    await nextPaint();
  };
  const interruptSaves=()=>page.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args) {
      const request=put.apply(this,args);
      if(this.transaction.db.name==="1a2o-codex-composers") this.transaction.abort();
      return request;
    };
  });
  await reloadChat();
  await interruptSaves();
  const latest="Keep both lines.\n  Remember the final character 你好 🧭!";
  await input.fill(latest);
  // Answering a terminal device attributes query is not a user edit.
  terminalReplay="\x1b[cStale terminal text";
  await reloadChat();
  await page.getByRole("button",{name:"Earlier drafts"}).waitFor();
  assert.equal(await input.inputValue(),latest);
  if(process.env.AGENT_RECOVERY_SCREENSHOT) await page.screenshot({path:process.env.AGENT_RECOVERY_SCREENSHOT});
  await reloadChat();
  assert.equal(await input.inputValue(),latest);
  assert.equal(submissions,0,"Refreshing a draft must not send it");
  await interruptSaves();
  await input.press("Enter");
  await page.waitForFunction(el=>el.value==="",await input.elementHandle());
  await reloadChat();
  assert.equal(await input.inputValue(),"");
  assert.equal(submissions,1,"A confirmed prompt must not be resurrected or resubmitted");
  chat.send(JSON.stringify({type:"error",error:"Connection interrupted"}));
  await expectInputStatus("Reconnecting","rgb(168, 168, 168)");
  assert.deepEqual(errors,[]);
  console.log("Agent tab round trips passed",counts);
  }
} finally {
  await browser.close();
}
