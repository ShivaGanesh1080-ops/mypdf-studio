import React, { useState } from 'react';
import {
  Key,
  Sparkles,
  Wrench,
  LayoutGrid,
  FilePlus2,
  ScanText,
  Sun,
  Moon,
  Download,
  Search,
  X,
} from 'lucide-react';

export default function Navbar({
  activeTab,
  setActiveTab,
  onResetCurrentTab,
  apiKey,
  setApiKey,
  theme,
  toggleTheme,
  onInstallClick,
  isInstalled,
  onOpenCommandPalette,
  isOffline,
}) {
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [tempKey, setTempKey] = useState(apiKey || '');

  const navItems = [
    { id: 'core', label: 'Tools', mobileLabel: 'Tools', icon: Wrench },
    { id: 'converter', label: 'Convert', mobileLabel: 'Convert', icon: FilePlus2 },
    { id: 'visual', label: 'Organize', mobileLabel: 'Organize', icon: LayoutGrid },
    { id: 'ocr', label: 'OCR', mobileLabel: 'OCR', icon: ScanText },
    { id: 'ai', label: 'AI Studio', mobileLabel: 'AI', icon: Sparkles },
  ];

  const handleNavSelect = (tabId) => {
    if (activeTab === tabId) {
      onResetCurrentTab?.(tabId);
    } else {
      setActiveTab(tabId);
    }
  };

  const handleSaveKey = () => {
    const trimmed = tempKey.trim();
    setApiKey(trimmed);
    localStorage.setItem('mypdf_gemini_key', trimmed);
    setShowKeyModal(false);
  };

  const handleClearKey = () => {
    setApiKey('');
    setTempKey('');
    localStorage.removeItem('mypdf_gemini_key');
    setShowKeyModal(false);
  };

  return (
    <>
      <header className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/90 dark:border-white/10 sticky top-0 z-40 shadow-xs transition-colors duration-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-14 sm:h-16 gap-2 sm:gap-3">
            {/* Brand */}
            <button
              type="button"
              onClick={() => handleNavSelect('core')}
              className="flex items-center gap-2.5 cursor-pointer group select-none shrink-0 text-left focus:outline-none"
            >
              <img
                src="/favicon.svg"
                alt="MyPDF Studio"
                data-raw="true"
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full shadow-sm shadow-red-500/20 group-hover:scale-105 transition-transform duration-150 shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-black text-lg sm:text-xl tracking-tight text-slate-900 dark:text-white group-hover:text-red-600 transition-colors whitespace-nowrap">
                    My<span className="text-red-600">PDF</span>
                  </span>
                  <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-md bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-400 uppercase tracking-wider shrink-0">
                    Studio
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      isOffline ? 'bg-amber-500' : 'bg-emerald-500 animate-pulse'
                    }`}
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">
                    <span className="hidden xl:inline">
                      {isOffline ? 'Offline Mode • 100% In-Browser' : '100% Private • In-Browser Processing'}
                    </span>
                    <span className="xl:hidden">
                      {isOffline ? 'Offline Ready' : '100% Private'}
                    </span>
                  </p>
                </div>
              </div>
            </button>

            {/* Desktop Navigation Tabs (Never wraps or clips) */}
            <nav
              aria-label="Primary navigation"
              className="hidden lg:flex items-center gap-1 bg-slate-100/90 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200/80 dark:border-white/10 shrink-0"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavSelect(item.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs border border-slate-200/80 dark:border-white/10'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-700/50'
                    }`}
                  >
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isActive ? 'text-red-600' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Right Action Controls (minimum 40x40 touch targets on mobile) */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Command Palette Desktop */}
              <button
                type="button"
                onClick={onOpenCommandPalette}
                className="hidden sm:flex items-center gap-2 px-2.5 lg:px-3 py-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-800/80 text-xs text-slate-500 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-900 dark:hover:text-white shadow-2xs cursor-pointer whitespace-nowrap"
                title="Search all PDF tools (⌘K or Ctrl+K)"
              >
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden xl:inline">Search tools...</span>
                <kbd className="text-[10px] font-semibold bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                  ⌘K
                </kbd>
              </button>

              {/* Command Palette Mobile */}
              <button
                type="button"
                onClick={onOpenCommandPalette}
                className="sm:hidden w-10 h-10 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer shadow-2xs"
                title="Search tools"
                aria-label="Search tools"
              >
                <Search className="w-4 h-4" />
              </button>

              {/* Install PWA */}
              {!isInstalled && (
                <button
                  type="button"
                  onClick={onInstallClick}
                  className="flex items-center justify-center gap-1.5 h-10 sm:h-9 px-2.5 sm:px-3 rounded-xl text-xs font-bold border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400 dark:hover:bg-red-900/40 cursor-pointer shadow-xs whitespace-nowrap"
                  title="Install MyPDF Studio for offline desktop or mobile access"
                  aria-label="Install app"
                >
                  <Download className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                  <span className="hidden md:inline">Install</span>
                </button>
              )}

              {/* Dark Mode Toggle */}
              <button
                type="button"
                onClick={toggleTheme}
                className="w-10 h-10 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center cursor-pointer shadow-xs border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-400 dark:hover:bg-slate-700 shrink-0"
                title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                aria-label="Toggle color theme"
              >
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4 text-amber-400" />
                ) : (
                  <Moon className="w-4 h-4 text-slate-600" />
                )}
              </button>

              {/* Gemini API Key */}
              <button
                type="button"
                data-key-btn
                onClick={() => {
                  setTempKey(apiKey || '');
                  setShowKeyModal(true);
                }}
                className={`flex items-center justify-center gap-1.5 h-10 sm:h-9 px-2.5 sm:px-3 rounded-xl text-xs font-bold border cursor-pointer shadow-xs whitespace-nowrap shrink-0 ${
                  apiKey
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                    : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/40'
                }`}
                title="Configure Google Gemini API Key"
              >
                <Key className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden xl:inline">{apiKey ? 'Gemini Ready' : 'Gemini Key'}</span>
                <span className="xl:hidden">{apiKey ? 'AI ✓' : 'AI'}</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Native-Feel Fixed Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile bottom navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-lg border-t border-slate-200/90 dark:border-white/10 pb-safe shadow-[0_-6px_24px_-8px_rgba(15,23,42,0.12)]"
      >
        <div className="grid grid-cols-5 max-w-lg mx-auto px-1 py-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavSelect(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[52px] rounded-xl text-[11px] font-bold cursor-pointer select-none ${
                  isActive
                    ? 'text-red-600 dark:text-red-400 bg-red-50/70 dark:bg-red-950/30'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {isActive && (
                  <span className="absolute top-0.5 w-6 h-0.5 rounded-full bg-red-600 dark:bg-red-400" />
                )}
                <Icon className="w-5 h-5 shrink-0" />
                <span className="leading-none">{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Gemini Key Modal */}
      {showKeyModal && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 z-50 animate-fade-in"
          onClick={() => setShowKeyModal(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-800 animate-fade-in-up pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-400 flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white text-base text-balance">
                    Google Gemini API Key
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 text-pretty">
                    Powers document summaries, AI chat, and table parsing
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowKeyModal(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-400 mb-4 leading-relaxed text-pretty">
              Your key stays strictly in your browser&apos;s local storage and calls Gemini directly. Get a free API key from{' '}
              <a
                href="https://aistudio.google.com/app/apikey"
                target="_blank"
                rel="noreferrer"
                className="text-red-600 dark:text-red-400 underline font-semibold"
              >
                Google AI Studio
              </a>
              .
            </p>

            <div className="mb-5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                Enter Gemini API Key
              </label>
              <input
                type="password"
                value={tempKey}
                onChange={(e) => setTempKey(e.target.value)}
                placeholder="AIzaSy..."
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500 font-mono"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
              {apiKey ? (
                <button
                  type="button"
                  onClick={handleClearKey}
                  className="px-3.5 py-2.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl cursor-pointer text-center"
                >
                  Clear Stored Key
                </button>
              ) : (
                <div className="hidden sm:block" />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowKeyModal(false)}
                  className="flex-1 sm:flex-none px-4 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveKey}
                  className="flex-1 sm:flex-none px-5 py-2.5 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-xl shadow-sm cursor-pointer"
                >
                  Save Key
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
