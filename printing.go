package main

import "github.com/Open-WP-Club/StoreOS/internal/printing"

var printService = printing.NewService()

// GetPrinters lists the system printers (empty when unavailable).
func (a *App) GetPrinters() []string { return printService.Printers() }

// ReceiptPrint takes the untrusted page payload ({html, printer, openDrawer}), validated in
// internal/printing. macOS only for now; the drawer kick is UNTESTED on hardware.
func (a *App) ReceiptPrint(payload any) printing.Result { return printService.Print(payload) }
