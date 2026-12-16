// Embedded Node.js host for the re2 addon (lib/*.cc).
//
// The addon's entry points are JavaScript API calls, so the harness embeds Node (Debian's
// libnode, the same Node the addon is compiled against) and registers the addon objects that are
// linked into this executable as the linked binding "re2". `require('./build/Release/re2.node')`
// inside upstream's re2.js is redirected to that binding, so the fuzzed code is upstream's own
// re2.js + lib/*.cc, instrumented in this binary.
//
// Two modes, chosen at compile time:
//   FUZZ_JS defined  -> libFuzzer target. FUZZ_JS is a generated header holding the JS source of
//                       one harness (mayhem/harnesses/fuzz_*.js); it must evaluate to a function
//                       taking a Buffer. LLVMFuzzerTestOneInput calls it once per input.
//   otherwise        -> a script runner: `re2-node <script.js>` runs a CommonJS script (and
//                       `re2-node -e <code>` evaluates code) with `require('re2')` resolving to
//                       this build (used by mayhem/test.sh to run upstream's tests).
#include <node.h>
#include <node_buffer.h>
#include <uv.h>

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>
#include <vector>

extern "C" NODE_MODULE_EXPORT void NODE_MODULE_INITIALIZER(v8::Local<v8::Object> exports,
                                                           v8::Local<v8::Value> module,
                                                           v8::Local<v8::Context> context);

#ifndef RE2_ROOT
#define RE2_ROOT "/mayhem"
#endif

namespace {

// Bootstrap run by LoadEnvironment. `require` there only loads builtins, so build a real one.
const char kPrelude[] =
    "const Module = require('module');\n"
    "const root = " "'" RE2_ROOT "'" ";\n"
    "const origNode = Module._extensions['.node'];\n"
    "Module._extensions['.node'] = function (module, filename) {\n"
    "  if (filename.endsWith('/re2.node')) { module.exports = process._linkedBinding('re2'); return; }\n"
    "  return origNode.call(this, module, filename);\n"
    "};\n"
    "const origResolve = Module._resolveFilename;\n"
    "Module._resolveFilename = function (request, parent, ...rest) {\n"
    "  if (request === 're2') return root + '/re2.js';\n"
    "  if (request.endsWith('build/Release/re2.node')) return root + '/build/Release/re2.node';\n"
    "  return origResolve.call(this, request, parent, ...rest);\n"
    "};\n"
    "const req = Module.createRequire(root + '/re2.js');\n";

struct Host {
  std::unique_ptr<node::InitializationResult> init;
  std::unique_ptr<node::MultiIsolatePlatform> platform;
  std::unique_ptr<node::CommonEnvironmentSetup> setup;
  v8::Global<v8::Function> fn;
};

Host *g_host = nullptr;

void RegisterRe2(v8::Local<v8::Object> exports, v8::Local<v8::Value> module,
                 v8::Local<v8::Context> context, void *) {
  NODE_MODULE_INITIALIZER(exports, module, context);
}

void die(const char *msg) {
  fprintf(stderr, "node_host: %s\n", msg);
  abort();
}

void InitNode(const char *argv0) {
  g_host = new Host();
  std::vector<std::string> args{argv0 ? argv0 : "re2-node"};
  g_host->init = node::InitializeOncePerProcess(
      args, {node::ProcessInitializationFlags::kNoInitializeV8,
             node::ProcessInitializationFlags::kNoInitializeNodeV8Platform,
             node::ProcessInitializationFlags::kNoDefaultSignalHandling,
             node::ProcessInitializationFlags::kNoStdioInitialization});
  for (const std::string &e : g_host->init->errors()) fprintf(stderr, "%s\n", e.c_str());
  if (g_host->init->early_return()) die("node init failed");
  g_host->platform = node::MultiIsolatePlatform::Create(2);
  v8::V8::InitializePlatform(g_host->platform.get());
  v8::V8::Initialize();
  std::vector<std::string> errors;
  g_host->setup = node::CommonEnvironmentSetup::Create(g_host->platform.get(), &errors,
                                                       g_host->init->args(),
                                                       g_host->init->exec_args());
  if (!g_host->setup) {
    for (const std::string &e : errors) fprintf(stderr, "%s\n", e.c_str());
    die("environment setup failed");
  }
  node::AddLinkedBinding(g_host->setup->env(), "re2", RegisterRe2, nullptr);
}

void ReportException(v8::Isolate *isolate, v8::TryCatch &tc) {
  v8::String::Utf8Value s(isolate, tc.Exception());
  fprintf(stderr, "uncaught JS exception: %s\n", *s ? *s : "<?>");
}

}  // namespace

#ifdef FUZZ_JS

static const char kHarness[] =
#include FUZZ_JS
    ;

