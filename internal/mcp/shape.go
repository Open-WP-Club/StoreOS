package mcp

import (
	"sort"
	"strconv"
)

// The Go structs below are the whitelist: raw store JSON is decoded into them, so unknown
// fields (meta_data, transaction_id, payment_url, _links, notes, ...) never exist on the Go side,
// and each clean method builds a fresh value field by field, so a field only reaches the client
// when it is copied here on purpose.

const (
	capName  = 200 // names, titles, personal fields
	capLong  = 500 // short_description, customer_note
	capShort = 64  // status, currency, dates, sku, country
	capList  = 50
	capLines = 100 // order line items
	capDays  = 366
)

type address struct {
	FirstName string `json:"first_name,omitempty"`
	LastName  string `json:"last_name,omitempty"`
	Company   string `json:"company,omitempty"`
	Email     string `json:"email,omitempty"`
	Phone     string `json:"phone,omitempty"`
	Address1  string `json:"address_1,omitempty"`
	Address2  string `json:"address_2,omitempty"`
	City      string `json:"city,omitempty"`
	Postcode  string `json:"postcode,omitempty"`
	State     string `json:"state,omitempty"`
	Country   string `json:"country"`
}

func (a address) clean(pii bool) address {
	out := address{Country: CleanText(a.Country, capShort)}
	if !pii {
		return out
	}
	out.FirstName = CleanText(a.FirstName, capName)
	out.LastName = CleanText(a.LastName, capName)
	out.Company = CleanText(a.Company, capName)
	out.Email = CleanText(a.Email, capName)
	out.Phone = CleanText(a.Phone, capName)
	out.Address1 = CleanText(a.Address1, capName)
	out.Address2 = CleanText(a.Address2, capName)
	out.City = CleanText(a.City, capName)
	out.Postcode = CleanText(a.Postcode, capShort)
	out.State = CleanText(a.State, capShort)
	return out
}

type lineItem struct {
	ProductID   int64  `json:"product_id"`
	VariationID int64  `json:"variation_id"`
	Name        string `json:"name"`
	SKU         string `json:"sku"`
	Quantity    num    `json:"quantity,omitempty"`
	Total       num    `json:"total,omitempty"`
}

type shippingLine struct {
	MethodTitle string `json:"method_title"`
	Total       num    `json:"total,omitempty"`
}

type refund struct {
	Total num `json:"total"`
}

type order struct {
	ID                 int64          `json:"id"`
	Number             string         `json:"number"`
	Status             string         `json:"status"`
	Currency           string         `json:"currency"`
	Total              num            `json:"total,omitempty"`
	TotalTax           num            `json:"total_tax,omitempty"`
	ShippingTotal      num            `json:"shipping_total,omitempty"`
	DiscountTotal      num            `json:"discount_total,omitempty"`
	DateCreated        string         `json:"date_created,omitempty"`
	DatePaid           string         `json:"date_paid,omitempty"`
	DateCompleted      string         `json:"date_completed,omitempty"`
	PaymentMethodTitle string         `json:"payment_method_title,omitempty"`
	CustomerID         int64          `json:"customer_id"`
	Billing            address        `json:"billing"`
	Shipping           *address       `json:"shipping,omitempty"`
	CustomerNote       string         `json:"customer_note,omitempty"`
	LineItems          []lineItem     `json:"line_items"`
	ShippingLines      []shippingLine `json:"shipping_lines"`
	RefundedTotal      num            `json:"refunded_total,omitempty"`
	Refunds            []refund       `json:"refunds,omitempty"` // input only: clean never copies it
}

func (o order) clean(pii bool) order {
	out := order{
		ID:                 o.ID,
		Number:             CleanText(o.Number, capShort),
		Status:             CleanText(o.Status, capShort),
		Currency:           CleanText(o.Currency, capShort),
		Total:              o.Total,
		TotalTax:           o.TotalTax,
		ShippingTotal:      o.ShippingTotal,
		DiscountTotal:      o.DiscountTotal,
		DateCreated:        CleanText(o.DateCreated, capShort),
		DatePaid:           CleanText(o.DatePaid, capShort),
		DateCompleted:      CleanText(o.DateCompleted, capShort),
		PaymentMethodTitle: CleanText(o.PaymentMethodTitle, capName),
		CustomerID:         o.CustomerID,
		Billing:            o.Billing.clean(pii),
		LineItems:          make([]lineItem, 0, min(len(o.LineItems), capLines)),
		ShippingLines:      make([]shippingLine, 0, min(len(o.ShippingLines), capList)),
		RefundedTotal:      refundedTotal(o.Refunds),
	}
	if pii {
		s := address{}
		if o.Shipping != nil {
			s = o.Shipping.clean(true)
		}
		out.Shipping = &s
		out.CustomerNote = CleanText(o.CustomerNote, capLong)
	}
	for i, li := range o.LineItems {
		if i == capLines {
			break
		}
		out.LineItems = append(out.LineItems, lineItem{
			ProductID:   li.ProductID,
			VariationID: li.VariationID,
			Name:        CleanText(li.Name, capName),
			SKU:         CleanText(li.SKU, capShort),
			Quantity:    li.Quantity,
			Total:       li.Total,
		})
	}
	for i, sl := range o.ShippingLines {
		if i == capList {
			break
		}
		out.ShippingLines = append(out.ShippingLines, shippingLine{MethodTitle: CleanText(sl.MethodTitle, capName), Total: sl.Total})
	}
	return out
}

