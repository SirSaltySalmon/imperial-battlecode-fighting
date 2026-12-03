// The Python runtime of a Duel bot: pocketpy, the `ibc` module, and the turn loop.
//
// Built once per ibc version by `cargo xtask python-runtime` into `sdk/python/prebuilt/runtime.wasm`, with
// the vendored pocketpy and `ibc.py` next to this file (the Python half of the `ibc` module) compiled in.
// `ibc` embeds that module and builds a bot from it without a compiler (apps/cli/src/build/python.rs):
//
// 1. It writes the bot's files into `ibc_py_bundle`, a zero-filled buffer whose address the module exports.
// 2. It runs `ibc_py_init` in wasmtime: start the interpreter, load `ibc`, compile every bot file into a code
//    object and import the standard modules the bot names. No host call happens here: nothing of the match
//    exists yet, and the result must be the same on every machine.
// 3. It snapshots the instance (Wizer): the module it writes starts with that memory, so a match pays no
//    fuel for any of it. `_start` then only runs the bot's own top-level code and the turn loop.
//
// Bots see only the `ibc` module and call nothing here, so another interpreter can replace this file without
// changing a bot.
//
// The loop: import `main`, then every turn call `main.turn(ibc.state())`, `act` what it returns and end
// the turn. A Python error never stops the robot: it is logged with its traceback and the robot idles.

// The whole interpreter in this translation unit, so the import hook below can create a module and run a
// code object in it the way pocketpy's own import does (`pk_newmodule`, `pk_exec`).
#include "pocketpy.c"

#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

// The Python half of the `ibc` module, NUL-terminated.
static const char ibc_py_prelude[] = {
#embed "ibc.py"
    , 0};

// The bot, as `ibc build` writes it before calling `ibc_py_init`: `path\0source\0` for each `.py` under
// the bot's `src/` (path relative to it, `/`-separated), then an empty path; then `name\0` for each standard
// module to import ahead, then an empty name. Both symbols are exported (`--export` at link time): `ibc
// build` reads the buffer's address from the first and its size from the value the second points to. Not
// `static` or `const`, so the compiler cannot assume the zeros. Emptied again once read, so the built module
// does not carry the sources twice (the code objects keep them, for tracebacks).
#ifndef IBC_PY_BUNDLE_BYTES
#error "IBC_PY_BUNDLE_BYTES is set by cargo xtask python-runtime"
#endif
char ibc_py_bundle[IBC_PY_BUNDLE_BYTES];
const uint32_t ibc_py_bundle_capacity = IBC_PY_BUNDLE_BYTES;

// Set at the end of `ibc_py_init`; the snapshot carries it, so `_start` knows the work is done.
static bool ibc_ready;

// The module `ibc_py_init` keeps the bot's compiled files in: `codes[module path] = (code, is_package)`.
#define BOT_MODULE "_ibc_bot"

// ---- host calls (game/abi/src/lib.rs) ----

#define IBC_IMPORT(name) __attribute__((import_module("ibc"), import_name(#name)))
IBC_IMPORT(end_turn) void ibc_sys_end_turn(void);
IBC_IMPORT(fuel_remaining) int64_t ibc_sys_fuel_remaining(void);
IBC_IMPORT(state) int32_t ibc_sys_state(void* out, uint32_t cap);
IBC_IMPORT(history) int32_t ibc_sys_history(int32_t turn, void* out, uint32_t cap);
IBC_IMPORT(rules) int32_t ibc_sys_rules(void* out, uint32_t cap);
IBC_IMPORT(act) int32_t ibc_sys_act(int32_t action);
IBC_IMPORT(log) int32_t ibc_sys_log(const char* ptr, uint32_t len);
__attribute__((import_module("wasi_snapshot_preview1"), import_name("random_get")))
int32_t ibc_sys_random_get(void* buf, uint32_t len);

// Record sizes in i32 words: State, TurnRecord, Rules.
enum { STATE_WORDS = 14, RECORD_WORDS = 9, RULES_WORDS = 9 + 8 + 8 + 1 + 8 };
enum { A_IDLE = 0, ACTION_COUNT = 8 };
// What `play_turn` returns when `turn` returned None: act nothing more, so an `ibc.act` it made stands.
enum { NO_ACTION = -1 };

static void log_text(const char* text) { ibc_sys_log(text, (uint32_t)strlen(text)); }

// The turn being played, as the host counts it (not the loop's count: a turn can run out of fuel).
static int32_t current_turn(void) {
    int32_t w[STATE_WORDS] = {0};
    ibc_sys_state(w, sizeof w);
    return w[0];
}

// ---- the native half of module `ibc` ----

