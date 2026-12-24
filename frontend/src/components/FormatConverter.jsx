import React, { useState, useEffect } from 'react';
import {
  Image as ImageIcon,
  FileCode,
  FileDown,
  Upload,
  Download,
  Loader2,
  CheckCircle,
  AlertCircle,
  ArrowRight,
  Copy,
  Presentation,
  Sheet,
  FileType,
  Trash2,
  ArrowLeft,
  FilePlus2,
  ArrowRightLeft,
  Info,
  Eye,
  EyeOff,
  Globe,
  Archive,
  Sparkles,
  SlidersHorizontal,
} from 'lucide-react';
import PdfPreview from './PdfPreview';
import {
  IMAGE_TO_PDF_PRESETS,
  clientImagesToPdf,
  clientTextToPdf,
  clientExtractPdfText,
  clientPdfToImages,
  clientCsvToPdf,
  clientMarkdownToPdf,
  clientHtmlToPdf,
  clientPdfToMarkdown,
  clientPdfToCsv,
  clientPdfToPdfA,
} from '../services/clientPdfService';

const FROM_PDF_IDS = new Set(['pdf2md', 'pdf2txt', 'pdf2img', 'pdf2csv', 'pdf2pdfa', 'pdf2docx']);

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  const decimals = bytes >= 1024 * 1024 ? 2 : 1;
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(decimals))} ${sizes[i]}`;
}

export default function FormatConverter({
  backendHealthy,
  activeConverterMode,
  onConverterModeChange,
  onChainToCore,
  onChainToTab,
  hubResetSignal = 0,
  commandSelectionSignal = 0,
}) {
  const [viewMode, setViewMode] = useState('hub');
  const [activeCategory, setActiveCategory] = useState(
    activeConverterMode && FROM_PDF_IDS.has(activeConverterMode) ? 'from_pdf' : 'to_pdf'
  );
  const [activeMode, setActiveMode] = useState(activeConverterMode || 'img2pdf');
  const [files, setFiles] = useState([]);
  const [imageThumbs, setImageThumbs] = useState([]);
  const [htmlInput, setHtmlInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [resultUrl, setResultUrl] = useState(null);
  const [resultBlob, setResultBlob] = useState(null);
  const [resultFileName, setResultFileName] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [previewInputPdf, setPreviewInputPdf] = useState(false);
  const [extractedText, setExtractedText] = useState('');
  const [extractedLabel, setExtractedLabel] = useState('Extracted Output');
  const [extractedExt, setExtractedExt] = useState('txt');
  const [copiedText, setCopiedText] = useState(false);

  // Image to PDF options (Smart Document compression & A4 default stops 40MB+ bloat)
  const [imageQuality, setImageQuality] = useState('balanced');
  const [pageSize, setPageSize] = useState('a4');
  const [orientation, setOrientation] = useState('auto');
  const [margin, setMargin] = useState(15);
  const [imgProgress, setImgProgress] = useState(null);
  const [imgStats, setImgStats] = useState(null);

  // PDF to Image options
  const [imgFormat, setImgFormat] = useState('png');
  const [dpi, setDpi] = useState(150);

  const toPdfTools = [
    {
      id: 'img2pdf',
      title: 'Images / JPG to PDF',
      shortTitle: 'Images → PDF',
      desc: 'Turn JPG, PNG, or WebP photos into a clean, compact PDF with smart compression.',
      icon: ImageIcon,
      accept: 'image/jpeg,image/png,image/webp,image/bmp,image/gif',
      multiple: true,
      mode: 'Local',
      color:
        'text-rose-600 bg-rose-50 border-rose-200 dark:text-rose-400 dark:bg-rose-950/40 dark:border-rose-900/60',
    },
    {
      id: 'html2pdf',
      title: 'HTML / Webpage to PDF',
      shortTitle: 'HTML → PDF',
      desc: 'Upload .html files or paste raw HTML markup to generate clean paginated PDFs.',
      icon: Globe,
      accept: '.html,.htm',
      multiple: false,
      mode: 'Local',
      color:
        'text-orange-600 bg-orange-50 border-orange-200 dark:text-orange-400 dark:bg-orange-950/40 dark:border-orange-900/60',
    },
    {
      id: 'md2pdf',
      title: 'Markdown (.md) to PDF',
      shortTitle: 'Markdown → PDF',
      desc: 'Convert formatted Markdown with headings, lists, code boxes & blockquotes.',
      icon: FileCode,
      accept: '.md,.markdown',
      multiple: false,
      mode: 'Local',
      color:
        'text-cyan-600 bg-cyan-50 border-cyan-200 dark:text-cyan-400 dark:bg-cyan-950/40 dark:border-cyan-900/60',
    },
    {
      id: 'txt2pdf',
      title: 'Text / Plain Text to PDF',
      shortTitle: 'Text → PDF',
      desc: 'Transform plain text (.txt) with Unicode safety and automatic pagination.',
      icon: FileType,
      accept: '.txt,.text',
      multiple: false,
      mode: 'Local',
      color:
        'text-purple-600 bg-purple-50 border-purple-200 dark:text-purple-400 dark:bg-purple-950/40 dark:border-purple-900/60',
    },
    {
      id: 'csv2pdf',
      title: 'CSV Table to PDF',
      shortTitle: 'CSV → PDF',
      desc: 'Transform comma-separated spreadsheets (.csv) into styled PDF tables.',
      icon: Sheet,
      accept: '.csv',
      multiple: false,
      mode: 'Local',
      color:
        'text-teal-600 bg-teal-50 border-teal-200 dark:text-teal-400 dark:bg-teal-950/40 dark:border-teal-900/60',
    },
    {
      id: 'docx2pdf',
      title: 'Word (.docx) to PDF',
      shortTitle: 'Word → PDF',
      desc: 'Convert Microsoft Word (.docx, .doc) documents into PDFs.',
      icon: FileCode,
      accept: '.docx,.doc',
      multiple: false,
      mode: 'Server Required',
      color:
        'text-blue-600 bg-blue-50 border-blue-200 dark:text-blue-400 dark:bg-blue-950/40 dark:border-blue-900/60',
    },
    {
      id: 'pptx2pdf',
      title: 'PowerPoint (.pptx) to PDF',
      shortTitle: 'PPTX → PDF',
      desc: 'Convert slide presentations (.pptx, .ppt) into PDF slide decks.',
      icon: Presentation,
      accept: '.pptx,.ppt',
      multiple: false,
      mode: 'Server Required',
      color:
        'text-amber-600 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-950/40 dark:border-amber-900/60',
    },
    {
      id: 'excel2pdf',
      title: 'Excel (.xlsx) to PDF',
      shortTitle: 'Excel → PDF',
      desc: 'Convert spreadsheets (.xlsx, .xls) into clean PDF sheets.',
      icon: Sheet,
      accept: '.xlsx,.xls,.csv',
      multiple: false,
      mode: 'Server Required',
      color:
        'text-emerald-600 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950/40 dark:border-emerald-900/60',
    },
  ];

  const fromPdfTools = [
    {
      id: 'pdf2img',
      title: 'PDF to Images (PNG/JPG)',
      shortTitle: 'PDF → Images',
      desc: 'Render every page to crisp high-resolution images packaged in a ZIP archive.',
      icon: ImageIcon,
      accept: '.pdf',
      multiple: false,
      mode: 'Local',
      color:
        'text-indigo-600 bg-indigo-50 border-indigo-200 dark:text-indigo-400 dark:bg-indigo-950/40 dark:border-indigo-900/60',
    },
    {
      id: 'pdf2md',
      title: 'PDF to Markdown (.md)',
      shortTitle: 'PDF → Markdown',
      desc: 'Convert PDF headings, lists, and paragraphs cleanly into structured Markdown.',
      icon: FileCode,
      accept: '.pdf',
      multiple: false,
      mode: 'Local',
      color:
        'text-purple-600 bg-purple-50 border-purple-200 dark:text-purple-400 dark:bg-purple-950/40 dark:border-purple-900/60',
    },
    {
      id: 'pdf2csv',
      title: 'PDF Tables to CSV',
      shortTitle: 'PDF → CSV',
      desc: 'Reconstruct coordinate-aligned PDF rows & tables directly into a CSV sheet.',
      icon: Sheet,
      accept: '.pdf',
      multiple: false,
      mode: 'Local',
      color:
        'text-teal-600 bg-teal-50 border-teal-200 dark:text-teal-400 dark:bg-teal-950/40 dark:border-teal-900/60',
    },
    {
      id: 'pdf2txt',
      title: 'PDF to Clean Text',
      shortTitle: 'PDF → Text',
      desc: 'Extract clean digital text stream from pages directly inside browser memory.',
      icon: FileDown,
      accept: '.pdf',
      multiple: false,
      mode: 'Local',
      color:
        'text-emerald-600 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950/40 dark:border-emerald-900/60',
    },
    {
      id: 'pdf2pdfa',
      title: 'PDF to PDF/A (Archival)',
      shortTitle: 'PDF → PDF/A',
      desc: 'Strip active scripts & standardize metadata for long-term archival compliance.',
      icon: Archive,
      accept: '.pdf',
      multiple: false,
      mode: 'Local',
      color:
        'text-rose-600 bg-rose-50 border-rose-200 dark:text-rose-400 dark:bg-rose-950/40 dark:border-rose-900/60',
    },
    {
      id: 'pdf2docx',
      title: 'PDF to Word (.docx)',
      shortTitle: 'PDF → Word',
      desc: 'Extract tables, layout, and text into an editable Microsoft Word document.',
      icon: FileCode,
      accept: '.pdf',
      multiple: false,
      mode: 'Server Required',
      color:
        'text-blue-600 bg-blue-50 border-blue-200 dark:text-blue-400 dark:bg-blue-950/40 dark:border-blue-900/60',
    },
  ];

  const clearOutputs = () => {
    if (resultUrl) window.URL.revokeObjectURL(resultUrl);
    setResultUrl(null);
    setResultBlob(null);
    setShowPreview(false);
    setExtractedText('');
    setImgStats(null);
    setImgProgress(null);
    setErrorMsg('');
  };

  // Manage object URLs for image thumbnails cleanly
  useEffect(() => {
    if (activeMode !== 'img2pdf' || files.length === 0) {
      setImageThumbs([]);
      return;
    }
    const created = files.map((file, idx) => ({
      key: `${file.name}-${file.size}-${idx}`,
      file,
      url: URL.createObjectURL(file),
    }));
    setImageThumbs(created);
    return () => {
      created.forEach((item) => URL.revokeObjectURL(item.url));
    };
  }, [files, activeMode]);

  // Reset to directory hub when navbar Convert button is re-tapped
  useEffect(() => {
    if (hubResetSignal > 0) {
      setViewMode('hub');
    }
  }, [hubResetSignal]);

  // Open focused workspace when Command Palette picks a converter
  useEffect(() => {
    if (commandSelectionSignal > 0 && activeConverterMode) {
      setActiveCategory(FROM_PDF_IDS.has(activeConverterMode) ? 'from_pdf' : 'to_pdf');
      setActiveMode(activeConverterMode);
      setViewMode('workspace');
      setFiles([]);
      setPreviewInputPdf(false);
      clearOutputs();
    }
  }, [commandSelectionSignal, activeConverterMode]);

  const currentToolList = activeCategory === 'to_pdf' ? toPdfTools : fromPdfTools;
  const currentMode = currentToolList.find((m) => m.id === activeMode) || currentToolList[0];

  const handleCategorySwitch = (cat) => {
    setActiveCategory(cat);
    const newTool = cat === 'to_pdf' ? 'img2pdf' : 'pdf2img';
    setActiveMode(newTool);
    if (onConverterModeChange) onConverterModeChange(newTool);
    setFiles([]);
    setPreviewInputPdf(false);
    clearOutputs();
  };

  const handleModeSelect = (toolId) => {
    setActiveCategory(FROM_PDF_IDS.has(toolId) ? 'from_pdf' : 'to_pdf');
    setActiveMode(toolId);
    setViewMode('workspace');
    if (onConverterModeChange) onConverterModeChange(toolId);
    setFiles([]);
    setPreviewInputPdf(false);
    clearOutputs();
  };

  const handleFileChange = (e) => {
    clearOutputs();
    setPreviewInputPdf(false);
    if (e.target.files && e.target.files.length > 0) {
      const incoming = Array.from(e.target.files);
      if (activeMode === 'img2pdf') {
        setFiles((prev) => [...prev, ...incoming]);
      } else {
        setFiles(incoming);
      }
      e.target.value = '';
    }
  };

  const removeFile = (idx) => {
    clearOutputs();
    setFiles((prev) => prev.filter((_, i) => i !== idx));
    setPreviewInputPdf(false);
  };

  const moveFile = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= files.length) return;
    clearOutputs();
    setFiles((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const setBlobResult = (blob, name) => {
    if (resultUrl) window.URL.revokeObjectURL(resultUrl);
    setResultBlob(blob);
    setResultUrl(window.URL.createObjectURL(blob));
    setResultFileName(name);
  };

  const handleConvert = async () => {
    if (activeMode === 'html2pdf') {
      if (files.length === 0 && !htmlInput.trim()) {
        setErrorMsg('Please upload an .html file or paste HTML markup below.');
        return;
      }
    } else if (files.length === 0) {
      setErrorMsg('Please select a file to convert.');
      return;
    }

    setLoading(true);
    clearOutputs();
    const formData = new FormData();

    try {
      let endpoint = '';
      let defaultName = 'output.pdf';

      if (activeMode === 'img2pdf') {
        const res = await clientImagesToPdf(
          files,
          pageSize,
          orientation,
          margin,
          imageQuality,
          (current, total) => setImgProgress({ current, total })
        );
        setImgStats({
          originalSize: res.originalSize,
          finalSize: res.finalSize,
          reductionRatio: res.reductionRatio,
          pageCount: res.pageCount,
        });
        setBlobResult(res.blob, 'created_from_images.pdf');
        setLoading(false);
        setImgProgress(null);
        return;
      }
      if (activeMode === 'html2pdf') {
        const source = htmlInput.trim() ? htmlInput : files[0];
        const outName = files[0] ? `${files[0].name.replace(/\.[^/.]+$/, '')}.pdf` : 'webpage.pdf';
        const clientBlob = await clientHtmlToPdf(source);
        setBlobResult(clientBlob, outName);
        setLoading(false);
        return;
      }
      if (activeMode === 'txt2pdf') {
        const clientBlob = await clientTextToPdf(files[0]);
        setBlobResult(clientBlob, `${files[0].name.replace(/\.[^/.]+$/, '')}.pdf`);
        setLoading(false);
        return;
      }
      if (activeMode === 'md2pdf') {
        const clientBlob = await clientMarkdownToPdf(files[0]);
        setBlobResult(clientBlob, `${files[0].name.replace(/\.[^/.]+$/, '')}.pdf`);
        setLoading(false);
        return;
      }
      if (activeMode === 'csv2pdf' || (activeMode === 'excel2pdf' && files[0].name.toLowerCase().endsWith('.csv'))) {
        const clientBlob = await clientCsvToPdf(files[0]);
        setBlobResult(clientBlob, `${files[0].name.replace(/\.[^/.]+$/, '')}.pdf`);
        setLoading(false);
        return;
      }
      if (activeMode === 'pdf2txt') {
        const textResult = await clientExtractPdfText(files[0]);
        setExtractedLabel('Extracted Plain Text');
        setExtractedExt('txt');
        setExtractedText(textResult.fullText || 'No extractable digital text stream found in document.');
        setLoading(false);
        return;
      }
      if (activeMode === 'pdf2md') {
        const mdResult = await clientPdfToMarkdown(files[0]);
        setExtractedLabel(`Converted Markdown (${mdResult.totalPages} pages)`);
        setExtractedExt('md');
        setExtractedText(mdResult.markdown);
        setLoading(false);
        return;
      }
      if (activeMode === 'pdf2csv') {
        const csvResult = await clientPdfToCsv(files[0]);
        setExtractedLabel(`Extracted Table CSV (${csvResult.rowCount} rows)`);
        setExtractedExt('csv');
        setExtractedText(csvResult.csvText || 'No tabular data detected in PDF text stream.');
        setLoading(false);
        return;
      }
      if (activeMode === 'pdf2img') {
        const zipBlob = await clientPdfToImages(files[0], imgFormat, dpi);
        setBlobResult(zipBlob, `${files[0].name.replace(/\.pdf$/i, '')}_images.zip`);
        setLoading(false);
        return;
      }
      if (activeMode === 'pdf2pdfa') {
        const pdfaBlob = await clientPdfToPdfA(files[0]);
        setBlobResult(pdfaBlob, `${files[0].name.replace(/\.pdf$/i, '')}_PDFA.pdf`);
        setLoading(false);
        return;
      }

      // Server-assisted Office endpoints
      if (activeMode === 'docx2pdf') {
        if (backendHealthy === false) {
          throw new Error('Microsoft Word conversion requires the local Python desktop engine (start.ps1 / run_app.bat).');
        }
        endpoint = '/api/convert/docx-to-pdf';
        formData.append('file', files[0]);
        defaultName = `${files[0].name.replace(/\.[^/.]+$/, '')}.pdf`;
      } else if (activeMode === 'pptx2pdf') {
        if (backendHealthy === false) {
          throw new Error('PowerPoint conversion requires the local Python desktop engine (start.ps1 / run_app.bat).');
        }
        endpoint = '/api/convert/pptx-to-pdf';
        formData.append('file', files[0]);
        defaultName = `${files[0].name.replace(/\.[^/.]+$/, '')}.pdf`;
      } else if (activeMode === 'excel2pdf') {
        if (backendHealthy === false) {
          throw new Error('Excel (.xlsx) conversion requires the local Python desktop engine. Use "CSV Table to PDF" for instant in-browser spreadsheets.');
        }
        endpoint = '/api/convert/excel-to-pdf';
        formData.append('file', files[0]);
        defaultName = `${files[0].name.replace(/\.[^/.]+$/, '')}.pdf`;
      } else if (activeMode === 'pdf2docx') {
        if (backendHealthy === false) {
          throw new Error('PDF-to-Word (.docx) requires the local Python engine. Use "PDF to Markdown", "PDF to Clean Text", or "OCR Studio" locally without a server.');
        }
        endpoint = '/api/convert/pdf-to-docx';
        formData.append('file', files[0]);
        defaultName = `${files[0].name.replace(/\.pdf$/i, '')}.docx`;
      }

      const res = await fetch(endpoint, { method: 'POST', body: formData });
      if (!res.ok) {
        if (res.status === 404) {
          throw new Error('Backend server offline (404). Launch the local Python backend to enable Office conversions.');
        }
        let errDetail = 'Conversion failed.';
        try {
          const errJson = await res.json();
          errDetail = errJson.detail || errDetail;
        } catch {}
        throw new Error(errDetail);
      }

      const blob = await res.blob();
      setBlobResult(blob, defaultName);
    } catch (err) {
      setErrorMsg(err.message || 'Conversion encountered an error.');
    } finally {
      setLoading(false);
      setImgProgress(null);
    }
  };

  const copyToClipboard = () => {
    navigator.clipboard.writeText(extractedText);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 2000);
  };

  const downloadExtractedFile = () => {
    const baseName = files[0] ? files[0].name.replace(/\.pdf$/i, '') : 'extracted';
    const mime =
      extractedExt === 'csv'
        ? 'text/csv;charset=utf-8'
        : extractedExt === 'md'
        ? 'text/markdown;charset=utf-8'
        : 'text/plain;charset=utf-8';
    const blob = new Blob([extractedText], { type: mime });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${baseName}.${extractedExt}`;
    link.click();
    window.URL.revokeObjectURL(url);
  };

  const isResultPdf = resultFileName.toLowerCase().endsWith('.pdf');
  const canExecute = files.length > 0 || (activeMode === 'html2pdf' && htmlInput.trim().length > 0);
  const totalInputBytes = files.reduce((sum, f) => sum + (f.size || 0), 0);
  const presetList = Object.values(IMAGE_TO_PDF_PRESETS);

  return (
    <div className="space-y-5">
      {viewMode === 'hub' ? (
        <>
          <div className="text-center max-w-2xl mx-auto">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight text-balance">
              Create &amp; Convert Studio
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 text-pretty">
              Turn images, HTML, Markdown, or CSV into compact PDFs — or export PDFs to images, Markdown, CSV, and archival PDF/A.
            </p>
          </div>

          {/* Segmented Category Filter */}
          <div className="flex justify-center">
            <div className="bg-slate-200/70 dark:bg-slate-900/90 p-1 rounded-2xl grid grid-cols-2 gap-1 border border-slate-300/60 dark:border-slate-800 shadow-xs w-full max-w-md">
              <button
                type="button"
                onClick={() => handleCategorySwitch('to_pdf')}
                className={`flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold cursor-pointer ${
                  activeCategory === 'to_pdf'
                    ? 'bg-red-600 text-white shadow-sm'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-300/40 dark:hover:bg-slate-800'
                }`}
              >
                <FilePlus2 className="w-4 h-4 shrink-0" />
                <span>Convert TO PDF</span>
              </button>
              <button
                type="button"
                onClick={() => handleCategorySwitch('from_pdf')}
                className={`flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] rounded-xl text-xs font-bold cursor-pointer ${
                  activeCategory === 'from_pdf'
                    ? 'bg-red-600 text-white shadow-sm'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-300/40 dark:hover:bg-slate-800'
                }`}
              >
                <ArrowRightLeft className="w-4 h-4 shrink-0" />
                <span>Convert FROM PDF</span>
              </button>
            </div>
          </div>

          {/* Directory Grid (2 cols on phones, 4 cols on desktop) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {currentToolList.map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => handleModeSelect(tool.id)}
                  className="group p-3.5 sm:p-4 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-red-400/70 dark:hover:border-red-500/60 hover:shadow-md text-left flex flex-col justify-between cursor-pointer interactive-card min-h-[132px]"
                >
                  <div className="flex items-start justify-between gap-2 mb-2.5">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 group-hover:scale-105 transition-transform duration-150 ${tool.color}`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md whitespace-nowrap ${
                        tool.mode === 'Local'
                          ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400'
                          : 'bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {tool.mode === 'Local' ? 'In-Browser' : 'Desktop App'}
                    </span>
                  </div>
                  <div>
                    <div className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white group-hover:text-red-600 dark:group-hover:text-red-400 leading-snug mb-1">
                      {tool.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed hidden sm:block text-pretty">
                      {tool.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        /* Focused Distraction-Free Workstation */
        <div className="space-y-4">
          {/* Compact Top Switcher Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() => setViewMode('hub')}
              className="self-start inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer shadow-2xs"
            >
              <ArrowLeft className="w-4 h-4 text-red-600" />
              <span>All Converters</span>
            </button>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {currentToolList.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleModeSelect(t.id)}
                  className={`shrink-0 px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold border cursor-pointer whitespace-nowrap ${
                    activeMode === t.id
                      ? 'bg-red-600 text-white border-red-600 shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                  }`}
                >
                  {t.shortTitle}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-6 lg:p-8 shadow-xs">
            {/* Workstation Header */}
            <div className="flex items-start sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 ${currentMode?.color}`}>
                  {currentMode && <currentMode.icon className="w-5 h-5" />}
                </div>
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
                    {currentMode?.title}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 text-pretty">
                    {currentMode?.desc}
                  </p>
                </div>
              </div>
              <span
                className={`shrink-0 text-[10px] font-bold px-2.5 py-1 rounded-lg ${
                  currentMode?.mode === 'Local'
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-900'
                    : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200/80 dark:border-amber-900'
                }`}
              >
                {currentMode?.mode === 'Local' ? '100% Client RAM' : 'Desktop Engine'}
              </span>
            </div>

            {currentMode.mode === 'Server Required' && backendHealthy === false && (
              <div className="mt-4 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-300 flex items-start gap-2.5">
                <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="leading-relaxed text-pretty">
                  <strong className="font-bold">Desktop Python Engine Required:</strong> Microsoft Office conversions (.docx, .pptx) use local automation (<code className="px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 font-mono">start.ps1</code>). Images, HTML, Markdown, CSV, Text, and PDF-A converters work directly in your browser.
                </div>
              </div>
            )}

            {/* Upload Dropzone */}
            <div className="mt-5">
              <div className="relative border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-red-400 dark:hover:border-red-500 bg-slate-50/70 dark:bg-slate-950/40 hover:bg-red-50/20 dark:hover:bg-red-950/20 rounded-2xl p-6 sm:p-8 text-center cursor-pointer">
                <input
                  type="file"
                  accept={currentMode.accept}
                  multiple={currentMode.multiple}
                  onChange={handleFileChange}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
                <div className="flex flex-col items-center pointer-events-none">
                  <div className="w-11 h-11 rounded-2xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 border border-red-200/70 dark:border-red-900/60 flex items-center justify-center mb-3">
                    <Upload className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                    {files.length > 0
                      ? activeMode === 'img2pdf'
                        ? `${files.length} image(s) queued (${formatBytes(totalInputBytes)}) — tap to add more`
                        : `${files[0].name} (${formatBytes(files[0].size)})`
                      : `Tap or drop ${activeMode === 'img2pdf' ? 'photos / images' : 'file'} here`}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Accepts: {currentMode.accept} • Zero server uploads
                  </p>
                </div>
              </div>
            </div>

            {/* Paste HTML Option */}
            {activeMode === 'html2pdf' && (
              <div className="mt-4">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Or Paste Raw HTML Markup Directly
                </label>
                <textarea
                  rows={5}
                  value={htmlInput}
                  onChange={(e) => setHtmlInput(e.target.value)}
                  placeholder="<h1>Project Report</h1><p>Paste your HTML content here...</p>"
                  className="w-full text-xs font-mono p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-red-500"
                />
              </div>
            )}

            {/* Source PDF Preview Bar */}
            {files.length > 0 && !currentMode.multiple && files[0]?.name.toLowerCase().endsWith('.pdf') && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                  {files[0].name}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewInputPdf((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-indigo-600 dark:text-indigo-400 font-bold hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                >
                  {previewInputPdf ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{previewInputPdf ? 'Hide Source Preview' : 'Preview PDF'}</span>
                </button>
              </div>
            )}

            {previewInputPdf && files[0]?.name.toLowerCase().endsWith('.pdf') && (
              <PdfPreview
                file={files[0]}
                fileName={files[0].name}
                onClose={() => setPreviewInputPdf(false)}
              />
            )}

            {/* Image Queue Thumbnail Grid (Images to PDF) */}
            {activeMode === 'img2pdf' && imageThumbs.length > 0 && (
              <div className="mt-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                    Page Order ({imageThumbs.length} images • {formatBytes(totalInputBytes)})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      clearOutputs();
                      setFiles([]);
                    }}
                    className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline px-2 py-1 cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                  {imageThumbs.map((thumb, idx) => (
                    <div
                      key={thumb.key}
                      className="rounded-xl p-1.5 border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex flex-col gap-1.5"
                    >
                      <div className="relative aspect-[4/3] rounded-lg overflow-hidden bg-slate-200/70 dark:bg-slate-900">
                        <img
                          src={thumb.url}
                          alt={thumb.file.name}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-slate-900/75 text-white text-[10px] font-bold tabular-nums">
                          {idx + 1}
                        </span>
                        <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-slate-900/75 text-white text-[10px] font-semibold tabular-nums">
                          {formatBytes(thumb.file.size)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-1 px-0.5">
                        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate flex-1">
                          {thumb.file.name}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveFile(idx, -1)}
                          className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                          title="Move earlier"
                          aria-label={`Move ${thumb.file.name} left`}
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === imageThumbs.length - 1}
                          onClick={() => moveFile(idx, 1)}
                          className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                          title="Move later"
                          aria-label={`Move ${thumb.file.name} right`}
                        >
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFile(idx)}
                          className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="Remove image"
                          aria-label={`Remove ${thumb.file.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Image-to-PDF Quality Compression & Page Settings */}
            {activeMode === 'img2pdf' && (
              <div className="mt-5 p-4 bg-slate-50/90 dark:bg-slate-950/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-red-600" />
                      <span>Output Size &amp; Image Compression</span>
                    </span>
                    <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                      Fixes multi-MB photo bloat
                    </span>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                    {presetList.map((preset) => {
                      const active = imageQuality === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setImageQuality(preset.id)}
                          className={`p-2.5 sm:p-3 rounded-xl border text-left cursor-pointer min-h-[56px] ${
                            active
                              ? 'border-red-500 bg-white dark:bg-slate-900 ring-2 ring-red-500/20'
                              : 'border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className={`text-xs font-bold ${active ? 'text-red-600 dark:text-red-400' : 'text-slate-800 dark:text-slate-100'}`}>
                              {preset.label}
                            </span>
                            {preset.id === 'balanced' && (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400">
                                Default
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                            {preset.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {imageQuality === 'original' && totalInputBytes > 12 * 1024 * 1024 && (
                    <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-300 font-medium tabular-nums">
                      Original mode embeds {formatBytes(totalInputBytes)} verbatim. Switch to Smart Document to cut file size by ~90%.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Page Sizing
                    </label>
                    <select
                      value={pageSize}
                      onChange={(e) => setPageSize(e.target.value)}
                      className="w-full h-10 px-3 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                    >
                      <option value="a4">Standard A4 (Recommended)</option>
                      <option value="letter">US Letter (8.5 × 11 in)</option>
                      <option value="fit">Fit to Scaled Image Aspect</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Page Orientation
                    </label>
                    <select
                      value={orientation}
                      onChange={(e) => setOrientation(e.target.value)}
                      className="w-full h-10 px-3 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                    >
                      <option value="auto">Auto (Portrait / Landscape)</option>
                      <option value="portrait">Portrait (Vertical)</option>
                      <option value="landscape">Landscape (Horizontal)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Page Margins
                    </label>
                    <select
                      value={margin}
                      onChange={(e) => setMargin(Number(e.target.value))}
                      className="w-full h-10 px-3 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                    >
                      <option value={15}>Clean Border (15 pt)</option>
                      <option value={0}>Edge-to-Edge (0 pt)</option>
                      <option value={30}>Wide Print Margin (30 pt)</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* PDF to Image Config */}
            {activeMode === 'pdf2img' && (
              <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-slate-50 dark:bg-slate-950/60 rounded-2xl border border-slate-200 dark:border-slate-800">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Image Format
                  </label>
                  <select
                    value={imgFormat}
                    onChange={(e) => setImgFormat(e.target.value)}
                    className="w-full h-10 px-3 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  >
                    <option value="png">PNG (Lossless &amp; Crisp)</option>
                    <option value="jpg">JPG (Smaller file size)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Resolution (DPI)
                  </label>
                  <select
                    value={dpi}
                    onChange={(e) => setDpi(Number(e.target.value))}
                    className="w-full h-10 px-3 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  >
                    <option value={72}>72 DPI (Web)</option>
                    <option value={150}>150 DPI (Recommended Clarity)</option>
                    <option value={300}>300 DPI (Ultra Print Quality)</option>
                  </select>
                </div>
              </div>
            )}

            {/* Live Image Optimization Progress */}
            {loading && imgProgress && (
              <div className="mt-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 mb-2 tabular-nums">
                  <span>Optimizing &amp; embedding image {imgProgress.current} of {imgProgress.total}...</span>
                  <span>{Math.round((imgProgress.current / imgProgress.total) * 100)}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-red-600 rounded-full transition-all duration-150"
                    style={{ width: `${Math.round((imgProgress.current / imgProgress.total) * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="mt-4 p-3.5 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-400 text-xs rounded-xl flex items-center gap-2 border border-red-200 dark:border-red-900/60">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Output Size Reduction Banner */}
            {imgStats && resultUrl && (
              <div className="mt-4 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900 dark:text-emerald-200 tabular-nums">
                <div className="flex items-center gap-2 font-bold">
                  <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    PDF Built ({imgStats.pageCount} {imgStats.pageCount === 1 ? 'page' : 'pages'}): {formatBytes(imgStats.originalSize)} &rarr; {formatBytes(imgStats.finalSize)}
                  </span>
                </div>
                {imgStats.reductionRatio > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-600 text-white font-bold text-[11px]">
                    {imgStats.reductionRatio}% smaller
                  </span>
                )}
              </div>
            )}

            {/* Action & Result Controls (Full-width touch friendly on mobile) */}
            <div className="mt-5 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
              <button
                type="button"
                onClick={handleConvert}
                disabled={loading || !canExecute}
                className="flex items-center justify-center gap-2 px-6 py-3 min-h-[46px] rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs sm:text-sm shadow-md shadow-red-200 dark:shadow-red-950/40 disabled:opacity-50 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Converting...</span>
                  </>
                ) : (
                  <>
                    <span>Convert {currentMode?.shortTitle || currentMode?.title}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              {resultUrl && (
                <>
                  <a
                    href={resultUrl}
                    download={resultFileName}
                    className="flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm shadow-md shadow-emerald-200 dark:shadow-emerald-950/40"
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
                          : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-200 dark:shadow-indigo-950/40'
                      }`}
                    >
                      {showPreview ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      <span>{showPreview ? 'Hide Preview' : 'Preview PDF'}</span>
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Continue Working With Generated PDF */}
            {resultBlob && isResultPdf && (onChainToCore || onChainToTab) && (
              <div className="mt-5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-red-500" />
                  <span>Continue With This PDF</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {onChainToCore &&
                    [
                      ['compress', 'Compress'],
                      ['sign', 'Sign PDF'],
                      ['pagenumber', 'Page Numbers'],
                      ['watermark', 'Watermark'],
                      ['protect', 'Protect'],
                    ].map(([toolId, lbl]) => (
                      <button
                        key={toolId}
                        type="button"
                        onClick={() => onChainToCore(toolId, new File([resultBlob], resultFileName, { type: 'application/pdf' }))}
                        className="px-3 py-1.5 min-h-[36px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-red-500 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-red-600 cursor-pointer"
                      >
                        &rarr; {lbl}
                      </button>
                    ))}
                  {onChainToTab && (
                    <button
                      type="button"
                      onClick={() => onChainToTab('visual', new File([resultBlob], resultFileName, { type: 'application/pdf' }))}
                      className="px-3 py-1.5 min-h-[36px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-red-500 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-red-600 cursor-pointer"
                    >
                      &rarr; Organize Pages
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Live PDF Preview */}
            {showPreview && resultUrl && isResultPdf && (
              <PdfPreview
                url={resultUrl}
                fileName={resultFileName}
                onClose={() => setShowPreview(false)}
              />
            )}

            {/* Extracted Text / Markdown / CSV Output */}
            {extractedText && (
              <div className="mt-5 border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-slate-50 dark:bg-slate-950/60">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800 mb-3">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <CheckCircle className="w-3.5 h-3.5 text-emerald-500" />
                    {extractedLabel}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={copyToClipboard}
                      className="flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedText ? 'Copied!' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={downloadExtractedFile}
                      className="flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>.{extractedExt.toUpperCase()}</span>
                    </button>
                  </div>
                </div>
                <textarea
                  readOnly
                  rows={10}
                  value={extractedText}
                  className="w-full text-xs font-mono bg-white dark:bg-slate-900 p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 focus:outline-none"
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
