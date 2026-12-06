// Windows-only helpers for REDLINE's privileged helper.
//
// Two jobs Node cannot do for itself:
//  1. own the named pipe, so the peer can be identified from the handle (GetNamedPipeClientProcessId). A client
//     supplied process id is worth nothing; this is the difference between a check and a formality.
//  2. answer which image a process is running.
//
// The pipe is created here with FILE_FLAG_OVERLAPPED and the connected handle is handed to JS, which wraps it
// with net.Socket({ fd: handle }) so the protocol stays in JavaScript. If that wrapping does not do asynchronous
// I/O, the fallback is for this addon to own the whole pipe and hand JS a plain duplex; the probe step in
// .github/workflows/win-helper.yml answers that before anything is built on top of it.
#include <node.h>
#include <windows.h>
#include <string>

namespace {

void CreatePipe(const v8::FunctionCallbackInfo<v8::Value>& args) {
  v8::Isolate* isolate = args.GetIsolate();
  if (args.Length() < 1 || !args[0]->IsString()) {
    isolate->ThrowException(v8::Exception::TypeError(v8::String::NewFromUtf8Literal(isolate, "pipe name required")));
    return;
  }
  v8::String::Utf8Value name(isolate, args[0]);
  const char* s = *name ? *name : "";
  int len = MultiByteToWideChar(CP_UTF8, 0, s, -1, nullptr, 0);
  std::wstring wname(len > 1 ? len - 1 : 0, L'\0');
  if (len > 1) MultiByteToWideChar(CP_UTF8, 0, s, -1, &wname[0], len);
  HANDLE h = CreateNamedPipeW(wname.c_str(),
                              PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED,
                              PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
                              1, 65536, 65536, 0, nullptr);
  args.GetReturnValue().Set(h == INVALID_HANDLE_VALUE ? 0 : static_cast<double>(reinterpret_cast<intptr_t>(h)));
}

class AcceptWorker : public node::AsyncWorker {
 public:
  AcceptWorker(v8::Local<v8::Promise::Resolver> resolver, HANDLE h)
      : node::AsyncWorker(nullptr), resolver_(resolver->GetIsolate(), resolver), handle_(h) {}
  void Execute() override {
    if (!ConnectNamedPipe(handle_, nullptr) && GetLastError() != ERROR_PIPE_CONNECTED) {
      SetError("ConnectNamedPipe failed: " + std::to_string(GetLastError()));
    }
  }
  void OnOK() override {
    v8::Isolate* isolate = resolver_->GetIsolate();
    resolver_->Resolve(isolate->GetCurrentContext(), v8::Number::New(isolate, static_cast<double>(reinterpret_cast<intptr_t>(handle_)))).Check();
  }
  void OnError(const std::string& e) override {
    v8::Isolate* isolate = resolver_->GetIsolate();
    resolver_->Reject(isolate->GetCurrentContext(), v8::String::NewFromUtf8(isolate, e.c_str()).ToLocalChecked()).Check();
  }

 private:
  v8::Persistent<v8::Promise::Resolver> resolver_;
  HANDLE handle_;
};

void Accept(const v8::FunctionCallbackInfo<v8::Value>& args) {
  v8::Isolate* isolate = args.GetIsolate();
  v8::Local<v8::Context> ctx = isolate->GetCurrentContext();
  if (args.Length() < 1 || !args[0]->IsNumber()) {
    isolate->ThrowException(v8::Exception::TypeError(v8::String::NewFromUtf8Literal(isolate, "handle required")));
    return;
  }
  HANDLE h = reinterpret_cast<HANDLE>(static_cast<intptr_t>(args[0].As<v8::Number>()->Int32Value(ctx).FromMaybe(0)));
  v8::Local<v8::Promise::Resolver> resolver = v8::Promise::Resolver::New(ctx).ToLocalChecked();
  (new AcceptWorker(resolver, h))->Queue();
  args.GetReturnValue().Set(resolver->GetPromise());
}

// 0 means "could not tell"; every caller must refuse on that.
void ClientPid(const v8::FunctionCallbackInfo<v8::Value>& args) {
  v8::Isolate* isolate = args.GetIsolate();
  v8::Local<v8::Context> ctx = isolate->GetCurrentContext();
  if (args.Length() < 1 || !args[0]->IsNumber()) {
    isolate->ThrowException(v8::Exception::TypeError(v8::String::NewFromUtf8Literal(isolate, "handle required")));
    return;
  }
  HANDLE h = reinterpret_cast<HANDLE>(static_cast<intptr_t>(args[0].As<v8::Number>()->Int32Value(ctx).FromMaybe(0)));
  ULONG pid = 0;
  if (h == INVALID_HANDLE_VALUE || h == nullptr || !GetNamedPipeClientProcessId(h, &pid)) {
    args.GetReturnValue().Set(0);
    return;
  }
  args.GetReturnValue().Set(static_cast<double>(pid));
}

void ImagePath(const v8::FunctionCallbackInfo<v8::Value>& args) {
  v8::Isolate* isolate = args.GetIsolate();
  v8::Local<v8::Context> ctx = isolate->GetCurrentContext();
  if (args.Length() < 1 || !args[0]->IsNumber()) {
    isolate->ThrowException(v8::Exception::TypeError(v8::String::NewFromUtf8Literal(isolate, "pid required")));
    return;
  }
  const DWORD pid = static_cast<DWORD>(args[0].As<v8::Number>()->Uint32Value(ctx).FromMaybe(0));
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
  std::string utf8;
  if (!out.empty()) {
    int len = WideCharToMultiByte(CP_UTF8, 0, out.c_str(), static_cast<int>(out.size()), nullptr, 0, nullptr, nullptr);
    if (len > 0) { utf8.resize(len); WideCharToMultiByte(CP_UTF8, 0, out.c_str(), static_cast<int>(out.size()), &utf8[0], len, nullptr, nullptr); }
  }
  args.GetReturnValue().Set(v8::String::NewFromUtf8(isolate, utf8.c_str()).ToLocalChecked());
}

void Init(v8::Local<v8::Object> exports) {
  NODE_SET_METHOD(exports, "createPipe", CreatePipe);
  NODE_SET_METHOD(exports, "accept", Accept);
  NODE_SET_METHOD(exports, "clientPid", ClientPid);
  NODE_SET_METHOD(exports, "imagePath", ImagePath);
}

}  // namespace

NODE_MODULE(NODE_GYP_MODULE_NAME, Init)
