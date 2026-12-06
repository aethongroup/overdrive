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
//
// Waiting for a client is done on libuv's thread pool (uv_queue_work) rather than node::AsyncWorker so the addon
// depends only on stable, documented C APIs.
#include <node.h>
#include <uv.h>
#include <windows.h>
#include <io.h>
#include <fcntl.h>
#include <string>

namespace {

v8::Isolate* g_isolate = nullptr;

// Handles are passed as JS numbers. Windows handle values are small and 4-aligned, so they survive the round
// trip through a double exactly.
inline double HandleToNumber(HANDLE h) { return static_cast<double>(reinterpret_cast<intptr_t>(h)); }
inline HANDLE NumberToHandle(double n) { return reinterpret_cast<HANDLE>(static_cast<intptr_t>(n)); }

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
  args.GetReturnValue().Set(h == INVALID_HANDLE_VALUE ? 0 : HandleToNumber(h));
}

struct AcceptRequest {
  uv_work_t work;
  HANDLE handle = nullptr;
  v8::Isolate* isolate = nullptr;
  v8::Persistent<v8::Promise::Resolver> resolver;
  std::string error;
  bool ok = false;
};

void AcceptOnPool(uv_work_t* work) {
  AcceptRequest* r = static_cast<AcceptRequest*>(work->data);
  if (ConnectNamedPipe(r->handle, nullptr)) {
    r->ok = true;
  } else {
    DWORD err = GetLastError();
    // A client that connected between CreateNamedPipe and here is already on the pipe; that is success.
    r->ok = (err == ERROR_PIPE_CONNECTED);
    if (!r->ok) r->error = "ConnectNamedPipe failed: " + std::to_string(static_cast<unsigned long>(err));
  }
}

void AcceptAfterPool(uv_work_t* work, int status) {
  AcceptRequest* r = static_cast<AcceptRequest*>(work->data);
  v8::Isolate* isolate = r->isolate;
  v8::HandleScope scope(isolate);
  v8::Local<v8::Context> ctx = isolate->GetCurrentContext();
  v8::Local<v8::Promise::Resolver> resolver = r->resolver.Get(isolate);
  if (r->ok && status == 0) {
    resolver->Resolve(ctx, v8::Number::New(isolate, HandleToNumber(r->handle))).Check();
  } else {
    const char* msg = r->error.empty() ? "accept cancelled" : r->error.c_str();
    resolver->Reject(ctx, v8::String::NewFromUtf8(isolate, msg).ToLocalChecked()).Check();
  }
  r->resolver.Reset();
  delete r;
}

void Accept(const v8::FunctionCallbackInfo<v8::Value>& args) {
  v8::Isolate* isolate = args.GetIsolate();
  v8::Local<v8::Context> ctx = isolate->GetCurrentContext();
  if (args.Length() < 1 || !args[0]->IsNumber()) {
    isolate->ThrowException(v8::Exception::TypeError(v8::String::NewFromUtf8Literal(isolate, "handle required")));
    return;
  }
  HANDLE h = NumberToHandle(args[0].As<v8::Number>()->NumberValue(ctx).FromMaybe(0));
  v8::Local<v8::Promise::Resolver> resolver = v8::Promise::Resolver::New(ctx).ToLocalChecked();
  if (h == nullptr || h == INVALID_HANDLE_VALUE) {
    resolver->Reject(ctx, v8::String::NewFromUtf8Literal(isolate, "invalid handle")).Check();
    args.GetReturnValue().Set(resolver->GetPromise());
    return;
  }
  AcceptRequest* r = new AcceptRequest();
  r->handle = h;
  r->isolate = isolate;
  r->resolver.Reset(isolate, resolver);
  r->work.data = r;
  int rc = uv_queue_work(node::GetCurrentEventLoop(isolate), &r->work, AcceptOnPool, AcceptAfterPool);
  if (rc != 0) {
    r->resolver.Reset();
    delete r;
    resolver->Reject(ctx, v8::String::NewFromUtf8Literal(isolate, "could not queue accept")).Check();
  }
  args.GetReturnValue().Set(resolver->GetPromise());
}

// Node's `fd` on Windows is a C runtime descriptor, not a Win32 handle: passing a raw handle to net.Socket makes
// uv_guess_handle answer UNKNOWN ("Unsupported fd type"). This converts, and the runtime descriptor then owns the
// handle - closing it closes the pipe.
// -1 means "could not tell"; a caller must refuse on that rather than fall back to the raw handle.
void ToFd(const v8::FunctionCallbackInfo<v8::Value>& args) {
  v8::Isolate* isolate = args.GetIsolate();
  v8::Local<v8::Context> ctx = isolate->GetCurrentContext();
  if (args.Length() < 1 || !args[0]->IsNumber()) {
    isolate->ThrowException(v8::Exception::TypeError(v8::String::NewFromUtf8Literal(isolate, "handle required")));
    return;
  }
  HANDLE h = NumberToHandle(args[0].As<v8::Number>()->NumberValue(ctx).FromMaybe(0));
  if (h == nullptr || h == INVALID_HANDLE_VALUE) {
    args.GetReturnValue().Set(-1);
    return;
  }
  int fd = _open_osfhandle(reinterpret_cast<intptr_t>(h), _O_RDWR | _O_BINARY);
  args.GetReturnValue().Set(fd);
}

// 0 means "could not tell"; every caller must refuse on that.
void ClientPid(const v8::FunctionCallbackInfo<v8::Value>& args) {
  v8::Isolate* isolate = args.GetIsolate();
  v8::Local<v8::Context> ctx = isolate->GetCurrentContext();
  if (args.Length() < 1 || !args[0]->IsNumber()) {
    isolate->ThrowException(v8::Exception::TypeError(v8::String::NewFromUtf8Literal(isolate, "handle required")));
    return;
  }
  HANDLE h = NumberToHandle(args[0].As<v8::Number>()->NumberValue(ctx).FromMaybe(0));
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
    if (len > 0) {
      utf8.resize(len);
      WideCharToMultiByte(CP_UTF8, 0, out.c_str(), static_cast<int>(out.size()), &utf8[0], len, nullptr, nullptr);
    }
  }
  args.GetReturnValue().Set(v8::String::NewFromUtf8(isolate, utf8.c_str()).ToLocalChecked());
}

void Init(v8::Local<v8::Object> exports) {
  NODE_SET_METHOD(exports, "createPipe", CreatePipe);
  NODE_SET_METHOD(exports, "accept", Accept);
  NODE_SET_METHOD(exports, "toFd", ToFd);
  NODE_SET_METHOD(exports, "clientPid", ClientPid);
  NODE_SET_METHOD(exports, "imagePath", ImagePath);
}

}  // namespace

NODE_MODULE(NODE_GYP_MODULE_NAME, Init)
