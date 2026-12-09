// Windows-only helpers for REDLINE's privileged helper.
//
// The job Node cannot do for itself: own the named pipe, so the peer can be identified from the handle itself
// (GetNamedPipeClientProcessId). A client supplied process id is worth nothing; this is the difference between a
// check and a formality.
//
// The addon owns the whole pipe and hands JavaScript bytes, not a socket. Two measurements led here:
//   1. net.Socket({ fd: rawHandle }) fails at once - "Unsupported fd type: UNKNOWN" (run 47608854380), because a
//      Node fd on Windows is a C runtime descriptor and uv_guess_handle cannot classify a raw handle.
//   2. Converting with _open_osfhandle returns a descriptor, and Node still answers UNKNOWN (run 47609041560).
// So the pipe stays here: blocking ConnectNamedPipe/ReadFile/WriteFile run on libuv's thread pool and JavaScript
// gets promises. The protocol itself stays in JavaScript.
#include <node.h>
#include <node_buffer.h>
#include <uv.h>
#include <windows.h>
#include <aclapi.h>
#include <io.h>
#include <fcntl.h>
#include <string>
#include <vector>

namespace {

inline double HandleToNumber(HANDLE h) { return static_cast<double>(reinterpret_cast<intptr_t>(h)); }
inline HANDLE NumberToHandle(double n) { return reinterpret_cast<HANDLE>(static_cast<intptr_t>(n)); }

// The pipe is for the installing user only. The caller check on top of this is the real gate; this is the wall
// behind it, so another local account cannot even open the pipe to try.
struct PipeSecurity {
  SECURITY_ATTRIBUTES sa = {};
  PSECURITY_DESCRIPTOR sd = nullptr;
  PACL acl = nullptr;
  std::vector<BYTE> tokenUser;

  PipeSecurity() = default;
  PipeSecurity(const PipeSecurity&) = delete;
  PipeSecurity& operator=(const PipeSecurity&) = delete;
  // CreateNamedPipeW copies the descriptor, so both allocations are ours to release as soon as the pipe exists. They were
  // never freed: every connection the helper served leaked the ACL and the descriptor for as long as the helper ran.
  ~PipeSecurity() {
    if (sd) LocalFree(sd);
    if (acl) LocalFree(acl);
  }

  bool Build() {
    HANDLE token = nullptr;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return false;
    DWORD len = 0;
    GetTokenInformation(token, TokenUser, nullptr, 0, &len);
    tokenUser.resize(len);
    bool ok = GetTokenInformation(token, TokenUser, tokenUser.data(), len, &len) != 0;
    CloseHandle(token);
    if (!ok) return false;

    EXPLICIT_ACCESSW ea = {};
    ea.grfAccessPermissions = GENERIC_ALL;
    ea.grfAccessMode = SET_ACCESS;
    ea.grfInheritance = NO_INHERITANCE;
    ea.Trustee.TrusteeForm = TRUSTEE_IS_SID;
    ea.Trustee.TrusteeType = TRUSTEE_IS_USER;
    ea.Trustee.ptstrName = reinterpret_cast<LPWSTR>(reinterpret_cast<TOKEN_USER*>(tokenUser.data())->User.Sid);
    if (SetEntriesInAclW(1, &ea, nullptr, &acl) != ERROR_SUCCESS) return false;

    sd = static_cast<PSECURITY_DESCRIPTOR>(LocalAlloc(LPTR, SECURITY_DESCRIPTOR_MIN_LENGTH));
    if (!sd) return false;
    if (!InitializeSecurityDescriptor(sd, SECURITY_DESCRIPTOR_REVISION)) return false;
    if (!SetSecurityDescriptorDacl(sd, TRUE, acl, FALSE)) return false;
    sa.nLength = sizeof(sa);
    sa.lpSecurityDescriptor = sd;
    sa.bInheritHandle = FALSE;
    return true;
  }
};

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
  // Deliberately not FILE_FLAG_OVERLAPPED: every call blocks on a pool thread, so overlapped I/O would only add
  // state to get wrong. One client at a time, one request at a time.
  PipeSecurity security;
  if (!security.Build()) {
    isolate->ThrowException(v8::Exception::Error(v8::String::NewFromUtf8Literal(isolate, "could not build the pipe ACL")));
    return;
  }
  HANDLE h = CreateNamedPipeW(wname.c_str(),
                              PIPE_ACCESS_DUPLEX,
                              PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
                              1, 65536, 65536, 0, &security.sa);
  args.GetReturnValue().Set(h == INVALID_HANDLE_VALUE ? 0 : HandleToNumber(h));
}

struct Work {
  uv_work_t work;
  HANDLE handle = nullptr;
  v8::Isolate* isolate = nullptr;
  v8::Persistent<v8::Promise::Resolver> resolver;
  std::string in;
  std::string out;
  std::string error;
  bool ok = false;
  bool eof = false;
  double value = 0;
};

