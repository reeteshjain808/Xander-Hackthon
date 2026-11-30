@echo off
rem Starts the packaged Insight Reports build (API + web app on one port).
setlocal
cd /d "%~dp0app"

if "%ASPNETCORE_URLS%"=="" set "ASPNETCORE_URLS=http://localhost:5200"
if "%ASPNETCORE_ENVIRONMENT%"=="" set "ASPNETCORE_ENVIRONMENT=Production"

rem The demo accounts' password is never stored in the build. Supply it with the
rem Auth__DemoUserPassword environment variable, or type it when asked. Leave it
rem empty to keep the passwords already stored (hashed) in the database.
if "%Auth__DemoUserPassword%"=="" set /p "Auth__DemoUserPassword=Password for the demo accounts (Enter to keep the current one): "

echo.
echo Insight Reports is starting on %ASPNETCORE_URLS%  (Ctrl+C to stop)
echo Open %ASPNETCORE_URLS% in your browser and sign in, e.g. as demo.admin
echo.
ReportingDashboard.API.exe
endlocal
