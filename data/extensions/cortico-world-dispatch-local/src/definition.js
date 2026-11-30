/**
 * 派活与验证 WorldDefinition。
 * 工具声明唯一源在 world.js 的 TOOL_DECLS，这里只做投影，不手写第二份。
 */
import { ID, LABEL, DispatchWorld, TOOL_DECLS } from './world.js';

function describeTools(decls) {
  return decls.map(({ name, description, parameters, tags }) => ({ name, description, parameters, tags }));
}

export const dispatchDefinition = {
  id: ID,
  label: LABEL,
  defaults: () => ({ enabled: false }),
  create: (ctx) => new DispatchWorld({ cfg: ctx.cfg, dataDir: ctx.dataDir }),
  describe: { tools: describeTools(TOOL_DECLS), events: [] },
};

export default dispatchDefinition;
