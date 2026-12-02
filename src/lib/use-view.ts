import { useSyncExternalStore } from "react";
import { viewStore, type ViewState } from "./view-store";

/**
 * Current view state for a component. The server snapshot is the same
 * initial state, so SSR and the first client render agree.
 */
export function useView(): ViewState {
  return useSyncExternalStore(viewStore.subscribe, viewStore.getSnapshot, viewStore.getSnapshot);
}
