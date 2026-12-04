/**
 * The board feature: the kanban board, the task page with its agent thread, the
 * create-task dialog, and the agent actions the rest of the app reuses.
 */
export { BoardView } from './BoardView'
export { PROPERTIES_BINDING, PROPERTIES_PANE, TaskView, openTaskField, toggleProperties } from './TaskView'
export { CreateTaskDialog } from './CreateTaskDialog'
export { answerPermission, approvalPlanFor, approveTask, useApproving, replyToTask, talkInReview, startAgent, startOrResume, sendToAgent, stopAgent } from './agentActions'
export { OPEN_PR_BINDING, openPr } from './PrLink'
export { STOP_AGENT_BINDING, StopAgentButton } from './StopAgent'
export { taskPrLink } from './taskPr'
