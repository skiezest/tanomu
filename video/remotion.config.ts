// Remotion is free for individuals and companies of up to 3 people; a larger company needs a company licence
// (remotion.dev/license).
import {Config} from '@remotion/cli/config';
import {webpackOverride} from './scripts/webpack-override.mjs';

Config.setChromeMode('headless-shell');
Config.setVideoImageFormat('png');
Config.overrideWebpackConfig(webpackOverride);
