"use client";

/**
 * Connection state surfaced in the top bar: a colored dot plus a one-word
 * label. Green means prices on screen are live; anything else means they
 * are not to be trusted, which the page underlines by greying the data.
 */
import styled from "styled-components";
import type { ConnectionState } from "@/lib/engine/socket-manager";
import { colors, fonts } from "@/styles/theme";

const STATE_META: Record<ConnectionState, { color: string; label: string }> = {
  idle: { color: colors.textDim, label: "idle" },
  connecting: { color: colors.accent, label: "connecting…" },
  connected: { color: colors.ok, label: "live" },
  reconnecting: { color: colors.warn, label: "reconnecting…" },
  stale: { color: colors.danger, label: "stale" },
};

const Wrap = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-family: ${fonts.mono};
  font-size: 12px;
  color: ${colors.textSecondary};
`;

const Dot = styled.span<{ $color: string }>`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: ${(p) => p.$color};
`;

export default function ConnectionStatus({ state }: { state: ConnectionState }) {
  const { color, label } = STATE_META[state];
  return (
    <Wrap>
      <Dot $color={color} />
      {label}
    </Wrap>
  );
}
