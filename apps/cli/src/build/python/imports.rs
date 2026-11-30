//! The build-time import check of a Python bot: every `import` must name a module the runtime has (one of
//! pocketpy's, `ibc`, or one of the bot's own files), so that `import numpy` fails in `ibc build` with a
//! clear message instead of on the robot's first turn. The check reads lines, not a parse tree: it sees
//! `import x` and `from x import y` statements, skipping strings and comments, which is every import a bot
//! writes in practice. An import inside a `try:` block is optional (the bot handles the `ImportError`), so
//! it is not checked. Whatever the check misses still fails at run time, with a traceback in the log.

use std::collections::BTreeSet;

/// The modules pocketpy 2.2.0 provides as the runtime builds it (`PK_ENABLE_OS=0`), checked by importing
/// each from a bot. `sdk/python/README.md` lists the same set; keep the two together.
pub const BUILTIN_MODULES: &[&str] = &[
    "array2d",
    "base64",
    "bisect",
    "builtins",
    "cmath",
    "collections",
    "dataclasses",
    "datetime",
    "dis",
    "easing",
    "enum",
    "functools",
    "gc",
    "heapq",
    "importlib",
    "inspect",
    "json",
    "long_v1",
    "math",
    "operator",
    "pickle",
    "picoterm",
    "pkpy",
    "random",
    "stdc",
    "sys",
    "time",
    "traceback",
    "typing",
    "unicodedata",
    "vmath",
];

/// The module every bot imports: the SDK.
pub const SDK_MODULE: &str = "ibc";

/// One import statement: the top-level module it names and where.
#[derive(Debug, PartialEq, Eq)]
pub struct Import {
    pub line: usize,
    pub module: String,
}

fn is_identifier(s: &str) -> bool {
    let mut chars = s.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// The first component of a dotted module path, if it is an absolute one (`a.b` -> `a`; `.a` -> none).
fn top_level(path: &str) -> Option<String> {
    let first = path.split('.').next()?;
    is_identifier(first).then(|| first.to_string())
}

/// The modules one statement imports, by top-level name.
fn statement_imports(stmt: &str) -> Vec<String> {
    if let Some(rest) = stmt.strip_prefix("import ") {
        return rest
            .split(',')
            .filter_map(|part| top_level(part.split_whitespace().next()?))
            .collect();
    }
    if let Some(rest) = stmt.strip_prefix("from ") {
        let mut words = rest.split_whitespace();
        if let (Some(path), Some("import")) = (words.next(), words.next()) {
            return top_level(path).into_iter().collect();
        }
    }
    Vec::new()
}

/// The code of one line: its text with comments dropped and the contents of strings removed (each string
/// leaves `""`). `open` is the triple quote of a string that continues from the line before, if any, and
/// is updated for the next line.
fn code_of(line: &str, open: &mut Option<&'static str>) -> String {
    let mut code = String::new();
    let mut rest = line;
    loop {
        if let Some(quote) = *open {
            let Some(at) = rest.find(quote) else {
                return code;
            };
            rest = &rest[at + 3..];
            *open = None;
            code.push_str("\"\"");
        }
        let Some(at) = rest.find(['\'', '"', '#']) else {
            code.push_str(rest);
            return code;
        };
        code.push_str(&rest[..at]);
        let tail = &rest[at..];
        if tail.starts_with('#') {
            return code;
        }
        if let Some(quote) = ["\"\"\"", "'''"].into_iter().find(|q| tail.starts_with(q)) {
            *open = Some(quote);
            rest = &tail[3..];
            continue;
        }
        // A one-line string: up to its closing quote, past backslash escapes, or to the end of the line.
        let quote = tail.as_bytes()[0];
        let mut i = 1;
        while i < tail.len() && tail.as_bytes()[i] != quote {
            i += if tail.as_bytes()[i] == b'\\' { 2 } else { 1 };
        }
        code.push_str("\"\"");
        rest = tail.get(i + 1..).unwrap_or("");
    }
}

/// Every import statement of `source` outside strings, comments and `try:` blocks, in order.
pub fn scan(source: &str) -> Vec<Import> {
    let mut out = Vec::new();
    let mut open = None;
    // The indentation of the `try:` whose block the current line is in.
    let mut try_indent: Option<usize> = None;
    for (i, line) in source.lines().enumerate() {
        let continues_string = open.is_some();
        let code = code_of(line, &mut open);
        if continues_string || code.trim().is_empty() {
            continue;
        }
        let indent = code.len() - code.trim_start().len();
        if try_indent.is_some_and(|t| indent <= t) {
            try_indent = None;
        }
        if try_indent.is_none() && code.trim() == "try:" {
            try_indent = Some(indent);
        }
        if try_indent.is_some() {
            continue;
        }
        for stmt in code.split(';') {
            for module in statement_imports(stmt.trim()) {
                out.push(Import {
                    line: i + 1,
                    module,
                });
            }
        }
    }
    out
}

/// The top-level module names a bot's files define: `util.py` gives `util`, `tactics/__init__.py` gives
/// `tactics`. `files` are paths relative to `src/`, `/`-separated.
pub fn local_modules<'a>(files: impl IntoIterator<Item = &'a str>) -> BTreeSet<String> {
    files
        .into_iter()
        .filter_map(|path| match path.split_once('/') {
            Some((dir, _)) => Some(dir.to_string()),
            None => path.strip_suffix(".py").map(str::to_string),
        })
        .filter(|name| is_identifier(name))
        .collect()
}

