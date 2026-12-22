package mcp

import (
	"context"
	"encoding/json"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"sync"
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

// WaitDecision runs show in a goroutine and returns its answer, or false on timeout/ctx end;
// an answer after that is dropped. Only the first answer counts; a panic in show is a refusal.
func WaitDecision(ctx context.Context, timeout time.Duration, show func(answer func(bool))) bool {
	if timeout <= 0 || ctx.Err() != nil {
		return false
	}
	ch := make(chan bool, 1)
	var once sync.Once
	answer := func(v bool) { once.Do(func() { ch <- v }) }
	go func() {
		defer func() {
			if recover() != nil {
				answer(false)
			}
		}()
		show(answer)
	}()
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case v := <-ch:
		return v && ctx.Err() == nil
	case <-timer.C:
		return false
	case <-ctx.Done():
		return false
	}
}

const (
	maxDenials = 3

	errPending      = "another change is waiting for approval"
	errDeclined     = "declined by the user"
	errSuspended    = "declined by the user; changes are now off until MCP is turned on again in StoreOS"
	errUnchanged    = "nothing to change"
	errStateChanged = "the order or product changed while waiting for approval; nothing was written, ask again"
	errWriteUnknown = "the store did not confirm the change; check it in StoreOS before trying again"
)

// writableStatuses are the only statuses update_order_status may set (never refunded or trash).
var writableStatuses = []string{"pending", "processing", "on-hold", "completed", "cancelled"}

// WritesSuspended reports whether 3 refusals in a row turned writes off.
func (t *Tools) WritesSuspended() bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.suspended
}

// ResumeWrites clears the refusal count; call it when MCP is turned on again.
func (t *Tools) ResumeWrites() {
	t.mu.Lock()
	t.suspended, t.denials = false, 0
	t.mu.Unlock()
}

// decide asks the Confirmer, bounded by confirmTimeout. Its context ends when the decision
// is made, so a dialog left open can close; a late answer is dropped by WaitDecision.
func (t *Tools) decide(ctx context.Context, c Change) bool {
	if t.confirm == nil {
		return false
	}
	cctx, cancel := context.WithCancel(ctx)
	defer cancel()
	return WaitDecision(cctx, t.confirmTimeout, func(answer func(bool)) { answer(t.confirm.Confirm(cctx, c)) })
}

// write runs one approved change: one pending change at a time, the current state is read,
// the user approves this exact change, and only then the relay writes, once.
func (t *Tools) write(ctx context.Context, cfg Config, a *Audit, storeID string,
	prepare func() (Change, *toolError), op Op, args map[string]any) *toolError {
	// args are built from the validated tool arguments before the dialog and never touched
	// again: exactly the approved values are written.
	t.mu.Lock()
	switch {
	case t.suspended:
		t.mu.Unlock()
		return toolErr(errWritesOff)
	case t.pending:
		t.mu.Unlock()
		return toolErr(errPending)
	}
	t.pending = true
	t.mu.Unlock()
	defer func() {
		t.mu.Lock()
		t.pending = false
		t.mu.Unlock()
	}()

	// snapshot reads the current state and builds what the dialog shows.
	snapshot := func(cfg Config) (Change, *toolError) {
		change, e := prepare()
		if e != nil {
			return Change{}, e
		}
		stores, e := t.stores(ctx, cfg)
		if e != nil {
			return Change{}, e
		}
		change.StoreName = oneLine(storeID, capName)
		for _, s := range stores {
			if s.ID == storeID && s.Name != "" {
				change.StoreName = oneLine(s.Name, capName)
			}
		}
		return change, nil
	}
	change, e := snapshot(cfg)
	if e != nil {
		return e
	}
	if !t.decide(ctx, change) {
		t.mu.Lock()
		t.denials++
		if t.denials >= maxDenials {
			t.suspended = true
		}
		suspended := t.suspended
		t.mu.Unlock()
		if suspended {
			return toolErr(errSuspended)
		}
		return toolErr(errDeclined)
	}
	a.Approved = true
	t.mu.Lock()
	t.denials = 0
	t.mu.Unlock()

	// Settings may have narrowed while the dialog was open.
	if e := t.stillAllowed(storeID); e != nil {
		return e
	}
	// The store may have changed while the dialog was open: the user approved what they saw.
	again, e := snapshot(t.cfg().Normalize())
	if e != nil {
		return e
	}
	if !reflect.DeepEqual(again, change) {
		return toolErr(errStateChanged)
	}
	if e := t.stillAllowed(storeID); e != nil {
		return e
	}
	if ctx.Err() != nil {
		return toolErr(errNoAnswer)
	}
	if _, e := t.fetch(ctx, t.writeTimeout, RelayRequest{Op: op, StoreID: storeID, Args: args}); e != nil {
		return toolErr(errWriteUnknown)
	}
	return nil
}

func (t *Tools) stillAllowed(storeID string) *toolError {
	now := t.cfg().Normalize()
	if !t.writesOn(now) {
		return toolErr(errWritesOff)
	}
	if !storeAllowed(now, storeID) {
		return toolErr(errStoreNotAllow)
	}
	return nil
}

// oneLine is how store text appears in the approval dialog: cleaned, all whitespace (newlines
// included) collapsed to single spaces and capped, so it cannot fake the dialog's own lines.
func oneLine(s string, max int) string {
	return CleanText(strings.Join(strings.Fields(CleanText(s, 4*max)), " "), max)
}

const maxNoteLines = 20

// noteLines shows a note with every line quoted, so note text never looks like dialog text.
func noteLines(note string) []string {
	parts := strings.Split(note, "\n")
	out := []string{"Private note (the customer does not see it), " + strconv.Itoa(len(parts)) + " line(s):"}
	for _, l := range parts {
		out = append(out, "> "+l)
	}
	return out
}

