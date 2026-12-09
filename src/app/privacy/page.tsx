import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";
import { privacyDoc } from "@/lib/i18n/legal.zh-TW";

export const metadata: Metadata = { title: privacyDoc.title };

export default function Page() {
  return <LegalPage doc={privacyDoc} />;
}
