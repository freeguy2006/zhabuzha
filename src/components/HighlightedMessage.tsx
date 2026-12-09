import { segment } from "@/lib/report/highlight";

// 原訊息：可疑句用底色＋底線標示（不只靠顏色，色弱也看得出來）；低風險時改用中性色，避免誤以為有問題
const MARK = {
  alert: "bg-[#ffe1dc] text-[#7a1d13] decoration-[#d0473b]",
  neutral: "bg-brand-soft text-brand decoration-brand/60",
};

export function HighlightedMessage({
  message,
  quotes,
  tone = "alert",
}: {
  message: string;
  quotes: string[];
  tone?: keyof typeof MARK;
}) {
  return (
    <p className="whitespace-pre-wrap break-words rounded-xl border border-brand/10 bg-white p-4 leading-relaxed">
      {segment(message, quotes).map((s, i) =>
        s.marked ? (
          <mark key={i} className={`rounded px-0.5 underline decoration-2 underline-offset-4 ${MARK[tone]}`}>
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </p>
  );
}
