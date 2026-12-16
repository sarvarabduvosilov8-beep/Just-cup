/** Videos a regular visitor may create per day. Admins signed in at /admin are unlimited. */
export const DAILY_LIMIT = 3;

export type StudioStatus = { isAdmin: boolean; usedToday: number; limit: number };

export function canCreateVideo(status: Pick<StudioStatus, "isAdmin" | "usedToday">): boolean {
  return status.isAdmin || status.usedToday < DAILY_LIMIT;
}

export function remainingToday(status: Pick<StudioStatus, "isAdmin" | "usedToday">): number {
  if (status.isAdmin) return Number.POSITIVE_INFINITY;
  return Math.max(0, DAILY_LIMIT - status.usedToday);
}
