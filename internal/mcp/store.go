package mcp

import (
	"encoding/json"
	"os"
	"path/filepath"

	"github.com/Open-WP-Club/StoreOS/internal/files"
)

// Saved is mcp.json. TokenEnc is present only while StartAtLaunch is on.
type Saved struct {
	Config   Config `json:"config"`
	TokenEnc string `json:"token_enc,omitempty"`
}

const maxSavedFile = 64 << 10

// LoadSaved returns the zero value (MCP off) for a missing, oversized or corrupt file.
func LoadSaved(path string) Saved {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxSavedFile {
		return Saved{}
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return Saved{}
	}
	var s Saved
	if json.Unmarshal(raw, &s) != nil {
		return Saved{}
	}
	s.Config = s.Config.Normalize()
	return s
}

// SaveSaved writes the file atomically, readable by the user only.
func SaveSaved(path string, s Saved) error {
	s.Config = s.Config.Normalize()
	raw, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	return files.WriteAtomic(path, raw) // CreateTemp makes it 0600 before the rename
}
