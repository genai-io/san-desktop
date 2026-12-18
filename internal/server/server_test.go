package server

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"github.com/genai-io/san-desktop/internal/config"
	"github.com/genai-io/san-desktop/internal/pty"
	"github.com/genai-io/san-desktop/internal/runtime"
)

func TestServerAuthAndSessionWebSocket(t *testing.T) {
	store, err := config.NewStoreAt(t.TempDir())
	if err != nil {
		t.Fatalf("new store: %v", err)
	}
	resolver := runtime.NewResolver()
	mgr := pty.NewManager(resolver)
	srv := New(store, resolver, mgr, nil, nil, nil)

	boot, err := srv.Start()
	if err != nil {
		t.Fatalf("start server: %v", err)
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	}()

	// Unauthenticated request must fail
	resp, err := http.Get(boot.APIBase + "/api/health")
	if err != nil {
		t.Fatalf("unauth health request: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", resp.StatusCode)
	}

	// Authenticated create shell session
	reqBody := bytes.NewBufferString(`{"mode":"shell","title":"WS Test","cols":80,"rows":24}`)
	req, _ := http.NewRequest(http.MethodPost, boot.APIBase+"/api/sessions", reqBody)
	req.Header.Set("Authorization", "Bearer "+boot.Token)
	req.Header.Set("Content-Type", "application/json")
	createResp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("create session: %v", err)
	}
	defer createResp.Body.Close()
	if createResp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201, got %d", createResp.StatusCode)
	}
	var sess pty.SessionInfo
	if err := json.NewDecoder(createResp.Body).Decode(&sess); err != nil {
		t.Fatalf("decode session: %v", err)
	}

	// Connect over WebSocket and verify bidirectional PTY streaming
	wsURL := boot.WSBase + "/ws/sessions/" + sess.ID + "?token=" + boot.Token
	conn, _, err := websocket.DefaultDialer.Dial(wsURL, nil)
	if err != nil {
		t.Fatalf("dial ws: %v", err)
	}
	defer conn.Close()

	if err := conn.WriteMessage(websocket.BinaryMessage, []byte("echo WS_BRIDGE_OK\n")); err != nil {
		t.Fatalf("ws write: %v", err)
	}

	_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	var output strings.Builder
	for !strings.Contains(output.String(), "WS_BRIDGE_OK") {
		msgType, data, err := conn.ReadMessage()
		if err != nil {
			t.Fatalf("ws read failed (got %q): %v", output.String(), err)
		}
		if msgType == websocket.BinaryMessage {
			output.Write(data)
		}
	}
}
