import { describe, expect, it } from 'vitest';
import { createTextArtifact, findCompatibleTools, inferArtifactKind } from '@shared/handoff';
import type { Artifact } from '@shared/types';

describe('Artifact detection & Handoff matcher', () => {
  it('infers artifact kinds accurately from filenames and text payloads', () => {
    expect(inferArtifactKind('contrato.pdf')).toBe('pdf');
    expect(inferArtifactKind('foto.HEIC')).toBe('image');
    expect(inferArtifactKind('legenda.srt')).toBe('subtitle');
    expect(inferArtifactKind('', 'https://example.com/abc')).toBe('url');
    expect(inferArtifactKind('', '{"a": 1}')).toBe('json');
    expect(inferArtifactKind('', '<!doctype html><html><body>Oi</body></html>')).toBe('html');
  });

  it('suggests compatible Wave 1 handoff tools for PDFs, PNGs, and URLs', () => {
    const pdfArt: Artifact = {
      id: '1',
      name: 'doc.pdf',
      kind: 'pdf',
      extension: 'pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1000,
      filePath: '/tmp/doc.pdf',
    };
    const pdfTools = findCompatibleTools([pdfArt], { excludeToolId: 'pdf-merge' });
    const pdfIds = pdfTools.map((t) => t.id);
    expect(pdfIds).toContain('pdf-compress');
    expect(pdfIds).toContain('pdf-sign');
    expect(pdfIds).toContain('pdf-to-image');
    expect(pdfIds).not.toContain('pdf-merge');

    const urlArt = createTextArtifact('https://apple.com');
    const urlIds = findCompatibleTools([urlArt]).map((t) => t.id);
    expect(urlIds).toContain('url-shorten');
    expect(urlIds).toContain('qr-generate');
  });

  it('ranks platform-specific downloaders first when pasting social media URLs', () => {
    expect(findCompatibleTools([createTextArtifact('https://www.youtube.com/shorts/abc123')])[0]?.id).toBe(
      'dl-youtube-shorts',
    );
    expect(findCompatibleTools([createTextArtifact('https://www.youtube.com/watch?v=dQw4w9WgXcQ')])[0]?.id).toBe(
      'dl-youtube',
    );
    expect(findCompatibleTools([createTextArtifact('https://www.instagram.com/reel/Cx123/')])[0]?.id).toBe(
      'dl-instagram-reels',
    );
    expect(findCompatibleTools([createTextArtifact('https://www.tiktok.com/@user/video/123')])[0]?.id).toBe(
      'dl-tiktok',
    );
    expect(findCompatibleTools([createTextArtifact('https://x.com/user/status/12345')])[0]?.id).toBe(
      'dl-x-video',
    );
    expect(findCompatibleTools([createTextArtifact('https://www.reddit.com/r/videos/comments/abc/test/')])[0]?.id).toBe(
      'dl-reddit-video',
    );
  });
});
