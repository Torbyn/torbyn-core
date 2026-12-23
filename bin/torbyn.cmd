@echo off
setlocal
set "NODE_OPTIONS="
set "NODE_PATH="
set "OPENSSL_CONF="
set "NODE_V8_COVERAGE="
set "NODO="
for %%i in (node.exe) do set "NODO=%%~$PATH:i"
if not defined NODO echo No encuentro node.exe en el PATH.
if not defined NODO exit /b 1
"%NODO%" "%~dp0torbyn.js" %*
exit /b %errorlevel%
