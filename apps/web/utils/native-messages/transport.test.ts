import { expect, it, vi } from "vitest";
import { capabilities, message, self, type MatrixEvent, type Room } from "./events";

vi.mock("server-only", () => ({}));
vi.mock("./host", async () => {
  async function matrixFetch(path: string, options: RequestInit = {}) {
    const origin = process.env.ONE_A_TWO_O_TEST_SERVER || "";
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) || origin.endsWith(":29400")) throw Error("A disposable homeserver is required");
    const headers = new Headers(options.headers);
    headers.set("Authorization", "Bearer "+process.env.ONE_A_TWO_O_TEST_OWNER);
    const response = await fetch(origin+path,{...options,headers});
    if(!response.ok)throw Error("Test Matrix request "+path.split("?")[0]+" returned "+response.status);
    return response;
  }
  return {matrixFetch,networks:async()=>({fixture:{name:"Fixture",port:1}}),
    matrixJSON:async(path:string,method="GET",data?:unknown)=>(await matrixFetch("/_matrix/client/v3"+path,{method,headers:{"Content-Type":"application/json"},body:data===undefined?undefined:JSON.stringify(data)})).json()};
});
import {nativeClient} from "./client";
import {syncRooms} from "./sync";

it("keeps remote read receipts separate from a successful send",()=>{
  const outgoing:MatrixEvent={type:"m.room.message",event_id:"$a",sender:self,origin_server_ts:1,content:{msgtype:"m.text",body:"Hello"}};
  const room:Room={id:"!a",key:"fixture",account:"fixture/1",network:"Fixture",title:"",type:"single",members:new Map(),recent:new Map(),unread:0,muted:false,caps:capabilities({read_receipts:true}),receipts:new Map()};
  const status={...outgoing,type:"com.beeper.message_send_status",event_id:"$status",content:{"m.relates_to":{event_id:"$a"},status:"SUCCESS"}};
  room.recent.set(status.event_id,status);
  expect(message(room,outgoing).sendStatus?.status).toBe("PENDING");
  status.sender="@fixturebot:messaging.localhost";
  expect(message(room,outgoing).sendStatus?.status).toBe("SUCCESS");
  expect(message(room,outgoing).seen).toEqual({});
  room.receipts.set("@fixture_reader:messaging.localhost","$a");
  expect(Object.keys(message(room,outgoing).seen??{})).toHaveLength(1);
  room.caps={};
  expect(message(room,outgoing).seen).toEqual({});
});

it.skipIf(!process.env.ONE_A_TWO_O_TEST_SERVER)("joins a trusted portal and round-trips messages, replies, edits, reactions and media",async()=>{
  const id=process.env.ONE_A_TWO_O_TEST_ROOM!;
  await vi.waitFor(async()=>{expect((await syncRooms(true)).has(id)).toBe(true)}, {timeout:10000,interval:100});
  const chat=await nativeClient.chats.retrieve(id);
  expect(chat.accountID).toBe("fixture/qa-owner");
  expect(chat.capabilities?.reply).toBe(2);
  const options={headers:{"X-1a2o-Transaction":"fixture-txn"}};
  const first=await nativeClient.messages.send(id,{text:'"literal"'},options);
  const retry=await nativeClient.messages.send(id,{text:'"literal"'},options);
  expect(retry.pendingMessageID).toBe(first.pendingMessageID);
  const reply=await nativeClient.messages.send(id,{text:"Reply",replyToMessageID:first.pendingMessageID});
  expect((await nativeClient.messages.retrieve(reply.pendingMessageID,{chatID:id})).linkedMessageID).toBe(first.pendingMessageID);
  await nativeClient.messages.update(first.pendingMessageID,{chatID:id,text:"Edited"});
  const reaction=await nativeClient.chats.messages.reactions.add(first.pendingMessageID,{chatID:id,reactionKey:"⭐",transactionID:"reaction-1"});
  expect(reaction.event_id).toBeTruthy();
  const upload=await nativeClient.assets.uploadBase64({content:Buffer.from("test attachment").toString("base64"),fileName:"test.txt",mimeType:"text/plain"});
  const media=await nativeClient.messages.send(id,{attachment:{uploadID:upload.uploadID}});
  const uploaded=await nativeClient.messages.retrieve(media.pendingMessageID,{chatID:id});
  const download=await nativeClient.assets.serve({url:uploaded.attachments![0].id!},{headers:{}});
  expect(await download.text()).toBe("test attachment");
  const item=await nativeClient.messages.retrieve(first.pendingMessageID,{chatID:id});
  expect(item.text).toBe("Edited");
  expect(item.reactions?.map(r=>r.reactionKey)).toContain("⭐");
  expect((await nativeClient.messages.list(id,{})).items.some(m=>m.id===first.pendingMessageID)).toBe(true);
  await nativeClient.chats.markRead(id);
  await nativeClient.messages.delete(reply.pendingMessageID,{chatID:id,forEveryone:true});
  expect((await nativeClient.messages.retrieve(reply.pendingMessageID,{chatID:id})).isDeleted).toBe(true);
},30000);
