/**
 * 项目完整性状态机 WorldDefinition。
 */
import { ID, LABEL, ProjectFlowWorld, TOOL_DECLS } from './world.js';

const SUMMARIES = {
  project_create: { zh: '建项目并唤醒主控拆解；repo/branch 必填。', en: 'Create a project; repo/branch required.' },
  project_decompose: { zh: '主控写入拆解后的步骤链。', en: 'Write decomposed steps.' },
  project_status: { zh: '查项目/步骤/判定证据；心跳醒来先读它。', en: 'Read project state; call first on heartbeat.' },
  project_confirm: { zh: '协作模式确认当前步骤并推进。', en: 'Confirm current step in collaborative mode.' },
  project_cancel: { zh: '取消项目。', en: 'Cancel a project.' },
  project_tick: { zh: '心跳唤醒后推进一步（自动读 laoda_state 决定模式）。', en: 'Heartbeat-driven single tick.' },
};

function describeTools(decls) {
  return decls.map(({ name, description, parameters, tags }) => ({ name, description, parameters, tags, summary: SUMMARIES[name] }));
}

export const projectFlowDefinition = {
  id: ID,
  label: LABEL,
  defaults: () => ({ enabled: false }),
  create: (ctx) => new ProjectFlowWorld({ cfg: ctx.cfg, dataDir: ctx.dataDir, timezone: ctx.timezone }),
  describe: {
    tools: describeTools(TOOL_DECLS),
    events: [{
      type: 'project-flow.stage',
      description: {
        zh: '项目阶段完成推送：节点完成即推，含结论与下一步；主控按 notify_route 投递。',
        en: 'Stage-complete push with decision and next step; controller delivers via notify_route.',
      },
      trigger: 'flush',
    }],
  },
};

export default projectFlowDefinition;