func orderTarget(o order) string {
	return "Order #" + oneLine(o.Number, capShort) + " (id " + strconv.FormatInt(o.ID, 10) + ")"
}

func updateOrderStatus(t *Tools, ctx context.Context, cfg Config, args json.RawMessage, a *Audit) (any, string, *toolError) {
	var p struct {
		StoreID string `json:"store_id"`
		OrderID int64  `json:"order_id"`
		Status  string `json:"status"`
	}
	if e := strict(args, &p); e != nil {
		return nil, "", e
	}
	if !storeAllowed(cfg, p.StoreID) {
		return nil, "", toolErr(errStoreNotAllow)
	}
	if !okID(p.OrderID) || !slices.Contains(writableStatuses, p.Status) {
		return nil, p.StoreID, toolErr(errBadArgs)
	}
	e := t.write(ctx, cfg, a, p.StoreID, func() (Change, *toolError) {
		o, e := t.readOrder(ctx, p.StoreID, p.OrderID)
		if e != nil {
			return Change{}, e
		}
		from := oneLine(o.Status, capShort)
		if from == p.Status {
			return Change{}, toolErr(errUnchanged)
		}
		return Change{Tool: "update_order_status", Target: orderTarget(o), Lines: []string{
			"Status: " + from + " → " + p.Status,
			"WooCommerce may email the customer about this change.",
		}}, nil
	}, OpSetStatus, map[string]any{"id": p.OrderID, "status": p.Status})
	if e != nil {
		return nil, p.StoreID, e
	}
	return map[string]any{"store_id": p.StoreID, "order_id": p.OrderID, "status": p.Status, "changed": true}, p.StoreID, nil
}

func updateStock(t *Tools, ctx context.Context, cfg Config, args json.RawMessage, a *Audit) (any, string, *toolError) {
	var p struct {
		productArgs
		Quantity *int64 `json:"quantity"`
	}
	if e := strict(args, &p); e != nil {
		return nil, "", e
	}
	if !storeAllowed(cfg, p.StoreID) {
		return nil, "", toolErr(errStoreNotAllow)
	}
	parent, ok := p.parent()
	if !okID(p.ProductID) || !ok || p.Quantity == nil || *p.Quantity < 0 || *p.Quantity > 1_000_000 {
		return nil, p.StoreID, toolErr(errBadArgs)
	}
	qty := *p.Quantity
	e := t.write(ctx, cfg, a, p.StoreID, func() (Change, *toolError) {
		pr, e := t.readProduct(ctx, p.StoreID, p.ProductID, parent)
		if e != nil {
			return Change{}, e
		}
		to := strconv.FormatInt(qty, 10)
		from := string(pr.StockQuantity)
		if pr.ManageStock != "true" || from == "" {
			from = "not tracked"
		}
		if from == to {
			return Change{}, toolErr(errUnchanged)
		}
		target := oneLine(pr.Name, capName)
		if sku := oneLine(pr.SKU, capShort); sku != "" {
			target += " (SKU " + sku + ")"
		}
		if parent > 0 {
			target += " – variation " + strconv.FormatInt(p.ProductID, 10) + " of product " + strconv.FormatInt(parent, 10)
		}
		lines := []string{"Stock: " + from + " → " + to}
		if pr.ManageStock != "true" {
			lines = append(lines, "Stock tracking for this item turns on.")
		}
		return Change{Tool: "update_stock", Target: target, Lines: lines}, nil
	}, OpSetStock, stockArgs(p.ProductID, parent, qty))
	if e != nil {
		return nil, p.StoreID, e
	}
	out := map[string]any{"store_id": p.StoreID, "product_id": p.ProductID, "stock_quantity": qty, "changed": true}
	if parent > 0 {
		out["parent_id"] = parent
	}
	return out, p.StoreID, nil
}

// stockArgs sets an absolute quantity with stock tracking on. stock_status is never sent:
// WooCommerce derives it from the quantity.
func stockArgs(id, parent, qty int64) map[string]any {
	args := map[string]any{"id": id, "stock_quantity": qty, "manage_stock": true}
	if parent > 0 {
		args["parent_id"] = parent
	}
	return args
}

const maxNote = 1000

func addOrderNote(t *Tools, ctx context.Context, cfg Config, args json.RawMessage, a *Audit) (any, string, *toolError) {
	var p struct {
		StoreID string `json:"store_id"`
		OrderID int64  `json:"order_id"`
		Note    string `json:"note"`
	}
	if e := strict(args, &p); e != nil {
		return nil, "", e
	}
	if !storeAllowed(cfg, p.StoreID) {
		return nil, "", toolErr(errStoreNotAllow)
	}
	note := strings.TrimSpace(CleanText(p.Note, maxNote+1))
	if !okID(p.OrderID) || note == "" || runeLen(note) > maxNote || strings.Count(note, "\n") >= maxNoteLines || len(p.Note) > 8*maxNote {
		return nil, p.StoreID, toolErr(errBadArgs)
	}
	e := t.write(ctx, cfg, a, p.StoreID, func() (Change, *toolError) {
		o, e := t.readOrder(ctx, p.StoreID, p.OrderID)
		if e != nil {
			return Change{}, e
		}
		return Change{Tool: "add_order_note", Target: orderTarget(o), Lines: noteLines(note)}, nil
	}, OpAddNote, map[string]any{"id": p.OrderID, "note": note, "customer_note": false})
	if e != nil {
		return nil, p.StoreID, e
	}
	return map[string]any{"store_id": p.StoreID, "order_id": p.OrderID, "private": true, "changed": true}, p.StoreID, nil
}
