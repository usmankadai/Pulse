"use client";

import { createGlobalStyle } from "styled-components";
import { colors, fonts } from "./theme";

export const GlobalStyle = createGlobalStyle`
  *,
  *::before,
  *::after {
    box-sizing: border-box;
  }

  html,
  body {
    margin: 0;
    padding: 0;
  }

  body {
    background: ${colors.background};
    color: ${colors.textPrimary};
    font-family: ${fonts.sans};
    -webkit-font-smoothing: antialiased;
  }
`;
