package pty

import "testing"

func TestAttentionParser(t *testing.T) {
	var p attentionParser

	if bell, notify := p.Feed([]byte("hello\x1b]0;Window Title\x07world")); bell || notify != "" {
		t.Fatalf("OSC 0 terminator must not trigger bell: bell=%v notify=%q", bell, notify)
	}

	if bell, notify := p.Feed([]byte("\x1b]11;?\x07")); bell || notify != "" {
		t.Fatalf("OSC 11 query must not trigger bell: bell=%v notify=%q", bell, notify)
	}

	if bell, notify := p.Feed([]byte("done\x07")); !bell || notify != "" {
		t.Fatalf("standalone BEL must trigger bell: bell=%v notify=%q", bell, notify)
	}

	if bell, notify := p.Feed([]byte("\x1b]9;Task complete\x07")); bell || notify != "Task complete" {
		t.Fatalf("OSC 9 with BEL must trigger notify: bell=%v notify=%q", bell, notify)
	}

	if bell, notify := p.Feed([]byte("\x1b]9;Ready")); bell || notify != "" {
		t.Fatalf("incomplete OSC 9 should wait for ST")
	}
	if bell, notify := p.Feed([]byte(" now\x1b\\")); bell || notify != "Ready now" {
		t.Fatalf("split OSC 9 with ST must trigger notify: bell=%v notify=%q", bell, notify)
	}

	if bell, notify := p.Feed([]byte("\x1b]9;4;1;50\x07")); bell || notify != "" {
		t.Fatalf("OSC 9;4 progress must be ignored: bell=%v notify=%q", bell, notify)
	}
}
