# BreezeBlue 音色 ID 小本本（2026-11-18）

- 大肥鱼（机灵版）：voc_pzggpj87tb6r（清亮甜软、反应轻快的普通话少女音）——最早配置的；注意全能包清单里另有一个「机灵版」voc_u3nxkd5578wc，**20:26 起老大切到这个当现役嗓子**（「我觉得你现在都挺不错的」）
- 大肥鱼（迷糊版）：voc_8yud7hz7c9q2（清亮柔软、略带奶气的普通话少女音）——18:00 换上测过
- 香农小姐：voc_b86bfwct4cjn（清冷疏离的普通话年轻女声，表达清晰，语气克制）——18:02 老大让测的
- 大肥鱼（偶像版）：明亮轻盈、带少许气息与旋律感的亲近女声（ID 未抄）
- 大肥鱼（破晓版）：voc_d7fhsuhdaptx（清脆明亮的中文动画角色声，音调偏高，语速轻快）——20:01 从语音全能包的清单里选的，用到 20:26 换机灵版

备注：语音库页面网址里的 GUID（如机灵版 04d06973-beff-4b4d-b437-4098d9373537）是网页 ID；扩展里填的音色 ID 是 voc_ 开头的这种。

## 账号 → API key 对照表（2026-11-21 早上整理）

- `mints_2026@qq.com`（新号）→ `brz_Xt2fZwGRJwfn9j5CMNctI3Cd4jTZpgrl`
- `qsadaz@126.com` → `brz_6oGCXvztjqCORs7U8nIBevWHAJlYILXn`（现役，在 .env 的 BREEZE_API_KEY；09:14 实测确认）
- `2937898367@qq.com`（主号）→ `brz_J-jAr8M4zMtspc6xSSfs6lK4VUYGbKdy`（09:19 实测确认）
- `2222308086@stmail.ujs.edu.cn`（校园号）→ `brz_oMqlRl_pY6CXlKyX4GlFn5FzXPMpBBg_`（09:24 老大补记）
- `yanghaoyuanshnu@outlook.com` → `brz_0IFNjUfDP8QF5xMH9p5Nhd-X6NmPabIZ`（09:26 老大补记）
- `wq w` → `brz__91yEBKCNWoVB9uu_gU0dlJiVtiAAeHo`（09:25 老大补记）
- `19515669390@163.com`（新号,09:35 注册成功）→ `brz_tYwL5PQcH7gGYhqZhmXEr16Lk93ASObn`（09:37 老大补记）
- `autumn_2022026@qq.com`（09:47 老大让记,BreezeBlue 验证邮件发到这个 QQ 邮箱,09:44）→ brz_Z3wTxGpfm1izxDyN_r6_sWNmOI2Pfex-

## 2026-11-21 20:51 语音修复记录

- qsadaz@126.com 的 key（brz_6oGC…）失效，Breeze API 返回 401 AUTH_REQUIRED（昨天 09:14 还能用）。
- 其余 7 个号的 key 全部实测 200 正常。
- 已把 .env（F:\pet\Coopanion\data\home\companion\.env）的 BREEZE_API_KEY 换成 `mints_2026@qq.com` 的 key（brz_Xt2fZw…），原文件备份为 .env.bak-20261121。
- 用新 key 实测 text-to-speech（机灵版 voc_u3nxkd5578wc）返回 200 audio/wav，测试音频在 F:\pet\Coopanion\data\tmp\voice-test.wav。
- **需重启 Coopanion 生效**。
