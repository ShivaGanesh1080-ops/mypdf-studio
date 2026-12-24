import React, { useState, useEffect, useRef } from 'react';
import {
  Combine,
  Scissors,
  RotateCw,
  Trash2,
  Minimize2,
  Stamp,
  Lock,
  Unlock,
  Upload,
  Download,
  CheckCircle,
  AlertCircle,
  Loader2,
  ArrowRight,
  ArrowLeft,
  Hash,
  ShieldCheck,
  SunMedium,
  FileText,
  X,
  Copy,
  Check,
  FileCheck,
  Eye,
  EyeOff,
  PenTool,
  Crop,
  ShieldAlert,
  GitCompare,
  Wrench,
  PenLine,
  ArrowUp,
  ArrowDown,
  Sparkles,
} from 'lucide-react';
import PdfPreview from './PdfPreview';
import InteractivePdfEditor from './InteractivePdfEditor';

import {
  clientMergePdfs,
  clientSplitPdfAdvanced,
  clientRotatePdf,
  clientDeletePages,
  clientWatermarkPdf,
  clientCompressPdf,
  clientProtectPdf,
  clientUnlockPdf,
  clientAddPageNumbers,
  clientSanitizePdf,
  clientInspectMetadata,
  clientGrayscalePdf,
  clientRepairPdf,
} from '../services/clientPdfService';

const VISUAL_INTERACTIVE_TOOLS = new Set(['sign', 'crop', 'redact', 'edit', 'compare']);

