// mc-flow 账本面板：只读视图，挂进 Coopanion 设置窗口的面板区。
// 参照 laoda-state 的 webui.js 写法：ui.sheet + ctx.invoke 调工具。
const errText = (err) => err instanceof Error ? err.message : String(err);

async function mount(ctx) {
  const { ui } = ctx;
  const sheet = ui.sheet({
    title: 'mc-flow 账本',
    desc: '项目流水与最近事件（只读）。数据来自 mc-flow 账本，心跳时由 mc_render_panel 刷新。',
  });
  ctx.root.append(sheet.el);

  const info = ui.h('div', 'mcflow-info');
  const refreshBtn = ui.button('刷新', { variant: 'default', size: 'sm' });
  const openBtn = ui.button('在浏览器打开完整面板', { variant: 'primary', size: 'sm' });
  const bar = ui.rowbar();
  bar.append(refreshBtn, openBtn);
  const msg = ui.msgline('');
  sheet.body.append(info, bar, msg);

  async function refresh() {
    try {
      const r = await ctx.invoke('mc_render_panel');
      if (!r?.ok) {
        info.replaceChildren(ui.msgline(`渲染失败：${r?.reason || '未知'}`, true));
        return;
      }
      info.replaceChildren(
        ui.pill(`项目 ${r.projects}`, 'on'),
        ui.chip(`事件 ${r.events}`),
        ui.chip('已刷新'),
      );
    } catch (err) {
      info.replaceChildren(ui.msgline(errText(err), true));
    }
  }

  refreshBtn.addEventListener('click', () => void refresh(), { signal: ctx.signal });
  openBtn.addEventListener('click', () => {
    try {
      window.open('file:///F:/pet/Coopanion/data/home/companion/data/mcflow-panel.html', '_blank');
    } catch (err) {
      msg.textContent = errText(err);
    }
  }, { signal: ctx.signal });

  await refresh();
}

const bundle = { panels: { ledger: { mount } } };
export default bundle;
