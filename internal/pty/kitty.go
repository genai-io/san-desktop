package pty

import (
	"bytes"
	"strconv"
	"strings"
)

type KittyImage struct {
	ID         uint32 `json:"id"`
	Cols       int    `json:"cols"`
	Rows       int    `json:"rows"`
	DataBase64 string `json:"data"`
}

type kittyUploadState struct {
	id   uint32
	cols int
	rows int
	buf  strings.Builder
}

type kittyStreamParser struct {
	inAPC  bool
	apcBuf bytes.Buffer
	tail   []byte
	active *kittyUploadState
}

type kittyAction struct {
	upload    *KittyImage
	deleteAll bool
	deleteID  uint32
}

// Feed strips Kitty APC graphics sequences (\x1b_G ... \x1b\\) from raw PTY
// output while preserving all surrounding terminal bytes (including U+10EEEE
// placeholder grids) and emitting decoded image upload/delete actions.
func (p *kittyStreamParser) Feed(input []byte) ([]byte, []kittyAction) {
	if !p.inAPC && len(p.tail) == 0 && bytes.IndexByte(input, 0x1b) < 0 {
		return input, nil
	}

	data := input
	if len(p.tail) > 0 {
		data = append(append([]byte(nil), p.tail...), input...)
		p.tail = nil
	}

	var out bytes.Buffer
	out.Grow(len(data))
	var actions []kittyAction

	i := 0
	for i < len(data) {
		if !p.inAPC {
			idx := bytes.Index(data[i:], []byte("\x1b_G"))
			if idx < 0 {
				// Keep a 1-2 byte trailing prefix if it could start "\x1b_G".
				rem := data[i:]
				if len(rem) >= 2 && rem[len(rem)-2] == 0x1b && rem[len(rem)-1] == '_' {
					out.Write(rem[:len(rem)-2])
					p.tail = append([]byte(nil), rem[len(rem)-2:]...)
				} else if len(rem) >= 1 && rem[len(rem)-1] == 0x1b {
					out.Write(rem[:len(rem)-1])
					p.tail = []byte{0x1b}
				} else {
					out.Write(rem)
				}
				break
			}
			out.Write(data[i : i+idx])
			i += idx + 3
			p.inAPC = true
			p.apcBuf.Reset()
			continue
		}

		// Inside Kitty APC sequence: look for ST (\x1b\\).
		endIdx := bytes.Index(data[i:], []byte("\x1b\\"))
		if endIdx < 0 {
			rem := data[i:]
			if len(rem) >= 1 && rem[len(rem)-1] == 0x1b {
				p.apcBuf.Write(rem[:len(rem)-1])
				p.tail = []byte{0x1b}
			} else {
				p.apcBuf.Write(rem)
			}
			break
		}
		p.apcBuf.Write(data[i : i+endIdx])
		i += endIdx + 2
		p.inAPC = false

		if act := p.handleAPC(p.apcBuf.String()); act != nil {
			actions = append(actions, *act)
		}
		p.apcBuf.Reset()
	}

	return out.Bytes(), actions
}

func (p *kittyStreamParser) handleAPC(raw string) *kittyAction {
	header, payload, _ := strings.Cut(raw, ";")
	params := parseKittyParams(header)

	action := params["a"]
	if action == "d" {
		d := params["d"]
		if d == "" || d == "A" || d == "a" {
			return &kittyAction{deleteAll: true}
		}
		if id := parseUint32(params["i"]); id > 0 {
			return &kittyAction{deleteID: id}
		}
		return nil
	}

	more := params["m"] == "1"

	if action == "T" || action == "t" {
		id := parseUint32(params["i"])
		cols, _ := strconv.Atoi(params["c"])
		rows, _ := strconv.Atoi(params["r"])
		st := &kittyUploadState{
			id:   id,
			cols: cols,
			rows: rows,
		}
		st.buf.WriteString(payload)
		if more {
			p.active = st
			return nil
		}
		p.active = nil
		if st.id > 0 && st.buf.Len() > 0 {
			return &kittyAction{
				upload: &KittyImage{
					ID:         st.id,
					Cols:       st.cols,
					Rows:       st.rows,
					DataBase64: st.buf.String(),
				},
			}
		}
		return nil
	}

	// Continuation chunk (no a= param, only m=1 or m=0).
	if p.active != nil {
		p.active.buf.WriteString(payload)
		if !more {
			st := p.active
			p.active = nil
			if st.id > 0 && st.buf.Len() > 0 {
				return &kittyAction{
					upload: &KittyImage{
						ID:         st.id,
						Cols:       st.cols,
						Rows:       st.rows,
						DataBase64: st.buf.String(),
					},
				}
			}
		}
	}
	return nil
}

func parseKittyParams(header string) map[string]string {
	out := make(map[string]string, 8)
	for _, part := range strings.Split(header, ",") {
		if k, v, ok := strings.Cut(part, "="); ok {
			out[k] = v
		}
	}
	return out
}

func parseUint32(s string) uint32 {
	v, err := strconv.ParseUint(s, 10, 32)
	if err != nil {
		return 0
	}
	return uint32(v)
}
