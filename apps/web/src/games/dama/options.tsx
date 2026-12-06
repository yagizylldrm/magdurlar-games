import type { OptionsProps } from "../common/types.ts";

/** Türk Daması has no room options: the strict server config schema accepts only `{}`. */
export default function DamaOptions(_props: OptionsProps) {
  return null;
}
