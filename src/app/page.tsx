"use client";

import styled from "styled-components";
import { colors, fonts } from "@/styles/theme";

const Main = styled.main`
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
`;

const Wordmark = styled.h1`
  margin: 0;
  font-family: ${fonts.mono};
  font-size: 56px;
  font-weight: 500;
  letter-spacing: 0.35em;
  /* Optically recenter: letter-spacing adds a trailing gap after the last glyph. */
  padding-left: 0.35em;
`;

const Tagline = styled.p`
  margin: 0;
  color: ${colors.textSecondary};
  font-size: 15px;
`;

const StatusLine = styled.p`
  margin: 24px 0 0;
  font-family: ${fonts.mono};
  font-size: 13px;
  color: ${colors.textDim};

  &::before {
    content: "●";
    margin-right: 8px;
    color: ${colors.down};
  }
`;

export default function Home() {
  return (
    <Main>
      <Wordmark>PULSE</Wordmark>
      <Tagline>Real-time crypto market dashboard</Tagline>
      <StatusLine>engine offline — phase 0 scaffold</StatusLine>
    </Main>
  );
}
