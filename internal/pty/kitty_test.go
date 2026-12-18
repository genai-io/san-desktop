package pty

import (
	"testing"
)

func TestKittyStreamParserChunkedUploadAndDelete(t *testing.T) {
	var p kittyStreamParser

	// Split across arbitrary chunk boundaries just like real PTY reads.
	raw := "before\x1b_Ga=T,f=100,t=d,U=1,q=2,i=42,c=8,r=4,m=1;AAAA\x1b\\\x1b_Gm=0;BBBB\x1b\\after\x1b_Ga=d,d=A,q=2\x1b\\end"
	var clean []byte
	var actions []kittyAction

	for i := 0; i < len(raw); i += 7 {
		end := min(len(raw), i+7)
		c, acts := p.Feed([]byte(raw[i:end]))
		clean = append(clean, c...)
		actions = append(actions, acts...)
	}

	if string(clean) != "beforeafterend" {
		t.Fatalf("expected stripped text 'beforeafterend', got %q", string(clean))
	}
	if len(actions) != 2 {
		t.Fatalf("expected 2 actions, got %d: %+v", len(actions), actions)
	}
	if actions[0].upload == nil || actions[0].upload.ID != 42 || actions[0].upload.Cols != 8 || actions[0].upload.Rows != 4 || actions[0].upload.DataBase64 != "AAAABBBB" {
		t.Fatalf("unexpected upload action: %+v", actions[0].upload)
	}
	if !actions[1].deleteAll {
		t.Fatalf("expected second action to be deleteAll, got %+v", actions[1])
	}
}
