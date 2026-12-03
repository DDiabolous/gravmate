@echo off
chcp 65001 >nul
"%~dp0runtime\node.exe" "%~dp0resources\cli.mjs" %*
