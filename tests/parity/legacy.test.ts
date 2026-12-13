import { readFileSync } from 'node:fs';
import { getEconomyBaseline } from '@merchant-globe/game-core';
import { describe, expect, test } from 'vitest';
import { loadLegacyBaseline, replayLegacy } from './legacy.ts';
import { scenarios } from './scenarios.ts';

const baseline = loadLegacyBaseline();
const [trade, intel, offline] = scenarios;

describe('pinned v0.9.1 economy', () => {
  test.each(scenarios)('$id reproduces the committed trace', (scenario) => {
    const fixture = new URL(`./fixtures/${scenario.id}.json`, import.meta.url);
    expect(replayLegacy(scenario, baseline)).toStrictEqual(JSON.parse(readFileSync(fixture, 'utf8')));
  });

  test('matches the workspace economy version and display catalog', () => {
    const { economyVersion, cities, products } = getEconomyBaseline();
    const identity = ({ id, name }: { id: string; name: string }) => ({ id, name });
    expect(economyVersion).toBe(baseline.game.GameV091.economyVersion);
    expect(cities).toEqual(Object.values(baseline.game.CITIES).map(identity));
    expect(products).toEqual(baseline.game.PRODUCTS.map(identity));
  });

  test('captures time advancement on rejection and exact arrival', () => {
    const { trace } = replayLegacy(trade, baseline);
    expect(trace.find(({ label }) => label === 'unvisited-market')?.result).toMatchObject({
      intel: { live: false, entries: [] },
    });
    expect(trace.find(({ label }) => label === 'rejected-sale-at-tick')).toMatchObject({
      result: { ok: false },
      state: { day: 2, cityId: 'seoul', cargoUsed: 6, capacity: 25 },
    });
    expect(trace.find(({ label }) => label === 'rejected-sale-before-arrival')?.result).toMatchObject({ ok: false });
    expect(trace.find(({ label }) => label === 'arrive-at-tick')).toMatchObject({
      result: { ticks: 1, arrived: true },
      state: { day: 3, cityId: 'busan', transit: null },
    });
    expect(trace.find(({ label }) => label === 'restore-from-action-log')?.state)
      .toEqual(trace.find(({ label }) => label === 'sell-from-cargo')?.state);
  });

  test('captures visible market rumors, stale intel, and a modified route', () => {
    const { trace } = replayLegacy(intel, baseline);
    expect(trace.find(({ label }) => label === 'market-rumor')?.result).toMatchObject({
      rumors: expect.arrayContaining([expect.objectContaining({ precision: 'partial', impact: null })]),
    });
    expect(trace.find(({ label }) => label === 'stale-intel-and-congestion')?.result).toMatchObject({
      intel: { live: false, entries: expect.arrayContaining([expect.objectContaining({ age: 7 })]) },
      route: { cost: 480, days: 2 },
    });
    expect(trace.find(({ label }) => label === 'depart-during-congestion')?.result).toMatchObject({
      ok: true, value: { cost: 480, days: 2 },
    });
  });

  test('365-day recovery resumes a partial save and matches continuous play', () => {
    const recovered = replayLegacy(offline, baseline);
    const continuous = replayLegacy({
      ...offline,
      steps: offline.steps.filter((step) => step.kind === 'action' || step.label === 'checkpoint-save'),
    }, baseline);
    expect(recovered.trace.find(({ label }) => label === 'restore-after-clock-rollback')).toMatchObject({
      result: { complete: false },
      state: { day: 241, cityId: 'shanghai' },
    });
    expect(recovered.trace.find(({ label }) => label === 'finish-recovery')).toMatchObject({
      result: { complete: true, ticks: 5 },
      state: { day: 366, recoveryTargetMs: null, transit: null },
    });
    const final = recovered.trace.at(-1);
    expect(final?.state).toStrictEqual(continuous.trace.at(-1)?.state);
    expect(final?.result).toStrictEqual(continuous.trace.at(-1)?.result);
  });
});
