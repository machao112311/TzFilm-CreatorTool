#!/bin/zsh
# 双击启动 machao-CreatorTool，会自动打开浏览器。
# 这个终端窗口开着，看板就一直在后台刷新；关掉窗口或按 Ctrl+C，看板就停了。
cd "$(dirname "$0")" || exit 1
printf '\033]0;machao-CreatorTool\007'
exec python3 -I server.py --open
