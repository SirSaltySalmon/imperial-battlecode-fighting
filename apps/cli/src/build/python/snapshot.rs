//! Pre-initialisation of a Python bot: run the runtime's `ibc_py_init` on the bot's files at build time and
//! write out a module whose memory and globals are the state it leaves, with Wizer (`wasmtime-wizer`, the
//! published pre-initialiser, driven here with this binary's own wasmtime). Starting the interpreter,
//! loading `ibc` and compiling the bot then cost a match nothing: it starts from the snapshot.
//!
//! The snapshot is part of the bot's identity, so it must be the same on every machine: the instance gets no
//! host input at all. Every import traps if called (`ibc_py_init` makes no host call; one would fail the
//! build), except two: `fd_write`, which only collects the text of a build error, and `clock_time_get`,
//! which reads 0 for every clock. wasi-libc's emulated `clock()` notes the time in a constructor, which now
//! runs here: 0 is what the runner's clock reads on tick 0 (the tick number in milliseconds), where that
//! constructor used to run, so `clock()` and `time.process_time()` read the same in a match as before. The engine is configured for
//! determinism as the runner's is (canonical NaNs, deterministic relaxed SIMD, no threads), and memory and
//! fuel are capped, so a source that makes the interpreter grow without end fails the same way everywhere.

use anyhow::{anyhow, bail, Context as _, Result};
use std::future::Future;
use std::pin::pin;
use std::task::{Context, Poll, Waker};
use wasmtime::{
    Caller, Config, Engine, Extern, Instance, Linker, Module, Store, StoreLimits,
    StoreLimitsBuilder, Val,
};
use wasmtime_wizer::{InstanceState, SnapshotVal, ValType, Wizer};

/// The runtime's export that does the work (`sdk/python/runtime/main.c`).
const INIT: &str = "ibc_py_init";
/// The runtime's exports that locate the buffer the bot's files go in: its address, and the address of its
/// size (a `u32`).
const BUNDLE: &str = "ibc_py_bundle";
const BUNDLE_CAPACITY: &str = "ibc_py_bundle_capacity";
/// Instructions `ibc_py_init` may run: about 400 times what a bot of 8,000 lines needs. Only a bound.
const INIT_FUEL: u64 = 4_000_000_000;

/// What the instance can reach while it initialises: the text it writes, and its memory cap.
struct Host {
    output: Vec<u8>,
    limits: StoreLimits,
}

fn wt<T>(r: wasmtime::Result<T>) -> Result<T> {
    r.map_err(|e| anyhow!("{e:#}"))
}

/// Run a future that never waits (Wizer's snapshot over an instance that is already done) to completion.
fn now<F: Future>(future: F) -> F::Output {
    let mut future = pin!(future);
    match future
        .as_mut()
        .poll(&mut Context::from_waker(Waker::noop()))
    {
        Poll::Ready(out) => out,
        Poll::Pending => unreachable!("the snapshot waits for nothing"),
    }
}

fn engine() -> Result<Engine> {
    let mut c = Config::new();
    c.cranelift_nan_canonicalization(true);
    c.relaxed_simd_deterministic(true);
    c.consume_fuel(true);
    wt(Engine::new(&c))
}

/// `fd_write` that keeps the text: `ibc_py_init` writes a build error to stderr before it traps.
fn fd_write(
    mut caller: Caller<'_, Host>,
    _fd: i32,
    iovs: i32,
    count: i32,
    written: i32,
) -> wasmtime::Result<i32> {
    let Some(Extern::Memory(memory)) = caller.get_export("memory") else {
        wasmtime::bail!("the module exports no memory");
    };
    let (data, host) = memory.data_and_store_mut(&mut caller);
    let word = |at: usize| -> wasmtime::Result<usize> {
        let bytes = data
            .get(at..at + 4)
            .ok_or_else(|| wasmtime::format_err!("fd_write outside memory"))?;
        Ok(u32::from_le_bytes(bytes.try_into().unwrap()) as usize)
    };
    let mut total = 0usize;
    for i in 0..count.max(0) as usize {
        let at = iovs as u32 as usize + i * 8;
        let (ptr, len) = (word(at)?, word(at + 4)?);
        let text = data
            .get(ptr..ptr + len)
            .ok_or_else(|| wasmtime::format_err!("fd_write outside memory"))?;
        host.output.extend_from_slice(text);
        total += len;
    }
    let at = written as u32 as usize;
    data.get_mut(at..at + 4)
        .ok_or_else(|| wasmtime::format_err!("fd_write outside memory"))?
        .copy_from_slice(&(total as u32).to_le_bytes());
    Ok(0)
}