/// Whether the runtime can import `module` for a bot that defines `local`.
pub fn available(module: &str, local: &BTreeSet<String>) -> bool {
    module == SDK_MODULE || BUILTIN_MODULES.contains(&module) || local.contains(module)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn modules(src: &str) -> Vec<String> {
        scan(src).into_iter().map(|i| i.module).collect()
    }

    #[test]
    fn finds_import_statements() {
        let src = "import ibc\nimport math, numpy.linalg as la\nfrom collections import deque\n\
                   from .tactics import x\n    import random  # indented\nx = 1; import json\n";
        assert_eq!(
            modules(src),
            ["ibc", "math", "numpy", "collections", "random", "json"]
        );
        assert_eq!(
            scan("\n\nimport re\n")[0],
            Import {
                line: 3,
                module: "re".into()
            }
        );
    }

    #[test]
    fn skips_strings_comments_and_lookalikes() {
        let src = "\"\"\"Docs.\nimport numpy\nfrom the wall import nothing\n\"\"\"\n\
                   # import pandas\nimported = 1\nx = '''one-line''' \nfrom_ = 2\nimport ibc\n\
                   print(\"done; import later\")\nQ = '\"\"\"'\nimport math  # import os\n\
                   s = 'it\\'s; import re'\n";
        assert_eq!(modules(src), ["ibc", "math"]);
    }

    #[test]
    fn imports_in_a_try_block_are_optional() {
        let src = "try:\n    import numpy\n    from scipy import x\nexcept ImportError:\n    numpy = None\n\
                   import json\ndef f():\n    try:\n        import re\n    except ImportError:\n        pass\n    import os\n";
        assert_eq!(modules(src), ["json", "os"]);
    }

    #[test]
    fn local_modules_are_files_and_packages() {
        let local = local_modules([
            "main.py",
            "util.py",
            "tactics/__init__.py",
            "tactics/x.py",
            "my-file.py",
        ]);
        assert_eq!(
            local.into_iter().collect::<Vec<_>>(),
            ["main", "tactics", "util"]
        );
        let local = local_modules(["main.py"]);
        assert!(available("ibc", &local) && available("math", &local) && available("main", &local));
        assert!(!available("numpy", &local) && !available("os", &local));
    }
}
