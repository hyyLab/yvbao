/**
 * 控制台「Telegram 绑定」面板（浏览器侧 ES 模块）。
 * 只使用 ctx.ui 和 ctx.invoke；服务端方法见 world.js 的 #invokePanel。
 */

const ZH = {
  title: 'Telegram 绑定',
  desc: '填 @BotFather 给你的 Bot Token，验证后即可收发文字、图片和文件。',
  status: '状态',
  account: '账号',
  user: 'Bot',
  chat: '最近会话',
  last: '最近消息',
  unbound: '未绑定',
  binding: '绑定中',
  connected: '已连接',
  connecting: '连接中',
  error: '连接异常',
  tokenLabel: 'Bot Token',
  tokenPlaceholder: '123456:ABC-DEF...',
  bind: '绑定并验证',
  unbind: '解绑',
  reconnect: '重新连接',
  reconnecting: '正在重新连接…',
  bound: '已绑定；关掉面板不会断开连接。',
  loading: '读取中…',
  bad: '读不到绑定状态',
  hint: 'Token 只存在本机部署目录，不会写进配置或日志。',
};

const EN = {
  title: 'Telegram binding',
  desc: 'Paste the Bot Token from @BotFather, verify, then send and receive text, photos and files.',
  status: 'State',
  account: 'Account',
  user: 'Bot',
  chat: 'Last chat',
  last: 'Last message',
  unbound: 'not bound',
  binding: 'binding',
  connected: 'connected',
  connecting: 'connecting',
  error: 'error',
  tokenLabel: 'Bot Token',
  tokenPlaceholder: '123456:ABC-DEF...',
  bind: 'Bind & verify',
  unbind: 'Unbind',
  reconnect: 'Reconnect',
  reconnecting: 'Reconnecting…',
  bound: 'Bound; closing the panel does not disconnect.',
  loading: 'Loading…',
  bad: 'Could not read the binding state',
  hint: 'The token is stored only in the local deployment directory, never in config or logs.',
};

export default {
  panels: {
    binding: {
      mount: async (ctx) => {
        const { ui, root } = ctx;
        const zh = String(ctx.language ?? '').startsWith('zh');
        const S = zh ? ZH : EN;

        const card = ui.sheet({ title: S.title, desc: S.desc });
        const facts = ui.h('div');
        const message = ui.msgline();
        const note = ui.msgline(S.hint);

        const tokenInput = ui.input({ placeholder: S.tokenPlaceholder, cls: 'mono' });
        tokenInput.type = 'password';
        const bindButton = ui.button(S.bind, { variant: 'primary', onClick: () => bind() });
        const formBar = ui.rowbar();
        formBar.append(bindButton);
        const formSection = ui.section(S.tokenLabel);
        formSection.append(ui.field(S.tokenLabel, tokenInput), formBar, note);

        const boundNote = ui.msgline(S.bound);
        boundNote.style.display = 'none';
        const actionBar = ui.rowbar();
        const reconnectButton = ui.button(S.reconnect, { onClick: () => reconnect() });
        const unbindButton = ui.button(S.unbind, { onClick: () => unbind() });
        actionBar.append(reconnectButton, unbindButton);
        actionBar.style.display = 'none';

        card.body.append(facts, formSection, boundNote, actionBar, message);
        root.append(card.el);

        let current = null;

        function statusLabel(state) {
          if (state.status === 'binding') return S.binding;
          if (state.status === 'connected') return S.connected;
          if (state.status === 'connecting') return S.connecting;
          if (state.status === 'error') return S.error;
          return S.unbound;
        }

        function render(state) {
          current = state;
          const who = state.username ? `@${state.username}` : (state.firstName || '—');
          const last = state.lastMessageAt ? state.lastMessageAt.slice(11, 19) : '—';
          const chat = state.lastChatId ? String(state.lastChatId) : '—';
          facts.replaceChildren(ui.kv([
            { k: S.status, v: statusLabel(state) },
            { k: S.user, v: state.bound ? who : '—' },
            { k: S.chat, v: chat },
            { k: S.last, v: last },
          ]));
          const bound = state.bound;
          formSection.style.display = bound ? 'none' : '';
          boundNote.style.display = bound ? '' : 'none';
          actionBar.style.display = bound ? '' : 'none';
          if (state.bindingError) {
            message.textContent = state.bindingError;
            message.classList.add('bad');
          } else if (message.classList.contains('bad')) {
            message.textContent = '';
            message.classList.remove('bad');
          }
        }

        async function load() {
          try {
            render(await ctx.invoke('state'));
          } catch (error) {
            message.textContent = `${S.bad}: ${String(error)}`;
            message.classList.add('bad');
          }
        }

        async function bind() {
          const release = ui.disable(bindButton);
          message.classList.remove('bad');
          message.textContent = S.loading;
          try {
            render(await ctx.invoke('bind', [tokenInput.value.trim()]));
            tokenInput.value = '';
            message.textContent = '';
          } catch (error) {
            message.textContent = String(error);
            message.classList.add('bad');
          } finally {
            release.dispose();
          }
        }

        async function unbind() {
          try {
            render(await ctx.invoke('unbind'));
            message.textContent = '';
            message.classList.remove('bad');
          } catch (error) {
            message.textContent = String(error);
            message.classList.add('bad');
          }
        }

        async function reconnect() {
          const release = ui.disable(reconnectButton);
          message.classList.remove('bad');
          message.textContent = S.reconnecting;
          try {
            render(await ctx.invoke('reconnect'));
          } catch (error) {
            message.textContent = String(error);
            message.classList.add('bad');
          } finally {
            release.dispose();
          }
        }

        ctx.interval(() => { void load(); }, 2000);
        ctx.interval(() => { void ctx.refresh().catch(() => {}); }, 15000);
        await load();
      },
    },
  },
};
