import assert from 'node:assert/strict';
import test from 'node:test';
import { createTerminalReplay } from './terminal-replay.mjs';
import { sessionTitlePrefix, terminalSessionId, watchSession } from './terminal-session.mjs';

const a = '01a00000-0000-7000-8000-000000000001';
const b = '01a00000-0000-7000-8000-000000000002';
const write = (terminal, frame) => new Promise(done => terminal.write(frame, done));

test('follow the active Codex session as the footer is repainted, ignoring scrollback and pasted IDs', async t => {
  const { terminal } = createTerminalReplay(80, 12);
  t.after(() => terminal.dispose());
  const footer = id => '  gpt-6.3-front xhigh · ' + id;
  const rule = '─'.repeat(80);
  await write(terminal, [a, rule, footer(a), '› ' + b, rule, '  '].join('\r\n') + '\x1b[4;3H');
  assert.equal(terminalSessionId(terminal), undefined);
  await write(terminal, '\x1b[6;1H' + footer(a).slice(0,-4) + '\x1b[4;3H');
  assert.equal(terminalSessionId(terminal), undefined);
  await write(terminal, '\x1b[6;1H' + footer(a) + '\x1b[4;3H');
  assert.equal(terminalSessionId(terminal), a);
  await write(terminal, '\x1b[6;1H' + footer(b) + '\x1b[4;3H');
  assert.equal(terminalSessionId(terminal), b);
});

test('never use UUIDs from output or an arbitrary prompt as session IDs', async t => {
  const { terminal } = createTerminalReplay(75, 15);
  t.after(() => terminal.dispose());
  await write(terminal, ['response ' + a, '  gpt-6.2 high · ' + b, '› ' + a, '  ' + b].join('\r\n') + '\x1b[3;2H');
  assert.equal(terminalSessionId(terminal), undefined);
});


test("CLI titles can be ellipsized but never accept prose containing an ID", () => {
  assert.equal(sessionTitlePrefix(a),a);
  assert.equal(sessionTitlePrefix(a.slice(0,29)+"..."),a.slice(0,29));
  assert.equal(sessionTitlePrefix(a.slice(0,30)+"…"),a.slice(0,30));
  assert.equal(sessionTitlePrefix("Resume "+a),undefined);
  assert.equal(sessionTitlePrefix("01a00000-..."),undefined);
});

test("a late daemon reply cannot undo a CLI switch, or reach a closed panel", async t => {
  const { terminal } = createTerminalReplay(40, 12);
  t.after(() => terminal.dispose());
  let id = "";
  const pending = [];
  const stop = watchSession(terminal,{
    currentId:()=>id,
    lookup:prefix=>new Promise(resolve=>pending.push({prefix,resolve})),
    select:thread=>{id = thread.id;},
    failed:()=>assert.fail("unexpected lookup failure"),
  });
  const title = value => write(terminal,"\x1b]0;" + value + "\x07");
  await title(a);
  await title(b);
  assert.deepEqual(pending.map(p=>p.prefix),[a,b]);
  pending[1].resolve({id:b});
  pending[0].resolve({id:a});
  await Promise.resolve();
  assert.equal(id,b);
  await title(a);
  stop();
  pending[2].resolve({id:a});
  await Promise.resolve();
  assert.equal(id,b);
});

test("returning to the original chat cancels a pending switch",async t=>{
  const {terminal}=createTerminalReplay(36,12);
  t.after(()=>terminal.dispose());
  let resolve;
  const stop=watchSession(terminal,{
    currentId:()=>a,
    lookup:()=>new Promise(done=>{resolve=done;}),
    select:()=>assert.fail('wrong session selected'),
    failed:()=>assert.fail('unexpected lookup failure'),
  });
  t.after(stop);
  await write(terminal,"\x1b]0;"+b+"\x07");
  await write(terminal,"\x1b]0;"+a+"\x07");
  resolve({id:b});
  await Promise.resolve();
});
