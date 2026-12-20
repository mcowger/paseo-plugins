/**
 * Durable authority for agent browser tickets. A ticket and the agent/workspace it is
 * bound to outlive the supervisor process, so an open agent session keeps access across a
 * plugin reload or supervisor restart. Live viewer, tab and observation state is never
 * stored and starts empty. A missing, corrupt or non-private file means no stored tickets.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";

export const AGENT_TICKET_STATE_FILE = "agent-tickets.json";
const STATE_VERSION = 1;
const MAX_STATE_BYTES = 1024 * 1024;
const MAX_STORED_ENTRIES = 4096;

const opaqueTokenSchema = z
  .string()
  .min(32)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/u);
const idSchema = z.string().min(1).max(256);
const counterSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const timestampSchema = z.number().finite();

const storedTicketSchema = z.object({
  ticket: opaqueTokenSchema,
  agentId: idSchema.nullable(),
  workspaceId: idSchema.nullable(),
  seq: counterSchema.min(1),
  issuedAt: timestampSchema,
});
const storedRevokedSchema = z.object({
  agentId: idSchema,
  ticketSeq: counterSchema,
  at: timestampSchema,
});
const stateFileSchema = z.object({
  version: z.literal(STATE_VERSION),
  ticketSeq: counterSchema,
  tickets: z.array(z.unknown()),
  revokedAgents: z.array(z.unknown()),
});

export interface StoredAgentTicket {
  ticket: string;
  agentId: string | null;
  workspaceId: string | null;
  seq: number;
  issuedAt: number;
}

export interface StoredRevokedAgent {
  agentId: string;
  ticketSeq: number;
  at: number;
}

export interface AgentTicketSnapshot {
  ticketSeq: number;
  tickets: StoredAgentTicket[];
  revokedAgents: StoredRevokedAgent[];
}

function emptySnapshot(): AgentTicketSnapshot {
  return { ticketSeq: 0, tickets: [], revokedAgents: [] };
}

/** Validate and normalize a stored document; malformed entries and duplicates are dropped. */
export function parseAgentTicketState(raw: string): AgentTicketSnapshot {
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    return emptySnapshot();
  }
  const file = stateFileSchema.safeParse(decoded);
  if (!file.success) return emptySnapshot();

  let ticketSeq = file.data.ticketSeq;
  const revokedAgents = new Map<string, StoredRevokedAgent>();
  for (const value of file.data.revokedAgents.slice(0, MAX_STORED_ENTRIES)) {
    const parsed = storedRevokedSchema.safeParse(value);
    if (!parsed.success) continue;
    if (parsed.data.ticketSeq > ticketSeq) ticketSeq = parsed.data.ticketSeq;
    const previous = revokedAgents.get(parsed.data.agentId);
    revokedAgents.set(
      parsed.data.agentId,
      previous
        ? {
            agentId: parsed.data.agentId,
            ticketSeq: Math.max(previous.ticketSeq, parsed.data.ticketSeq),
            at: Math.max(previous.at, parsed.data.at),
          }
        : parsed.data,
    );
  }

  const tickets = new Map<string, StoredAgentTicket>();
  for (const value of file.data.tickets.slice(0, MAX_STORED_ENTRIES)) {
    const parsed = storedTicketSchema.safeParse(value);
    if (!parsed.success) continue;
    const ticket = parsed.data;
    // A ticket is either unbound or bound to both an agent and a workspace.
    if ((ticket.agentId === null) !== (ticket.workspaceId === null)) continue;
    if (ticket.seq > ticketSeq) ticketSeq = ticket.seq;
    if (ticket.agentId !== null) {
      const revoked = revokedAgents.get(ticket.agentId);
      if (revoked && ticket.seq <= revoked.ticketSeq) continue;
    }
    const previous = tickets.get(ticket.ticket);
    if (!previous || ticket.seq > previous.seq) tickets.set(ticket.ticket, ticket);
  }

  return {
    ticketSeq,
    tickets: [...tickets.values()].sort((left, right) => left.seq - right.seq),
    revokedAgents: [...revokedAgents.values()].sort((left, right) =>
      left.agentId.localeCompare(right.agentId),
    ),
  };
}

async function readPrivateState(path: string): Promise<string> {
  try {
    const metadata = await stat(path);
    if (!metadata.isFile() || metadata.size > MAX_STATE_BYTES) return "";
    if (process.platform !== "win32") {
      if ((metadata.mode & 0o077) !== 0) return "";
      if (typeof process.getuid === "function" && metadata.uid !== process.getuid()) return "";
    }
    return await readFile(path, "utf8");
  } catch {
    return "";
  }
}

export class AgentTicketStore {
  private queue: Promise<void> = Promise.resolve();

  private constructor(
    private readonly path: string,
    readonly restored: AgentTicketSnapshot,
  ) {}

  static async open(path: string): Promise<AgentTicketStore> {
    return new AgentTicketStore(path, parseAgentTicketState(await readPrivateState(path)));
  }

  /** One snapshot at a time, in call order; the last successful write is the file state. */
  write(state: AgentTicketSnapshot): Promise<void> {
    const document = `${JSON.stringify({ version: STATE_VERSION, ...state })}\n`;
    const write = this.queue.then(async () => {
      await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
      const temporary = `${this.path}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, document, { mode: 0o600 });
        await rename(temporary, this.path);
      } catch (error) {
        await rm(temporary, { force: true });
        throw error;
      }
    });
    this.queue = write.then(
      () => undefined,
      () => undefined,
    );
    return write;
  }

  /** Resolves once already-requested writes have settled, successfully or not. */
  flush(): Promise<void> {
    return this.queue;
  }
}
