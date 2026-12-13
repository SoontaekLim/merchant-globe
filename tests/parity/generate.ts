import { mkdirSync, writeFileSync } from 'node:fs';
import { loadLegacyBaseline, replayLegacy } from './legacy.ts';
import { scenarios } from './scenarios.ts';

const directory = new URL('./fixtures/', import.meta.url);
const baseline = loadLegacyBaseline();
mkdirSync(directory, { recursive: true });

for (const scenario of scenarios) {
  const fixture = replayLegacy(scenario, baseline);
  writeFileSync(new URL(`${scenario.id}.json`, directory), JSON.stringify(fixture, null, 2) + '\n');
}
