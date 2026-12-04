// Rebuilds public/scop/<name>.mp4 from a recording already on disk (out/rec/<name>), without filming again.
//   node scripts/reclip.mjs delegate board stage review
import {join} from 'node:path';
import {ROOT} from './capture-lib.mjs';
import {framesFromList, toClip} from './record-lib.mjs';

for (const name of process.argv.slice(2)) toClip(framesFromList(join(ROOT, 'out/rec', name)), join(ROOT, `public/scop/${name}.mp4`));
