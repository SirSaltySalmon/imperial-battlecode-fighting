//! Rust source read as syntax (`syn`): constants, structs and inherent methods with their doc comments, and
//! the `repr(C)` layout of records made of fixed-size integers. Nothing here is hand-kept: a new id, field or
//! method in the source shows up in the generated pages on the next `cargo xtask docs`.

use crate::util::Result;
use std::collections::BTreeMap;
use syn::{
    AttrStyle, Attribute, BinOp, Expr, Fields, FnArg, GenericArgument, ImplItem, Item, Lit, Meta,
    PathArguments, ReceiverKind, ReturnType, Type, UnOp, Visibility,
};

pub struct Const {
    pub name: String,
    pub ty: String,
    /// The expression as written: `1 << 3`; `100_000` is written as `100000`.
    pub expr: String,
    /// The value, when the expression is an integer.
    pub value: Option<i64>,
    pub doc: String,
}

pub struct Field {
    pub name: String,
    pub ty: String,
    pub doc: String,
    /// Byte offset in a `repr(C)` record; 0 for other structs.
    pub offset: u32,
    /// Size in bytes, when the type has a fixed layout (integers and arrays of them).
    pub size: Option<u32>,
}

pub struct Struct {
    pub name: String,
    pub doc: String,
    pub repr_c: bool,
    pub fields: Vec<Field>,
    /// Total size of a `repr(C)` record, including trailing padding; 0 for other structs.
    pub size: u32,
    /// Alignment of a `repr(C)` record; 1 for other structs.
    pub align: u32,
}

/// A public method of an inherent `impl`.
pub struct Method {
    pub owner: String,
    /// `fn distance(&self) -> i32`.
    pub signature: String,
    pub doc: String,
}

pub struct Module {
    /// The `//!` comment at the top of the file.
    pub doc: String,
    pub consts: Vec<Const>,
    pub structs: Vec<Struct>,
    pub methods: Vec<Method>,
}

/// Integer constants by name, so that `[i32; ACTION_COUNT]` has a length.
type Values = BTreeMap<String, i64>;
/// (size, alignment) of the `repr(C)` records parsed so far, so that a record can hold another.
type Layouts = BTreeMap<String, (u32, u32)>;

impl Module {
    pub fn parse(src: &str, what: &str) -> Result<Module> {
        let file = syn::parse_file(src).map_err(|e| format!("{what}: {e}"))?;
        // Until nothing changes: a constant may be defined in terms of one declared after it.
        let mut values = Values::new();
        loop {
            let before = values.len();
            for item in &file.items {
                if let Item::Const(c) = item {
                    if let Some(v) = eval(&c.expr, &values) {
                        values.insert(c.ident.to_string(), v);
                    }
                }
            }
            if values.len() == before {
                break;
            }
        }
        let mut layouts = Layouts::new();
        let mut m = Module {
            doc: docs(&file.attrs, true),
            consts: Vec::new(),
            structs: Vec::new(),
            methods: Vec::new(),
        };
        for item in &file.items {
            match item {
                Item::Const(c) => m.consts.push(Const {
                    name: c.ident.to_string(),
                    ty: type_name(&c.ty, &values),
                    expr: expr_text(&c.expr).ok_or_else(|| {
                        format!(
                            "{what}: constant {} has an expression docs cannot show",
                            c.ident
                        )
                    })?,
                    value: values.get(&c.ident.to_string()).copied(),
                    doc: docs(&c.attrs, false),
                }),
                Item::Struct(s) => {
                    let s = parse_struct(s, &values, &layouts, what)?;
                    if s.repr_c {
                        layouts.insert(s.name.clone(), (s.size, s.align));
                    }
                    m.structs.push(s);
                }
                Item::Impl(i) if i.trait_.is_none() => {
                    m.methods.extend(methods(i, &values));
                }
                _ => {}
            }
        }
        Ok(m)
    }

    pub fn record(&self, name: &str) -> Result<&Struct> {
        self.structs
            .iter()
            .find(|s| s.name == name)
            .ok_or_else(|| format!("struct {name} not found"))
    }
}

