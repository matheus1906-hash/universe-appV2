# On-Demand Engines and Author-Free Upstream Updates

Core JS/WASM libraries, Electron's built-in Chromium (`printToPDF`), and compact binaries (`ffmpeg`, `yt-dlp`) are bundled with the installer so customers never need Python or manual CLI setup. Heavy AI models (CPU/ONNX packages for OCR, background removal, upscaling, inpainting, denoising, transcription) and optional high-fidelity Office runtimes (LibreOffice auto-detection / on-demand acquisition) are downloaded on demand on first use directly from official upstream open-source releases (GitHub/HuggingFace) into local app storage. Likewise, `yt-dlp` updates directly from its official GitHub releases, and `#53` (URL shortening) defaults to keyless public providers (`is.gd`/`tinyurl`) with optional user-supplied API keys.

## Considered Options

- **All-in-one offline installer (~2–3 GB)**: Rejected because a multi-gigabyte download adds severe friction for commercial buyers (e.g., via Kiwify) and includes models many users never touch.
- **Author-hosted CDN/API proxy**: Rejected because it breaks the lifetime, zero-ongoing-cost, zero-vendor-lock-in promise.

## Consequences

- First use of an AI or heavy Office Tool requires a one-time internet download with clear progress feedback; every subsequent run is 100% offline.
- Social/video downloaders (`#31–40`) remain resilient over time without requiring the author to ship full app releases every time a platform changes its extractor.
- System-installed runtimes (such as an existing LibreOffice installation) are auto-detected before prompting an on-demand download.
