import { axe } from 'vitest-axe';
import { expect } from 'vitest';

/** Runs axe on the container and fails on any violation. */
export async function expectNoAxeViolations(container: Element): Promise<void> {
  const results = await axe(container, {
    // jsdom cannot compute colours; tests/theme/contrast.test.ts covers contrast.
    rules: { 'color-contrast': { enabled: false } },
  });
  expect(results).toHaveNoViolations();
}
