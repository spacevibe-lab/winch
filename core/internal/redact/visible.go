package redact

import (
	"fmt"
	"strings"
	"unicode"
)

// Visible writes every character that does not show, or that moves others, as its code: ⟨U+2067⟩. A right-to-left control can
// make the end of a command look like a comment, and a no-break space looks like a space but joins two words. Line breaks and
// tabs stay; so do the selector right behind an emoji and the joiner between two. changed says that there was one.
func Visible(text string) (shown string, changed bool) {
	var b strings.Builder
	runes := []rune(text)
	at := func(i int) rune {
		if i < 0 || i >= len(runes) {
			return 0
		}
		return runes[i]
	}
	for i, r := range runes {
		if !hidden(r) || r == selector && (emoji(at(i-1)) || at(i+1) == keycap) ||
			r == joiner && emoji(at(i+1)) && (emoji(at(i-1)) || at(i-1) == selector && emoji(at(i-2))) {
			b.WriteRune(r)
			continue
		}
		fmt.Fprintf(&b, "⟨U+%04X⟩", r)
		changed = true
	}
	if !changed {
		return text, false
	}
	return b.String(), true
}

const (
	joiner   = 0x200D
	selector = 0xFE0F // asks for the coloured form of the character before it
	keycap   = 0x20E3
)

// emoji: a symbol, a skin tone, or one of the signs that have a coloured form.
func emoji(r rune) bool {
	return unicode.Is(unicode.So, r) || r >= 0x1F3FB && r <= 0x1F3FF || r >= 0x2190 && r <= 0x21FF || r >= 0x25A0 && r <= 0x25FF ||
		strings.ContainsRune("‼⁉ℹ⤴⤵〰〽", r)
}

func hidden(r rune) bool {
	switch {
	case r == ' ' || r == '\t' || r == '\n':
		return false
	case r < 0x7F:
		return r < ' '
	case r >= 0xFE00 && r <= 0xFE0F, r >= 0xFFF0 && r <= 0xFFF8, r >= 0xE0000 && r <= 0xE0FFF: // variation selectors, unassigned, tags
		return true
	}
	switch r {
	case 0x034F, 0x2065, 0x1D159, 0x115F, 0x1160, 0x17B4, 0x17B5, 0x180B, 0x180C, 0x180D, 0x180F, 0x2800, 0x3164, 0xFFA0: // drawn as nothing
		return true
	}
	return unicode.In(r, unicode.Cc, unicode.Cf, unicode.Z)
}
