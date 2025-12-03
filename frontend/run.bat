@echo off
setlocal

REM === Rutas de tus proyectos ===
set FRONTEND_DIR=C:\wa\frontend
set BACKEND_DIR=C:\wa\backend

REM === Verificaciones rápidas ===
if not exist "%FRONTEND_DIR%" (
  echo [ERROR] No existe la ruta de frontend: %FRONTEND_DIR%
  goto :end
)
if not exist "%BACKEND_DIR%" (
  echo [ERROR] No existe la ruta de backend: %BACKEND_DIR%
  goto :end
)

REM === Iniciar BACKEND en nueva ventana ===
pushd "%BACKEND_DIR%"
echo Iniciando BACKEND en %CD% ...
start "WA - Backend" cmd /k "node .\src\server.js"
popd

REM === Iniciar FRONTEND en nueva ventana ===
pushd "%FRONTEND_DIR%"
echo Iniciando FRONTEND en %CD% ...
start "WA - Frontend" cmd /k "npm start"
popd

echo Listo. Se abrieron dos ventanas: "WA - Backend" y "WA - Frontend".
goto :end

:end
endlocal
