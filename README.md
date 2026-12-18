# San Desktop

Standalone, cross-platform desktop client for [genai-io/san](https://github.com/genai-io/san), powered by **Ghostty (`libghostty-vt` WASM)** and **Wails v3 (Go)**.

Download and open the app directly on **macOS, Windows, or Linux** — no external terminal emulator or CLI setup required.

## Highlights

- **Ghostty VT Engine**: [`ghostty-web`](https://github.com/coder/ghostty-web) (`libghostty-vt` WASM) + pixel-aligned Canvas vector renderer for seamless box-drawing & block elements, GPU-composited Kitty Unicode placeholder image rendering with click-to-zoom lightbox, native CJK/IME & dictation input, and `⌘/Ctrl+Click` external links.
- **Native Desktop Shell**: [Wails v3](https://v3.wails.io) native WebView (macOS WKWebView hidden-inset titlebar, Windows WebView2 + Mica, Linux WebKitGTK) with bundled offline `JetBrains Mono` fonts and crisp native icons.
- **Cross-Platform PTY**: [`aymanbagabas/go-pty`](https://github.com/aymanbagabas/go-pty) (Unix PTY + Windows ConPTY) streamed over an authenticated loopback WebSocket.
- **Project-First Multitasking**: Collapsible project → session tree, inline session rename, subtle background activity/unread dots + unfocused window attention, window & session continuity across restarts, drag-and-drop file/image attachment, and clipboard screenshot paste.
- **Synchronized Themes**: Default **Bright White** + **Auto (Follow System)** + 5 curated themes (`Warm Paper`, `Obsidian`, `Ghostty Dark`, `Tokyo Night`, `Catppuccin`) synced in real time with `san` TUI via DEC Mode 2031 & OSC 11.
- **Always Up-to-Date with `genai-io/san`**:
  - Release tags automatically bundle the matching `genai-io/san` release binary.
  - Scheduled & webhook-triggered CI sync ([`sync-san-release.yml`](.github/workflows/sync-san-release.yml)) automatically publishes matching desktop releases whenever `genai-io/san` ships a new version.
  - One-click **Check & Update San** inside the app updates the managed `san` runtime immediately without re-downloading the desktop app.

## Quick Start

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
