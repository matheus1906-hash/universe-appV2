import { TOOLS } from './catalog';
import type { Artifact, ArtifactKind, ToolDefinition } from './types';

const EXTENSION_KIND_MAP: Record<string, ArtifactKind> = {
  pdf: 'pdf',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  webp: 'image',
  avif: 'image',
  heic: 'image',
  heif: 'image',
  svg: 'image',
  gif: 'image',
  doc: 'document',
  docx: 'document',
  odt: 'document',
  rtf: 'document',
  xls: 'spreadsheet',
  xlsx: 'spreadsheet',
  ods: 'spreadsheet',
  ppt: 'presentation',
  pptx: 'presentation',
  odp: 'presentation',
  mp4: 'video',
  mov: 'video',
  webm: 'video',
  mkv: 'video',
  avi: 'video',
  mp3: 'audio',
  wav: 'audio',
  m4a: 'audio',
  ogg: 'audio',
  flac: 'audio',
  zip: 'archive',
  tar: 'archive',
  gz: 'archive',
  tgz: 'archive',
  srt: 'subtitle',
  vtt: 'subtitle',
  epub: 'ebook',
  json: 'json',
  csv: 'csv',
  tsv: 'csv',
  html: 'html',
  htm: 'html',
  txt: 'text',
  md: 'text',
  log: 'text',
};

const EXTENSION_MIME_MAP: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
  svg: 'image/svg+xml',
  gif: 'image/gif',
  json: 'application/json',
  csv: 'text/csv',
  html: 'text/html',
  htm: 'text/html',
  txt: 'text/plain',
  md: 'text/markdown',
  srt: 'application/x-subrip',
  vtt: 'text/vtt',
  zip: 'application/zip',
  tar: 'application/x-tar',
  gz: 'application/gzip',
  tgz: 'application/gzip',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export function extractExtension(filename: string): string {
  const lower = filename.toLowerCase().trim();
  if (lower.endsWith('.tar.gz')) return 'gz';
  const dot = lower.lastIndexOf('.');
  if (dot <= 0 || dot === lower.length - 1) return '';
  return lower.slice(dot + 1);
}

export function inferArtifactKind(filename: string, textContent?: string): ArtifactKind {
  const ext = extractExtension(filename);
  if (ext && EXTENSION_KIND_MAP[ext]) {
    return EXTENSION_KIND_MAP[ext];
  }
  if (textContent) {
    const trimmed = textContent.trim();
    if (/^https?:\/\/\S+$/i.test(trimmed)) return 'url';
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        JSON.parse(trimmed);
        return 'json';
      } catch {
        // fall through
      }
    }
    if (/<html[\s>]|<!doctype html/i.test(trimmed)) return 'html';
    return 'text';
  }
  return 'any';
}

export function mimeForExtension(ext: string): string {
  return EXTENSION_MIME_MAP[ext.toLowerCase()] ?? 'application/octet-stream';
}

export function isToolCompatibleWithArtifact(tool: ToolDefinition, artifact: Artifact): boolean {
  if (tool.inputMode === 'none') return false;
  if (tool.acceptedKinds.includes('any')) return true;

  if (artifact.kind === 'url') {
    return tool.acceptedKinds.includes('url');
  }

  if (tool.acceptedExtensions.length > 0 && artifact.extension) {
    return tool.acceptedExtensions.includes(artifact.extension.toLowerCase());
  }

  return tool.acceptedKinds.includes(artifact.kind);
}

function scoreUrlToolMatch(tool: ToolDefinition, rawUrl: string): number {
  const lower = rawUrl.toLowerCase();
  if (lower.includes('youtube.com/shorts/')) {
    if (tool.id === 'dl-youtube-shorts') return 100;
    if (tool.id === 'dl-youtube') return 80;
  }
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) {
    if (tool.id === 'dl-youtube') return 100;
    if (tool.id === 'dl-youtube-shorts') return 60;
  }
  if (lower.includes('instagram.com/reel') || lower.includes('instagram.com/reels')) {
    if (tool.id === 'dl-instagram-reels') return 100;
    if (tool.id === 'dl-instagram-photo') return 70;
  }
  if (lower.includes('instagram.com')) {
    if (tool.id === 'dl-instagram-photo') return 95;
    if (tool.id === 'dl-instagram-reels') return 90;
  }
  if (lower.includes('tiktok.com')) {
    if (tool.id === 'dl-tiktok') return 100;
  }
  if (lower.includes('pinterest.') || lower.includes('pin.it')) {
    if (tool.id === 'dl-pinterest-video') return 95;
    if (tool.id === 'dl-pinterest-image') return 94;
  }
  if (lower.includes('x.com/') || lower.includes('twitter.com/')) {
    if (tool.id === 'dl-x-video') return 100;
  }
  if (lower.includes('facebook.com') || lower.includes('fb.watch')) {
    if (tool.id === 'dl-facebook-video') return 100;
  }
  if (lower.includes('reddit.com') || lower.includes('redd.it')) {
    if (tool.id === 'dl-reddit-video') return 100;
  }
  if (tool.id === 'url-shorten' || tool.id === 'qr-generate') return 50;
  if (tool.categoryId === 'downloads') return 10;
  return 20;
}

export function findCompatibleTools(
  artifacts: Artifact[],
  options?: { excludeToolId?: string; onlyAvailable?: boolean },
): ToolDefinition[] {
  if (artifacts.length === 0) return [];
  const onlyAvailable = options?.onlyAvailable ?? true;

  const matched = TOOLS.filter((tool) => {
    if (onlyAvailable && !tool.available) return false;
    if (options?.excludeToolId && tool.id === options.excludeToolId) return false;
    if (artifacts.length > 1 && tool.inputMode === 'single-file' && !tool.supportsBatch) {
      return false;
    }
    return artifacts.every((artifact) => isToolCompatibleWithArtifact(tool, artifact));
  });

  if (artifacts.length === 1 && artifacts[0]?.kind === 'url' && artifacts[0].textContent) {
    const urlText = artifacts[0].textContent;
    return [...matched].sort(
      (a, b) => scoreUrlToolMatch(b, urlText) - scoreUrlToolMatch(a, urlText) || a.number - b.number,
    );
  }

  return matched;
}

export function createTextArtifact(text: string, preferredKind?: ArtifactKind): Artifact {
  const trimmed = text.trim();
  const kind = preferredKind ?? inferArtifactKind('', trimmed);
  const ext = kind === 'json' ? 'json' : kind === 'csv' ? 'csv' : kind === 'html' ? 'html' : 'txt';
  const name = kind === 'url' ? trimmed : `texto.${ext}`;
  return {
    id: `text-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    kind,
    extension: kind === 'url' ? '' : ext,
    mimeType: kind === 'url' ? 'text/uri-list' : mimeForExtension(ext),
    sizeBytes: new TextEncoder().encode(text).byteLength,
    textContent: text,
  };
}