impl Struct {
    pub fn field(&self, name: &str) -> Option<&Field> {
        self.fields.iter().find(|f| f.name == name)
    }
}

fn parse_struct(
    s: &syn::ItemStruct,
    values: &Values,
    layouts: &Layouts,
    what: &str,
) -> Result<Struct> {
    let mut repr_c = false;
    for a in &s.attrs {
        let Meta::List(l) = &a.meta else { continue };
        if !l.path.is_ident("repr") {
            continue;
        }
        for r in l.tokens.to_string().split(',').map(str::trim) {
            match r {
                "C" => repr_c = true,
                "Rust" => {}
                other => {
                    return Err(format!(
                        "{what}: {} is repr({other}), whose layout docs do not compute",
                        s.ident
                    ))
                }
            }
        }
    }
    let mut out = Struct {
        name: s.ident.to_string(),
        doc: docs(&s.attrs, false),
        repr_c,
        fields: Vec::new(),
        size: 0,
        align: 1,
    };
    let Fields::Named(named) = &s.fields else {
        return Ok(out);
    };
    let (mut offset, mut max_align) = (0u32, 1u32);
    for f in &named.named {
        let layout = layout(&f.ty, values, layouts);
        let mut field = Field {
            name: f.ident.as_ref().map(|i| i.to_string()).unwrap_or_default(),
            ty: type_name(&f.ty, values),
            doc: docs(&f.attrs, false),
            offset: 0,
            size: layout.map(|(size, _)| size),
        };
        if repr_c {
            let (size, align) = layout.ok_or_else(|| {
                format!("{what}: {}.{} has no fixed layout", out.name, field.name)
            })?;
            offset = offset.next_multiple_of(align);
            field.offset = offset;
            offset += size;
            max_align = max_align.max(align);
        }
        out.fields.push(field);
    }
    if repr_c {
        out.size = offset.next_multiple_of(max_align);
        out.align = max_align;
    }
    Ok(out)
}

/// The public methods of an inherent `impl`, with signatures rebuilt from their parts.
fn methods(i: &syn::ItemImpl, values: &Values) -> Vec<Method> {
    let owner = type_name(&i.self_ty, values);
    i.items
        .iter()
        .filter_map(|item| match item {
            ImplItem::Fn(f) if matches!(f.vis, Visibility::Public(_)) => Some(f),
            _ => None,
        })
        .map(|f| {
            let args: Vec<String> = f
                .sig
                .inputs
                .iter()
                .map(|a| match a {
                    FnArg::Receiver(r) => match &r.kind {
                        ReceiverKind::Reference(_, _, Some(_)) => "&mut self".to_string(),
                        ReceiverKind::Reference(_, _, None) => "&self".to_string(),
                        ReceiverKind::Typed(_, ty) => format!("self: {}", type_name(ty, values)),
                        _ => "self".to_string(),
                    },
                    FnArg::Typed(t) => {
                        let name = match &*t.pat {
                            syn::Pat::Ident(p) => p.ident.to_string(),
                            _ => "_".to_string(),
                        };
                        format!("{name}: {}", type_name(&t.ty, values))
                    }
                })
                .collect();
            let ret = match &f.sig.output {
                ReturnType::Default => String::new(),
                ReturnType::Type(_, ty) => format!(" -> {}", type_name(ty, values)),
            };
            Method {
                owner: owner.clone(),
                signature: format!("fn {}({}){ret}", f.sig.ident, args.join(", ")),
                doc: docs(&f.attrs, false),
            }
        })
        .collect()
}

/// The text of `///` (outer) or `//!` (inner) doc comments, one leading space removed per line.
fn docs(attrs: &[Attribute], inner: bool) -> String {
    let lines: Vec<String> = attrs
        .iter()
        .filter(|a| matches!(a.style, AttrStyle::Inner(_)) == inner)
        .filter_map(|a| match &a.meta {
            Meta::NameValue(nv) if nv.path.is_ident("doc") => match &nv.value {
                Expr::Lit(l) => match &l.lit {
                    Lit::Str(s) => Some(s.value()),
                    _ => None,
                },
                _ => None,
            },
            _ => None,
        })
        .map(|l| l.strip_prefix(' ').unwrap_or(&l).trim_end().to_string())
        .collect();
    lines.join("\n").trim().to_string()
}

