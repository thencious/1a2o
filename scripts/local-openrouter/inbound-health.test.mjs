import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { observeHealth, healthWarnings, healthPath, readHealth } from "../../apps/web/utils/attention/inbound-health.mjs";
import { checkInboundHealth, nextInboundCheck } from "./inbound-health.mjs";

test("retries only unverified mail at one minute, without delaying the next full check", () => {
  const healthy = { id: "healthy", ok: true };
  const failed = { id: "failed", ok: false };
  const disconnected = { id: "auth", ok: false, needsReconnect: true };
  const accounts = [healthy, failed, disconnected];
  const retry = nextInboundCheck(1000, accounts, []);
  assert.deepEqual(retry, { at: 61000, accountIds: ["failed"] });
  for (const ok of [false, true]) {
    const full = nextInboundCheck(retry.at, [{ ...failed, ok }], retry.accountIds);
    assert.deepEqual(full, { at: 121000, accountIds: [] });
  }
  assert.deepEqual(nextInboundCheck(121000, [healthy, disconnected], []),
    { at: 241000, accountIds: [] });
  assert.deepEqual(nextInboundCheck(1000, null, []), { at: 61000, accountIds: [] });
});

test("partial retry clears recovered or removed mailboxes without dropping other incidents", () => {
  const previous = observeHealth(null, [
    {id:"auth",ok:false}, {id:"transient",ok:false}, {id:"removed",ok:false},
  ], 1000);
  previous.incidents.auth.notified = true;
  const current = observeHealth(previous, [{id:"transient",ok:true}], 61000, ["transient","removed"]);
  assert.deepEqual(current.incidents, {auth:previous.incidents.auth});
  assert.deepEqual(observeHealth(current, [], 121000).incidents, {});
});

test("a transient outage retries the affected mailboxes and recovery clears the saved warning", async t => {
  const root = mkdtempSync(join(tmpdir(), "mail-health-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, ".context"));
  const config = { root, owner: "local-user", secret: "test" };
  const requests = [];
  t.mock.method(globalThis, "fetch", async url => {
    const ids = new URL(url).searchParams.getAll("accountId");
    requests.push(ids);
    const accounts = ids.length
      ? ids.map(id => ({ id, ok: true }))
      : [{ id: "one", ok: false }, { id: "two", ok: true }, { id: "three", ok: false }];
    return Response.json({ accounts });
  });
  const file = healthPath(root, config.owner);
  const accounts = await checkInboundHealth(config);
  const { accountIds } = nextInboundCheck(0, accounts, []);
  assert.deepEqual(Object.keys(readHealth(file).incidents), ["one", "three"]);
  await checkInboundHealth({ ...config, accountIds });
  assert.deepEqual(requests, [[], ["one", "three"]]);
  assert.deepEqual(readHealth(file).incidents, {});
});

test("persistent failure names only the affected mailbox and rearms after recovery", () => {
  const quiet = {id:"quiet",email:"quiet@example.org",ok:true};
  const bad = {id:"bad",email:"affected@example.org",ok:false};
  let state = observeHealth(null, [bad, quiet], 1000);
  assert.deepEqual(healthWarnings(state, 2000), []);
  state = observeHealth(JSON.parse(JSON.stringify(state)), [bad, quiet], 361000);
  const [warning] = healthWarnings(state, 361000);
  assert.equal(warning.id, "bad");
  assert.match(warning.message, /affected@example.org/);
  state.incidents.bad.notified = true;
  assert.equal(observeHealth(state,[bad],400000).incidents.bad.notified,true);
  state = observeHealth(state, [{...bad,ok:true}, quiet], 420000);
  assert.deepEqual(healthWarnings(state,420000),[]);
  state = observeHealth(state,[bad],450000);
  assert.equal(state.incidents.bad.notified,false);
  assert.equal(state.incidents.bad.since,450000);
});
test("backend outage preserves mailbox incidents and a stopped worker becomes visible", () => {
  const state = observeHealth(null,[{id:"account",ok:false,email:"a@example.org"}],100);
  const failed = observeHealth(state,null,360000);
  assert.deepEqual(healthWarnings(failed,720000).map(w=>w.id).sort(),["account","monitor"]);
  const recovered = observeHealth(failed,[],720001);
  assert.deepEqual(healthWarnings(recovered,720001),[]);
  assert.equal(healthWarnings(recovered,1080002)[0].id,"monitor");
});
