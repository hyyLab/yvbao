# -*- coding: utf-8 -*-
"""主控派活工具（v0.8，2026-11-27）。

设计原则：主控不干等。
  - 派活一律 --bg：每个任务起一个独立后台进程，自己轮询到出结果，写独立结果文件。
  - 主控发完立刻返回，手头干别的，随时用 --status 查库（读一次 SQLite，毫秒级）。
  - 谁到 REVIEW 就 --collect 取回复，标 COMPLETED。

用法：
    python dispatch_task.py --list
    python dispatch_task.py --available [--json]     # 运行时探测可用 agent
    python dispatch_task.py <agent_id> "<prompt>" --bg [--wait=300]
    python dispatch_task.py --status
    python dispatch_task.py --collect <task_id>
    python dispatch_task.py --harvest [--json]   # 心跳兜底：补收卡住/超时任务的网页回复

agent_id: chatgpt-edge / gemini / chatgpt-chrome / deepseek / grok / yuanbao（AGENTS 字典动态可扩展）
结果文件：tmp\\dispatch-<task_id>.txt   （一行 STATE + 一行结果）
"""
import json
import os
import subprocess
import sys
import time

PYTHON = r"E:\Tools\Anaconda\envs\xiuxian\python.exe"
PANEL_PATH = r"F:\tools\panel\agent-mailbox"
DB_PATH = r"F:\tools\panel\agent-mailbox\panel\tasks.sqlite3"
TMP_DIR = r"F:\pet\Coopanion\data\home\companion\workspace\tmp"

# 按项目阶段配等待时长（2026-11-29 老大定思路：PLAN 思考型长等，REVIEW/DEBATE 博弈最长）。
STAGE_WAIT_SECONDS = {
    "PLAN": 480,
    "CODE": 600,
    "REVIEW": 900,
    "DEBATE": 900,
    "FINAL_REVIEW": 300,
}
DEFAULT_WAIT_SECONDS = 240

# 页面「生成中」标志（出现说明还在生成，超时也不该捞）。
GENERATING_MARKERS = ("停止生成", "停止回答", "正在生成", "生成中", "Stop generating")


def wait_seconds_for_stage(stage):
    return STAGE_WAIT_SECONDS.get((stage or "").strip().upper(), DEFAULT_WAIT_SECONDS)


def _is_generating(text):
    return any(m in (text or "") for m in GENERATING_MARKERS)


def _find_tab_for_agent(port, agent_id):
    """按 agent 的 tab_match 关键词找 tab，返回 tab dict 或 None。"""
    sys.path.insert(0, PANEL_PATH)
    import panel.cdp_read as cr
    patterns = [str(x).casefold().rstrip(".") for x in AGENTS[agent_id].get("tab_match", [])]
    for t in cr.list_tabs(port):
        host = (t.get("url", "").split("/")[2].split(":")[0].casefold().rstrip(".")
                if "//" in t.get("url", "") else "")
        if any(host == p or host.endswith("." + p) for p in patterns):
            return t
    return None


def try_collect_on_timeout(agent_id, task_id):
    """worker 超时后先 CDP 直读页面：有正文→写结果文件返回 'REVIEW'；生成中/无内容→None。

    2026-11-29 元宝/GPT 两次超时验证：页面其实已生成完，只是 worker 等待窗口太短。
    """
    try:
        sys.path.insert(0, PANEL_PATH)
        import panel.cdp_read as cr
        cfg = AGENTS[agent_id]
        port = int(cfg["cdp_port"])
        tab = _find_tab_for_agent(port, agent_id)
        if not tab:
            return None
        text = cr.read_dom_text(port, tab["id"])
        if not text or _is_generating(text):
            return None
        with open(out_path(task_id), "w", encoding="utf-8") as f:
            f.write("STATE=REVIEW\n")
            f.write(text)
        return "REVIEW"
    except Exception:
        return None


