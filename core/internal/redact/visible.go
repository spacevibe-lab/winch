package redact

import (
	"fmt"
	"strings"
	"unicode"
)

// Visible writes every character that does not show, or that moves others, as its code: ⟨U+2067⟩. A right-to-left control can
// make the end of a command look like a comment, and a no-break space looks like a space but joins two words. Line breaks and
// tabs stay; so do the joiners inside an emoji. changed says that there was one.
func Visible(text string) (shown string, changed bool) {
	var b strings.Builder
	var before rune
	for _, r := range text {
		if hidden(r) && !(emojiPart(r) && (unicode.In(before, unicode.So, unicode.Sk) || emojiPart(before))) {
			fmt.Fprintf(&b, "⟨U+%04X⟩", r)
			changed = true
			before = 0
			continue
		}
		b.WriteRune(r)
		before = r
	}
	if !changed {
		return text, false
	}
	return b.String(), true
}

// emojiPart: the variation selector that asks for the coloured form, and the joiner.
func emojiPart(r rune) bool { return r == 0xFE0F || r == 0x200D }

func hidden(r rune) bool {
	switch {
	case r == ' ' || r == '\t' || r == '\n':
		return false
	case r < 0x7F:
		return r < ' '
	case r >= 0xFE00 && r <= 0xFE0F, r >= 0xE0000 && r <= 0xE0FFF: // variation selectors and tags
		return true
	}
	switch r {
	case 0x034F, 0x115F, 0x1160, 0x17B4, 0x17B5, 0x180B, 0x180C, 0x180D, 0x180F, 0x2800, 0x3164, 0xFFA0: // drawn as nothing
		return true
	}
	return unicode.In(r, unicode.Cc, unicode.Cf, unicode.Z)
}
