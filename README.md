<div align="center">

# Universe

**70 ferramentas essenciais do dia a dia em um único aplicativo desktop local-first, offline e sem assinatura.**

Navegação espacial 3D em Sistema Solar · Catálogo 2D estilo Apple Bento · Paleta `⌘K` · IA Local (ONNX/WASM) · Arrasto nativo

![Tour pelo Universe](docs/media/universe-tour.gif)

</div>

---

## Galeria

### Sistema Solar 3D & Omni-Drop Gravitacional
Cada categoria é um planeta orbitando o Sol central. Arraste qualquer arquivo sobre a janela para o planeta correspondente acender automaticamente — ou pressione `R` / clique duas vezes no espaço para recentralizar.

| Sistema Solar 3D (Modo Escuro) | Omni-Drop Gravitacional (PDF → Vênus) |
| :---: | :---: |
| ![Sistema Solar 3D](docs/media/solar-3d-dark.png) | ![Omni-Drop Gravitacional](docs/media/omni-drop-gravity.png) |

### Prateleira Liquid Glass & Catálogo 2D Apple Bento
Alterne instantaneamente entre o modo **3D** e a **Grade 2D** com transição espacial, barra de filtros deslizante (`IA Local`, categorias) e ícones *squircle* próprios para cada uma das 70 ferramentas.

| Prateleira 3D · Downloads (Marte) | Catálogo 2D Bento (Modo Escuro) |
| :---: | :---: |
| ![Prateleira 3D Downloads](docs/media/solar-3d-shelf.png) | ![Catálogo 2D Escuro](docs/media/bento-2d-dark.png) |

| Catálogo 2D · Downloads (Modo Claro) | Workbench · Entrega Pronta |
| :---: | :---: |
| ![Catálogo 2D Claro](docs/media/bento-2d-light.png) | ![Workbench Entrega](docs/media/workbench-delivery.png) |

---

## As 70 Ferramentas (7 Categorias)

1. **Documentos · Mercúrio (10)** — Word → PDF, PDF → Word, Excel → PDF, PDF → Excel, PowerPoint → PDF, PDF → PowerPoint, JPG/PNG → PDF, PDF → JPG/PNG, HTML → PDF, TXT → PDF.
2. **PDF · Vênus (10)** — Juntar, Dividir, Comprimir, Remover páginas (editor visual), Reorganizar páginas (drag-and-drop), Girar páginas, Assinar PDF (desenho/texto), Proteger com senha, Remover senha, OCR de PDF escaneado (**IA**).
3. **Imagens · Terra (10)** — Remover fundo (**IA RMBG-1.4**), Comprimir, Redimensionar, PNG → JPG, JPG → PNG, HEIC → JPG, WEBP → PNG, SVG → PNG, Aumentar resolução 2x (**IA Swin2SR**), Remover objetos com pincel (**IA/Inpaint**).
4. **Downloads · Marte (10)** — YouTube, YouTube Shorts, Instagram Reels, Instagram Fotos, TikTok, Pinterest Vídeo, Pinterest Imagem, X (Twitter), Facebook, Reddit (sem login obrigatório, com atualizador 1-clique do `yt-dlp`).
5. **Vídeo e Áudio · Júpiter (10)** — MP4 → MP3, MOV → MP4, WEBM → MP4, Comprimir vídeo, Cortar vídeo (timeline visual com streaming HTTP 206), Juntar vídeos, Extrair áudio, WAV → MP3, Remover ruído (**IA RNNoise**), Transcrever áudio (**IA Whisper**).
6. **Utilitários · Saturno (10)** — Gerar QR Code, Ler QR Code, Encurtar link, Gerar senhas fortes, Contar palavras e caracteres, Comparar textos (diff), JSON → CSV, Formatar JSON, Converter ZIP/TAR/GZ, Criar ZIP.
7. **Extras · Netuno (10)** — Vídeo → GIF, Imagens → GIF, Remover metadados EXIF, Imagem → Texto (**IA OCR**), Marca-d'água em imagens, Remover silêncio de gravações, Legendas automáticas (**IA Whisper**), SRT → VTT, EPUB → PDF, CSV → Excel.

---

## Como rodar localmente

### Pré-requisitos
- **Node.js** 20+ e **pnpm** 10+
- Motores locais opcionais para recursos específicos: `ffmpeg` / `ffprobe` (vídeo/áudio), `yt-dlp` (downloads), `soffice` / LibreOffice (conversão Office).

### Instalação e execução

```bash
pnpm install
pnpm dev
```

### Testes e build

```bash
pnpm typecheck
pnpm test
pnpm build
```

---

## Documentação e Arquitetura

- [GLOSSARY.md](GLOSSARY.md) — Vocabulário canônico do domínio (`Tool`, `Category`, `Artifact`, `Job`, `Batch`, `Handoff`, `Engine`, `Spatial Stage`, `Workbench`, `License Key`).
- [ADR 0001 — Desktop Local-First com Electron](docs/adr/0001-electron-local-first-desktop.md)
- [ADR 0002 — Motores sob Demanda e Atualizações Upstream](docs/adr/0002-on-demand-engines-and-upstream-updates.md)
- [ADR 0003 — Licenciamento Offline Ed25519 Opcional](docs/adr/0003-optional-offline-ed25519-licensing.md)