/// Every clock reads 0, the runner's time on tick 0 (`platform/runner/src/wasi.rs`).
fn clock_time_get(
    mut caller: Caller<'_, Host>,
    _id: i32,
    _precision: i64,
    out: i32,
) -> wasmtime::Result<i32> {
    let Some(Extern::Memory(memory)) = caller.get_export("memory") else {
        wasmtime::bail!("the module exports no memory");
    };
    memory.write(&mut caller, out as u32 as usize, &0u64.to_le_bytes())?;
    Ok(0)
}

/// The value of the exported `i32` global `name`, an address.
fn address(store: &mut Store<Host>, instance: &Instance, name: &str) -> Result<usize> {
    let global = instance
        .get_global(&mut *store, name)
        .ok_or_else(|| anyhow!("the Python runtime exports no global `{name}`"))?;
    match global.get(&mut *store) {
        Val::I32(v) => Ok(v as u32 as usize),
        _ => bail!("the Python runtime's `{name}` is not an address"),
    }
}

/// The instance after `ibc_py_init`, as Wizer reads it.
struct State<'a> {
    store: &'a mut Store<Host>,
    instance: Instance,
}

impl InstanceState for State<'_> {
    async fn global_get(&mut self, name: &str, _: ValType) -> SnapshotVal {
        let global = self.instance.get_global(&mut *self.store, name).unwrap();
        match global.get(&mut *self.store) {
            Val::I32(x) => SnapshotVal::I32(x),
            Val::I64(x) => SnapshotVal::I64(x),
            Val::F32(x) => SnapshotVal::F32(x),
            Val::F64(x) => SnapshotVal::F64(x),
            Val::V128(x) => SnapshotVal::V128(x.as_u128()),
            _ => panic!("Wizer snapshots number globals only"),
        }
    }

    async fn memory_contents(&mut self, name: &str, contents: impl FnOnce(&[u8]) + Send) {
        let memory = self.instance.get_memory(&mut *self.store, name).unwrap();
        contents(memory.data(&*self.store))
    }
}

/// `runtime` with `bundle` (the bot's files, as `ibc_py_bundle` takes them) written in, initialised and
/// snapshotted. `memory_cap` is the memory a Python bot may have; the snapshot may not use more.
pub fn initialise(runtime: &[u8], bundle: &[u8], memory_cap: u64) -> Result<Vec<u8>> {
    let mut wizer = Wizer::new();
    wizer.init_func(INIT);
    let (cx, instrumented) = wt(wizer.instrument(runtime)).context("reading the Python runtime")?;
    let engine = engine()?;
    let module = wt(Module::new(&engine, &instrumented)).context("compiling the Python runtime")?;
    let limits = StoreLimitsBuilder::new()
        .memory_size(usize::try_from(memory_cap).unwrap_or(usize::MAX))
        .build();
    let mut store = Store::new(
        &engine,
        Host {
            output: Vec::new(),
            limits,
        },
    );
    store.limiter(|host| &mut host.limits);
    wt(store.set_fuel(INIT_FUEL))?;
    let mut linker = Linker::new(&engine);
    wt(linker.func_wrap("wasi_snapshot_preview1", "fd_write", fd_write))?;
    wt(linker.func_wrap("wasi_snapshot_preview1", "clock_time_get", clock_time_get))?;
    wt(linker.define_unknown_imports_as_traps(&module))?;
    let instance = wt(linker.instantiate(&mut store, &module))?;

    let at = address(&mut store, &instance, BUNDLE)?;
    let capacity_at = address(&mut store, &instance, BUNDLE_CAPACITY)?;
    let memory = instance
        .get_memory(&mut store, "memory")
        .ok_or_else(|| anyhow!("the Python runtime exports no memory"))?;
    let mut capacity = [0u8; 4];
    wt(memory
        .read(&store, capacity_at, &mut capacity)
        .map_err(Into::into))?;
    let capacity = u32::from_le_bytes(capacity) as usize;
    if bundle.len() > capacity {
        bail!(
            "the bot's Python sources take {} bytes, more than the {capacity} a Python bot can hold: make \
             them smaller (every line also costs memory in the built bot)",
            bundle.len()
        );
    }
    wt(memory.write(&mut store, at, bundle).map_err(Into::into))?;

    for name in ["_initialize", INIT] {
        let Some(func) = instance.get_func(&mut store, name) else {
            continue;
        };
        let func = wt(func.typed::<(), ()>(&store))?;
        if let Err(e) = func.call(&mut store, ()) {
            let output = String::from_utf8_lossy(&store.data().output)
                .trim()
                .to_string();
            if !output.is_empty() {
                bail!("{output}");
            }
            if store.get_fuel().is_ok_and(|f| f == 0) {
                bail!("the bot's Python sources took too long to load at build time");
            }
            bail!("the Python runtime failed while loading the bot: {e:#}");
        }
    }
    let snapshot = now(wizer.snapshot(
        &cx,
        &mut State {
            store: &mut store,
            instance,
        },
    ));
    wt(snapshot).context("snapshotting the Python runtime")
}
