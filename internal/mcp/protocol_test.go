package mcp

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

type fakeTools struct {
	calls []string
	args  []string
}

func (f *fakeTools) List() []ToolInfo {
	return []ToolInfo{{Name: "list_stores", Description: "Stores", InputSchema: json.RawMessage(`{"type":"object","additionalProperties":false}`)}}
}

func (f *fakeTools) Call(_ context.Context, name string, args json.RawMessage) ToolResult {
	f.calls = append(f.calls, name)
	f.args = append(f.args, string(args))
	return ToolResult{Content: []TextContent{{Type: "text", Text: "ok"}}}
}

func run(t *testing.T, body string) map[string]any {
	t.Helper()
	resp := dispatch(context.Background(), []byte(body), &fakeTools{}, "1.2.3")
	if resp == nil {
		t.Fatalf("no response for %s", body)
	}
	return roundTrip(t, resp)
}

func roundTrip(t *testing.T, resp *Response) map[string]any {
	t.Helper()
	raw, err := json.Marshal(resp)
	if err != nil {
		t.Fatal(err)
	}
	var out map[string]any
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func errCode(t *testing.T, out map[string]any) int {
	t.Helper()
	e, ok := out["error"].(map[string]any)
	if !ok {
		t.Fatalf("expected error, got %v", out)
	}
	return int(e["code"].(float64))
}

func TestInitializeNegotiatesVersion(t *testing.T) {
	for requested, want := range map[string]string{
		"2025-06-18": "2025-06-18",
		"2025-03-26": "2025-03-26",
		"2025-11-25": "2025-11-25",
		"1999-01-01": "2025-11-25",
		"":           "2025-11-25",
	} {
		out := run(t, `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"`+requested+`","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}`)
		res := out["result"].(map[string]any)
		if res["protocolVersion"] != want {
			t.Errorf("%q → %v, want %s", requested, res["protocolVersion"], want)
		}
		if _, ok := res["capabilities"].(map[string]any)["tools"]; !ok {
			t.Error("capabilities.tools missing")
		}
		info := res["serverInfo"].(map[string]any)
		if info["name"] != "storeos" || info["version"] != "1.2.3" {
			t.Errorf("serverInfo %v", info)
		}
		if !strings.Contains(strings.ToLower(res["instructions"].(string)), "untrusted") {
			t.Error("instructions must say store data is untrusted")
		}
		if out["id"] != float64(1) {
			t.Errorf("id %v", out["id"])
		}
	}
}

func TestNegotiate(t *testing.T) {
	if negotiate("2025-03-26") != "2025-03-26" || negotiate("x") != SupportedVersions[0] {
		t.Fatal("negotiate")
	}
}

func TestNotificationGetsNoResponse(t *testing.T) {
	for _, body := range []string{
		`{"jsonrpc":"2.0","method":"notifications/initialized"}`,
		`{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":1}}`,
		`{"jsonrpc":"2.0","method":"tools/call","params":{"name":"list_stores"}}`,
	} {
		tools := &fakeTools{}
		if resp := dispatch(context.Background(), []byte(body), tools, "1"); resp != nil {
			t.Errorf("%s → %+v", body, resp)
		}
		if len(tools.calls) != 0 {
			t.Errorf("notification ran a tool: %s", body)
		}
	}
}

func TestBatchArrayRejected(t *testing.T) {
	tools := &fakeTools{}
	resp := dispatch(context.Background(), []byte(` [{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_stores"}}]`), tools, "1")
	out := roundTrip(t, resp)
	if errCode(t, out) != -32600 || out["id"] != nil {
		t.Fatalf("%v", out)
	}
	if len(tools.calls) != 0 {
		t.Fatal("batch element executed")
	}
}

func TestUnknownMethod(t *testing.T) {
	out := run(t, `{"jsonrpc":"2.0","id":"a","method":"resources/list"}`)
	if errCode(t, out) != -32601 || out["id"] != "a" {
		t.Fatalf("%v", out)
	}
}

func TestParseError(t *testing.T) {
	for _, body := range []string{"{", "", "null", `"x"`, `{"jsonrpc":"2.0","id":1,"method":"ping"} {}`} {
		out := run(t, body)
		code := errCode(t, out)
		if code != -32700 && code != -32600 {
			t.Errorf("%q → %d", body, code)
		}
		if v, ok := out["id"]; !ok || v != nil {
			t.Errorf("%q id %v", body, out["id"])
		}
	}
	if errCode(t, run(t, "{")) != -32700 {
		t.Error("{ must be -32700")
	}
}

func TestWrongJSONRPCVersion(t *testing.T) {
	for _, body := range []string{
		`{"jsonrpc":"1.0","id":1,"method":"ping"}`,
		`{"id":1,"method":"ping"}`,
		`{"jsonrpc":"2.0","id":1}`,
		`{"jsonrpc":"2.0","id":null,"method":"ping"}`,
		`{"jsonrpc":"2.0","id":{"a":1},"method":"ping"}`,
		`{"jsonrpc":"2.0","id":true,"method":"ping"}`,
	} {
		if errCode(t, run(t, body)) != -32600 {
			t.Errorf("%s", body)
		}
	}
}

func TestToolsListAndCallGoThroughToolCaller(t *testing.T) {
	tools := &fakeTools{}
	out := roundTrip(t, dispatch(context.Background(), []byte(`{"jsonrpc":"2.0","id":1,"method":"tools/list"}`), tools, "1"))
	list := out["result"].(map[string]any)["tools"].([]any)
	if len(list) != 1 || list[0].(map[string]any)["name"] != "list_stores" {
		t.Fatalf("%v", list)
	}
	if _, ok := list[0].(map[string]any)["inputSchema"].(map[string]any); !ok {
		t.Fatal("inputSchema missing")
	}

	out = roundTrip(t, dispatch(context.Background(), []byte(`{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_stores","arguments":{"a":1}}}`), tools, "1"))
	res := out["result"].(map[string]any)
	if res["isError"] != false || len(res["content"].([]any)) != 1 {
		t.Fatalf("%v", res)
	}
	if len(tools.calls) != 1 || tools.calls[0] != "list_stores" || tools.args[0] != `{"a":1}` {
		t.Fatalf("%v %v", tools.calls, tools.args)
	}

	// Missing arguments → {}; non-object arguments and missing name never reach the caller.
	dispatch(context.Background(), []byte(`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list_stores"}}`), tools, "1")
	if tools.args[1] != `{}` {
		t.Fatalf("args %q", tools.args[1])
	}
	for _, body := range []string{
		`{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"list_stores","arguments":[1]}}`,
		`{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"list_stores","arguments":"x"}}`,
		`{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"arguments":{}}}`,
		`{"jsonrpc":"2.0","id":4,"method":"tools/call","params":[]}`,
		`{"jsonrpc":"2.0","id":4,"method":"tools/call"}`,
	} {
		if errCode(t, roundTrip(t, dispatch(context.Background(), []byte(body), tools, "1"))) != -32602 {
			t.Errorf("%s", body)
		}
	}
	if len(tools.calls) != 2 {
		t.Fatalf("invalid params reached the caller: %v", tools.calls)
	}
}

func TestPing(t *testing.T) {
	out := run(t, `{"jsonrpc":"2.0","id":7,"method":"ping"}`)
	res, ok := out["result"].(map[string]any)
	if !ok || len(res) != 0 {
		t.Fatalf("%v", out)
	}
}

func TestErrorsHaveNoInternalDetail(t *testing.T) {
	for _, body := range []string{"{", `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":1}}`} {
		msg := run(t, body)["error"].(map[string]any)["message"].(string)
		for _, leak := range []string{"json:", "unexpected", "Go ", "cannot unmarshal", "invalid character"} {
			if strings.Contains(msg, leak) {
				t.Errorf("%q leaks %q", msg, leak)
			}
		}
	}
}
