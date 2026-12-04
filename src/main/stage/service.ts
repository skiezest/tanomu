import { broadcast } from '../ipc'
import { STAGE_EVENT_CHANNEL } from '../ipc-contract'
import { createStageService } from '.'

/** The app's one Stage service: agent tools and the window share it. */
export const stage = createStageService((event) => broadcast(STAGE_EVENT_CHANNEL, event))
