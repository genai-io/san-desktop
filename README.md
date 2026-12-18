# San Desktop

Desktop app for [genai-io/san](https://github.com/genai-io/san), powered by **Ghostty (`libghostty-vt`)** and **Wails v3**.

[![Latest Release](https://img.shields.io/github/v/release/genai-io/san-desktop?style=flat-square&label=download)](https://github.com/genai-io/san-desktop/releases/latest)

![San Desktop](docs/screenshot.png)

## Download

Grab the latest installer from [**GitHub Releases**](https://github.com/genai-io/san-desktop/releases/latest) — each build bundles the matching `san` runtime so you can open and run immediately with zero terminal setup:

| Platform | Direct Download | Install |
| :--- | :--- | :--- |
| **macOS (Apple Silicon)** | [`San-darwin-arm64.dmg`](https://github.com/genai-io/san-desktop/releases/latest/download/San-darwin-arm64.dmg) | Open DMG and drag `San.app` to `Applications` |
| **Windows (x64)** | [`San-windows-amd64.exe`](https://github.com/genai-io/san-desktop/releases/latest/download/San-windows-amd64.exe) | Double-click to launch |
| **Linux (x64)** | [`San-linux-amd64.tar.gz`](https://github.com/genai-io/san-desktop/releases/latest/download/San-linux-amd64.tar.gz) | Extract and run `./san-app` |

> **macOS note**: Builds are currently unsigned. If macOS Gatekeeper warns on first launch, run `xattr -cr /Applications/San.app` once (or right-click → Open).

## Highlights

- **Ghostty VT Engine**: [`ghostty-web`](https://github.com/coder/ghostty-web) (`libghostty-vt` WASM) with pixel-aligned vector box-drawing & block elements, GPU-composited Kitty Unicode placeholder image previews with click-to-zoom lightbox, native CJK/IME & dictation input, and `⌘/Ctrl+Click` external links.
- **Native Desktop Shell**: [Wails v3](https://v3.wails.io) native WebView (macOS WKWebView hidden-inset titlebar, Windows WebView2 + Mica, Linux WebKitGTK) with bundled offline `JetBrains Mono` fonts and native icons.
- **Cross-Platform PTY**: [`aymanbagabas/go-pty`](https://github.com/aymanbagabas/go-pty) (Unix PTY + Windows ConPTY) streamed over an authenticated loopback WebSocket.
- **Project-First Multitasking**: Collapsible project → session tree, inline session rename, subtle background activity/unread dots + unfocused window attention, window & session continuity across restarts, drag-and-drop file/image attachment, and clipboard screenshot paste.
- **Synchronized Themes**: Default **Bright White** + **Auto (Follow System)** + 5 curated themes (`Warm Paper`, `Obsidian`, `Ghostty Dark`, `Tokyo Night`, `Catppuccin`) synced in real time with `san` TUI via DEC Mode 2031 & OSC 11.
- **Always Synced with `genai-io/san`**:
  - Automated CI ([`sync-san-release.yml`](.github/workflows/sync-san-release.yml)) publishes matching cross-platform releases whenever `genai-io/san` ships a new version.
  - One-click **Check & Update San** inside the app hot-updates the managed `san` runtime without re-downloading the desktop app.

## Build from Source

```bash
# Install frontend dependencies (first time)
cd frontend && npm install && cd ..

# Build and run native desktop app
make run

# Build standalone macOS .app bundle or drag-to-install .dmg
make bundle-mac
make dmg-mac
open dist/San.app

# Run in local browser preview mode
make web

# Run Go unit tests
make test
```

## Keyboard Shortcuts

| Shortcut (macOS / Win·Linux) | Action |
| :--- | :--- |
| `⌘T` / `Ctrl+T` | New San session |
| `⌘W` / `Ctrl+W` | Close active session |
| `⌘B` / `Ctrl+B` | Toggle sidebar |
| `⌘,` / `Ctrl+,` | Appearance & Runtime drawer |
| `⌘1`–`⌘9` / `Ctrl+1`–`9` | Switch session |
| `⌘+` / `⌘-` / `⌘0` | Zoom font size / reset |
| `⌘+Click` / `Ctrl+Click` | Open terminal URL in system browser |
