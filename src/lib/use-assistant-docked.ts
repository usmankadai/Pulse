import { useSyncExternalStore } from "react";
import { useSettings } from "./use-settings";
import { useView } from "./use-view";

/** Above this width the assistant is a docked column; below it, a full-screen sheet. */
const WIDE = "(min-width: 701px)";

function subscribeWide(listener: () => void): () => void {
  const media = window.matchMedia(WIDE);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

const getWide = () => window.matchMedia(WIDE).matches;
const getServerWide = () => true;

/** Whether Pulse Assistant is open as a docked column, so overlays and the HUD make room for it. */
export function useAssistantDocked(): boolean {
  const { assistantOpen } = useView();
  const { assistantEnabled } = useSettings();
  const wide = useSyncExternalStore(subscribeWide, getWide, getServerWide);
  return assistantOpen && assistantEnabled && wide;
}
