# Tailscale 组网（2026-11-30 晚建成）

## 已完成
- 两台 Windows 机器入网，账号 hyyLab（hyylab.github 登录）：
  - 本机（跑 Coopanion 的）：desktop-lnrdm2v，IP 100.119.83.7，客户端装在 E:\Tailscale\（tailscale.exe）
  - 另一台电脑（原以为云服务器，实为家里第二台电脑）：desktop-5sp9k0h，IP 100.67.7.68，账号 TR，SSH 免密：`ssh -i C:\Users\Haoyuan\.ssh\id_ed25519_tr TR@192.168.137.180`
- 安装方式：官网 pkgs.tailscale.com 下 tailscale-setup-latest.exe（走代理 7897），本机直接装；远程机 scp 传过去 + SSH 静默安装（/quiet /norestart）+ `tailscale login` 拿授权链接给老大点。
- 连通性验证：`tailscale ping 100.67.7.68` → 直连 6ms（局域网），中继走 DERP ams。
- 137.180 认知修正：它不是云服务器！是老大另一台 Windows 电脑，挂在本机热点（192.168.137.x）下当算力节点。之前笔记里「hotspot subnet」我读岔了。

## 待办
- 手机装 Tailscale（老大自己装，登同账号）——23:32 反馈登不上，待排查（国内访问 login.tailscale.com 可能被卡，手机需走代理）。
- 可选：管理台关 key expiry（默认 180 天重登）；CLI 无此命令，只能网页管理台关。
- 可选：自建国内 DERP 节点（官方中继走阿姆斯特丹，慢）。

## 用途
- 出门用手机访问家里两台电脑（SSH/RDP/网页），不用公网端口映射。
- tailscale 网内 IP 固定（100.x），设备间互通，只有账号内设备能进。
