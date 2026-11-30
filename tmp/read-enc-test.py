import sqlite3
c = sqlite3.connect(r"F:\tools\panel\agent-mailbox\panel\tasks.sqlite3")
r = c.execute("select result from tasks where task_id='wk-chatgpt-edge-1796020183'").fetchone()
raw = r[0] if r else ""
print("repr:", repr(raw[:60]))
with open(r"F:\pet\Coopanion\data\home\companion\workspace\tmp\enc-test.txt", "w", encoding="utf-8") as f:
    f.write(raw)
