"use client";

/**
 * Thin strip at the top of Pulse v1, the original dashboard kept online as it
 * shipped: says which version this is and links to the current one. The only
 * change on the v1 branch.
 */
import styled from "styled-components";
import { colors, fonts } from "@/styles/theme";

const CURRENT_URL = process.env.NEXT_PUBLIC_PULSE_CURRENT_URL || "https://pulse.usmankadai.dev";

const Strip = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 4px 12px;
  padding: 6px 16px;
  font-family: ${fonts.mono};
  font-size: 12px;
  color: ${colors.textSecondary};
  background: ${colors.surface};
  border-bottom: 1px solid ${colors.border};
`;

const Link = styled.a`
  color: ${colors.accent};
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

export default function VersionStrip() {
  return (
    <Strip role="note">
      <span>You&apos;re viewing Pulse v1, the original version.</span>
      <Link href={CURRENT_URL}>Go to the current version →</Link>
    </Strip>
  );
}