// A tuple of `n` ints, or None if the host call failed (a turn not yet played).
static bool words_tuple(int32_t result, const int32_t* words, int n) {
    if(result < 0) {
        py_newnone(py_retval());
        return true;
    }
    py_Ref tuple = py_pushtmp();
    py_newtuple(tuple, n);
    py_Ref item = py_pushtmp();
    for(int i = 0; i < n; i++) {
        py_newint(item, words[i]);
        py_tuple_setitem(tuple, i, item);
    }
    py_assign(py_retval(), tuple);
    py_shrink(2);
    return true;
}

static bool ibc_raw_state(int argc, py_Ref argv) {
    PY_CHECK_ARGC(0);
    int32_t w[STATE_WORDS] = {0};
    return words_tuple(ibc_sys_state(w, sizeof w), w, STATE_WORDS);
}

static bool ibc_raw_rules(int argc, py_Ref argv) {
    PY_CHECK_ARGC(0);
    int32_t w[RULES_WORDS] = {0};
    return words_tuple(ibc_sys_rules(w, sizeof w), w, RULES_WORDS);
}

static bool ibc_raw_history(int argc, py_Ref argv) {
    PY_CHECK_ARGC(1);
    PY_CHECK_ARG_TYPE(0, tp_int);
    py_i64 turn = py_toint(py_arg(0));
    int32_t w[RECORD_WORDS] = {0};
    int32_t result = (turn < 0 || turn > INT32_MAX) ? -1 : ibc_sys_history((int32_t)turn, w, sizeof w);
    return words_tuple(result, w, RECORD_WORDS);
}

static bool ibc_act(int argc, py_Ref argv) {
    PY_CHECK_ARGC(1);
    PY_CHECK_ARG_TYPE(0, tp_int);
    py_i64 action = py_toint(py_arg(0));
    if(action < 0 || action >= ACTION_COUNT) {
        return ValueError("ibc.act: %d is not an action (use ibc.ATTACK, ibc.BLOCK, ...)", (int)action);
    }
    py_newint(py_retval(), ibc_sys_act((int32_t)action));
    return true;
}

static uint32_t next_random(void) {
    uint64_t v = 0;
    ibc_sys_random_get(&v, sizeof v);
    return (uint32_t)(v >> 32);
}

static bool ibc_random(int argc, py_Ref argv) {
    PY_CHECK_ARGC(0);
    py_newint(py_retval(), next_random());
    return true;
}

static bool ibc_random_below(int argc, py_Ref argv) {
    PY_CHECK_ARGC(1);
    PY_CHECK_ARG_TYPE(0, tp_int);
    py_i64 n = py_toint(py_arg(0));
    if(n < 0 || n > UINT32_MAX) return ValueError("ibc.random_below: n must be in 0 .. 2**32 - 1");
    py_newint(py_retval(), (py_i64)(((uint64_t)next_random() * (uint64_t)n) >> 32));
    return true;
}

static bool ibc_log(int argc, py_Ref argv) {
    PY_CHECK_ARGC(1);
    if(!py_str(py_arg(0))) return false;
    int size = 0;
    const char* text = py_tostrn(py_retval(), &size);
    ibc_sys_log(text, (uint32_t)size);
    py_newnone(py_retval());
    return true;
}

static bool ibc_fuel_remaining(int argc, py_Ref argv) {
    PY_CHECK_ARGC(0);
    py_newint(py_retval(), ibc_sys_fuel_remaining());
    return true;
}

// ---- interpreter callbacks ----

// A bot module's compiled code, `(code, is_package)`, or NULL if `path` ("tactics.plan") is not one.
static py_Ref bot_code(const char* path) {
    py_GlobalRef mod = py_getmodule(BOT_MODULE);
    if(mod == NULL) return NULL;
    py_ItemRef codes = py_getdict(mod, py_name("codes"));
    if(codes == NULL || py_dict_getitem_by_str(codes, path) != 1) return NULL;
    return py_retval();
}

static void log_exception(const char* what, py_StackRef p0);

// pocketpy's import asks this first: a bot module is made from its compiled code, as pocketpy's own import
// makes one from source. An error in its top-level code cannot be raised from here, so it is logged, with
// its traceback, and the import then fails with ImportError ("No module named ..."), which the importer
// sees as usual.
static py_GlobalRef import_bot_module(const char* path) {
    py_Ref entry = bot_code(path);
    if(entry == NULL) return NULL;
    py_StackRef unwind = py_peek(0);
    py_Ref code = py_pushtmp();
    py_assign(code, py_tuple_getitem(entry, 0));
    bool is_package = py_tobool(py_tuple_getitem(entry, 1));
    py_GlobalRef mod = pk_newmodule(path, is_package);
    bool ok = pk_exec(py_touserdata(code), mod);
    py_shrink(1);
    if(ok) return mod;
    char what[PK_MAX_MODULE_PATH_LEN + 96];
    snprintf(what, sizeof what, "importing module `%s` raised an error:", path);
    log_exception(what, unwind);
    return NULL;
}

