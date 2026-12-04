#!/usr/bin/env bash
# Fill a checkout of the template repository (ibc-fighting-template) for a release, and publish that release.
#
#   tools/publish_template.sh DIST_DIR TEMPLATE_DIR [--release]
#
# DIST_DIR holds what `cargo xtask dist` and `cargo xtask dist sums` wrote for one version: the participant
# archive `ibc-<version>-<target>.tar.gz` of every target, the two Linux server archives
# `ibc-server-<version>-<target>.tar.gz` and `SHA256SUMS`. TEMPLATE_DIR is a clone of the template repository
# (or an empty directory for the first publish).
#
# The template's git files carry no binaries. Each version is a GitHub release `v<version>` on the template
# repository (IBC_TEMPLATE_REPO, default SirSaltySalmon/ibc-fighting-template) holding the six participant
# archives, the two server archives (which workers boot from: deploy/cloud-init.yaml) and a SHA256SUMS of all
# eight, and a participant's `./setup.sh` downloads and verifies the one for their machine into the ignored
# `sdk/bin/`. The template's `sdk/SHA256SUMS` lists only the six participant archives. So: every archive is checked against SHA256SUMS and unpacked, this
# machine's `ibc` runs `init` on TEMPLATE_DIR (which refreshes `sdk/` and the scripts and never touches `bots/`
# once it has bots), and then the template gets the viewer under `sdk/viewer/`, the six archives' lines in
# `sdk/SHA256SUMS`, and `README.md`, `.gitignore` and `.gitattributes` rewritten (`ibc init` writes those only
# when missing, and a template repository starts with GitHub's own README).
#
# With --release, the release is created on the template repository as a draft (or the assets of a draft an earlier
# run left are replaced), checked to list all nine assets, and published; a release that is already published with
# other archives is an error, since the template's releases are immutable. Publish the release before pushing the
# template, so a pushed template never names a release that is missing. Nothing in TEMPLATE_DIR is committed or
# pushed: that is the last step, which .github/workflows/publish-template.yml does after a smoke test.
set -euo pipefail

TARGETS="aarch64-apple-darwin x86_64-apple-darwin x86_64-unknown-linux-musl aarch64-unknown-linux-musl
x86_64-pc-windows-msvc aarch64-pc-windows-msvc"
SERVER_TARGETS="x86_64-unknown-linux-musl aarch64-unknown-linux-musl"

die() {
  echo "publish_template: $*" >&2
  exit 1
}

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

exe_of() {
  case "$1" in *windows*) echo ibc.exe ;; *) echo ibc ;; esac
}

