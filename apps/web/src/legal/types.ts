/** Structured content of a legal document. Rendered as React text nodes: no markup, no raw HTML. */
export type Block =
  | { t: "p"; text: string }
  | { t: "ul"; items: readonly string[] }
  | { t: "ol"; items: readonly string[] }
  | { t: "table"; head: readonly string[]; rows: readonly (readonly string[])[] }
  /** A point counsel or the owner must settle. Shown on drafts only; an approved version must contain none. */
  | { t: "review"; text: string }
  /** The controller's details from the runtime operator configuration. */
  | { t: "operator" }
  /** The privacy contact and the kinds of request. */
  | { t: "contact" };

export interface Section {
  id: string;
  title: string;
  blocks: readonly Block[];
}

export interface LegalContent {
  title: string;
  lead: string;
  sections: readonly Section[];
}

export interface VersionContent {
  tr: LegalContent;
  en: LegalContent;
}
