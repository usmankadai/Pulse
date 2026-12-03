import { useSyncExternalStore } from "react";

/**
 * How to write the assistant's keyboard shortcut on this device: "⌘K" on
 * Apple platforms, "Ctrl K" elsewhere (the handler accepts either). Null on
 * the server and in the first client render, so the HTML never disagrees with
 * hydration; the label appears once the browser is known.
 */
const isApple = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);

// The platform never changes during a visit, so there is nothing to subscribe to.
const subscribe = () => () => {};
const getLabel = () => (isApple() ? "⌘K" : "Ctrl K");
const getServerLabel = () => null;

export function useShortcutLabel(): string | null {
  return useSyncExternalStore(subscribe, getLabel, getServerLabel);
}
