import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Download,
  Eye,
  EyeOff,
  Play,
  Trash2,
} from 'lucide-react';
import {
  AngleMode,
  evaluateExpression,
  formatRawNumber,
  formatWithGroups,
  HistoryItem,
} from './core/calcEngine';
import { AppContextMenu, ThemeMode } from './components/AppContextMenu';
import { CalculatorWindow, ViewMode } from './components/CalculatorWindow';
import { CppProjectView } from './components/CppProjectView';
import { ShortcutsView } from './components/ShortcutsView';
import { CPP_PROJECT_FILES } from './data/cppProjectFiles';
import { triggerZipDownload } from './utils/zipBuilder';

type AppTab = 'calculator' | 'cpp' | 'shortcuts';

interface PersistedSettings {
  viewMode: ViewMode;
  angleMode: AngleMode;
  themeMode: ThemeMode;
  showHistory: boolean;
  copyOnEnter: boolean;
  autoStart: boolean;
  pinned: boolean;
}

const STORAGE_SETTINGS_KEY = 'nlc_portable_settings_v1';
const STORAGE_HISTORY_KEY = 'nlc_history_v1';
const STORAGE_ANS_KEY = 'nlc_ans_v1';

const QUICK_TESTS = [
  { expr: '1250000 * 1.2', note: 'Разряды и копирование' },
  { expr: 'sin(30', note: 'Автозакрытие скобки' },
  { expr: '1000 + 15%', note: 'Проценты' },
  { expr: '2ans + pi', note: 'Память Ans + неявн. *' },
  { expr: '2^3^2', note: 'Степень справа налево' },
  { expr: 'log(8; 2) + 5!', note: 'Функции и факториал' },
];

const INITIAL_HISTORY: HistoryItem[] = [
  {
    id: 'seed-1',
    expression: '1000 + 15%',
    result: 1150,
    formatted: '1150',
    timestamp: Date.now() - 120000,
  },
  {
    id: 'seed-2',
    expression: 'ans / 4',
    result: 287.5,
    formatted: '287.5',
    timestamp: Date.now() - 60000,
  },
];

function loadSettings(): PersistedSettings {
  const defaults: PersistedSettings = {
    viewMode: 'scientific',
    angleMode: 'deg',
    themeMode: 'system',
    showHistory: true,
    copyOnEnter: false,
    autoStart: true,
    pinned: true,
  };

  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const themeMode: ThemeMode =
      parsed.themeMode === 'light' || parsed.themeMode === 'dark' || parsed.themeMode === 'system'
        ? parsed.themeMode
        : typeof parsed.darkMode === 'boolean'
          ? parsed.darkMode
            ? 'dark'
            : 'light'
          : 'system';
    return { ...defaults, ...parsed, themeMode };
  } catch {
    return defaults;
  }
}

function loadHistory(): HistoryItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
    if (!raw) return INITIAL_HISTORY;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : INITIAL_HISTORY;
  } catch {
    return INITIAL_HISTORY;
  }
}

