import { segment } from "@/lib/report/highlight";

// 原訊息：可疑句用底色＋底線標示（不只靠顏色，色弱也看得出來）
export function HighlightedMessage({ message, quotes }: { message: string; quotes: string[] }) {
  return (
    <p className="whitespace-pre-wrap break-words rounded-xl border border-brand/10 bg-white p-4 leading-relaxed">
      {segment(message, quotes).map((s, i) =>
        s.marked ? (
          <mark key={i} className="rounded bg-[#ffe1dc] px-0.5 text-[#7a1d13] underline decoration-[#d0473b] decoration-2 underline-offset-4">
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </p>
  );
}