# The one version the archives name.
archive_version() {
  local dist=$1 version="" target found v
  for target in $TARGETS; do
    found=$(cd "$dist" && ls "ibc-"*"-$target.tar.gz" 2>/dev/null | grep -v '^ibc-server-' || true)
    [ -n "$found" ] || die "no participant archive for $target in $dist"
    [ "$(echo "$found" | wc -l)" -eq 1 ] || die "more than one archive for $target in $dist"
    v=${found#ibc-}
    v=${v%-"$target".tar.gz}
    [ -z "$version" ] || [ "$v" = "$version" ] || die "archives of two versions in $dist: $version and $v"
    version=$v
  done
  echo "$version"
}

# The SHA-256 of $dist/$archive, checked against the line SHA256SUMS has for it.
checked_sha() {
  local dist=$1 archive=$2 want
  [ -f "$dist/$archive" ] || die "$archive is missing from $dist"
  want=$(awk -v f="$archive" '$2 == f || $2 == "*" f { print $1 }' "$dist/SHA256SUMS")
  [ -n "$want" ] || die "$archive has no line in SHA256SUMS"
  [ "$(echo "$want" | wc -l)" -eq 1 ] || die "$archive has more than one line in SHA256SUMS"
  [ "$(sha256 "$dist/$archive")" = "$want" ] || die "$archive does not match SHA256SUMS"
  echo "$want"
}

# Checks every archive against SHA256SUMS and unpacks each participant archive into $work/<target>. Writes
# $work/SHA256SUMS with the six participant archives' lines (the template's sdk/SHA256SUMS) and
# $work/release/SHA256SUMS with those and the two server archives' (the release's), both sorted by name.
check_archives() {
  local dist=$1 version=$2 work=$3 target archive want exe
  : >"$work/sums"
  : >"$work/server-sums"
  for target in $SERVER_TARGETS; do
    archive="ibc-server-$version-$target.tar.gz"
    want=$(checked_sha "$dist" "$archive")
    echo "$want  $archive" >>"$work/server-sums"
  done
  for target in $TARGETS; do
    archive="ibc-$version-$target.tar.gz"
    want=$(checked_sha "$dist" "$archive")
    echo "$want  $archive" >>"$work/sums"
    mkdir -p "$work/$target"
    tar -xzf "$dist/$archive" -C "$work/$target"
    exe=$(exe_of "$target")
    [ -f "$work/$target/$exe" ] || die "$archive has no $exe at its root"
    [ -f "$work/$target/viewer/index.html" ] || die "$archive has no viewer/index.html"
  done
  LC_ALL=C sort -k2 "$work/sums" >"$work/SHA256SUMS"
  mkdir -p "$work/release"
  cat "$work/sums" "$work/server-sums" | LC_ALL=C sort -k2 >"$work/release/SHA256SUMS"
}

fill_template() {
  local template=$1 version=$2 work=$3 host=$4 repo_root=$5 target written
  # The viewer is the same in every archive; say so if it ever is not.
  for target in $TARGETS; do
    diff -r "$work/$host/viewer" "$work/$target/viewer" >/dev/null || die "the viewer in the $target archive differs from the $host one"
  done
  "$work/$host/ibc" init "$template"
  written=$(head -n 1 "$template/sdk/VERSION")
  [ "$written" = "$version" ] || die "ibc init wrote sdk/VERSION $written, the archives are $version"
  # The binaries come from the release, never from git; the viewer is replaced whole, so a file an older
  # release shipped does not linger.
  rm -rf "$template/sdk/bin" "$template/sdk/viewer"
  cp -R "$work/$host/viewer" "$template/sdk/viewer"
  cp "$work/SHA256SUMS" "$template/sdk/SHA256SUMS"
  cp "$repo_root/apps/cli/templates/workspace/README.md" "$template/README.md"
  cp "$repo_root/apps/cli/templates/workspace/gitignore" "$template/.gitignore"
  cp "$repo_root/apps/cli/templates/workspace/gitattributes" "$template/.gitattributes"
}

# Prints the state of release $tag on $repo: missing, draft or published.
release_state() {
  local repo=$1 tag=$2 out
  if out=$(gh release view "$tag" --repo "$repo" --json isDraft --jq .isDraft 2>&1); then
    case "$out" in
      true) echo draft ;;
      false) echo published ;;
      *) die "gh release view $tag --repo $repo printed: $out" ;;
    esac
  elif echo "$out" | grep -qx "release not found"; then
    echo missing
  else
    die "could not look up release $tag on $repo: $out"
  fi
}

# Dies unless release $tag on $repo lists the base name of every one of the given files.
check_assets() {
  local repo=$1 tag=$2 have name
  shift 2
  have=$(gh release view "$tag" --repo "$repo" --json assets --jq '.assets[].name')
  for name in "$@"; do
    name=$(basename "$name")
    echo "$have" | grep -qxF "$name" || die "release $tag on $repo does not list $name"
  done
}

