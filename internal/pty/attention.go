package pty

import "strings"

type attentionState uint8

const (
	attnGround attentionState = iota
	attnEsc
	attnOSC
	attnOSCEsc
)

type attentionParser struct {
	state  attentionState
	oscBuf []byte
}

func (p *attentionParser) Feed(data []byte) (bell bool, notify string) {
	for _, b := range data {
		switch p.state {
		case attnGround:
			switch b {
			case 0x07:
				bell = true
			case 0x1b:
				p.state = attnEsc
			}
		case attnEsc:
			if b == ']' {
				p.state = attnOSC
				p.oscBuf = p.oscBuf[:0]
			} else {
				p.state = attnGround
			}
		case attnOSC:
			switch b {
			case 0x07:
				if msg, ok := parseOSC9(p.oscBuf); ok {
					notify = msg
				}
				p.oscBuf = p.oscBuf[:0]
				p.state = attnGround
			case 0x1b:
				p.state = attnOSCEsc
			default:
				if len(p.oscBuf) < 512 {
					p.oscBuf = append(p.oscBuf, b)
				}
			}
		case attnOSCEsc:
			if b == '\\' {
				if msg, ok := parseOSC9(p.oscBuf); ok {
					notify = msg
				}
				p.oscBuf = p.oscBuf[:0]
				p.state = attnGround
			} else if b == ']' {
				p.oscBuf = p.oscBuf[:0]
				p.state = attnOSC
			} else {
				p.oscBuf = p.oscBuf[:0]
				p.state = attnGround
			}
		}
	}
	return bell, notify
}

func parseOSC9(buf []byte) (string, bool) {
	s := string(buf)
	if !strings.HasPrefix(s, "9;") {
		return "", false
	}
	body := strings.TrimSpace(strings.TrimPrefix(s, "9;"))
	// Ignore ConEmu/Windows Terminal progress sequences (OSC 9;4;...)
	if strings.HasPrefix(body, "4;") {
		return "", false
	}
	if body == "" {
		return "", false
	}
	return body, true
}
