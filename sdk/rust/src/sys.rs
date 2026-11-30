//! Raw host calls. Two backends with the same signatures: wasm imports from module `"ibc"` (and WASI's
//! `random_get`), or a thread-local `ibc_abi::Host` when built natively.

#[cfg(target_arch = "wasm32")]
mod imp {
    #[link(wasm_import_module = "ibc")]
    extern "C" {
        fn end_turn();
        fn fuel_remaining() -> i64;
        fn state(out: *mut u8, cap: u32) -> i32;
        fn history(turn: i32, out: *mut u8, cap: u32) -> i32;
        fn rules(out: *mut u8, cap: u32) -> i32;
        fn act(action: i32) -> i32;
        fn log(ptr: *const u8, len: u32) -> i32;
    }

    #[link(wasm_import_module = "wasi_snapshot_preview1")]
    extern "C" {
        fn random_get(buf: *mut u8, len: u32) -> i32;
    }

    // SAFETY (all): plain imports; pointers come from live slices with matching lengths.
    pub fn sys_end_turn() {
        unsafe { end_turn() }
    }
    pub fn sys_fuel_remaining() -> i64 {
        unsafe { fuel_remaining() }
    }
    pub fn sys_state(out: &mut [u8]) -> i32 {
        unsafe { state(out.as_mut_ptr(), out.len() as u32) }
    }
    pub fn sys_history(turn: i32, out: &mut [u8]) -> i32 {
        unsafe { history(turn, out.as_mut_ptr(), out.len() as u32) }
    }
    pub fn sys_rules(out: &mut [u8]) -> i32 {
        unsafe { rules(out.as_mut_ptr(), out.len() as u32) }
    }
    pub fn sys_act(action: i32) -> i32 {
        unsafe { act(action) }
    }
    pub fn sys_log(msg: &[u8]) -> i32 {
        unsafe { log(msg.as_ptr(), msg.len() as u32) }
    }
    pub fn sys_random() -> u64 {
        let mut bytes = [0u8; 8];
        unsafe { random_get(bytes.as_mut_ptr(), 8) };
        u64::from_le_bytes(bytes)
    }
}

#[cfg(not(target_arch = "wasm32"))]
mod imp {
    use crate::native::{emit_log, next_random, with_current};
    use ibc_abi::{Host, ERR_NOT_ALLOWED};

    /// A record call: the host appends the record, the caller gets the prefix that fits.
    fn read(out: &mut [u8], call: impl FnOnce(&mut dyn Host, u32, &mut Vec<u8>) -> i32) -> i32 {
        with_current(|host, robot| {
            let mut buf = Vec::with_capacity(out.len());
            let code = call(host, robot, &mut buf);
            if code < 0 {
                return code;
            }
            let n = buf.len().min(out.len());
            out[..n].copy_from_slice(&buf[..n]);
            n as i32
        })
        .unwrap_or(ERR_NOT_ALLOWED)
    }

    pub fn sys_end_turn() {}
    pub fn sys_fuel_remaining() -> i64 {
        i64::MAX
    }
    pub fn sys_state(out: &mut [u8]) -> i32 {
        read(out, |h, robot, buf| h.state(robot, buf))
    }
    pub fn sys_history(turn: i32, out: &mut [u8]) -> i32 {
        read(out, |h, robot, buf| h.history(robot, turn, buf))
    }
    pub fn sys_rules(out: &mut [u8]) -> i32 {
        read(out, |h, _, buf| h.rules(buf))
    }
    pub fn sys_act(action: i32) -> i32 {
        with_current(|h, robot| h.act(robot, action)).unwrap_or(ERR_NOT_ALLOWED)
    }
    pub fn sys_log(msg: &[u8]) -> i32 {
        emit_log(msg);
        0
    }
    pub fn sys_random() -> u64 {
        next_random()
    }
}

pub use imp::*;
