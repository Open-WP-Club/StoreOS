package mcp

import (
	"context"
	"time"
)

// Change is what the user sees in the native approval dialog.
type Change struct {
	Tool, StoreName, Target string
	Lines                   []string // e.g. "Status: processing → completed"
}

// Confirmer asks the user to approve one change. Anything but true is a refusal.
type Confirmer interface {
	Confirm(ctx context.Context, c Change) bool
}

const ConfirmTimeout = 60 * time.Second