AGENTS = {
    "chatgpt-edge": {
        "id": "chatgpt-edge", "name": "ChatGPT", "channel": "web",
        "cdp_port": 9222, "tab_match": ["chatgpt.com"],
    },
    "gemini": {
        "id": "gemini", "name": "Gemini", "channel": "web",
        "cdp_port": 9222, "tab_match": ["gemini.google.com"],
    },
    "chatgpt-chrome": {
        "id": "chatgpt-chrome", "name": "ChatGPT-DPI", "channel": "web",
        "cdp_port": 9223, "tab_match": ["chatgpt.com"],
    },
    "deepseek": {
        "id": "deepseek", "name": "DeepSeek", "channel": "web",
        "cdp_port": 9222, "tab_match": ["deepseek.com"],
    },
    "grok": {
        "id": "grok", "name": "Grok", "channel": "web",
        "cdp_port": 9222, "tab_match": ["grok.com"],
    },
    "yuanbao": {
        "id": "yuanbao", "name": "元宝", "channel": "web",
        "cdp_port": 9222, "tab_match": ["yuanbao.tencent.com"],
    },
    "glm": {
        "id": "glm", "name": "GLM", "channel": "web",
        "cdp_port": 9222, "tab_match": ["chat.z.ai"],
    },
}


def panel_active_ids():
    """读面板 config 的 panel_active——用户在「Agent 管理」页添加/移除的列表。

    代码层面限制主控只能派给已添加的 agent；移除的即使浏览器还开着也不派。
    读不到配置时返回 None（不限制，兼容面板未配置的环境）。
    """
    config_path = os.path.join(PANEL_PATH, "panel", "config.json")
    try:
        import json
        with open(config_path, encoding="utf-8") as f:
            cfg = json.load(f)
        active = cfg.get("panel_active")
        return set(active) if isinstance(active, list) else None
    except Exception:
        return None


def out_path(task_id):
    return os.path.join(TMP_DIR, "dispatch-%s.txt" % task_id)


def before_keys_path(task_id):
    """发送前助手快照的 key 集合（sidecar，不改 tasks 表 schema）。"""
    return os.path.join(TMP_DIR, "dispatch-%s.before.json" % task_id)


def save_before_keys(task_id, snapshot):
    """worker/send_only 发送前落快照 key；失败不阻断派活。"""
    try:
        keys = sorted({str(x.get("key") or "") for x in (snapshot or []) if x.get("key")})
        with open(before_keys_path(task_id), "w", encoding="utf-8") as f:
            json.dump({"keys": keys}, f, ensure_ascii=False)
    except Exception:
        pass


def load_before_keys(task_id):
    """harvest 读取发送前 key 集合；无文件/损坏时返回 None（老任务走弱约束兜底）。"""
    try:
        path = before_keys_path(task_id)
        if not os.path.exists(path):
            return None
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        keys = data.get("keys")
        return set(str(k) for k in keys) if isinstance(keys, list) else None
    except Exception:
        return None


def probe_available():
    """v0.6：运行时探测每个 agent 是否有唯一匹配的标签页（只读，不派活）。"""
    sys.path.insert(0, PANEL_PATH)
    import panel.cdp_read as cr
    rows = []
    for aid, cfg in AGENTS.items():
        port = int(cfg["cdp_port"])
        patterns = [str(x).strip().casefold().rstrip(".")
                    for x in cfg.get("tab_match", []) if str(x).strip()]
        row = {"id": aid, "name": cfg.get("name", aid), "port": port,
               "match": ", ".join(patterns), "state": "OFF", "detail": ""}
        try:
            tabs = cr.list_tabs(port)
        except Exception as exc:  # noqa: BLE001
            row["state"] = "OFF"
            row["detail"] = "cdp-down: %s" % type(exc).__name__
            rows.append(row)
            continue
        hits = []
        for tab in tabs:
            host = (tab.get("url", "").split("/")[2].split(":")[0].casefold().rstrip(".")
                    if "//" in tab.get("url", "") else "")
            for p in patterns:
                if host == p or host.endswith("." + p):
                    hits.append(tab)
                    break
        if len(hits) == 1:
            row["state"] = "OK"
            row["detail"] = hits[0].get("title", "")[:60]
        elif len(hits) > 1:
            row["state"] = "AMBIG"
            row["detail"] = "%d tabs match" % len(hits)
        else:
            row["detail"] = "no-tab"
        rows.append(row)
    return rows


