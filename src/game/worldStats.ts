export interface PersistedWorldStats {
  playTimeSeconds: number;
  distanceWalked: number;
  jumps: number;
  deaths: number;
}

export interface WorldStatsSummary extends PersistedWorldStats {
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  advancementsUnlocked: number;
  advancementsTotal: number;
}

export interface ExplorerRankInfo {
  title: string;
  tier: number;
  nextMilestoneHint: string;
}

export const DEFAULT_PERSISTED_STATS: Readonly<PersistedWorldStats> = Object.freeze({
  playTimeSeconds: 0,
  distanceWalked: 0,
  jumps: 0,
  deaths: 0,
});

export function createDefaultPersistedStats(): PersistedWorldStats {
  return { ...DEFAULT_PERSISTED_STATS };
}

export function normalizePersistedStats(raw: unknown): PersistedWorldStats {
  const out = createDefaultPersistedStats();
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.playTimeSeconds === 'number' && Number.isFinite(obj.playTimeSeconds) && obj.playTimeSeconds >= 0) {
    out.playTimeSeconds = obj.playTimeSeconds;
  }
  if (typeof obj.distanceWalked === 'number' && Number.isFinite(obj.distanceWalked) && obj.distanceWalked >= 0) {
    out.distanceWalked = obj.distanceWalked;
  }
  if (typeof obj.jumps === 'number' && Number.isFinite(obj.jumps) && obj.jumps >= 0) {
    out.jumps = Math.floor(obj.jumps);
  }
  if (typeof obj.deaths === 'number' && Number.isFinite(obj.deaths) && obj.deaths >= 0) {
    out.deaths = Math.floor(obj.deaths);
  }
  return out;
}

export function formatPlayTimeRu(totalSeconds: number): string {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const rem = secs % 60;
  if (hours > 0) {
    return `${hours}ч ${String(mins).padStart(2, '0')}м`;
  }
  if (mins > 0) {
    return `${mins}м ${String(rem).padStart(2, '0')}с`;
  }
  return `${rem}с`;
}

export function formatDistanceWalkedRu(blocks: number): string {
  const meters = Math.max(0, blocks);
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} км`;
  }
  return `${Math.round(meters)} м`;
}

/**
 * Computes a deterministic explorer rank based strictly on real in-world actions.
 */
export function computeExplorerRank(stats: WorldStatsSummary): ExplorerRankInfo {
  const actions = stats.blocksMined + stats.blocksPlaced + stats.mobsDefeated * 6;
  const adv = stats.advancementsUnlocked;

  if (adv >= 20 || actions >= 1200) {
    return {
      title: 'Легенда измерений',
      tier: 5,
      nextMilestoneHint: 'Максимальный ранг исследователя достигнут!',
    };
  }
  if (adv >= 12 || actions >= 500) {
    return {
      title: 'Покоритель миров',
      tier: 4,
      nextMilestoneHint: `До следующего ранга: ${Math.max(0, 20 - adv)} достиж. или ${Math.max(0, 1200 - actions)} действий`,
    };
  }
  if (adv >= 6 || actions >= 180) {
    return {
      title: 'Опытный строитель',
      tier: 3,
      nextMilestoneHint: `До следующего ранга: ${Math.max(0, 12 - adv)} достиж. или ${Math.max(0, 500 - actions)} действий`,
    };
  }
  if (adv >= 2 || actions >= 40 || stats.distanceWalked >= 150) {
    return {
      title: 'Следопыт',
      tier: 2,
      nextMilestoneHint: `До следующего ранга: ${Math.max(0, 6 - adv)} достиж. или ${Math.max(0, 180 - actions)} действий`,
    };
  }
  return {
    title: 'Новичок',
    tier: 1,
    nextMilestoneHint: 'Добудьте первые блоки, исследуйте окрестности или откройте 2 достижения',
  };
}
