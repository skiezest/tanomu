import {Composition} from 'remotion';
import {ICONS} from './icons/video';
import {SCOP} from './scop/video';

// Every video in the project. Add one line per video folder.
const VIDEOS = [SCOP, ICONS];

export const Root = () => (
  <>
    {VIDEOS.map(v => <Composition key={v.id} {...v}/>)}
  </>
);
