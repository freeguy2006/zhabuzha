// 把可疑句在原文中的位置切成片段，重疊或相鄰的區間會合併，避免標色互相蓋掉。
export interface Segment {
  text: string;
  marked: boolean;
}

export function findRanges(message: string, quotes: string[]): [number, number][] {
  const ranges: [number, number][] = [];
  for (const q of quotes) {
    const quote = q.trim();
    if (quote.length < 2) continue;
    let from = 0;
    for (;;) {
      const at = message.indexOf(quote, from);
      if (at < 0) break;
      ranges.push([at, at + quote.length]);
      from = at + quote.length;
    }
  }
  return mergeRanges(ranges);
}

export function mergeRanges(ranges: [number, number][]): [number, number][] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: [number, number][] = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

export function segment(message: string, quotes: string[]): Segment[] {
  const out: Segment[] = [];
  let pos = 0;
  for (const [s, e] of findRanges(message, quotes)) {
    if (s > pos) out.push({ text: message.slice(pos, s), marked: false });
    out.push({ text: message.slice(s, e), marked: true });
    pos = e;
  }
  if (pos < message.length) out.push({ text: message.slice(pos), marked: false });
  return out;
}
