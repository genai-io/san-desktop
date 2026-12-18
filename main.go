package main

import (
	"context"
	"embed"
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"runtime"
	"sync"
	"syscall"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/genai-io/san-desktop/internal/config"
	"github.com/genai-io/san-desktop/internal/pty"
	sanrt "github.com/genai-io/san-desktop/internal/runtime"
	"github.com/genai-io/san-desktop/internal/server"
)

//go:embed all:frontend/dist
var embeddedFrontend embed.FS

//go:embed build/appicon.png
var appIconPNG []byte

var AppVersion = "dev"

func main() {
	webMode := flag.Bool("web", false, "Run as local web app instead of native desktop window")
	webAddr := flag.String("addr", "127.0.0.1:4173", "Listen address for --web mode")
	flag.Parse()

	store, err := config.NewStore()
	if err != nil {
		log.Fatalf("init config store: %v", err)
	}
	resolver := sanrt.NewResolver()
	ptyManager := pty.NewManager(resolver)
	initialSettings := store.Get()
	initialDark := config.IsDarkTheme(initialSettings.Theme)
	ptyManager.SetDarkScheme(initialDark)

	if *webMode {
		runWebMode(*webAddr, store, resolver, ptyManager)
		return
	}

	var app *application.App
	var mainWindow *application.WebviewWindow

	pickDir := func(defaultDir string) (string, error) {
		if app == nil {
			return "", nil
		}
		dlg := app.Dialog.OpenFile().
			SetTitle("Choose Workspace Directory").
			CanChooseFiles(false).
			CanChooseDirectories(true).
			CanCreateDirectories(true)
		if defaultDir != "" {
			dlg.SetDirectory(defaultDir)
		}
		if mainWindow != nil {
			dlg.AttachToWindow(mainWindow)
		}
		return dlg.PromptForSingleSelection()
	}

	pickImage := func(defaultDir string) (string, error) {
		if app == nil {
			return "", nil
		}
		dlg := app.Dialog.OpenFile().
			SetTitle("Attach Image to San").
			CanChooseFiles(true).
			CanChooseDirectories(false).
			AddFilter("Images", "*.png;*.jpg;*.jpeg;*.webp;*.gif")
		if defaultDir != "" {
			dlg.SetDirectory(defaultDir)
		}
		if mainWindow != nil {
			dlg.AttachToWindow(mainWindow)
		}
		return dlg.PromptForSingleSelection()
	}

	openURL := func(rawURL string) error {
		if app == nil {
			return nil
		}
		return app.Browser.OpenURL(rawURL)
	}

	srv := server.New(store, resolver, ptyManager, pickDir, pickImage, openURL)
	srv.SetAppVersion(AppVersion)
	bootstrap, err := srv.Start()
	if err != nil {
		log.Fatalf("start internal backend server: %v", err)
	}

	distFS, err := fs.Sub(embeddedFrontend, "frontend/dist")
	if err != nil {
		log.Fatalf("embed frontend/dist: %v", err)
	}

	app = application.New(application.Options{
		Name:        "San",
		Description: "Ghostty-powered desktop studio for San",
		Icon:        appIconPNG,
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(distFS),
			Middleware: func(next http.Handler) http.Handler {
				return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					if r.URL.Path == "/__san_bootstrap.json" {
						w.Header().Set("Content-Type", "application/json; charset=utf-8")
						w.Header().Set("Cache-Control", "no-store")
						_ = json.NewEncoder(w).Encode(bootstrap)
						return
					}
					next.ServeHTTP(w, r)
				})
			},
		},
		Mac: application.MacOptions{
			ActivationPolicy:                                application.ActivationPolicyRegular,
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
		OnShutdown: func() {
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer cancel()
			_ = srv.Shutdown(ctx)
		},
	})

	if runtime.GOOS == "darwin" {
		menu := app.NewMenu()
		menu.AddRole(application.AppMenu)
		menu.AddRole(application.EditMenu)
		menu.AddRole(application.WindowMenu)
		app.Menu.Set(menu)
	}

	bgColour := application.NewRGBA(255, 255, 255, 252)
	winTheme := application.Light
	if initialDark {
		bgColour = application.NewRGBA(13, 15, 20, 244)
		winTheme = application.Dark
	}

	winWidth := initialSettings.WindowWidth
	winHeight := initialSettings.WindowHeight
	if winWidth < 760 || winWidth > 3840 {
		winWidth = 1280
	}
	if winHeight < 520 || winHeight > 2400 {
		winHeight = 820
	}

	mainWindow = app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:             "main",
		Title:            "San",
		Width:            winWidth,
		Height:           winHeight,
		MinWidth:         760,
		MinHeight:        520,
		InitialPosition:  application.WindowCentered,
		URL:              "/",
		BackgroundType:   application.BackgroundTypeSolid,
		BackgroundColour: bgColour,
		EnableFileDrop:   true,
		Mac: application.MacWindow{
			TitleBar: application.MacTitleBarHiddenInset,
			Backdrop: application.MacBackdropNormal,
		},
		Windows: application.WindowsWindow{
			BackdropType:           application.Mica,
			Theme:                  winTheme,
			NonClientRegionSupport: true,
		},
	})

	var attnMu sync.Mutex
	var lastAttn time.Time
	srv.SetHooks(
		func(dark bool) {
			if mainWindow == nil {
				return
			}
			if dark {
				mainWindow.SetBackgroundColour(application.NewRGBA(13, 15, 20, 244))
			} else {
				mainWindow.SetBackgroundColour(application.NewRGBA(255, 255, 255, 252))
			}
		},
		func() {
			if mainWindow == nil || mainWindow.IsFocused() {
				return
			}
			attnMu.Lock()
			now := time.Now()
			if now.Sub(lastAttn) < 5*time.Second {
				attnMu.Unlock()
				return
			}
			lastAttn = now
			attnMu.Unlock()
			mainWindow.Flash(true)
		},
	)

	var resizeMu sync.Mutex
	var resizeTimer *time.Timer
	persistWindowSize := func() {
		if mainWindow == nil || mainWindow.IsMinimised() || mainWindow.IsFullscreen() {
			return
		}
		w, h := mainWindow.Size()
		if w >= 760 && h >= 520 {
			_ = store.SaveWindowSize(w, h)
		}
	}
	mainWindow.OnWindowEvent(events.Common.WindowDidResize, func(_ *application.WindowEvent) {
		resizeMu.Lock()
		if resizeTimer != nil {
			resizeTimer.Stop()
		}
		resizeTimer = time.AfterFunc(400*time.Millisecond, persistWindowSize)
		resizeMu.Unlock()
	})
	mainWindow.OnWindowEvent(events.Common.WindowClosing, func(_ *application.WindowEvent) {
		persistWindowSize()
	})

	mainWindow.OnWindowEvent(events.Common.WindowFilesDropped, func(e *application.WindowEvent) {
		files := e.Context().DroppedFiles()
		if len(files) == 0 {
			return
		}
		payload, err := json.Marshal(files)
		if err != nil {
			return
		}
		mainWindow.ExecJS(fmt.Sprintf("window.dispatchEvent(new CustomEvent('san:files-dropped', { detail: %s }));", string(payload)))
	})

	if err := app.Run(); err != nil {
		log.Fatalf("run app: %v", err)
	}
}

