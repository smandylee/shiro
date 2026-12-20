# shiro-actions (OpenClaw plugin)

Shiro's actions in the world pass through OpenClaw instead of being done directly by her code.
Shiro decides; OpenClaw's tool policy allows or blocks; only then is the action done, and every
decision is kept in a ledger.

```
Shiro (orchestrator)            OpenClaw gateway                    Shiro's executor
act("shiro_send_dm", …) ──▶ POST /tools/invoke ──▶ before_tool_call: policy.js
  issues a one-time ticket                          allow ─▶ tool.execute ──▶ POST 127.0.0.1/act
                                                    block ─▶ 403 (nothing runs)   ticket + secret checked,
                                                                                  then the action runs
```

- **Tools**: `shiro_calendar_create`, `shiro_calendar_delete`, `shiro_send_dm` (messages to people other than the owner).
- **Policy** (`policy.js`, pure): argument shape, hourly limits per action, and a stop switch: while the file
  `~/.openclaw/shiro-actions/STOP` exists, every action is blocked.
- **Ledger**: `~/.openclaw/shiro-actions/ledger.jsonl` — time, tool, decision, ticket and reason. Never content.
- **No model call**: the gateway runs the tool directly; OpenClaw's own agent is not involved.
- **Fail-closed**: once the boundary is on, an action that cannot get through OpenClaw does not happen.
- The executor runs only what Shiro asked for: a ticket is issued for exactly one action with exactly those
  arguments, used once, valid for two minutes (`orchestrator/src/openclaw/actions-core.ts`).

## Install

The gateway and Shiro must share `SHIRO_ACTION_SECRET` (16+ characters; both read the same env file).

```bash
openclaw plugins install --link /path/to/shiro-actions
openclaw plugins enable shiro-actions
# restart the gateway, then restart Shiro
```

Without `SHIRO_ACTION_SECRET`, Shiro does these actions directly, as before.

Test the policy: `node openclaw/shiro-actions/policy.test.js`
