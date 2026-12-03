@echo off
rem Runs the ibc built for this machine, from sdk\bin\<target>\: `ibc run ...`, `ibc view`. Nothing to
rem install first. setup.cmd puts ibc on PATH and installs the compilers.
rem No parenthesised blocks: a folder name such as "template (1)" would end one early.
setlocal
set "IBC_ARCH=%PROCESSOR_ARCHITECTURE%"
rem A 32-bit host process sees x86; the machine's own architecture is then in PROCESSOR_ARCHITEW6432.
if defined PROCESSOR_ARCHITEW6432 set "IBC_ARCH=%PROCESSOR_ARCHITEW6432%"
set "IBC_TARGET="
if /i "%IBC_ARCH%"=="AMD64" set "IBC_TARGET=x86_64-pc-windows-msvc"
if /i "%IBC_ARCH%"=="ARM64" set "IBC_TARGET=aarch64-pc-windows-msvc"
if not defined IBC_TARGET echo ibc: no build for Windows on %IBC_ARCH%, only for AMD64 and ARM64 1>&2 & exit /b 1
set "IBC_EXE=%~dp0sdk\bin\%IBC_TARGET%\ibc.exe"
if not exist "%IBC_EXE%" echo ibc: "%IBC_EXE%" is missing, detected Windows on %IBC_ARCH%; get sdk\ back with setup.cmd update 1>&2 & exit /b 1
if not defined IBC_VIEWER_DIR set "IBC_VIEWER_DIR=%~dp0sdk\viewer"
"%IBC_EXE%" %*
exit /b %ERRORLEVEL%
