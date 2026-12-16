// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // The family packages are inlined so that vi.mock reaches them also when they come from the registry.
    server: { deps: { inline: [/@orizont3d\//] } },
  },
});