extern "C" int LLVMFuzzerInitialize(int *argc, char ***argv) {
  InitNode(argc && *argc > 0 ? (*argv)[0] : nullptr);
  v8::Isolate *isolate = g_host->setup->isolate();
  v8::Locker locker(isolate);
  v8::Isolate::Scope isolate_scope(isolate);
  v8::HandleScope handle_scope(isolate);
  v8::Context::Scope context_scope(g_host->setup->context());
  std::string src = std::string(kPrelude) + "const RE2 = req('re2');\n" + kHarness;
  v8::MaybeLocal<v8::Value> ret = node::LoadEnvironment(g_host->setup->env(), src.c_str());
  v8::Local<v8::Value> v;
  if (!ret.ToLocal(&v) || !v->IsFunction()) die("harness script did not return a function");
  g_host->fn.Reset(isolate, v.As<v8::Function>());
  return 0;
}

extern "C" int LLVMFuzzerTestOneInput(const uint8_t *data, size_t size) {
  v8::Isolate *isolate = g_host->setup->isolate();
  v8::Locker locker(isolate);
  v8::Isolate::Scope isolate_scope(isolate);
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = g_host->setup->context();
  v8::Context::Scope context_scope(context);
  v8::Local<v8::Object> buf;
  if (!node::Buffer::Copy(isolate, reinterpret_cast<const char *>(data), size).ToLocal(&buf))
    die("Buffer::Copy failed");
  v8::TryCatch tc(isolate);
  v8::Local<v8::Value> argv[] = {buf};
  v8::Local<v8::Function> fn = g_host->fn.Get(isolate);
  if (fn->Call(context, context->Global(), 1, argv).IsEmpty()) {
    // The harness catches the errors the API documents (SyntaxError/TypeError/RangeError);
    // anything escaping it is a harness/addon contract violation worth reporting.
    ReportException(isolate, tc);
    abort();
  }
  isolate->PerformMicrotaskCheckpoint();
  return 0;
}

#else  // script runner

int main(int argc, char **argv) {
  argv = uv_setup_args(argc, argv);
  if (argc < 2 || (strcmp(argv[1], "-e") == 0 && argc < 3)) {
    fprintf(stderr, "usage: %s <script.js> [args...] | -e <code> [args...]\n", argv[0]);
    return 2;
  }
  InitNode(argv[0]);
  int exit_code = 0;
  {
    v8::Isolate *isolate = g_host->setup->isolate();
    v8::Locker locker(isolate);
    v8::Isolate::Scope isolate_scope(isolate);
    v8::HandleScope handle_scope(isolate);
    v8::Context::Scope context_scope(g_host->setup->context());
    std::string script = argv[1];
    std::string src = std::string(kPrelude) +
                      "const argv = JSON.parse(process.env.RE2_NODE_ARGV || '[]');\n"
                      "delete process.env.RE2_NODE_ARGV;\n"
                      "if (argv[0] === '-e') {\n"
                      // `re2-node -e <code>`, as upstream's tests spawn `process.execPath -e ...`
                      "  process.argv = [process.execPath].concat(argv.slice(2));\n"
                      "  const m = new Module('[eval]', null);\n"
                      "  m.filename = require('path').join(process.cwd(), '[eval]');\n"
                      "  m.paths = Module._nodeModulePaths(process.cwd());\n"
                      "  m._compile(argv[1], m.filename);\n"
                      "} else {\n"
                      "  process.argv = [process.execPath].concat(argv);\n"
                      "  Module.createRequire(process.cwd() + '/')(require('path').resolve(process.argv[1]));\n"
                      "}\n";
    std::string argv_json = "[";
    for (int i = 1; i < argc; i++) {
      argv_json += (i > 1 ? "," : "");
      argv_json += "\"";
      for (const char *p = argv[i]; *p; p++) {
        unsigned char c = static_cast<unsigned char>(*p);
        if (c == '"' || c == '\\') {
          argv_json += '\\';
          argv_json += *p;
        } else if (c < 0x20) {
          char esc[8];
          snprintf(esc, sizeof esc, "\\u%04x", c);
          argv_json += esc;
        } else {
          argv_json += *p;
        }
      }
      argv_json += "\"";
    }
    argv_json += "]";
    setenv("RE2_NODE_ARGV", argv_json.c_str(), 1);
    v8::TryCatch tc(isolate);
    if (node::LoadEnvironment(g_host->setup->env(), src.c_str()).IsEmpty()) {
      if (tc.HasCaught()) ReportException(isolate, tc);
      exit_code = 1;
    } else {
      exit_code = node::SpinEventLoop(g_host->setup->env()).FromMaybe(1);
    }
    node::Stop(g_host->setup->env());
  }
  return exit_code;
}

#endif
