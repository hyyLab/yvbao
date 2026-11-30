"""Standalone Chrome DevTools Protocol helpers (standard library only)."""
from __future__ import annotations
import base64, contextlib, json, os, socket, ssl, struct, subprocess, tempfile, time, urllib.request
from typing import Any
from urllib.parse import quote, urlparse

class CDPError(RuntimeError):
    pass

# 跨进程剪贴板互斥：四个 worker 是独立进程，共享系统剪贴板。
# 用文件锁把「清空 → 点复制 → 读回」串行化，避免互相覆盖。
_CLIP_LOCK_PATH = os.path.join(tempfile.gettempdir(), "cdp-clipboard.lock")


@contextlib.contextmanager
def _clipboard_lock(timeout: float = 30.0):
    fd = os.open(_CLIP_LOCK_PATH, os.O_CREAT | os.O_RDWR, 0o644)
    try:
        deadline = time.monotonic() + timeout
        if os.name == "nt":
            import msvcrt
            while True:
                try:
                    os.lseek(fd, 0, os.SEEK_SET)
                    msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                    break
                except OSError:
                    if time.monotonic() >= deadline:
                        raise CDPError("剪贴板锁等待超时")
                    time.sleep(0.05)
        else:
            import fcntl
            while True:
                try:
                    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except OSError:
                    if time.monotonic() >= deadline:
                        raise CDPError("剪贴板锁等待超时")
                    time.sleep(0.05)
        try:
            yield
        finally:
            os.lseek(fd, 0, os.SEEK_SET)
            if os.name == "nt":
                msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(fd, fcntl.LOCK_UN)
    finally:
        os.close(fd)

def list_tabs(port: int) -> list[dict[str, str]]:
    if isinstance(port, bool) or not isinstance(port, int) or not 1 <= port <= 65535:
        raise ValueError("port 必须是 1..65535 的整数")
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/list", timeout=3) as r:
            targets = json.loads(r.read().decode("utf-8"))
    except Exception as exc:
        raise CDPError(f"无法连接 CDP 端口 {port}: {exc}") from exc
    return [{"id": str(x.get("id", "")), "title": str(x.get("title", "")),
             "url": str(x.get("url", ""))} for x in targets
            if x.get("type") == "page" and x.get("webSocketDebuggerUrl")]

class _WebSocket:
    """Small RFC6455 client for local DevTools websocket endpoints."""
    def __init__(self, url: str, timeout: float = 8):
        p = urlparse(url)
        if p.scheme not in ("ws", "wss") or not p.hostname:
            raise CDPError("无效的 DevTools WebSocket URL")
        port = p.port or (443 if p.scheme == "wss" else 80)
        sock = socket.create_connection((p.hostname, port), timeout=timeout)
        if p.scheme == "wss":
            sock = ssl.create_default_context().wrap_socket(sock, server_hostname=p.hostname)
        self.sock, self.buf, self.seq = sock, bytearray(), 0
        sock.settimeout(timeout)
        key = base64.b64encode(os.urandom(16)).decode()
        path = p.path or "/"
        if p.query: path += "?" + p.query
        host = p.hostname if p.port is None else f"{p.hostname}:{p.port}"
        req = (f"GET {path} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\n"
               f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\n"
               "Sec-WebSocket-Version: 13\r\n\r\n")
        sock.sendall(req.encode("ascii"))
        head = b""
        while b"\r\n\r\n" not in head:
            part = sock.recv(4096)
            if not part: raise CDPError("WebSocket 握手提前关闭")
            head += part
            if len(head) > 16384: raise CDPError("WebSocket 握手头过大")
        header, extra = head.split(b"\r\n\r\n", 1)
        if b" 101 " not in header.split(b"\r\n", 1)[0]:
            raise CDPError("WebSocket 握手失败: " + header.decode("latin1", "replace"))
        self.buf.extend(extra)

    def exact(self, n: int) -> bytes:
        while len(self.buf) < n:
            b = self.sock.recv(max(4096, n-len(self.buf)))
            if not b: raise CDPError("DevTools WebSocket 已断开")
            self.buf.extend(b)
        out = bytes(self.buf[:n]); del self.buf[:n]
        return out

    def send(self, payload: bytes, opcode: int = 1):
        mask = os.urandom(4); n = len(payload)
        if n < 126: h = bytes([0x80|opcode, 0x80|n])
        elif n < 65536: h = bytes([0x80|opcode,0x80|126])+struct.pack("!H",n)
        else: h = bytes([0x80|opcode,0x80|127])+struct.pack("!Q",n)
        self.sock.sendall(h+mask+bytes(v ^ mask[i%4] for i,v in enumerate(payload)))

    def recv(self) -> str:
        parts = bytearray()
        while True:
            a,b = self.exact(2); op=a&15; n=b&127
            if n==126: n=struct.unpack("!H",self.exact(2))[0]
            elif n==127: n=struct.unpack("!Q",self.exact(8))[0]
            mask=self.exact(4) if b&128 else b""
            data=self.exact(n)
            if mask: data=bytes(v ^ mask[i%4] for i,v in enumerate(data))
            if op==8: raise CDPError("DevTools WebSocket 收到关闭帧")
            if op==9: self.send(data,10); continue
            if op in (0,1,2): parts.extend(data)
            if a&128: return parts.decode("utf-8","replace")

    def command(self, method: str, params: dict[str,Any]|None=None) -> dict[str,Any]:
        self.seq += 1; ident=self.seq
        self.send(json.dumps({"id":ident,"method":method,"params":params or {}},
                             ensure_ascii=False).encode())
        while True:
            msg=json.loads(self.recv())
            if msg.get("id") != ident: continue
            if "error" in msg: raise CDPError(f"{method} 失败: {msg['error']}")
            return msg.get("result",{})

    def close(self):
        try: self.send(b"",8)
        except OSError: pass
        self.sock.close()