def show_available(as_json=False):
    rows = probe_available()
    if as_json:
        print(json.dumps(rows, ensure_ascii=False))
        return
    for r in rows:
        print("%-15s %-6s port=%-5s match=%-20s %s" %
              (r["id"], r["state"], r["port"], r["match"], r["detail"]))


def send_only(agent_id, prompt, task_id):
    """只发不收：把 prompt 送进网页，不等待、不复制、不读回复。

    用于 z.ai/GLM 这类"发完就走"的 agent——网页自己处理，主控不收回复。
    落 SENT 状态到 tasks 表，dispatch_log 记"已发送，未读取回复"。
    """
    import sqlite3
    sys.path.insert(0, PANEL_PATH)
    import panel.cdp_read as cr

    st, res = "RUNNING", "已发送，未读取回复（心跳补收）"
    try:
        cfg = AGENTS[agent_id]
        port = int(cfg["cdp_port"])
        patterns = [str(x).casefold().rstrip(".") for x in cfg.get("tab_match", [])]
        tab = None
        for t in cr.list_tabs(port):
            host = (t.get("url", "").split("/")[2].split(":")[0].casefold().rstrip(".")
                    if "//" in t.get("url", "") else "")
            if any(host == p or host.endswith("." + p) for p in patterns):
                tab = t
                break
        if not tab:
            raise RuntimeError("未找到匹配标签页: %s" % ", ".join(patterns))
        cr.activate_tab(port, tab["id"])
        cr.wait_for_page_ready(port, tab["id"], timeout=15)
        cr.scroll_page_bottom(port, tab["id"])
        save_before_keys(task_id, cr.capture_assistant_snapshot(port, tab["id"]))
        cr.send_prompt(port, tab["id"], prompt)
    except Exception as e:  # noqa: BLE001
        st = "FAILED"
        res = "只发失败：%s: %s" % (type(e).__name__, e)

    # 落库（tasks + dispatch_log）
    c = sqlite3.connect(DB_PATH, timeout=10)
    try:
        now = time.strftime("%Y-%m-%dT%H:%M:%S")
        # 新任务发送成功 → 同 agent 之前的 RUNNING 任务视为未发出，标 FAILED
        # （避免 harvest 把同一条回复误收给多个历史任务）
        if st == "RUNNING":
            c.execute("update tasks set status='FAILED', result='被新任务取代（未实际发出）', updated_at=? "
                      "where agent_id=? and status='RUNNING' and task_id<>?", (now, agent_id, task_id))
        c.execute("insert or replace into tasks(task_id,agent_id,prompt,status,result,created_at,updated_at) "
                  "values(?,?,?,?,?,?,?)",
                  (task_id, agent_id, prompt, st, res, now, now))
        from datetime import datetime, timezone
        c.execute("insert into dispatch_log(created_at,agent_id,task_content,reply_content,action,status) "
                  "values(?,?,?,?,?,?)",
                  (datetime.now(timezone.utc).isoformat(), agent_id, prompt, "",
                   "已发送，未读取回复", "发送成功" if st == "RUNNING" else "失败"))
        c.commit()
    finally:
        c.close()
    with open(out_path(task_id), "w", encoding="utf-8") as f:
        f.write("STATE=%s\n" % st)
        f.write(res)


