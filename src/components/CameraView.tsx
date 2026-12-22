import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Camera,
  Check,
  Copy,
  Download,
  Loader2,
  NotebookPen,
  RefreshCw,
  RotateCw,
  ScanText,
  Upload,
  X,
} from 'lucide-react';
import type { LanguageCode } from '../types';

interface CameraViewProps {
  defaultLanguage: LanguageCode;
  onSaveToNote: (title: string, content: string) => Promise<void>;
  onSaveToMemory: (content: string) => Promise<void>;
}

export const CameraView: React.FC<CameraViewProps> = ({
  defaultLanguage,
  onSaveToNote,
  onSaveToMemory,
}) => {
  const [cameraOn, setCameraOn] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState('image/jpeg');
  const [mode, setMode] = useState<'describe' | 'ocr' | 'translate' | 'ask'>('describe');
  const [language, setLanguage] = useState<'bn' | 'hi' | 'en'>(
    defaultLanguage === 'bn' || defaultLanguage === 'hi' ? defaultLanguage : 'en'
  );
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [savedFlag, setSavedFlag] = useState<'note' | 'memory' | null>(null);

  // Simple client-side image editing controls
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [rotation, setRotation] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOn(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const startCamera = async (facing: 'environment' | 'user' = facingMode) => {
    setErrorMsg(null);
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOn(true);
      setImageDataUrl(null);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setErrorMsg('Camera permission was denied or no camera was detected. You can upload an image instead.');
    }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    setImageDataUrl(dataUrl);
    setMimeType('image/jpeg');
    setBrightness(100);
    setContrast(100);
    setRotation(0);
    setResult('');
    stopCamera();
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    stopCamera();
    const reader = new FileReader();
    reader.onloadend = () => {
      setImageDataUrl(String(reader.result || ''));
      setMimeType(file.type || 'image/jpeg');
      setBrightness(100);
      setContrast(100);
      setRotation(0);
      setResult('');
    };
    reader.readAsDataURL(file);
  };

  const buildEditedCanvasDataUrl = async (): Promise<string | null> => {
    if (!imageDataUrl) return null;
    if (brightness === 100 && contrast === 100 && rotation === 0) return imageDataUrl;

    const img = new Image();
    img.src = imageDataUrl;
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('Image load failed'));
    });

    const swap = rotation % 180 !== 0;
    const canvas = document.createElement('canvas');
    canvas.width = swap ? img.naturalHeight : img.naturalWidth;
    canvas.height = swap ? img.naturalWidth : img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return imageDataUrl;

    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%)`;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    return canvas.toDataURL('image/jpeg', 0.92);
  };

  const analyzeImage = async () => {
    if (!imageDataUrl || analyzing) return;
    setAnalyzing(true);
    setErrorMsg(null);
    setSavedFlag(null);
    try {
      const finalDataUrl = (await buildEditedCanvasDataUrl()) || imageDataUrl;
      const res = await fetch('/api/ai/vision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: finalDataUrl,
          mimeType,
          mode,
          prompt: question,
          language,
        }),
      });
      const data = (await res.json()) as { text?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Vision analysis failed.');
      setResult(data.text || 'No details extracted.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Image analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const downloadEdited = async () => {
    const finalUrl = await buildEditedCanvasDataUrl();
    if (!finalUrl) return;
    const a = document.createElement('a');
    a.href = finalUrl;
    a.download = `rishita_capture_${Date.now()}.jpg`;
    a.click();
  };

  const copyResult = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(result);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#141724] dark:text-[#F1F3F9]">
          AI Camera, OCR & Image Studio
        </h1>
        <p className="mt-1 text-sm text-[#5C6275] dark:text-[#939AB3]">
          Capture photos or upload images to extract Bengali/Hindi/English text, translate documents, ask visual questions, and apply quick adjustments.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Viewfinder / Preview */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] overflow-hidden">
            <div className="relative aspect-[4/3] bg-[#0C0E16] flex items-center justify-center overflow-hidden">
              {cameraOn ? (
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="h-full w-full object-cover"
                />
              ) : imageDataUrl ? (
                <img
                  src={imageDataUrl}
                  alt="Captured preview"
                  style={{
                    filter: `brightness(${brightness}%) contrast(${contrast}%)`,
                    transform: `rotate(${rotation}deg)`,
                  }}
                  className="max-h-full max-w-full object-contain transition-transform"
                />
              ) : (
                <div className="text-center p-8 text-slate-300">
                  <ScanText className="h-10 w-10 mx-auto text-indigo-300/80" />
                  <p className="mt-3 text-sm font-medium">Start camera or upload an image</p>
                  <p className="mt-1 text-xs text-slate-400">
                    Supports receipts, handwritten notes, signs, and documents
                  </p>
                </div>
              )}
            </div>

            {/* Camera Controls */}
            <div className="p-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-[#E4E6EE] dark:border-[#252A3D]">
              <div className="flex flex-wrap items-center gap-2">
                {!cameraOn ? (
                  <button
                    onClick={() => startCamera(facingMode)}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 cursor-pointer"
                  >
                    <Camera className="h-4 w-4" />
                    Open Camera
                  </button>
                ) : (
                  <>
                    <button
                      onClick={capturePhoto}
                      className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 cursor-pointer"
                    >
                      <Camera className="h-4 w-4" />
                      Capture Snapshot
                    </button>
                    <button
                      onClick={() => {
                        const next = facingMode === 'environment' ? 'user' : 'environment';
                        setFacingMode(next);
                        startCamera(next);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-2 text-xs cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Flip
                    </button>
                    <button
                      onClick={stopCamera}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-2 text-xs cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      Stop
                    </button>
                  </>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-4 py-2 text-xs font-medium text-[#141724] dark:text-[#F1F3F9] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Upload className="h-4 w-4" />
                  Upload Image
                </button>
              </div>

              {imageDataUrl && (
                <button
                  onClick={downloadEdited}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Save JPG
                </button>
              )}
            </div>
          </div>

          {/* Client-side quick editor when image loaded */}
          {imageDataUrl && (
            <div className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-4 grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
              <label className="text-xs text-[#5C6275] dark:text-[#939AB3] space-y-1">
                <span>Brightness ({brightness}%)</span>
                <input
                  type="range"
                  min={60}
                  max={150}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </label>
              <label className="text-xs text-[#5C6275] dark:text-[#939AB3] space-y-1">
                <span>Contrast ({contrast}%)</span>
                <input
                  type="range"
                  min={60}
                  max={160}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </label>
              <div className="flex items-center justify-end gap-2">
                <button
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-2 text-xs cursor-pointer"
                >
                  <RotateCw className="h-3.5 w-3.5" /> Rotate
                </button>
                <button
                  onClick={() => {
                    setBrightness(100);
                    setContrast(100);
                    setRotation(0);
                  }}
                  className="text-xs text-[#5C6275] hover:underline cursor-pointer"
                >
                  Reset
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right: AI Analysis Panel */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-[#141724] dark:text-[#F1F3F9]">
              Analysis Mode
            </h2>

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'describe', label: 'Describe Scene' },
                  { id: 'ocr', label: 'Extract Text (OCR)' },
                  { id: 'translate', label: 'Translate Text' },
                  { id: 'ask', label: 'Ask Question' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => setMode(m.id)}
                  className={`rounded-xl px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                    mode === m.id
                      ? 'bg-indigo-600 text-white'
                      : 'border border-[#E4E6EE] dark:border-[#252A3D] text-[#5C6275] dark:text-[#939AB3] hover:text-[#141724] dark:hover:text-[#F1F3F9]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-[#5C6275] dark:text-[#939AB3]">Output Language</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as 'bn' | 'hi' | 'en')}
                className="rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-2.5 py-1.5 text-xs"
              >
                <option value="bn">বাংলা (Bengali)</option>
                <option value="hi">हिन्दी (Hindi)</option>
                <option value="en">English</option>
              </select>
            </div>

            {mode === 'ask' && (
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="What would you like to know about this image?"
                className="w-full rounded-xl border border-[#E4E6EE] dark:border-[#252A3D] bg-[#F7F7FA] dark:bg-[#0C0E16] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            )}

            <button
              onClick={analyzeImage}
              disabled={!imageDataUrl || analyzing}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              {analyzing && <Loader2 className="h-4 w-4 animate-spin" />}
              {analyzing ? 'Analyzing with Gemini…' : 'Analyze Image'}
            </button>

            {errorMsg && (
              <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            {result && (
              <div className="border-t border-[#E4E6EE] dark:border-[#252A3D] pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#5C6275] dark:text-[#939AB3]">Result</span>
                  <button
                    onClick={copyResult}
                    className="inline-flex items-center gap-1 text-xs text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="max-h-72 overflow-y-auto rounded-xl bg-[#F7F7FA] dark:bg-[#0C0E16] p-3.5 text-sm leading-relaxed whitespace-pre-wrap text-[#141724] dark:text-[#F1F3F9]">
                  {result}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={async () => {
                      await onSaveToNote(`Camera ${mode.toUpperCase()} Capture`, result);
                      setSavedFlag('note');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <NotebookPen className="h-3.5 w-3.5" />
                    {savedFlag === 'note' ? 'Saved to Notes' : 'Save as Note'}
                  </button>
                  <button
                    onClick={async () => {
                      await onSaveToMemory(result.slice(0, 1200));
                      setSavedFlag('memory');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E6EE] dark:border-[#252A3D] px-3 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" />
                    {savedFlag === 'memory' ? 'Saved to Memory' : 'Remember'}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-[#E4E6EE] dark:border-[#252A3D] bg-white dark:bg-[#141724] p-4 text-xs text-[#5C6275] dark:text-[#939AB3] leading-relaxed">
            <p className="font-semibold text-[#141724] dark:text-[#F1F3F9]">About AI Image Generation</p>
            <p className="mt-1">
              Visual understanding, multilingual OCR, and quick image adjustments are active right now. Generative text-to-image synthesis requires enabling a billing-linked Gemini image model in your Secrets settings.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
