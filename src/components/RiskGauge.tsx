import type { RiskLevel } from "@/lib/types";

// 半圓儀表：0–39 綠、40–69 黃、70–100 紅，指針指向分數；無法判斷時整條灰色、不畫指針。
const R = 80;
const CX = 100;
const CY = 96;

function polar(score: number) {
  const a = Math.PI * (1 - score / 100);
  return [CX + R * Math.cos(a), CY - R * Math.sin(a)] as const;
}

function arc(from: number, to: number) {
  const [x1, y1] = polar(from);
  const [x2, y2] = polar(to);
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

export function RiskGauge({ score, level, label }: { score: number; level: RiskLevel; label: string }) {
  const unknown = level === "unknown";
  const [nx, ny] = polar(Math.max(0, Math.min(100, score)));
  return (
    <svg viewBox="0 0 200 112" className="h-auto w-full max-w-[220px]" role="img" aria-label={label}>
      {unknown ? (
        <path d={arc(0, 100)} stroke="#cfd6dc" strokeWidth="16" fill="none" strokeLinecap="round" />
      ) : (
        <>
          <path d={arc(0, 39)} stroke="#3f9b6b" strokeWidth="16" fill="none" strokeLinecap="round" />
          <path d={arc(41, 69)} stroke="#e0a526" strokeWidth="16" fill="none" />
          <path d={arc(71, 100)} stroke="#d0473b" strokeWidth="16" fill="none" strokeLinecap="round" />
          <line x1={CX} y1={CY} x2={nx} y2={ny} stroke="#14212b" strokeWidth="4" strokeLinecap="round" />
          <circle cx={CX} cy={CY} r="7" fill="#14212b" />
        </>
      )}
    </svg>
  );
}
