export const PRESENCE_WINDOW_MS = 2 * 60 * 1000;

export interface PresenceSession {
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  forceLogoutAt: Date | null;
}

export interface UserPresence {
  isOnline: boolean;
  onlineSince: Date | null;
  lastSeenAt: Date | null;
  lastLogoutAt: Date | null;
}

export function summarizePresence(
  sessions: PresenceSession[],
  lastLogoutAt: Date | null,
  now = new Date(),
  previousLastSeenAt: Date | null = null,
): UserPresence {
  const cutoff = now.getTime() - PRESENCE_WINDOW_MS;
  const onlineSessions = sessions.filter((session) =>
    !session.revokedAt
    && session.expiresAt > now
    && (!session.forceLogoutAt || session.forceLogoutAt > now)
    && session.lastSeenAt.getTime() >= cutoff
  );
  const lastSeenAt = sessions.reduce<Date | null>((latest, session) =>
    !latest || session.lastSeenAt > latest ? session.lastSeenAt : latest, previousLastSeenAt);

  return {
    isOnline: onlineSessions.length > 0,
    onlineSince: onlineSessions.reduce<Date | null>((earliest, session) =>
      !earliest || session.createdAt < earliest ? session.createdAt : earliest, null),
    lastSeenAt,
    lastLogoutAt,
  };
}