# Publishes release v<version> on $repo with the given assets (the last one is SHA256SUMS). The template repository
# has immutable releases: once published, a release's assets and tag never change. So the assets are uploaded to a
# draft (created here, or one an earlier run left, whose assets are replaced), checked, and only then published.
# A release that is already published is accepted only if its SHA256SUMS is byte for byte ours (an earlier run
# published it and then failed before pushing the template), and is left as it is; anything else needs a new version.
publish_release() {
  local repo=$1 tag=$2 notes=$3 sums state
  shift 3
  sums=${*: -1}
  state=$(release_state "$repo" "$tag")
  case "$state" in
    missing) gh release create "$tag" --repo "$repo" --draft --title "$tag" --notes "$notes" "$@" ;;
    draft) gh release upload "$tag" --repo "$repo" --clobber "$@" ;;
    published)
      gh release download "$tag" --repo "$repo" --pattern SHA256SUMS --dir "$work/published" ||
        die "could not download SHA256SUMS of the published release $tag on $repo"
      cmp -s "$work/published/SHA256SUMS" "$sums" ||
        die "release $tag on $repo is already published with other archives, and published releases are immutable on the template; bump the version"
      check_assets "$repo" "$tag" "$@"
      echo "release $tag on $repo was already published with these archives"
      return
      ;;
    *) die "release $tag on $repo is in an unknown state: $state" ;;
  esac
  check_assets "$repo" "$tag" "$@"
  gh release edit "$tag" --repo "$repo" --draft=false --latest >/dev/null
  [ "$(release_state "$repo" "$tag")" = published ] || die "release $tag on $repo is still a draft after publishing it"
}

main() {
  local release=0 args=() dist template version host repo_root repo tag notes assets target
  for a in "$@"; do
    case "$a" in
      --release) release=1 ;;
      *) args+=("$a") ;;
    esac
  done
  [ ${#args[@]} -eq 2 ] || die "usage: tools/publish_template.sh DIST_DIR TEMPLATE_DIR [--release]"
  repo_root=$(cd "$(dirname "$0")/.." && pwd)
  dist=$(cd "${args[0]}" && pwd) || die "no such directory: ${args[0]}"
  [ -f "$dist/SHA256SUMS" ] || die "$dist/SHA256SUMS is missing (cargo xtask dist sums $dist)"
  version=$(archive_version "$dist")
  host=$(host_target)

  work=$(mktemp -d) # global: the EXIT trap reads it after main returns
  trap 'rm -rf "$work"' EXIT
  check_archives "$dist" "$version" "$work"

  mkdir -p "${args[1]}"
  template=$(cd "${args[1]}" && pwd)
  fill_template "$template" "$version" "$work" "$host" "$repo_root"
  echo "template for ibc $version written to $template"

  repo=${IBC_TEMPLATE_REPO:-SirSaltySalmon/ibc-fighting-template}
  tag="v$version"
  notes="ibc $version for every platform. In a workspace from this template, ./setup.sh (setup.cmd on Windows) downloads and verifies the one for your machine. The ibc-server archives are for organisers' servers and workers."
  assets=()
  for target in $TARGETS; do assets+=("$dist/ibc-$version-$target.tar.gz"); done
  for target in $SERVER_TARGETS; do assets+=("$dist/ibc-server-$version-$target.tar.gz"); done
  assets+=("$work/release/SHA256SUMS")

  if [ "$release" -eq 0 ]; then
    echo "not released. With --release this runs (or gh release upload $tag --repo $repo --clobber, if $tag is a draft):"
    printf "  gh release create %s --repo %s --draft --title %s --notes '%s'" "$tag" "$repo" "$tag" "$notes"
    printf ' %q' "${assets[@]:0:${#assets[@]}-1}"
    echo " SHA256SUMS"
    echo "  (SHA256SUMS: the lines of these $((${#assets[@]} - 1)) archives, written when --release runs)"
    echo "  gh release edit $tag --repo $repo --draft=false --latest   (after checking the draft lists all ${#assets[@]})"
    echo "run again with --release before pushing the template: a pushed template must not name a missing release."
    return
  fi
  publish_release "$repo" "$tag" "$notes" "${assets[@]}"
  echo "release $tag on $repo is published and lists all ${#assets[@]} assets"
  echo "last: commit and push $template (publish-template.yml does this after its smoke test)"
}

main "$@"
