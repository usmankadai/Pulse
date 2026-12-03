"use client";

/**
 * A one-time callout under the Assistant button for first-time visitors:
 * "New: ask about the market". It goes away for good once the assistant is
 * opened or the ✕ is pressed (settings.assistantHintDismissed). Desktop
 * only: on phones the top bar is already tight.
 */
import styled from "styled-components";
import { colors, fonts } from "@/styles/theme";

const Callout = styled.div`
  position: absolute;
  top: calc(100% + 10px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 6px 6px 12px;
  white-space: nowrap;
  font-family: ${fonts.sans};
  font-size: 12px;
  color: ${colors.textPrimary};
  background: ${colors.surface};
  border: 1px solid ${colors.accent};
  border-radius: 6px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);

  /* Pointer up to the button. */
  &::before {
    content: "";
    position: absolute;
    top: -6px;
    left: 50%;
    width: 10px;
    height: 10px;
    background: ${colors.surface};
    border-left: 1px solid ${colors.accent};
    border-top: 1px solid ${colors.accent};
    transform: translateX(-50%) rotate(45deg);
  }

  @media (max-width: 700px) {
    display: none;
  }
`;

const New = styled.strong`
  color: ${colors.accent};
  font-weight: 600;
`;

const Dismiss = styled.button`
  all: unset;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 4px;
  font-family: ${fonts.mono};
  color: ${colors.textSecondary};

  &:hover,
  &:focus-visible {
    color: ${colors.textPrimary};
    background: ${colors.border};
  }
`;

export default function AssistantHint({ onDismiss }: { onDismiss: () => void }) {
  return (
    <Callout role="note">
      <span>
        <New>New:</New> ask about the market
      </span>
      <Dismiss onClick={onDismiss} aria-label="Dismiss the Pulse Assistant hint">
        ✕
      </Dismiss>
    </Callout>
  );
}
