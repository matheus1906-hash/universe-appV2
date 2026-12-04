import React from 'react';
import {
  Archive,
  ArrowLeftRight,
  AudioWaveform,
  BookOpen,
  Braces,
  Captions,
  Clapperboard,
  Code2,
  Combine,
  Compass,
  Contrast,
  Download,
  Eraser,
  FileArchive,
  FileCode2,
  FileDiff,
  FileImage,
  FileKey2,
  FileLock2,
  FileSpreadsheet,
  FileStack,
  FileText,
  FileType,
  Film,
  FolderArchive,
  GalleryHorizontalEnd,
  Image,
  ImageMinus,
  ImagePlus,
  KeyRound,
  Layers,
  Link2,
  ListOrdered,
  Maximize2,
  Minimize2,
  Music,
  PenTool,
  Presentation,
  QrCode,
  RotateCw,
  ScanLine,
  ScanText,
  Scissors,
  ShieldOff,
  Sparkles,
  SplitSquareVertical,
  Stamp,
  Subtitles,
  Table,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  Wand2,
  WholeWord,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { CATEGORY_MAP, TOOL_MAP } from '@shared/catalog';
import type { CategoryId } from '@shared/types';

export type BrandGlyphId =
  | 'youtube'
  | 'youtube-shorts'
  | 'instagram'
  | 'instagram-reels'
  | 'tiktok'
  | 'pinterest'
  | 'x'
  | 'facebook'
  | 'reddit';

interface ToolIconSpec {
  gradient: [string, string];
  icon?: LucideIcon;
  brand?: BrandGlyphId;
  badge?: string;
  isAi?: boolean;
}

function BrandGlyph({ brand, size }: { brand: BrandGlyphId; size: number }) {
  switch (brand) {
    case 'youtube':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="2.2" y="5.2" width="19.6" height="13.6" rx="4.2" fill="#ffffff" fillOpacity="0.96" />
          <path d="M10.2 9.15L15.4 12L10.2 14.85V9.15Z" fill="#e62117" />
        </svg>
      );
    case 'youtube-shorts':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M15.85 3.6c1.55-.88 3.45.24 3.45 2.02 0 .82-.43 1.58-1.13 2l-1.32.78 1.15.66c1.55.89 1.55 3.12 0 4.01l-7.85 4.53c-1.55.88-3.45-.24-3.45-2.02 0-.82.43-1.58 1.13-2l1.32-.78-1.15-.66c-1.55-.89-1.55-3.12 0-4.01L15.85 3.6Z"
            fill="#ffffff"
            fillOpacity="0.96"
          />
          <path d="M10.35 9.55L14.75 12L10.35 14.45V9.55Z" fill="#ff0033" />
        </svg>
      );
    case 'instagram':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect
            x="3.5"
            y="3.5"
            width="17"
            height="17"
            rx="5"
            stroke="#ffffff"
            strokeWidth="2"
          />
          <circle cx="12" cy="12" r="4" stroke="#ffffff" strokeWidth="2" />
          <circle cx="17.2" cy="6.8" r="1.25" fill="#ffffff" />
        </svg>
      );
    case 'instagram-reels':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" stroke="#ffffff" strokeWidth="1.9" />
          <path d="M3.8 8.5H20.2" stroke="#ffffff" strokeWidth="1.8" />
          <path d="M8.5 3.8L10.6 8.5M14.2 3.8L16.3 8.5" stroke="#ffffff" strokeWidth="1.8" />
          <path d="M10.3 11.4L15.1 14.1L10.3 16.8V11.4Z" fill="#ffffff" />
        </svg>
      );
    case 'tiktok':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M15.3 4.2c.75 1.55 2.05 2.55 3.7 2.8v2.65c-1.45-.05-2.7-.52-3.7-1.28v6.23a5.15 5.15 0 1 1-4.45-5.1v2.75a2.45 2.45 0 1 0 1.75 2.35V4.2h2.7Z"
            fill="#25f4ee"
            transform="translate(-0.75 -0.5)"
          />
          <path
            d="M15.3 4.2c.75 1.55 2.05 2.55 3.7 2.8v2.65c-1.45-.05-2.7-.52-3.7-1.28v6.23a5.15 5.15 0 1 1-4.45-5.1v2.75a2.45 2.45 0 1 0 1.75 2.35V4.2h2.7Z"
            fill="#fe2c55"
            transform="translate(0.75 0.5)"
          />
          <path
            d="M15.3 4.2c.75 1.55 2.05 2.55 3.7 2.8v2.65c-1.45-.05-2.7-.52-3.7-1.28v6.23a5.15 5.15 0 1 1-4.45-5.1v2.75a2.45 2.45 0 1 0 1.75 2.35V4.2h2.7Z"
            fill="#ffffff"
          />
        </svg>
      );
    case 'pinterest':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12.2 3.5C7.55 3.5 5 6.65 5 10.1c0 1.65.88 3.7 2.3 4.35.22.1.33.05.38-.15l.36-1.45c.04-.15.02-.25-.1-.4-.46-.55-.82-1.55-.82-2.48 0-2.4 1.82-4.72 4.92-4.72 2.68 0 4.55 1.82 4.55 4.42 0 2.95-1.5 5-3.45 5-1.08 0-1.9-.88-1.64-1.97.31-1.32.92-2.74.92-3.7 0-.85-.46-1.56-1.4-1.56-1.11 0-2 1.15-2 2.68 0 .98.33 1.64.33 1.64L8.02 17.5c-.35 1.48-.05 3.3-.03 3.48.02.1.13.13.2.05.08-.1 1.14-1.42 1.5-2.72.1-.37.56-2.18.56-2.18.3.57 1.16 1.05 2.08 1.05 2.74 0 4.72-2.52 4.72-5.65 0-3-2.55-5.23-5.85-5.23Z"
            fill="#ffffff"
          />
        </svg>
      );
    case 'x':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M17.53 4.5H20.3L14.25 11.42L21.37 20.5H15.8L11.43 14.8L6.44 20.5H3.66L10.13 13.1L3.3 4.5H9.01L12.96 9.72L17.53 4.5ZM16.56 18.88H18.1L8.18 6.03H6.53L16.56 18.88Z"
            fill="#ffffff"
          />
        </svg>
      );
    case 'facebook':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M14.2 20.5V12.8H16.8L17.2 9.75H14.2V7.8C14.2 6.92 14.45 6.32 15.72 6.32H17.35V3.6C17.07 3.56 16.1 3.48 14.98 3.48C12.63 3.48 11.02 4.91 11.02 7.55V9.75H8.35V12.8H11.02V20.5H14.2Z"
            fill="#ffffff"
          />
        </svg>
      );
    case 'reddit':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="13.5" r="5.6" fill="#ffffff" />
          <circle cx="6.2" cy="11.6" r="1.5" fill="#ffffff" />
          <circle cx="17.8" cy="11.6" r="1.5" fill="#ffffff" />
          <path d="M12 7.9L13.3 4.6L16.7 5.3" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="17.5" cy="5.5" r="1.25" fill="#ffffff" />
          <circle cx="10" cy="12.9" r="0.95" fill="#ff4500" />
          <circle cx="14" cy="12.9" r="0.95" fill="#ff4500" />
          <path d="M9.7 15.5C10.45 16.25 13.55 16.25 14.3 15.5" stroke="#ff4500" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
  }
}

