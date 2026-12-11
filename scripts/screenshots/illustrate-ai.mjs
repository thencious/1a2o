import { chromium } from "../../apps/web/node_modules/@playwright/test/index.mjs";
import { readFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

// These are explanatory illustrations. All conversations and results are fictional.
const root = resolve(import.meta.dirname, "../..");
const cases = [
  {
    id: "invite", tab: "messages", title: "From a conversation to a calendar invite",
    person: "Maya Chen", channel: "WhatsApp", lines: [
      ["Maya", "Could we walk through the revised floor plan on Friday, May 14? I can do 10 or 11 Pacific."],
      ["You", "Let's do 11 to 11:30 on Google Meet. Which email should I invite?"],
      ["Maya", "maya@example.com works. I'll bring the drawings."],
    ], input: "/invite", result: "Calendar event", heading: "Floor plan walkthrough",
    fields: [["When","Fri, May 14, 2027 · 11:00–11:30 AM Pacific"],["Guest","maya@example.com"],["Meeting","Google Meet"]],
    action: "Create and send invitation", note: "Review the time and guests before sending."
  },
  {
    id: "add", tab: "messages", title: "Save the introduction while it’s in context",
    person: "+1 (202) 555-0146", channel: "SMS", lines: [
      ["Nia", "Hey Alex, Nia Brooks here from Fieldwork Studio. We met at the print fair."],
      ["You", "Great to hear from you! Where should I send the proof?"],
      ["Nia", "Use nia@example.com for proofs. This number is my studio mobile."],
    ], input: "/add", result: "Contacts", heading: "Nia Brooks",
    fields: [["Organization","Fieldwork Studio"],["Email","nia@example.com"],["Mobile","+1 (202) 555-0146"]],
    note: "An exact name match updates the existing contact. A new name creates a contact."
  },
  {
    id: "draft", tab: "messages", title: "Draft a reply in the voice you need",
    person: "Theo Park", channel: "LinkedIn", lines: [
      ["Theo", "The sample kit is ready. Want it shipped, or would you rather pick it up?"],
      ["You", "I'll be near the studio Thursday."],
      ["Theo", "Perfect. I can leave it at reception after lunch."],
    ], input: "/draft Keep it casual. Say I’ll pick it up at 2 and ask who to look for.",
    result: "Message composer", heading: "Reply draft", body: "Thanks, Theo! I’ll swing by reception around 2 on Thursday. Who should I ask for?",
    action: "Send", note: "Edit the suggestion in the composer before sending."
  },
  {
    id: "task-ai", tab: "tasks", title: "Turn a quick reminder into a timed task",
    person: "Print proof for the show", channel: "Planning conversation", lines: [
      ["Sam", "The printer needs the signed poster proof by 3 PM on Thursday, May 13."],
      ["You", "Got it. I’ll budget half an hour to check the trim and sign off."],
    ], input: "Review and sign the poster proof by May 13, 2027 at 3 PM. Allow 30 minutes.",
    result: "Tasks", heading: "Review and sign the poster proof",
    fields: [["Deadline","Thu, May 13, 2027 · 3:00 PM"],["Estimated time","30 minutes"]],
    note: "Enter the reminder in Add task. Review or change the timing after AI analysis."
  },
  {
    id: "mail-autodraft", tab: "mail", title: "A reply draft ready when you open the thread",
    person: "Iris Bell", channel: "Re: Materials for the workshop", lines: [
      ["You", "We’ll have blank sketchbooks and pencils at every seat. You’re welcome to bring your own markers."],
      ["Iris", "Thanks, Alex. A couple of people asked whether they need to buy a sketchbook for Saturday. What should I tell them?"],
    ], input: "Auto-draft replies enabled", result: "Mail composer", heading: "Draft to Iris Bell", body: "Hi Iris, everyone will get a sketchbook and pencils at the workshop, so there’s nothing they need to buy. They can bring their own markers if they like. See you Saturday!",
    action: "Send", note: "Eligible incoming mail can generate an editable reply using the thread context."
  },
];
const output = resolve(root, "docs/illustrations");
mkdirSync(output, {recursive:true});
const esc = value => value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const browser = await chromium.launch({channel:"msedge",headless:true});
try {
  const page = await browser.newPage({viewport:{width:1320,height:720},deviceScaleFactor:1});
  for (const c of cases) {
    const rail = readFileSync(resolve(root,"docs/screenshots",c.tab+".png")).toString("base64");
    await page.setContent(`<meta charset="utf-8"><style>
      *{box-sizing:border-box}body{margin:0;font:18px "Segoe UI",sans-serif;background:#202020;color:#eaeaea;display:flex;height:720px}
      aside{width:192px;flex:none;background:url(data:image/png;base64,${rail}) left top/auto 720px no-repeat;border-right:1px solid #383838}
      main{flex:1;padding:36px 36px 32px}header{color:#b3b3b3;font-size:15px}h1{font-size:34px;letter-spacing:-1px;margin:8px 0 28px}
      section{display:grid;grid-template-columns:1.12fr 1fr;gap:22px}article{border:1px solid #424242;border-radius:12px;overflow:hidden;background:#242424;display:flex;flex-direction:column;min-height:490px}
      h2{font-size:20px;margin:0}small{color:#b8b8b8;font-size:14px}.head,footer{padding:16px 20px;background:#292929}.head{border-bottom:1px solid #404040}
      .thread{padding:16px;display:flex;flex-direction:column;gap:10px;flex:1}.bubble{max-width:92%;align-self:flex-start;background:#323437;padding:9px 13px;border-radius:10px;line-height:1.35;font-size:17px}.out{align-self:flex-end;background:#293e3c}.bubble b{display:block;color:#afc9c5;font-size:13px;margin-bottom:3px}
      footer{border-top:1px solid #444;font-size:17px}footer strong{display:block;margin-bottom:5px;color:#b0b0b0;font-size:13px}
      .detail{padding:22px;flex:1}.detail h2{font-size:24px;margin-bottom:20px}.field{border-top:1px solid #424242;padding:12px 0;font-size:18px}.field small{display:block;margin-bottom:4px}
      .body{line-height:1.55}.action{display:inline-block;margin-top:10px;border-radius:7px;padding:8px 15px;background:#d4e1dd;color:#19221f;font-weight:600;font-size:15px}.note{font-size:15px;color:#c1c1c1;line-height:1.45;padding:12px 20px;background:#292929}
      </style><aside></aside><main><header>1a2o &nbsp;/&nbsp; ${c.tab[0].toUpperCase()+c.tab.slice(1)} &nbsp;·&nbsp; Illustrated example</header><h1>${c.title}</h1><section><article><div class="head"><h2>${c.person}</h2><small>${c.channel}</small></div><div class="thread">${c.lines.map(([who,body])=>`<div class="bubble ${who==="You"?"out":""}"><b>${who}</b>${esc(body)}</div>`).join("")}</div><footer><strong>${c.tab==="tasks"?"Add task":c.tab==="mail"?"Mail setting":"Command"}</strong>${esc(c.input)}</footer></article><article><div class="head"><small>${c.result}</small></div><div class="detail"><h2>${c.heading}</h2>${(c.fields??[]).map(([k,v])=>`<div class="field"><small>${k}</small>${v}</div>`).join("")}${c.body?`<p class="body">${esc(c.body)}</p>`:""}${c.action?`<span class="action">${c.action}</span>`:""}</div><div class="note">${c.note}</div></article></section></main>`);
    if (await page.evaluate(()=>document.querySelector("section").getBoundingClientRect().bottom>innerHeight)) throw Error("Illustration overflows: "+c.id);
    await page.screenshot({path:resolve(output,c.id+".png")});
  }
} finally {await browser.close();}
