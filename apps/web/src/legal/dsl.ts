import type { Block, Section } from "./types.ts";

export const p = (text: string): Block => ({ t: "p", text });
export const ul = (...items: string[]): Block => ({ t: "ul", items });
export const ol = (...items: string[]): Block => ({ t: "ol", items });
export const table = (head: string[], ...rows: string[][]): Block => ({ t: "table", head, rows });
export const review = (text: string): Block => ({ t: "review", text });
export const operator: Block = { t: "operator" };
export const contact: Block = { t: "contact" };
export const section = (id: string, title: string, ...blocks: Block[]): Section => ({ id, title, blocks });
