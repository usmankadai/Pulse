"use client";

import { createGlobalStyle } from "styled-components";
import { colors, fonts, themeCss } from "./theme";

export const GlobalStyle = createGlobalStyle`
  ${themeCss()}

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