void Settle(Work* r, bool resolved, double number, const std::string& bytes) {
  v8::Isolate* isolate = r->isolate;
  v8::HandleScope scope(isolate);
  v8::Local<v8::Context> ctx = isolate->GetCurrentContext();
  v8::Local<v8::Promise::Resolver> resolver = r->resolver.Get(isolate);
  if (resolved) {
    if (r->eof) resolver->Resolve(ctx, v8::Null(isolate)).Check();
    else if (bytes.empty() && number >= 0) resolver->Resolve(ctx, v8::Number::New(isolate, number)).Check();
    else resolver->Resolve(ctx, node::Buffer::Copy(isolate, bytes.data(), bytes.size()).ToLocalChecked()).Check();
  } else {
    resolver->Reject(ctx, v8::String::NewFromUtf8(isolate, r->error.empty() ? "pipe operation failed" : r->error.c_str()).ToLocalChecked()).Check();
  }
  r->resolver.Reset();
  delete r;
}

void QueueWork(const v8::FunctionCallbackInfo<v8::Value>& args, uv_work_cb onPool, uv_after_work_cb after) {
  v8::Isolate* isolate = args.GetIsolate();
  v8::Local<v8::Context> ctx = isolate->GetCurrentContext();
  Work* r = new Work();
  r->handle = NumberToHandle(args[0].As<v8::Number>()->NumberValue(ctx).FromMaybe(0));
  r->isolate = isolate;
  v8::Local<v8::Promise::Resolver> resolver = v8::Promise::Resolver::New(ctx).ToLocalChecked();
  // Store the resolver before anything can settle it: Settle() reads it back, and on the invalid-handle path it used to
  // be read while still empty, which crashed the helper instead of rejecting the call.
  r->resolver.Reset(isolate, resolver);
  if (r->handle == nullptr || r->handle == INVALID_HANDLE_VALUE) {
    r->error = "invalid handle";
    Settle(r, false, 0, "");
    args.GetReturnValue().Set(resolver->GetPromise());
    return;
  }
  r->work.data = r;
  if (uv_queue_work(node::GetCurrentEventLoop(isolate), &r->work, onPool, after) != 0) {
    r->error = "could not queue work";
    Settle(r, false, 0, "");
  }
  args.GetReturnValue().Set(resolver->GetPromise());
}

void AcceptOnPool(uv_work_t* work) {
  Work* r = static_cast<Work*>(work->data);
  if (ConnectNamedPipe(r->handle, nullptr)) { r->ok = true; return; }
  DWORD err = GetLastError();
  // A client that connected between CreateNamedPipe and here is already on the pipe; that is success.
  r->ok = (err == ERROR_PIPE_CONNECTED);
  if (!r->ok) r->error = "ConnectNamedPipe failed: " + std::to_string(static_cast<unsigned long>(err));
}

void AcceptAfter(uv_work_t* work, int status) {
  Work* r = static_cast<Work*>(work->data);
  if (r->ok && status == 0) Settle(r, true, HandleToNumber(r->handle), "");
  else { if (r->error.empty()) r->error = "accept cancelled"; Settle(r, false, 0, ""); }
}

void ReadOnPool(uv_work_t* work) {
  Work* r = static_cast<Work*>(work->data);
  char buf[16384];
  DWORD got = 0;
  if (ReadFile(r->handle, buf, sizeof(buf), &got, nullptr)) {
    r->out.assign(buf, got);
    r->ok = true;
    r->eof = (got == 0);
    return;
  }
  DWORD err = GetLastError();
  // A closed peer is an ordinary end of input, not a failure.
  if (err == ERROR_BROKEN_PIPE || err == ERROR_PIPE_NOT_CONNECTED) { r->ok = true; r->eof = true; return; }
  r->error = "ReadFile failed: " + std::to_string(static_cast<unsigned long>(err));
}

void ReadAfter(uv_work_t* work, int status) {
  Work* r = static_cast<Work*>(work->data);
  if (r->ok && status == 0) Settle(r, true, -1, r->out);
  else { if (r->error.empty()) r->error = "read cancelled"; Settle(r, false, 0, ""); }
}

void WriteOnPool(uv_work_t* work) {
  Work* r = static_cast<Work*>(work->data);
  DWORD written = 0;
  if (WriteFile(r->handle, r->in.data(), static_cast<DWORD>(r->in.size()), &written, nullptr)) {
    r->ok = true;
    r->value = static_cast<double>(written);
    return;
  }
  r->error = "WriteFile failed: " + std::to_string(static_cast<unsigned long>(GetLastError()));
}

void WriteAfter(uv_work_t* work, int status) {
  Work* r = static_cast<Work*>(work->data);
  if (r->ok && status == 0) Settle(r, true, r->value, "");
  else { if (r->error.empty()) r->error = "write cancelled"; Settle(r, false, 0, ""); }
}

// A refusal is only useful if the caller can read it: closing a pipe with the answer still buffered loses it.
void FlushOnPool(uv_work_t* work) {
  Work* r = static_cast<Work*>(work->data);
  if (FlushFileBuffers(r->handle)) { r->ok = true; r->value = 1; return; }
  r->error = "FlushFileBuffers failed: " + std::to_string(static_cast<unsigned long>(GetLastError()));
}

