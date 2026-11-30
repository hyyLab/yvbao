# 派活控制台乱码 bug（2026-11-28 记录）

## 现象
- 用 dispatch_task.py 派活时，prompt 里的中文经过 PowerShell 控制台传输后变成乱码（GBK 被按 UTF-8 解读或反之）
- 实例：给元宝发 CodeBuddy 报告全文时，元宝收到的正文中文全花，但结构/代码引用/数据表仍可辨认
- DeepSeek 那次收到的是好的（回复正常引用了内容）——说明不是每次都坏，与内容/路径有关

## 已知规避
- 派活前设 `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $env:PYTHONIOENCODING='utf-8'`（quickstart 第 3 节有写）
- 但设置后仍可能出现乱码（元宝那次就是），说明问题在传输链路更深处（可能是 CDP 注入或剪贴板环节）
- 元宝表示乱码不影响它的判断（能看懂结构），但存档前建议修

## 待查
- 具体是哪个环节坏的：PowerShell 参数传递 / CDP Runtime.evaluate / 剪贴板写入
- 老大说先不修，记录在案
