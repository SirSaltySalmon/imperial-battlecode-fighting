//! `docs/generated/llm.md`: one Markdown file with everything a bot author (or their AI agent) needs, in
//! the spirit of Cambridge Battlecode's "Download for LLM". It is a concatenation of the pages below plus a
//! quick reference of the Rust SDK read from its doc comments.

use super::md;

/// A declaration that may span several lines, on one line: everything before its body (`{`) or its end
/// (`;`) outside brackets, so `-> [i32; N]` is kept whole.
fn signature(lines: &[&str]) -> String {
    let (mut sig, mut depth) = (String::new(), 0i32);
    'lines: for l in lines {
        sig.push(' ');
        for ch in l.trim().chars() {
            match ch {
                '(' | '[' => depth += 1,
                ')' | ']' => depth -= 1,
                '{' | ';' if depth == 0 => break 'lines,
                _ => {}
            }
            sig.push(ch);
        }
    }
    sig.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .replace("( ", "(")
        .replace(", )", ")")
        .replace(" )", ")")
}

/// A public top-level declaration; a macro counts when it is `#[macro_export]`ed.
fn is_declaration(t: &str, exported: bool) -> bool {
    [
        "pub fn ",
        "pub struct ",
        "pub trait ",
        "pub enum ",
        "pub const ",
    ]
    .iter()
    .any(|p| t.starts_with(p))
        || (exported && t.starts_with("macro_rules! "))
}

/// The type an `impl` line is for: `impl Grid {` gives `Grid`; trait impls give `None` (their methods are
/// documented on the trait).
fn impl_target(t: &str) -> Option<String> {
    let rest = t.strip_prefix("impl")?.trim_start();
    let rest = if rest.starts_with('<') {
        rest.split_once('>')?.1.trim_start()
    } else {
        rest
    };
    if rest.contains(" for ") {
        return None;
    }
    let name = rest.split(['{', '<', ' ']).next()?.trim();
    (!name.is_empty()).then(|| name.to_string())
}

/// The type a `pub trait` or `pub enum` line declares: `pub trait Bot {` gives `Bot`.
fn declared_name(t: &str, keyword: &str) -> Option<String> {
    let rest = t.strip_prefix(keyword)?;
    let name = rest.split(['{', '<', ':', ' ']).next()?.trim();
    (!name.is_empty()).then(|| name.to_string())
}

/// What the lines at indent 4 belong to.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Block {
    Other,
    Impl,
    Trait,
    Enum,
}

/// Public items of one SDK source file: top-level declarations, the public methods of inherent impls, the
/// methods of public traits and the variants of public enums, each with its `///` comment. Line based on
/// purpose: rustfmt keeps the SDK in this shape.
fn items(src: &str) -> Vec<String> {
    let lines: Vec<&str> = src.lines().collect();
    let (mut out, mut doc, mut owner) = (Vec::new(), Vec::<&str>::new(), None::<String>);
    let (mut exported, mut block) = (false, Block::Other);
    for (n, line) in lines.iter().enumerate() {
        let t = line.trim();
        let indent = line.len() - line.trim_start().len();
        if let Some(d) = t.strip_prefix("///") {
            doc.push(d.strip_prefix(' ').unwrap_or(d));
            continue;
        }
        if t.starts_with("#[") {
            exported |= t == "#[macro_export]";
            continue;
        }
        if indent == 0 && t.starts_with("impl") {
            (owner, block) = (impl_target(t), Block::Impl);
        } else if indent == 0 && t.starts_with("pub trait ") {
            (owner, block) = (declared_name(t, "pub trait "), Block::Trait);
        } else if indent == 0 && t.starts_with("pub enum ") {
            (owner, block) = (declared_name(t, "pub enum "), Block::Enum);
        } else if indent == 0 && t == "}" {
            (owner, block) = (None, Block::Other);
        }
        let variant =
            indent == 4 && block == Block::Enum && t.starts_with(|c: char| c.is_ascii_uppercase());
        if variant {
            let name = t.split([' ', ',', '(', '{']).next().unwrap_or(t);
            let mut entry = format!("- `{}::{name}`", owner.as_deref().unwrap_or(""));
            if !doc.is_empty() {
                entry += &format!(": {}", md::cell(&doc.join("\n")));
            }
            out.push(entry);
            doc.clear();
            continue;
        }
        let method_prefix = if block == Block::Trait {
            "fn "
        } else {
            "pub fn "
        };
        let method =
            indent == 4 && owner.is_some() && block != Block::Enum && t.starts_with(method_prefix);
        if (indent == 0 && is_declaration(t, exported)) || method {
            let mut entry = format!("- `{}`", signature(&lines[n..]));
            if method {
                entry += &format!(" (`{}`)", owner.as_deref().unwrap_or(""));
            }
            if !doc.is_empty() {
                entry += &format!(": {}", md::cell(&doc.join("\n")));
            }
            out.push(entry);
        }
        doc.clear();
        exported = false;
    }
    out
}

