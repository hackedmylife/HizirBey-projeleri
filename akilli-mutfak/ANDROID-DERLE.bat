@echo off
setlocal
cd /d "%~dp0"
where java >nul 2>&1 || (echo Java 17 kurulu olmali. Android Studio JDK 17 kullanin. & pause & exit /b 1)
where gradle >nul 2>&1 || (echo Gradle 8.9 PATH icinde bulunamadi. README dosyasindaki Android Studio veya GitHub Actions yontemini kullanin. & pause & exit /b 1)
if not defined ANDROID_HOME if not defined ANDROID_SDK_ROOT if not exist "android\local.properties" if exist "%LOCALAPPDATA%\Android\Sdk" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
call gradle -p android assembleDebug
if errorlevel 1 (echo APK derlemesi basarisiz. Yukaridaki hatayi kontrol edin. & pause & exit /b 1)
if not exist "android\app\build\outputs\apk\debug\app-debug.apk" (echo APK bulunamadi. & pause & exit /b 1)
copy /Y "android\app\build\outputs\apk\debug\app-debug.apk" "Hizir-Bey-Akilli-Mutfak-v0.5.3-debug.apk" >nul
if errorlevel 1 (echo APK kopyalanamadi. & pause & exit /b 1)
echo APK hazir: Hizir-Bey-Akilli-Mutfak-v0.5.3-debug.apk
pause