def worker(agent_id, prompt, task_id, wait):
    """后台进程里跑：派出去，轮询到出结果，落结果文件。"""
    res, st = "", "RUNNING"
    try:
        sys.path.insert(0, PANEL_PATH)
        import panel.main as m
        a = m.CdpAdapter(AGENTS[agent_id], lambda *_: None)
        a.send_task(task_id, prompt)
        deadline = time.time() + wait
        while time.time() < deadline:
            st = a.status.get(task_id) or "RUNNING"
            if st in ("REVIEW", "FAILED", "CANCELLED", "BLOCKED"):
                break
            time.sleep(2)
        res = a.results.get(task_id) or ""
        # 超时收敛（2026-11-29 设计定稿）：超时≠失败。保持 RUNNING + [TIMEOUT_PENDING] 标记，
        # 心跳 harvest 继续扫这条任务；网页真答完了就收 REVIEW，UI 停了才由主控判死。
        if st == "RUNNING" and not res:
            # 超时≠失败：先 CDP 直读页面，正文已生成完就直接收（2026-11-29）。
            rescued = try_collect_on_timeout(agent_id, task_id)
            if rescued == "REVIEW":
                st, res = "REVIEW", (a.results.get(task_id) or "")
                if not res:
                    with open(out_path(task_id), encoding="utf-8") as f:
                        content = f.read()
                    res = content.partition("\n")[2]
            else:
                st = "RUNNING"
                res = "[TIMEOUT_PENDING] worker 等待 %ss 超时；网页可能仍在生成，等待心跳查岗" % wait
            # daemon 线程随 worker 退出而死，tasks 表仍是 RUNNING → 主动落库，
            # 让 harvest 能扫到这条任务。
            try:
                import sqlite3
                conn = sqlite3.connect(DB_PATH, timeout=10)
                conn.execute("update tasks set status='RUNNING', result=?, updated_at=? where task_id=?",
                             (res, time.strftime("%Y-%m-%dT%H:%M:%S"), task_id))
                conn.commit()
                conn.close()
            except Exception:
                pass
    except Exception as e:  # noqa: BLE001
        st = "ERROR"
        res = "%s: %s" % (type(e).__name__, e)
    with open(out_path(task_id), "w", encoding="utf-8") as f:
        f.write("STATE=%s\n" % st)
        f.write(res)


def dispatch_blocking(agent_id, prompt, wait):
    task_id = "wk-%s-%d" % (agent_id, int(time.time()))
    worker(agent_id, prompt, task_id, wait)
    with open(out_path(task_id), encoding="utf-8") as f:
        content = f.read()
    head, _, res = content.partition("\n")
    print("%s LEN=%d TASK=%s" % (head, len(res), task_id))
    print("HEAD=%s" % res[:120].encode("ascii", "replace").decode())


def dispatch_bg(agent_id, prompt, wait):
    task_id = "wk-%s-%d" % (agent_id, int(time.time() * 1000))
    path = out_path(task_id)
    if os.path.exists(path):
        os.remove(path)
    with open(path + ".log", "w", encoding="utf-8") as log:
        subprocess.Popen(
            [PYTHON, __file__, "--worker", agent_id, prompt,
             "--taskid=%s" % task_id, "--wait=%d" % wait],
            stdout=log, stderr=subprocess.STDOUT,
        )
    print("DISPATCHED=%s TASK=%s OUT=%s" % (agent_id, task_id, path))


def dispatch_send_only_bg(agent_id, prompt):
    task_id = "wk-%s-%d" % (agent_id, int(time.time() * 1000))
    path = out_path(task_id)
    if os.path.exists(path):
        os.remove(path)
    with open(path + ".log", "w", encoding="utf-8") as log:
        subprocess.Popen(
            [PYTHON, __file__, "--send-only-worker", agent_id, prompt,
             "--taskid=%s" % task_id],
            stdout=log, stderr=subprocess.STDOUT,
        )
    print("DISPATCHED_SEND_ONLY=%s TASK=%s OUT=%s" % (agent_id, task_id, path))