function loadAns(): number {
  try {
    const raw = localStorage.getItem(STORAGE_ANS_KEY);
    if (!raw) return 287.5;
    const val = Number(raw);
    return Number.isFinite(val) ? val : 0;
  } catch {
    return 287.5;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('calculator');
  const [settings, setSettings] = useState<PersistedSettings>(loadSettings);
  const [history, setHistory] = useState<HistoryItem[]>(loadHistory);
  const [ans, setAns] = useState<number>(loadAns);
  const [expression, setExpression] = useState<string>('(1250 + 350) * 1.2');
  const [justCommitted, setJustCommitted] = useState<boolean>(false);
  const [appRunning, setAppRunning] = useState<boolean>(true);
  const [calcVisible, setCalcVisible] = useState<boolean>(true);
  const [trayMenuOpen, setTrayMenuOpen] = useState<boolean>(false);
  const [titleMenuOpen, setTitleMenuOpen] = useState<boolean>(false);
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches,
  );
  const [notesText, setNotesText] = useState<string>(
    'Заметка для проверки возврата фокуса:\nПри сворачивании калькулятора по NumLock (или F9) фокус автоматически возвращается в это поле.\nВсе настройки вида, углов (DEG/RAD/GRAD), истории, темы и выход вынесены в контекстное меню трея.',
  );

  const calcInputRef = useRef<HTMLInputElement | null>(null);
  const notesRef = useRef<HTMLTextAreaElement | null>(null);
  const desktopAreaRef = useRef<HTMLDivElement | null>(null);
  const calcShellRef = useRef<HTMLDivElement | null>(null);
  const [windowOffset, setWindowOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  } | null>(null);

  const handleTitlebarPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const area = desktopAreaRef.current;
    const shell = calcShellRef.current;
    if (!area || !shell) return;

    setTitleMenuOpen(false);
    setTrayMenuOpen(false);

    const areaRect = area.getBoundingClientRect();
    const shellRect = shell.getBoundingClientRect();
    const pad = 8;

    // Base (un-offset) rect of the calculator window
    const baseLeft = shellRect.left - windowOffset.x;
    const baseTop = shellRect.top - windowOffset.y;
    const minX = areaRect.left + pad - baseLeft;
    const maxX = Math.max(minX, areaRect.right - pad - shellRect.width - baseLeft);
    const minY = areaRect.top + pad - baseTop;
    const maxY = Math.max(minY, areaRect.bottom - pad - shellRect.height - baseTop);

    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: windowOffset.x,
      origY: windowOffset.y,
      minX,
      maxX,
      minY,
      maxY,
    };

    const onPointerMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const nextX = Math.min(d.maxX, Math.max(d.minX, d.origX + (ev.clientX - d.startX)));
      const nextY = Math.min(d.maxY, Math.max(d.minY, d.origY + (ev.clientY - d.startY)));
      setWindowOffset({ x: Math.round(nextX), y: Math.round(nextY) });
    };

    const onPointerUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }, [windowOffset.x, windowOffset.y]);

  // Track OS color scheme for "Системная" theme mode
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolvedDark =
    settings.themeMode === 'dark' || (settings.themeMode === 'system' && systemDark);

  // Sync Tailwind .dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (resolvedDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [resolvedDark]);

  // Persist portable settings & state in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(history));
    } catch {
      // Ignore storage quota errors
    }
  }, [history]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ANS_KEY, String(ans));
    } catch {
      // Ignore storage quota errors
    }
  }, [ans]);

  const toggleCalculatorWithFocus = useCallback(() => {
    if (!appRunning) return;
    setTrayMenuOpen(false);
    setTitleMenuOpen(false);
    setCalcVisible((prev) => {
      const next = !prev;
      if (next) {
        requestAnimationFrame(() => {
          const el = calcInputRef.current;
          if (el) {
            el.focus();
            el.select();
          }
        });
      } else {
        requestAnimationFrame(() => {
          notesRef.current?.focus();
        });
      }
      return next;
    });
  }, [appRunning]);

  const handleExitApp = useCallback(() => {
    setTrayMenuOpen(false);
    setTitleMenuOpen(false);
    setCalcVisible(false);
    setAppRunning(false);
    requestAnimationFrame(() => {
      notesRef.current?.focus();
    });
  }, []);

  const handleLaunchApp = useCallback(() => {
    setAppRunning(true);
    setCalcVisible(true);
    setTrayMenuOpen(false);
    setTitleMenuOpen(false);
    requestAnimationFrame(() => {
      calcInputRef.current?.focus();
    });
  }, []);

  // Global NumLock / F9 hook simulation (only active while app is running)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (activeTab !== 'calculator' || !appRunning) return;

      if (e.key === 'Escape' && (trayMenuOpen || titleMenuOpen)) {
        setTrayMenuOpen(false);
        setTitleMenuOpen(false);
        return;
      }

      // Shift+NumLock passes through natively; bare NumLock or F9 toggles calculator
      const isBareNumLock = (e.key === 'NumLock' || e.code === 'NumLock') && !e.shiftKey;
      const isFallbackToggle = e.key === 'F9' && !e.ctrlKey && !e.altKey && !e.metaKey;

      if (isBareNumLock || isFallbackToggle) {
        e.preventDefault();
        toggleCalculatorWithFocus();
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [activeTab, appRunning, trayMenuOpen, titleMenuOpen, toggleCalculatorWithFocus]);

  // Focus calculator input on initial load
  useEffect(() => {
    if (activeTab === 'calculator' && appRunning && calcVisible) {
      requestAnimationFrame(() => {
        calcInputRef.current?.focus();
      });
    }
  }, [activeTab, appRunning, calcVisible]);

  // Close open menus on outside click
  useEffect(() => {
    if (!trayMenuOpen && !titleMenuOpen) return;
    const onDocClick = () => {
      setTrayMenuOpen(false);
      setTitleMenuOpen(false);
    };
    window.addEventListener('click', onDocClick);
    return () => window.removeEventListener('click', onDocClick);
  }, [trayMenuOpen, titleMenuOpen]);

  const handleCommit = (exprToCommit: string): { ok: boolean; formatted: string } => {
    const res = evaluateExpression(exprToCommit, ans, settings.angleMode);
    if (res.status !== 'ok') {
      return { ok: false, formatted: '' };
    }
    setAns(res.value);
    const entry: HistoryItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      expression: exprToCommit,
      result: res.value,
      formatted: res.formatted,
      timestamp: Date.now(),
    };
    setHistory((prev) => [...prev, entry].slice(-100));
    return { ok: true, formatted: res.formatted };
  };

  const handleDownloadZip = () => {
    triggerZipDownload(
      CPP_PROJECT_FILES.map((f) => ({
        path: `NumLockCalc/${f.path}`,
        content: f.content,
      })),
      'NumLockCalc-cpp20-win32.zip',
    );
  };

  const loadSampleExpression = (sample: string) => {
    setActiveTab('calculator');
    setAppRunning(true);
    setCalcVisible(true);
    setJustCommitted(false);
    setExpression(sample);
    requestAnimationFrame(() => {
      const el = calcInputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(sample.length, sample.length);
      }
    });
  };

  const iniPreview = useMemo(() => {
    const viewCode =
      settings.viewMode === 'compact' ? 0 : settings.viewMode === 'standard' ? 1 : 2;
    const angleCode =
      settings.angleMode === 'deg' ? 0 : settings.angleMode === 'rad' ? 1 : 2;
    const themeCode =
      settings.themeMode === 'system' ? 0 : settings.themeMode === 'light' ? 1 : 2;
    return [
      '[General]',
      `ViewMode=${viewCode}`,
      `AngleMode=${angleCode}`,
      `ThemeMode=${themeCode}`,
      `ShowHistory=${settings.showHistory ? 1 : 0}`,
      `CopyOnEnter=${settings.copyOnEnter ? 1 : 0}`,
      '',
      '[Autostart]',
      `HKCU\\...\\Run\\NumLockCalc=${settings.autoStart ? '"NumLockCalc.exe" --tray' : '(отключён)'}`,
    ].join('\n');
  }, [settings]);

  return (
    <div className="min-h-screen flex flex-col bg-neutral-50 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100 transition-colors">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-neutral-200 dark:border-neutral-800 bg-white/90 dark:bg-neutral-950/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('calculator')}
            className="text-base font-bold tracking-tight text-neutral-900 dark:text-neutral-100 whitespace-nowrap shrink-0"
          >
            NumLock Calculator
          </button>

          {/* Zone 2: Concise single-line navigation links */}
          <nav aria-label="Основная навигация" className="flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('calculator')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'calculator'
                  ? 'border-blue-600 text-neutral-900 dark:text-neutral-100'
                  : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100'
              }`}
            >
              Калькулятор
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('cpp')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'cpp'
                  ? 'border-blue-600 text-neutral-900 dark:text-neutral-100'
                  : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100'
              }`}
            >
              Проект C++20
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('shortcuts')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'shortcuts'
                  ? 'border-blue-600 text-neutral-900 dark:text-neutral-100'
                  : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100'
              }`}
            >
              Клавиши
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleDownloadZip}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-neutral-900 hover:bg-neutral-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Скачать C++ (.zip)</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {activeTab === 'calculator' && (
          <div className="max-w-7xl mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6 items-start">
            {/* Left Column: Interactive Windows Desktop & Tray Simulator */}
            <section className="space-y-4 min-w-0">
              {/* Workspace Simulator Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-neutral-600 dark:text-neutral-400">
                  Вид, углы ({settings.angleMode.toUpperCase()}), история, тема и выход управляются из контекстного меню в трее
                </div>

                <div className="flex items-center gap-2">
                  {appRunning ? (
                    <>
                      <button
                        type="button"
                        onClick={toggleCalculatorWithFocus}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        {calcVisible ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Свернуть (NumLock / F9)</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>Вызвать (NumLock / F9)</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setTrayMenuOpen((v) => !v);
                        }}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        Меню трея
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={handleLaunchApp}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Запустить NumLockCalc.exe</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Simulated Windows 11 Desktop Canvas */}
              <div className="relative rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-200/60 dark:bg-[#111318] overflow-visible min-h-[560px] flex flex-col justify-between">
                {/* Background Window (demonstrates focus restoration when hiding to tray) */}
                <div ref={desktopAreaRef} className="p-5 sm:p-6 flex-1 relative flex flex-col">
                  <div className="max-w-lg rounded-lg border border-neutral-300/80 dark:border-neutral-800 bg-white/85 dark:bg-neutral-900/80 overflow-hidden">
                    <div className="px-3.5 py-2 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
                      <span>Расчётная заметка — фоновое окно</span>
                      <span>
                        {appRunning && calcVisible ? 'Позади калькулятора' : 'Активный фокус'}
                      </span>
                    </div>
                    <textarea
                      ref={notesRef}
                      value={notesText}
                      onChange={(e) => setNotesText(e.target.value)}
                      rows={5}
                      aria-label="Фоновое окно для проверки возврата фокуса"
                      className="w-full p-3.5 text-xs leading-6 bg-transparent text-neutral-700 dark:text-neutral-300 focus:outline-none resize-none"
                    />
                  </div>

                  {!appRunning && (
                    <div className="mt-6 max-w-lg rounded-lg border border-neutral-300/80 dark:border-neutral-800 bg-white/90 dark:bg-neutral-900/90 p-5 flex items-center justify-between gap-4">
                      <div className="space-y-0.5">
                        <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                          Программа закрыта
                        </div>
                        <div className="text-xs text-neutral-500 dark:text-neutral-400">
                          Процесс NumLockCalc.exe завершён, хук NumLock снят, иконка убрана из трея.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleLaunchApp}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Запустить</span>
                      </button>
                    </div>
                  )}

                  {/* Floating TopMost Calculator Window */}
                  {appRunning && (
                    <div
                      className={`mt-4 sm:mt-0 sm:absolute sm:inset-0 sm:p-6 flex items-center justify-center pointer-events-none transition-opacity duration-150 ${
                        calcVisible ? 'opacity-100' : 'opacity-0'
                      }`}
                    >
                      <div
                        ref={calcShellRef}
                        style={{
                          transform: `translate3d(${windowOffset.x}px, ${windowOffset.y}px, 0)`,
                        }}
                        className={
                          calcVisible
                            ? 'pointer-events-auto max-w-full'
                            : 'pointer-events-none max-w-full'
                        }
                      >
                        <CalculatorWindow
                          expression={expression}
                          onExpressionChange={setExpression}
                          ans={ans}
                          angleMode={settings.angleMode}
                          viewMode={settings.viewMode}
                          showHistory={settings.showHistory}
                          pinned={settings.pinned}
                          onTogglePin={() =>
                            setSettings((s) => ({ ...s, pinned: !s.pinned }))
                          }
                          copyOnEnter={settings.copyOnEnter}
                          history={history}
                          onCommit={handleCommit}
                          onHideToTray={() => {
                            setTitleMenuOpen(false);
                            setCalcVisible(false);
                            requestAnimationFrame(() => notesRef.current?.focus());
                          }}
                          inputRef={calcInputRef}
                          justCommitted={justCommitted}
                          onJustCommittedChange={setJustCommitted}
                          titleMenuOpen={titleMenuOpen}
                          onToggleTitleMenu={() => {
                            setTrayMenuOpen(false);
                            setTitleMenuOpen((v) => !v);
                          }}
                          boundaryRef={desktopAreaRef}
                          onTitlebarPointerDown={handleTitlebarPointerDown}
                          renderTitleMenu={({ maxHeight, menuRef }) => (
                            <AppContextMenu
                              menuRef={menuRef}
                              style={maxHeight ? { maxHeight: `${maxHeight}px` } : undefined}
                              calcVisible={calcVisible}
                              viewMode={settings.viewMode}
                              angleMode={settings.angleMode}
                              themeMode={settings.themeMode}
                              showHistory={settings.showHistory}
                              copyOnEnter={settings.copyOnEnter}
                              autoStart={settings.autoStart}
                              onToggleVisibility={toggleCalculatorWithFocus}
                              onSetViewMode={(mode) => {
                                setWindowOffset({ x: 0, y: 0 });
                                setSettings((s) => ({ ...s, viewMode: mode }));
                              }}
                              onSetAngleMode={(mode) =>
                                setSettings((s) => ({ ...s, angleMode: mode }))
                              }
                              onSetThemeMode={(theme) =>
                                setSettings((s) => ({ ...s, themeMode: theme }))
                              }
                              onToggleHistory={() => {
                                setWindowOffset({ x: 0, y: 0 });
                                setSettings((s) => ({ ...s, showHistory: !s.showHistory }));
                              }}
                              onToggleCopyOnEnter={() =>
                                setSettings((s) => ({ ...s, copyOnEnter: !s.copyOnEnter }))
                              }
                              onToggleAutoStart={() =>
                                setSettings((s) => ({ ...s, autoStart: !s.autoStart }))
                              }
                              onExit={handleExitApp}
                              onClose={() => {
                                setTitleMenuOpen(false);
                                requestAnimationFrame(() => calcInputRef.current?.focus());
                              }}
                            />
                          )}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Simulated Windows 11 Taskbar + System Tray */}
                <div className="relative h-11 px-4 rounded-b-xl border-t border-neutral-300/80 dark:border-neutral-800 bg-neutral-100/95 dark:bg-[#181818]/95 flex items-center justify-between text-xs select-none">
                  <div className="text-neutral-500 dark:text-neutral-400 truncate">
                    {!appRunning
                      ? 'NumLock Calculator не запущен'
                      : calcVisible
                        ? 'Окно поверх всех окон · Меню доступно у заголовка и в трее'
                        : 'Свёрнут в трей · Нажмите NumLock, F9 или иконку в трее справа'}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {appRunning ? (
                      <div className="relative flex items-center">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleCalculatorWithFocus();
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setTitleMenuOpen(false);
                            setTrayMenuOpen((v) => !v);
                          }}
                          title="ЛКМ — показать/скрыть · ПКМ — меню трея"
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md transition-colors ${
                            calcVisible
                              ? 'bg-blue-600/15 text-blue-700 dark:text-blue-300'
                              : 'hover:bg-neutral-200 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                          }`}
                        >
                          <Calculator className="w-3.5 h-3.5" />
                          <span className="font-medium">Трей</span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTitleMenuOpen(false);
                            setTrayMenuOpen((v) => !v);
                          }}
                          className="ml-1 px-2 py-1.5 rounded-md text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors"
                          title="Открыть контекстное меню трея"
                        >
                          Меню
                        </button>

                        {/* Simulated Native Tray Context Menu */}
                        {trayMenuOpen && (
                          <AppContextMenu
                            className="absolute right-0 bottom-11"
                            style={{ maxHeight: 'min(480px, calc(100vh - 5rem))' }}
                            calcVisible={calcVisible}
                            viewMode={settings.viewMode}
                            angleMode={settings.angleMode}
                            themeMode={settings.themeMode}
                            showHistory={settings.showHistory}
                            copyOnEnter={settings.copyOnEnter}
                            autoStart={settings.autoStart}
                            onToggleVisibility={toggleCalculatorWithFocus}
                            onSetViewMode={(mode) => {
                              setWindowOffset({ x: 0, y: 0 });
                              setSettings((s) => ({ ...s, viewMode: mode }));
                            }}
                            onSetAngleMode={(mode) =>
                              setSettings((s) => ({ ...s, angleMode: mode }))
                            }
                            onSetThemeMode={(theme) =>
                              setSettings((s) => ({ ...s, themeMode: theme }))
                            }
                            onToggleHistory={() => {
                              setWindowOffset({ x: 0, y: 0 });
                              setSettings((s) => ({ ...s, showHistory: !s.showHistory }));
                            }}
                            onToggleCopyOnEnter={() =>
                              setSettings((s) => ({ ...s, copyOnEnter: !s.copyOnEnter }))
                            }
                            onToggleAutoStart={() =>
                              setSettings((s) => ({ ...s, autoStart: !s.autoStart }))
                            }
                            onExit={handleExitApp}
                            onClose={() => setTrayMenuOpen(false)}
                          />
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleLaunchApp}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-medium transition-colors"
                      >
                        <Play className="w-3 h-3" />
                        <span>Запустить</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Quick Test Expressions Bar */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  Быстрая проверка возможностей парсера и редактора
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {QUICK_TESTS.map((item) => (
                    <button
                      key={item.expr}
                      type="button"
                      onClick={() => loadSampleExpression(item.expr)}
                      className="text-left px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:border-blue-500/60 dark:hover:border-blue-500/60 transition-colors"
                    >
                      <div className="font-mono text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                        {item.expr}
                      </div>
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                        {item.note}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Right Column: State Inspector, Portable INI & History */}
            <aside className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 divide-y divide-neutral-200 dark:divide-neutral-800">
              {/* Casio Ans Memory */}
              <div className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    Память Ans (Casio)
                  </h2>
                  <span className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                    Tab / Alt+A
                  </span>
                </div>
                <div className="font-mono text-xl font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums">
                  {formatWithGroups(formatRawNumber(ans))}
                </div>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  Обновляется только по Enter. Ввод +, -, *, /, ^ сразу после результата подставляет <span className="font-mono text-neutral-700 dark:text-neutral-300">ans</span> автоматически.
                </p>
              </div>

              {/* Portable Settings Toggles + Live INI Preview */}
              <div className="p-4 space-y-3">
                <h2 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Портативные настройки
                </h2>

                <div className="space-y-2 text-xs">
                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <span className="text-neutral-700 dark:text-neutral-300">
                      Копировать чистое число по Enter
                    </span>
                    <input
                      type="checkbox"
                      checked={settings.copyOnEnter}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, copyOnEnter: e.target.checked }))
                      }
                      className="rounded border-neutral-300 dark:border-neutral-700 accent-blue-600 w-4 h-4"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <span className="text-neutral-700 dark:text-neutral-300">
                      Автозапуск с Windows (--tray)
                    </span>
                    <input
                      type="checkbox"
                      checked={settings.autoStart}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, autoStart: e.target.checked }))
                      }
                      className="rounded border-neutral-300 dark:border-neutral-700 accent-blue-600 w-4 h-4"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <span className="text-neutral-700 dark:text-neutral-300">
                      Панель истории в окне
                    </span>
                    <input
                      type="checkbox"
                      checked={settings.showHistory}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, showHistory: e.target.checked }))
                      }
                      className="rounded border-neutral-300 dark:border-neutral-700 accent-blue-600 w-4 h-4"
                    />
                  </label>
                </div>

                <pre className="p-3 rounded-lg bg-neutral-100/90 dark:bg-neutral-950 font-mono text-[11px] leading-5 text-neutral-600 dark:text-neutral-400 overflow-x-auto">
                  {iniPreview}
                </pre>
              </div>

              {/* Calculation History Log */}
              <div className="p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    Журнал вычислений
                  </h2>
                  {history.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setHistory([])}
                      className="inline-flex items-center gap-1 text-[11px] text-neutral-500 hover:text-red-600 dark:text-neutral-400 dark:hover:text-red-400 transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Очистить</span>
                    </button>
                  )}
                </div>

                {history.length === 0 ? (
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 py-3">
                    Пока нет сохранённых расчётов. Нажмите Enter в калькуляторе, чтобы добавить запись.
                  </p>
                ) : (
                  <div className="max-h-56 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800/80 -mx-1">
                    {history.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => loadSampleExpression(item.expression)}
                        className="w-full px-2 py-2 flex items-center justify-between gap-3 text-left hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60 rounded transition-colors"
                      >
                        <span className="font-mono text-xs text-neutral-600 dark:text-neutral-400 truncate">
                          {item.expression}
                        </span>
                        <span className="font-mono text-xs font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums shrink-0">
                          = {formatWithGroups(item.formatted)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          </div>
        )}

        {activeTab === 'cpp' && (
          <CppProjectView onDownloadZip={handleDownloadZip} />
        )}

        {activeTab === 'shortcuts' && (
          <ShortcutsView onTryExpression={loadSampleExpression} />
        )}
      </main>
    </div>
  );
}
