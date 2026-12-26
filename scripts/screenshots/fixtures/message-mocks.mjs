export const mocks = {
  "@/utils/actions/workspace-rules":
    `export const consumeRuleDraftAction=async input=>{window.fixture.consumed=input;return {data:{}}};
    export const runManualRuleAction=async input=>{
      const fixture=window.fixture;
      fixture.ran=input;
      if(fixture.runRule)return fixture.runRule(input);
      const key={"/draft":"finishDraft","/add":"finishAdd","/invite":"finishInvite"}[input.binding];
      if(!key)return {data:{message:"Rule completed",outputs:[]}};
      fixture.draftRequest=input;
      const result=await new Promise(resolve=>fixture[key]=resolve);
      if(!result.data)return result;
      const data=result.data;
      if(key==="finishAdd")return {data:{message:data.created+" new, "+data.updated+" updated contacts from "+data.lines+" lines.",outputs:[]}};
      const invitation=key==="finishInvite";
      return {data:{message:"",outputs:[{id:input.requestId,action:invitation?"calendars.invite":"general.input",target:input.selection.chatId,text:data.text||"",invite:invitation?data:undefined}]}};
    };`,
  "@/utils/logger-client":
    "export const createClientLogger=()=>({error:()=>{},warn:()=>{},info:()=>{},debug:()=>{}});",
  "@/utils/actions/combine-conversations": `export const combineConversationsAction=async input=>{window.fixture.lastCombine=input;const group={id:input.chatIds[0],title:'Combined Alex',members:window.fixture.conversations.filter(item=>input.chatIds.includes(item.id))};window.fixture.groups=[group];return {data:group};};`,
  "@/utils/actions/attention":
    "export const reportMessageViewAction=async()=>({data:{saved:true}});",
  "next/navigation":
    'export const useSearchParams=()=>new URLSearchParams();export const usePathname=()=>"/synthetic/messages";export const useSelectedLayoutSegments=()=>null;export const useRouter=()=>({push:()=>{},replace:()=>{}});',
  "@/providers/EmailAccountProvider":
    'export const EmailAccountSnapshotProvider=({children})=>children;export const useAccount=()=>({emailAccountId:"synthetic"});',
  "@/providers/ChatProvider":
    "export const useChatCommands=()=>({setChatId:id=>{window.fixture.openedChatId=id;}});",
  "@/components/ui/sidebar":
    "export const useSidebar=()=>({setOpen:()=>{},setOpenMobile:()=>{}});",
  "@/utils/actions/native-messages": `export const nativeMessagingAction=async()=>({data:{catalog:[],backend:'desktop'}});`,
  "@/utils/actions/message-command": `export const scheduleLaterMessageAction=async input=>{window.fixture.schedule=input;const saved={...input,status:"PENDING",sendAt:"2026-12-31T15:00:00Z",updatedAt:"2026-11-25T12:00:00Z",failure:null};window.fixture.scheduledMessages?.push(saved);return {data:saved};};export const updateScheduledMessageAction=async input=>{window.fixture.updatedSchedule=input;const previous=window.fixture.scheduledMessages?.find(row=>row.id===input.id);const saved={...input,status:"PENDING",sendAt:input.when?.localTime?new Date(input.when.localTime+"-08:00").toISOString():previous?.sendAt,updatedAt:new Date().toISOString(),failure:null};if(window.fixture.scheduledMessages)window.fixture.scheduledMessages=window.fixture.scheduledMessages.map(row=>row.id===saved.id?saved:row);return {data:saved};};export const runMessageCommandAction=(emailAccountId,input)=>new Promise(resolve=>{window.fixture.messageCommand={emailAccountId,input};window.fixture.finishMessageCommand=resolve;});export const cancelScheduledMessageAction=async input=>{window.fixture.canceledSchedule=input;if(window.fixture.scheduledMessages)window.fixture.scheduledMessages=window.fixture.scheduledMessages.filter(row=>row.id!==input.id);return {data:{canceled:true}};};export const sendScheduledMessageNowAction=async input=>{window.fixture.sendScheduledNow=input;if(window.fixture.scheduledMessages)window.fixture.scheduledMessages=window.fixture.scheduledMessages.filter(row=>row.id!==input.id);return {data:{result:"submitted"}};};`,
  "@/utils/actions/beeper": `export const editBeeperMessageAction=async()=>({data:{}});export const saveBeeperRecoveryAction=async()=>({data:{}});export const verifyBeeperRecoveryAction=async()=>({data:{}});export const sendBeeperMessageAction=input=>window.fixture.send(input);export const recallBeeperMessageAction=input=>window.fixture.recall(input);export const reactBeeperMessageAction=input=>window.fixture.reaction(input);export const readBeeperChatAction=async()=>({data:{read:true}});export const connectBeeperAction=async()=>({data:{}});export const setBeeperGroupAction=async()=>({data:{}});`,
  "@/utils/actions/calendar-month":
    "export const saveMonthEventAction=async()=>({data:{}});export const deleteMonthEventAction=async()=>({data:{}});",
  "@/utils/error":
    'export class SafeError extends Error{};export const getActionErrorMessage=result=>result.serverError||"Operation failed";',
  "@/components/LoadingContent":
    'import React from"react";export const LoadingContent=({children})=>children;',
  "next/image":
    'import React from"react";export default function Image({unoptimized,...props}){return <img {...props}/>}',
};
