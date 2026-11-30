// mc-flow 账本面板：只读视图，直接在 Coopanion 设置窗口内渲染完整内容。
// 参照 laoda-state 的 webui.js 写法：ui.sheet + ctx.invoke 调工具。
const errText = (err) => err instanceof Error ? err.message : String(err);

const STATUS_COLOR = { PENDING: '#888', RUNNING: '#e6a23c', DONE: '#67c23a', REVIEW: '#409eff', FAILED: '#f56c6c', CANCELLED: '#909399', ACTIVE: '#67c23a' };

async function mount(ctx) {
  const { ui } = ctx;
  const sheet = ui.sheet({
    title: 'mc-flow 账本',
    desc: '项目流水与最近事件（只读），数据来自 mc-flow 账本。',
  });
  ctx.root.append(sheet.el);

  const info = ui.h('div', 'mcflow-info');
  const refreshBtn = ui.button('刷新', { variant: 'default', size: 'sm' });
  const bar = ui.rowbar();
  bar.append(refreshBtn);
  const msg = ui.msgline('');
  sheet.body.append(bar, info, msg);

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const badge = (st) => {
    const color = STATUS_COLOR[st] || '#888';
    return `<span style="background:${color};color:#fff;border-radius:4px;padding:1px 8px;font-size:12px">${esc(st || '')}</span>`;
  };

  async function refresh() {
    info.replaceChildren(ui.msgline('加载中…'));
    try {
      const r = await ctx.invoke('mc_render_panel');
      if (!r?.ok) {
        info.replaceChildren(ui.msgline(`渲染失败：${r?.reason || '未知'}`, true));
        return;
      }
      const html = r.html || '';
      const box = ui.h('div', 'mcflow-content');
      box.innerHTML = html;
      info.replaceChildren(box);
      msg.textContent = '';
    } catch (err) {
      info.replaceChildren(ui.msgline(errText(err), true));
    }
  }

  refreshBtn.addEventListener('click', () => void refresh(), { signal: ctx.signal });
  await refresh();
}

const bundle = { panels: { ledger: { mount } } };
export default bundle;
