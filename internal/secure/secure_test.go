package secure

import (
	"encoding/base64"
	"errors"
	"sync"
	"testing"

	"github.com/zalando/go-keyring"
)

// No test may reach the real keychain, so the swap happens before any of them runs.
func init() { mockKeychain() }

func mockKeychain() {
	keyring.MockInit()
	keyGet, keySet = keyring.Get, keyring.Set
	cachedKey = nil // as after a relaunch
}

func TestRoundTrip(t *testing.T) {
	mockKeychain()
	const plain = `{"consumerSecret":"cs_test","name":"Магазин Ябълка"}`
	first, err := Encrypt(plain)
	if err != nil {
		t.Fatal(err)
	}
	second, err := Encrypt(plain)
	if err != nil {
		t.Fatal(err)
	}
	if first == second {
		t.Fatal("nonce reused")
	}
	for _, sealed := range []string{first, second} {
		got, err := Decrypt(sealed)
		if err != nil || got != plain {
			t.Fatalf("got %q, %v", got, err)
		}
	}
}

func TestBadCiphertext(t *testing.T) {
	mockKeychain()
	sealed, err := Encrypt("cs_test")
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := base64.StdEncoding.DecodeString(sealed)
	raw[len(raw)-1] ^= 1
	for name, input := range map[string]string{
		"tampered":   base64.StdEncoding.EncodeToString(raw),
		"truncated":  base64.StdEncoding.EncodeToString(raw[:5]),
		"not base64": "%%%",
		"empty":      "",
	} {
		if got, err := Decrypt(input); err == nil {
			t.Errorf("%s: decrypted to %q", name, got)
		}
	}
}

func TestMissingKeyIsNotCreatedByDecrypt(t *testing.T) {
	mockKeychain()
	sealed, err := Encrypt("cs_test")
	if err != nil {
		t.Fatal(err)
	}
	mockKeychain()
	if _, err := Decrypt(sealed); !errors.Is(err, keyring.ErrNotFound) {
		t.Fatalf("got %v", err)
	}
	if _, err := keyring.Get(service, account); !errors.Is(err, keyring.ErrNotFound) {
		t.Fatal("decrypt created a key")
	}
}

func TestUnavailableKeyring(t *testing.T) {
	broken := errors.New("keyring locked")
	mockKeychain()
	keyring.MockInitWithError(broken)
	if _, err := Encrypt("cs_test"); !errors.Is(err, broken) {
		t.Errorf("encrypt: %v", err)
	}
	if _, err := Decrypt("AAAA"); !errors.Is(err, broken) {
		t.Errorf("decrypt: %v", err)
	}
}

func TestCorruptStoredKeyIsKept(t *testing.T) {
	for _, stored := range []string{"%%%", base64.StdEncoding.EncodeToString([]byte("too short"))} {
		mockKeychain()
		if err := keyring.Set(service, account, stored); err != nil {
			t.Fatal(err)
		}
		if _, err := Encrypt("cs_test"); err == nil {
			t.Errorf("%q: encrypted with a corrupt key", stored)
		}
		if got, _ := keyring.Get(service, account); got != stored {
			t.Errorf("stored key replaced: %q", got)
		}
	}
}

func TestKeyIsReadOncePerLaunch(t *testing.T) {
	mockKeychain()
	reads, denied := 0, errors.New("denied")
	fail := true
	keyGet = func(s, a string) (string, error) {
		reads++
		if fail {
			return "", denied
		}
		return keyring.Get(s, a)
	}
	if _, err := Encrypt("cs_test"); !errors.Is(err, denied) {
		t.Fatal(err)
	}
	fail = false // a retry asks again
	for range 3 {
		sealed, err := Encrypt("cs_test")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := Decrypt(sealed); err != nil {
			t.Fatal(err)
		}
	}
	if reads != 2 {
		t.Fatalf("%d reads", reads)
	}
}

func TestFailedKeyWriteFailsClosedAndIsNotCached(t *testing.T) {
	mockKeychain()
	denied := errors.New("write denied")
	keySet = func(string, string, string) error { return denied }
	if _, err := Encrypt("cs_test"); !errors.Is(err, denied) {
		t.Fatalf("got %v", err)
	}
	if cachedKey != nil {
		t.Fatal("a key that was never stored is cached: data would become undecryptable after restart")
	}
	keySet = keyring.Set // the retry creates and stores a key
	sealed, err := Encrypt("cs_test")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := keyring.Get(service, account); err != nil {
		t.Fatal("key not stored")
	}
	if got, err := Decrypt(sealed); err != nil || got != "cs_test" {
		t.Fatalf("%q %v", got, err)
	}
}

func TestConcurrentFirstEncryptsShareOneKey(t *testing.T) {
	mockKeychain()
	const n = 20
	sealed := make([]string, n)
	errs := make(chan error, n)
	var wg sync.WaitGroup
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			s, err := Encrypt("cs_test")
			sealed[i] = s
			errs <- err
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	cachedKey = nil // as after a relaunch: only the stored key counts
	for i, s := range sealed {
		if got, err := Decrypt(s); err != nil || got != "cs_test" {
			t.Fatalf("value %d undecryptable (two keys created?): %q %v", i, got, err)
		}
	}
}

func TestWrongKeyCannotDecrypt(t *testing.T) {
	mockKeychain()
	sealed, _ := Encrypt("cs_test")
	mockKeychain()
	if _, err := Encrypt("other"); err != nil { // a different key now
		t.Fatal(err)
	}
	if got, err := Decrypt(sealed); err == nil {
		t.Fatalf("decrypted with the wrong key: %q", got)
	}
}

func TestMarks(t *testing.T) {
	mockKeychain()
	if ok, err := Marked("mcp-revoked-x"); ok || err != nil {
		t.Fatal(ok, err)
	}
	for range 2 { // idempotent
		if err := Mark("mcp-revoked-x"); err != nil {
			t.Fatal(err)
		}
	}
	if ok, err := Marked("mcp-revoked-x"); !ok || err != nil {
		t.Fatal(ok, err)
	}
	if Mark(account) == nil {
		t.Fatal("the key's account can be overwritten")
	}
	broken := errors.New("locked")
	keyring.MockInitWithError(broken)
	if ok, err := Marked("mcp-revoked-y"); ok || !errors.Is(err, broken) {
		t.Fatal(ok, err)
	}
}
