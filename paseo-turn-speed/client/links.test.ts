import assert from "node:assert/strict";
import test from "node:test";
import { parentAgentIdOf, PARENT_AGENT_ID_LABEL } from "./links";

test("parent comes from the paseo.parent-agent-id label", () => {
  assert.equal(parentAgentIdOf({ labels: { [PARENT_AGENT_ID_LABEL]: " p-1 " } }), "p-1");
});

test("empty, blank or absent labels mean no parent", () => {
  assert.equal(parentAgentIdOf({ labels: { [PARENT_AGENT_ID_LABEL]: "  " } }), null);
  assert.equal(parentAgentIdOf({ labels: { [PARENT_AGENT_ID_LABEL]: "" } }), null);
  assert.equal(parentAgentIdOf({}), null);
});
