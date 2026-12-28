import { useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderTree, Terminal } from 'lucide-react';
import { CPP_PROJECT_FILES } from '../data/cppProjectFiles';

interface CppProjectViewProps {
  onDownloadZip: () => void;
}

const BUILD_CMD = `cmake -B build -G "Visual Studio 17 2022" -A x64\ncmake --build build --config Release`;

export function CppProjectView({ onDownloadZip }: CppProjectViewProps) {
  const [selectedPath, setSelectedPath] = useState<string>(CPP_PROJECT_FILES[0].path);
  const [copiedFile, setCopiedFile] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const activeFile =
    CPP_PROJECT_FILES.find((f) => f.path === selectedPath) ?? CPP_PROJECT_FILES[0];

  const handleCopyFile = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
    } catch {
      // Ignore clipboard permission errors in restricted iframes
    }
    setCopiedFile(true);
    window.setTimeout(() => setCopiedFile(false), 1400);
  };

  const handleCopyBuild = async () => {
    try {
      await navigator.clipboard.writeText(BUILD_CMD);
    } catch {
      // Ignore clipboard permission errors
    }
    setCopiedCmd(true);
    window.setTimeout(() => setCopiedCmd(false), 1400);
  };

  const lines = activeFile.content.replace(/\n$/, '').split('\n');

  return (
    <div className="max-w-7xl mx-auto px-6 py-8 space-y-6">
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-neutral-200 dark:border-neutral-800">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
            Портативный проект C++20 и Win32 API
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Статический CRT (/MT) · без внешних зависимостей · один исполняемый файл · Per-Monitor DPI v2
          </p>
        </div>
        <button
          type="button"
          onClick={onDownloadZip}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 self-start md:self-auto"
        >
          <Download className="w-4 h-4" />
          <span>Скачать весь проект (.zip)</span>
        </button>
      </div>

      {/* Build Command Strip */}
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <Terminal className="w-4 h-4 text-neutral-500 dark:text-neutral-400 mt-1 shrink-0" />
          <div className="min-w-0 space-y-1">
            <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
              Сборка в один портативный exe (MSVC / Visual Studio 2022)
            </div>
            <pre className="font-mono text-xs text-neutral-900 dark:text-neutral-100 overflow-x-auto leading-5">
              {BUILD_CMD}
            </pre>
          </div>
        </div>
        <button
          type="button"
          onClick={handleCopyBuild}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
        >
          {copiedCmd ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Скопировано</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Копировать команды</span>
            </>
          )}
        </button>
      </div>

      {/* File Explorer + Code Viewer */}
      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6 items-start">
        <nav
          aria-label="Файлы проекта C++20"
          className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-2 text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            <FolderTree className="w-4 h-4 text-neutral-500" />
            <span>NumLockCalc/</span>
          </div>
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
            {CPP_PROJECT_FILES.map((file) => {
              const isSelected = file.path === activeFile.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`w-full text-left px-4 py-3 transition-colors flex flex-col gap-0.5 ${
                    isSelected
                      ? 'bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'hover:bg-neutral-50 dark:hover:bg-neutral-800/60 text-neutral-800 dark:text-neutral-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 font-mono text-xs font-medium truncate">
                    <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
                    <span className="truncate">{file.path}</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 dark:text-neutral-400 pl-5.5 line-clamp-1">
                    {file.summary}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden min-w-0">
          <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="font-mono text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                {activeFile.path}
              </div>
              <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                {activeFile.summary} · {lines.length} строк
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyFile}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors whitespace-nowrap shrink-0"
            >
              {copiedFile ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Скопировано</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Копировать файл</span>
                </>
              )}
            </button>
          </div>

          <div className="overflow-x-auto max-h-[620px] overflow-y-auto bg-neutral-50/70 dark:bg-[#141414]">
            <table className="w-full border-collapse font-mono text-xs leading-5">
              <tbody>
                {lines.map((line, i) => (
                  <tr
                    key={i}
                    className="hover:bg-neutral-200/40 dark:hover:bg-neutral-800/40"
                  >
                    <td className="select-none text-right pr-4 pl-4 py-0.5 text-neutral-400 dark:text-neutral-600 tabular-nums w-12 align-top border-r border-neutral-200/70 dark:border-neutral-800/80">
                      {i + 1}
                    </td>
                    <td className="pl-4 pr-6 py-0.5 whitespace-pre text-neutral-800 dark:text-neutral-200">
                      {line || ' '}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
