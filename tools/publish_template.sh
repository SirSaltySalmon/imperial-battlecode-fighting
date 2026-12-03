#!/usr/bin/env bash
# Fill a checkout of the template repository (ibc-fighting-template) from a release's archives.
#
#   tools/publish_template.sh DIST_DIR TEMPLATE_DIR
#
# DIST_DIR holds what `cargo xtask dist` and `cargo xtask dist sums` wrote for one version: the participant
# archive `ibc-<version>-<target>.tar.gz` of every target and `SHA256SUMS`. TEMPLATE_DIR is a clone of the
# template repository (or an empty directory for the first publish).
#
# The template is what `ibc init` writes, plus the compiled `ibc` of every platform under `sdk/bin/<target>/`
# and the replay viewer under `sdk/viewer/`, which `ibc init` leaves alone. So: every archive is checked
# against SHA256SUMS and unpacked, this machine's `ibc` runs `init` on TEMPLATE_DIR (which refreshes `sdk/`
# and the scripts and never touches `bots/` once it has bots), and the binaries and the viewer are put in
# place. Nothing is committed or pushed: read `git status` in TEMPLATE_DIR, then commit.
set -euo pipefail

TARGETS="aarch64-apple-darwin x86_64-apple-darwin x86_64-unknown-linux-musl aarch64-unknown-linux-musl
x86_64-pc-windows-msvc aarch64-pc-windows-msvc"

die() {
  echo "publish_template: $*" >&2
  exit 1
}

[ $# -eq 2 ] || die "usage: tools/publish_template.sh DIST_DIR TEMPLATE_DIR"
dist=$(cd "$1" && pwd) || die "no such directory: $1"
mkdir -p "$2"
template=$(cd "$2" && pwd)
[ -f "$dist/SHA256SUMS" ] || die "$dist/SHA256SUMS is missing (cargo xtask dist sums $dist)"

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

host_target() {
  local os arch
  case "$(uname -s)" in
    Darwin) os=apple-darwin ;;
    Linux) os=unknown-linux-musl ;;
    *) die "run this on macOS or Linux (this is $(uname -s))" ;;
  esac
  case "$(uname -m)" in
    arm64 | aarch64) arch=aarch64 ;;
    x86_64 | amd64) arch=x86_64 ;;
    *) die "unsupported CPU: $(uname -m)" ;;
  esac
  echo "$arch-$os"
}

# One version only: the archives name it.
version=""
for target in $TARGETS; do
  found=$(cd "$dist" && ls "ibc-"*"-$target.tar.gz" 2>/dev/null | grep -v '^ibc-server-' || true)
  [ -n "$found" ] || die "no participant archive for $target in $dist"
  [ "$(echo "$found" | wc -l)" -eq 1 ] || die "more than one archive for $target in $dist"
  v=${found#ibc-}
  v=${v%-"$target".tar.gz}
  [ -z "$version" ] || [ "$v" = "$version" ] || die "archives of two versions in $dist: $version and $v"
  version=$v
done

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

for target in $TARGETS; do
  archive="ibc-$version-$target.tar.gz"
  want=$(awk -v f="$archive" '$2 == f || $2 == "*" f { print $1 }' "$dist/SHA256SUMS")
  [ -n "$want" ] || die "$archive has no line in SHA256SUMS"
  [ "$(sha256 "$dist/$archive")" = "$want" ] || die "$archive does not match SHA256SUMS"
  mkdir -p "$work/$target"
  tar -xzf "$dist/$archive" -C "$work/$target"
  case "$target" in *windows*) exe=ibc.exe ;; *) exe=ibc ;; esac
  [ -f "$work/$target/$exe" ] || die "$archive has no $exe at its root"
  [ -f "$work/$target/viewer/index.html" ] || die "$archive has no viewer/index.html"
done

host=$(host_target)
"$work/$host/ibc" init "$template"
written=$(head -n 1 "$template/sdk/VERSION")
[ "$written" = "$version" ] || die "ibc init wrote sdk/VERSION $written, the archives are $version"

# The binaries and the viewer are replaced whole, so a file an older release shipped does not linger.
rm -rf "$template/sdk/bin" "$template/sdk/viewer"
for target in $TARGETS; do
  case "$target" in *windows*) exe=ibc.exe ;; *) exe=ibc ;; esac
  mkdir -p "$template/sdk/bin/$target"
  cp "$work/$target/$exe" "$template/sdk/bin/$target/$exe"
  chmod 755 "$template/sdk/bin/$target/$exe"
done
# The viewer is the same in every archive; say so if it ever is not.
for target in $TARGETS; do
  diff -r "$work/$host/viewer" "$work/$target/viewer" >/dev/null || die "the viewer in the $target archive differs from the $host one"
done
cp -R "$work/$host/viewer" "$template/sdk/viewer"

echo "template for ibc $version written to $template"
du -sh "$template/sdk/bin" "$template/sdk/viewer" | sed 's/^/  /'
echo "next: cd $template && ./ibc run bots/py-starter bots/py-starter && git status"
