/**
 * The app's one Pulse Assistant conversation, wired to the real transport
 * and the live tool executor, plus its React hook.
 */
import { useSyncExternalStore } from "react";
import { AssistantStore, type AssistantState } from "./assistant-store";
import { viewStore } from "../view-store";
import { ACTION_TOOLS } from "./tool-definitions";
import { executeTool } from "./tool-executor";
import { parseToolCall } from "./tool-input";
import { requestTurn } from "./transport";

export const assistantStore = new AssistantStore({
  requestTurn,
  runTool: async (name, input, context) => {
    const parsed = parseToolCall(name, input);
    if (!parsed.ok) return { content: JSON.stringify({ error: "invalid_input", detail: parsed.error }), isError: true };
    return executeTool(parsed.call, context);
  },
  isAction: (name) => ACTION_TOOLS.has(name),
  storage: () => (typeof window === "undefined" ? null : window.sessionStorage),
  captureUndo: () => {
    const before = viewStore.getSnapshot();
    return () => viewStore.dispatch({ type: "restore", state: before });
  },
});

export function useAssistant(): AssistantState {
  return useSyncExternalStore(
    assistantStore.subscribe,
    assistantStore.getSnapshot,
    assistantStore.getSnapshot,
  );
}