const TOOL_ICON_SPECS: Record<string, ToolIconSpec> = {
  // 1. Documentos (#1 - #10)
  'word-to-pdf': { gradient: ['#2563eb', '#1d4ed8'], icon: FileText, badge: 'DOC' },
  'pdf-to-word': { gradient: ['#0284c7', '#1e40af'], icon: FileType, badge: 'DOC' },
  'excel-to-pdf': { gradient: ['#16a34a', '#15803d'], icon: FileSpreadsheet, badge: 'XLS' },
  'pdf-to-excel': { gradient: ['#10b981', '#047857'], icon: Table, badge: 'XLS' },
  'ppt-to-pdf': { gradient: ['#ea580c', '#c2410c'], icon: Presentation, badge: 'PPT' },
  'pdf-to-ppt': { gradient: ['#f97316', '#b91c1c'], icon: Presentation, badge: 'PPT' },
  'image-to-pdf': { gradient: ['#3b82f6', '#6366f1'], icon: FileImage, badge: 'PDF' },
  'pdf-to-image': { gradient: ['#0ea5e9', '#2563eb'], icon: Image, badge: 'JPG' },
  'html-to-pdf': { gradient: ['#f59e0b', '#d97706'], icon: Code2, badge: 'HTML' },
  'txt-to-pdf': { gradient: ['#64748b', '#475569'], icon: FileText, badge: 'TXT' },

  // 2. PDF (#11 - #20)
  'pdf-merge': { gradient: ['#ef4444', '#dc2626'], icon: Combine },
  'pdf-split': { gradient: ['#f43f5e', '#be123c'], icon: SplitSquareVertical },
  'pdf-compress': { gradient: ['#fb7185', '#e11d48'], icon: Minimize2 },
  'pdf-remove-pages': { gradient: ['#ef4444', '#991b1b'], icon: Trash2 },
  'pdf-reorder-pages': { gradient: ['#f97316', '#dc2626'], icon: ListOrdered },
  'pdf-rotate-pages': { gradient: ['#fb923c', '#ea580c'], icon: RotateCw },
  'pdf-sign': { gradient: ['#ec4899', '#be185d'], icon: PenTool },
  'pdf-protect': { gradient: ['#dc2626', '#7f1d1d'], icon: FileLock2 },
  'pdf-unlock': { gradient: ['#10b981', '#059669'], icon: Unlock },
  'pdf-ocr': { gradient: ['#8b5cf6', '#6d28d9'], icon: ScanText, isAi: true },

  // 3. Imagens (#21 - #30)
  'image-remove-bg': { gradient: ['#a855f7', '#6366f1'], icon: Wand2, isAi: true },
  'image-compress': { gradient: ['#22c55e', '#15803d'], icon: Minimize2 },
  'image-resize': { gradient: ['#10b981', '#0d9488'], icon: Maximize2 },
  'png-to-jpg': { gradient: ['#34d399', '#059669'], icon: ArrowLeftRight, badge: 'JPG' },
  'jpg-to-png': { gradient: ['#2dd4bf', '#0f766e'], icon: ArrowLeftRight, badge: 'PNG' },
  'heic-to-jpg': { gradient: ['#38bdf8', '#0284c7'], icon: ImagePlus, badge: 'HEIC' },
  'webp-to-png': { gradient: ['#4ade80', '#16a34a'], icon: Layers, badge: 'WEBP' },
  'svg-to-png': { gradient: ['#f59e0b', '#ea580c'], icon: Compass, badge: 'SVG' },
  'image-upscale': { gradient: ['#6366f1', '#4338ca'], icon: Sparkles, isAi: true },
  'image-remove-object': { gradient: ['#ec4899', '#9333ea'], icon: Eraser, isAi: true },

  // 4. Downloads — Real Social Brand Squircles (#31 - #40)
  'dl-youtube': { gradient: ['#ff1e1e', '#cc0000'], brand: 'youtube' },
  'dl-youtube-shorts': { gradient: ['#ff3b30', '#d90429'], brand: 'youtube-shorts' },
  'dl-instagram-reels': { gradient: ['#f58529', '#dd2a7b'], brand: 'instagram-reels' },
  'dl-instagram-photo': { gradient: ['#feda77', '#c13584'], brand: 'instagram' },
  'dl-tiktok': { gradient: ['#1f232b', '#090b10'], brand: 'tiktok' },
  'dl-pinterest-video': { gradient: ['#e60023', '#ad081b'], brand: 'pinterest', badge: 'VID' },
  'dl-pinterest-image': { gradient: ['#f43f5e', '#be123c'], brand: 'pinterest', badge: 'IMG' },
  'dl-x-video': { gradient: ['#272b33', '#0b0d12'], brand: 'x' },
  'dl-facebook-video': { gradient: ['#1877f2', '#0a58ca'], brand: 'facebook' },
  'dl-reddit-video': { gradient: ['#ff5700', '#d93a00'], brand: 'reddit' },

  // 5. Vídeo e Áudio (#41 - #50)
  'mp4-to-mp3': { gradient: ['#a855f7', '#7e22ce'], icon: Music, badge: 'MP3' },
  'mov-to-mp4': { gradient: ['#8b5cf6', '#6d28d9'], icon: Film, badge: 'MP4' },
  'webm-to-mp4': { gradient: ['#7c3aed', '#4c1d95'], icon: Clapperboard, badge: 'MP4' },
  'video-compress': { gradient: ['#c084fc', '#9333ea'], icon: Minimize2 },
  'video-trim': { gradient: ['#ec4899', '#be185d'], icon: Scissors },
  'video-merge': { gradient: ['#8b5cf6', '#4f46e5'], icon: Combine },
  'video-extract-audio': { gradient: ['#d946ef', '#a21caf'], icon: Volume2 },
  'wav-to-mp3': { gradient: ['#6366f1', '#4338ca'], icon: AudioWaveform, badge: 'MP3' },
  'audio-denoise': { gradient: ['#06b6d4', '#0284c7'], icon: AudioWaveform, isAi: true },
  'audio-transcribe': { gradient: ['#8b5cf6', '#4338ca'], icon: Captions, isAi: true },

  // 6. Utilitários (#51 - #60)
  'qr-generate': { gradient: ['#06b6d4', '#0e7490'], icon: QrCode },
  'qr-read': { gradient: ['#14b8a6', '#0f766e'], icon: ScanLine },
  'url-shorten': { gradient: ['#0ea5e9', '#0369a1'], icon: Link2 },
  'password-generate': { gradient: ['#10b981', '#047857'], icon: KeyRound },
  'text-word-count': { gradient: ['#3b82f6', '#1d4ed8'], icon: WholeWord },
  'text-diff': { gradient: ['#f59e0b', '#b45309'], icon: FileDiff },
  'json-to-csv': { gradient: ['#06b6d4', '#0284c7'], icon: FileCode2, badge: 'CSV' },
  'json-format': { gradient: ['#0891b2', '#155e75'], icon: Braces, badge: 'JSON' },
  'archive-convert': { gradient: ['#6366f1', '#4f46e5'], icon: FileArchive, badge: 'ZIP' },
  'archive-create-zip': { gradient: ['#4f46e5', '#3730a3'], icon: FolderArchive, badge: 'ZIP' },

  // 7. Extras (#61 - #70)
  'video-to-gif': { gradient: ['#ec4899', '#db2777'], icon: Clapperboard, badge: 'GIF' },
  'images-to-gif': { gradient: ['#f43f5e', '#e11d48'], icon: GalleryHorizontalEnd, badge: 'GIF' },
  'image-strip-metadata': { gradient: ['#64748b', '#334155'], icon: ShieldOff },
  'image-ocr': { gradient: ['#8b5cf6', '#6d28d9'], icon: ScanText, isAi: true },
  'image-watermark': { gradient: ['#0ea5e9', '#2563eb'], icon: Stamp },
  'audio-remove-silence': { gradient: ['#f97316', '#c2410c'], icon: VolumeX },
  'video-auto-subtitles': { gradient: ['#a855f7', '#7c3aed'], icon: Subtitles, isAi: true },
  'srt-to-vtt': { gradient: ['#ec4899', '#9d174d'], icon: Subtitles, badge: 'VTT' },
  'epub-to-pdf': { gradient: ['#ff9500', '#d97706'], icon: BookOpen, badge: 'EPUB' },
  'csv-to-excel': { gradient: ['#16a34a', '#15803d'], icon: Table, badge: 'XLS' },
};

