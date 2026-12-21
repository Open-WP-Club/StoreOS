package main

import "github.com/Open-WP-Club/StoreOS/internal/secure"

// SecureEncrypt and SecureDecrypt replace Electron's safeStorage IPC; they reject instead of
// returning null when the OS keychain is unavailable.
func (a *App) SecureEncrypt(plain string) (string, error) { return secure.Encrypt(plain) }

func (a *App) SecureDecrypt(b64 string) (string, error) { return secure.Decrypt(b64) }
