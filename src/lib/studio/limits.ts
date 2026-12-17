/** Videos a regular visitor may create per day. Admins signed in at /admin are unlimited. */
export const DAILY_LIMIT = 3;

export type StudioStatus = {
  isAdmin: boolean;
  usedToday: number;
  limit: number;
  backendReady?: boolean;
};

export function canCreateVideo(
  status: Pick<StudioStatus, "isAdmin" | "usedToday"> & { backendReady?: boolean },
): boolean {
  return status.backendReady !== false && (status.isAdmin || status.usedToday < DAILY_LIMIT);
}

export function remainingToday(
  status: Pick<StudioStatus, "isAdmin" | "usedToday"> & { backendReady?: boolean },
): number {
  if (status.backendReady === false) return 0;
  if (status.isAdmin) return Number.POSITIVE_INFINITY;
  return Math.max(0, DAILY_LIMIT - status.usedToday);
}
