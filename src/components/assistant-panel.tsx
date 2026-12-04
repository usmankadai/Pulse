"use client";

/**
 * Pulse Assistant: a column docked to the right of the market data. Renders
 * the conversation from assistantStore and sends questions to it; the agent
 * loop and tools live in lib/assistant, so this component is presentation
 * plus the composer.
 */
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import styled, { keyframes } from "styled-components";
import SparkleIcon from "./sparkle-icon";
import { assistantStore, useAssistant } from "@/lib/assistant/assistant";
import type { ChatItem } from "@/lib/assistant/assistant-store";
import { toParagraphs } from "@/lib/assistant/text";
import { useConnectionState } from "@/lib/use-connection-state";
import { colors, fonts, layout, tint } from "@/styles/theme";

const Panel = styled.aside`
  flex: 0 0 ${layout.assistantWidthPx}px;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-left: 1px solid ${colors.border};
  background: ${colors.surface};

  /* Phones: a bottom sheet over the grid instead of a column, leaving the
     top of the grid visible so the user sees what the assistant changes. */
  @media (max-width: 700px) {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 600;
    height: min(78dvh, 640px);
    border-left: 0;
    border-top: 1px solid ${colors.border};
    border-radius: 12px 12px 0 0;
    box-shadow: 0 -12px 32px rgba(0, 0, 0, 0.35);
  }
`;

/** The sheet's drag-handle look on phones; purely visual (close with ✕). */
const Handle = styled.div`
  display: none;

  @media (max-width: 700px) {
    display: block;
    align-self: center;
    width: 36px;
    height: 4px;
    margin-top: 8px;
    border-radius: 2px;
    background: ${colors.border};
  }
`;

const Head = styled.header`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  border-bottom: 1px solid ${colors.border};
`;

const Title = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  margin-right: auto;

  & > svg {
    color: ${colors.accent};
    flex: 0 0 auto;
  }
`;

const TitleText = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

const Name = styled.h2`
  margin: 0;
  font-family: ${fonts.mono};
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.2em;
`;

const PoweredBy = styled.span`
  font-size: 11px;
  color: ${colors.textSecondary};
`;

const HeadButton = styled.button`
  font-family: ${fonts.mono};
  font-size: 11px;
  min-height: 28px;

  @media (max-width: 700px) {
    min-height: 40px; /* touch target */
    min-width: 40px;
  }

  padding: 0 10px;
  border-radius: 4px;
  border: 1px solid ${colors.border};
  background: transparent;
  color: ${colors.textSecondary};
  cursor: pointer;

  &:hover {
    color: ${colors.textPrimary};
    border-color: ${colors.accent};
  }
`;

const Scroll = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

const Intro = styled.p`
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: ${colors.textSecondary};
`;

const Suggestions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

const Suggestion = styled.button`
  font-family: ${fonts.sans};
  font-size: 12px;
  text-align: left;
  min-height: 32px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid ${colors.border};
  background: transparent;
  color: ${colors.textPrimary};
  cursor: pointer;

  &:hover {
    border-color: ${colors.accent};
  }
`;

const Question = styled.div`
  align-self: flex-end;
  max-width: 85%;
  padding: 9px 12px;
  border-radius: 8px 8px 2px 8px;
  background: ${colors.background};
  border: 1px solid ${colors.border};
  font-size: 13px;
  line-height: 1.45;
  white-space: pre-wrap;
`;

const Answer = styled.div`
  font-size: 13px;
  line-height: 1.55;

  p {
    margin: 0 0 8px;
  }

  p:last-child {
    margin-bottom: 0;
  }
`;

const Chips = styled.ul`
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

/** Read chips are neutral; action chips (the assistant changed the dashboard) are accent blue. */
const Chip = styled.li<{ $status: "running" | "done" | "error"; $action: boolean }>`
  font-family: ${fonts.mono};
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 4px;
  border: 1px solid
    ${(p) => (p.$status === "error" ? tint(colors.danger, 50) : p.$action ? tint(colors.accent, 55) : colors.border)};
  background: ${(p) => (p.$action && p.$status !== "error" ? tint(colors.accent, 10) : "transparent")};
  color: ${(p) => (p.$status === "error" ? colors.danger : colors.textPrimary)};
`;

const UndoRow = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: ${colors.textSecondary};
`;

const ChipTime = styled.span`
  color: ${colors.textSecondary};
  margin-left: 6px;
`;

const Card = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border: 1px solid ${colors.border};
  border-radius: 4px;
  background: ${colors.background};
  font-size: 13px;
`;

const CardText = styled.p`
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: ${colors.textSecondary};
`;

const Buttons = styled.div`
  display: flex;
  gap: 8px;
`;

