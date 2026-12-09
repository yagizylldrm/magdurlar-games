import { LegalDocumentPage } from "./legal.tsx";

/**
 * Public: also for people who cannot sign in. The Turkish "Veri talepleri" document: the original contact
 * details plus how a request is handled. English: /en/legal/requests.
 */
export function DataRequestsPage() {
  return <LegalDocumentPage locale="tr" doc="requests" />;
}