fn module_doc(src: &str) -> String {
    let lines: Vec<&str> = src
        .lines()
        .map_while(|l| l.strip_prefix("//!"))
        .map(|l| l.strip_prefix(' ').unwrap_or(l))
        .collect();
    lines.join("\n").trim().to_string()
}

/// The quick reference of the Rust SDK: its module comment and its public items.
pub fn sdk_reference(path: &str, src: &str) -> String {
    let mut out = String::from("# Rust SDK quick reference\n\n");
    out += &format!(
        "Public items of the `ibc` crate, read from `{path}`. Every ABI constant and record is re-exported \
         at the crate root as well (see the ABI reference above).\n\n"
    );
    let doc = module_doc(src);
    if !doc.is_empty() {
        out += &format!("{doc}\n\n");
    }
    for item in items(src) {
        out += &item;
        out.push('\n');
    }
    out
}

/// `text` with every inline link to another file (`[words](target)`, target neither a URL nor an
/// in-page `#anchor`) replaced by its words. A part's links are written for the file it came from; in a
/// bundle meant to be read alone, and copied to places where those files do not exist, they lead nowhere.
fn unlink(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(mid) = rest.find("](") {
        let (before, after) = rest.split_at(mid);
        let open = before.rfind('[');
        let close = after.find(')');
        match (open, close) {
            (Some(open), Some(close)) => {
                let target = &after[2..close];
                let words = &before[open + 1..];
                let is_image = before[..open].ends_with('!');
                let local = !target.is_empty()
                    && !target.contains(':')
                    && !target.starts_with('#')
                    && !words.contains(']');
                if local && !is_image {
                    out += &before[..open];
                    out += words;
                } else {
                    out += before;
                    out += &after[..close + 1];
                }
                rest = &after[close + 1..];
            }
            _ => {
                out += before;
                out += "](";
                rest = &after[2..];
            }
        }
    }
    out += rest;
    out
}

/// A part's title: its first `# ` heading, or its source path when it has none. The bundle names its parts
/// by title, not by where they sit in this repository, because it is read where that path means nothing.
fn title<'a>(source: &'a str, text: &'a str) -> &'a str {
    text.lines()
        .find_map(|l| l.strip_prefix("# "))
        .unwrap_or(source)
}

/// Where a page's part for this repository's developers begins (`docs/GLOSSARY.md` has one). The bundle
/// is for bot authors, so it cuts each part there, as `ibc init` does (`game/cli/participant_kit.rs`).
const DEVELOPERS_ONLY: &str = "<!-- developers only";

fn without_developer_part(text: &str) -> &str {
    text.split_once(DEVELOPERS_ONLY)
        .map_or(text, |(kept, _)| kept)
}

