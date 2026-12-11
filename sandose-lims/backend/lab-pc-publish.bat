@echo off
REM Run this on the lab PC, from the backend folder, after Node is installed.
REM Requires: lis-bridge writing to C:\lis-bridge\Result
cd /d %~dp0
for /f "usebackq tokens=1,* delims==" %%A in ("lab-pc.publish.env") do (
  if not "%%A"=="" if not "%%A:~0,1%"=="#" set "%%A=%%B"
)
echo Publishing Result lines to %RABBITMQ_URL%
call npm run bridge:publish
