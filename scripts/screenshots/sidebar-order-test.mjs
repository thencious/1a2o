import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "../../apps/web/node_modules/@playwright/test/index.mjs";
import { bundle, html, root } from "./shared.mjs";

const output = resolve(root, ".context/qa/sidebar-order");
mkdirSync(output, { recursive: true });
const source = `
  import {renderToString} from "react-dom/server.browser";
  import {hydrateRoot} from "react-dom/client";
  import {MailSidebar} from "@/app/(app)/[emailAccountId]/mail/MailSidebar";
  import {SidebarGroupsProvider,SidebarTabNavigation} from "@/components/SidebarTabNavigation";
  import {SidebarProvider,useSidebar} from "@/components/ui/sidebar";
  import {SIDEBAR_ORDER_KEY, sidebarOrderBootstrap} from "@/utils/workspace/sidebar-order";
  const noop=()=>{};
  function TestSidebar() {
    const collapsed=!useSidebar().state.includes("left-sidebar");
    return <MailSidebar unified collapsed={collapsed} className={collapsed?"h-full w-12":"h-full"} emailAccountId="test" activeType={null}
      activeLabelId={null} activeFolderId={null} countsById={new Map([["TRASH", 5]])}
      labels={[]} folders={[]} categories={[]} categoryHeading="Categories" labelsHeading="Labels"
      labelSingular="label" labelEditMode="name-and-color" labelColorOptions={[]}
      hrefFor={target=>"/test/mail?type="+target.type} onNavigate={noop} onOpenSettings={noop}
      onCreateLabel={noop} onEditMailboxItem={noop} onDeleteMailboxItem={noop} />;
  }
  const tabs = <SidebarProvider className="h-full" sidebarNames={["left-sidebar"]}>
      <SidebarGroupsProvider initialGroups={{mail:true,tools:true}}>
        <TestSidebar/><SidebarTabNavigation />
      </SidebarGroupsProvider>
    </SidebarProvider>;
  window.fixture = {markup:renderToString(tabs),key:SIDEBAR_ORDER_KEY,bootstrap:sidebarOrderBootstrap};
  window.hydrate = () => hydrateRoot(document.querySelector("#root"), tabs, {onRecoverableError(err) {throw err;}});
`;
const script = await bundle({source,mocks:{
  "next/link": "export default function Link({onNavigate,prefetch,...props}){return <a {...props} onClick={e => e.preventDefault()}/>}",
  "@/components/WorkspaceRetention": `
    export const useRevealWorkspace=()=>undefined;
    export const useWorkspacePrefetch=()=>()=>false;
    export const useWorkspaceHref=href=>href;
    export const useVisibleWorkspacePathname=()=>"/test/home";`,
  "@/hooks/useAppNavigation": `import {workspaceNavigation} from "@/utils/workspace/navigation";
    export const useNavigation=()=>workspaceNavigation({accountId:"test",scope:"all",rememberedHref:href=>href});`,
  "@/hooks/useAttention": "export const useAttention=()=>({});",
  "@/env": "export const env={};",
  "@/utils/hash": "export const hash=value=>value;",
  "next-axiom": "export const log={};",
}});
const browser = await chromium.launch({ channel: process.argv[2] || "chrome", headless: true });
const errors = [];
const url = "http://sidebar.test/";
try {
  const page = await browser.newPage({viewport:{width:1200,height:880}});
  page.setDefaultTimeout(8000);
  const clip = {x:0,y:0,width:256,height:880};
  page.on("pageerror", (error) => errors.push(error.message));
  let documentHtml = html(script);
  await page.route("**/*", (route) => route.request().url() === url
    ? route.fulfill({contentType:"text/html",body:documentHtml})
    : route.abort());
  await page.goto(url);
  assert.deepEqual(errors, []);
  const { markup, key, bootstrap } = await page.evaluate(() => window.fixture);
  documentHtml = html(script, "#root{height:100vh}", `<script>${bootstrap}</script>`)
    .replace('<div id="root"></div>', `<div id="root">${markup}</div>`);
  const custom = ["agents","notes","todo","messages","contacts","tools","mail","calendars"];
  const defaults = ["mail","messages","contacts","calendars","todo","notes","agents","tools"];
  const visualOrder = () => page.locator("[data-sidebar-tab]").evaluateAll((rows) =>
    rows.filter(row=>row.getClientRects().length).sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top).map(row=>row.dataset.sidebarTab));
  async function checkHydration(expected, name) {
    assert.deepEqual(await visualOrder(),expected,`${name} first paint`);
    if(name === "custom") await page.screenshot({clip,path:resolve(output,"initial.png")});
    const frames = await page.evaluate(async () => {
      function positions(){
        return [...document.querySelectorAll("[data-sidebar-tab]")].filter(row=>row.getClientRects().length)
          .map(row=>[row.dataset.sidebarTab,row.getBoundingClientRect().top]).sort((a,b)=>a[1]-b[1]);
      }
      const frames = new Set([JSON.stringify(positions())]);
      window.hydrate();
      for(let i=0;i<12;i++) {
        await new Promise(requestAnimationFrame);
        frames.add(JSON.stringify(positions()));
      }
      return [...frames];
    });
    assert.equal(frames.length,1,`${name} tab moved between frames ${frames}`);
    await page.waitForFunction(()=>!document.querySelector("[data-sidebar-tab]").style.order);
    assert.deepEqual(await visualOrder(),expected,`${name} after hydration`);
    assert.deepEqual(await page.locator("[data-sidebar-tab]").evaluateAll(rows=>rows.map(row=>row.dataset.sidebarTab)),expected,`${name} keyboard order`);
    if(name === "custom") {
      await page.screenshot({clip,path:resolve(output,"hydrated.png")});
      for(const expanded of [true,false]){
        const label=expanded?"Collapse sidebar":"Expand sidebar";
        const toggle=page.getByRole("button",{name:label,exact:true});
        await toggle.waitFor();
        assert.equal(await toggle.getAttribute("aria-expanded"),String(expanded));
        assert.equal(await toggle.locator(expanded?".lucide-chevron-left":".lucide-chevron-right").count(),1);
        const top=await page.locator('aside a[aria-label="Home"]').evaluate(el=>el.getBoundingClientRect().top-el.closest("aside").getBoundingClientRect().top);
        assert.equal(top,28,"Space above Home");
        if(!expanded) await page.screenshot({clip,path:resolve(output,"collapsed.png")});
        await toggle.click();
      }
      await page.getByRole("button",{name:"Collapse sidebar"}).waitFor();
      assert.deepEqual(await visualOrder(),expected,"toggle retains tab order");
      for(const id of expected.slice(0,4)) {
        await page.keyboard.press("Tab");
        assert.equal(await page.evaluate(()=>document.activeElement.dataset.sectionItem),id,"tab follows saved order");
      }
    }
  }
  for (const [name, raw, expected] of [
    ["custom",JSON.stringify(custom),custom],
    ["legacy",JSON.stringify(["tools","messages","mail"]),["tools","messages","contacts","mail","calendars","todo","notes","agents"]],
    ["corrupt", '["messages",3]', defaults],
    ["unset",null,defaults],
  ]) {
    await page.evaluate(([key,value])=>value === null ? localStorage.removeItem(key) : localStorage.setItem(key,value), [key, raw]);
    await page.reload();
    // Pause on server markup. Waiting until hydration would hide the original bug.
    await checkHydration(expected,name);
  }
  await page.locator('[data-sidebar-tab="notes"] [data-tab-handle]').dragTo(page.locator('[data-sidebar-tab="mail"]'),{targetPosition:{x:24,y:2}});
  const dragged = ["notes",...defaults.filter((id)=>id!=="notes")];
  assert.deepEqual(await visualOrder(),dragged);
  await page.reload();
  await checkHydration(dragged, "new drag on next refresh");
  await page.addInitScript(()=>Object.defineProperty(navigator,"userAgent",{value:"1a2o-Android/1.0"}));
  await page.reload();
  await checkHydration(dragged.filter(id=>id!=="agents"), "Android");
  await page.addInitScript(()=>Object.defineProperty(window,"localStorage",{get(){throw new Error("Storage unavailable");}}));
  await page.reload();
  await checkHydration(defaults.filter(id=>id!=="agents"), "storage disabled");
  assert.deepEqual(errors, []);
  console.log("Sidebar order is stable before and after hydration, including refresh after drag.");
} finally {
  await browser.close();
}
