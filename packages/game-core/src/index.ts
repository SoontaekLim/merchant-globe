import { baselineContent } from '@merchant-globe/game-content';

export type { CityId, ProductId } from '@merchant-globe/game-content';

export interface SessionOptions {
  readonly seed: string | number;
  readonly startedAtMs: number;
  readonly economyVersion: typeof baselineContent.economyVersion;
}

export function getEconomyBaseline() {
  return baselineContent;
}