def show_status():
    render_panel()
    import sqlite3
    c = sqlite3.connect(DB_PATH, timeout=10)
    rows = list(c.execute(
        "select task_id, agent_id, status, "
        "length(coalesce(result, '')), updated_at "
        "from tasks order by rowid desc limit 30"))
    c.close()
    if not rows:
        print("NO_TASKS")
        return
    for tid, agent, st, ln, up in rows:
        print("%-6s %-38s %-10s LEN=%-4d %s" % (agent, tid, st, ln, up or ""))


def collect(task_id):
    import sqlite3
    c = sqlite3.connect(DB_PATH, timeout=10)
    row = c.execute(
        "select agent_id, status, prompt, coalesce(result, '') from tasks "
        "where task_id = ?", (task_id,)).fetchone()
    if not row:
        print("NOT_FOUND %s" % task_id)
        c.close()
        return
    agent, st, prompt, res = row
    print("AGENT=%s STATE=%s LEN=%d" % (agent, st, len(res)))
    print("---")
    # 不再截到 2000 字符：数据库里是全文，长回复（元宝 3000+）必须完整输出，
    # 否则看起来像"截断"，实际只是显示层截了。
    print(res)

    # worker 卡住时 dispatch_log 的 reply 一直是空的；--collect 拿到回复后
    # 回写调度日志，保证日志页与 tasks 表同步。
    # dispatch_log 没有 task_id 字段，用 agent_id + prompt 精确匹配（prompt 唯一）。
    # 不要求 status=REVIEW（worker 卡住时可能仍是 RUNNING），但排除失败/取消——
    # 那些 result 是错误信息，不该当回复写进日志页。
    if res and st not in ("FAILED", "CANCELLED", "BLOCKED"):
        log = c.execute(
            "select id, status from dispatch_log where agent_id=? and task_content=? "
            "order by id desc limit 1", (agent, prompt or "")).fetchone()
        if log:
            log_id, log_status = log
            c.execute(
                "update dispatch_log set reply_content=?, action=?, status=? where id=?",
                (res, "已收到回复，待主控验收", "已回复", log_id))
            c.commit()
            print("DISPATCH_LOG_SYNCED id=%d" % log_id)
        else:
            # worker 卡在创建 log 之前（或老任务没 log）：补建一条，保证日志页能看到
            from datetime import datetime, timezone
            now = datetime.now(timezone.utc).isoformat()
            c.execute(
                "insert into dispatch_log(created_at,agent_id,task_content,reply_content,action,status) "
                "values(?,?,?,?,?,?)",
                (now, agent, prompt or "", res, "已收到回复，待主控验收", "已回复"))
            c.commit()
            print("DISPATCH_LOG_CREATED agent=%s task=%s" % (agent, task_id))
    c.close()


