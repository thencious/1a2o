import assert from "node:assert/strict";
import test from "node:test";
import { observeHealth, healthWarnings } from "../../apps/web/utils/attention/inbound-health.mjs";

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
