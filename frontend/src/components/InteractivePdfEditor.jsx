import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  ChevronLeft,
  ChevronRight,
  PenTool,
  Type,
  Highlighter,
  Stamp,
  Crop,
  Eraser,
  ShieldAlert,
  GitCompare,
  Trash2,
  Loader2,
  CheckCircle,
  AlertCircle,
  Upload,
  Download,
  Undo2,
} from 'lucide-react';
import {
  clientCropPdf,
  clientSignPdf,
  clientEditAnnotatePdf,
  clientRedactPdf,
  clientComparePdfSummary,
  clientRenderComparePage,
  destroyPdfJsDoc,
} from '../services/clientPdfService';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
}

function createTypedSignaturePng(text, style = 'cursive', color = '#0f172a') {
  const canvas = document.createElement('canvas');
  canvas.width = 520;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const fontMap = {
    cursive: 'italic 64px "Brush Script MT", "Segoe Script", Georgia, cursive',
    serif: 'italic 600 54px Georgia, "Times New Roman", serif',
    clean: '700 48px system-ui, -apple-system, sans-serif',
  };

  ctx.fillStyle = color;
  ctx.font = fontMap[style] || fontMap.cursive;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text || 'Signature', canvas.width / 2, canvas.height / 2);
  return canvas.toDataURL('image/png');
}