def _harvest_target(cr, port, tab_id, agent_id, prompt, snap, before_keys):
    """按 agent 定制定位本轮回复节点。返回 (target, strategy)。"""
    def fresh(item):
        # before_keys 存在时只认新增节点；老任务无 key 时走弱约束。
        if before_keys is None:
            return True
        return str(item.get("key") or "") not in before_keys

    def ready(item, require_copy=True):
        st = cr.probe_reply_state(port, tab_id, int(item["index"]))
        if st.get("generating"):
            return False
        return (not require_copy) or bool(st.get("hasCopy"))

    if agent_id in ("chatgpt-edge", "chatgpt-chrome"):
        # 回归初始逻辑：只用 prompt 前 24 字匹配快照，不再叠加 fresh() 过滤。
        # before_keys 的 key 漂移会误杀本轮回复（老大 2026-11-28 审阅定案）。
        needle = prompt.strip()[:24]
        for item in snap:
            if needle and needle in str(item.get("text") or ""):
                return item, "needle"
        return None, "needle"

    if agent_id == "deepseek":
        for item in reversed(snap):
            if not item.get("isDs"):
                continue
            vk = str(item.get("vk") or "")
            if not vk.isdigit() or int(vk) <= 0:   # 负 vk = 生成中临时 key
                continue
            if fresh(item) and ready(item, require_copy=False):
                return item, "deepseek"
        return None, "deepseek"

    if agent_id == "gemini":
        for item in reversed(snap):
            if fresh(item) and ready(item, require_copy=True):
                return item, "gemini"
        return None, "gemini"

    if agent_id == "grok":
        # Grok 的复制按钮 aria-label 不匹配 good()，hasCopy 永远 false；只看 !generating。
        for item in reversed(snap):
            if fresh(item) and ready(item, require_copy=False):
                return item, "grok"
        return None, "grok"

    if agent_id == "yuanbao":
        # 元宝快照 text 不含 prompt，没有 needle 可用。
        # 只用 before_keys 差集定位本轮新增节点；没有可靠差集时宁可不收，
        # 也不能 reversed(snap) 取最新一条——那会把别的任务回复串进来。
        if before_keys is None:
            return None, "yuanbao-no-baseline"
        candidates = [item for item in snap if fresh(item) and ready(item, require_copy=True)]
        if len(candidates) != 1:
            return None, "yuanbao-ambiguous"
        return candidates[0], "yuanbao"

    # 通用兜底：倒序找最后一条已完成的回复
    for item in reversed(snap):
        if fresh(item) and ready(item, require_copy=True):
            return item, "generic"
    return None, "generic"


