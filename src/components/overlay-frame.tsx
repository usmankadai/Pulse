"use client";

/**
 * The dimmed backdrop and app-frame alignment shared by every slide-over
 * panel (pair detail, portfolio, settings). Fixed overlays position against
 * the window, so Align re-creates the app frame inside the backdrop and the
 * panel slides to the app's edge, not the monitor's. With Pulse Assistant
 * docked, the backdrop stops at the assistant's column so the assistant
 * stays usable (and visible) while a panel is open. On desktop it also starts
 * below the top bar (its height is published as --pulse-topbar-h), so the
 * top bar's buttons are never half covered and stay usable too.
 */
import styled from "styled-components";
import { useAssistantDocked } from "@/lib/use-assistant-docked";
import { assistantDockInset, layout } from "@/styles/theme";

const Backdrop = styled.div<{ $docked: boolean }>`
  position: fixed;
  top: var(--pulse-topbar-h, 0px);
  bottom: 0;
  left: 0;
  right: ${(p) => (p.$docked ? assistantDockInset : "0")};
  z-index: 500;
  background: rgba(0, 0, 0, 0.4);

  /* Phones: panels are full screen, so they cover the (wrapped) top bar whole. */
  @media (max-width: 700px) {
    top: 0;
  }
`;

/** `full` escapes the app frame on purpose: full chart means the whole window below the top bar (minus a docked assistant). */
const Align = styled.div<{ $docked: boolean; $full: boolean }>`
  height: 100%;
  width: 100%;
  max-width: ${(p) =>
    p.$full ? "none" : p.$docked ? `calc(${layout.maxAppWidth} - ${layout.assistantWidthPx}px)` : layout.maxAppWidth};
  /* Docked, the frame's right edge is the assistant's left edge. */
  margin-left: auto;
  margin-right: ${(p) => (p.$docked ? "0" : "auto")};
  display: flex;
  justify-content: flex-end;
`;

interface OverlayFrameProps {
  onClose: () => void;
  full?: boolean;
  children: React.ReactNode;
}

export default function OverlayFrame({ onClose, full = false, children }: OverlayFrameProps) {
  const docked = useAssistantDocked();
  // Close on clicks that land on the dimmed area itself, either outside the
  // frame (Backdrop) or inside it beside the panel (Align).
  const closeOnSelfClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) onClose();
  };
  return (
    <Backdrop $docked={docked} onClick={closeOnSelfClick}>
      <Align $docked={docked} $full={full} onClick={closeOnSelfClick}>
        {children}
      </Align>
    </Backdrop>
  );
}