const CATEGORY_FALLBACK_GRADIENTS: Record<CategoryId, [string, string]> = {
  documents: ['#0071e3', '#0051a8'],
  pdf: ['#ff3b30', '#c81e1e'],
  images: ['#34c759', '#16a34a'],
  downloads: ['#ff9500', '#ea580c'],
  media: ['#af52de', '#7e22ce'],
  utilities: ['#00c3d0', '#0284c7'],
  extras: ['#ff2d55', '#be123c'],
};

const CATEGORY_FALLBACK_ICON: Record<CategoryId, LucideIcon> = {
  documents: FileText,
  pdf: FileStack,
  images: Image,
  downloads: Download,
  media: Film,
  utilities: Wrench,
  extras: Sparkles,
};

export function isAiTool(toolId: string): boolean {
  return Boolean(TOOL_ICON_SPECS[toolId]?.isAi);
}

/**
 * Apple macOS-style glossy squircle icon badge for every one of the 70 tools.
 * Renders real social brand marks for downloaders and semantic icons + format pills for utilities.
 */
export function ToolIcon({
  toolId,
  size = 'md',
}: {
  toolId: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const tool = TOOL_MAP[toolId];
  const catId: CategoryId = tool?.categoryId ?? 'extras';
  const spec = TOOL_ICON_SPECS[toolId];
  const [from, to] = spec?.gradient ?? CATEGORY_FALLBACK_GRADIENTS[catId];
  const Icon = spec?.icon ?? CATEGORY_FALLBACK_ICON[catId];

  const boxPx = size === 'sm' ? 30 : size === 'lg' ? 44 : 38;
  const radiusPx = size === 'sm' ? 8 : size === 'lg' ? 12 : 10;
  const glyphPx = size === 'sm' ? 15 : size === 'lg' ? 22 : 19;

  return (
    <span
      className="tool-squircle"
      style={{
        width: boxPx,
        height: boxPx,
        borderRadius: radiusPx,
        background: `linear-gradient(145deg, ${from}, ${to})`,
      }}
      aria-hidden="true"
    >
      {spec?.brand ? (
        <BrandGlyph brand={spec.brand} size={glyphPx + 2} />
      ) : (
        <Icon size={glyphPx} strokeWidth={2} color="#ffffff" />
      )}
      {spec?.badge && size !== 'sm' && <span className="tool-squircle-badge">{spec.badge}</span>}
    </span>
  );
}

export function CategorySquircle({
  categoryId,
  size = 28,
}: {
  categoryId: CategoryId;
  size?: number;
}) {
  const [from, to] = CATEGORY_FALLBACK_GRADIENTS[categoryId];
  const Icon = CATEGORY_FALLBACK_ICON[categoryId];
  const cat = CATEGORY_MAP[categoryId];
  return (
    <span
      className="tool-squircle"
      title={cat.name}
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        background: `linear-gradient(145deg, ${from}, ${to})`,
      }}
      aria-hidden="true"
    >
      <Icon size={Math.round(size * 0.54)} strokeWidth={2} color="#ffffff" />
    </span>
  );
}

// Keep unused icon imports cleanly referenced only if needed
void Archive;
void Contrast;
void FileKey2;
void ImageMinus;
