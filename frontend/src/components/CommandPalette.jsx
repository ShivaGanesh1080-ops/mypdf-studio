import React, { useState, useEffect, useRef } from 'react';
import {
  Search, X, CornerDownLeft,
  Combine, Scissors, Minimize2, RotateCw, Trash2,
  Stamp, Lock, Unlock, Hash, ShieldCheck, SunMedium,
  FileText, LayoutGrid, FilePlus2, ScanText, Sparkles, Layers,
  PenTool, PenLine, Crop, ShieldAlert, GitCompare, Wrench,
  Globe, Archive, Sheet, FileCode
} from 'lucide-react';

const ACTIONS = [
  // Core Organize / Optimize / Edit / Security Tools
  { id: 'tool-merge', tab: 'core', toolId: 'merge', title: 'Merge PDFs', desc: 'Combine multiple PDF files into one ordered document', category: 'Organize', icon: Combine, color: 'text-red-500 bg-red-500/10', badge: 'Local' },
  { id: 'tool-split', tab: 'core', toolId: 'split', title: 'Split & Extract Pages', desc: 'Extract ranges into 1 PDF, individual PDFs ZIP, or split every N pages', category: 'Organize', icon: Scissors, color: 'text-orange-500 bg-orange-500/10', badge: 'Local' },
  { id: 'tool-rotate', tab: 'core', toolId: 'rotate', title: 'Rotate PDF', desc: 'Rotate pages 90°, 180°, or 270° clockwise', category: 'Organize', icon: RotateCw, color: 'text-blue-500 bg-blue-500/10', badge: 'Local' },
  { id: 'tool-delete', tab: 'core', toolId: 'delete', title: 'Remove / Delete Pages', desc: 'Remove unwanted pages from a document', category: 'Organize', icon: Trash2, color: 'text-rose-500 bg-rose-500/10', badge: 'Local' },
  { id: 'tool-compress', tab: 'core', toolId: 'compress', title: 'Compress PDF', desc: 'Extreme, Balanced, or Lossless PDF compression in RAM', category: 'Optimize', icon: Minimize2, color: 'text-emerald-500 bg-emerald-500/10', badge: 'Local' },
  { id: 'tool-repair', tab: 'core', toolId: 'repair', title: 'Repair PDF', desc: 'Rebuild broken xref tables & rescue damaged PDFs', category: 'Optimize', icon: Wrench, color: 'text-sky-500 bg-sky-500/10', badge: 'New • Local' },
  { id: 'tool-grayscale', tab: 'core', toolId: 'grayscale', title: 'Grayscale / Ink Saver', desc: 'Convert color pages to monochrome for ink savings', category: 'Optimize', icon: SunMedium, color: 'text-amber-500 bg-amber-500/10', badge: 'Local' },
  { id: 'tool-sign', tab: 'core', toolId: 'sign', title: 'Sign PDF', desc: 'Draw, type, or upload an electronic signature & date stamp', category: 'Edit & Sign', icon: PenTool, color: 'text-red-600 bg-red-600/10', badge: 'New • Local' },
  { id: 'tool-edit', tab: 'core', toolId: 'edit', title: 'Edit & Annotate PDF', desc: 'Add text notes, highlights, stamp badges, and freehand ink', category: 'Edit & Sign', icon: PenLine, color: 'text-violet-500 bg-violet-500/10', badge: 'New • Local' },
  { id: 'tool-crop', tab: 'core', toolId: 'crop', title: 'Crop PDF', desc: 'Drag crop selection box or trim vector page margins', category: 'Edit & Sign', icon: Crop, color: 'text-lime-600 bg-lime-500/10', badge: 'New • Local' },
  { id: 'tool-pagenumber', tab: 'core', toolId: 'pagenumber', title: 'Add Page Numbers / Bates Stamp', desc: 'Stamp dynamic page numbering (Page X of Y, X/Y)', category: 'Edit & Sign', icon: Hash, color: 'text-indigo-500 bg-indigo-500/10', badge: 'Local' },
  { id: 'tool-watermark', tab: 'core', toolId: 'watermark', title: 'Add Watermark', desc: 'Stamp text watermarks across pages with color & opacity', category: 'Edit & Sign', icon: Stamp, color: 'text-purple-500 bg-purple-500/10', badge: 'Local' },
  { id: 'tool-redact', tab: 'core', toolId: 'redact', title: 'Redact PDF (Permanent)', desc: 'Black out PII, search terms, or drawn boxes irreversibly', category: 'Security', icon: ShieldAlert, color: 'text-rose-600 bg-rose-600/10', badge: 'New • Local' },
  { id: 'tool-compare', tab: 'core', toolId: 'compare', title: 'Compare PDFs', desc: 'Side-by-side pixel overlay & text diff comparison', category: 'Security', icon: GitCompare, color: 'text-fuchsia-500 bg-fuchsia-500/10', badge: 'New • Local' },
  { id: 'tool-protect', tab: 'core', toolId: 'protect', title: 'Protect PDF (AES-256)', desc: 'Encrypt PDFs with AES-256 password security locally', category: 'Security', icon: Lock, color: 'text-yellow-500 bg-yellow-500/10', badge: 'Local' },
  { id: 'tool-unlock', tab: 'core', toolId: 'unlock', title: 'Unlock PDF', desc: 'Remove password restrictions directly in browser RAM', category: 'Security', icon: Unlock, color: 'text-teal-500 bg-teal-500/10', badge: 'Local' },
  { id: 'tool-sanitize', tab: 'core', toolId: 'sanitize', title: 'Sanitize & Strip Metadata', desc: 'Remove hidden authors, edit histories, and XMP streams', category: 'Security', icon: ShieldCheck, color: 'text-cyan-500 bg-cyan-500/10', badge: 'Local' },
  { id: 'tool-metadata', tab: 'core', toolId: 'metadata', title: 'Inspect Metadata', desc: 'View title, author, producer, timestamps, and metrics', category: 'Security', icon: FileText, color: 'text-slate-500 bg-slate-500/10', badge: 'Local' },

  // Visual Studio
  { id: 'nav-visual', tab: 'visual', title: 'Visual Page Studio', desc: 'Interactive grid to reorder, rotate, duplicate & delete pages', category: 'Workstation', icon: LayoutGrid, color: 'text-red-500 bg-red-500/10', badge: 'Interactive' },

  // Create & Convert
  { id: 'nav-converter-img', tab: 'converter', converterType: 'img2pdf', title: 'Images / JPG to PDF', desc: 'Convert PNG, JPG, WebP images into a clean PDF document', category: 'Convert to PDF', icon: FilePlus2, color: 'text-blue-500 bg-blue-500/10', badge: 'Local' },
  { id: 'nav-converter-html', tab: 'converter', converterType: 'html2pdf', title: 'HTML / Webpage to PDF', desc: 'Convert HTML files or pasted HTML markup into clean PDFs', category: 'Convert to PDF', icon: Globe, color: 'text-orange-500 bg-orange-500/10', badge: 'New • Local' },
  { id: 'nav-converter-md', tab: 'converter', converterType: 'md2pdf', title: 'Markdown to PDF', desc: 'Transform markdown files with headings, code blocks & lists', category: 'Convert to PDF', icon: Layers, color: 'text-purple-500 bg-purple-500/10', badge: 'Local' },
  { id: 'nav-converter-txt', tab: 'converter', converterType: 'txt2pdf', title: 'Text / Code to PDF', desc: 'Generate paginated PDFs with Unicode safety & wrapping', category: 'Convert to PDF', icon: FileText, color: 'text-emerald-500 bg-emerald-500/10', badge: 'Local' },
  { id: 'nav-converter-csv', tab: 'converter', converterType: 'csv2pdf', title: 'CSV / Spreadsheet to PDF', desc: 'Render CSV spreadsheets into styled landscape/portrait tables', category: 'Convert to PDF', icon: Sheet, color: 'text-teal-500 bg-teal-500/10', badge: 'Local' },
  { id: 'nav-converter-pdf2img', tab: 'converter', converterType: 'pdf2img', title: 'PDF to Images (PNG/JPG)', desc: 'Render every PDF page into high-DPI images in a ZIP', category: 'Convert from PDF', icon: LayoutGrid, color: 'text-indigo-500 bg-indigo-500/10', badge: 'Local' },
  { id: 'nav-converter-pdf2md', tab: 'converter', converterType: 'pdf2md', title: 'PDF to Markdown (.md)', desc: 'Convert PDF headings, lists & text into clean Markdown', category: 'Convert from PDF', icon: FileCode, color: 'text-purple-600 bg-purple-500/10', badge: 'New • Local' },
  { id: 'nav-converter-pdf2csv', tab: 'converter', converterType: 'pdf2csv', title: 'PDF Tables to CSV', desc: 'Extract structured table rows from PDFs into CSV spreadsheets', category: 'Convert from PDF', icon: Sheet, color: 'text-teal-600 bg-teal-500/10', badge: 'New • Local' },
  { id: 'nav-converter-pdf2txt', tab: 'converter', converterType: 'pdf2txt', title: 'PDF to Clean Text', desc: 'Extract clean digital text directly inside browser RAM', category: 'Convert from PDF', icon: FileText, color: 'text-emerald-600 bg-emerald-500/10', badge: 'Local' },
  { id: 'nav-converter-pdf2pdfa', tab: 'converter', converterType: 'pdf2pdfa', title: 'PDF to PDF/A (Archival)', desc: 'Strip scripts & standardize metadata for archival PDF/A output', category: 'Convert from PDF', icon: Archive, color: 'text-rose-600 bg-rose-500/10', badge: 'New • Local' },

  // OCR & AI
  { id: 'nav-ocr', tab: 'ocr', title: 'OCR Studio', desc: 'Optical character recognition for scanned image-only PDFs (WASM)', category: 'Text Extraction', icon: ScanText, color: 'text-amber-500 bg-amber-500/10', badge: 'CPU/WASM' },
  { id: 'nav-ai', tab: 'ai', title: 'AI Document Assistant (Summarize, Chat, Translate)', desc: 'Ask questions, summarize, extract tables & translate PDFs', category: 'AI Engine', icon: Sparkles, color: 'text-pink-500 bg-pink-500/10', badge: 'Gemini AI' },
];

