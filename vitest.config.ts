import type { TestUserConfig } from 'vitest/config';

export default {
  test: {
    environment: 'node',
    include: ['tests/parity/**/*.test.ts'],
  } satisfies TestUserConfig,
};
