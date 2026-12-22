package printing

import "strings"

// printNavAllowed is the navigation policy of a hidden print view (Windows): only the document
// we loaded ourselves (a data: URL from NavigateToString, or about:blank). A link, redirect or
// meta refresh to anything else is refused.
func printNavAllowed(uri string) bool {
	u := strings.ToLower(uri)
	return u == "about:blank" || strings.HasPrefix(u, "data:text/html")
}
