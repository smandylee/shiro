// What makes Shiro want to talk: a need that builds while it is quiet, instead of a fixed "30 minutes
// of silence". No database, no clock: the situation in, a number out.
//
// The need rises from 0 towards 1 as the quiet goes on past a floor (she never breaks into a live
// conversation). It rises faster when she has things she wants to ask, and slower on a day the two of
// them have already talked a lot. She reaches out when it passes the threshold. The other rules stay as
// they were and come first: no second question while one is unanswered, nothing while muted.
//
// The numbers are set against what the owner's replies showed (WORKLOG 11/3): questions asked 30-60
// minutes into a quiet spell were answered within the hour 74% of the time, later ones less often.

export type DriveConfig = {
  /** Never sooner than this after the last turn. */
  floorMs: number;
  /** How quickly the need builds past the floor with nothing to ask (time constant). */
  tauMs: number;
  /** Past this she reaches out. */
  threshold: number;
  /** Each thing she wants to ask makes it build this much faster (up to four of them). */
  perQuestion: number;
  /** Owner messages today after which the need builds at half speed. */
  satedAfter: number;
};

export const DEFAULT_DRIVE: DriveConfig = { floorMs: 20 * 60_000, tauMs: 45 * 60_000, threshold: 0.6, perQuestion: 0.35, satedAfter: 40 };

export type Situation = {
  quietMs: number;
  askable: number;
  ownerTurnsToday: number;
  /** Learned from how her questions are received at this time of day (pattern-core.ts): below 1, the need builds faster. */
  tauFactor?: number;
};

function tauFor(s: Situation, cfg: DriveConfig): number {
  const eager = 1 + cfg.perQuestion * Math.min(Math.max(0, s.askable), 4);
  const sated = 1 + Math.min(1, Math.max(0, s.ownerTurnsToday) / cfg.satedAfter);
  return (cfg.tauMs / eager) * sated * (s.tauFactor ?? 1);
}

/** How much she wants to talk, 0..1. */
export function connectionDrive(s: Situation, cfg: DriveConfig = DEFAULT_DRIVE): number {
  if (!(s.quietMs > cfg.floorMs)) return 0;
  return 1 - Math.exp(-(s.quietMs - cfg.floorMs) / tauFor(s, cfg));
}

/** Whether the need is strong enough to reach out. */
export function wantsToTalk(s: Situation, cfg: DriveConfig = DEFAULT_DRIVE): boolean {
  return connectionDrive(s, cfg) >= cfg.threshold;
}

/** After how much quiet she would reach out in this situation, for explaining and testing. */
export function reachOutAfterMs(s: Omit<Situation, "quietMs">, cfg: DriveConfig = DEFAULT_DRIVE): number {
  return cfg.floorMs + tauFor({ ...s, quietMs: 0 }, cfg) * Math.log(1 / (1 - cfg.threshold));
}
