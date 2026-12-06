// Answers one question about a named pipe connection: which process is on the other end, and what image is it
// running. Node's pipe API gives you the connection, not the peer, and a client-supplied pid is worth nothing.
// Windows only, because the helper only exists on Windows.
#include <node.h>
#include <node_buffer.h>
#include <windows.h>
#include <string>
#include <vector>

namespace {

// The JS side passes the handle number of an accepted net.Socket. Named pipes report their peer with
// GetNamedPipeClientProcessId, which needs the pipe handle; the socket's fd is the same handle on Windows.
void ClientPid(const v8::FunctionCallbackInfo<v8::Value>& args) {
  v8::Isolate* isolate = args.GetIsolate();
  if (args.Length() < 1 || !args[0]->IsNumber()) {
    isolate->ThrowException(v8::Exception::TypeError(v8::String::NewFromUtf8Literal(isolate, "handle number required")));
    return;
  }
  const int fd = args[0].As<v8::Number>()->Int32Value(isolate->GetCurrentContext()).FromMaybe(-1);
  HANDLE h = reinterpret_cast<HANDLE>(static_cast<intptr_t>(fd));
  ULONG pid = 0;
  if (h == INVALID_HANDLE_VALUE || h == nullptr || !GetNamedPipeClientProcessId(h, &pid)) {
    args.GetReturnValue().Set(0); // 0 means "could not tell", and the caller must treat that as a refusal
    return;
  }
  args.GetReturnValue().Set(static_cast<double>(pid));
}

// Full image path for a pid, or an empty string when the process is gone or cannot be opened.
void ImagePath(const v8::FunctionCallbackInfo<v8::Value>& args) {
  v8::Isolate* isolate = args.GetIsolate();
  if (args.Length() < 1 || !args[0]->IsNumber()) {
    isolate->ThrowException(v8::Exception::TypeError(v8::String::NewFromUtf8Literal(isolate, "pid required")));
    return;
  }
  const DWORD pid = static_cast<DWORD>(args[0].As<v8::Number>()->Uint32Value(isolate->GetCurrentContext()).FromMaybe(0));
  std::wstring out;
  if (pid != 0) {
    HANDLE p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (p) {
      wchar_t buf[MAX_PATH * 2];
      DWORD size = static_cast<DWORD>(sizeof(buf) / sizeof(buf[0]));
      if (QueryFullProcessImageNameW(p, 0, buf, &size)) out.assign(buf, size);
      CloseHandle(p);
    }
  }
  v8::Local<v8::String> s = v8::String::NewFromUtf8(isolate, std::string(out.begin(), out.end()).c_str()).ToLocalChecked();
  args.GetReturnValue().Set(s);
}

void Init(v8::Local<v8::Object> exports) {
  NODE_SET_METHOD(exports, "clientPid", ClientPid);
  NODE_SET_METHOD(exports, "imagePath", ImagePath);
}

}  // namespace

NODE_MODULE(NODE_GYP_MODULE_NAME, Init)
