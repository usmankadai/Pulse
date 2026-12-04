/**
 * The Pulse Assistant conversation as saved in the tab's sessionStorage, so a
 * reload brings it back and closing the tab ends it. Only what is needed to
 * continue is kept: the API history and the rendered items. Anything read
 * back is checked first; a corrupt or foreign value means a fresh chat.
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { ChatItem } from "./assistant-store";

export const CHAT_STORAGE_KEY = "pulse.assistant.chat.v1";

export interface SavedChat {
  readonly v: 1;
  readonly history: Anthropic.Beta.BetaMessageParam[];
  readonly items: ChatItem[];
}

const ITEM_KINDS = new Set(["question", "answer", "tools", "consent", "notice", "undo", "stats"]);

function isItem(value: unknown): value is ChatItem {
  if (typeof value !== "object" || value === null) return false;
  const item = value as { kind?: unknown; id?: unknown; text?: unknown; calls?: unknown }; // narrowed above
  if (typeof item.id !== "string" || typeof item.kind !== "string" || !ITEM_KINDS.has(item.kind)) return false;
  if ((item.kind === "question" || item.kind === "answer" || item.kind === "notice") && typeof item.text !== "string") {
    return false;
  }
  if (item.kind === "tools" && !Array.isArray(item.calls)) return false;
  return true;
}

function isMessage(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const message = value as { role?: unknown; content?: unknown }; // narrowed above
  return (message.role === "user" || message.role === "assistant") && Array.isArray(message.content);
}

/**
 * Parse a saved chat, or null if it isn't one we wrote. Undo offers come back
 * expired (the dashboard has moved on since) and consent cards that were
 * still waiting come back declined, since nothing is waiting for them now.
 */
export function readSavedChat(raw: string | null): SavedChat | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const saved = value as { v?: unknown; history?: unknown; items?: unknown }; // narrowed above
  if (saved.v !== 1 || !Array.isArray(saved.history) || !Array.isArray(saved.items)) return null;
  if (!saved.history.every(isMessage) || !saved.items.every(isItem)) return null;
  const items: ChatItem[] = saved.items.map((item: ChatItem) => {
    if (item.kind === "undo" && item.status === "available") return { ...item, status: "expired" };
    if (item.kind === "consent" && item.status === "pending") return { ...item, status: "declined" };
    return item;
  });
  // Cast justified: every message was checked for role and a content array; the
  // server re-checks the whole conversation before anything reaches the API.
  return { v: 1, history: saved.history as Anthropic.Beta.BetaMessageParam[], items };
}

/** The largest numeric suffix among item ids ("item-12" → 12), so new ids never collide. */
export function highestItemNumber(items: readonly ChatItem[]): number {
  return items.reduce((max, item) => {
    const n = Number(/^item-(\d+)$/.exec(item.id)?.[1] ?? 0);
    return Number.isFinite(n) && n > max ? n : max;
  }, 0);
}
