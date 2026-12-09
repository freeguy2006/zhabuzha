import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";
import { aboutDoc } from "@/lib/i18n/legal.zh-TW";

export const metadata: Metadata = { title: aboutDoc.title };

export default function Page() {
  return <LegalPage doc={aboutDoc} />;
}