func runWebMode(addr string, store *config.Store, resolver *sanrt.Resolver, ptyManager *pty.Manager) {
	srv := server.New(store, resolver, ptyManager, nil, nil, nil)
	srv.SetAppVersion(AppVersion)
	bootstrap, err := srv.Start()
	if err != nil {
		log.Fatalf("start backend: %v", err)
	}

	distFS, err := fs.Sub(embeddedFrontend, "frontend/dist")
	if err != nil {
		log.Fatalf("embed frontend/dist: %v", err)
	}
	fileServer := http.FileServer(http.FS(distFS))

	mux := http.NewServeMux()
	mux.HandleFunc("/wails/runtime.js", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
		_, _ = w.Write([]byte("// no-op in --web mode\n"))
	})
	mux.HandleFunc("/__san_bootstrap.json", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(bootstrap)
	})
	mux.Handle("/", fileServer)

	ln, err := net.Listen("tcp", addr)
	if err != nil {
		log.Fatalf("listen %s: %v", addr, err)
	}
	webSrv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}

	log.Printf("San web preview running at http://%s", ln.Addr().String())
	go func() {
		if err := webSrv.Serve(ln); err != nil && err != http.ErrServerClosed {
			log.Printf("web server error: %v", err)
		}
	}()

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = webSrv.Shutdown(ctx)
	_ = srv.Shutdown(ctx)
}
