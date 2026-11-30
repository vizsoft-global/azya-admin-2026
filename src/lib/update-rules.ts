/**
 * When the panel may load a newer version of itself.
 *
 * It must never take someone's work away: it waits while a form holds unsaved
 * changes, a dialog is open, or someone is typing. The sign-in pages have
 * nothing to lose, so a new version loads there at once, which makes signing
 * in the usual moment a person gets it.
 */
export type UpdateMoment = {
  /** A form on the page holds changes that are not saved. */
  unsaved: boolean;
  /** A dialog or confirmation is open. */
  dialogOpen: boolean;
  /** The cursor is in a text field. */
  typing: boolean;
  /** The tab is in the background. */
  hidden: boolean;
  /** One of the sign-in pages is showing. */
  authPage: boolean;
  /** Seconds left of the visible countdown. */
  seconds: number;
};

export type UpdateStep = "apply" | "wait" | "count";

export function updateStep(moment: UpdateMoment): UpdateStep {
  if (moment.authPage) return "apply";
  if (moment.unsaved || moment.dialogOpen || moment.typing) return "wait";
  if (moment.hidden) return "apply";
  return moment.seconds <= 1 ? "apply" : "count";
}

const AUTH_PAGES = ["/login", "/register", "/forgot-password"];

export function isAuthPage(pathname: string) {
  const path = pathname.replace(/\/+$/, "") || "/";
  return AUTH_PAGES.includes(path);
}

/** The check runs for a published build only: not in development, and not for a build with no real id. */
export function watcherEnabled(buildId: string, nodeEnv: string | undefined) {
  return nodeEnv === "production" && buildId !== "" && !buildId.startsWith("local-");
}
