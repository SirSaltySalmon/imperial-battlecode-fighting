//! `ibc-sim`: reference bots against each other, natively.
//!
//! ```text
//! ibc-sim run <bot_a> <bot_b> [--seed N] [--turns] [--rules FILE]   one match; --turns prints every turn
//! ibc-sim league [--seeds N] [--bots a,b,...] [--rules FILE]        every ordered pair, N seeds each
//! ```
//!
//! `--rules` plays under a ruleset file instead of the built-in one, so a balance change can be measured
//! without rebuilding. `--bots` picks the pool (the reference bots by default; the probes can join).

mod league;

use ibc_engine::abi::ACTION_NAMES;
use ibc_engine::Ruleset;
use ibc_sim::{is_known, known, make_bot, run_custom, run_named, BOTS};
use std::process::ExitCode;

const USAGE: &str = "usage: ibc-sim run <bot_a> <bot_b> [--seed N] [--turns] [--rules FILE] | \
                     ibc-sim league [--seeds N] [--bots a,b,...] [--rules FILE]";

/// The value of `--name V` in `args`, if given.
fn value<'a>(args: &'a [String], name: &str) -> Result<Option<&'a str>, String> {
    match args.iter().position(|a| a == name) {
        None => Ok(None),
        Some(i) => args
            .get(i + 1)
            .map(|v| Some(v.as_str()))
            .ok_or_else(|| format!("{name} needs a value")),
    }
}

/// The value of `--name N` in `args`, or `default`.
fn number(args: &[String], name: &str, default: u64) -> Result<u64, String> {
    match value(args, name)? {
        None => Ok(default),
        Some(v) => v.parse().map_err(|_| format!("{name} needs a number")),
    }
}

/// The ruleset of `--rules FILE`, or the built-in one.
fn rules(args: &[String]) -> Result<Ruleset, String> {
    match value(args, "--rules")? {
        None => Ok(Ruleset::builtin()),
        Some(path) => {
            let text = std::fs::read_to_string(path).map_err(|e| format!("{path}: {e}"))?;
            Ruleset::from_toml(&text).map_err(|e| format!("{path}: {e}"))
        }
    }
}

fn print_turns(rules: Ruleset, seed: u64, names: [&str; 2]) {
    let make = |robot: usize| make_bot(names[robot]).expect("names checked by the caller");
    run_custom(rules, seed, make, |m| {
        if let Some(t) = m.log().last() {
            let [r0, r1] = m.robots();
            println!(
                "{:>3}  {:<14} {:<14}  pos {} {}  hp {:>3} {:>3}  energy {:>3} {:>3}  reboot {} {}",
                m.turn() - 1,
                ACTION_NAMES[t.actions[0] as usize],
                ACTION_NAMES[t.actions[1] as usize],
                r0.pos,
                r1.pos,
                r0.hp,
                r1.hp,
                r0.energy,
                r1.energy,
                r0.reboot,
                r1.reboot
            );
        }
    });
}

fn run_one(args: &[String]) -> Result<(), String> {
    let [a, b, rest @ ..] = args else {
        return Err(USAGE.into());
    };
    let seed = number(rest, "--seed", 1)?;
    let ruleset = rules(rest)?;
    let names = [a.as_str(), b.as_str()];
    if rest.iter().any(|f| f == "--turns") {
        if let Some(bad) = names.iter().find(|n| !is_known(n)) {
            return Err(format!("unknown bot '{bad}' (known: {})", known()));
        }
        print_turns(ruleset.clone(), seed, names);
    }
    let r = run_named(ruleset, seed, names)?;
    let winner = match r.winner {
        Some(0) => a,
        Some(_) => b,
        None => "draw",
    };
    println!(
        "{a} vs {b} seed {seed}: {winner} after {} turns, hp {} {}, hash {:016x}",
        r.turns, r.hp[0], r.hp[1], r.final_hash
    );
    println!("{}", r.summary_json);
    Ok(())
}

fn run_league(args: &[String]) -> Result<(), String> {
    let seeds = number(args, "--seeds", 10)?;
    let pool: Vec<&str> = match value(args, "--bots")? {
        None => BOTS.to_vec(),
        Some(list) => list.split(',').collect(),
    };
    if let Some(bad) = pool.iter().find(|n| !is_known(n)) {
        return Err(format!("unknown bot '{bad}' (known: {})", known()));
    }
    if let Some((_, name)) = pool
        .iter()
        .enumerate()
        .find(|(i, n)| pool[..*i].contains(n))
    {
        return Err(format!("'{name}' is in --bots twice"));
    }
    if pool.len() < 2 {
        return Err("a league needs at least two bots".into());
    }
    let results = league::play(&rules(args)?, &pool, seeds)?;
    print!("{}", league::report(&pool, seeds, &results));
    Ok(())
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.first().map(String::as_str) {
        Some("run") => run_one(&args[1..]),
        Some("league") => run_league(&args[1..]),
        _ => Err(USAGE.into()),
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("error: {e}");
            ExitCode::FAILURE
        }
    }
}
