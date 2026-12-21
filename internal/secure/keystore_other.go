//go:build !darwin

package secure

import "github.com/zalando/go-keyring"

var (
	keyGet = keyring.Get
	keySet = keyring.Set
)
