/**
 * 状态常量：两层账本分开，其余一律事件日志。
 * - 任务层（tasks.sqlite3）：PENDING / RUNNING / REVIEW / FAILED
 * - 项目层（projects.status）：RUNNING / WAITING_CONFIRM / DONE
 * - 步骤层（steps.status）：PENDING / RUNNING / PASS（PASS 只表示节点完成，≠确认通过）
 */
export const TASK = {
  PENDING: 'PENDING',
  RUNNING: 'RUNNING',
  REVIEW: 'REVIEW',
  FAILED: 'FAILED',
};
export const TASK_ALL = Object.values(TASK);

/** 把派活库的任意状态归一到四态；原值由调用方写进 events.detail。 */
export function normalizeTaskStatus(raw) {
  const s = String(raw || '').toUpperCase();
  if (s === 'REVIEW' || s === 'COMPLETED') return TASK.REVIEW;
  if (s === 'FAILED' || s === 'BLOCKED' || s === 'CANCELLED' || s === 'ERROR') return TASK.FAILED;
  if (s === 'RUNNING' || s === 'PENDING_STABLE') return TASK.RUNNING;
  return TASK.PENDING;
}

export const PROJECT = {
  RUNNING: 'RUNNING',
  WAITING_CONFIRM: 'WAITING_CONFIRM',
  DONE: 'DONE',
};
export const PROJECT_ALL = Object.values(PROJECT);

export const STEP = {
  PENDING: 'PENDING',
  RUNNING: 'RUNNING',
  PASS: 'PASS',
};
export const STEP_ALL = Object.values(STEP);

/**
 * 项目状态由任务/步骤状态推导，不独立记：
 * - 所有步骤 PASS 且最后节点已确认 → DONE
 * - 有步骤 PASS 且处于协作模式未确认 → WAITING_CONFIRM
 * - 否则 RUNNING
 */
export function deriveProjectStatus({ steps, allPassed, waitingConfirm }) {
  if (allPassed && !waitingConfirm) return PROJECT.DONE;
  if (waitingConfirm) return PROJECT.WAITING_CONFIRM;
  return PROJECT.RUNNING;
}
