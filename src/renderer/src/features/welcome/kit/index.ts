// A trimmed copy of the Stageshow kit (MIT, see LICENSE and NOTICE.md): only
// the parts the welcome demo and the landing page's demo (site/demo) use. Each
// component imports its own CSS.
// To add a part, copy it from the skill's kit/ with its dependencies.

export { Stage } from './stage'
export type { StageProps, Play, LookTokens } from './stage'
export type { Act, Script } from './act'
export type { Point, Rect, Target } from './measure'
export type { Theme, Palette, Fidelity, Layout } from './looks'

export { Window, Bar, Text } from './window'
export type { WindowProps, BarProps, TextProps } from './window'

export { Collapse } from './motion/Collapse'
export { Roll } from './motion/Roll'
export { Slot } from './controls/Slot'
export { Spinner } from './parts/Spinner'
