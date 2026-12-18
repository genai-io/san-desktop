//go:build embedsan

package runtime

import _ "embed"

//go:embed embedded/san.bin
var embeddedSanBinary []byte
