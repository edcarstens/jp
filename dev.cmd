@echo off
call "%~dp0npm.cmd" run dev -- --host 127.0.0.1 --port 5175 --strictPort