def _ws_url(port: int, tab_id: str) -> str:
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/list",timeout=3) as r:
        targets=json.loads(r.read().decode("utf-8"))
    for x in targets:
        if x.get("type")=="page" and str(x.get("id"))==str(tab_id):
            return str(x["webSocketDebuggerUrl"])
    raise CDPError(f"端口 {port} 上找不到标签页: {tab_id}")

def _eval(ws: _WebSocket, expression: str) -> Any:
    r=ws.command("Runtime.evaluate",{"expression":expression,"returnByValue":True,"userGesture":True})
    if r.get("exceptionDetails"): raise CDPError(r["exceptionDetails"].get("text","页面脚本执行失败"))
    remote=r.get("result",{})
    if remote.get("subtype")=="error": raise CDPError(remote.get("description","页面脚本错误"))
    return remote.get("value")

_COPY_JS = """(() => {
  const label = (b) => ((b.getAttribute('aria-label') || b.getAttribute('title') || '')).trim();
  const bad = (b) => {
    const a = label(b);
    return a === '复制消息' || a === '复制提示' || a.includes('复制代码');
  };
  const good = (b) => {
    if (!b || bad(b)) return false;
    const a = label(b);
    if (b.getAttribute('data-testid') === 'copy-turn-action-button') return true;
    return a === '复制' || a === 'Copy' || a === '复制回答';
  };
  const last = (list) => (list && list.length ? list[list.length - 1] : null);

  const turns = [...document.querySelectorAll('[data-message-author-role="assistant"]')];
  const t = last(turns);
  if (t) {
    const own = [...t.querySelectorAll('button,[role="button"]')].filter(good);
    if (own.length) return own[own.length - 1];
  }

  const all = [...document.querySelectorAll('button,[role="button"]')].filter(good);
  if (all.length) return all[all.length - 1];

  const rows = [...document.querySelectorAll('[class*="actionRow"],[class*="turn-actions"],[class*="message-actions"]')];
  const r = last(rows);
  if (r) {
    const own = [...r.querySelectorAll('button,[role="button"]')].filter(good);
    if (own.length) return own[own.length - 1];
  }

  const msgs = [...document.querySelectorAll('[class*="ds-assistant-message"],.ds-message')];
  const m = last(msgs);
  if (m) {
    const bar = m.closest('[class*="ds-message"]')?.parentElement || m.parentElement;
    if (bar) {
      const bs = [...bar.querySelectorAll('[role="button"],button')];
      if (bs.length) return bs[0];
    }
  }
  return null;
})()"""

def _click_copy(ws: _WebSocket, selector_expression: str):
    rect=_eval(ws,f"""(() => {{
      const b=({selector_expression}); if(!b) return null;
      b.scrollIntoView({{block:'center',inline:'nearest'}});
      const r=b.getBoundingClientRect();
      return {{x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height,vh:window.innerHeight,vw:window.innerWidth}};
    }})()""")
    if not rect or rect["w"]<=0 or rect["h"]<=0:
        raise CDPError("复制按钮不可见或无法定位")
    x,y=float(rect["x"]),float(rect["y"])
    if y<0 or y>float(rect.get("vh",1e9)) or x<0 or x>float(rect.get("vw",1e9)):
        raise CDPError(f"复制按钮在视口外: x={x:.0f} y={y:.0f}")
    ws.command("Input.dispatchMouseEvent",{"type":"mouseMoved","x":x,"y":y})
    ws.command("Input.dispatchMouseEvent",{"type":"mousePressed","x":x,"y":y,"button":"left","clickCount":1})
    ws.command("Input.dispatchMouseEvent",{"type":"mouseReleased","x":x,"y":y,"button":"left","clickCount":1})

