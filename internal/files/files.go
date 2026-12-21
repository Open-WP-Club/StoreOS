// Package files writes scheduled reports and automatic backups. The page supplies only a strictly
// validated filename; the folder comes from a native dialog and is persisted here.
package files

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

var (
	reportName = regexp.MustCompile(`^\w[\w .\-()]*$`)
	backupName = regexp.MustCompile(`^storeos-backup-\d{8}-\d{4}\.json$`)

	errTarget = errors.New("invalid target")
)

// Folder is a user-chosen output folder, remembered in ConfigFile.
type Folder struct{ ConfigFile string }

type setting struct {
	Dir string `json:"dir"`
}

// Dir returns the chosen folder, or "" when none (or no usable one) is saved.
func (f Folder) Dir() string {
	raw, err := os.ReadFile(f.ConfigFile)
	var s setting
	if err != nil || json.Unmarshal(raw, &s) != nil || !filepath.IsAbs(s.Dir) {
		return ""
	}
	return s.Dir
}

func (f Folder) SetDir(dir string) error {
	raw, err := json.Marshal(setting{dir})
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(f.ConfigFile), 0o700); err != nil {
		return err
	}
	return os.WriteFile(f.ConfigFile, raw, 0o600)
}

// SanitizeReportName returns a bare, safe .csv/.pdf filename. No separators, no dot-names.
func SanitizeReportName(name string) (string, bool) {
	name = strings.TrimSpace(name)
	ext := strings.ToLower(filepath.Ext(name))
	ok := len(name) <= 120 && reportName.MatchString(name) && !strings.Contains(name, "..") &&
		(ext == ".csv" || ext == ".pdf")
	if !ok {
		return "", false
	}
	return name, true
}

// SaveReport writes the report into the folder and returns its path.
func (f Folder) SaveReport(name string, data []byte) (string, error) {
	safe, ok := SanitizeReportName(name)
	dir := f.Dir()
	if !ok || dir == "" {
		return "", errTarget
	}
	target := filepath.Join(dir, safe)
	return target, os.WriteFile(target, data, 0o644)
}

// backupNames lists the valid backup names in dir, oldest first (the name carries the timestamp).
func backupNames(dir string) ([]string, error) {
	entries, err := os.ReadDir(dir) // sorted by name
	if err != nil {
		return nil, err
	}
	var names []string
	for _, e := range entries {
		if backupName.MatchString(e.Name()) {
			names = append(names, e.Name())
		}
	}
	return names, nil
}

// SelectPrune returns the backups to delete so that only the newest keep (at least 1) remain.
func SelectPrune(names []string, keep int) []string {
	var all []string
	for _, n := range names {
		if backupName.MatchString(n) {
			all = append(all, n)
		}
	}
	slices.Sort(all)
	return all[:max(0, len(all)-max(1, keep))]
}

// WriteAtomic writes a file readable by the user only. A failed write leaves what was there.
func WriteAtomic(path string, data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".storeos-*") // 0600
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name()) // no-op once renamed
	_, err = tmp.Write(data)
	if err = errors.Join(err, tmp.Sync(), tmp.Close()); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

// SaveBackup writes the backup readable by the user only, then prunes older ones. The write is
// atomic and pruning happens only after it, so a failed run never loses a good backup.
func (f Folder) SaveBackup(name, data string, keep int) (string, error) {
	dir := f.Dir()
	if !backupName.MatchString(name) || dir == "" {
		return "", errTarget
	}
	target := filepath.Join(dir, name)
	if err := WriteAtomic(target, []byte(data)); err != nil {
		return "", err
	}
	names, err := backupNames(dir)
	if err != nil {
		return "", err
	}
	for _, old := range SelectPrune(names, keep) {
		_ = os.Remove(filepath.Join(dir, old))
	}
	return target, nil
}

// ReadLatestBackup returns the newest backup in the folder.
func (f Folder) ReadLatestBackup() (name, data string, err error) {
	dir := f.Dir()
	if dir == "" {
		return "", "", errors.New("no folder")
	}
	names, err := backupNames(dir)
	if err != nil {
		return "", "", err
	}
	if len(names) == 0 {
		return "", "", errors.New("no backups found")
	}
	name = names[len(names)-1]
	raw, err := os.ReadFile(filepath.Join(dir, name))
	if err != nil {
		return "", "", err
	}
	return name, string(raw), nil
}
