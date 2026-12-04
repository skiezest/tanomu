// Videos may import the app's own components (src/icons imports ds/icons.tsx). Those files sit outside this folder,
// so their `react` would resolve to the app's node_modules: a second React, and hooks break. Look here first.
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const modules = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'node_modules');

/** @param {import('webpack').Configuration} config */
export const webpackOverride = (config) => ({
  ...config,
  resolve: {...config.resolve, modules: [modules, ...(config.resolve?.modules ?? ['node_modules'])]},
});