// refundedTotal sums WooCommerce's (negative) refund totals as a positive amount.
func refundedTotal(rs []refund) num {
	sum := 0.0
	for _, r := range rs {
		f, err := strconv.ParseFloat(string(r.Total), 64)
		if err == nil {
			if f < 0 {
				f = -f
			}
			sum += f
		}
	}
	if sum == 0 {
		return ""
	}
	return num(strconv.FormatFloat(sum, 'f', 2, 64))
}

type category struct {
	Name string `json:"name"`
}

type product struct {
	ID               int64       `json:"id"`
	Name             string      `json:"name"`
	SKU              string      `json:"sku"`
	Type             string      `json:"type"`
	Status           string      `json:"status"`
	Price            num         `json:"price,omitempty"`
	RegularPrice     num         `json:"regular_price,omitempty"`
	SalePrice        num         `json:"sale_price,omitempty"`
	StockStatus      string      `json:"stock_status"`
	StockQuantity    num         `json:"stock_quantity,omitempty"`
	ManageStock      manageStock `json:"manage_stock,omitempty"`
	TotalSales       num         `json:"total_sales,omitempty"`
	Categories       []category  `json:"categories"`
	DateModified     string      `json:"date_modified,omitempty"`
	ShortDescription string      `json:"short_description,omitempty"`
	ParentID         int64       `json:"parent_id,omitempty"` // input only: used to check a variation read
}

func (p product) clean() product {
	out := product{
		ID:               p.ID,
		Name:             CleanText(p.Name, capName),
		SKU:              CleanText(p.SKU, capShort),
		Type:             CleanText(p.Type, capShort),
		Status:           CleanText(p.Status, capShort),
		Price:            p.Price,
		RegularPrice:     p.RegularPrice,
		SalePrice:        p.SalePrice,
		StockStatus:      CleanText(p.StockStatus, capShort),
		StockQuantity:    p.StockQuantity,
		ManageStock:      p.ManageStock,
		TotalSales:       p.TotalSales,
		Categories:       make([]category, 0, min(len(p.Categories), capList)),
		DateModified:     CleanText(p.DateModified, capShort),
		ShortDescription: plainText(p.ShortDescription, capLong),
	}
	for i, c := range p.Categories {
		if i == capList {
			break
		}
		out.Categories = append(out.Categories, category{Name: CleanText(c.Name, capName)})
	}
	return out
}

type customerBilling struct {
	Phone   string `json:"phone,omitempty"`
	City    string `json:"city,omitempty"`
	Country string `json:"country"`
}

type customer struct {
	ID          int64           `json:"id"`
	DateCreated string          `json:"date_created,omitempty"`
	OrdersCount num             `json:"orders_count,omitempty"`
	TotalSpent  num             `json:"total_spent,omitempty"`
	FirstName   string          `json:"first_name,omitempty"`
	LastName    string          `json:"last_name,omitempty"`
	Email       string          `json:"email,omitempty"`
	Billing     customerBilling `json:"billing"`
}

func (c customer) clean(pii bool) customer {
	out := customer{
		ID:          c.ID,
		DateCreated: CleanText(c.DateCreated, capShort),
		OrdersCount: c.OrdersCount,
		TotalSpent:  c.TotalSpent,
		Billing:     customerBilling{Country: CleanText(c.Billing.Country, capShort)},
	}
	if pii {
		out.FirstName = CleanText(c.FirstName, capName)
		out.LastName = CleanText(c.LastName, capName)
		out.Email = CleanText(c.Email, capName)
		out.Billing.Phone = CleanText(c.Billing.Phone, capName)
		out.Billing.City = CleanText(c.Billing.City, capName)
	}
	return out
}

type salesDay struct {
	Date     string `json:"date"`
	Sales    num    `json:"sales,omitempty"`
	Orders   num    `json:"orders,omitempty"`
	Items    num    `json:"items,omitempty"`
	Tax      num    `json:"tax,omitempty"`
	Shipping num    `json:"shipping,omitempty"`
	Discount num    `json:"discount,omitempty"`
}

type sales struct {
	TotalSales     num                 `json:"total_sales,omitempty"`
	NetSales       num                 `json:"net_sales,omitempty"`
	AverageSales   num                 `json:"average_sales,omitempty"`
	TotalOrders    num                 `json:"total_orders,omitempty"`
	TotalItems     num                 `json:"total_items,omitempty"`
	TotalTax       num                 `json:"total_tax,omitempty"`
	TotalShipping  num                 `json:"total_shipping,omitempty"`
	TotalRefunds   num                 `json:"total_refunds,omitempty"`
	TotalDiscount  num                 `json:"total_discount,omitempty"`
	TotalCustomers num                 `json:"total_customers,omitempty"`
	Totals         map[string]salesDay `json:"totals,omitempty"` // input only
	Days           []salesDay          `json:"days"`
}

func (s sales) clean() sales {
	out := sales{
		TotalSales: s.TotalSales, NetSales: s.NetSales, AverageSales: s.AverageSales,
		TotalOrders: s.TotalOrders, TotalItems: s.TotalItems, TotalTax: s.TotalTax,
		TotalShipping: s.TotalShipping, TotalRefunds: s.TotalRefunds, TotalDiscount: s.TotalDiscount,
		TotalCustomers: s.TotalCustomers,
		Days:           []salesDay{},
	}
	for date, d := range s.Totals {
		out.Days = append(out.Days, salesDay{Date: CleanText(date, capShort), Sales: d.Sales, Orders: d.Orders,
			Items: d.Items, Tax: d.Tax, Shipping: d.Shipping, Discount: d.Discount})
	}
	sort.Slice(out.Days, func(i, j int) bool { return out.Days[i].Date < out.Days[j].Date })
	if len(out.Days) > capDays {
		out.Days = out.Days[len(out.Days)-capDays:]
	}
	return out
}
