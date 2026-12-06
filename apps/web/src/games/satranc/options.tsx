import type { OptionsProps } from "../common/types.ts";

/** Satranç has no room options: the strict config schema accepts only `{}`, so nothing is emitted. */
export default function SatrancOptions(_props: OptionsProps) {
  return null;
}
