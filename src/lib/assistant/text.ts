/**
 * The only formatting the assistant's answers get: paragraphs and **bold**.
 * Parsed into plain segments so the panel renders text nodes, never HTML.
 */
export interface Segment {
  text: string;
  bold: boolean;
}

export function toParagraphs(text: string): Segment[][] {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "")
    .map(parseBold);
}

/** "a **b** c" → [a ][b, bold][ c]. An unclosed ** (mid-stream) stays literal until it closes. */
export function parseBold(paragraph: string): Segment[] {
  const segments: Segment[] = [];
  const pattern = /\*\*(.+?)\*\*/g;
  let last = 0;
  for (const match of paragraph.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > last) segments.push({ text: paragraph.slice(last, start), bold: false });
    segments.push({ text: match[1], bold: true });
    last = start + match[0].length;
  }
  if (last < paragraph.length) segments.push({ text: paragraph.slice(last), bold: false });
  return segments;
}