export default function CommandPalette({ isOpen, onClose, onSelectAction }) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef(null);

  const filteredActions = ACTIONS.filter((act) => {
    const q = query.toLowerCase().trim();
    if (!q) return true;
    return (
      act.title.toLowerCase().includes(q) ||
      act.desc.toLowerCase().includes(q) ||
      act.category.toLowerCase().includes(q)
    );
  });

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  const handleSelect = (action) => {
    onSelectAction(action);
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % Math.max(1, filteredActions.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + filteredActions.length) % Math.max(1, filteredActions.length));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (filteredActions[selectedIndex]) {
          onSelectAction(filteredActions[selectedIndex]);
          onClose();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, selectedIndex, filteredActions, onSelectAction, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 px-4 bg-slate-900/60 dark:bg-black/75 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-100 dark:border-white/10">
          <Search className="w-5 h-5 text-slate-400 dark:text-slate-500 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Search any tool (e.g. sign, redact, crop, compare, repair, html, markdown)..."
            className="flex-1 bg-transparent text-sm sm:text-base text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-hidden"
          />
          {query && (
            <button
              onClick={() => {
                setQuery('');
                setSelectedIndex(0);
              }}
              className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <kbd className="hidden sm:inline-flex items-center gap-0.5 px-2 py-0.5 text-[10px] font-semibold text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700">
            ESC
          </kbd>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredActions.length === 0 ? (
            <div className="py-12 text-center">
              <Search className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">No matching tools found</p>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">Try sign, redact, crop, repair, compare, html, or merge</p>
            </div>
          ) : (
            filteredActions.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === selectedIndex;
              return (
                <div
                  key={item.id}
                  onClick={() => handleSelect(item)}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl cursor-pointer transition-all duration-150 ${
                    isSelected
                      ? 'bg-red-50 dark:bg-red-950/40 text-slate-900 dark:text-white ring-1 ring-red-500/30'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${item.color}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-xs sm:text-sm truncate">{item.title}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                          {item.category}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">{item.desc}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-400 border border-slate-200/60 dark:border-white/10">
                      {item.badge}
                    </span>
                    {isSelected && <CornerDownLeft className="w-3.5 h-3.5 text-red-500 animate-pulse" />}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950/80 border-t border-slate-100 dark:border-white/10 flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 text-[10px]">↑</kbd>
              <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 text-[10px]">↓</kbd>
              <span>navigate</span>
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 text-[10px]">↵</kbd>
              <span>select</span>
            </span>
          </div>
          <span className="font-medium text-slate-500 dark:text-slate-400">
            MyPDF Studio — {ACTIONS.length} Tools Ready
          </span>
        </div>
      </div>
    </div>
  );
}