void FlushAfter(uv_work_t* work, int status) {
  Work* r = static_cast<Work*>(work->data);
  if (r->ok && status == 0) Settle(r, true, 1, "");
  else { if (r->error.empty()) r->error = "flush cancelled"; Settle(r, false, 0, ""); }
}

void Accept(const v8::FunctionCallbackInfo<v8::Value>& args) { QueueWork(args, AcceptOnPool, AcceptAfter); }
void Flush(const v8::FunctionCallbackInfo<v8::Value>& args) { QueueWork(args, FlushOnPool, FlushAfter); }
void Read(const v8::FunctionCallbackInfo<v8::Value>& args) { QueueWork(args, ReadOnPool, ReadAfter); }

void Write(const v8::FunctionCallbackInfo<v8::Value>& args) {
  v8::Isolate* isolate = args.GetIsolate();
  v8::Local<v8::Context> ctx = isolate->GetCurrentContext();
  if (args.Length() < 2 || !node::Buffer::HasInstance(args[1])) {
    isolate->ThrowException(v8::Exception::TypeError(v8::String::NewFromUtf8Literal(isolate, "handle and buffer required")));
    return;
  }
  Work* r = new Work();
  r->handle = NumberToHandle(args[0].As<v8::Number>()->NumberValue(ctx).FromMaybe(0));
  r->isolate = isolate;
  r->in.assign(node::Buffer::Data(args[1]), node::Buffer::Length(args[1]));
  v8::Local<v8::Promise::Resolver> resolver = v8::Promise::Resolver::New(ctx).ToLocalChecked();
  r->resolver.Reset(isolate, resolver);  // before Settle(), which reads it back (see QueueWork)
  if (r->handle == nullptr || r->handle == INVALID_HANDLE_VALUE) {
    r->error = "invalid handle";
    Settle(r, false, 0, "");
    args.GetReturnValue().Set(resolver->GetPromise());
    return;
  }
  r->work.data = r;
  if (uv_queue_work(node::GetCurrentEventLoop(isolate), &r->work, WriteOnPool, WriteAfter) != 0) {
    r->error = "could not queue work";
    Settle(r, false, 0, "");
  }
  args.GetReturnValue().Set(resolver->GetPromise());
}

void Close(const v8::FunctionCallbackInfo<v8::Value>& args) {
  v8::Isolate* isolate = args.GetIsolate();
  v8::Local<v8::Context> ctx = isolate->GetCurrentContext();
  if (args.Length() < 1 || !args[0]->IsNumber()) { args.GetReturnValue().Set(false); return; }
  HANDLE h = NumberToHandle(args[0].As<v8::Number>()->NumberValue(ctx).FromMaybe(0));
  bool closed = (h != nullptr && h != INVALID_HANDLE_VALUE && CloseHandle(h));
  args.GetReturnValue().Set(closed);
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

// One line for the record: what Windows itself says this handle is.
void Diagnose(const v8::FunctionCallbackInfo<v8::Value>& args) {
  v8::Isolate* isolate = args.GetIsolate();
  v8::Local<v8::Context> ctx = isolate->GetCurrentContext();
  if (args.Length() < 1 || !args[0]->IsNumber()) {
    args.GetReturnValue().Set(v8::String::NewFromUtf8Literal(isolate, "no-handle"));
    return;
  }
  HANDLE h = NumberToHandle(args[0].As<v8::Number>()->NumberValue(ctx).FromMaybe(0));
  DWORD type = GetFileType(h);
  DWORD err = GetLastError();
  // The CRT-descriptor experiment (_open_osfhandle) that settled why a raw handle cannot become a Node socket is not repeated
  // here: it took ownership of the handle into a descriptor nobody closed, one leaked descriptor per refused caller.
  std::string s = "handle=" + std::to_string(static_cast<long long>(reinterpret_cast<intptr_t>(h))) +
                  " fileType=" + std::to_string(static_cast<unsigned long>(type)) +
                  " lastError=" + std::to_string(static_cast<unsigned long>(err));
  args.GetReturnValue().Set(v8::String::NewFromUtf8(isolate, s.c_str()).ToLocalChecked());
}

void Init(v8::Local<v8::Object> exports) {
  NODE_SET_METHOD(exports, "createPipe", CreatePipe);
  NODE_SET_METHOD(exports, "accept", Accept);
  NODE_SET_METHOD(exports, "read", Read);
  NODE_SET_METHOD(exports, "write", Write);
  NODE_SET_METHOD(exports, "flush", Flush);
  NODE_SET_METHOD(exports, "close", Close);
  NODE_SET_METHOD(exports, "clientPid", ClientPid);
  NODE_SET_METHOD(exports, "imagePath", ImagePath);
  NODE_SET_METHOD(exports, "diagnose", Diagnose);
}

}  // namespace

NODE_MODULE(NODE_GYP_MODULE_NAME, Init)