def harvest(as_json=False):
    render_panel()
    """心跳兜底：扫卡住/超时的任务，去网页补收回复并落库。

    只处理终态失败任务（FAILED/CANCELLED/BLOCKED/ERROR）且 result 是错误信息或空；
    不碰 RUNNING（worker 可能还活着）、不碰 REVIEW/COMPLETED（已经收过了）。
    """
    import sqlite3
    sys.path.insert(0, PANEL_PATH)
    import panel.cdp_read as cr

    c = sqlite3.connect(DB_PATH, timeout=10)
    rows = list(c.execute(
        "select task_id, agent_id, prompt, status, coalesce(result,'') from tasks "
        "where status in ('FAILED','CANCELLED','BLOCKED','ERROR') "
        "   or (agent_id='glm' and status='RUNNING') "
        "   or (status='RUNNING' and coalesce(result,'')='') "
        "   or (status='RUNNING' and coalesce(result,'') like '[TIMEOUT_PENDING]%') "
        "order by rowid desc limit 20"))
    c.close()

    out = []
    for task_id, agent_id, prompt, old_st, old_res in rows:
        cfg = AGENTS.get(agent_id)
        before_keys = None
        if not cfg or not prompt:
            continue
        # 跳过已有真实回复的；允许错误信息 + SENT 的"已发送，未读取回复"通过
        placeholders = ("CDP 派发失败", "TimeoutError", "RuntimeError", "ERROR", "只发失败", "已发送，未读取回复", "[待确认]", "[TIMEOUT_PENDING]")
        if old_res and not old_res.startswith(placeholders):
            continue
        try:
            port = int(cfg["cdp_port"])
            tabs = cr.list_tabs(port)
            patterns = [str(x).casefold().rstrip(".") for x in cfg.get("tab_match", [])]
            tab = None
            for t in tabs:
                host = (t.get("url", "").split("/")[2].split(":")[0].casefold().rstrip(".")
                        if "//" in t.get("url", "") else "")
                if any(host == p or host.endswith("." + p) for p in patterns):
                    tab = t
                    break
            if not tab:
                continue
            cr.scroll_page_bottom(port, tab["id"])
            strategy = agent_id  # glm 特殊分支沿用旧标记
            if agent_id == "glm":
                # z.ai 快照文本截到 200 字、index 与复制按钮错位——直接读 DOM 全文
                reply = cr.read_glm_reply(port, tab["id"])
            else:
                snap = cr.capture_assistant_snapshot(port, tab["id"])
                before_keys = load_before_keys(task_id)
                target, strategy = _harvest_target(
                    cr, port, tab["id"], agent_id, prompt, snap, before_keys)
                if target is None:
                    continue
                reply = cr.read_reply_for_turn(port, tab["id"], int(target["index"]))
            if not reply:
                continue
            # 无 before_keys 的老任务走弱约束兜底，可能抓到别的任务已收走的回复；
            # 若同 agent 另一条 REVIEW 任务的结果与本次完全一致，视为串轮，跳过。
            if before_keys is None:
                check = sqlite3.connect(DB_PATH, timeout=10)
                try:
                    dup = check.execute(
                        "select 1 from tasks where agent_id=? and status='REVIEW' "
                        "and task_id<>? and result=? limit 1",
                        (agent_id, task_id, reply)).fetchone()
                finally:
                    check.close()
                if dup:
                    continue
        except Exception:
            continue

        # 抓到了：更新 tasks + 回写 dispatch_log
        # GLM 一定是超长任务：第一次抓多半是半成品，必须等连续两次内容一致才落定。
        c = sqlite3.connect(DB_PATH, timeout=10)
        now = time.strftime("%Y-%m-%dT%H:%M:%S")
        if agent_id == "glm":
            prev = c.execute("select result from tasks where task_id=?", (task_id,)).fetchone()
            prev_text = (prev[0] or "") if prev else ""
            is_pending = prev_text.startswith("[待确认]")
            prev_reply = prev_text[len("[待确认]"):] if is_pending else ""
            if reply == prev_reply and is_pending:
                # 连续两次一样 → 稳定了，落定为 REVIEW
                final_status, final_result = "REVIEW", reply
            else:
                # 第一次或还在变长 → 保持 FAILED + 待确认标记，下次心跳再抓
                final_status, final_result = "FAILED", "[待确认]" + reply
            c.execute("update tasks set status=?, result=?, updated_at=? where task_id=?",
                      (final_status, final_result, now, task_id))
            log_action = "心跳补收，待主控验收" if final_status == "REVIEW" else "心跳补收中，内容未稳定"
            log_status = "已回复" if final_status == "REVIEW" else "进行中"
            log_reply = reply if final_status == "REVIEW" else ""
        else:
            final_status = "REVIEW"
            c.execute("update tasks set status='REVIEW', result=?, updated_at=? where task_id=?",
                      (reply, now, task_id))
            log_action, log_status, log_reply = "心跳补收，待主控验收", "已回复", reply
        log = c.execute(
            "select id from dispatch_log where agent_id=? and task_content=? "
            "order by id desc limit 1", (agent_id, prompt)).fetchone()
        if log:
            c.execute("update dispatch_log set reply_content=?, action=?, status=? where id=?",
                      (log_reply, log_action, log_status, log[0]))
        else:
            from datetime import datetime, timezone
            c.execute(
                "insert into dispatch_log(created_at,agent_id,task_content,reply_content,action,status) "
                "values(?,?,?,?,?,?)",
                (datetime.now(timezone.utc).isoformat(), agent_id, prompt, log_reply,
                 log_action, log_status))
        c.commit()
        c.close()
        out.append({"task_id": task_id, "agent": agent_id, "old_status": old_st,
                    "chars": len(reply), "result": reply[:80], "new_status": final_status,
                    "action": "PENDING_STABLE" if final_status == "FAILED" else "HARVESTED",
                    "strategy": strategy,
                    "before_keys": len(before_keys) if (before_keys is not None) else None})

    if as_json:
        print(json.dumps(out, ensure_ascii=False))
    else:
        if not out:
            print("NO_STALE_REPLY")
        for r in out:
            print("%s=%s agent=%s old=%s→%s len=%d preview=%s" %
                  (r.get("action", "HARVESTED"), r["task_id"], r["agent"],
                   r["old_status"], r.get("new_status", "REVIEW"),
                   r["chars"], r["result"].replace("\n", " ")[:60]))


