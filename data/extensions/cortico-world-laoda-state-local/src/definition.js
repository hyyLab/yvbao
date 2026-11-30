/**
 * 老大状态 WorldDefinition。
 * 工具声明唯一源 = world.js 的 TOOL_DECLS；这里只投影，不再手写第二份短 schema。
 */
import { ID, LABEL, LaodaStateWorld, TOOL_DECLS } from './world.js';

function describeTools(decls) {
  return decls.map(({ name, description, parameters, tags }) => ({ name, description, parameters, tags }));
}

export const laodaStateDefinition = {
  id: ID,
  label: LABEL,
  defaults: () => ({ enabled: false }),
  create: (ctx) => new LaodaStateWorld({ cfg: ctx.cfg, dataDir: ctx.dataDir, timezone: ctx.timezone }),
  describe: { tools: describeTools(TOOL_DECLS), events: [] },
};

export default laodaStateDefinition;
