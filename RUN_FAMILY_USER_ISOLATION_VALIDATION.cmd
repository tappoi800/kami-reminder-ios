@echo off
setlocal EnableExtensions
cd /d "%~dp0"

echo ============================================================
echo Kami Reminder - family user isolation validation
echo ============================================================
echo.

echo [1/5] Installing locked dependencies...
call npm ci
if errorlevel 1 goto :failed

echo.
echo [2/5] Installing Playwright WebKit...
call npx playwright install webkit
if errorlevel 1 goto :failed

echo.
echo [3/5] Applying local D1 migrations...
call npm run db:migrate:local
if errorlevel 1 goto :failed

echo.
echo [4/5] Running lint, typecheck, tests, build, and E2E...
call npm run check
if errorlevel 1 goto :failed

echo.
echo [5/5] Running Worker, D1, and PWA smoke tests...
call npm run smoke
if errorlevel 1 goto :failed

echo.
echo ============================================================
echo SUCCESS: All family user isolation checks passed.
echo ============================================================
pause
exit /b 0

:failed
echo.
echo ============================================================
echo FAILED: Check the first error shown above.
echo Do not merge to main or deploy to production.
echo ============================================================
pause
exit /b 1
