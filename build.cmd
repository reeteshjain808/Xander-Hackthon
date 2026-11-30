@echo off
rem ---------------------------------------------------------------------------
rem  Insight Reports - packaged build
rem  Produces build\app (self-contained, win-x64: API + compiled Angular app)
rem  and build\InsightReports-win-x64.zip. Run from any folder: build.cmd
rem  Needs: .NET SDK 9, Node.js 20.19+ (npm).
rem ---------------------------------------------------------------------------
setlocal
set "ROOT=%~dp0"
set "OUT=%ROOT%build"
set "APP=%OUT%\app"

echo.
echo [1/4] Building the Angular frontend (production)...
pushd "%ROOT%frontend" || exit /b 1
if not exist node_modules (
  call npm ci || (popd & exit /b 1)
)
call npx ng build --configuration production || (popd & exit /b 1)
popd

echo.
echo [2/4] Publishing the API (Release, self-contained win-x64)...
if exist "%OUT%" rmdir /s /q "%OUT%"
dotnet publish "%ROOT%backend\ReportingDashboard.API\ReportingDashboard.API.csproj" -c Release -r win-x64 --self-contained true -p:DebugType=None -o "%APP%" || exit /b 1

echo.
echo [3/4] Adding the frontend and launcher...
xcopy "%ROOT%frontend\dist\frontend\browser\*" "%APP%\wwwroot\" /E /I /Y /Q >nul || exit /b 1
copy /Y "%ROOT%deploy\run.cmd" "%OUT%\run.cmd" >nul || exit /b 1
copy /Y "%ROOT%deploy\README.txt" "%OUT%\README.txt" >nul || exit /b 1
copy /Y "%ROOT%deploy\IIS-DEPLOYMENT.txt" "%OUT%\IIS-DEPLOYMENT.txt" >nul || exit /b 1
copy /Y "%ROOT%deploy\IIS-DEPLOYMENT.txt" "%APP%\IIS-DEPLOYMENT.txt" >nul || exit /b 1
if not exist "%APP%\logs" mkdir "%APP%\logs"
echo IIS writes startup errors here (stdout_*.log). > "%APP%\logs\README.txt"
if exist "%APP%\appsettings.Development.json" del /q "%APP%\appsettings.Development.json"

echo.
echo [4/4] Creating the zip...
rem Windows' own bsdtar (Git for Windows ships a GNU tar that cannot write zip files).
pushd "%OUT%" || exit /b 1
"%SystemRoot%\System32\tar.exe" -a -c -f InsightReports-win-x64.zip app run.cmd README.txt IIS-DEPLOYMENT.txt || (popd & exit /b 1)
popd

echo.
echo Build complete:
echo   Folder : %OUT%
echo   Zip    : %OUT%\InsightReports-win-x64.zip
echo   Start  : %OUT%\run.cmd
endlocal
