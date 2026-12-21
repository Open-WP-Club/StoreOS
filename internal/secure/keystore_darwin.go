package secure

/*
#cgo CFLAGS: -mmacosx-version-min=12.0
#cgo LDFLAGS: -framework Security -framework CoreFoundation -mmacosx-version-min=12.0
#include <stdlib.h>
#include <Security/Security.h>

static CFMutableDictionaryRef itemQuery(const char *service, const char *account) {
	CFMutableDictionaryRef q = CFDictionaryCreateMutable(NULL, 0,
		&kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
	CFStringRef s = CFStringCreateWithCString(NULL, service, kCFStringEncodingUTF8);
	CFStringRef a = CFStringCreateWithCString(NULL, account, kCFStringEncodingUTF8);
	CFDictionarySetValue(q, kSecClass, kSecClassGenericPassword);
	CFDictionarySetValue(q, kSecAttrService, s);
	CFDictionarySetValue(q, kSecAttrAccount, a);
	CFRelease(s);
	CFRelease(a);
	return q;
}

static OSStatus readItem(const char *service, const char *account, CFDataRef *out) {
	CFMutableDictionaryRef q = itemQuery(service, account);
	CFDictionarySetValue(q, kSecReturnData, kCFBooleanTrue);
	OSStatus status = SecItemCopyMatching(q, (CFTypeRef *)out);
	CFRelease(q);
	return status;
}

// Add only: an existing item is an error, never replaced.
static OSStatus addItem(const char *service, const char *account, const void *value, int len) {
	CFMutableDictionaryRef q = itemQuery(service, account);
	CFDataRef data = CFDataCreate(NULL, value, len);
	CFDictionarySetValue(q, kSecValueData, data);
	OSStatus status = SecItemAdd(q, NULL);
	CFRelease(data);
	CFRelease(q);
	return status;
}
*/
import "C"

import (
	"fmt"
	"unsafe"

	"github.com/zalando/go-keyring"
)

// The native Keychain API ties the item to this app's code signature, so another process has to ask
// the user. go-keyring goes through /usr/bin/security, which any process of the user can run.
var (
	keyGet = keychainGet
	keySet = keychainSet
)

func keychainGet(service, account string) (string, error) {
	s, a := C.CString(service), C.CString(account)
	defer C.free(unsafe.Pointer(s))
	defer C.free(unsafe.Pointer(a))
	var data C.CFDataRef
	switch status := C.readItem(s, a, &data); status {
	case C.errSecSuccess:
		defer C.CFRelease(C.CFTypeRef(data))
		return C.GoStringN((*C.char)(unsafe.Pointer(C.CFDataGetBytePtr(data))), C.int(C.CFDataGetLength(data))), nil
	case C.errSecItemNotFound:
		return "", keyring.ErrNotFound
	default:
		return "", fmt.Errorf("keychain read failed (OSStatus %d)", int(status))
	}
}

func keychainSet(service, account, value string) error {
	s, a, v := C.CString(service), C.CString(account), C.CString(value)
	defer C.free(unsafe.Pointer(s))
	defer C.free(unsafe.Pointer(a))
	defer C.free(unsafe.Pointer(v))
	if status := C.addItem(s, a, unsafe.Pointer(v), C.int(len(value))); status != C.errSecSuccess {
		return fmt.Errorf("keychain write failed (OSStatus %d)", int(status))
	}
	return nil
}