fn type_name(ty: &Type, values: &Values) -> String {
    match ty {
        Type::Path(p) => p
            .path
            .segments
            .iter()
            .map(|s| match &s.arguments {
                PathArguments::AngleBracketed(a) => {
                    let args: Vec<String> = a
                        .args
                        .iter()
                        .map(|g| match g {
                            GenericArgument::Type(t) => type_name(t, values),
                            GenericArgument::Lifetime(l) => format!("'{}", l.ident),
                            _ => "?".to_string(),
                        })
                        .collect();
                    format!("{}<{}>", s.ident, args.join(", "))
                }
                _ => s.ident.to_string(),
            })
            .collect::<Vec<_>>()
            .join("::"),
        Type::Slice(sl) => format!("[{}]", type_name(&sl.elem, values)),
        Type::Tuple(t) => {
            let items: Vec<String> = t.elems.iter().map(|e| type_name(e, values)).collect();
            format!("({})", items.join(", "))
        }
        Type::Array(a) => match eval(&a.len, values) {
            Some(n) => format!("[{}; {n}]", type_name(&a.elem, values)),
            None => format!("[{}; ?]", type_name(&a.elem, values)),
        },
        Type::Reference(r) => format!(
            "&{}{}",
            if r.mutability.is_some() { "mut " } else { "" },
            type_name(&r.elem, values)
        ),
        _ => "?".to_string(),
    }
}

/// (size, alignment) of integer types, records parsed earlier and arrays of them, as `repr(C)` lays them
/// out.
fn layout(ty: &Type, values: &Values, layouts: &Layouts) -> Option<(u32, u32)> {
    match ty {
        Type::Path(p) if p.qself.is_none() => {
            let name = p.path.get_ident()?.to_string();
            let n = match name.as_str() {
                "i8" | "u8" => 1,
                "i16" | "u16" => 2,
                "i32" | "u32" => 4,
                "i64" | "u64" => 8,
                _ => return layouts.get(&name).copied(),
            };
            Some((n, n))
        }
        Type::Array(a) => {
            let (size, align) = layout(&a.elem, values, layouts)?;
            let len = u32::try_from(eval(&a.len, values)?).ok()?;
            Some((size * len, align))
        }
        _ => None,
    }
}

fn eval(e: &Expr, values: &Values) -> Option<i64> {
    match e {
        Expr::Lit(l) => match &l.lit {
            Lit::Int(i) => i.base10_parse().ok(),
            _ => None,
        },
        Expr::Path(p) => values.get(&p.path.get_ident()?.to_string()).copied(),
        Expr::Paren(p) => eval(&p.expr, values),
        Expr::Unary(u) if matches!(u.op, UnOp::Neg(_)) => eval(&u.expr, values).map(|v| -v),
        Expr::Binary(b) => {
            let (l, r) = (eval(&b.left, values)?, eval(&b.right, values)?);
            match b.op {
                BinOp::Shl(_) => l.checked_shl(u32::try_from(r).ok()?),
                BinOp::BitOr(_) => Some(l | r),
                BinOp::Add(_) => l.checked_add(r),
                BinOp::Mul(_) => l.checked_mul(r),
                _ => None,
            }
        }
        _ => None,
    }
}

