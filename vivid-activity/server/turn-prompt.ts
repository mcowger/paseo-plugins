import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { MAX_PROMPT_CHARS, type TurnPromptInput, type TurnPromptOutput } from "../shared/prompt-pin.js";

/**
 * 0.6.0-local.2 (codex-vivid 待核实 2): the whole read gives up after this long and answers unavailable (empty text; the
 * client does not keep it and asks again next time). Paseo refuses the RPC after 30 s but does not stop the handler.
 */
export const PROMPT_DEADLINE_MS = 10_000;

type Page = { entries?: unknown };
type Entry = { seqStart?: unknown; turnId?: unknown; item?: { type?: unknown; text?: unknown } };

const NONE: TurnPromptOutput = { status: "none", text: "", seq: null, turnId: null, truncated: false };
const UNAVAILABLE: TurnPromptOutput = { ...NONE, status: "unavailable" };

function asPrompt(entry: Entry | undefined): TurnPromptOutput | null {
  if (entry?.item?.type !== "user_message" || typeof entry.item.text !== "string" || typeof entry.seqStart !== "number") return null;
  const text = entry.item.text;
  return {
    status: "ok",
    text: text.length > MAX_PROMPT_CHARS ? text.slice(0, MAX_PROMPT_CHARS) : text,
    seq: entry.seqStart,
    turnId: typeof entry.turnId === "string" && entry.turnId.length <= 200 ? entry.turnId : null,
    truncated: text.length > MAX_PROMPT_CHARS,
  };
}
const entriesOf = (page: Page): Entry[] => (Array.isArray(page.entries) ? (page.entries as Entry[]) : []);

/**
 * The question the client pins (shared/prompt-pin.ts). Read inside the daemon like the fold index: only Agents a client is
 * showing ask for it, and showing an Agent already loads it.
 */
export async function handleTurnPrompt(
  input: TurnPromptInput,
  context: PluginHandlerContext,
  deadlineMs = PROMPT_DEADLINE_MS,
): Promise<TurnPromptOutput> {
  let late = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<TurnPromptOutput>((resolve) => {
    timer = setTimeout(() => {
      late = true;
      resolve(UNAVAILABLE);
    }, deadlineMs);
  });
  try {
    return await Promise.race([readPrompt(input, context, () => late), expired]);
  } finally {
    clearTimeout(timer);
  }
}

/** The read itself; `late()` turns true once the deadline passed, and no further read is made then. */
async function readPrompt(input: TurnPromptInput, context: PluginHandlerContext, late: () => boolean): Promise<TurnPromptOutput> {
  const timeline = context.paseo.agents.ref(input.agentId).timeline;
  // The entry just before seq + 1 is the one at seq.
  const promptAt = async (epoch: string, seq: number) => {
    const page = (await timeline.refetch({ direction: "before", cursor: { epoch, seq: seq + 1 }, limit: 1, projection: "projected" })) as Page;
    return asPrompt(entriesOf(page).find((entry) => entry.seqStart === seq));
  };
  try {
    // A history that changed since the client learned the position falls back to the newest prompt.
    const known = input.at && (await promptAt(input.at.epoch, input.at.seq));
    if (known) return known;
    if (late()) return UNAVAILABLE;
    const { epoch, prompts } = await timeline.listPrompts();
    const newest = prompts.at(-1);
    if (!newest) return NONE;
    if (late()) return UNAVAILABLE;
    // The listing only previews the text.
    return (await promptAt(epoch, newest.seq)) ?? UNAVAILABLE;
  } catch {
    return UNAVAILABLE;
  }
}
