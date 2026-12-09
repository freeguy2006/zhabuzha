import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";
import { termsDoc } from "@/lib/i18n/legal.zh-TW";

export const metadata: Metadata = { title: termsDoc.title };

export default function Page() {
  return <LegalPage doc={termsDoc} />;
}
