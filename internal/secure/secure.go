// Package secure encrypts credentials with AES-256-GCM under a random key kept in the OS keychain.
// Without a working keychain it fails; there is no weaker fallback (Electron's Linux basic_text rule).
package secure

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"sync"

	"github.com/zalando/go-keyring"
)

const (
	service = "com.storeos.desktop"
	account = "secure-storage-key"
	keySize = 32
)

// keyGet reports a missing key as keyring.ErrNotFound. keyGet and keySet are per OS; tests swap
// them for go-keyring's in-memory mock.

var (
	// Two first-time encryptions must not each create their own key.
	mu sync.Mutex
	// The keychain is asked once per launch. Only success is kept, so a retry can ask again.
	cachedKey []byte
)

// Encrypt returns base64(nonce || ciphertext), creating the key on first use.
func Encrypt(plain string) (string, error) {
	aead, err := open(true)
	if err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(aead.Seal(nil, nil, []byte(plain), nil)), nil
}

// Decrypt reverses Encrypt. It never creates a key.
func Decrypt(b64 string) (string, error) {
	aead, err := open(false)
	if err != nil {
		return "", err
	}
	sealed, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		return "", fmt.Errorf("decrypt: %w", err)
	}
	plain, err := aead.Open(nil, nil, sealed, nil)
	if err != nil {
		return "", fmt.Errorf("decrypt: %w", err)
	}
	return string(plain), nil
}

func open(create bool) (cipher.AEAD, error) {
	key, err := loadKey(create)
	if err != nil {
		return nil, fmt.Errorf("secure storage key: %w", err)
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCMWithRandomNonce(block)
}

// loadKey only writes when the keychain says there is no key: any other failure (locked, denied,
// corrupt value) is returned, so an existing key is never overwritten.
func loadKey(create bool) ([]byte, error) {
	mu.Lock()
	defer mu.Unlock()
	if cachedKey != nil {
		return cachedKey, nil
	}
	stored, err := keyGet(service, account)
	if create && errors.Is(err, keyring.ErrNotFound) {
		key := make([]byte, keySize)
		rand.Read(key) // never fails
		if err := keySet(service, account, base64.StdEncoding.EncodeToString(key)); err != nil {
			return nil, err
		}
		cachedKey = key
		return key, nil
	}
	if err != nil {
		return nil, err
	}
	key, err := base64.StdEncoding.DecodeString(stored)
	if err != nil {
		return nil, err
	}
	if len(key) != keySize {
		return nil, errors.New("stored key has the wrong length")
	}
	cachedKey = key
	return key, nil
}

// Mark stores a named flag next to the key (MCP's revocation marks). Marks are only added.
func Mark(name string) error {
	if name == account {
		return errors.New("reserved name")
	}
	if ok, err := Marked(name); err != nil || ok {
		return err
	}
	return keySet(service, name, "1")
}

// Marked reports whether Mark stored name. A keychain error is returned, never read as "no".
func Marked(name string) (bool, error) {
	if name == account {
		return false, errors.New("reserved name")
	}
	_, err := keyGet(service, name)
	if errors.Is(err, keyring.ErrNotFound) {
		return false, nil
	}
	return err == nil, err
}