fn expr_text(e: &Expr) -> Option<String> {
    match e {
        Expr::Lit(l) => match &l.lit {
            Lit::Int(i) => Some(i.base10_digits().to_string()),
            Lit::Str(s) => Some(format!("{:?}", s.value())),
            _ => None,
        },
        Expr::Path(p) => Some(p.path.get_ident()?.to_string()),
        Expr::Paren(p) => Some(format!("({})", expr_text(&p.expr)?)),
        Expr::Unary(u) if matches!(u.op, UnOp::Neg(_)) => Some(format!("-{}", expr_text(&u.expr)?)),
        Expr::Array(a) => {
            let items: Option<Vec<String>> = a.elems.iter().map(expr_text).collect();
            Some(format!("[{}]", items?.join(", ")))
        }
        Expr::Binary(b) => {
            let op = match b.op {
                BinOp::Shl(_) => "<<",
                BinOp::BitOr(_) => "|",
                BinOp::Add(_) => "+",
                BinOp::Mul(_) => "*",
                _ => return None,
            };
            Some(format!(
                "{} {op} {}",
                expr_text(&b.left)?,
                expr_text(&b.right)?
            ))
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn constants_keep_their_docs_and_values() {
        let m = Module::parse(
            "//! Top.\n/// Two lines\n/// of doc.\npub const O_X: i32 = 1 << 3;\npub const N: &str = \"ibc\";\n\
             pub const C: usize = 2;\npub const NAMES: [&str; C] = [\"a\", \"b\"];",
            "test",
        )
        .unwrap();
        assert_eq!(m.doc, "Top.");
        assert_eq!(m.consts[0].doc, "Two lines\nof doc.");
        assert_eq!(
            (m.consts[0].expr.as_str(), m.consts[0].value),
            ("1 << 3", Some(8))
        );
        assert_eq!(
            (m.consts[1].ty.as_str(), m.consts[1].expr.as_str()),
            ("&str", "\"ibc\"")
        );
        assert_eq!(
            (m.consts[3].ty.as_str(), m.consts[3].expr.as_str()),
            ("[&str; 2]", "[\"a\", \"b\"]")
        );
    }

    #[test]
    fn repr_c_layout_pads_like_the_compiler_and_knows_named_lengths() {
        let m = Module::parse(
            "const N: usize = 3;\n#[repr(C)] pub struct R { a: u8, b: i32, c: [u16; N] }\npub struct P { v: Vec<i32> }
             #[repr(C)] pub struct H { x: u8, r: R }",
            "test",
        )
        .unwrap();
        let r = m.record("R").unwrap();
        let offsets: Vec<u32> = r.fields.iter().map(|f| f.offset).collect();
        assert_eq!((offsets, r.size), (vec![0, 4, 8], 16));
        assert_eq!(r.field("c").unwrap().ty, "[u16; 3]");
        assert!(!m.record("P").unwrap().repr_c);
        let h = m.record("H").unwrap();
        assert_eq!((h.field("r").unwrap().offset, h.size), (4, 20));
    }

    #[test]
    fn later_constants_generics_and_other_reprs() {
        let m = Module::parse(
            "#[repr(C)] pub struct R { a: [i32; N] }
const N: usize = M + 1;
const M: usize = 1;
             impl R { pub fn f(&self, s: &[u8]) -> Option<(i32, i32)> { None } }",
            "test",
        )
        .unwrap();
        assert_eq!(m.record("R").unwrap().size, 8);
        assert_eq!(
            m.methods[0].signature,
            "fn f(&self, s: &[u8]) -> Option<(i32, i32)>"
        );
        assert!(
            Module::parse("#[repr(C, packed)] pub struct P { a: u8 }", "test")
                .err()
                .unwrap()
                .contains("repr(packed)")
        );
    }

    #[test]
    fn public_inherent_methods_are_listed_with_signatures() {
        let m = Module::parse(
            "impl S {\n/// Far.\npub fn far(&self, r: &Rules) -> i32 { 0 }\nfn hidden(&self) {}\n}\n\
             impl T for S { fn not_listed(&self) {} }",
            "test",
        )
        .unwrap();
        assert_eq!(m.methods.len(), 1);
        let f = &m.methods[0];
        assert_eq!(
            (f.owner.as_str(), f.signature.as_str(), f.doc.as_str()),
            ("S", "fn far(&self, r: &Rules) -> i32", "Far.")
        );
    }
}
