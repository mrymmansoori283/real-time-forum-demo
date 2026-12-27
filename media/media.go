package media

import (
	"log"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

const (
	Dir       = "uploads"   
	URLPrefix = "/uploads/"
	MaxSize   = 5 << 20     
)

var nameRe = regexp.MustCompile(
	`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|gif|webp)$`)

func Init() error { return os.MkdirAll(Dir, 0o755) }

func ValidName(name string) bool { return nameRe.MatchString(name) }

func URL(name string) string { return URLPrefix + name }

func NameFromURL(u string) string {
	if !strings.HasPrefix(u, URLPrefix) {
		return ""
	}
	name := strings.TrimPrefix(u, URLPrefix)
	if !ValidName(name) {
		return ""
	}
	return name
}

func Path(name string) string { return filepath.Join(Dir, name) }

func Exists(name string) bool {
	if !ValidName(name) {
		return false
	}
	st, err := os.Stat(Path(name))
	return err == nil && st.Mode().IsRegular()
}

func Remove(names ...string) {
	for _, name := range names {
		if !ValidName(name) {
			continue
		}
		if err := os.Remove(Path(name)); err != nil && !os.IsNotExist(err) {
			log.Printf("media: could not remove %s: %v", name, err)
		}
	}
}

func ExtensionFor(contentType string) (string, bool) {
	switch contentType {
	case "image/jpeg":
		return ".jpg", true
	case "image/png":
		return ".png", true
	case "image/gif":
		return ".gif", true
	case "image/webp":
		return ".webp", true
	}
	return "", false
}
