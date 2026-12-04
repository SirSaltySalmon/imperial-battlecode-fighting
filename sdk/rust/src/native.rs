//! Native backend: run bot code directly against an `ibc_abi::Host` (the engine), no wasm involved.
//!
//! ```ignore
//! // The initial stream state the wasm runner would give this robot (`ibc_game::unit_random_state`).
//! let mut rng = initial_state;
//! ibc::native::with_host(&mut game, robot, &mut rng, || bot.turn(&ibc::state()));
//! ```
use ibc_abi::Host;
use std::cell::Cell;

thread_local! {
    static CURRENT: Cell<Option<(*mut dyn Host, u32)>> = const { Cell::new(None) };
    static RNG: Cell<u64> = const { Cell::new(0) };
    static LOG: Cell<bool> = const { Cell::new(false) };
}

struct Restore(Option<(*mut dyn Host, u32)>);
impl Drop for Restore {
    fn drop(&mut self) {
        CURRENT.with(|c| c.set(self.0));
    }
}

/// Run `f` with every SDK call on this thread dispatched to `host` as robot `robot`, drawing random
/// numbers from the splitmix64 stream state `rng`, which is advanced. The caller chooses the state: to draw
/// the numbers the same bot draws as wasm, start it where the runner does (`ibc_game::unit_random_state`,
/// which this crate does not depend on).
pub fn with_host<H: Host + 'static, R>(
    host: &mut H,
    robot: u32,
    rng: &mut u64,
    f: impl FnOnce() -> R,
) -> R {
    let ptr: *mut dyn Host = host;
    let _restore = Restore(CURRENT.with(|c| c.replace(Some((ptr, robot)))));
    let outer = RNG.with(|r| r.replace(*rng));
    let result = f();
    *rng = RNG.with(|r| r.replace(outer));
    result
}

pub(crate) fn with_current<R>(f: impl FnOnce(&mut dyn Host, u32) -> R) -> Option<R> {
    // Take the host out for the duration of the call so a re-entrant call cannot alias the &mut.
    let (ptr, robot) = CURRENT.with(|c| c.take())?;
    let _restore = Restore(Some((ptr, robot)));
    // SAFETY: `ptr` comes from the `&mut H` borrowed for the whole `with_host` call on this thread,
    // and it is removed from the slot while this unique reference is live.
    Some(f(unsafe { &mut *ptr }, robot))
}

/// The next 8 bytes of the stream: splitmix64, as the runner's WASI `random_get`.
pub(crate) fn next_random() -> u64 {
    RNG.with(|r| {
        let state = r.get().wrapping_add(0x9e3779b97f4a7c15);
        r.set(state);
        let mut z = state;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    })
}

/// Robot id the current thread is acting as, if inside `with_host`.
pub fn current_robot() -> Option<u32> {
    CURRENT.with(|c| c.get().map(|(_, r)| r))
}

/// Print `ibc::log` output to stderr (off by default).
pub fn set_log(enabled: bool) {
    LOG.with(|l| l.set(enabled));
}

pub(crate) fn emit_log(msg: &[u8]) {
    if LOG.with(|l| l.get()) {
        let robot = current_robot().map(|r| r as i64).unwrap_or(-1);
        eprintln!("[robot {robot}] {}", String::from_utf8_lossy(msg));
    }
}
