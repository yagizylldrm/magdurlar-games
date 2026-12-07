/**
 * Undo history for the local rack arrangement: tile order and unsent groups. It never holds anything the server
 * has committed, and every restore is reconciled with the current hand, so undo cannot bring a tile back.
 */
export interface RackLayout {
  order: number[];
  groups: number[][];
}

export const UNDO_LIMIT = 20;

const same = (a: RackLayout, b: RackLayout) => JSON.stringify(a) === JSON.stringify(b);

/** Drops departed tiles (and any group that used one) and appends tiles that arrived. */
export function reconcileLayout(
  layout: RackLayout,
  rack: readonly number[],
  usable: (id: number) => boolean,
): RackLayout {
  const present = new Set(rack);
  return {
    order: [...layout.order.filter((id) => present.has(id)), ...rack.filter((id) => !layout.order.includes(id))],
    groups: layout.groups.filter((g) => g.length > 0 && g.every(usable)),
  };
}

/** Applied whenever tiles leave or arrive, so a saved group cannot survive its tile's absence. */
export function pruneHistory(
  stack: readonly RackLayout[],
  rack: readonly number[],
  usable: (id: number) => boolean,
): RackLayout[] {
  return stack.map((entry) => reconcileLayout(entry, rack, usable));
}

export function pushHistory(stack: readonly RackLayout[], entry: RackLayout): RackLayout[] {
  const top = stack.at(-1);
  return top && same(top, entry) ? [...stack] : [...stack, entry].slice(-UNDO_LIMIT);
}

/** The newest earlier layout that differs from `current` for today's hand, or null when there is none. */
export function undoLayout(
  stack: readonly RackLayout[],
  current: RackLayout,
  rack: readonly number[],
  usable: (id: number) => boolean,
): { layout: RackLayout; stack: RackLayout[] } | null {
  const rest = [...stack];
  for (let entry = rest.pop(); entry; entry = rest.pop()) {
    const layout = reconcileLayout(entry, rack, usable);
    if (!same(layout, current)) return { layout, stack: rest };
  }
  return null;
}