// Sources are never read at match time: every bot file was compiled by `ibc_py_init`.
static char* no_file(const char* path, int* size) {
    (void)path;
    (void)size;
    return NULL;
}

// `print` goes to stdout, which is the robot's log; written at once, never buffered.
static void print_text(const char* text) {
    size_t n = strlen(text);
    while(n > 0) {
        ssize_t w = write(1, text, n);
        if(w <= 0) return;
        text += w;
        n -= (size_t)w;
    }
}

static void flush_nothing(void) {}

// Log the pending Python exception as `what` and its traceback, clear it and unwind the stack to `p0`.
static void log_exception(const char* what, py_StackRef p0) {
    char* tb = py_formatexc();
    const char* body = tb ? tb : "(no traceback)";
    size_t n = strlen(what) + strlen(body) + 2;
    char* text = malloc(n);
    snprintf(text, n, "%s\n%s", what, body);
    log_text(text);
    free(text);
    free(tb);
    py_clearexc(p0);
}

// ---- start-up, done by `ibc build` ----

// Fail the build: `text` goes to stderr, which `ibc build` shows, and the module traps.
static _Noreturn void build_error(const char* what) {
    char* tb = py_formatexc();
    const char* body = tb ? tb : "";
    size_t n = strlen(what) + strlen(body) + 2;
    char* text = malloc(n);
    snprintf(text, n, "%s\n%s", what, body);
    write(2, text, strlen(text));
    __builtin_trap();
}

static void setup_module(void) {
    py_GlobalRef mod = py_newmodule("ibc");
    py_bindfunc(mod, "_raw_state", ibc_raw_state);
    py_bindfunc(mod, "_raw_rules", ibc_raw_rules);
    py_bindfunc(mod, "_raw_history", ibc_raw_history);
    py_bindfunc(mod, "act", ibc_act);
    py_bindfunc(mod, "random", ibc_random);
    py_bindfunc(mod, "random_below", ibc_random_below);
    py_bindfunc(mod, "log", ibc_log);
    py_bindfunc(mod, "fuel_remaining", ibc_fuel_remaining);
    if(!py_exec(ibc_py_prelude, "ibc.py", EXEC_MODE, mod)) {
        build_error("internal error: the ibc module failed to load (a bug in the Python SDK):");
    }
}

// The module path of a bot file and whether it is a package: `a/b.py` is `a.b`, `a/__init__.py` is `a`.
static bool module_path(const char* file, char* out, size_t cap, bool* is_package) {
    size_t n = strlen(file);
    if(n < 3 || strcmp(file + n - 3, ".py") != 0 || n - 3 >= cap) return false;
    memcpy(out, file, n - 3);
    out[n - 3] = 0;
    *is_package = false;
    size_t m = strlen(out);
    if(m >= 9 && strcmp(out + m - 9, "/__init__") == 0) {
        out[m - 9] = 0;
        *is_package = true;
    }
    for(char* c = out; *c; c++) {
        if(*c == '/') *c = '.';
    }
    return out[0] != 0;
}

// The NUL-terminated string of the bundle at `*at`, stepping over it; NULL if it runs past the buffer.
static const char* next_string(const char** at) {
    const char* end = ibc_py_bundle + sizeof ibc_py_bundle;
    if(*at >= end) return NULL;
    const char* s = *at;
    const char* nul = memchr(s, 0, (size_t)(end - s));
    if(nul == NULL) return NULL;
    *at = nul + 1;
    return s;
}

// Compile every file of the bundle into `_ibc_bot.codes` and return where the bundle's module names start.
// A file that does not compile fails the build.
static const char* compile_bot(void) {
    py_GlobalRef mod = py_newmodule(BOT_MODULE);
    py_newdict(py_emplacedict(mod, py_name("codes")));
    const char* at = ibc_py_bundle;
    const char* file;
    while((file = next_string(&at)) != NULL && file[0] != 0) {
        const char* source = next_string(&at);
        if(source == NULL) break;
        if(!py_compile(source, file, EXEC_MODE, false)) {
            char what[PK_MAX_MODULE_PATH_LEN + 64];
            snprintf(what, sizeof what, "src/%s does not compile:", file);
            build_error(what);
        }
        py_Ref entry = py_pushtmp();
        py_newtuple(entry, 2);
        py_tuple_setitem(entry, 0, py_retval());
        char path[PK_MAX_MODULE_PATH_LEN + 1];
        bool is_package;
        if(module_path(file, path, sizeof path, &is_package)) {
            py_newbool(py_tuple_getitem(entry, 1), is_package);
            py_dict_setitem_by_str(py_getdict(mod, py_name("codes")), path, entry);
        }
        py_pop();
    }
    return at;
}