def render_panel():
    """心跳刷新 mc-flow 账本面板：调插件的渲染脚本重出 HTML。失败不影响主流程。"""
    try:
        import subprocess
        renderer = r"F:\pet\coopanion-source-upload\data\extensions\cortico-world-mcflow-local\src\render-panel.mjs"
        out = r"F:\pet\Coopanion\data\home\companion\data\mcflow-panel.html"
        r = subprocess.run(["node", renderer, out], capture_output=True, timeout=20)
        if r.returncode == 0:
            print("panel refreshed")
        else:
            print("panel render failed: %s" % r.stderr.decode("utf-8", "replace")[-200:])
    except Exception as e:
        print("panel render skipped: %s" % e)


def main():
    args = sys.argv[1:]
    if "--help" in args or "-h" in args:
        print(__doc__)
        return
    if not args or args[0] == "--list":
        for k, v in AGENTS.items():
            print("%-15s port=%s match=%s" % (k, v["cdp_port"], v["tab_match"][0]))
        return

    if args[0] == "--status":
        show_status()
        return
    if args[0] == "--available":
        show_available(as_json="--json" in args)
        return
    if args[0] == "--collect":
        if len(args) < 2:
            print("NEED_TASK_ID")
            return
        collect(args[1])
        return
    if args[0] == "--harvest":
        harvest(as_json="--json" in args)
        return

    is_worker = "--worker" in args
    is_send_only_worker = "--send-only-worker" in args
    positional = []
    for a_ in args:
        if a_ in ("--worker", "--send-only-worker", "--bg", "--send-only"):
            continue
        if a_.startswith("--"):
            continue
        positional.append(a_)

    background = "--bg" in args
    wait, task_id = 300, None
    for a_ in args:
        if a_.startswith("--wait="):
            wait = max(5, min(900, int(a_.split("=", 1)[1])))
        elif a_.startswith("--taskid="):
            task_id = a_.split("=", 1)[1]

    agent_id = positional[0] if positional else None
    prompt = positional[1] if len(positional) > 1 else None
    for a_ in args:
        if a_.startswith("--prompt-file="):
            with open(a_.split("=", 1)[1], encoding="utf-8") as fh:
                prompt = fh.read()

    if agent_id not in AGENTS:
        print("STATE=BAD_AGENT known=%s" % ",".join(AGENTS))
        return
    if prompt is None:
        print("STATE=NO_PROMPT")
        return

    # 主控派活前校验：面板「Agent 管理」页移除的 agent 不允许派，即使端口还开着。
    # 面板 id 与派活 id 不同名，按端口+域名映射后再比对。
    if not is_worker:
        PANEL_TO_DISPATCH = {
            "chatgpt": "chatgpt-edge", "web-agent": "gemini", "scnet": "chatgpt-chrome",
            "deepseek": "deepseek", "grok": "grok", "yuanbao": "yuanbao",
            "glm": "glm",
        }
        active = panel_active_ids()
        if active is not None:
            allowed = {PANEL_TO_DISPATCH.get(x, x) for x in active}
            if agent_id not in allowed:
                print("STATE=AGENT_NOT_IN_PANEL agent=%s allowed=%s" %
                      (agent_id, ",".join(sorted(allowed))))
                return

    if is_send_only_worker:
        send_only(agent_id, prompt, task_id)
        return
    if is_worker:
        worker(agent_id, prompt, task_id, wait)
        return
    if "--send-only" in args:
        dispatch_send_only_bg(agent_id, prompt)
        return
    if background:
        dispatch_bg(agent_id, prompt, wait)
        return
    dispatch_blocking(agent_id, prompt, wait)


if __name__ == "__main__":
    main()