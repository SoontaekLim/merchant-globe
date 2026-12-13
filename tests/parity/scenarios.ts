import type { CityId, ProductId, SessionOptions } from '@merchant-globe/game-core';

type Trade = {
  type: 'buy' | 'sell';
  productId: ProductId;
  qty: number;
  surface?: 'market' | 'cargo';
};

type Action = Trade
  | { type: 'upgradeCargo' | 'upgradeIntel' | 'upgradeTransport' }
  | { type: 'startTravel'; destinationId: CityId }
  | { type: 'setSpeed'; msPerDay: number };

export type Step = { label: string } & (
  | { kind: 'action'; atMs: number; action: Action }
  | { kind: 'advance'; atMs: number }
  | { kind: 'observe'; cityId: CityId; productId: ProductId; qty: number }
  | { kind: 'save'; checkpoint?: boolean }
  | { kind: 'restore'; atMs: number; catchUpTicks?: number }
  | { kind: 'catchUp'; atMs: number; maxTicks: number }
);

export interface Scenario {
  id: string;
  session: SessionOptions & { msPerDay: number };
  steps: readonly Step[];
}

const start = 1_700_000_000_000;
const day = 60_000;
const offlineTarget = start + 365 * 10_000 + 12_345;

export const scenarios: readonly Scenario[] = [
  {
    id: 'trade-and-arrival',
    session: { seed: 'foundation-trade', startedAtMs: start, msPerDay: day, economyVersion: '0.9.1' },
    steps: [
      { label: 'unvisited-market', kind: 'observe', cityId: 'busan', productId: 'fish', qty: 2 },
      { label: 'buy-fish', kind: 'action', atMs: start, action: { type: 'buy', productId: 'fish', qty: 2, surface: 'market' } },
      { label: 'buy-timber', kind: 'action', atMs: start, action: { type: 'buy', productId: 'timber', qty: 2 } },
      { label: 'expand-cargo', kind: 'action', atMs: start, action: { type: 'upgradeCargo' } },
      { label: 'before-tick', kind: 'advance', atMs: start + day - 1 },
      { label: 'rejected-sale-at-tick', kind: 'action', atMs: start + day, action: { type: 'sell', productId: 'ginseng', qty: 1 } },
      { label: 'depart', kind: 'action', atMs: start + day, action: { type: 'startTravel', destinationId: 'busan' } },
      { label: 'rejected-sale-before-arrival', kind: 'action', atMs: start + 2 * day - 1, action: { type: 'sell', productId: 'fish', qty: 1 } },
      { label: 'arrive-at-tick', kind: 'advance', atMs: start + 2 * day },
      { label: 'sell-from-cargo', kind: 'action', atMs: start + 2 * day, action: { type: 'sell', productId: 'fish', qty: 1, surface: 'cargo' } },
      { label: 'action-log-save', kind: 'save' },
      { label: 'restore-from-action-log', kind: 'restore', atMs: start + 2 * day },
      { label: 'checkpoint-save', kind: 'save', checkpoint: true },
      { label: 'resume-from-checkpoint', kind: 'restore', atMs: start + 3 * day },
    ],
  },
  {
    id: 'intel-and-route-events',
    session: { seed: 'foundation-events-0', startedAtMs: start, msPerDay: day, economyVersion: '0.9.1' },
    steps: [
      { label: 'upgrade-intel', kind: 'action', atMs: start, action: { type: 'upgradeIntel' } },
      { label: 'depart', kind: 'action', atMs: start, action: { type: 'startTravel', destinationId: 'busan' } },
      { label: 'first-market-event', kind: 'advance', atMs: start + 6 * day },
      { label: 'market-rumor', kind: 'observe', cityId: 'seoul', productId: 'fish', qty: 2 },
      { label: 'wait-for-events', kind: 'advance', atMs: start + 7 * day },
      { label: 'stale-intel-and-congestion', kind: 'observe', cityId: 'seoul', productId: 'fish', qty: 2 },
      { label: 'depart-during-congestion', kind: 'action', atMs: start + 7 * day, action: { type: 'startTravel', destinationId: 'seoul' } },
      { label: 'arrive-after-congestion', kind: 'advance', atMs: start + 9 * day },
      { label: 'checkpoint-save', kind: 'save', checkpoint: true },
    ],
  },
  {
    id: 'offline-recovery',
    session: { seed: 420091, startedAtMs: start, msPerDay: day, economyVersion: '0.9.1' },
    steps: [
      { label: 'upgrade-logistics', kind: 'action', atMs: start, action: { type: 'upgradeTransport' } },
      { label: 'stock-for-voyage', kind: 'action', atMs: start, action: { type: 'buy', productId: 'fish', qty: 2 } },
      { label: 'depart', kind: 'action', atMs: start + 1_000, action: { type: 'startTravel', destinationId: 'shanghai' } },
      { label: 'speed-up-in-transit', kind: 'action', atMs: start + 12_345, action: { type: 'setSpeed', msPerDay: 10_000 } },
      { label: 'save-in-transit', kind: 'save' },
      { label: 'restore-with-budget', kind: 'restore', atMs: offlineTarget, catchUpTicks: 120 },
      { label: 'save-during-recovery', kind: 'save' },
      { label: 'restore-after-clock-rollback', kind: 'restore', atMs: start, catchUpTicks: 120 },
      { label: 'continue-recovery', kind: 'catchUp', atMs: offlineTarget, maxTicks: 120 },
      { label: 'finish-recovery', kind: 'catchUp', atMs: offlineTarget, maxTicks: 120 },
      { label: 'sell-aged-cargo', kind: 'action', atMs: offlineTarget, action: { type: 'sell', productId: 'fish', qty: 2 } },
      { label: 'checkpoint-save', kind: 'save', checkpoint: true },
    ],
  },
];
