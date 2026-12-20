import { chmod, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AGENT_TICKET_STATE_FILE,
  type AgentTicketSnapshot,
  AgentTicketStore,
  parseAgentTicketState,
} from "./agent-ticket-store";

function opaque(label: string): string {
  return `${label}-${"x".repeat(40)}`;
}

describe("agent ticket store", () => {
  it("normalizes malformed, duplicate and revoked entries", () => {
    const bound = opaque("bound");
    const duplicate = opaque("duplicate");
    const partial = opaque("partial");
    const unbound = opaque("unbound");
    const forbidden = opaque("forbidden");
    const raw = JSON.stringify({
      version: 1,
      ticketSeq: 1,
      tickets: [
        { ticket: bound, agentId: "agent-a", workspaceId: "workspace-a", seq: 1, issuedAt: 10 },
        {
          ticket: bound,
          agentId: "agent-a",
          workspaceId: "workspace-a",
          seq: 2,
          issuedAt: 11,
        },
        { ticket: duplicate, agentId: "agent-b", workspaceId: null, seq: 3, issuedAt: 12 },
        { ticket: partial, agentId: null, workspaceId: "workspace-a", seq: 4, issuedAt: 13 },
        { ticket: unbound, agentId: null, workspaceId: null, seq: 5, issuedAt: 14 },
        { ticket: "short", agentId: null, workspaceId: null, seq: 6, issuedAt: 15 },
        {
          ticket: forbidden,
          agentId: "agent-c",
          workspaceId: "workspace-a",
          seq: 7,
          issuedAt: 16,
        },
      ],
      revokedAgents: [
        { agentId: "agent-c", ticketSeq: 7, at: 20 },
        { agentId: "agent-d", ticketSeq: 2, at: 30 },
        { agentId: "agent-d", ticketSeq: 5, at: 31 },
        { agentId: "agent-e", ticketSeq: -1, at: 32 },
      ],
    });

    const state = parseAgentTicketState(raw);

    expect(state.ticketSeq).toBe(7);
    expect(state.tickets).toEqual([
      { ticket: bound, agentId: "agent-a", workspaceId: "workspace-a", seq: 2, issuedAt: 11 },
      { ticket: unbound, agentId: null, workspaceId: null, seq: 5, issuedAt: 14 },
    ]);
    expect(state.revokedAgents).toEqual([
      { agentId: "agent-c", ticketSeq: 7, at: 20 },
      { agentId: "agent-d", ticketSeq: 5, at: 31 },
    ]);
  });

  it("treats corrupt documents as empty", () => {
    expect(parseAgentTicketState("{")).toEqual({
      ticketSeq: 0,
      tickets: [],
      revokedAgents: [],
    });
    expect(
      parseAgentTicketState(
        JSON.stringify({ version: 2, ticketSeq: 1, tickets: [], revokedAgents: [] }),
      ),
    ).toEqual({ ticketSeq: 0, tickets: [], revokedAgents: [] });
  });

  it("writes snapshots atomically in call order with private permissions", async () => {
    const root = await mkdtemp(join(tmpdir(), "super-browser-ticket-store-"));
    const path = join(root, AGENT_TICKET_STATE_FILE);
    const first: AgentTicketSnapshot = {
      ticketSeq: 2,
      tickets: [
        {
          ticket: opaque("one"),
          agentId: "agent-one",
          workspaceId: "workspace-one",
          seq: 2,
          issuedAt: 20,
        },
      ],
      revokedAgents: [],
    };
    const second: AgentTicketSnapshot = {
      ticketSeq: 3,
      tickets: [
        {
          ticket: opaque("two"),
          agentId: "agent-two",
          workspaceId: "workspace-two",
          seq: 3,
          issuedAt: 30,
        },
      ],
      revokedAgents: [{ agentId: "agent-old", ticketSeq: 1, at: 10 }],
    };
    try {
      const store = await AgentTicketStore.open(path);
      expect(store.restored).toEqual({ ticketSeq: 0, tickets: [], revokedAgents: [] });
      await Promise.all([store.write(first), store.write(second)]);
      await store.flush();
      expect((await AgentTicketStore.open(path)).restored).toEqual(second);
      if (process.platform !== "win32") {
        expect((await stat(path)).mode & 0o777).toBe(0o600);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("ignores a ticket file other users can read", async () => {
    const root = await mkdtemp(join(tmpdir(), "super-browser-ticket-private-"));
    const path = join(root, AGENT_TICKET_STATE_FILE);
    try {
      await writeFile(
        path,
        JSON.stringify({
          version: 1,
          ticketSeq: 1,
          tickets: [
            {
              ticket: opaque("shared"),
              agentId: "agent-one",
              workspaceId: "workspace-one",
              seq: 1,
              issuedAt: 10,
            },
          ],
          revokedAgents: [],
        }),
        { mode: 0o600 },
      );
      if (process.platform !== "win32") await chmod(path, 0o644);
      const expected =
        process.platform === "win32"
          ? {
              ticketSeq: 1,
              tickets: [
                {
                  ticket: opaque("shared"),
                  agentId: "agent-one",
                  workspaceId: "workspace-one",
                  seq: 1,
                  issuedAt: 10,
                },
              ],
              revokedAgents: [],
            }
          : { ticketSeq: 0, tickets: [], revokedAgents: [] };
      expect((await AgentTicketStore.open(path)).restored).toEqual(expected);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
