/**
 * Main-controller flow ledger WorldDefinition.
 */
import { ID, LABEL, McFlowWorld, TOOL_DECLS } from './world.js';

function describeTools(decls) {
  return decls.map(({ name, description, parameters, tags }) => ({
    name, description, parameters, tags,
  }));
}

export const mcFlowDefinition = {
  id: ID,
  label: LABEL,
  defaults: () => ({ enabled: false }),
  create: (ctx) => new McFlowWorld({ cfg: ctx.cfg, dataDir: ctx.dataDir }),
  describe: {
    tools: describeTools(TOOL_DECLS),
  },
};

export default mcFlowDefinition;
