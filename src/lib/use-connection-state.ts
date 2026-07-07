"use client";

/**
 * React binding for the socket manager's connection state. Same
 * useSyncExternalStore pattern as the market store: the manager is external
 * mutable state, and this is React's contract for reading it tear-free.
 */
import { useSyncExternalStore } from "react";
import { getSocketManager, type ConnectionState } from "./engine/socket-manager";

// Module-level for stable identities; both only ever run in the browser
// (the server snapshot below is what SSR renders).
const subscribe = (listener: () => void) => getSocketManager().onStateChange(listener);
const getState = () => getSocketManager().getState();
const getServerState = (): ConnectionState => "idle";

export function useConnectionState(): ConnectionState {
  return useSyncExternalStore(subscribe, getState, getServerState);
}