/// `text` without the banner a generated page starts with (`md::banner`).
fn without_banner(text: &str) -> &str {
    match text.strip_prefix("<!-- Generated by") {
        Some(rest) => rest.split_once("-->").map_or(text, |(_, r)| r.trim_start()),
        None => text,
    }
}

/// The bundle: a table of contents, then each `(source, text)` part in order, separated by rules.
/// `missing` names the pages that belong in it and do not exist yet.
pub fn render(parts: &[(&str, &str)], missing: &[&str]) -> String {
    let mut out = md::banner("the pages it lists");
    out += "# Duel: everything in one file\n\n";
    out += "For AI agents and for reading offline: the rules of Duel, the bot ABI and the Rust SDK. Use the \
            words exactly as the glossary defines them. It is meant to be read alone, so links to other files \
            are left as their text.\n\n";
    for (n, (source, text)) in parts.iter().enumerate() {
        out += &format!("{}. {}\n", n + 1, title(source, text));
    }
    if !missing.is_empty() {
        let names: Vec<String> = missing.iter().map(|m| format!("`{m}`")).collect();
        out += &format!(
            "\nNot included, because they do not exist yet: {}.\n",
            names.join(", ")
        );
    }
    for (_, text) in parts {
        out += "\n---\n\n";
        out += unlink(without_developer_part(without_banner(text))).trim_end();
        out.push('\n');
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parts_are_cut_where_their_developer_part_begins() {
        let glossary =
            "# Glossary\n\n## Words\n\nA.\n\n<!-- developers only: x -->\n\n## The code\n\nB.\n";
        let llm = render(&[("g.md", glossary), ("r.md", "# Rules\n\nC.\n")], &[]);
        assert!(llm.contains("A.\n\n---\n\n# Rules\n\nC.\n"), "{llm}");
        assert!(!llm.contains("The code") && !llm.contains("developers only"));
    }

    #[test]
    fn links_to_other_files_become_their_words() {
        assert_eq!(
            unlink(
                "See [ABI.md](ABI.md), [the toml](../rules/duel.toml#x), [web](https://x.org), \
                    [here](#top) and `[i32; N]`."
            ),
            "See ABI.md, the toml, [web](https://x.org), [here](#top) and `[i32; N]`."
        );
    }

    #[test]
    fn enum_variants_are_listed_with_their_docs() {
        let src = "/// What to do.\npub enum Action {\n    /// Nothing.\n    Idle = A_IDLE,\n    \
                   Attack = A_ATTACK,\n}\n";
        assert_eq!(
            items(src),
            [
                "- `pub enum Action`: What to do.",
                "- `Action::Idle`: Nothing.",
                "- `Action::Attack`",
            ]
        );
    }

    #[test]
    fn sdk_items_have_signatures_docs_and_owners() {
        let src = "//! Top.\n\n/// Own unit.\npub fn me() -> UnitInfo {\n    x\n}\n\nimpl Grid {\n    \
                   /// Load it.\n    pub fn load(\n        a: i32,\n    ) -> Grid {\n    }\n    fn private() {}\n}\n\n\
                   impl Bot for X {\n    pub fn not_listed() {}\n}\n\
                   pub fn get<const N: usize>() -> [i32; N] {}\n\
                   pub trait Bot {\n    fn new() -> Self\n    where\n        Self: Sized;\n    \
                   /// Once per tick.\n    fn turn(&mut self);\n}\n";
        assert_eq!(module_doc(src), "Top.");
        assert_eq!(
            items(src),
            [
                "- `pub fn me() -> UnitInfo`: Own unit.",
                "- `pub fn load(a: i32) -> Grid` (`Grid`): Load it.",
                "- `pub fn get<const N: usize>() -> [i32; N]`",
                "- `pub trait Bot`",
                "- `fn new() -> Self where Self: Sized` (`Bot`)",
                "- `fn turn(&mut self)` (`Bot`): Once per tick.",
            ]
        );
    }
}
