# Sample automations

In **Tools → Automation**, choose a tab and open **Sample automations**. Search by topic, action, command or rank such as `#12`. **Use sample** opens an editable copy. Closing the editor leaves existing automations unchanged.

Each tab loads its own list of 100 examples. Array order is the editorial ranking within that tab. Prioritize frequent needs, time saved and costly mistakes an automation can help prevent. Put specialized workflows later. Ranks stay the same while the user searches or filters. Existing shortcuts and restore options live under **More**.

## Adding or changing a sample

1. Use the tab's typed array. Provide a clear outcome, a supported trigger, any filters or prompt, and the actions. Use `orTriggers` for alternative events that share the same prompt and actions. Each alternative carries its own filters, including any exclusions. Keep different outcomes, schedules and shortcuts separate. Use synthetic examples with no private data. Use `asArgument` for text the user would type after a command.
2. Let `copySample` create a fresh editor draft. A schedule uses the same linked timer setter and listener as a hand-built automation. Save-time review infers what a prompt does. Never store sample data, IDs, approvals or inferred answers on the template.
3. Match its name in [the fixtures](../../../__tests__/fixtures/rule-library). Include a nearby nonmatch in `except` for a condition or filter. For multiple branches, each `additional` case names its own `trigger`, `example` and `except`. Include an overlap case if both branches can match the same event. For a writing prompt, put required facts such as names, IDs or quantities in `includes`. A checklist count checks the generated Markdown with the Notes parser. The redaction check looks for exposed email addresses.
4. Check that the automation is useful on its own. Avoid silent sends, irreversible changes and real recipients. Verify it with existing automations and with a second copy of its own command.

## Running checks

From the repository root, run the editor checks and isolated integration scenarios.

```sh
pnpm --filter inbox-zero-ai test --run utils/automation/library/ utils/automation/contact-context.test.ts utils/automation/match-batch.test.ts automation/RuleLibrary.test.tsx automation/WorkflowEditor.test.tsx automation/WorkflowTest.test.tsx
pnpm --filter inbox-zero-ai test-integration __tests__/integration/rule-library.test.ts
```

The integration suite creates a temporary automation store. It exercises saving, review, manual and automatic dispatch, timer delivery, action values and the run journal. The AI transport, external accounts and destination services are isolated. This checks the automation mechanics without sending real messages or changing a workspace.

The separate model evaluation needs a local OpenAI-compatible chat completions server with JSON output. Supply its loopback port and model name, plus `RULES_TEST_SESSION` in the environment if it requires authentication. The port below is illustrative.

```powershell
$env:RULE_LIBRARY_EVAL_PORT = "8080"
$env:RULE_LIBRARY_EVAL_MODEL = "1a2o-eval"
pnpm --filter inbox-zero-ai test-ai __tests__/ai-regression/rule-library.test.ts --maxWorkers=1 --maxConcurrency=4
```

With no port configured, the model suite skips. It uses only synthetic inputs. It checks prompt interpretation, positive and negative examples alone and in both batch orders, and key facts reaching the output. The default-category checks also test nine mail labels and four message labels together, with the same inputs in both orders and as individual deliveries. A passing result requires the intended labels on each item and no extras. Inspect the meaning and tone of generated replies as well. Model output can vary across providers and runs.
