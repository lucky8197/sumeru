@echo off
chcp 65001 >nul
title Sumeru - Dev
cd /d "%~dp0"
if not exist node_modules (
  echo 请先运行 pnpm install 安装依赖
  pause
  exit /b 1
)
call pnpm exec tauri dev
pause
