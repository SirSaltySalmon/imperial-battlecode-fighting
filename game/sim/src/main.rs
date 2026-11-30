//! `ibc-sim`: reference bots against each other, natively.
//!
//! ```text
//! ibc-sim run <bot_a> <bot_b> [--seed N] [--turns]     one match; --turns prints every turn
//! ibc-sim league [--seeds N]                           every pair, both sides, N seeds each
//! ```

use ibc_engine::abi::ACTION_NAMES;
use ibc_engine::Ruleset;
use ibc_sim::{make_bot, run, run_custom, BOTS};
use std::process::ExitCode;

const USAGE: &str =
    "usage: ibc-sim run <bot_a> <bot_b> [--seed N] [--turns] | ibc-sim league [--seeds N]";

/// The value of `--name N` in `args`, or `default`.
fn number(args: &[String], name: &str, default: u64) -> Result<u64, String> {
    match args.iter().position(|a| a == name) {
        None => Ok(default),
        Some(i) => args
            .get(i + 1)
            .and_then(|v| v.parse().ok())
            .ok_or_else(|| format!("{name} needs a number")),
    }
}

fn run_one(args: &[String]) -> Result<(), String> {
    let [a, b, rest @ ..] = args else {
        return Err(USAGE.into());
    };
    let seed = number(rest, "--seed", 1)?;
    if rest.iter().any(|f| f == "--turns") {
        for name in [a, b] {
            make_bot(name).ok_or_else(|| format!("unknown bot '{name}'"))?;
        }
        let names = [a.as_str(), b.as_str()];
        let make = |robot: usize| make_bot(names[robot]).expect("name checked above");
        run_custom(Ruleset::builtin(), seed, make, |m| {
            if let Some(t) = m.log().last() {
                let [r0, r1] = m.robots();
                println!(
                    "{:>3}  {:<14} {:<14}  pos {} {}  hp {:>3} {:>3}  energy {:>3} {:>3}",
                    m.turn() - 1,
                    ACTION_NAMES[t.actions[0] as usize],
                    ACTION_NAMES[t.actions[1] as usize],
                    r0.pos,
                    r1.pos,
                    r0.hp,
                    r1.hp,
                    r0.energy,
                    r1.energy
                );
            }
        });
    }
    let r = run(seed, a, b)?;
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

/// Every ordered pair of bots, `seeds` seeds each: wins, draws and losses per bot.
fn league(args: &[String]) -> Result<(), String> {
    let seeds = number(args, "--seeds", 10)?;
    let mut table = vec![[0u64; 3]; BOTS.len()];
    for (i, a) in BOTS.iter().enumerate() {
        for (j, b) in BOTS.iter().enumerate() {
            if i == j {
                continue;
            }
            for seed in 1..=seeds {
                let (wa, wb) = match run(seed, a, b)?.winner {
                    Some(0) => (0, 2),
                    Some(_) => (2, 0),
                    None => (1, 1),
                };
                table[i][wa] += 1;
                table[j][wb] += 1;
            }
        }
    }
    println!(
        "{:<12} {:>6} {:>6} {:>6} {:>7}",
        "bot", "wins", "draws", "losses", "win %"
    );
    for (name, [wins, draws, losses]) in BOTS.iter().zip(table) {
        let games = (wins + draws + losses).max(1);
        println!(
            "{name:<12} {wins:>6} {draws:>6} {losses:>6} {:>6}%",
            100 * wins / games
        );
    }
    Ok(())
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.first().map(String::as_str) {
        Some("run") => run_one(&args[1..]),
        Some("league") => league(&args[1..]),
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
