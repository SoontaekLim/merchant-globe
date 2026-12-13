import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isNativeError } from 'node:util/types';
import { runInNewContext } from 'node:vm';
import type { Scenario } from './scenarios.ts';

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
type ReferenceEntry = { id: string; name: string };

interface LegacyGame {
  day: number;
  cityId: string;
  cash: number;
  capacity: number;
  intelLevel: number;
  cargoUpgradeLevel: number;
  transportUpgradeLevel: number;
  inventory: Record<string, { qty: number; avgCost: number; freshness: number }>;
  rng: { getState(): number };
  cargoUsed(): number;
  price(cityId: string, productId: string): number;
  remoteIntel(cityId: string): unknown;
  routeInfo(from: string, to: string): unknown;
  marketRumors(): unknown;
}

interface LegacySession {
  game: LegacyGame;
  nowMs: number;
  msPerDay: number;
  transit: unknown;
  recoveryTargetMs: number | null;
  nextTickAtMs(): number;
  performanceTotals(): unknown;
  tradeQuote(productId: string, quantity: number): unknown;
  perform(type: string, payload: object, atMs: number): unknown;
  advanceTo(atMs: number): unknown;
  advanceTowards(atMs: number, maxTicks: number): unknown;
  checkpointNow(): unknown;
  toSave(): JsonValue;
}

interface LegacyGameApi {
  GameV091: { economyVersion: string };
  CITIES: Record<string, ReferenceEntry>;
  PRODUCTS: ReferenceEntry[];
}

interface LegacyRealtimeApi {
  RealtimeSession: new (options: Scenario['session'] & { GameClass: LegacyGameApi['GameV091'] }) => LegacySession;
  restoreSave(save: JsonValue, game: LegacyGameApi['GameV091'], atMs: number, options?: { catchUpTicks: number }): LegacySession;
}

export const baselineCommit = '36c806d70915086de68dbbb1f8e0405191373998';
const root = fileURLToPath(new URL('../../', import.meta.url));

function readLegacyModule<T>(filename: string): T {
  const path = `prototype/web-v0/${filename}`;
  let source: string;
  try {
    source = execFileSync('git', ['show', `${baselineCommit}:${path}`], { cwd: root, encoding: 'utf8' });
  } catch (error) {
    throw new Error(`Cannot read ${path} at ${baselineCommit}. Fetch the pinned commit if using a shallow checkout.`, { cause: error });
  }
  // The committed UMD modules publish globals. Keep those names out of the test process.
  const module: { exports: unknown } = { exports: {} };
  runInNewContext(source, { module }, { filename: path });
  return module.exports as T;
}

export function loadLegacyBaseline() {
  return {
    game: readLegacyModule<LegacyGameApi>('game-core.js'),
    realtime: readLegacyModule<LegacyRealtimeApi>('realtime-core.js'),
  };
}

export function replayLegacy(scenario: Scenario, baseline: ReturnType<typeof loadLegacyBaseline>) {
  const { GameV091 } = baseline.game;
  const { RealtimeSession, restoreSave } = baseline.realtime;
  if (scenario.session.economyVersion !== GameV091.economyVersion) {
    throw new Error(`Unexpected legacy economy version ${GameV091.economyVersion}`);
  }
  let session = new RealtimeSession({ ...scenario.session, GameClass: GameV091 });
  let saved: JsonValue | undefined;

  const state = () => {
    const { game } = session;
    return {
      nowMs: session.nowMs,
      msPerDay: session.msPerDay,
      nextTickAtMs: session.nextTickAtMs(),
      recoveryTargetMs: session.recoveryTargetMs,
      transit: session.transit,
      day: game.day,
      cityId: game.cityId,
      cash: game.cash,
      cargoUsed: game.cargoUsed(),
      capacity: game.capacity,
      cargoUpgradeLevel: game.cargoUpgradeLevel,
      intelLevel: game.intelLevel,
      transportUpgradeLevel: game.transportUpgradeLevel,
      cargo: Object.fromEntries(Object.entries(game.inventory).filter(([, item]) => item.qty > 0)),
      rngState: game.rng.getState(),
      localPrices: Object.fromEntries(baseline.game.PRODUCTS.map(({ id }) => [id, game.price(game.cityId, id)])),
      ledger: session.performanceTotals(),
    };
  };

  const initial = toJson(state());
  const trace = scenario.steps.map((step) => {
    let result: unknown;
    switch (step.kind) {
      case 'action': {
        const { type, ...payload } = step.action;
        try {
          result = { ok: true, value: session.perform(type, payload, step.atMs) };
        } catch (error) {
          if (!isNativeError(error)) throw error;
          result = { ok: false, error: error.message };
        }
        break;
      }
      case 'advance':
        result = session.advanceTo(step.atMs);
        break;
      case 'observe':
        result = {
          quote: session.tradeQuote(step.productId, step.qty),
          intel: session.game.remoteIntel(step.cityId),
          route: session.game.routeInfo(session.game.cityId, step.cityId) ?? null,
          rumors: session.game.marketRumors(),
        };
        break;
      case 'save':
        if (step.checkpoint) session.checkpointNow();
        saved = session.toSave();
        result = saved;
        break;
      case 'restore':
        if (!saved) throw new Error(`No save to restore in ${scenario.id}`);
        session = restoreSave(
          toJson(saved), GameV091, step.atMs,
          step.catchUpTicks === undefined ? undefined : { catchUpTicks: step.catchUpTicks },
        );
        result = { complete: session.recoveryTargetMs === null };
        break;
      case 'catchUp':
        result = session.advanceTowards(step.atMs, step.maxTicks);
        break;
    }
    return { label: step.label, result: toJson(result), state: toJson(state()) };
  });
  return { fixtureVersion: 1, baselineCommit, scenario, initial, trace };
}

function toJson(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue;
}
