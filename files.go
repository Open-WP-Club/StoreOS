package main

import (
	"os"
	"path/filepath"

	"github.com/Open-WP-Club/StoreOS/internal/files"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// FileResult is the shape the Electron IPC handlers answer with.
type FileResult struct {
	Success bool   `json:"success"`
	Path    string `json:"path,omitempty"`
	Name    string `json:"name,omitempty"`
	Data    string `json:"data,omitempty"`
	Error   string `json:"error,omitempty"`
}

func result(path string, err error) FileResult {
	if err != nil {
		return FileResult{Error: err.Error()}
	}
	return FileResult{Success: true, Path: path}
}

// folder is our own settings file, not Electron's: the user picks the folders again under Wails.
func folder(file string) files.Folder {
	base, err := os.UserConfigDir()
	if err != nil {
		return files.Folder{} // no folder: saves fail with "invalid target"
	}
	return files.Folder{ConfigFile: filepath.Join(base, "com.storeos.desktop", file)}
}

func reportFolder() files.Folder { return folder("report-dir.json") }
func backupFolder() files.Folder { return folder("backup-dir.json") }

// chooseDir is the only way a folder is set. Cancelling keeps the current one.
func chooseDir(f files.Folder) (string, error) {
	app := application.Get()
	dir, err := app.Dialog.OpenFile().
		CanChooseDirectories(true).
		CanChooseFiles(false).
		CanCreateDirectories(true).
		AttachToWindow(app.Window.Current()).
		PromptForSingleSelection()
	if err != nil || dir == "" {
		return f.Dir(), nil
	}
	return dir, f.SetDir(dir)
}

func (a *App) ReportsDir() string                { return reportFolder().Dir() }
func (a *App) ChooseReportsDir() (string, error) { return chooseDir(reportFolder()) }
func (a *App) BackupsDir() string                { return backupFolder().Dir() }
func (a *App) ChooseBackupsDir() (string, error) { return chooseDir(backupFolder()) }

func (a *App) SaveReport(filename string, data []byte) FileResult {
	return result(reportFolder().SaveReport(filename, data))
}

// SaveBackup takes keep as a float: the page's number need not be a whole one.
func (a *App) SaveBackup(filename, data string, keep float64) FileResult {
	return result(backupFolder().SaveBackup(filename, data, int(min(keep, 1e6))))
}

func (a *App) ReadLatestBackup() FileResult {
	name, data, err := backupFolder().ReadLatestBackup()
	if err != nil {
		return FileResult{Error: err.Error()}
	}
	return FileResult{Success: true, Name: name, Data: data}
}

// SaveFile replaces blob downloads, which the webview cannot do: the user picks the destination in
// a native dialog. Failures are shown here, since download callers do not wait for an answer.
func (a *App) SaveFile(filename string, data []byte) error {
	app := application.Get()
	path, err := app.Dialog.SaveFile().
		SetFilename(filepath.Base(filename)).
		CanCreateDirectories(true).
		AttachToWindow(app.Window.Current()).
		PromptForSingleSelection()
	if err != nil || path == "" {
		return nil // cancelled
	}
	if err := os.WriteFile(path, data, 0o600); err != nil {
		app.Dialog.Error().SetMessage(err.Error()).Show()
		return err
	}
	return nil
}
