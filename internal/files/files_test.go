package files

import (
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
)

const good = "storeos-backup-20261102-1830.json"

func folder(t *testing.T) (Folder, string) {
	t.Helper()
	dir := t.TempDir()
	f := Folder{filepath.Join(t.TempDir(), "conf", "dir.json")}
	if err := f.SetDir(dir); err != nil {
		t.Fatal(err)
	}
	return f, dir
}

func names(t *testing.T, dir string) (out []string) {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		out = append(out, e.Name())
	}
	return out
}

func TestSanitizeReportName(t *testing.T) {
	for _, ok := range []string{"sales-Store (1)-2026-01-02.csv", "report.PDF"} {
		if got, valid := SanitizeReportName(ok); !valid || got != ok {
			t.Errorf("rejected %q", ok)
		}
	}
	for _, bad := range []string{
		"../x.csv", `..\x.csv`, "a/b.csv", `a\b.csv`, "/etc/passwd", ".hidden.csv", "a..b.csv",
		"x.exe", "x", "", "  ", "x.csv\x00", `C:\x.csv`, strings.Repeat("a", 200) + ".csv",
	} {
		if _, valid := SanitizeReportName(bad); valid {
			t.Errorf("accepted %q", bad)
		}
	}
}

func TestFolder(t *testing.T) {
	missing := Folder{filepath.Join(t.TempDir(), "none.json")}
	relative, _ := folder(t)
	if err := relative.SetDir("reports"); err != nil {
		t.Fatal(err)
	}
	for _, f := range []Folder{missing, relative} {
		if f.Dir() != "" {
			t.Errorf("dir %q", f.Dir())
		}
		if _, err := f.SaveReport("a.csv", nil); err == nil {
			t.Error("saved a report without a folder")
		}
		if _, err := f.SaveBackup(good, "{}", 1); err == nil {
			t.Error("saved a backup without a folder")
		}
		if _, _, err := f.ReadLatestBackup(); err == nil {
			t.Error("read a backup without a folder")
		}
	}
}

func TestSaveReport(t *testing.T) {
	f, dir := folder(t)
	path, err := f.SaveReport("a.csv", []byte("x,y"))
	if err != nil || path != filepath.Join(dir, "a.csv") {
		t.Fatal(path, err)
	}
	if got, _ := os.ReadFile(path); string(got) != "x,y" {
		t.Errorf("content %q", got)
	}
	if _, err := f.SaveReport("../a.csv", nil); err == nil {
		t.Error("traversal accepted")
	}
}

func TestSelectPrune(t *testing.T) {
	all := []string{
		"storeos-backup-20261103-0900.json", "storeos-backup-20261101-0900.json", "notes.txt",
		"storeos-backup-20261102-0900.json",
	}
	if got := SelectPrune(all, 2); !slices.Equal(got, []string{"storeos-backup-20261101-0900.json"}) {
		t.Errorf("keep 2: %v", got)
	}
	if got := SelectPrune(all, 5); len(got) != 0 {
		t.Errorf("keep 5: %v", got)
	}
	if got := SelectPrune(all, 0); len(got) != 2 {
		t.Errorf("keep 0 is clamped to 1: %v", got)
	}
}

func TestSaveBackup(t *testing.T) {
	f, dir := folder(t)
	for _, bad := range []string{"../" + good, "a.json", "x.csv", "", "storeos-backup-1-1.json"} {
		if _, err := f.SaveBackup(bad, "{}", 1); err == nil {
			t.Errorf("accepted %q", bad)
		}
	}
	old := filepath.Join(dir, "storeos-backup-20261101-0900.json")
	// An existing world-readable file of the same name must not keep its permissions.
	for _, path := range []string{old, filepath.Join(dir, good), filepath.Join(dir, "notes.txt")} {
		if err := os.WriteFile(path, []byte("old"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	path, err := f.SaveBackup(good, "new", 1)
	if err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	// Windows has no POSIX modes (Go reports 0666 there; access follows the folder's ACL): only check the mode elsewhere.
	if err != nil || (runtime.GOOS != "windows" && info.Mode().Perm() != 0o600) {
		t.Fatal(info.Mode(), err)
	}
	if got := names(t, dir); !slices.Equal(got, []string{"notes.txt", good}) {
		t.Errorf("left %v", got)
	}
	name, data, err := f.ReadLatestBackup()
	if name != good || data != "new" || err != nil {
		t.Error(name, data, err)
	}
}

func TestFailedBackupKeepsOldOnes(t *testing.T) {
	f, dir := folder(t)
	const old = "storeos-backup-20261101-0900.json"
	if err := os.WriteFile(filepath.Join(dir, old), []byte("old"), 0o600); err != nil {
		t.Fatal(err)
	}
	// A directory in the target's place makes the write fail.
	if err := os.MkdirAll(filepath.Join(dir, good, "x"), 0o700); err != nil {
		t.Fatal(err)
	}
	if _, err := f.SaveBackup(good, "new", 1); err == nil {
		t.Fatal("write succeeded")
	}
	if got := names(t, dir); !slices.Equal(got, []string{old, good}) {
		t.Errorf("left %v", got)
	}
}

func TestWriteAtomic(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "export.csv")
	if err := os.WriteFile(path, []byte("old"), 0o600); err != nil {
		t.Fatal(err)
	}
	// POSIX only: Windows ignores the directory mode, so no failure can be provoked this way there.
	if runtime.GOOS != "windows" {
		// The file is writable but no temp file can be created: writing in place would truncate it.
		if err := os.Chmod(dir, 0o500); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = os.Chmod(dir, 0o700) })
		if err := WriteAtomic(path, []byte("new")); err == nil {
			t.Fatal("write succeeded")
		}
		if got, _ := os.ReadFile(path); string(got) != "old" {
			t.Errorf("content %q", got)
		}
	}
	_ = os.Chmod(dir, 0o700)
	if err := WriteAtomic(path, []byte("new")); err != nil {
		t.Fatal(err)
	}
	if got := names(t, dir); !slices.Equal(got, []string{"export.csv"}) {
		t.Errorf("left %v", got)
	}
}
