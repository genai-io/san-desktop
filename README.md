# SAN Desktop

A quiet, native home for [SAN](https://github.com/genai-io/san).  
Open a window, start a thought — no terminal setup, no visual noise.

[![Download](https://img.shields.io/github/v/release/genai-io/san-desktop?style=flat-square&label=download)](https://github.com/genai-io/san-desktop/releases/latest)

![SAN Desktop](docs/screenshot.png)

## Download

### macOS (Homebrew — recommended)

```bash
brew install --cask genai-io/san/san-desktop
```

### Windows (Scoop)

```powershell
scoop install https://raw.githubusercontent.com/genai-io/san-desktop/main/scoop/san-desktop.json
```

### Direct Installers

Each release bundles the matching `san` runtime — download, open, and go:

| Platform | Installer | How to open |
| :--- | :--- | :--- |
| **macOS (Apple Silicon)** | [`San-darwin-arm64.dmg`](https://github.com/genai-io/san-desktop/releases/latest/download/San-darwin-arm64.dmg) | Drag `San.app` to `Applications` |
| **Windows (x64)** | [`San-windows-amd64.exe`](https://github.com/genai-io/san-desktop/releases/latest/download/San-windows-amd64.exe) | Double-click to run |
| **Linux (x64)** | [`San-linux-amd64.tar.gz`](https://github.com/genai-io/san-desktop/releases/latest/download/San-linux-amd64.tar.gz) | Extract and run `./san-app` |

> **macOS direct DMG**: Unsigned build — install via Homebrew above to avoid Gatekeeper warnings, or run `xattr -cr /Applications/San.app` once.

## Craft

- **Native speed, crisp lines** — Ghostty terminal engine with pixel-sharp box drawing, bundled monospace fonts, and inline image previews.
- **Calm multitasking & Session Desk** — Organize sessions by project, rename inline, launch **Session Desk** (`⌘⇧D` / `Ctrl+⇧D`) to orchestrate multiple sessions, and inspect event traces with **SAN Inspector**.
- **Voice-ready** — Built-in macOS microphone entitlement and automatic `sox` / `ffmpeg` PATH discovery for SAN's `/voice` push-to-talk and real-time voice modes.
- **Warm Paper & curated palettes** — Bright White, Warm Paper, Auto system theme, and dark palettes synced straight to SAN.
- **Always in sync** — Releases track [`genai-io/san`](https://github.com/genai-io/san) automatically, with one-click runtime updates inside the app.

## Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `⌘T` / `Ctrl+T` | New session |
| `⌘⇧D` / `Ctrl+⇧D` | Open Session Desk |
| `⌘W` / `Ctrl+W` | Close session |
| `⌘B` / `Ctrl+B` | Toggle sidebar |
| `⌘F` / `Ctrl+⇧F` | Find in terminal |
| `⌘K` / `Ctrl+⇧K` | Clear terminal |
| `⌘,` / `Ctrl+,` | Settings |
| `⌘1`–`⌘9` / `Ctrl+1`–`9` | Switch session |
| `⌘+` / `⌘-` / `⌘0` | Font size |
| `⌘+Click` / `Ctrl+Click` | Open link |

## Build from Source

```bash
cd frontend && npm install && cd ..
make run         # Launch locally
make dmg-mac     # Build macOS .app & .dmg
```

## License

[Apache-2.0](LICENSE)
