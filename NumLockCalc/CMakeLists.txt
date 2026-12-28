cmake_minimum_required(VERSION 3.20)
project(NumLockCalc LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Статический CRT -> один портативный exe без VC++ Redistributable
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

add_executable(NumLockCalc WIN32
    src/main.cpp
    src/core/calc_engine.cpp
    src/platform/system.cpp
    res/app.rc
)

target_include_directories(NumLockCalc PRIVATE src)

target_compile_definitions(NumLockCalc PRIVATE
    UNICODE
    _UNICODE
    WIN32_LEAN_AND_MEAN
    NOMINMAX
    WINVER=0x0A00
    _WIN32_WINNT=0x0A00
)

if(MSVC)
    target_compile_options(NumLockCalc PRIVATE /utf-8 /W4)
    # Манифест уже встроен через res/app.rc
    target_link_options(NumLockCalc PRIVATE /MANIFEST:NO)
elseif(MINGW)
    target_compile_options(NumLockCalc PRIVATE -Wall -Wextra)
    target_link_options(NumLockCalc PRIVATE -municode -static -static-libgcc -static-libstdc++)
endif()

target_link_libraries(NumLockCalc PRIVATE
    comctl32
    dwmapi
    shell32
    user32
    gdi32
    gdiplus
    advapi32
)