// Import the standard modules the bot names, so that their Python code is compiled now too. One that does
// not import is left for the bot to find out about, as before.
static void import_ahead(const char* at) {
    const char* name;
    while((name = next_string(&at)) != NULL && name[0] != 0) {
        py_StackRef unwind = py_peek(0);
        if(py_import(name) != 1) py_clearexc(unwind);
    }
}

// Everything the match does not need to do: run by `ibc build` and kept in the module's snapshot.
__attribute__((export_name("ibc_py_init"))) void ibc_py_init(void) {
    py_initialize();
    py_Callbacks* callbacks = py_callbacks();
    callbacks->importfile = no_file;
    callbacks->lazyimport = import_bot_module;
    callbacks->print = print_text;
    callbacks->flush = flush_nothing;
    setup_module();
    import_ahead(compile_bot());
    memset(ibc_py_bundle, 0, sizeof ibc_py_bundle);
    ibc_ready = true;
}

// ---- the match ----

// Every remaining turn idles: the bot cannot run.
static _Noreturn void idle_forever(void) {
    for(;;) {
        ibc_sys_act(A_IDLE);
        ibc_sys_end_turn();
    }
}

// The bot's `turn` function, or NULL after logging why there is none.
static py_ItemRef load_bot(void) {
    py_Ref entry = bot_code("main");
    if(entry == NULL) {
        log_text("your bot failed to start: there is no src/main.py in the build. Your robot idles for "
                 "the whole match.");
        return NULL;
    }
    py_Ref code = py_pushtmp();
    py_assign(code, py_tuple_getitem(entry, 0));
    py_GlobalRef mod = pk_newmodule("main", false);
    bool ok = pk_exec(py_touserdata(code), mod);
    py_pop();
    if(!ok) {
        log_exception("your bot failed to start: src/main.py raised an error, so your robot idles for "
                      "the whole match. Fix the error below and run `ibc build` again.",
                      NULL);
        return NULL;
    }
    py_ItemRef turn = py_getdict(mod, py_name("turn"));
    if(turn == NULL || !py_callable(turn)) {
        log_text("your bot failed to start: src/main.py defines no function `turn(state)`. Your robot "
                 "idles for the whole match.");
        return NULL;
    }
    return turn;
}

// The action `turn` chose this turn, NO_ACTION for None, or idle after logging what went wrong.
static int32_t play_turn(py_Ref state_fn, py_Ref turn_fn) {
    py_StackRef unwind = py_peek(0);
    if(!py_call(state_fn, 0, NULL)) {
        log_exception("internal error: ibc.state() failed (a bug in the Python SDK):", unwind);
        return A_IDLE;
    }
    py_Ref state = py_pushtmp();
    py_assign(state, py_retval());
    bool ok = py_call(turn_fn, 1, state);
    py_pop();
    if(!ok) {
        char what[96];
        snprintf(what, sizeof what, "turn %d: turn(state) raised an error; your robot idles this turn:",
                 (int)current_turn());
        log_exception(what, unwind);
        return A_IDLE;
    }
    py_Ref result = py_retval();
    if(py_isnone(result)) return NO_ACTION;
    if(!py_isint(result) || py_toint(result) < 0 || py_toint(result) >= ACTION_COUNT) {
        char msg[192];
        const char* type = py_tpname(py_typeof(result));
        snprintf(msg, sizeof msg,
                 "turn %d: turn(state) returned a %s, not an action (ibc.ATTACK, ibc.BLOCK, ...); your "
                 "robot idles this turn",
                 (int)current_turn(), type);
        log_text(msg);
        return A_IDLE;
    }
    return (int32_t)py_toint(result);
}

extern void __wasm_call_ctors(void);

// What the runner calls. A module `ibc build` made has run `ibc_py_init` already; the bare runtime has not.
__attribute__((export_name("_start"))) void ibc_start(void) {
    if(!ibc_ready) {
        __wasm_call_ctors();
        ibc_py_init();
    }
    py_ItemRef turn = load_bot();
    py_ItemRef state = py_getdict(py_getmodule("ibc"), py_name("state"));
    if(turn == NULL || state == NULL) idle_forever();
    // Held in stack slots below everything a turn pushes: a module's dict may move its items.
    py_Ref turn_fn = py_pushtmp();
    py_assign(turn_fn, turn);
    py_Ref state_fn = py_pushtmp();
    py_assign(state_fn, state);
    for(;;) {
        int32_t action = play_turn(state_fn, turn_fn);
        if(action != NO_ACTION) ibc_sys_act(action);
        ibc_sys_end_turn();
    }
}