export default function InteractivePdfEditor({ mode, file, onOutputReady, onChainError }) {
  const canvasRef = useRef(null);
  const sigPadRef = useRef(null);
  const drawCanvasRef = useRef(null);
  const pdfDocRef = useRef(null);
  const renderTaskRef = useRef(null);

  const [numPages, setNumPages] = useState(0);
  const [pageNum, setPageNum] = useState(1);
  const [canvasDims, setCanvasDims] = useState({ width: 595, height: 842 });
  const [loadingPage, setLoadingPage] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // ---------------- CROP STATE ----------------
  const [cropMargins, setCropMargins] = useState({ topPct: 8, bottomPct: 8, leftPct: 8, rightPct: 8 });
  const [cropApplyAll, setCropApplyAll] = useState(true);
  const [dragBox, setDragBox] = useState(null);

  // ---------------- SIGN STATE ----------------
  const [sigTab, setSigTab] = useState('draw'); // 'draw' | 'type' | 'upload'
  const [sigColor, setSigColor] = useState('#0f172a');
  const [typedSig, setTypedSig] = useState('Shiva Ganesh');
  const [typedStyle, setTypedStyle] = useState('cursive');
  const [signatureDataUrl, setSignatureDataUrl] = useState('');
  const [sigSizePct, setSigSizePct] = useState(26);
  const [sigDateStamp, setSigDateStamp] = useState(true);
  const [sigApplyMode, setSigApplyMode] = useState('custom'); // 'custom' | 'last' | 'all'
  const [sigPlacements, setSigPlacements] = useState([]);
  const [isDrawingSig, setIsDrawingSig] = useState(false);

  // ---------------- REDACT STATE ----------------
  const [redactRects, setRedactRects] = useState({}); // { [pageNum]: [{ xPct, yPct, wPct, hPct }] }
  const [redactTerms, setRedactTerms] = useState('');
  const [autoPii, setAutoPii] = useState([]);
  const [flattenRedact, setFlattenRedact] = useState(true);

  // ---------------- EDIT / ANNOTATE STATE ----------------
  const [editTool, setEditTool] = useState('text'); // 'text' | 'highlight' | 'stamp' | 'draw'
  const [editText, setEditText] = useState('Reviewed & Approved');
  const [editStamp, setEditStamp] = useState('APPROVED');
  const [editColor, setEditColor] = useState('#dc2626');
  const [editFontSize, setEditFontSize] = useState(14);
  const [annotations, setAnnotations] = useState([]);
  const [isFreehandDrawing, setIsFreehandDrawing] = useState(false);

  // ---------------- COMPARE STATE ----------------
  const [compareFileB, setCompareFileB] = useState(null);
  const [compareSummary, setCompareSummary] = useState(null);
  const [compareView, setCompareView] = useState(null);
  const [compareTab, setCompareTab] = useState('visual'); // 'visual' | 'text'

  // Reset local editor artifacts when switching mode or uploading a new primary file
  useEffect(() => {
    setPageNum(1);
    setErrorMsg('');
    setStatusMsg('');
    setSigPlacements([]);
    setRedactRects({});
    setAnnotations([]);
    setDragBox(null);
    setCompareSummary(null);
    setCompareView(null);
  }, [mode, file]);

  // Keep typed signature synced cleanly when typing tab is active
  useEffect(() => {
    if (mode === 'sign' && sigTab === 'type') {
      setSignatureDataUrl(createTypedSignaturePng(typedSig, typedStyle, sigColor));
    }
  }, [mode, sigTab, typedSig, typedStyle, sigColor]);

  // Load main PDF document into pdf.js (skip for empty file)
  useEffect(() => {
    if (!file || mode === 'compare') return;
    let cancelled = false;

    const load = async () => {
      setLoadingPage(true);
      try {
        if (pdfDocRef.current) {
          await destroyPdfJsDoc(pdfDocRef.current);
          pdfDocRef.current = null;
        }
        const buf = await file.arrayBuffer();
        const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
        if (cancelled) {
          await destroyPdfJsDoc(doc);
          return;
        }
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        setPageNum(1);
      } catch (err) {
        if (!cancelled) setErrorMsg(err?.message || 'Unable to load PDF pages for visual editing.');
      } finally {
        if (!cancelled) setLoadingPage(false);
      }
    };

    load();
    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {}
      }
      if (pdfDocRef.current) {
        destroyPdfJsDoc(pdfDocRef.current);
        pdfDocRef.current = null;
      }
    };
  }, [file, mode]);

  const renderActivePage = useCallback(async () => {
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || pageNum < 1 || pageNum > doc.numPages) return;

    if (renderTaskRef.current) {
      try {
        renderTaskRef.current.cancel();
      } catch {}
      renderTaskRef.current = null;
    }

    setLoadingPage(true);
    try {
      const page = await doc.getPage(pageNum);
      const baseVp = page.getViewport({ scale: 1.0 });
      const targetWidth = Math.min(680, Math.max(300, (canvas.parentElement?.parentElement?.clientWidth || 640) - 32));
      const scale = targetWidth / baseVp.width;
      const vp = page.getViewport({ scale });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.floor(vp.width * dpr);
      canvas.height = Math.floor(vp.height * dpr);
      canvas.style.width = `${Math.floor(vp.width)}px`;
      canvas.style.height = `${Math.floor(vp.height)}px`;
      setCanvasDims({ width: Math.floor(vp.width), height: Math.floor(vp.height) });

      if (drawCanvasRef.current) {
        drawCanvasRef.current.width = Math.floor(vp.width);
        drawCanvasRef.current.height = Math.floor(vp.height);
      }

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const task = page.render({ canvasContext: ctx, viewport: vp });
      renderTaskRef.current = task;
      await task.promise;
    } catch (err) {
      if (err?.name !== 'RenderingCancelledException') {
        console.warn('Interactive canvas render warning:', err);
      }
    } finally {
      setLoadingPage(false);
    }
  }, [pageNum]);

  useEffect(() => {
    if (numPages > 0 && mode !== 'compare') {
      renderActivePage();
    }
  }, [numPages, pageNum, mode, renderActivePage]);

  // Helper: normalized (0..1) coordinates relative to page canvas (mouse & touch)
  const getNormCoords = (e) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { xPct: 0, yPct: 0 };
    const pt = e.touches?.[0] || e.changedTouches?.[0] || e;
    const xPct = Math.max(0, Math.min(1, (pt.clientX - rect.left) / rect.width));
    const yPct = Math.max(0, Math.min(1, (pt.clientY - rect.top) / rect.height));
    return { xPct, yPct };
  };

  // Canvas pointer interactions per mode
  const handleStageMouseDown = (e) => {
    if (loadingPage) return;
    const { xPct, yPct } = getNormCoords(e);

    if (mode === 'crop' || mode === 'redact' || (mode === 'edit' && editTool === 'highlight')) {
      setDragBox({ startX: xPct, startY: yPct, curX: xPct, curY: yPct });
      return;
    }

    if (mode === 'edit' && editTool === 'draw' && drawCanvasRef.current) {
      setIsFreehandDrawing(true);
      const ctx = drawCanvasRef.current.getContext('2d');
      ctx.strokeStyle = editColor;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(xPct * drawCanvasRef.current.width, yPct * drawCanvasRef.current.height);
      return;
    }

    if (mode === 'edit' && (editTool === 'text' || editTool === 'stamp')) {
      const clampedX = Math.min(0.88, Math.max(0.02, xPct));
      const clampedY = Math.min(0.94, Math.max(0.02, yPct));
      setAnnotations((prev) => [
        ...prev,
        {
          id: `ann-${Date.now()}-${Math.random()}`,
          pageNumber: pageNum,
          type: editTool,
          xPct: clampedX,
          yPct: clampedY,
          text: editTool === 'text' ? editText : editStamp,
          colorHex: editColor,
          fontSize: editFontSize,
          bold: true,
        },
      ]);
      return;
    }

    if (mode === 'sign') {
      if (!signatureDataUrl) {
        setErrorMsg('Draw, type, or upload your signature above first, then click the page to place it.');
        return;
      }
      setErrorMsg('');
      const clampedX = Math.min(0.95 - sigSizePct / 100, Math.max(0.02, xPct - sigSizePct / 200));
      const clampedY = Math.min(0.90, Math.max(0.02, yPct - 0.04));
      setSigPlacements((prev) => [
        ...prev,
        {
          id: `sig-${Date.now()}`,
          pageNumber: pageNum,
          xPct: clampedX,
          yPct: clampedY,
          widthPct: sigSizePct / 100,
          heightPct: 0.09,
        },
      ]);
    }
  };

  const handleStageMouseMove = (e) => {
    if (dragBox) {
      const { xPct, yPct } = getNormCoords(e);
      setDragBox((prev) => (prev ? { ...prev, curX: xPct, curY: yPct } : null));
    } else if (isFreehandDrawing && drawCanvasRef.current) {
      const { xPct, yPct } = getNormCoords(e);
      const ctx = drawCanvasRef.current.getContext('2d');
      ctx.lineTo(xPct * drawCanvasRef.current.width, yPct * drawCanvasRef.current.height);
      ctx.stroke();
    }
  };

  const handleStageMouseUp = () => {
    if (isFreehandDrawing && drawCanvasRef.current) {
      setIsFreehandDrawing(false);
      const dataUrl = drawCanvasRef.current.toDataURL('image/png');
      const ctx = drawCanvasRef.current.getContext('2d');
      ctx.clearRect(0, 0, drawCanvasRef.current.width, drawCanvasRef.current.height);
      setAnnotations((prev) => [
        ...prev,
        {
          id: `draw-${Date.now()}`,
          pageNumber: pageNum,
          type: 'image',
          xPct: 0,
          yPct: 0,
          widthPct: 1,
          heightPct: 1,
          imageDataUrl: dataUrl,
          label: `Freehand ink (Page ${pageNum})`,
        },
      ]);
    }

    if (!dragBox) return;
    const xPct = Math.min(dragBox.startX, dragBox.curX);
    const yPct = Math.min(dragBox.startY, dragBox.curY);
    const wPct = Math.abs(dragBox.curX - dragBox.startX);
    const hPct = Math.abs(dragBox.curY - dragBox.startY);
    setDragBox(null);

    if (wPct < 0.02 || hPct < 0.015) return;

    if (mode === 'crop') {
      setCropMargins({
        leftPct: Math.round(xPct * 100),
        topPct: Math.round(yPct * 100),
        rightPct: Math.max(0, Math.round((1 - xPct - wPct) * 100)),
        bottomPct: Math.max(0, Math.round((1 - yPct - hPct) * 100)),
      });
    } else if (mode === 'redact') {
      setRedactRects((prev) => ({
        ...prev,
        [pageNum]: [...(prev[pageNum] || []), { xPct, yPct, wPct, hPct }],
      }));
    } else if (mode === 'edit' && editTool === 'highlight') {
      setAnnotations((prev) => [
        ...prev,
        {
          id: `hl-${Date.now()}`,
          pageNumber: pageNum,
          type: 'highlight',
          xPct,
          yPct,
          widthPct: wPct,
          heightPct: hPct,
          colorHex: '#fde047',
          opacity: 0.4,
          text: 'Highlight Box',
        },
      ]);
    }
  };

  // ---------------- SIGNATURE PAD HANDLERS ----------------
  const startSigDraw = (e) => {
    const pad = sigPadRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const ctx = pad.getContext('2d');
    ctx.strokeStyle = sigColor;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo((clientX - rect.left) * (pad.width / rect.width), (clientY - rect.top) * (pad.height / rect.height));
    setIsDrawingSig(true);
  };

  const moveSigDraw = (e) => {
    if (!isDrawingSig || !sigPadRef.current) return;
    const pad = sigPadRef.current;
    const rect = pad.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const ctx = pad.getContext('2d');
    ctx.lineTo((clientX - rect.left) * (pad.width / rect.width), (clientY - rect.top) * (pad.height / rect.height));
    ctx.stroke();
  };

  const endSigDraw = () => {
    if (!isDrawingSig || !sigPadRef.current) return;
    setIsDrawingSig(false);
    setSignatureDataUrl(sigPadRef.current.toDataURL('image/png'));
  };

  const clearSigPad = () => {
    if (sigPadRef.current) {
      const ctx = sigPadRef.current.getContext('2d');
      ctx.clearRect(0, 0, sigPadRef.current.width, sigPadRef.current.height);
    }
    setSignatureDataUrl('');
  };

  const handleSigImageUpload = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        c.getContext('2d').drawImage(img, 0, 0);
        setSignatureDataUrl(c.toDataURL('image/png'));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(f);
  };

  // ---------------- EXPORT HANDLERS ----------------
  const executeVisualTool = async () => {
    setErrorMsg('');
    setProcessing(true);
    try {
      if (mode === 'crop') {
        const blob = await clientCropPdf(file, cropMargins, cropApplyAll ? 'all' : String(pageNum));
        onOutputReady(blob, `cropped_${file.name}`, 'Vector crop applied without quality loss.');
      } else if (mode === 'sign') {
        const dateStr = sigDateStamp ? `Signed ${new Date().toLocaleDateString()}` : '';
        const blob = await clientSignPdf(file, {
          signatureDataUrl,
          placements: sigApplyMode === 'custom' ? sigPlacements : [],
          applyTo: sigApplyMode === 'custom' ? 'last' : sigApplyMode,
          dateText: dateStr,
        });
        onOutputReady(blob, `signed_${file.name}`, 'Signature embedded into document.');
      } else if (mode === 'redact') {
        const terms = redactTerms.split(',').map((s) => s.trim()).filter(Boolean);
        const res = await clientRedactPdf(file, {
          rectsByPage: redactRects,
          searchTerms: terms,
          autoPii,
          flattenRaster: flattenRedact,
          onProgress: ({ status }) => setStatusMsg(status),
        });
        onOutputReady(
          res.blob,
          `redacted_${file.name}`,
          `Permanently blacked out ${res.redactedCount} region(s)${flattenRedact ? ' & destroyed hidden text layer' : ''}.`
        );
      } else if (mode === 'edit') {
        const blob = await clientEditAnnotatePdf(file, annotations);
        onOutputReady(blob, `annotated_${file.name}`, `Saved ${annotations.length} annotation(s) cleanly.`);
      }
    } catch (err) {
      const msg = err?.message || 'Processing error.';
      setErrorMsg(msg);
      if (onChainError) onChainError(msg);
    } finally {
      setProcessing(false);
      setStatusMsg('');
    }
  };

  // ---------------- COMPARE HANDLERS ----------------
  const runCompare = async (targetPage = 1) => {
    if (!file || !compareFileB) {
      setErrorMsg('Please select both Document A (above) and Document B below to compare.');
      return;
    }
    setProcessing(true);
    setErrorMsg('');
    try {
      const [summary, visual] = await Promise.all([
        compareSummary ? Promise.resolve(compareSummary) : clientComparePdfSummary(file, compareFileB),
        clientRenderComparePage(file, compareFileB, targetPage),
      ]);
      setCompareSummary(summary);
      setCompareView(visual);
      setPageNum(targetPage);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to compare documents.');
    } finally {
      setProcessing(false);
    }
  };

  const downloadCompareReport = () => {
    if (!compareSummary) return;
    const lines = [
      `MyPDF Studio — PDF Comparison Report`,
      `Document A: ${file.name} (${compareSummary.totalPagesA} pages)`,
      `Document B: ${compareFileB.name} (${compareSummary.totalPagesB} pages)`,
      `Changed Pages: ${compareSummary.changedPageCount} of ${compareSummary.maxPages}`,
      '',
    ];
    for (const d of compareSummary.pageDiffs) {
      lines.push(`=== Page ${d.pageNumber} [${d.status.toUpperCase()}] ===`);
      if (d.removed.length) lines.push(...d.removed.map((r) => `- ${r}`));
      if (d.added.length) lines.push(...d.added.map((a) => `+ ${a}`));
      if (!d.removed.length && !d.added.length) lines.push('(No text differences detected)');
      lines.push('');
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `compare_report_${file.name.replace(/\.pdf$/i, '')}.txt`;
    link.click();
    window.URL.revokeObjectURL(url);
  };

  // ---------------- COMPARE UI MODE ----------------
  if (mode === 'compare') {
    const activePageDiff = compareSummary?.pageDiffs?.[pageNum - 1];
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
            <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Document A (Original)</span>
            <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{file?.name}</p>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              Document B (Modified Version)
            </label>
            <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-red-500 bg-white dark:bg-slate-900 text-xs cursor-pointer">
              <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                {compareFileB ? compareFileB.name : 'Select second PDF to compare...'}
              </span>
              <Upload className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="file"
                accept=".pdf"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.[0]) {
                    setCompareFileB(e.target.files[0]);
                    setCompareSummary(null);
                    setCompareView(null);
                  }
                }}
              />
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => runCompare(1)}
            disabled={processing || !compareFileB}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs shadow-sm disabled:opacity-50 cursor-pointer"
          >
            {processing ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitCompare className="w-4 h-4" />}
            <span>{processing ? 'Analyzing Diff...' : 'Compare Both PDFs'}</span>
          </button>

          {compareSummary && (
            <button
              type="button"
              onClick={downloadCompareReport}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download Diff Report</span>
            </button>
          )}
        </div>

        {errorMsg && (
          <div className="p-3 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-400 text-xs rounded-xl flex items-center gap-2 border border-red-200 dark:border-red-900/60">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {compareSummary && compareView && (
          <div className="space-y-4">
            {/* Summary Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
              <div className="flex items-center gap-3">
                <CheckCircle className="w-4 h-4 text-emerald-500" />
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  {compareSummary.changedPageCount} of {compareSummary.maxPages} page(s) modified
                </span>
                <span className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-bold text-[10px]">
                  {compareView.changePct}% visual pixel delta
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setCompareTab('visual')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                      compareTab === 'visual' ? 'bg-white dark:bg-slate-900 text-red-600 shadow-2xs' : 'text-slate-500'
                    }`}
                  >
                    Visual Overlay
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompareTab('text')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                      compareTab === 'text' ? 'bg-white dark:bg-slate-900 text-red-600 shadow-2xs' : 'text-slate-500'
                    }`}
                  >
                    Text Diff
                  </button>
                </div>

                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-lg">
                  <button
                    type="button"
                    disabled={pageNum <= 1 || processing}
                    onClick={() => runCompare(pageNum - 1)}
                    className="disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-bold text-[11px] tabular-nums">
                    Page {pageNum} / {compareSummary.maxPages}
                  </span>
                  <button
                    type="button"
                    disabled={pageNum >= compareSummary.maxPages || processing}
                    onClick={() => runCompare(pageNum + 1)}
                    className="disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {compareTab === 'visual' ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span className="text-[11px] font-bold text-slate-500 block mb-2">Document A (Original)</span>
                  {compareView.imgA ? (
                    <img src={compareView.imgA} alt="Doc A" className="w-full rounded border border-slate-200" />
                  ) : (
                    <div className="py-12 text-center text-xs text-slate-400">Page not in Document A</div>
                  )}
                </div>
                <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span className="text-[11px] font-bold text-slate-500 block mb-2">Document B (Modified)</span>
                  {compareView.imgB ? (
                    <img src={compareView.imgB} alt="Doc B" className="w-full rounded border border-slate-200" />
                  ) : (
                    <div className="py-12 text-center text-xs text-slate-400">Page not in Document B</div>
                  )}
                </div>
                <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-rose-300 dark:border-rose-800">
                  <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 block mb-2">
                    Highlighted Differences
                  </span>
                  <img src={compareView.diffOverlayUrl} alt="Visual Diff" className="w-full rounded border border-slate-200" />
                </div>
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3 text-xs font-mono max-h-96 overflow-y-auto">
                {activePageDiff?.removed.length === 0 && activePageDiff?.added.length === 0 ? (
                  <p className="text-slate-500">No text differences found on Page {pageNum}.</p>
                ) : (
                  <>
                    {activePageDiff?.removed.map((r, i) => (
                      <div key={`rem-${i}`} className="p-2 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-l-4 border-rose-500">
                        - {r}
                      </div>
                    ))}
                    {activePageDiff?.added.map((a, i) => (
                      <div key={`add-${i}`} className="p-2 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-l-4 border-emerald-500">
                        + {a}
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // ---------------- VISUAL PAGE TOOLS: CROP / SIGN / REDACT / EDIT ----------------
  const pageRedacts = redactRects[pageNum] || [];
  const pageAnns = annotations.filter((a) => a.pageNumber === pageNum);
  const pageSigs = sigPlacements.filter((s) => s.pageNumber === pageNum);

  const previewCropRect = {
    left: `${cropMargins.leftPct}%`,
    top: `${cropMargins.topPct}%`,
    width: `${Math.max(5, 100 - cropMargins.leftPct - cropMargins.rightPct)}%`,
    height: `${Math.max(5, 100 - cropMargins.topPct - cropMargins.bottomPct)}%`,
  };

  return (
    <div className="space-y-5">
      {/* Mode-specific Control Panel */}
      {mode === 'crop' && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
          {[
            ['topPct', 'Top Margin'],
            ['bottomPct', 'Bottom Margin'],
            ['leftPct', 'Left Margin'],
            ['rightPct', 'Right Margin'],
          ].map(([key, label]) => (
            <div key={key}>
              <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                {label}: {cropMargins[key]}%
              </label>
              <input
                type="range"
                min="0"
                max="40"
                value={cropMargins[key]}
                onChange={(e) => setCropMargins((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                className="w-full"
              />
            </div>
          ))}
          <div className="flex flex-col justify-center">
            <label className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={cropApplyAll}
                onChange={(e) => setCropApplyAll(e.target.checked)}
              />
              <span>All Pages</span>
            </label>
            <button
              type="button"
              onClick={() => setCropMargins({ topPct: 0, bottomPct: 0, leftPct: 0, rightPct: 0 })}
              className="mt-1.5 text-[11px] text-red-600 font-bold text-left cursor-pointer"
            >
              Reset Crop
            </button>
          </div>
        </div>
      )}

      {mode === 'sign' && (
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-1.5">
              {[
                ['draw', 'Draw Signature', PenTool],
                ['type', 'Type Signature', Type],
                ['upload', 'Upload Image', Upload],
              ].map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSigTab(id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                    sigTab === id
                      ? 'bg-red-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {['#0f172a', '#1d4ed8', '#dc2626'].map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setSigColor(col)}
                  style={{ backgroundColor: col }}
                  className={`w-5 h-5 rounded-full cursor-pointer border-2 ${
                    sigColor === col ? 'border-amber-400 scale-110' : 'border-white'
                  }`}
                  title="Ink Color"
                />
              ))}
            </div>
          </div>

          {sigTab === 'draw' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-500">Draw smoothly inside the box below:</span>
                <button type="button" onClick={clearSigPad} className="text-rose-600 font-bold text-[11px] cursor-pointer">
                  Clear Pad
                </button>
              </div>
              <canvas
                ref={sigPadRef}
                width={520}
                height={130}
                onMouseDown={startSigDraw}
                onMouseMove={moveSigDraw}
                onMouseUp={endSigDraw}
                onMouseLeave={endSigDraw}
                onTouchStart={startSigDraw}
                onTouchMove={moveSigDraw}
                onTouchEnd={endSigDraw}
                className="w-full max-w-md h-28 bg-slate-50 border border-slate-300 rounded-xl cursor-crosshair touch-none"
              />
            </div>
          )}

          {sigTab === 'type' && (
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={typedSig}
                onChange={(e) => setTypedSig(e.target.value)}
                placeholder="Type your signature..."
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-medium w-60"
              />
              <select
                value={typedStyle}
                onChange={(e) => setTypedStyle(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="cursive">Handwritten Cursive</option>
                <option value="serif">Executive Serif Italic</option>
                <option value="clean">Modern Bold</option>
              </select>
              {signatureDataUrl && (
                <img src={signatureDataUrl} alt="Preview" className="h-12 bg-white rounded border border-slate-200 px-2" />
              )}
            </div>
          )}

          {sigTab === 'upload' && (
            <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>Upload Signature PNG / JPG</span>
              <input type="file" accept="image/png,image/jpeg" onChange={handleSigImageUpload} className="hidden" />
            </label>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <label className="font-semibold block mb-1">Placement Mode</label>
              <select
                value={sigApplyMode}
                onChange={(e) => setSigApplyMode(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
              >
                <option value="custom">Click on Page Preview Below ({sigPlacements.length} placed)</option>
                <option value="last">Auto Stamp Bottom-Right (Last Page)</option>
                <option value="all">Auto Stamp Bottom-Right (All Pages)</option>
              </select>
            </div>
            <div>
              <label className="font-semibold block mb-1">Signature Width: {sigSizePct}%</label>
              <input
                type="range"
                min="12"
                max="45"
                value={sigSizePct}
                onChange={(e) => setSigSizePct(Number(e.target.value))}
                className="w-full"
              />
            </div>
            <div className="flex items-center gap-2 pt-4">
              <input
                id="sigDateChk"
                type="checkbox"
                checked={sigDateStamp}
                onChange={(e) => setSigDateStamp(e.target.checked)}
              />
              <label htmlFor="sigDateChk" className="font-semibold cursor-pointer">Include Signing Date</label>
            </div>
          </div>
        </div>
      )}

      {mode === 'redact' && (
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="font-semibold block mb-1">Auto-Search Words / Phrases to Black Out (comma-separated)</label>
              <input
                type="text"
                value={redactTerms}
                onChange={(e) => setRedactTerms(e.target.value)}
                placeholder="e.g. confidential, salary, password, John Doe"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Auto-Detect Sensitive PII</label>
              <div className="flex flex-wrap gap-3 pt-1">
                {[
                  ['email', 'Emails'],
                  ['phone', 'Phone Numbers'],
                  ['numbers', '12+ Digit IDs / Cards'],
                ].map(([id, lbl]) => (
                  <label key={id} className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoPii.includes(id)}
                      onChange={() =>
                        setAutoPii((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
                      }
                    />
                    <span>{lbl}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="flex items-center gap-2 font-semibold text-rose-600 dark:text-rose-400 cursor-pointer">
              <input
                type="checkbox"
                checked={flattenRedact}
                onChange={(e) => setFlattenRedact(e.target.checked)}
              />
              <span>Irreversible Redaction (Flatten affected pages so underlying text is permanently destroyed)</span>
            </label>
            <span className="text-[11px] text-slate-500">
              Drag directly on the page below to draw manual blackout boxes ({pageRedacts.length} on Page {pageNum}).
            </span>
          </div>
        </div>
      )}

      {mode === 'edit' && (
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                ['text', 'Add Text', Type],
                ['highlight', 'Highlight Area', Highlighter],
                ['stamp', 'Stamp Badge', Stamp],
                ['draw', 'Freehand Ink', PenTool],
              ].map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setEditTool(id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                    editTool === id
                      ? 'bg-red-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {annotations.length > 0 && (
                <button
                  type="button"
                  onClick={() => setAnnotations((prev) => prev.slice(0, -1))}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>Undo ({annotations.length})</span>
                </button>
              )}
              <input
                type="color"
                value={editColor}
                onChange={(e) => setEditColor(e.target.value)}
                className="w-7 h-7 rounded cursor-pointer border-0"
                title="Annotation Color"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {editTool === 'text' && (
              <>
                <input
                  type="text"
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  placeholder="Enter text to place on PDF..."
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 w-64"
                />
                <input
                  type="number"
                  min="8"
                  max="48"
                  value={editFontSize}
                  onChange={(e) => setEditFontSize(Number(e.target.value))}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 w-20"
                />
                <span className="text-[11px] text-slate-500">Click anywhere on the page below to insert text.</span>
              </>
            )}
            {editTool === 'stamp' && (
              <>
                <select
                  value={editStamp}
                  onChange={(e) => setEditStamp(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                >
                  <option value="APPROVED">APPROVED</option>
                  <option value="CONFIDENTIAL">CONFIDENTIAL</option>
                  <option value="DRAFT">DRAFT</option>
                  <option value="VERIFIED">VERIFIED</option>
                  <option value="FINAL COPY">FINAL COPY</option>
                </select>
                <span className="text-[11px] text-slate-500">Click on the page to place badge.</span>
              </>
            )}
            {editTool === 'highlight' && (
              <span className="text-[11px] text-slate-500">Click & drag across lines on the page below to add a yellow highlight.</span>
            )}
            {editTool === 'draw' && (
              <span className="text-[11px] text-slate-500">Draw freely directly over the PDF page below.</span>
            )}
          </div>
        </div>
      )}

      {/* Visual Interactive Page Canvas */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-xs">
          <span className="font-bold text-slate-700 dark:text-slate-200">
            Interactive Canvas — Page {pageNum} of {numPages || 1}
          </span>
          <div className="flex items-center gap-2">
            {mode === 'redact' && pageRedacts.length > 0 && (
              <button
                type="button"
                onClick={() => setRedactRects((prev) => ({ ...prev, [pageNum]: [] }))}
                className="flex items-center gap-1 text-rose-600 font-bold text-[11px] cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>Clear Page Boxes</span>
              </button>
            )}
            {mode === 'sign' && pageSigs.length > 0 && (
              <button
                type="button"
                onClick={() => setSigPlacements((prev) => prev.filter((s) => s.pageNumber !== pageNum))}
                className="flex items-center gap-1 text-rose-600 font-bold text-[11px] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Page Signatures</span>
              </button>
            )}
            <button
              type="button"
              disabled={pageNum <= 1}
              onClick={() => setPageNum((p) => p - 1)}
              className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={pageNum >= numPages}
              onClick={() => setPageNum((p) => p + 1)}
              className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="p-4 overflow-auto flex justify-center max-h-[540px]">
          <div
            className="relative select-none cursor-crosshair shadow-lg touch-none"
            style={{ width: canvasDims.width, height: canvasDims.height }}
            onMouseDown={handleStageMouseDown}
            onMouseMove={handleStageMouseMove}
            onMouseUp={handleStageMouseUp}
            onTouchStart={handleStageMouseDown}
            onTouchMove={handleStageMouseMove}
            onTouchEnd={handleStageMouseUp}
          >
            <canvas ref={canvasRef} className="block bg-white rounded" />

            {/* Freehand ink live layer */}
            {mode === 'edit' && (
              <canvas
                ref={drawCanvasRef}
                className="absolute inset-0 pointer-events-none"
              />
            )}

            {/* Crop Overlay Box */}
            {mode === 'crop' && (
              <div
                className="absolute border-2 border-red-600 bg-red-500/10 pointer-events-none"
                style={previewCropRect}
              >
                <span className="absolute -top-5 left-0 bg-red-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded">
                  Keep Area
                </span>
              </div>
            )}

            {/* Active Drag Rectangle */}
            {dragBox && (
              <div
                className={`absolute pointer-events-none border-2 ${
                  mode === 'redact'
                    ? 'bg-black/75 border-rose-500'
                    : mode === 'crop'
                    ? 'bg-red-500/15 border-red-600'
                    : 'bg-yellow-300/45 border-amber-500'
                }`}
                style={{
                  left: `${Math.min(dragBox.startX, dragBox.curX) * 100}%`,
                  top: `${Math.min(dragBox.startY, dragBox.curY) * 100}%`,
                  width: `${Math.abs(dragBox.curX - dragBox.startX) * 100}%`,
                  height: `${Math.abs(dragBox.curY - dragBox.startY) * 100}%`,
                }}
              />
            )}

            {/* Saved Redaction Boxes */}
            {mode === 'redact' &&
              pageRedacts.map((r, i) => (
                <div
                  key={`red-${i}`}
                  className="absolute bg-black border border-rose-500 pointer-events-none"
                  style={{
                    left: `${r.xPct * 100}%`,
                    top: `${r.yPct * 100}%`,
                    width: `${r.wPct * 100}%`,
                    height: `${r.hPct * 100}%`,
                  }}
                />
              ))}

            {/* Placed Signature Previews */}
            {mode === 'sign' &&
              signatureDataUrl &&
              pageSigs.map((s) => (
                <div
                  key={s.id}
                  className="absolute border border-dashed border-red-500 bg-white/40 pointer-events-none p-0.5"
                  style={{
                    left: `${s.xPct * 100}%`,
                    top: `${s.yPct * 100}%`,
                    width: `${s.widthPct * 100}%`,
                  }}
                >
                  <img src={signatureDataUrl} alt="Sig" className="w-full h-auto" />
                </div>
              ))}

            {/* Placed Edit Annotations */}
            {mode === 'edit' &&
              pageAnns.map((a) => {
                if (a.type === 'highlight') {
                  return (
                    <div
                      key={a.id}
                      className="absolute pointer-events-none"
                      style={{
                        left: `${a.xPct * 100}%`,
                        top: `${a.yPct * 100}%`,
                        width: `${a.widthPct * 100}%`,
                        height: `${a.heightPct * 100}%`,
                        backgroundColor: 'rgba(253, 224, 71, 0.45)',
                      }}
                    />
                  );
                }
                if (a.type === 'image') {
                  return (
                    <img
                      key={a.id}
                      src={a.imageDataUrl}
                      alt="Ink"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    />
                  );
                }
                return (
                  <div
                    key={a.id}
                    className={`absolute pointer-events-none font-bold leading-none ${
                      a.type === 'stamp' ? 'border-2 px-2 py-1 rounded uppercase' : ''
                    }`}
                    style={{
                      left: `${a.xPct * 100}%`,
                      top: `${a.yPct * 100}%`,
                      color: a.colorHex,
                      borderColor: a.type === 'stamp' ? a.colorHex : undefined,
                      fontSize: `${a.fontSize || 14}px`,
                    }}
                  >
                    {a.text}
                  </div>
                );
              })}

            {loadingPage && (
              <div className="absolute inset-0 bg-white/60 flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-red-600" />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Execute Button for Visual Modes */}
      {statusMsg && (
        <div className="p-3 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs rounded-xl flex items-center gap-2 border border-blue-200 dark:border-blue-900/60">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-400 text-xs rounded-xl flex items-center gap-2 border border-red-200 dark:border-red-900/60">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <button
        type="button"
        onClick={executeVisualTool}
        disabled={processing}
        className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs shadow-md disabled:opacity-50 cursor-pointer active:scale-95 transition-all"
      >
        {processing ? <Loader2 className="w-4 h-4 animate-spin" /> : (
          mode === 'crop' ? <Crop className="w-4 h-4" /> :
          mode === 'sign' ? <PenTool className="w-4 h-4" /> :
          mode === 'redact' ? <ShieldAlert className="w-4 h-4" /> :
          <Type className="w-4 h-4" />
        )}
        <span>
          {processing ? 'Processing PDF...' :
           mode === 'crop' ? 'Apply Crop & Generate PDF' :
           mode === 'sign' ? 'Sign PDF Document' :
           mode === 'redact' ? 'Apply Permanent Redaction' :
           `Save ${annotations.length} Annotation(s) to PDF`}
        </span>
      </button>
    </div>
  );
}
