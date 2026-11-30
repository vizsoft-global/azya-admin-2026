/**
 * A wide table scrolls sideways inside its card. The column with a row's
 * buttons (Approve, Reject, Edit …) is the last one, so on a narrow window it
 * used to be cut off at the card's edge, with nothing to say more was there.
 * That column is now kept in view at the end edge while the rest scrolls.
 */
export type PinnableColumn = { key: string; header: string; pin?: "end" | false };

/**
 * The key of the column to keep in view, or null. By default: the last column,
 * when it has no heading (which is how every button column is declared). A
 * column can ask for it with `pin: "end"` or refuse with `pin: false`.
 */
export function pinnedColumnKey(columns: PinnableColumn[], fit: boolean): string | null {
  const last = columns[columns.length - 1];
  if (!last || fit || last.pin === false) return null;
  return last.pin === "end" || last.header === "" ? last.key : null;
}