const Button = styled.button<{ $primary?: boolean }>`
  font-size: 13px;
  min-height: 36px;
  padding: 0 14px;
  border-radius: 4px;
  border: 1px solid ${(p) => (p.$primary ? colors.accent : colors.border)};
  background: ${(p) => (p.$primary ? colors.accent : "transparent")};
  color: ${(p) => (p.$primary ? "#ffffff" : colors.textPrimary)};
  cursor: pointer;

  &:disabled {
    cursor: default;
    opacity: 0.5;
  }
`;

const Notice = styled.p<{ $tone: "error" | "info" }>`
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: ${(p) => (p.$tone === "error" ? colors.danger : colors.textSecondary)};
`;

const Stats = styled.p`
  margin: -6px 0 0;
  font-family: ${fonts.mono};
  font-size: 10px;
  color: ${colors.textDim};
`;

const pulse = keyframes`
  from { opacity: 0.35; }
  to { opacity: 1; }
`;

const Working = styled.p`
  margin: 0;
  font-family: ${fonts.mono};
  font-size: 11px;
  color: ${colors.textSecondary};
  animation: ${pulse} 0.9s ease-in-out infinite alternate;

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
`;

const Composer = styled.form`
  padding: 12px 16px 14px;
  border-top: 1px solid ${colors.border};
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

/**
 * The input box: textarea and send button inside one bordered box, as in
 * chat apps. Equal padding on all four sides; the textarea's own line box
 * (20px text + 6px above and below) is exactly the button's 32px, so a
 * single line and the placeholder sit vertically centred against it.
 */
const InputBox = styled.div`
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 8px;
  border: 1px solid ${colors.border};
  border-radius: 10px;
  background: ${colors.background};

  &:focus-within {
    border-color: ${colors.accent};
  }
`;

const Input = styled.textarea`
  flex: 1;
  box-sizing: border-box;
  min-width: 0;
  height: 32px;
  max-height: 160px;
  resize: none;
  overflow-y: auto;
  margin: 0;
  padding: 6px 4px;
  border: 0;
  background: transparent;
  font-family: ${fonts.sans};
  font-size: 14px;
  line-height: 20px;
  color: ${colors.textPrimary};

  &:focus {
    outline: none;
  }

  &::placeholder {
    color: ${colors.textSecondary};
  }

  &:disabled {
    color: ${colors.textDim};
  }

  /* 16px stops iOS Safari zooming the page when the box is focused. */
  @media (max-width: 700px) {
    font-size: 16px;
    line-height: 22px;
    padding: 5px 4px;
  }
`;

/** Icon-only, inside the box: an up arrow to send, a square to stop (the chat-app convention). */
const SendButton = styled(Button)`
  flex: 0 0 auto;
  width: 32px;
  height: 32px;
  min-height: 0;
  border-radius: 8px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;

  svg {
    display: block;
  }
`;

const SendIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.25"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 19V5M5 12l7-7 7 7" />
  </svg>
);

const StopIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
    <rect x="4" y="4" width="16" height="16" rx="2" fill="currentColor" />
  </svg>
);

const Footer = styled.div`
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: ${colors.textSecondary};
`;

const StaleNote = styled.p`
  margin: 0;
  font-family: ${fonts.mono};
  font-size: 11px;
  color: ${colors.danger};

  a {
    color: inherit;
    text-underline-offset: 2px;
  }
