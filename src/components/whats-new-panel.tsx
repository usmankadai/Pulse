"use client";

/**
 * What's new in Pulse v2: what changed since the original dashboard, what
 * deliberately didn't, and a way back to v1. Opened from the v2 badge next to
 * the brand; opening it marks this version as seen, which clears the badge dot.
 */
import { useEffect } from "react";
import styled from "styled-components";
import OverlayFrame from "./overlay-frame";
import { settingsStore } from "@/lib/settings-store";
import { APP_VERSION, CHANGELOG_URL, V1_URL } from "@/lib/version";
import { colors, fonts } from "@/styles/theme";

const Panel = styled.section`
  width: min(560px, 94vw);
  height: 100%;
  display: flex;
  flex-direction: column;
  background: ${colors.background};
  border-left: 1px solid ${colors.border};
  overscroll-behavior: contain;

  @media (max-width: 600px) {
    width: 100vw;
  }
`;

const Head = styled.header`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid ${colors.border};
  font-family: ${fonts.mono};
`;

const HeadTitle = styled.h2`
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.18em;
`;

const CloseButton = styled.button`
  all: unset;
  margin-left: auto;
  cursor: pointer;
  padding: 2px 8px;
  font-size: 13px;
  color: ${colors.textSecondary};

  &:hover {
    color: ${colors.textPrimary};
  }
`;

const Scroll = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 20px 16px 150px; /* bottom room: the HUD sits above overlays */
  display: flex;
  flex-direction: column;
  gap: 20px;
`;

const Release = styled.h3`
  margin: 0;
  font-family: ${fonts.mono};
  font-size: 22px;
  font-weight: 600;
  letter-spacing: 0.06em;
`;

const Lead = styled.p`
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 1.5;
  color: ${colors.textSecondary};
`;

const Items = styled.ul`
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

const Item = styled.li`
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding-left: 12px;
  border-left: 2px solid ${colors.accent};
`;

const ItemTitle = styled.strong`
  font-size: 14px;
`;

const ItemBody = styled.span`
  font-size: 13px;
  line-height: 1.5;
  color: ${colors.textSecondary};
`;

const Box = styled.div`
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  border: 1px solid ${colors.border};
  border-radius: 4px;
  background: ${colors.surface};
`;

const BoxTitle = styled.h4`
  margin: 0;
  font-family: ${fonts.mono};
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.12em;
  color: ${colors.textSecondary};
`;

const BoxText = styled.p`
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: ${colors.textSecondary};
`;

const Links = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
`;

const LinkButton = styled.a<{ $primary?: boolean }>`
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  padding: 0 14px;
  border-radius: 4px;
  font-size: 13px;
  text-decoration: none;
  border: 1px solid ${(p) => (p.$primary ? colors.accent : colors.border)};
  background: ${(p) => (p.$primary ? colors.accent : "transparent")};
  color: ${(p) => (p.$primary ? "#ffffff" : colors.textPrimary)};

  &:hover {
    border-color: ${colors.accent};
  }
`;

const CHANGES = [
  {
    title: "Pulse Assistant · Powered by Claude",
    body: "Ask about movers, order books, recent trades and candles. It answers from the live data on this page and shows exactly what it read. Open it with the ✦ Assistant button.",
  },
  {
    title: "It can change the dashboard",
    body: "Ask it to open a pair, switch to the full chart, sort or filter the grid, highlight rows or draw an SMA, EMA or VWAP line. Every change can be undone.",
  },
  {
    title: "Settings",
    body: "Theme, price direction colours, price flashes, default filters, time zone, the performance HUD and assistant access to your holdings.",
  },
  {
    title: "Light theme",
    body: "System, dark or light. The canvas charts and sparklines follow it too.",
  },
];

export default function WhatsNewPanel({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    if (settingsStore.getSnapshot().seenVersion < APP_VERSION) settingsStore.update({ seenVersion: APP_VERSION });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <OverlayFrame onClose={onClose}>
      <Panel aria-label="What's new in Pulse v2">
        <Head>
          <HeadTitle>WHAT&apos;S NEW</HeadTitle>
          <CloseButton onClick={onClose} aria-label="Close what's new">
            ✕ esc
          </CloseButton>
        </Head>
        <Scroll>
          <div>
            <Release>Pulse v{APP_VERSION}</Release>
            <Lead>The same live engine as v1, with an assistant that reads the market and can rearrange the dashboard for you.</Lead>
          </div>

          <Items>
            {CHANGES.map((change) => (
              <Item key={change.title}>
                <ItemTitle>{change.title}</ItemTitle>
                <ItemBody>{change.body}</ItemBody>
              </Item>
            ))}
          </Items>

          <Box>
            <BoxTitle>UNCHANGED FROM V1</BoxTitle>
            <BoxText>
              One WebSocket manager, rAF batching, ring buffers and canvas rendering. The HUD still shows about 2,000
              updates/sec turning into at most 60 renders/sec.
            </BoxText>
          </Box>

          <Box>
            <BoxTitle>PULSE V1</BoxTitle>
            <BoxText>
              {V1_URL
                ? "The original dashboard is still online, exactly as it shipped, so you can compare the two."
                : "The original dashboard is tagged v1 in the repository, exactly as it shipped."}
            </BoxText>
            <Links>
              {V1_URL && (
                <LinkButton $primary href={V1_URL} target="_blank" rel="noopener noreferrer">
                  Open Pulse v1 ↗
                </LinkButton>
              )}
              <LinkButton href={CHANGELOG_URL} target="_blank" rel="noopener noreferrer">
                Full changelog ↗
              </LinkButton>
            </Links>
          </Box>
        </Scroll>
      </Panel>
    </OverlayFrame>
  );
}
