import {execFileSync} from "node:child_process";
import {createRequire} from "node:module";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {mocks as messageMocks} from "./fixtures/message-mocks.mjs";

const temp=mkdtempSync(join(tmpdir(),"1a2o-gallery-"));
process.env.SCREENSHOT_OUTPUT_DIR=temp;
const {capture,basics,root}=await import("./shared.mjs");
const require=createRequire(resolve(root,"apps/web/package.json"));
const sharp=createRequire(require.resolve("next/package.json"))("sharp");
const examples={
 invite:{person:"Maya Chen",network:"WhatsApp",lines:[["Maya","Could we review the revised floor plan on Friday, May 14?"],["You","Let's do 11 to 11:30 Pacific on Meet. Which email should I invite?"],["Maya","maya@example.com works. I'll bring the drawings."]]},
 add:{person:"+1 (202) 555-0146",network:"SMS",lines:[["Nia","Hey Alex, Nia Brooks here from Fieldwork Studio. We met at the print fair."],["You","Good to hear from you! Where should I send the proof?"],["Nia","Use nia@example.com. This number is my studio mobile."]]},
 draft:{person:"Theo Park",network:"LinkedIn",lines:[["Theo","Your sample kit is ready. Would you like it shipped?"],["You","I'll be near the studio Thursday. Is pickup an option?"],["Theo","Absolutely. I can leave it at reception after lunch."]]},
};
const reply="Thanks, Theo! I'll swing by reception around 2 on Thursday. Who should I ask for?";
const proposal={title:"Floor plan walkthrough",description:"Review the revised layout with Maya.",start:"2027-05-14T18:00:00Z",end:"2027-05-14T18:30:00Z",guests:["maya@example.com"],location:"",mode:"online",conference:"google_meet",warnings:[],candidateEmails:["maya@example.com"]};
const wanted=process.argv.slice(2);
const selected=id=>!wanted.length||wanted.includes(id);
async function publish(name,tab,input=name){
 const body=readFileSync(join(temp,input+".png"));
 const {width,height}=await sharp(body).metadata();
 const rail=await sharp(resolve(root,"docs/screenshots",tab+".png")).extract({left:0,top:0,width:256,height:960}).resize({height}).png().toBuffer();
 const {width:left}=await sharp(rail).metadata();
 const file=await sharp({create:{width:left+width,height,channels:3,background:"#202020"}}).composite([{input:rail,left:0,top:0},{input:body,left,top:0}]).png().toBuffer();
 writeFileSync(resolve(root,"docs/illustrations",name+"-workspace.png"),file);
}
try{
 for(const [id,data] of Object.entries(examples)){
 if(!selected(id))continue;
 await capture(id,{entry:"scripts/screenshots/fixtures/messages-reply-entry.tsx",mocks:{...basics,...messageMocks,"@/hooks/useUser":"export const useUser=()=>({data:{id:'alex'}});"},style:"#root{height:100vh;display:flex;flex-direction:column}",init:page=>page.addInitScript(x=>window.commandExample=x,data),ready:async page=>{
 await page.getByRole("list",{name:"Conversations"}).getByRole("button").filter({hasText:data.person}).click();
 const composer=page.getByRole("textbox",{name:"Reply to conversation"});
 await composer.fill(id==="draft"?"/draft Keep it casual. Say Thursday at 2 and ask who to look for.":"/"+id);
 await composer.press("Escape"); await composer.press("Enter");
 const handler={add:"finishAdd",invite:"finishInvite",draft:"finishDraft"}[id];
 await page.waitForFunction(key=>typeof window.fixture[key]==="function",handler);
 await page.evaluate(([key,result])=>window.fixture[key]({data:result}),[handler,id==="draft"?{text:reply}:id==="invite"?{kind:"invitation",proposal}:{created:1,updated:0,lines:3,warnings:[],profiles:1}]);
 if(id==="add")await page.getByText(/1 new, 0 updated/).waitFor();
 if(id==="invite"){await page.getByRole("button",{name:"Review invitation"}).click();await page.getByRole("heading",{name:"Review meeting invitation"}).waitFor();}
 if(id==="draft")await page.waitForFunction(s=>[...document.querySelectorAll("textarea")].some(e=>e.value===s),reply);
 }});
 await publish(id,"messages");
 }
 for(const id of ["task-detail","task-ai"]){
   if(!selected(id))continue;
   execFileSync(process.execPath,["scripts/screenshots/capture-tasks-notes.mjs","--"+id],{cwd:root,stdio:"inherit"});
   await publish(id,"tasks","tasks");
 }
 if(selected("mail-autodraft")){
 const reply="<p>Hi Iris, everyone will get a sketchbook and pencils at the workshop, so there's nothing they need to buy. They can bring their own markers if they'd like.</p><p>See you Saturday!<br>Alex</p>";
 await capture("mail-autodraft",{source:`import {ComposeEmailForm} from './apps/web/app/(app)/[emailAccountId]/compose/ComposeEmailForm';window.fixtureReplyComposer=ComposeEmailForm;import('./scripts/screenshots/fixtures/mail.tsx');`,
 mocks:{...basics,...messageMocks,
 "@/lib/shortcuts/useShortcuts":"export const useShortcuts=()=>{};",
 "@/lib/shortcuts/ShortcutsProvider":"export const ShortcutsProvider=({children})=>children;",
 "@sentry/nextjs":"export const captureException=()=>{},getClient=()=>null,logger={};",
 "@/utils/logger-client":"export const createClientLogger=()=>({warn(){},error(){},info(){},debug(){},trace(){}});",
 "@/utils/redirect":"export const redirectToSafeUrl=()=>{};",
 "@/env":"export const env={NEXT_PUBLIC_BRAND_NAME:'1a2o'};",
 "@/utils/mail-engine/MailEngineHost":"export const MailCoverageGate=({children})=>children,useMailEngineDemand=()=>{};",
 "@/hooks/useEmailAccountFull":"export const useEmailAccountFull=()=>({data:{email:'alex@example.org'}});",
 "@/providers/EmailAccountProvider":"export const useAccount=()=>({emailAccountId:'alex',provider:'google',userEmail:'alex@example.org'});",
 "@/hooks/useLocalReplyDraft":"export const useLocalReplyDraft=()=>({});",
 "./useComposeDraftAttachments":"export const useComposeDraftAttachments=()=>({attachments:[]});",
 "./useComposeDraft":"export const useComposeDraft=()=>({attachments:[],captureDraft:()=>{},flushDraft:async()=>{}});",
 "./useComposeSend":"export const useComposeSend=()=>({sendWarnings:[],onSubmit:()=>{}});",
 "./useComposeAttachments":"export const useComposeAttachments=()=>({forwardedAttachments:[],handleFileInput:()=>()=>{},removeUnusedInlineAttachments:()=>{}});",
 "./useComposeSnippets":"export const useComposeSnippets=()=>({});",
 "@/components/voice/VoiceInput":"export const VoiceInput=()=>null;",
 "@/components/Tooltip":"export const Tooltip=({children})=>children;",
 },
 init:page=>page.addInitScript(x=>window.mailExample=x,{question:"Hi Alex, a couple of people asked whether they need to buy a sketchbook for Saturday. You mentioned sketchbooks and pencils would be at every seat. Is that still the plan?\n\nThanks,\nIris",reply}),
 ready:page=>page.getByText(/everyone will get a sketchbook/).first().waitFor()});
 await publish("mail-autodraft","mail");
 }
}finally{rmSync(temp,{recursive:true,force:true});}