`;

const SUGGESTIONS = [
  "What's moving in the top 50 right now?",
  "Why does the BTC book look thin?",
  "Show SOL on the full chart with a 20-period VWAP",
  "Highlight the 5 biggest losers in the top 50",
];

function compact(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

function Item({ item }: { item: ChatItem }) {
  switch (item.kind) {
    case "question":
      return <Question>{item.text}</Question>;
    case "answer":
      return (
        <Answer>
          {toParagraphs(item.text).map((segments, i) => (
            <p key={i}>
              {segments.map((s, j) => (s.bold ? <strong key={j}>{s.text}</strong> : <span key={j}>{s.text}</span>))}
            </p>
          ))}
        </Answer>
      );
    case "tools":
      return (
        <Chips aria-label="Tools used">
          {item.calls.map((call) => (
            <Chip
              key={call.id}
              $status={call.status}
              $action={call.action}
              title={call.action ? "Changed your dashboard" : "Read market data"}
            >
              {call.label}
              <ChipTime>{call.ms === null ? "…" : `${Math.round(call.ms)} ms`}</ChipTime>
            </Chip>
          ))}
        </Chips>
      );
    case "consent":
      return (
        <Card role="group" aria-label="Share holdings">
          <strong>Share your holdings with Pulse Assistant?</strong>
          <CardText>
            Your holdings are stored only in this browser. If you allow it, Pulse Assistant can read your
            quantities and average costs for this chat, and they are sent to Claude to answer you.
          </CardText>
          {item.status === "pending" ? (
            <Buttons>
              <Button $primary onClick={() => assistantStore.answerConsent(true)}>
                Allow for this chat
              </Button>
              <Button onClick={() => assistantStore.answerConsent(false)}>Not now</Button>
            </Buttons>
          ) : (
            <CardText>{item.status === "allowed" ? "Allowed for this chat." : "Not shared."}</CardText>
          )}
        </Card>
      );
    case "notice":
      return <Notice $tone={item.tone}>{item.text}</Notice>;
    case "undo":
      if (item.status === "expired") return null;
      return (
        <UndoRow>
          {item.status === "available" ? (
            <>
              <Button onClick={() => assistantStore.undo(item.id)}>Undo changes</Button>
              <span>Puts the dashboard back as it was before this answer.</span>
            </>
          ) : (
            <span>Changes undone.</span>
          )}
        </UndoRow>
      );
    case "stats": {
      const cached = item.inputTokens > 0 ? Math.round((item.cacheReadTokens / item.inputTokens) * 100) : 0;
      return (
        <Stats>
          {item.firstTokenMs !== null && `first token ${item.firstTokenMs} ms · `}
          {compact(item.inputTokens)} in ({cached}% cached) · {compact(item.outputTokens)} out · {item.toolCalls}{" "}
          {item.toolCalls === 1 ? "tool call" : "tool calls"}
        </Stats>
      );
    }
  }
}

export default function AssistantPanel({ onClose }: { onClose: () => void }) {
  const { items, working, questionsLeft } = useAssistant();
  const live = useConnectionState() === "connected";
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Grow with the text up to max-height, then scroll; shrink back when cleared.
  // Set on the element directly: the height depends on the rendered text, so it
  // can only be measured after layout.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);

  // Follow the conversation as it grows, unless the reader has scrolled up.
  // "Following" is decided when the reader scrolls, not after new content
  // lands: by then a long answer has already pushed the bottom away.
  const following = useRef(true);
  // `items` is a new array on every change, including each frame's text flush.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && following.current) el.scrollTop = el.scrollHeight;
  }, [items]);
  const onScroll = () => {
    const el = scrollRef.current;
    if (el) following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };

  const send = (text: string) => {
    if (!live || working || text.trim() === "") return;
    setDraft("");
    following.current = true;
    void assistantStore.ask(text);
  };

  const lastItem = items.at(-1);
  const showWorking = working && !(lastItem?.kind === "answer" && lastItem.text !== "");

  return (
    <Panel aria-label="Pulse Assistant">
      <Handle aria-hidden />
      <Head>
        <Title>
          <SparkleIcon size={18} />
          <TitleText>
            <Name>PULSE ASSISTANT</Name>
            <PoweredBy>Powered by Claude</PoweredBy>
          </TitleText>
        </Title>
        <HeadButton onClick={assistantStore.newChat} disabled={items.length === 0}>
          New chat
        </HeadButton>
        <HeadButton onClick={onClose} aria-label="Close Pulse Assistant">
          ✕
        </HeadButton>
      </Head>

      <Scroll ref={scrollRef} onScroll={onScroll} aria-live="polite">
        {items.length === 0 && (
          <>
            <Intro>
              Ask about live prices, movers, order books, recent trades or candles, or ask it to open a pair,
              change the grid or draw an indicator. Answers use only the data Pulse is streaming right now.
            </Intro>
            <Suggestions>
              {SUGGESTIONS.map((s) => (
                <Suggestion key={s} onClick={() => send(s)} disabled={!live}>
                  {s}
                </Suggestion>
              ))}
            </Suggestions>
          </>
        )}
        {items.map((item) => (
          <Item key={item.id} item={item} />
        ))}
        {showWorking && <Working>reading the market…</Working>}
      </Scroll>

      <Composer
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        {!live && (
          <StaleNote>
            Prices aren&apos;t live, so the assistant is paused until the feed reconnects.{" "}
            <Link href="/connectivity">Check connection</Link>
          </StaleNote>
        )}
        <InputBox>
          <Input
            ref={inputRef}
            value={draft}
            rows={1}
            maxLength={2000}
            disabled={!live}
            placeholder={live ? "Ask about the market" : "Paused until prices are live"}
            aria-label="Ask Pulse Assistant"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(draft);
              }
            }}
          />
          {working ? (
            <SendButton type="button" onClick={assistantStore.stop} aria-label="Stop" title="Stop">
              <StopIcon />
            </SendButton>
          ) : (
            <SendButton
              type="submit"
              $primary
              disabled={!live || draft.trim() === ""}
              aria-label="Send"
              title="Send (Enter)"
            >
              <SendIcon />
            </SendButton>
          )}
        </InputBox>
        <Footer>
          <span>{questionsLeft === null ? "" : `${questionsLeft} questions left today`}</span>
          <span>Not financial advice</span>
        </Footer>
      </Composer>
    </Panel>
  );
}
