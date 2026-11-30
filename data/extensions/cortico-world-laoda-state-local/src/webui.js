// 老大状态面板：两个幂等按钮 + 当前状态与元数据。
const errText = (err) => err instanceof Error ? err.message : String(err);

async function mount(ctx) {
  const { ui } = ctx;
  const sheet = ui.sheet({
    title: '老大当前状态',
    desc: '两个按钮是幂等设置（不是开关翻转）。点击走和 laoda_state_set 相同的校验与审计。',
  });
  ctx.root.append(sheet.el);

  const info = ui.h('div', 'laoda-state-info');
  const presentBtn = ui.button('在屏幕前', { variant: 'primary', size: 'sm' });
  const awayBtn = ui.button('不在屏幕前', { variant: 'default', size: 'sm' });
  const bar = ui.rowbar();
  bar.append(presentBtn, awayBtn);
  const msg = ui.msgline('');
  sheet.body.append(info, bar, msg);

  async function refresh() {
    try {
      const s = await ctx.invoke('get');
      if (!s.ok) {
        info.replaceChildren(ui.msgline(`状态不可用：${s.reasonUnavailable || '未知'}`, true));
        presentBtn.disabled = true;
        awayBtn.disabled = true;
        return;
      }
      presentBtn.disabled = false;
      awayBtn.disabled = false;
      info.replaceChildren(
        ui.pill(s.state === 'present' ? '在屏幕前' : '不在屏幕前', s.state === 'present' ? 'on' : 'off'),
        ui.chip(`来源 ${s.source || '-'}`),
        ui.chip(`v${s.version ?? '-'}`),
        ui.chip(s.isDefault ? '默认值' : `${s.updatedAt || '-'}`),
      );
      if (s.reason) msg.textContent = `原因：${s.reason}`;
    } catch (err) {
      info.replaceChildren(ui.msgline(errText(err), true));
    }
  }

  async function set(method) {
    const lock = ui.disable(presentBtn), lock2 = ui.disable(awayBtn);
    try {
      await ctx.invoke(method);
      await refresh();
    } catch (err) {
      msg.textContent = errText(err);
      msg.classList.add('bad');
    } finally {
      lock.dispose();
      lock2.dispose();
    }
  }

  presentBtn.addEventListener('click', () => void set('present'), { signal: ctx.signal });
  awayBtn.addEventListener('click', () => void set('away'), { signal: ctx.signal });
  await refresh();
}

const bundle = { panels: { presence: { mount } } };
export default bundle;
