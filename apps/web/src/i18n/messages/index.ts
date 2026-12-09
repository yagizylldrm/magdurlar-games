import { account } from "./account.ts";
import { app } from "./app.ts";
import { batak } from "./batak.ts";
import { cards } from "./cards.ts";
import { chess } from "./chess.ts";
import { dama } from "./dama.ts";
import { howto } from "./howto.ts";
import { lobby } from "./lobby.ts";
import { okey } from "./okey.ts";
import { profile } from "./profile.ts";
import { room } from "./room.ts";
import { tavla } from "./tavla.ts";

/** Every message group. A new group is added here and nowhere else. */
const groups = { app, account, profile, lobby, room, cards, chess, dama, tavla, okey, batak, howto };

export type Messages = { [G in keyof typeof groups]: (typeof groups)[G]["tr"] };
type LocaleCode = keyof typeof app;

function build(locale: LocaleCode): Messages {
  return Object.fromEntries(Object.entries(groups).map(([name, group]) => [name, group[locale]])) as Messages;
}

export const MESSAGES: Record<LocaleCode, Messages> = { tr: build("tr"), en: build("en") };
