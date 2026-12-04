"use client";

/**
 * Connection diagnostics: what the app's one SocketManager is doing right
 * now, sampled once a second. It opens no socket of its own, so it shows
 * exactly the connection the dashboard uses; the stale and reconnecting
 * states on the dashboard link here.
 */

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import { ago, diagnose, ratePerSec, STATE_LABEL, type VerdictTone } from "@/lib/connectivity";
import { marketStore } from "@/lib/engine/market-store";
import { engineCounters } from "@/lib/engine/metrics";
import { getSocketManager, type SocketDiagnostics } from "@/lib/engine/socket-manager";
import { colors, fonts, tint } from "@/styles/theme";

interface Sample {
  readonly at: number;
  readonly diagnostics: SocketDiagnostics;
  readonly framesPerSec: number;
  readonly updatesPerSec: number;
  readonly symbols: number;
}

const SAMPLE_MS = 1_000;

const TONE_COLOR: Record<VerdictTone, string> = {
  ok: colors.ok,
  warn: colors.warn,
  down: colors.danger,
  neutral: colors.textSecondary,
};

const Main = styled.main`
  box-sizing: border-box;
  max-width: 760px;
  margin: 0 auto;
  padding: 24px 16px 48px;
  display: flex;
  flex-direction: column;
  gap: 20px;
  font-family: ${fonts.mono};
`;

const Top = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
`;

const Title = styled.h1`
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.2em;
`;

const Back = styled(Link)`
  font-size: 12px;
  color: ${colors.textSecondary};
  text-decoration: none;

  &:hover {
    color: ${colors.textPrimary};
  }
`;

const VerdictBox = styled.section<{ $tone: VerdictTone }>`
  padding: 16px;
  border: 1px solid ${(p) => tint(TONE_COLOR[p.$tone], 45)};
  border-radius: 6px;
  background: ${(p) => tint(TONE_COLOR[p.$tone], 8)};
`;

const Headline = styled.h2<{ $tone: VerdictTone }>`
  margin: 0 0 6px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  font-weight: 600;
  color: ${(p) => TONE_COLOR[p.$tone]};

  &::before {
    content: "";
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: currentColor;
  }
`;

const Detail = styled.p`
  margin: 0;
  font-family: ${fonts.sans};
  font-size: 13px;
  line-height: 1.55;
  color: ${colors.textSecondary};
`;

const SectionTitle = styled.h3`
  margin: 0 0 8px;
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.12em;
  color: ${colors.textSecondary};
`;

const Facts = styled.dl`
  margin: 0;
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 6px 24px;
  font-size: 13px;

  dt {
    color: ${colors.textSecondary};
  }

  dd {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
    font-variant-numeric: tabular-nums;
  }
`;

const List = styled.ul`
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
`;

const Time = styled.span`
  color: ${colors.textSecondary};
  margin-right: 12px;
  font-variant-numeric: tabular-nums;
`;

const Empty = styled.p`
  margin: 0;
  font-size: 13px;
  color: ${colors.textSecondary};
`;

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour12: false });
const perSec = (n: number) => `${Math.round(n).toLocaleString()}/sec`;

/** One reading of the manager and counters; rates come from the previous reading. */
function takeSample(previous: { at: number; frames: number; updates: number } | null): Sample {
  const at = Date.now();
  const elapsed = previous === null ? 0 : at - previous.at;
  return {
    at,
    diagnostics: getSocketManager().getDiagnostics(),
    framesPerSec: previous === null ? 0 : ratePerSec(previous.frames, engineCounters.framesReceived, elapsed),
    updatesPerSec: previous === null ? 0 : ratePerSec(previous.updates, engineCounters.updatesReceived, elapsed),
    symbols: marketStore.symbolCount,
  };
}

export default function ConnectivityPage() {
  const [sample, setSample] = useState<Sample | null>(null);
  const last = useRef<{ at: number; frames: number; updates: number } | null>(null);

  useEffect(() => {
    // Opened directly, nothing else has started the feed; idempotent when
    // arriving from the dashboard, whose subscription is still running.
    marketStore.start();
    const read = () => {
      const next = takeSample(last.current);
      last.current = { at: next.at, frames: engineCounters.framesReceived, updates: engineCounters.updatesReceived };
      setSample(next);
    };
    read();
    const timer = setInterval(read, SAMPLE_MS);
    return () => clearInterval(timer);
  }, []);

  if (sample === null) {
    return (
      <Main>
        <Title>PULSE / CONNECTION</Title>
      </Main>
    );
  }

  const d = sample.diagnostics;
  const verdict = diagnose(d, sample.at);
  const events = [...d.transitions].reverse();

  return (
    <Main>
      <Top>
        <Title>PULSE / CONNECTION</Title>
        <Back href="/">← Back to dashboard</Back>
      </Top>

      <VerdictBox $tone={verdict.tone} aria-live="polite">
        <Headline $tone={verdict.tone}>{verdict.headline}</Headline>
        <Detail>{verdict.detail}</Detail>
      </VerdictBox>

      <section>
        <SectionTitle>CONNECTION</SectionTitle>
        <Facts>
          <dt>state</dt>
          <dd>{STATE_LABEL[d.state]}</dd>
          <dt>endpoint</dt>
          <dd>{d.url}</dd>
          <dt>connected for</dt>
          <dd>{d.connectedAt === null ? "not connected" : ago(d.connectedAt, sample.at).replace(" ago", "")}</dd>
          <dt>last data</dt>
          <dd>{ago(d.lastMessageAt, sample.at)}</dd>
          <dt>failed attempts</dt>
          <dd>{d.reconnectAttempts}</dd>
          <dt>stale after</dt>
          <dd>{d.staleAfterMs / 1000}s of silence</dd>
        </Facts>
      </section>

      <section>
        <SectionTitle>THROUGHPUT</SectionTitle>
        <Facts>
          <dt>updates</dt>
          <dd>{perSec(sample.updatesPerSec)}</dd>
          <dt>frames</dt>
          <dd>{perSec(sample.framesPerSec)}</dd>
          <dt>symbols tracked</dt>
          <dd>{sample.symbols.toLocaleString()}</dd>
        </Facts>
      </section>

      <section>
        <SectionTitle>SUBSCRIBED STREAMS ({d.streams.length})</SectionTitle>
        {d.streams.length === 0 ? (
          <Empty>None.</Empty>
        ) : (
          <List>
            {d.streams.map((stream) => (
              <li key={stream}>{stream}</li>
            ))}
          </List>
        )}
      </section>

      <section>
        <SectionTitle>RECENT EVENTS</SectionTitle>
        {events.length === 0 ? (
          <Empty>No state changes yet.</Empty>
        ) : (
          <List>
            {events.map((event) => (
              <li key={`${event.at}-${event.state}`}>
                <Time>{clock(event.at)}</Time>
                {STATE_LABEL[event.state]}
              </li>
            ))}
          </List>
        )}
      </section>
    </Main>
  );
}