def _clipboard() -> str:
    if os.name!="nt": raise CDPError("剪贴板读取仅支持 Windows")
    # 不让 PowerShell 把文本写进 stdout：GBK/OEM 控制台输出经 UTF-8 解码会变
    # U+FFFD。改为在 PowerShell 里用 WinForms 取文本、写 UTF-8 无 BOM 临时文件，
    # Python 按 UTF-8 读文件，输出编码完全可控。
    import tempfile
    fd, path = tempfile.mkstemp(prefix="cdp-clip-", suffix=".txt")
    os.close(fd)
    ps = ("Add-Type -AssemblyName System.Windows.Forms; "
          "$t=[System.Windows.Forms.Clipboard]::GetText(); "
          "[IO.File]::WriteAllText('%s', $t, "
          "(New-Object Text.UTF8Encoding($false)))" % path.replace("'", "''"))
    error = None
    try:
        for exe in ("powershell", "pwsh"):
            try:
                r = subprocess.run(
                    [exe, "-NoProfile", "-STA", "-Command", ps],
                    capture_output=True, timeout=5,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                if r.returncode != 0:
                    error = r.stderr.decode("utf-8", "replace").strip()
                    continue
                with open(path, encoding="utf-8") as f:
                    return f.read().rstrip("\r\n")
            except (OSError, subprocess.SubprocessError) as exc:
                error = str(exc)
        raise CDPError(f"无法读取剪贴板: {error or 'PowerShell 不可用'}")
    finally:
        if os.path.exists(path):
            os.remove(path)

# read_reply 降级用的关键词（调用方在调 read_reply 前设置；空则不降级直接抛错）。
_READ_REPLY_KEYWORD = {"kw": "", "tail": 8000}

def read_reply(port: int, tab_id: str) -> str:
    """点最新一条助手回复的复制按钮，读剪贴板；三家 DOM 差异用兜底链处理。"""
    ws=_WebSocket(_ws_url(port,tab_id))
    try:
        # PowerShell 的 Set-Clipboard -Value '' 会因空字符串被当作 null 而报错退出。
        subprocess.run(["powershell","-NoProfile","-STA","-Command",
            "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Clipboard]::Clear()"],
            capture_output=True,timeout=5,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
        _click_copy(ws,_COPY_JS)
        deadline=time.monotonic()+3
        while time.monotonic()<deadline:
            value=_clipboard()
            if value: return value
            time.sleep(.15)
        raise CDPError("复制按钮已点击，但剪贴板没有取得回复文本")
    except CDPError:
        # 降级：复制按钮不可定位/剪贴板失败时，CDP 直读 DOM（2026-11-29 元宝页面验证）。
        kw = _READ_REPLY_KEYWORD.get("kw")
        if not kw:
            raise
        return read_dom_text(port, tab_id, kw, _READ_REPLY_KEYWORD.get("tail", 8000))
    finally: ws.close()

def read_dom_text(port: int, tab_id: str, keyword: str = "", tail: int = 8000) -> str:
    """CDP 直读 DOM innerText（不依赖复制按钮）。

    页面 body 含全部历史对话，用 keyword 最后一次出现的位置定位最新回复起点；
    keyword 为空时直接取尾部 tail 字符。用于 read_reply 复制按钮失败时的降级，
    以及 worker 超时后心跳查岗的自动捞回。
    """
    ws = _WebSocket(_ws_url(port, tab_id))
    try:
        text = _eval(ws, "document.body.innerText")
        if not isinstance(text, str):
            text = "" if text is None else str(text)
        if keyword:
            idx = text.rfind(keyword)
            if idx >= 0:
                text = text[idx:]
        if tail and len(text) > tail:
            text = text[-tail:]
        return text.strip()
    finally:
        ws.close()

def send_prompt(port: int, tab_id: str, text: str) -> None:
    """写入输入框并发送；各站点 DOM 差异用兜底链处理。

    输入框顺序：ProseMirror → #prompt-textarea → 最后一个可见 textarea → contenteditable
    发送按钮顺序：data-testid=send-button → aria-label(发送/发送消息/Send) → div.ds-button--primary
    都找不到时兜底派发 Enter 键。
    textarea 必须用原生 value setter 再派发 input，直接赋值 React 受控组件会覆盖。
    """
    if not isinstance(text, str) or not text.strip():
        raise ValueError("text 不能为空")
    ws = _WebSocket(_ws_url(port, tab_id))
    try:
        payload = json.dumps(text, ensure_ascii=False)
        box_kind = _eval(ws, f"""(() => {{
          const vis = (e) => {{
            if (!e) return false;
            const r = e.getBoundingClientRect();
            return r.width > 4 && r.height > 4;
          }};
          const pm = document.querySelector('div.ProseMirror[contenteditable="true"]');
          const pt = document.querySelector('#prompt-textarea');
          let ta = null;
          for (const e of document.querySelectorAll('textarea')) if (vis(e)) ta = e;
          const ce = [...document.querySelectorAll('[contenteditable="true"]')]
            .filter(vis).pop() || null;
          const box = [pm, pt, ta, ce].find((e) => e && vis(e));
          const kind = box === pm ? 'pm' : box === pt ? 'pt' : box === ta ? 'ta' : box ? 'ce' : '';
          if (!box) return 'NONE';
          box.focus();
          try {{ box.scrollIntoView({{block: 'center'}}); }} catch (e) {{}}
          // 先清空残留：textarea 直接置空，contenteditable 全选后删除。
          // 残留文字会让发送判定卡住（2026-11-29 Chrome 派发超时的根因）。
          if (kind === 'ta') {{
            const setter0 = Object.getOwnPropertyDescriptor(
              HTMLTextAreaElement.prototype, 'value').set;
            setter0.call(box, '');
            box.dispatchEvent(new Event('input', {{bubbles: true}}));
          }} else {{
            const sel0 = window.getSelection(), r0 = document.createRange();
            r0.selectNodeContents(box); sel0.removeAllRanges(); sel0.addRange(r0);
            document.execCommand('delete', false, null);
            box.dispatchEvent(new InputEvent('input', {{
              bubbles: true, inputType: 'deleteContentBackward'}}));
          }}
          if (kind === 'ta') {{
            const setter = Object.getOwnPropertyDescriptor(
              HTMLTextAreaElement.prototype, 'value').set;
            setter.call(box, {payload});
            box.dispatchEvent(new Event('input', {{bubbles: true}}));
          }} else {{
            const sel = window.getSelection(), range = document.createRange();
            range.selectNodeContents(box); sel.removeAllRanges(); sel.addRange(range);
            document.execCommand('insertText', false, {payload});
            box.dispatchEvent(new InputEvent('input', {{
              bubbles: true, inputType: 'insertText', data: {payload}}}));
          }}
          return kind;
        }})()""")
        if not box_kind or box_kind == "NONE":
            raise CDPError(
                "未找到输入框（ProseMirror / #prompt-textarea / textarea / contenteditable）")
        time.sleep(0.7)
        # z.ai/GLM：React 发送按钮不响应 JS .click()，必须用真实鼠标事件。
        hostname = str(_eval(ws, "location.hostname") or "")
        if "z.ai" in hostname:
            try:
                _click_copy(ws, r'''(() => {
                  const box = document.querySelector('textarea#chat-input');
                  const host = box && (box.closest('form') || box.parentElement.parentElement);
                  if (!host) return null;
                  const btn = [...host.querySelectorAll('button')]
                    .filter(b => { const r=b.getBoundingClientRect(); return r.width>4 && r.height>4; })
                    .at(-1);
                  return btn;
                })()''')
                sent = True
            except Exception:
                sent = False
        else:
          sent = _eval(ws, """(() => {
          const pick = (sel) => document.querySelector(sel);
          const cands = [
            pick('[data-testid="send-button"]'),
            pick('[aria-label="发送"]'),
            pick('[aria-label="发送消息"]'),
            pick('[aria-label="Send"]'),
            pick('div.ds-button--primary'),
            // z.ai/GLM：输入框容器里最后一个可见 button 是圆形 ↑ 发送键（无 aria-label）
            ...(location.hostname.includes('z.ai')
                ? [...document.querySelectorAll('textarea#chat-input')].flatMap(box => {
                    const host = box.closest('form,[class*="inputContainer"],[class*="chat-input"]') || box.parentElement;
                    if (!host) return [];
                    return [...host.querySelectorAll('button')]
                      .filter(e => { const r=e.getBoundingClientRect(); return r.width>4 && r.height>4; })
                      .reverse();
                  })
                : []),
          ];
          const b = cands.find((e) => e && !e.disabled &&
            !String(e.className || '').includes('disabled'));
          if (!b) return false;
          b.click();
          return true;
        })()""")
        if not sent:
            # 兜底：多数站点 Enter 即发送
            _eval(ws, """(() => {
              const box = document.querySelector('textarea') ||
                          document.querySelector('[contenteditable="true"]');
              if (!box) return false;
              box.focus();
              return true;
            })()""")
            for kind in ("keyDown", "keyUp"):
                ws.command("Input.dispatchKeyEvent", {
                    "type": kind, "key": "Enter", "code": "Enter",
                    "windowsVirtualKeyCode": 13, "nativeVirtualKeyCode": 13,
                })
    finally:
        ws.close()


# DeepSeek 的消息列表是虚拟滚动：屏幕上始终只有 5 条 .ds-message，旧节点会被回收，
# 且节点没有 data-message-id / data-testid / id。因此不能用数组下标当身份——
# 新回复出现后旧节点被回收，原先记下的下标会指向历史消息。
# 实测每条消息的父节点 data-virtual-list-item-key 稳定且唯一（助手为正整数，
# 用户为负整数；助手生成中短暂使用负 key，完成后切换为正式正整数 key）。
# 所以这里把该 key 直接作为 index 返回，后续所有定位都按这个稳定身份查找。
_ASSISTANT_NODES_JS = r'''(() => {
  const userSel = '[data-message-author-role="user"],[class*="ds-user-message"],' +
    '[class*="user-query"],[class*="user-message"]';
  const found = [];
  const add = (n) => {
    if (!n || found.includes(n)) return;
    if (n.closest(userSel) || n.querySelector(userSel)) return;
    if (n.classList.contains('d29f3d7d') || n.querySelector('.d29f3d7d')) return;
    found.push(n);
  };
  for (const selector of [
    '[data-message-author-role="assistant"]',
    '[data-message-author-role="model"]',
    '[data-test-id="model-response"]',
    '[data-testid*="model-response"]',
    'message-content'
  ]) {
    for (const n of document.querySelectorAll(selector)) add(n);
  }
  // DeepSeek：正文在 .ds-assistant-message-main-content，外层 .ds-message 才是消息容器。
  // 用户消息不含该正文节点，借此把用户提问彻底排除，且不会把正文 div 重复计入。
  for (const n of document.querySelectorAll('.ds-message')) {
    if (n.querySelector('.ds-assistant-message-main-content')) add(n);
  }
  for (const n of document.querySelectorAll('.ds-assistant-message-main-content')) {
    if (!n.closest('.ds-message')) add(n);
  }
  // ChatGPT 新版页面：一轮容器里同时装着用户消息和助手回复，而 actionRow（复制按钮行）
  // 只挂在助手那一支上。所以在 actionRow 的父容器里挑「不含用户消息、文本最长」的块
  // 当作助手消息节点（用户消息容器 class 含 user-message，借此排除）。
  for (const row of document.querySelectorAll('[class*="actionRow"]')) {
    const c = row.parentElement;
    if (!c) continue;
    let best = null, bestLen = 0;
    for (const el of c.querySelectorAll('div,article,section')) {
      // 新页面助手块内部可能嵌套用户引用，不能用 querySelector(userSel) 排除后代，
      // 只排除节点自身是用户块的情况；actionRow 挂在助手支上，父容器候选即助手正文。
      if (el.matches(userSel)) continue;
      if (el.closest('[class*="actionRow"]')) continue;
      const txt = (el.textContent || '').trim();
      // 必须是真正的助手行：含「ChatGPT 说」标记；排除升级 Plus 等带 actionRow 的广告块。
      if (!/ChatGPT\s*说/.test(txt)) continue;
      if (txt.length > bestLen) { best = el; bestLen = txt.length; }
    }
    if (best && !found.includes(best)) found.push(best);
  }
  // Grok：没有 data-message-author-role / actionRow，但有 grok-* class 的复制按钮。
  // 只把「按钮同层父容器文本含 Grok 但不含用户提问标记」的节点当助手回复。
  if (location.hostname.includes('grok.com')) {
    const grokUserSel = '[class*="user-message"],[data-testid="user-message"]';
    for (const b of document.querySelectorAll('button[class*="grok-"]')) {
      const lab = (b.getAttribute('aria-label') || '') + ' ' + (b.title || '');
      if (!/copy|复制/i.test(lab)) continue;
      let box = null;
      for (let p = b.parentElement, d = 0; p && d < 7; p = p.parentElement, d++) {
        const txt = (p.textContent || '').trim();
        if (!txt || txt.length < 2) continue;
        if (p.matches(grokUserSel)) break;
        if (/Grok/i.test(txt) && !/What is|你\\n/.test(txt)) { box = p; break; }
      }
      if (box && !found.includes(box)) found.push(box);
    }
  }
  // 元宝：助手回复正文在 .agent-chat__bubble__content，工具栏在 .agent-chat__conv--ai__toolbar。
  if (location.hostname.includes('yuanbao')) {
    for (const n of document.querySelectorAll('.agent-chat__bubble__content')) {
      // 排除用户提问气泡（--human）
      if (n.closest('[class*="conv--human"],[class*="bubble--human"]')) continue;
      if (!found.includes(n)) found.push(n);
    }
  }
  // z.ai/GLM：助手节点是 div[class*="message-<uuid>"]，用户节点带 user-message class。
  if (location.hostname.includes('z.ai')) {
    for (const n of document.querySelectorAll('[class*="message-"]')) {
      if (!n.matches('div')) continue;
      if (n.className.includes('user-message') || n.querySelector('.user-message')) continue;
      const txt = (n.textContent || '').trim();
      if (txt.length < 2) continue;
      if (!found.includes(n)) found.push(n);
    }
  }
  found.sort((a, b) =>
    (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1);
  // 同一条回复可能被 actionRow 分支和选择器分支重复捕获，按文本去重保留最后一个：
  // 数组位置 index 会被 probe_reply_state 复用，重复节点会让身份漂移、hasCopy 永远 false。
  const uniq = new Map();
  for (const n of found) uniq.set((n.textContent || n.innerText || '').trim().slice(0, 200), n);
  const nodes = [...uniq.values()];
  return nodes.map((node, pos) => {
    let vk = '';
    for (let a = node, d = 0; a && d < 6; d++, a = a.parentElement) {
      const k = a.getAttribute && a.getAttribute('data-virtual-list-item-key');
      if (k) { vk = k; break; }
    }
    const isDs = node.classList.contains('ds-message') && !!vk;
    const id = node.getAttribute('data-message-id') ||
      node.getAttribute('data-testid') || node.getAttribute('data-test-id') || node.id || '';
    const key = id || (vk ? 'vkey:' + vk : '') ||
      'text:' + (node.textContent || node.innerText || '').trim().slice(0, 120);
    const index = isDs && /^-?\d+$/.test(vk) ? parseInt(vk, 10) : pos;
    return {node, index, key, vk, isDs};
  });
})()'''

_ASSISTANT_SNAPSHOT_JS = r'''(() => {
  const nodes = (__NODES__);
  return nodes.map((n) => ({
    index: n.index, key: n.key, vk: n.vk, isDs: n.isDs,
    text: (n.node.textContent || n.node.innerText || '').trim().slice(0, 200)
  }));
})()'''.replace("__NODES__", _ASSISTANT_NODES_JS)


_SCROLL_PAGE_BOTTOM_JS = r'''(() => {
  // 找到页面主滚动容器（overflow:auto 且可滚动距离最大的那个），只滚这一个：
  // ChatGPT 是 .thread-scroll-container，DeepSeek 是最大的 .ds-virtual-list。
  // 不扫描/滚动其它容器，避免打乱虚拟列表节点身份。
  let box = null, best = 8;
  for (const e of document.querySelectorAll('div,main,section,ol,ul')) {
    if (e.clientHeight < 160) continue;
    const s = getComputedStyle(e);
    if (!/(auto|scroll)/.test(s.overflowY)) continue;
    const max = e.scrollHeight - e.clientHeight;
    if (max > best) { best = max; box = e; }
  }
  if (box) box.scrollTop = box.scrollHeight;
  try { window.scrollTo(0, document.body.scrollHeight); } catch (e) {}
  return {scrolled: !!box, top: box ? Math.round(box.scrollTop) : 0,
          target: box ? Math.round(box.scrollHeight - box.clientHeight) : 0};
})()'''


def scroll_page_bottom(port: int, tab_id: str) -> dict[str, Any]:
    """把页面主滚动容器滚到最下方（发送前 + 轮询中调用），使最新回复被渲染。"""
    ws = _WebSocket(_ws_url(port, tab_id), timeout=6)
    try:
        info: dict[str, Any] = {}
        last = None
        for _ in range(6):
            value = _eval(ws, _SCROLL_PAGE_BOTTOM_JS)
            if isinstance(value, dict):
                info = value
            time.sleep(0.2)
            top = info.get("top")
            if top == last or not info.get("scrolled"):
                break
            last = top
        return info
    finally:
        ws.close()


def _scroll_target_bottom_js(target_index: int) -> str:
    """把目标助手节点所在的滚动容器滚到最下方（只滚这一个容器）。"""
    index = int(target_index)
    return r'''(() => {
      const entry = (__NODES__).find((x) => x.index === __INDEX__);
      if (!entry) return {found: false};
      const node = entry.node;
      let box = null;
      for (let p = node.parentElement; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (/(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 8) {
          box = p;
          break;
        }
      }
      if (!box) return {found: true, box: false};
      const before = Math.round(box.scrollTop);
      // 设成极大值强制贴底；页面动态加载会让 scrollHeight 变大，需要重复追。
      box.scrollTop = box.scrollHeight;
      return {found: true, box: true, before: before,
              top: Math.round(box.scrollTop),
              target: Math.round(box.scrollHeight - box.clientHeight)};
    })()'''.replace("__NODES__", _ASSISTANT_NODES_JS).replace("__INDEX__", str(index))


def capture_assistant_snapshot(port: int, tab_id: str) -> list[dict[str, Any]]:
    """记录发送前已存在的 assistant 消息的稳定身份，用于隔离本轮新消息。"""
    ws = _WebSocket(_ws_url(port, tab_id), timeout=6)
    try:
        value = _eval(ws, _ASSISTANT_SNAPSHOT_JS)
        if not isinstance(value, list):
            raise CDPError("无法读取 assistant 消息快照")
        return value
    finally:
        ws.close()


def find_new_assistant_index(before: list[dict[str, Any]],
                             current: list[dict[str, Any]]) -> int | None:
    """只返回发送后新增的消息身份；绝不回退到历史最后一条。

    DeepSeek 虚拟列表会让数组下标失效，所以返回的是 data-virtual-list-item-key。
    生成中的临时负 key 会被忽略，等它切换为正式 key 再锁定目标。
    """
    old_keys = {str(item.get("key") or "") for item in before if item.get("key")}
    for item in current:
        key = str(item.get("key") or "")
        if not key or key in old_keys:
            continue
        if item.get("isDs") and str(item.get("vk") or "").startswith("-"):
            continue  # 生成中的临时 key，等待稳定身份
        return int(item["index"])
    return None


def find_latest_assistant_index(current: list[dict[str, Any]]) -> int | None:
    """取当前快照最后一条 assistant 节点——ChatGPT 单会话串行，页面最底部就是本轮回复。

    ChatGPT 虚拟列表滚动会回收节点、text 前缀 key 不稳定，key 差异会把旧消息误判为新增；
    它每个标签页只有一个会话、同一时刻只跑一单，所以最后一条必然是本轮回复。
    """
    if not current:
        return None
    return int(current[-1]["index"])


def _turn_copy_expression(target_index: int) -> str:
    """构造只在指定新 assistant 节点及其动作兄弟区内查找复制控件的表达式。"""
    index = int(target_index)
    if index < 0:
        raise ValueError("target_index 不能为负数")
    template = r'''(() => {
      const nodes = (__NODES__);
      // 按稳定身份（DeepSeek 为 data-virtual-list-item-key）定位，不依赖数组下标；
      // 找不到就返回 null，绝不退化成“最后一条历史消息”。
      const entry = nodes.find((x) => x.index === __INDEX__);
      if (!entry) return null;
      const node = entry.node;
      const visible = (e) => {
        if (!e) return false;
        const r = e.getBoundingClientRect(), s = getComputedStyle(e);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
      };
      const userSel = '[data-message-author-role="user"],[class*="ds-user-message"],' +
        '[class*="user-query"],[class*="user-message"]';
      const label = (e) => (
        (e.getAttribute('aria-label') || '') + ' ' +
        (e.getAttribute('title') || '') + ' ' +
        (e.getAttribute('data-testid') || '')
      ).trim();
      const good = (e) => {
        const text = label(e);
        if (/复制终止消息|复制代码|copy code/i.test(text)) return false;
        if (e.getAttribute('data-testid') === 'copy-turn-action-button') return true;
        // 元宝：复制按钮是 div，class 含 ToolbarCopy_copyIconWrap
        if (/ToolbarCopy_copyIconWrap/.test(String(e.className || ''))) return true;
        return /(^|\s)(copy|复制)(\s|$)|复制回答|复制消息/i.test(text);
      };
      const query = (root) => [...root.querySelectorAll('button,[role="button"],.ds-button,[class*="copyIconWrap"]')]
        .filter((e) => visible(e) && !e.disabled && e.getAttribute('aria-disabled') !== 'true');
      // 新版 ChatGPT 的 node 是整轮容器（含用户提问+助手回复），必须排除用户块内的
      // 复制按钮，否则复制到的是 prompt 原文而不是答案。
      let candidates = query(node).filter((e) => good(e) && !e.closest(userSel));
      if (candidates.length) return candidates[candidates.length - 1];

      // Gemini：复制控件在 message-actions 里，与正文 message-content 同父，不在正文子树内。
      // 退到最近的 model-response 容器里找（该容器只含本轮助手回复，不会误取用户或历史消息）。
      const scope = node.closest('model-response,[data-test-id="model-response"]');
      if (scope) {
        const inScope = query(scope).filter(good);
        if (inScope.length) return inScope[inScope.length - 1];
      }
      // 元宝：node 是 bubble__content，复制按钮在父级 conv--ai__toolbar 里
      const ybScope = node.closest('[class*="conv--ai"]') || node.parentElement;
      if (ybScope) {
        const inScope = query(ybScope).filter(good);
        if (inScope.length) return inScope[inScope.length - 1];
      }

      // DeepSeek：动作行是本轮 assistant 消息容器的兄弟节点，复制按钮为其中第一个可用按钮
      //（实测无 aria-label/title；/朗读|read aloud/ 之一是朗读，需排除）。
      const parent = node.parentElement;
      if (parent) {
        // ChatGPT 一轮容器里用户消息和助手回复并排，用户那一支也带自己的复制按钮，
        // 直接把兄弟行当动作行会复制到「自己问的话」。含用户消息的兄弟一律跳过。
        const row = [...parent.children].find((sib) =>
          sib !== node && !sib.contains(node) && !sib.matches(userSel) &&
          !sib.querySelector(userSel) &&
          sib.querySelector('[role="button"],button,.ds-button'));
        if (row) {
          const btns = query(row).filter((b) => !/朗读|read aloud/i.test(label(b)));
          const copyIcon = btns.find((b) =>
            (b.querySelector('svg path')?.getAttribute('d') || '').indexOf('M6.14929 4.02032') === 0);
          if (copyIcon) return copyIcon;
          if (btns.length) return btns[0];
        }
      }

      // ChatGPT/Gemini 的动作行可能是 assistant 节点更上层容器内的兄弟元素。
      for (let depth = 0, p = node.parentElement; p && depth < 3; depth++, p = p.parentElement) {
        const rows = [...p.querySelectorAll(
          '[class*="actionRow"],[class*="turn-actions"],[class*="message-actions"],[data-testid*="turn-actions"]'
        )];
        for (const row of rows) {
          if (row === node || row.contains(node) || node.contains(row) ||
              row.parentElement === node.parentElement || row.parentElement === p ||
              row.parentElement === node) {
            candidates = query(row).filter(good);
            if (candidates.length) return candidates[candidates.length - 1];
          }
        }
      }
      return null;
    })()'''
    return template.replace("__NODES__", _ASSISTANT_NODES_JS).replace("__INDEX__", str(index))


def probe_reply_state(port: int, tab_id: str, target_index: int) -> dict[str, Any]:
    """被动探测当前新回复是否仍在生成、以及它自己的复制动作是否可用。"""
    ws = _WebSocket(_ws_url(port, tab_id), timeout=6)
    try:
        expression = f'''(() => {{
          const visible = (e) => {{
            if (!e) return false;
            const r = e.getBoundingClientRect(), s = getComputedStyle(e);
            return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
          }};
          const controls = [...document.querySelectorAll(
            'button,[role="button"],[data-testid],[aria-label],[title],.ds-button'
          )].filter(visible);
          let generating = controls.some((e) => {{
            const attrs = [
              e.getAttribute('aria-label') || '', e.getAttribute('title') || '',
              e.getAttribute('data-testid') || '', e.innerText || ''
            ].join(' ');
            return /(stop\\s*generat|stop\\s*response|停止生成|停止回答|停止输出|停止响应)/i.test(attrs);
          }});
          const b = ({_turn_copy_expression(target_index)});
          const entry = ({_ASSISTANT_NODES_JS}).find((x) => x.index === {int(target_index)});
          // DeepSeek 的动作行（含复制按钮）只在生成结束后才出现，可据此判断仍在生成。
          if (entry && entry.isDs && !b) {{
            const p = entry.node.parentElement;
            const hasRow = p && [...p.children].some((sib) =>
              sib !== entry.node && sib.querySelector('[role="button"],button,.ds-button'));
            generating = !hasRow;
          }}
          return {{generating, hasCopy: !!(b && visible(b)), readyState: document.readyState}};
        }})()'''
        state = _eval(ws, expression)
        if not isinstance(state, dict):
            raise CDPError("无法读取本轮回复状态")
        return state
    finally:
        ws.close()


def _turn_text_expression(target_index: int) -> str:
    """按稳定身份读取本轮 assistant 节点正文，作为复制按钮失效时的兜底。"""
    index = int(target_index)
    return f'''(() => {{
      const entry = ({_ASSISTANT_NODES_JS}).find((x) => x.index === {index});
      if (!entry) return '';
      const node = entry.node;
      const body = node.querySelector('.ds-assistant-message-main-content') || node;
      return (body.innerText || body.textContent || '').trim();
    }})()'''


def read_glm_reply(port: int, tab_id: str) -> str:
    """GLM/z.ai 专用：直接读页面最后一个 .chat-assistant 的完整正文。

    z.ai 的 snapshot text 被截到 200 字符、index 与复制按钮错位（点到的常常是
    "思考过程"中间态），所以绕开 snapshot/复制按钮，直接取 DOM 完整文本。
    """
    ws = _WebSocket(_ws_url(port, tab_id), timeout=6)
    try:
        text = _eval(ws, r'''(() => {
          const nodes = [...document.querySelectorAll('.chat-assistant')];
          const n = nodes.at(-1);
          return n ? (n.textContent || '').trim() : '';
        })()''')
        return str(text or "").strip()
    finally:
        ws.close()


def read_reply_for_turn(port: int, tab_id: str, target_index: int) -> str:
    """仅复制指定的本轮 assistant 消息；不搜索或点击历史消息的复制按钮。"""
    ws = _WebSocket(_ws_url(port, tab_id))
    hostname = str(_eval(ws, "location.hostname") or "")
    # z.ai/GLM 绝对不能走真实鼠标点击：它的"思考过程"节点没有复制按钮，
    # _click_copy 会点错坐标、误开沙盒文件预览。无论谁调进来，一律纯 DOM 读。
    if "z.ai" in hostname:
        try:
            return read_glm_reply(port, tab_id)
        finally:
            ws.close()
    # 元宝页面节点链太深：把 DOM 元素跨 CDP 传回 Python 会报
    # "Object reference chain is too long"。改用 JS 内部点击 + 返回布尔。
    is_yuanbao = "yuanbao" in hostname
    try:
        if os.name != "nt":
            raise CDPError("剪贴板读取仅支持 Windows")
        # 滚动贴底放在锁外并行做：长回复的复制按钮常在视口外，
        # 只滚目标节点所在的容器，避免打乱虚拟列表其它节点。
        last_top = None
        stable = 0
        expr = _scroll_target_bottom_js(target_index)
        for _ in range(10):
            scroll = _eval(ws, expr)
            time.sleep(0.2)
            if not scroll or not scroll.get("box"):
                break
            top = scroll.get("top")
            if top == last_top:
                stable += 1
                if stable >= 2:
                    break
            else:
                stable = 0
            last_top = top
        try:
            # 跨进程互斥：清空 → 点复制 → 读回 这三步不拆，避免四个 worker 互相覆盖。
            with _clipboard_lock():
                # Set-Clipboard -Value '' 会把空串当 null 报错；用 WinForms 真正清空。
                clear = subprocess.run(
                    ["powershell", "-NoProfile", "-STA", "-Command",
                     "Add-Type -AssemblyName System.Windows.Forms; "
                     "[System.Windows.Forms.Clipboard]::Clear()"],
                    capture_output=True, timeout=5,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                if clear.returncode != 0:
                    raise CDPError("无法清空剪贴板，拒绝读取可能残留的旧回复")
                if is_yuanbao:
                    # JS 内部完成点击，只回布尔——避免深层 DOM 元素跨 CDP 序列化失败。
                    _eval(ws, r'''(() => {
                      const btns = [...document.querySelectorAll('[class*="ToolbarCopy_copyIconWrap"]')]
                        .filter(e => { const r=e.getBoundingClientRect(); return r.width>2 && r.height>2; });
                      const b = btns.at(-1);
                      if (!b) return false;
                      b.click();
                      return true;
                    })()''')
                else:
                    _click_copy(ws, _turn_copy_expression(target_index))
                deadline = time.monotonic() + 3
                while time.monotonic() < deadline:
                    value = _clipboard()
                    if value:
                        return value
                    time.sleep(0.15)
        except CDPError:
            pass
        # 虚拟列表滚动会让按钮短暂离开视口；复制失败时直接读本轮节点正文。
        text = _eval(ws, _turn_text_expression(target_index))
        if text and text.strip():
            return text.strip()
        raise CDPError("本轮复制控件不可用，且无法从 DOM 读取回复文本")
    finally:
        ws.close()


def activate_tab(port: int, tab_id: str) -> None:
    """通过 CDP HTTP 接口激活标签页；失败时明确报错。"""
    if not str(tab_id).strip():
        raise ValueError("tab_id 不能为空")
    url = f"http://127.0.0.1:{int(port)}/json/activate/{quote(str(tab_id), safe='')}"
    try:
        with urllib.request.urlopen(url, timeout=3) as response:
            response.read()
    except Exception as exc:
        raise CDPError(f"无法激活标签页 {tab_id}（端口 {port}）: {exc}") from exc


def wait_for_page_ready(port: int, tab_id: str, timeout: float = 20.0) -> None:
    """激活后等待页面进入 interactive/complete，避免页面尚未就绪时丢失输入。"""
    deadline = time.monotonic() + max(0.1, float(timeout))
    ws = _WebSocket(_ws_url(port, tab_id), timeout=5)
    try:
        while time.monotonic() < deadline:
            state = _eval(ws, "document.readyState")
            if state in ("interactive", "complete"):
                return
            time.sleep(0.25)
    finally:
        ws.close()
    raise CDPError(f"标签页 {tab_id} 在 {timeout:g}s 内未完成加载")
