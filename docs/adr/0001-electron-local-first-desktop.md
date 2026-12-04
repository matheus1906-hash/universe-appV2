# Electron Local-First Desktop Architecture

We are building Universe as a local-first, one-time-purchase desktop application using Electron (React, TypeScript, Vite, Three.js/R3F, and an embedded Node.js main process) targeting Windows, macOS, and Linux, rather than a cloud SaaS or a Tauri 2 app.

## Considered Options

- **Cloud SaaS / Self-hosted web app**: Rejected because the business model is one-time purchase with lifetime ownership and zero ongoing server or hosting costs for the author, and local execution provides strong privacy and avoids cloud upload/IP blocks for media tools.
- **Tauri 2 (Rust + OS WebView)**: Rejected despite smaller installers (~20 MB) because Three.js spatial navigation and Apple-style Liquid Glass (`backdrop-filter`) are central to the product and suffer cross-platform WebView inconsistencies (WebKitGTK, WKWebView, WebView2), and ~50 of the 70 Tools rely natively on Node.js libraries.

## Consequences

- Base installer size is ~120 MB (comparable to VS Code, Obsidian, Figma), acceptable for a 70-tool media and AI workstation.
- Visual fidelity for WebGL2/Three.js shaders and glassmorphism is identical across Windows, macOS, and Linux.
- All file I/O, child-process orchestration, and native Node.js processing run in the Electron main/worker process with strict IPC boundaries.