export default function CoreTools({
  backendHealthy,
  activeToolId,
  onToolChange,
  incomingFile,
  onConsumeIncomingFile,
  onChainToTab,
  hubResetSignal = 0,
  commandSelectionSignal = 0,
}) {
  const [viewMode, setViewMode] = useState('hub');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedTool, setSelectedTool] = useState(activeToolId || 'merge');
  const [engineMode, setEngineMode] = useState('client');
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [resultUrl, setResultUrl] = useState(null);
  const [resultBlob, setResultBlob] = useState(null);
  const [resultFileName, setResultFileName] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [previewInputFile, setPreviewInputFile] = useState(null);
  const [compressStats, setCompressStats] = useState(null);
  const [repairStats, setRepairStats] = useState(null);
  const [actionBanner, setActionBanner] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [progressStatus, setProgressStatus] = useState('');
  const [metadataInfo, setMetadataInfo] = useState(null);
  const [copiedMeta, setCopiedMeta] = useState(false);

  // Tool parameter states
  const [splitMode, setSplitMode] = useState('range');
  const [splitRange, setSplitRange] = useState('1-3');
  const [splitInterval, setSplitInterval] = useState(2);
  const [rotateAngle, setRotateAngle] = useState(90);
  const [rotateRange, setRotateRange] = useState('all');
  const [deleteRange, setDeleteRange] = useState('2');
  const [compressQuality, setCompressQuality] = useState('medium');
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL');
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.25);
  const [watermarkSize, setWatermarkSize] = useState(42);
  const [watermarkAngle, setWatermarkAngle] = useState(45);
  const [watermarkColor, setWatermarkColor] = useState('#64748b');
  const [password, setPassword] = useState('');

  // Page numbering parameters
  const [pageNumberPosition, setPageNumberPosition] = useState('bottom-center');
  const [pageNumberFormat, setPageNumberFormat] = useState('page-n-of-total');
  const [pageNumberStart, setPageNumberStart] = useState(1);
  const [pageNumberSize, setPageNumberSize] = useState(10);
  const [pageNumberColor, setPageNumberColor] = useState('#475569');

  const workspaceRef = useRef(null);

  const categories = [
    { id: 'all', label: 'All Tools' },
    { id: 'organize', label: 'Organize' },
    { id: 'optimize', label: 'Optimize' },
    { id: 'edit', label: 'Edit & Sign' },
    { id: 'security', label: 'Security' },
  ];

  const tools = [
    // Organize
    { id: 'merge', category: 'organize', title: 'Merge PDFs', desc: 'Combine multiple PDFs into one document & reorder pages.', icon: Combine, color: 'text-red-600 bg-red-500/10 border-red-500/20', mode: 'Local' },
    { id: 'split', category: 'organize', title: 'Split & Extract', desc: 'Extract page ranges, split individual pages, or chunk by interval.', icon: Scissors, color: 'text-orange-600 bg-orange-500/10 border-orange-500/20', mode: 'Local' },
    { id: 'rotate', category: 'organize', title: 'Rotate PDF', desc: 'Rotate specific pages or entire documents 90°, 180°, or 270°.', icon: RotateCw, color: 'text-blue-600 bg-blue-500/10 border-blue-500/20', mode: 'Local' },
    { id: 'delete', category: 'organize', title: 'Remove Pages', desc: 'Strip out unwanted pages from your PDF document effortlessly.', icon: Trash2, color: 'text-rose-600 bg-rose-500/10 border-rose-500/20', mode: 'Local' },

    // Optimize
    { id: 'compress', category: 'optimize', title: 'Compress PDF', desc: 'Shrink PDF size in-browser with Extreme, Balanced, or Lossless presets.', icon: Minimize2, color: 'text-emerald-600 bg-emerald-500/10 border-emerald-500/20', mode: 'Local' },
    { id: 'repair', category: 'optimize', title: 'Repair PDF', desc: 'Rebuild broken xref tables & rescue pages from damaged PDFs.', icon: Wrench, color: 'text-sky-600 bg-sky-500/10 border-sky-500/20', mode: 'Local' },
    { id: 'grayscale', category: 'optimize', title: 'Grayscale PDF', desc: 'Convert color documents to clean monochrome to save printer ink.', icon: SunMedium, color: 'text-amber-600 bg-amber-500/10 border-amber-500/20', mode: 'Local' },

    // Edit & Sign
    { id: 'sign', category: 'edit', title: 'Sign PDF', desc: 'Draw, type, or upload an e-signature & stamp directly on pages.', icon: PenTool, color: 'text-red-600 bg-red-600/10 border-red-600/20', mode: 'Local' },
    { id: 'edit', category: 'edit', title: 'Edit & Annotate', desc: 'Insert custom text, highlights, stamp badges, or freehand ink.', icon: PenLine, color: 'text-violet-600 bg-violet-500/10 border-violet-500/20', mode: 'Local' },
    { id: 'crop', category: 'edit', title: 'Crop PDF', desc: 'Trim margins or draw a selection crop box in vector quality.', icon: Crop, color: 'text-lime-600 bg-lime-500/10 border-lime-500/20', mode: 'Local' },
    { id: 'pagenumber', category: 'edit', title: 'Page Numbers', desc: 'Stamp customizable pagination (Page X of Y) across pages.', icon: Hash, color: 'text-indigo-600 bg-indigo-500/10 border-indigo-500/20', mode: 'Local' },
    { id: 'watermark', category: 'edit', title: 'Add Watermark', desc: 'Stamp text watermarks across pages with custom angle & opacity.', icon: Stamp, color: 'text-purple-600 bg-purple-500/10 border-purple-500/20', mode: 'Local' },

    // Security & Audit
    { id: 'redact', category: 'security', title: 'Redact PDF', desc: 'Permanently black out sensitive info, keywords, or drawn areas.', icon: ShieldAlert, color: 'text-rose-600 bg-rose-600/10 border-rose-600/20', mode: 'Local' },
    { id: 'compare', category: 'security', title: 'Compare PDFs', desc: 'Visual diff overlay & text comparison between two PDF revisions.', icon: GitCompare, color: 'text-fuchsia-600 bg-fuchsia-500/10 border-fuchsia-500/20', mode: 'Local' },
    { id: 'protect', category: 'security', title: 'Protect PDF', desc: 'Encrypt documents with client-side AES-256 password security.', icon: Lock, color: 'text-yellow-600 bg-yellow-500/10 border-yellow-500/20', mode: 'Local' },
    { id: 'unlock', category: 'security', title: 'Unlock PDF', desc: 'Remove password restrictions and decrypt protected PDFs.', icon: Unlock, color: 'text-teal-600 bg-teal-500/10 border-teal-500/20', mode: 'Local' },
    { id: 'sanitize', category: 'security', title: 'Sanitize PDF', desc: 'Strip hidden author info, edit history & XMP streams safely.', icon: ShieldCheck, color: 'text-cyan-600 bg-cyan-500/10 border-cyan-500/20', mode: 'Local' },
    { id: 'metadata', category: 'security', title: 'Inspect Metadata', desc: 'View title, author, producer, creation dates & page counts.', icon: FileText, color: 'text-slate-600 bg-slate-500/10 border-slate-500/20', mode: 'Local' },
  ];

  const resetOutputs = () => {
    if (resultUrl) window.URL.revokeObjectURL(resultUrl);
    setResultUrl(null);
    setResultBlob(null);
    setShowPreview(false);
    setCompressStats(null);
    setRepairStats(null);
    setActionBanner('');
    setMetadataInfo(null);
    setErrorMsg('');
  };

  useEffect(() => {
    if (hubResetSignal > 0) {
      setViewMode('hub');
    }
  }, [hubResetSignal]);

  useEffect(() => {
    if (commandSelectionSignal > 0 && activeToolId) {
      setSelectedTool(activeToolId);
      setViewMode('workspace');
      setFiles([]);
      setPreviewInputFile(null);
      resetOutputs();
    }
  }, [commandSelectionSignal, activeToolId]);

  useEffect(() => {
    if (incomingFile) {
      setSelectedTool(activeToolId || 'merge');
      setViewMode('workspace');
      setFiles([incomingFile]);
      setPreviewInputFile(null);
      resetOutputs();
      if (onConsumeIncomingFile) onConsumeIncomingFile();
    }
  }, [incomingFile, activeToolId]);

  const handleSelectTool = (toolId) => {
    setSelectedTool(toolId);
    setViewMode('workspace');
    setFiles([]);
    setPreviewInputFile(null);
    resetOutputs();
    if (onToolChange) onToolChange(toolId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleFileChange = (e) => {
    resetOutputs();
    setPreviewInputFile(null);
    if (e.target.files && e.target.files.length > 0) {
      const incoming = Array.from(e.target.files);
      if (selectedTool === 'merge') {
        setFiles((prev) => [...prev, ...incoming]);
      } else {
        setFiles(incoming);
      }
      e.target.value = '';
    }
  };

  const handleMoveFile = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= files.length) return;
    resetOutputs();
    setFiles((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleRemoveFile = (index) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    setPreviewInputFile(null);
    resetOutputs();
  };

  const formatFileSize = (bytes) => {
    if (!bytes) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const handleCopyMetadata = () => {
    if (!metadataInfo) return;
    const text = Object.entries(metadataInfo)
      .map(([k, v]) => `${k}: ${v}`)
      .join('\n');
    navigator.clipboard.writeText(text);
    setCopiedMeta(true);
    setTimeout(() => setCopiedMeta(false), 2000);
  };

  const setFinalResult = (blob, name, bannerMsg = '') => {
    if (resultUrl) window.URL.revokeObjectURL(resultUrl);
    const url = window.URL.createObjectURL(blob);
    setResultBlob(blob);
    setResultUrl(url);
    setResultFileName(name);
    if (bannerMsg) setActionBanner(bannerMsg);
  };

  const handleChainTool = (targetToolId) => {
    if (!resultBlob || !resultFileName.toLowerCase().endsWith('.pdf')) return;
    const chainedFile = new File([resultBlob], resultFileName, { type: 'application/pdf' });
    setSelectedTool(targetToolId);
    setViewMode('workspace');
    if (onToolChange) onToolChange(targetToolId);
    resetOutputs();
    setPreviewInputFile(null);
    setFiles([chainedFile]);
    workspaceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleProcess = async () => {
    if (files.length === 0) {
      setErrorMsg('Please select at least one PDF file.');
      return;
    }
    if (selectedTool === 'merge' && files.length < 2) {
      setErrorMsg('Merge requires at least 2 PDF files.');
      return;
    }
    if ((selectedTool === 'protect' || selectedTool === 'unlock') && !password) {
      setErrorMsg('Please enter a password.');
      return;
    }

    setLoading(true);
    resetOutputs();
    setProgressStatus('');

    try {
      const isClientCapable = [
        'merge', 'split', 'rotate', 'delete', 'watermark',
        'compress', 'protect', 'unlock', 'pagenumber',
        'sanitize', 'grayscale', 'metadata', 'repair',
      ].includes(selectedTool);

      if (engineMode === 'client' || (engineMode === 'server' && backendHealthy === false)) {
        if (engineMode === 'server' && backendHealthy === false) {
          setEngineMode('client');
        }
        if (!isClientCapable) {
          throw new Error(`The '${selectedTool}' feature requires interactive setup.`);
        }

        if (selectedTool === 'merge') {
          const blob = await clientMergePdfs(files);
          setFinalResult(blob, 'merged_document.pdf', `Merged ${files.length} PDF documents into one.`);
        } else if (selectedTool === 'split') {
          const res = await clientSplitPdfAdvanced(files[0], {
            mode: splitMode,
            pageRangeStr: splitRange,
            fixedInterval: splitInterval,
          });
          const msg = res.isZip
            ? `Packaged ${res.count} split/extracted PDF file(s) inside ZIP.`
            : `Extracted ${res.count} page(s) cleanly.`;
          setFinalResult(res.blob, res.fileName, msg);
        } else if (selectedTool === 'rotate') {
          const blob = await clientRotatePdf(files[0], rotateAngle, rotateRange);
          setFinalResult(blob, `rotated_${files[0].name}`, `Rotated pages (${rotateRange}) by ${rotateAngle}°.`);
        } else if (selectedTool === 'delete') {
          const blob = await clientDeletePages(files[0], deleteRange);
          setFinalResult(blob, `trimmed_${files[0].name}`, `Removed pages (${deleteRange}) cleanly.`);
        } else if (selectedTool === 'watermark') {
          const blob = await clientWatermarkPdf(files[0], watermarkText, watermarkOpacity, watermarkSize, watermarkAngle, watermarkColor);
          setFinalResult(blob, `watermarked_${files[0].name}`, 'Applied text watermark across all pages.');
        } else if (selectedTool === 'compress') {
          const compResult = await clientCompressPdf(files[0], compressQuality, ({ status }) => setProgressStatus(status));
          setCompressStats({
            orig: formatFileSize(compResult.originalSize),
            nw: formatFileSize(compResult.compressedSize),
            saved: compResult.reductionRatio + '%',
            note: compResult.note,
          });
          setFinalResult(compResult.blob, `compressed_${files[0].name}`);
        } else if (selectedTool === 'repair') {
          const repResult = await clientRepairPdf(files[0], ({ status }) => setProgressStatus(status));
          setRepairStats(repResult);
          setFinalResult(repResult.blob, `repaired_${files[0].name}`);
        } else if (selectedTool === 'pagenumber') {
          const blob = await clientAddPageNumbers(files[0], {
            position: pageNumberPosition,
            format: pageNumberFormat,
            startNumber: pageNumberStart,
            fontSize: pageNumberSize,
            colorHex: pageNumberColor,
          });
          setFinalResult(blob, `numbered_${files[0].name}`, 'Added sequential page numbers.');
        } else if (selectedTool === 'sanitize') {
          const blob = await clientSanitizePdf(files[0]);
          setFinalResult(blob, `sanitized_${files[0].name}`, 'Stripped metadata, creator tags, and XMP streams.');
        } else if (selectedTool === 'grayscale') {
          const blob = await clientGrayscalePdf(files[0], ({ status }) => setProgressStatus(status));
          setFinalResult(blob, `grayscale_${files[0].name}`, 'Converted document to ink-saving monochrome.');
        } else if (selectedTool === 'metadata') {
          const meta = await clientInspectMetadata(files[0]);
          setMetadataInfo(meta);
        } else if (selectedTool === 'protect') {
          const blob = await clientProtectPdf(files[0], password);
          setFinalResult(blob, `protected_${files[0].name}`, 'Encrypted PDF with client-side AES-256 protection.');
        } else if (selectedTool === 'unlock') {
          const blob = await clientUnlockPdf(files[0], password);
          setFinalResult(blob, `unlocked_${files[0].name}`, 'Unlocked password restrictions.');
        }

        setLoading(false);
        setProgressStatus('');
        return;
      }

      if (backendHealthy === false) {
        throw new Error('Local Python server is offline. Switch to Browser RAM Mode to process locally.');
      }

      const formData = new FormData();
      let endpoint = '';
      let defaultName = 'output.pdf';

      if (selectedTool === 'merge') {
        endpoint = '/api/core/merge';
        files.forEach((f) => formData.append('files', f));
        defaultName = 'merged_document.pdf';
      } else {
        formData.append('file', files[0]);
        if (selectedTool === 'split') {
          endpoint = '/api/core/split';
          formData.append('page_range', splitRange);
          defaultName = `split_${files[0].name}`;
        } else if (selectedTool === 'rotate') {
          endpoint = '/api/core/rotate';
          formData.append('angle', rotateAngle);
          formData.append('page_range', rotateRange);
          defaultName = `rotated_${files[0].name}`;
        } else if (selectedTool === 'delete') {
          endpoint = '/api/core/delete-pages';
          formData.append('pages_to_delete', deleteRange);
          defaultName = `trimmed_${files[0].name}`;
        } else if (selectedTool === 'compress') {
          endpoint = '/api/core/compress';
          formData.append('quality', compressQuality);
          defaultName = `compressed_${files[0].name}`;
        } else if (selectedTool === 'watermark') {
          endpoint = '/api/core/watermark';
          formData.append('text', watermarkText);
          formData.append('opacity', watermarkOpacity);
          formData.append('font_size', watermarkSize);
          formData.append('angle', watermarkAngle);
          formData.append('color', watermarkColor);
          defaultName = `watermarked_${files[0].name}`;
        } else if (selectedTool === 'protect') {
          endpoint = '/api/core/protect';
          formData.append('password', password);
          defaultName = `protected_${files[0].name}`;
        } else if (selectedTool === 'unlock') {
          endpoint = '/api/core/unlock';
          formData.append('password', password);
          defaultName = `unlocked_${files[0].name}`;
        } else {
          throw new Error(`Tool '${selectedTool}' runs best in Browser RAM Mode.`);
        }
      }

      const res = await fetch(endpoint, { method: 'POST', body: formData });
      if (!res.ok) {
        let errDetail = 'Processing failed.';
        try {
          const errJson = await res.json();
          errDetail = errJson.detail || errDetail;
        } catch {}
        throw new Error(errDetail);
      }

      const blob = await res.blob();
      setFinalResult(blob, defaultName);
    } catch (err) {
      setErrorMsg(err.message || 'An unexpected error occurred.');
    } finally {
      setLoading(false);
      setProgressStatus('');
    }
  };

  const activeToolObj = tools.find((t) => t.id === selectedTool) || tools[0];
  const visibleTools = selectedCategory === 'all'
    ? tools
    : tools.filter((t) => t.category === selectedCategory);
  const isVisualInteractive = VISUAL_INTERACTIVE_TOOLS.has(selectedTool);
  const isResultPdf = resultFileName.toLowerCase().endsWith('.pdf');

  return (
    <div className="space-y-5">
      {viewMode === 'hub' ? (
        <>
          <div className="text-center max-w-2xl mx-auto">
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight text-balance">
              Every PDF Tool You Need — <span className="text-red-600">100% Private</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 text-pretty">
              Merge, split, compress, sign, redact, crop, edit, repair &amp; protect PDFs inside browser memory.
            </p>
          </div>

          {/* Horizontal Scrollable Category Pills on Mobile, Centered on Desktop */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar bg-slate-100/90 dark:bg-slate-900/90 p-1 rounded-2xl border border-slate-200/80 dark:border-slate-800">
              {categories.map((cat) => {
                const count = cat.id === 'all' ? tools.length : tools.filter((t) => t.category === cat.id).length;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`shrink-0 px-3 py-2 min-h-[38px] rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer tabular-nums ${
                      selectedCategory === cat.id
                        ? 'bg-red-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                    }`}
                  >
                    {cat.label} ({count})
                  </button>
                );
              })}
            </div>

            <div className="self-center sm:self-auto bg-slate-100/90 dark:bg-slate-900/90 p-1 rounded-xl flex items-center border border-slate-200 dark:border-slate-800 text-xs shrink-0">
              <button
                type="button"
                onClick={() => setEngineMode('client')}
                className={`px-3 py-1.5 min-h-[36px] rounded-lg font-bold whitespace-nowrap cursor-pointer ${
                  engineMode === 'client'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Browser RAM
              </button>
              <button
                type="button"
                onClick={() => {
                  if (backendHealthy === false) {
                    setErrorMsg('Local Python server is offline. All tools run in Browser RAM Mode with zero upload.');
                    return;
                  }
                  setEngineMode('server');
                }}
                className={`px-3 py-1.5 min-h-[36px] rounded-lg font-bold whitespace-nowrap cursor-pointer ${
                  engineMode === 'server'
                    ? 'bg-red-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Server {backendHealthy === false ? '(Offline)' : ''}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-xs rounded-xl flex items-center gap-2 border border-amber-200 dark:border-amber-900/60">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Clean Directory Grid (2-col phone, 3-col tablet, 6-col desktop) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3.5">
            {visibleTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => handleSelectTool(tool.id)}
                  className="group p-3.5 rounded-2xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-slate-900 hover:border-red-400/70 dark:hover:border-red-500/60 hover:shadow-md text-left flex flex-col justify-between cursor-pointer interactive-card min-h-[118px]"
                >
                  <div className="flex items-start justify-between gap-2 mb-2.5">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 group-hover:scale-105 transition-transform duration-150 ${tool.color}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      {tool.mode}
                    </span>
                  </div>
                  <div>
                    <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white group-hover:text-red-600 dark:group-hover:text-red-400 block leading-snug mb-0.5">
                      {tool.title}
                    </span>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-snug hidden sm:block text-pretty">
                      {tool.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        /* Focused Distraction-Free Tool Workspace */
        <div className="space-y-4">
          {/* Sticky Back + Quick Tool Switcher */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() => setViewMode('hub')}
              className="self-start inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer shadow-2xs"
            >
              <ArrowLeft className="w-4 h-4 text-red-600" />
              <span>All 18 PDF Tools</span>
            </button>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {visibleTools.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleSelectTool(t.id)}
                  className={`shrink-0 px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold border cursor-pointer whitespace-nowrap ${
                    selectedTool === t.id
                      ? 'bg-red-600 text-white border-red-600 shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                  }`}
                >
                  {t.title}
                </button>
              ))}
            </div>
          </div>

          <div
            ref={workspaceRef}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-white/10 p-4 sm:p-6 lg:p-8 shadow-xs"
          >
            <div className="flex items-start sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-white/10">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 ${activeToolObj.color}`}>
                  <activeToolObj.icon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
                    {activeToolObj.title}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 text-pretty">
                    {activeToolObj.desc}
                  </p>
                </div>
              </div>
              <span className="shrink-0 text-[10px] font-bold px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-800/50">
                100% Private RAM
              </span>
            </div>

            {/* Upload Dropzone */}
            <div className="mt-5">
              <div className="flex items-center justify-between mb-2 gap-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {selectedTool === 'merge'
                    ? 'Select 2 or more PDFs (reorder below)'
                    : selectedTool === 'compare'
                    ? 'Select Document A (Original PDF)'
                    : 'Select PDF Document'}
                </label>
                {files.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setFiles([]);
                      setPreviewInputFile(null);
                      resetOutputs();
                    }}
                    className="text-xs font-semibold text-rose-500 hover:text-rose-600 cursor-pointer px-2 py-1"
                  >
                    Clear All
                  </button>
                )}
              </div>

              <div className="relative border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-red-400 dark:hover:border-red-500 bg-slate-50/70 dark:bg-slate-950/40 hover:bg-red-50/20 dark:hover:bg-red-950/20 rounded-2xl p-6 sm:p-8 text-center cursor-pointer">
                <input
                  type="file"
                  accept=".pdf"
                  multiple={selectedTool === 'merge'}
                  onChange={handleFileChange}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
                <div className="flex flex-col items-center pointer-events-none">
                  <div className="w-11 h-11 rounded-2xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 border border-red-200/70 dark:border-red-900/60 flex items-center justify-center mb-2.5">
                    <Upload className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    {selectedTool === 'merge'
                      ? 'Tap or drop multiple PDFs to merge'
                      : 'Tap or drop a PDF document here'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Zero file size caps • Instant in-browser execution
                  </p>
                </div>
              </div>

              {files.length > 0 && (
                <div className="mt-3 space-y-2">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider tabular-nums">
                    Attached Files ({files.length}):
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {files.map((f, idx) => (
                      <div
                        key={`${f.name}-${idx}`}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-white/10 text-xs text-slate-800 dark:text-slate-200"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span className="truncate font-semibold">
                            {selectedTool === 'merge' ? `${idx + 1}. ` : ''}
                            {f.name}
                          </span>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                            {formatFileSize(f.size)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {selectedTool === 'merge' && (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveFile(idx, -1)}
                                className="w-9 h-9 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 flex items-center justify-center disabled:opacity-25 cursor-pointer"
                                title="Move up"
                                aria-label={`Move ${f.name} up`}
                              >
                                <ArrowUp className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === files.length - 1}
                                onClick={() => handleMoveFile(idx, 1)}
                                className="w-9 h-9 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 flex items-center justify-center disabled:opacity-25 cursor-pointer"
                                title="Move down"
                                aria-label={`Move ${f.name} down`}
                              >
                                <ArrowDown className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setPreviewInputFile(previewInputFile === f ? null : f)}
                            className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                              previewInputFile === f
                                ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400'
                                : 'hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400'
                            }`}
                            title={previewInputFile === f ? 'Close preview' : 'Preview PDF'}
                            aria-label="Toggle PDF preview"
                          >
                            {previewInputFile === f ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveFile(idx)}
                            className="w-9 h-9 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-400 hover:text-rose-500 flex items-center justify-center cursor-pointer"
                            title="Remove file"
                            aria-label={`Remove ${f.name}`}
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  {previewInputFile && (
                    <PdfPreview
                      file={previewInputFile}
                      fileName={previewInputFile.name}
                      onClose={() => setPreviewInputFile(null)}
                    />
                  )}
                </div>
              )}
            </div>

            {/* Interactive Visual Canvas OR Tool Parameter Form */}
            {isVisualInteractive ? (
              <div className="mt-5 bg-slate-50 dark:bg-slate-950/60 rounded-2xl p-3 sm:p-4 border border-slate-200/80 dark:border-white/10">
                {files.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-5 text-center">
                    Upload a PDF document above to open the interactive <strong>{activeToolObj.title}</strong> canvas.
                  </p>
                ) : (
                  <InteractivePdfEditor
                    mode={selectedTool}
                    file={files[0]}
                    onOutputReady={(blob, outName, msg) => setFinalResult(blob, outName, msg)}
                    onChainError={(msg) => setErrorMsg(msg)}
                  />
                )}
              </div>
            ) : (
              <div className="mt-5 bg-slate-50 dark:bg-slate-950/60 rounded-2xl p-4 border border-slate-200/80 dark:border-white/10">
                <h3 className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-3">
                  Tool Settings
                </h3>

                {selectedTool === 'merge' && (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Use the arrow buttons on your attached PDFs above to set exact merge order before running.
                  </p>
                )}

                {selectedTool === 'split' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                      {[
                        ['range', 'Extract Range → 1 PDF'],
                        ['extract_each', 'Each Page → ZIP'],
                        ['fixed', 'Every N Pages → ZIP'],
                      ].map(([mId, label]) => (
                        <button
                          key={mId}
                          type="button"
                          onClick={() => setSplitMode(mId)}
                          className={`px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-bold border cursor-pointer ${
                            splitMode === mId
                              ? 'bg-orange-600 text-white border-orange-600'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {splitMode === 'fixed' ? (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Pages per split file
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={splitInterval}
                          onChange={(e) => setSplitInterval(Math.max(1, Number(e.target.value)))}
                          className="w-40 h-10 px-3 text-sm sm:text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Pages to Extract (e.g. 1-3, 5 or all)
                        </label>
                        <input
                          type="text"
                          value={splitRange}
                          onChange={(e) => setSplitRange(e.target.value)}
                          placeholder="e.g. 1-3, 5, 8-10 or all"
                          className="w-full sm:w-80 h-10 px-3 text-sm sm:text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                        />
                      </div>
                    )}
                  </div>
                )}

                {selectedTool === 'compress' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                      Compression Preset
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {[
                        ['low', 'Extreme Compression', '96 DPI compact visuals, smallest size'],
                        ['medium', 'Recommended Balanced', '130 DPI sharp visuals + stream deflate'],
                        ['high', 'Lossless Optimization', 'Zero rasterization, object-stream deflate'],
                      ].map(([lvl, title, sub]) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setCompressQuality(lvl)}
                          className={`p-3 text-left rounded-xl border cursor-pointer min-h-[64px] ${
                            compressQuality === lvl
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="font-bold text-xs">{title}</div>
                          <div className={`text-[11px] mt-0.5 ${compressQuality === lvl ? 'text-emerald-100' : 'text-slate-400'}`}>
                            {sub}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {selectedTool === 'repair' && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Attempts to rebuild corrupt xref tables, malformed trailers, and unreadable page trees locally in memory.
                  </p>
                )}

                {selectedTool === 'pagenumber' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Position</label>
                      <select
                        value={pageNumberPosition}
                        onChange={(e) => setPageNumberPosition(e.target.value)}
                        className="w-full h-10 px-3 text-sm sm:text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                      >
                        <option value="bottom-center">Bottom Center</option>
                        <option value="bottom-right">Bottom Right</option>
                        <option value="bottom-left">Bottom Left</option>
                        <option value="top-center">Top Center</option>
                        <option value="top-right">Top Right</option>
                        <option value="top-left">Top Left</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Format Style</label>
                      <select
                        value={pageNumberFormat}
                        onChange={(e) => setPageNumberFormat(e.target.value)}
                        className="w-full h-10 px-3 text-sm sm:text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                      >
                        <option value="page-n-of-total">Page 1 of 10</option>
                        <option value="n-of-total">1 / 10</option>
                        <option value="page-n">Page 1</option>
                        <option value="n">1 (Number only)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Start Number</label>
                      <input
                        type="number"
                        min="1"
                        value={pageNumberStart}
                        onChange={(e) => setPageNumberStart(Number(e.target.value))}
                        className="w-full h-10 px-3 text-sm sm:text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Font Size ({pageNumberSize}pt)</label>
                      <input
                        type="number"
                        min="6"
                        max="24"
                        value={pageNumberSize}
                        onChange={(e) => setPageNumberSize(Number(e.target.value))}
                        className="w-full h-10 px-3 text-sm sm:text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Ink Color</label>
                      <input
                        type="color"
                        value={pageNumberColor}
                        onChange={(e) => setPageNumberColor(e.target.value)}
                        className="h-10 w-full rounded-xl cursor-pointer border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-1"
                      />
                    </div>
                  </div>
                )}

                {selectedTool === 'sanitize' && (
                  <p className="text-xs text-cyan-800 dark:text-cyan-300 leading-relaxed">
                    Strips hidden Title, Author, Creator, Modification dates, PieceInfo, and XMP metadata streams before sharing.
                  </p>
                )}

                {selectedTool === 'grayscale' && (
                  <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                    Converts full-color PDF pages to crisp monochrome using standard luminance weights to reduce ink consumption.
                  </p>
                )}

                {selectedTool === 'rotate' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-lg">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Rotation Angle</label>
                      <select
                        value={rotateAngle}
                        onChange={(e) => setRotateAngle(Number(e.target.value))}
                        className="w-full h-10 px-3 text-sm sm:text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                      >
                        <option value={90}>90° Clockwise</option>
                        <option value={180}>180° Upside Down</option>
                        <option value={270}>270° Counter-Clockwise</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Pages to Rotate</label>
                      <input
                        type="text"
                        value={rotateRange}
                        onChange={(e) => setRotateRange(e.target.value)}
                        placeholder="all or 1-2, 5"
                        className="w-full h-10 px-3 text-sm sm:text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                )}

                {selectedTool === 'delete' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Pages to Remove</label>
                    <input
                      type="text"
                      value={deleteRange}
                      onChange={(e) => setDeleteRange(e.target.value)}
                      placeholder="e.g. 2, 4-6"
                      className="w-full sm:w-80 h-10 px-3 text-sm sm:text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                    />
                  </div>
                )}

                {selectedTool === 'watermark' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Watermark Text</label>
                      <input
                        type="text"
                        value={watermarkText}
                        onChange={(e) => setWatermarkText(e.target.value)}
                        className="w-full h-10 px-3 text-sm sm:text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 tabular-nums">
                        Opacity ({Math.round(watermarkOpacity * 100)}%)
                      </label>
                      <input
                        type="range"
                        min="0.05"
                        max="0.9"
                        step="0.05"
                        value={watermarkOpacity}
                        onChange={(e) => setWatermarkOpacity(parseFloat(e.target.value))}
                        className="w-full mt-2.5"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Font Size (px)</label>
                      <input
                        type="number"
                        value={watermarkSize}
                        onChange={(e) => setWatermarkSize(Number(e.target.value))}
                        className="w-full h-10 px-3 text-sm sm:text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Angle (°)</label>
                      <input
                        type="number"
                        value={watermarkAngle}
                        onChange={(e) => setWatermarkAngle(Number(e.target.value))}
                        className="w-full h-10 px-3 text-sm sm:text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Color</label>
                      <input
                        type="color"
                        value={watermarkColor}
                        onChange={(e) => setWatermarkColor(e.target.value)}
                        className="h-10 w-full rounded-xl cursor-pointer border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-1"
                      />
                    </div>
                  </div>
                )}

                {(selectedTool === 'protect' || selectedTool === 'unlock') && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {selectedTool === 'protect' ? 'Set Encryption Password (AES-256)' : 'Enter Document Password'}
                    </label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password..."
                      className="w-full sm:w-80 h-10 px-3 text-sm sm:text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                    />
                  </div>
                )}

                {selectedTool === 'metadata' && (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Inspect embedded Info dictionary metadata, creator software, and page metrics cleanly in-browser.
                  </p>
                )}
              </div>
            )}

            {/* Progress */}
            {progressStatus && (
              <div className="mt-4 p-3.5 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs rounded-xl flex items-center gap-2 border border-blue-200 dark:border-blue-900/60">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>{progressStatus}</span>
              </div>
            )}

            {/* Error */}
            {errorMsg && (
              <div className="mt-4 p-3.5 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-400 text-xs rounded-xl flex items-center gap-2 border border-red-200 dark:border-red-900/60">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Action & Download Bar (Full width on mobile) */}
            <div className="mt-5 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
              {!isVisualInteractive && (
                <button
                  type="button"
                  onClick={handleProcess}
                  disabled={loading || files.length === 0}
                  className="flex items-center justify-center gap-2 px-6 py-3 min-h-[46px] rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs sm:text-sm shadow-md shadow-red-200 dark:shadow-none disabled:opacity-50 cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Processing PDF...</span>
                    </>
                  ) : (
                    <>
                      <span>{activeToolObj.title}</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              )}

              {resultUrl && (
                <>
                  <a
                    href={resultUrl}
                    download={resultFileName}
                    className="flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm shadow-md shadow-emerald-200 dark:shadow-none"
                  >
                    <Download className="w-4 h-4" />
                    <span className="truncate max-w-[220px]">Download {resultFileName}</span>
                  </a>

                  {isResultPdf && (
                    <button
                      type="button"
                      onClick={() => setShowPreview((prev) => !prev)}
                      className={`flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-xl font-bold text-xs sm:text-sm shadow-md cursor-pointer ${
                        showPreview
                          ? 'bg-slate-800 dark:bg-slate-700 text-white'
                          : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-200 dark:shadow-none'
                      }`}
                    >
                      {showPreview ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      <span>{showPreview ? 'Hide Preview' : 'Preview PDF'}</span>
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Status Banners */}
            {actionBanner && resultUrl && (
              <div className="mt-4 p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 rounded-xl flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-300 font-semibold">
                <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{actionBanner}</span>
              </div>
            )}

            {compressStats && (
              <div className="mt-4 p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 rounded-xl flex items-center gap-3 text-xs text-emerald-800 dark:text-emerald-300 tabular-nums">
                <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                <div>
                  <strong>Compression Result:</strong> {compressStats.orig} &rarr; {compressStats.nw} ({compressStats.saved} saved).{' '}
                  <span className="opacity-85">{compressStats.note}</span>
                </div>
              </div>
            )}

            {repairStats && (
              <div className="mt-4 p-3.5 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-900/60 rounded-xl flex items-center gap-3 text-xs text-sky-800 dark:text-sky-300 tabular-nums">
                <CheckCircle className="w-4 h-4 text-sky-600 shrink-0" />
                <span>
                  <strong>Repair Complete:</strong> Recovered <strong>{repairStats.recoveredPages}</strong> page(s) via {repairStats.method}.
                </span>
              </div>
            )}

            {/* Workflow Chaining */}
            {resultBlob && isResultPdf && (
              <div className="mt-5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-red-500" />
                  <span>Continue With This PDF</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    ['compress', 'Compress'],
                    ['sign', 'Sign PDF'],
                    ['pagenumber', 'Page Numbers'],
                    ['watermark', 'Watermark'],
                    ['crop', 'Crop'],
                    ['redact', 'Redact'],
                    ['protect', 'Protect'],
                  ]
                    .filter(([id]) => id !== selectedTool)
                    .map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleChainTool(id)}
                        className="px-3 py-1.5 min-h-[36px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-red-500 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-red-600 cursor-pointer"
                      >
                        &rarr; {label}
                      </button>
                    ))}
                  {onChainToTab && (
                    <>
                      <button
                        type="button"
                        onClick={() => onChainToTab('visual', new File([resultBlob], resultFileName, { type: 'application/pdf' }))}
                        className="px-3 py-1.5 min-h-[36px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-red-500 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-red-600 cursor-pointer"
                      >
                        &rarr; Organize Pages
                      </button>
                      <button
                        type="button"
                        onClick={() => onChainToTab('ocr', new File([resultBlob], resultFileName, { type: 'application/pdf' }))}
                        className="px-3 py-1.5 min-h-[36px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-red-500 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-red-600 cursor-pointer"
                      >
                        &rarr; OCR Text
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Result PDF Preview */}
            {showPreview && resultUrl && isResultPdf && (
              <PdfPreview
                url={resultUrl}
                fileName={resultFileName}
                password={selectedTool === 'protect' ? password : ''}
                onClose={() => setShowPreview(false)}
              />
            )}

            {/* Metadata Card */}
            {metadataInfo && (
              <div className="mt-5 p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-white/10">
                  <span className="font-bold text-xs text-slate-800 dark:text-slate-200">
                    Extracted Document Metadata
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyMetadata}
                    className="flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 text-slate-700 dark:text-slate-300 cursor-pointer shadow-2xs"
                  >
                    {copiedMeta ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedMeta ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 text-xs">
                  {[
                    ['Title', metadataInfo.title],
                    ['Author', metadataInfo.author],
                    ['Total Pages', `${metadataInfo.pageCount} pages`],
                    ['Creator', metadataInfo.creator],
                    ['Producer', metadataInfo.producer],
                    ['Created Date', metadataInfo.creationDate],
                  ].map(([lbl, val]) => (
                    <div key={lbl} className="p-2.5 bg-white dark:bg-slate-900 rounded-lg border border-slate-200/80 dark:border-white/5">
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 block uppercase font-semibold">{lbl}</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate block">{val}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
