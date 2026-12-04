"use client";

/**
 * Connection state surfaced in the top bar: a colored dot plus a one-word
 * label. Green means prices on screen are live; anything else means they
 * are not to be trusted, which the page underlines by greying the data.
 * When the feed is degraded the label links to /connectivity.
 */
import Link from "next/link";
import styled, { css } from "styled-components";
import type { ConnectionState } from "@/lib/engine/socket-manager";
import { colors, fonts } from "@/styles/theme";

const STATE_META: Record<ConnectionState, { color: string; label: string }> = {
  idle: { color: colors.textDim, label: "idle" },
  connecting: { color: colors.accent, label: "connecting…" },
  connected: { color: colors.ok, label: "live" },
  reconnecting: { color: colors.warn, label: "reconnecting…" },
  stale: { color: colors.danger, label: "stale" },
};

const look = css`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-family: ${fonts.mono};
  font-size: 12px;
  color: ${colors.textSecondary};
`;

const Wrap = styled.span`
  ${look}
`;

const WrapLink = styled(Link)`
  ${look}
  text-decoration: underline dotted;
  text-underline-offset: 3px;

  &:hover {
    color: ${colors.textPrimary};
  }
`;

const Dot = styled.span<{ $color: string }>`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: ${(p) => p.$color};
`;

export default function ConnectionStatus({ state }: { state: ConnectionState }) {
  const { color, label } = STATE_META[state];
  if (state === "stale" || state === "reconnecting") {
    return (
      <WrapLink href="/connectivity" title="Check the connection">
        <Dot $color={color} />
        {label}
      </WrapLink>
    );
  }
  return (
    <Wrap>
      <Dot $color={color} />
      {label}
    </Wrap>
  );
}
