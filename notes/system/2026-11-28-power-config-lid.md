# 2026-11-28 系统级修改记录:笔记本"只关屏当机箱跑"电源配置

> 老大 02:36 要求:系统级修改必须写进工作区、放重要位置。本文件即该记录。
> 机器:笔记本(支持 S0 现代待机),电源方案"平衡"(SCHEME_BALANCED)。

## 目的

让笔记本合盖/熄屏后继续跑任务(主机模式),微信、桌宠、后台进程不断。

## 实际改动(2026-11-28 02:36–02:38)

> **2026-11-29 03:33 已回滚**：老大要求恢复，睡眠超时改回、合盖动作改回睡眠。
> **2026-11-30 02:16 再次回滚（当前状态）**：老大要求恢复，睡眠超时改回 10800 秒、合盖动作改回 1（睡眠），管理员权限写入并验证（AC/DC 均 0x00000001）。

| 设置 | 命令 | 改前(插电) | 改后(插电) |
|---|---|---|---|
| 睡眠超时(交流) | `powercfg /change standby-timeout-ac 0` | 10800 秒(180 分钟) | **0 = 从不睡眠** |
| 合盖动作(交流+直流) | `powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0` + dc 版(需管理员,用 Start-Process -Verb RunAs 执行) | 默认睡眠 | **0 = 不采取操作** |

- 电池侧未动:睡眠仍为 900 秒(15 分钟)、合盖直流也设了 0(用电池合盖也不睡)——注意用电池合盖跑会耗电,建议插电用。
- 显示关闭超时未动(插电 10800 秒,够用;熄屏本身无害)。
- 休眠超时插电本来就是 0,未动。

## 回滚方法

```powershell
powercfg /change standby-timeout-ac 10800
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 1   # 1=睡眠
powercfg /setdcvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 1
powercfg /setactive SCHEME_CURRENT
```

## 验证结果

- `powercfg /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE` → 交流索引 0x00000000(从不)✅
- 合盖动作 LIDACTION 在普通权限下查询被隐藏(该设置默认隐藏),已用管理员权限写入并 setactive 生效;UI 里"选择关闭盖子的功能"页可肉眼复核。
- 注意:此机器是 S0 现代待机(无 S3),若以后在 UI 里点"睡眠"仍会真睡——只是"空闲自动睡眠"和"合盖"被禁了。

## 遗留提醒

- 合盖散热:笔记本合盖长时间跑任务散热变差,建议留缝或外接屏开盖用。
- 以后若装了新的电源方案或 Windows 大更新,这两项可能被重置,用上面的查询命令复查即可。
