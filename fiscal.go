package main

import "github.com/Open-WP-Club/StoreOS/internal/fiscal"

// One service for the whole app: it is what enforces one fiscal operation at a time.
var fiscalService = fiscal.NewService()

// FiscalSale and FiscalReport take the untrusted page payload and validate it in internal/fiscal.
// UNTESTED on real hardware.
func (a *App) FiscalSale(payload any) fiscal.Result   { return fiscalService.Sale(payload) }
func (a *App) FiscalReport(payload any) fiscal.Result { return fiscalService.Report(payload) }
