#!/bin/sh
# Run once after cloning: downloads the ibc built for this machine (checked against sdk/SHA256SUMS) into
# sdk/bin/, puts it on PATH (so `ibc` works anywhere, not only `./ibc` here) and installs compilers.
#
#   ./setup.sh                  install ibc and the compilers for all bot languages
#   ./setup.sh python rust cpp  install ibc and only the compilers for these languages (python needs none)
#   ./setup.sh update           download the latest template and replace ibc, ibc.cmd, the setup scripts
#                               and sdk/ with it (bots/ and everything else stay as they are), then install
#
# Environment: IBC_INSTALL_DIR (default ~/.ibc/bin), IBC_NO_MODIFY_PATH=1 (leave shell profiles alone),
# IBC_TEMPLATE_URL (the template archive `update` downloads), IBC_RELEASE_URL (where the ibc archives are,
# by version: <url>/v<version>/ibc-<version>-<target>.tar.gz).
# Needs sh, curl, tar and sha256sum or shasum. No sudo, no package manager, no prompts.
#
# Everything is in functions and the last line calls them, so the shell has read the whole file before
# `update` replaces it.

TEMPLATE_URL_DEFAULT=https://github.com/SirSaltySalmon/ibc-fighting-template/archive/refs/heads/main.tar.gz
RELEASE_URL_DEFAULT=https://github.com/SirSaltySalmon/ibc-fighting-template/releases/download
MARK='# added by ibc setup.sh'

say() { printf 'setup: %s\n' "$*"; }
die() {
    printf 'setup: error: %s\n' "$*" >&2
    exit 1
}

usage() {
    cat <<'EOF'
usage: ./setup.sh [update] [python] [rust] [cpp]
  (no language)       install ibc and the compilers for every bot language
  python, rust, cpp   install ibc and the compilers for these languages only (python needs none)
  update              replace ibc, ibc.cmd, the setup scripts and sdk/ with the latest template,
                      then install ibc (and compilers only for the languages named)
EOF
}

need() {
    for tool in "$@"; do
        command -v "$tool" >/dev/null 2>&1 || die "$tool is needed but not installed"
    done
}

# Sets TARGET and EXE from the running system.
detect_target() {
    os=$(uname -s)
    arch=$(uname -m)
    EXE=ibc
    case "$os/$arch" in
        Darwin/arm64 | Darwin/aarch64) TARGET=aarch64-apple-darwin ;;
        Darwin/x86_64) TARGET=x86_64-apple-darwin ;;
        Linux/x86_64 | Linux/amd64) TARGET=x86_64-unknown-linux-musl ;;
        Linux/aarch64 | Linux/arm64) TARGET=aarch64-unknown-linux-musl ;;
        MINGW*/x86_64 | MSYS*/x86_64 | CYGWIN*/x86_64) TARGET=x86_64-pc-windows-msvc EXE=ibc.exe ;;
        MINGW*/aarch64 | MSYS*/aarch64 | CYGWIN*/aarch64) TARGET=aarch64-pc-windows-msvc EXE=ibc.exe ;;
        *) die "no ibc build for $os on $arch (builds exist for macOS and Linux on x86_64 and arm64, and Windows)" ;;
    esac
}

# The first line of a file, without surrounding blanks or carriage returns.
first_line() {
    head -n 1 "$1" | tr -d '\r' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//'
}

curl_get() { # curl_get <url> <file>
    progress=--silent
    [ -t 2 ] && progress=--progress-bar
    curl --fail --location --show-error $progress --output "$2" "$1"
}

# --- download -----------------------------------------------------------------------------------------

# Sets SHA256 to a command that prints a file's SHA-256 first: Linux and Git Bash have sha256sum, macOS shasum.
find_sha256() {
    if command -v sha256sum >/dev/null 2>&1; then
        SHA256=sha256sum
    elif command -v shasum >/dev/null 2>&1; then
        SHA256="shasum -a 256"
    else
        die "sha256sum or shasum is needed but neither is installed"
    fi
}

# shellcheck disable=SC2086 # SHA256 is a command and its options
sha256_of() { $SHA256 <"$1" | cut -d ' ' -f 1; }

# Sets VERSION, ARCHIVE and SHA (the expected checksum of ARCHIVE) from the sdk/ directory $1; $2 is what to
# do when that sdk/ is broken.
read_release() {
    [ -f "$1/VERSION" ] || die "$1/VERSION is missing; $2"
    VERSION=$(first_line "$1/VERSION")
    [ -n "$VERSION" ] || die "$1/VERSION is empty; $2"
    ARCHIVE="ibc-$VERSION-$TARGET.tar.gz"
    [ -f "$1/SHA256SUMS" ] || die "$1/SHA256SUMS is missing; $2"
    # sha256sum's format: "<sha256>  <name>", or "<sha256> *<name>" for a file read in binary mode.
    SHA=$(tr -d '\r' <"$1/SHA256SUMS" |
        awk -v name="$ARCHIVE" '{ n = $2; sub(/^\*/, "", n) } n == name { print tolower($1); exit }')
    [ -n "$SHA" ] || die "$1/SHA256SUMS has no checksum for $ARCHIVE; $2"
}

# True when the sdk/ directory $1 holds in bin/$TARGET the binary of the archive whose checksum is $SHA.
cache_current() {
    [ -f "$1/bin/$TARGET/$EXE" ] && [ -f "$1/bin/$TARGET/archive.sha256" ] &&
        [ "$(first_line "$1/bin/$TARGET/archive.sha256")" = "$SHA" ]
}

# Downloads $ARCHIVE into the empty directory $1 (inside the workspace), checks it against $SHA and puts its
# binary at sdk/bin/$TARGET/ with the checksum beside it. Changes nothing in the workspace when it fails.
fetch_ibc() {
    url="${IBC_RELEASE_URL:-$RELEASE_URL_DEFAULT}"
    url="${url%/}/v$VERSION/$ARCHIVE"
    say "downloading ibc $VERSION for $TARGET from $url"
    curl_get "$url" "$1/$ARCHIVE" || die "download failed: $url"
    actual=$(sha256_of "$1/$ARCHIVE")
    [ "$actual" = "$SHA" ] ||
        die "$ARCHIVE has checksum $actual, but sdk/SHA256SUMS says $SHA; nothing was changed"
    mkdir "$1/unpacked" "$1/new" || die "could not create directories in $1"
    (cd "$1/unpacked" && tar -xzf "../$ARCHIVE") || die "could not unpack $ARCHIVE; nothing was changed"
    [ -f "$1/unpacked/$EXE" ] || die "$ARCHIVE has no $EXE; nothing was changed"
    mv "$1/unpacked/$EXE" "$1/new/$EXE" && chmod +x "$1/new/$EXE" &&
        printf '%s\n' "$SHA" >"$1/new/archive.sha256" || die "could not prepare $EXE in $1"
    dest="$SCRIPT_DIR/sdk/bin/$TARGET"
    mkdir -p "$SCRIPT_DIR/sdk/bin" || die "could not create $SCRIPT_DIR/sdk/bin"
    if [ -e "$dest" ]; then
        mv "$dest" "$1/old" || die "could not replace $dest (is ibc running?)"
    fi
    if ! mv "$1/new" "$dest"; then
        [ -e "$1/old" ] && mv "$1/old" "$dest"
        die "could not move the new ibc into $dest"
    fi
}

# Makes sure sdk/bin/$TARGET holds the ibc that sdk/VERSION and sdk/SHA256SUMS name.
download_ibc() {
    read_release "$SCRIPT_DIR/sdk" "get sdk/ back with ./setup.sh update"
    if cache_current "$SCRIPT_DIR/sdk"; then
        say "ibc $VERSION for $TARGET is already downloaded"
        return
    fi
    STAGE=$(mktemp -d "$SCRIPT_DIR/.ibc-download.XXXXXX") || die "could not create a staging directory"
    trap 'rm -rf "$STAGE"' EXIT
    trap 'exit 1' HUP INT TERM
    fetch_ibc "$STAGE"
    rm -rf "$STAGE"
    trap - EXIT HUP INT TERM
}

# --- update -------------------------------------------------------------------------------------------

UPDATED="ibc ibc.cmd setup.sh setup.cmd sdk"

# Puts $1 at $SCRIPT_DIR/$1 from $NEW, keeping the old one in $STAGE/old until every swap is done.
swap_one() {
    if [ -e "$SCRIPT_DIR/$1" ]; then
        mv "$SCRIPT_DIR/$1" "$STAGE/old/$1" || return 1
    fi
    SWAPPED="$SWAPPED $1"
    mv "$NEW/$1" "$SCRIPT_DIR/$1"
}

# Undoes the swaps of a failed or interrupted update, then removes the staging directory.
clean_up_update() {
    for name in $SWAPPED; do
        [ -e "$NEW/$name" ] || rm -rf "${SCRIPT_DIR:?}/$name"
        [ -e "$STAGE/old/$name" ] && mv "$STAGE/old/$name" "$SCRIPT_DIR/$name"
    done
    rm -rf "$STAGE"
}

# True when this workspace has everything an update would replace, and the ibc of $SHA, so equal versions
# mean nothing to do.
workspace_complete() {
    for name in $UPDATED; do
        [ -e "$SCRIPT_DIR/$name" ] || return 1
    done
    [ -f "$SCRIPT_DIR/sdk/viewer/index.html" ] && cache_current "$SCRIPT_DIR/sdk"
}

update_workspace() {
    url=${IBC_TEMPLATE_URL:-$TEMPLATE_URL_DEFAULT}
    # Stage inside the workspace, so the swaps below are renames on one file system.
    SWAPPED=
    NEW=
    STAGE=$(mktemp -d "$SCRIPT_DIR/.ibc-update.XXXXXX") || die "could not create a staging directory"
    trap clean_up_update EXIT
    trap 'exit 1' HUP INT TERM
    say "downloading the latest template from $url"
    # No checksum to check: this is the same HTTPS download from GitHub that the first clone was.
    curl_get "$url" "$STAGE/template.tar.gz" || die "download failed: $url"
    mkdir "$STAGE/unpacked" "$STAGE/old" "$STAGE/download"
    (cd "$STAGE/unpacked" && tar -xzf ../template.tar.gz) || die "could not unpack $url; nothing was changed"
    # GitHub's archive wraps everything in one directory; a plain archive of the template does not.
    NEW="$STAGE/unpacked"
    if [ ! -f "$NEW/sdk/VERSION" ]; then
        for dir in "$STAGE/unpacked"/*/; do
            [ -f "$dir/sdk/VERSION" ] && NEW=${dir%/}
        done
    fi
    for name in $UPDATED; do
        [ -e "$NEW/$name" ] || die "the downloaded template has no $name; nothing was changed"
    done
    read_release "$NEW/sdk" "the downloaded template is broken; nothing was changed"
    old_version=
    [ -f "$SCRIPT_DIR/sdk/VERSION" ] && old_version=$(first_line "$SCRIPT_DIR/sdk/VERSION")
    if [ "$old_version" = "$VERSION" ] && workspace_complete; then
        say "already up to date (ibc $VERSION)"
    else
        for name in $UPDATED; do
            swap_one "$name" || die "could not replace $SCRIPT_DIR/$name; nothing was changed"
        done
        # The old download when the new template names the same archive; otherwise download it, still inside
        # the update, so a failed download puts the old workspace back.
        if cache_current "$STAGE/old/sdk"; then
            mkdir "$SCRIPT_DIR/sdk/bin" && cp -Rp "$STAGE/old/sdk/bin/$TARGET" "$SCRIPT_DIR/sdk/bin/$TARGET" ||
                die "could not copy sdk/bin/$TARGET into the new sdk/"
        else
            fetch_ibc "$STAGE/download"
        fi
        SWAPPED=
        say "updated the workspace from ibc ${old_version:-?} to $VERSION (bots/ untouched)"
    fi
    rm -rf "$STAGE"
    trap - EXIT HUP INT TERM
}

# --- install ------------------------------------------------------------------------------------------

same_file() { [ -f "$1" ] && [ -f "$2" ] && command -v cmp >/dev/null 2>&1 && cmp -s "$1" "$2"; }

# Moves $STAGE/$1 into the install directory, keeping the old one until the new one is in.
swap_in() {
    if [ -e "$INSTALL_DIR/$1" ]; then
        mv "$INSTALL_DIR/$1" "$STAGE/old-$1" || die "could not replace $INSTALL_DIR/$1 (is ibc running?)"
    fi
    if ! mv "$STAGE/$1" "$INSTALL_DIR/$1"; then
        [ -e "$STAGE/old-$1" ] && mv "$STAGE/old-$1" "$INSTALL_DIR/$1"
        die "could not move the new $1 into $INSTALL_DIR"
    fi
}

install_ibc() {
    bin="$SCRIPT_DIR/sdk/bin/$TARGET/$EXE"
    viewer="$SCRIPT_DIR/sdk/viewer"
    [ -f "$viewer/index.html" ] || die "$viewer/index.html is missing; get sdk/ back with ./setup.sh update"
    if same_file "$bin" "$INSTALL_DIR/$EXE" && same_file "$viewer/index.html" "$INSTALL_DIR/viewer/index.html"; then
        say "ibc is already installed in $INSTALL_DIR"
        return
    fi
    mkdir -p "$INSTALL_DIR" || die "could not create $INSTALL_DIR"
    # Stage beside the install directory, so the final moves are renames on one file system.
    STAGE=$(mktemp -d "$INSTALL_DIR/../.ibc-setup.XXXXXX") || die "could not create a staging directory"
    trap 'rm -rf "$STAGE"' EXIT
    trap 'exit 1' HUP INT TERM
    cp "$bin" "$STAGE/$EXE" && cp -R "$viewer" "$STAGE/viewer" || die "could not copy ibc into $STAGE"
    chmod +x "$STAGE/$EXE"
    # A browser download marks files for Gatekeeper, which would refuse to run the unsigned binary.
    [ "$(uname -s)" = Darwin ] && xattr -d com.apple.quarantine "$STAGE/$EXE" 2>/dev/null
    swap_in "$EXE"
    swap_in viewer
    rm -rf "$STAGE"
    trap - EXIT HUP INT TERM
    say "installed ibc $(first_line "$SCRIPT_DIR/sdk/VERSION" 2>/dev/null) in $INSTALL_DIR"
}

# --- PATH ---------------------------------------------------------------------------------------------

# Sets PROFILES (one per line) and PATH_LINE for the user's shell.
profile_for_shell() {
    dir=$INSTALL_DIR
    case "$INSTALL_DIR" in
        "$HOME"/*) dir="\$HOME/${INSTALL_DIR#"$HOME"/}" ;;
    esac
    PATH_LINE="export PATH=\"$dir:\$PATH\""
    case "$(basename "${SHELL:-sh}")" in
        zsh) PROFILES="${ZDOTDIR:-$HOME}/.zshrc" ;;
        bash)
            PROFILES="$HOME/.bashrc"
            # Terminals on macOS and Git Bash on Windows start login shells, which read the first of these
            # that exists (and not .bashrc). Creating .bash_profile when .profile exists would hide .profile.
            case "$(uname -s)" in
                Darwin | MINGW* | MSYS* | CYGWIN*)
                    login="$HOME/.bash_profile"
                    for f in "$HOME/.bash_profile" "$HOME/.bash_login" "$HOME/.profile"; do
                        if [ -f "$f" ]; then
                            login=$f
                            break
                        fi
                    done
                    PROFILES="$PROFILES
$login"
                    ;;
            esac
            ;;
        fish)
            PROFILES="${XDG_CONFIG_HOME:-$HOME/.config}/fish/config.fish"
            PATH_LINE="set -gx PATH \"$dir\" \$PATH"
            ;;
        *) PROFILES="$HOME/.profile" ;;
    esac
}

add_to_path() {
    profile_for_shell
    EDITED=
    case ":$PATH:" in
        *":$INSTALL_DIR:"*) return ;;
    esac
    if [ "${IBC_NO_MODIFY_PATH:-0}" = 1 ]; then
        say "IBC_NO_MODIFY_PATH=1: not editing any shell profile; add this line to yours to find ibc everywhere:"
        printf '\n    %s\n\n' "$PATH_LINE"
        return
    else
        EDITED=$PROFILES
        printf '%s\n' "$PROFILES" | while IFS= read -r profile; do
            if [ -f "$profile" ] && grep -qxF "$PATH_LINE  $MARK" "$profile"; then
                continue
            fi
            mkdir -p "$(dirname "$profile")"
            # Start on a fresh line if the file does not end with one.
            if [ -s "$profile" ] && [ -n "$(tail -c 1 "$profile")" ]; then
                printf '\n' >>"$profile"
            fi
            printf '%s\n' "$PATH_LINE  $MARK" >>"$profile" && say "added ibc to PATH in $profile"
        done
    fi
    say "new terminals will find ibc; to use it in this one now, run:"
    printf '\n    %s\n\n' "$PATH_LINE"
}

# --- compilers ----------------------------------------------------------------------------------------

cache_dir() {
    case "$(uname -s)" in
        Darwin) echo "$HOME/Library/Caches/ibc" ;;
        MINGW* | MSYS* | CYGWIN*) echo "${LOCALAPPDATA:-$HOME/AppData/Local}/ibc" ;;
        *) echo "${XDG_CACHE_HOME:-$HOME/.cache}/ibc" ;;
    esac
}

install_compilers() {
    case " $LANGS " in *" python "*) say "python bots need no compiler" ;; esac
    names=
    case " $LANGS " in
        *" rust "*)
            names="$names rust"
            say "rust: installs Rust with rustup into ~/.rustup and ~/.cargo (a download of a few hundred MB)," \
                "or only adds the wasm target if cargo is already installed"
            ;;
    esac
    case " $LANGS " in
        *" cpp "*)
            names="$names cpp"
            say "cpp: downloads wasi-sdk (173 MB) into $(cache_dir)"
            ;;
    esac
    [ -n "$names" ] || return 0
    # shellcheck disable=SC2086 # one word per language
    "$INSTALL_DIR/$EXE" toolchain install $names ||
        die "ibc toolchain install$names failed (ibc itself is installed; run ./setup.sh$names to try again)"
}

summary() {
    say "installed:"
    echo "    ibc            $INSTALL_DIR  (remove: delete that directory)"
    if [ -n "$EDITED" ]; then
        printf '%s\n' "$EDITED" | while IFS= read -r profile; do
            echo "    PATH           $profile  (remove: the line ending in '$MARK')"
        done
    fi
    case " $LANGS " in *" rust "*) echo "    rust           ~/.rustup, ~/.cargo  (remove: rustup self uninstall, if setup installed Rust)" ;; esac
    case " $LANGS " in *" cpp "*) echo "    cpp            $(cache_dir)  (remove: delete that directory)" ;; esac
    say "done. Try:"
    [ "$(pwd)" = "$SCRIPT_DIR" ] || printf '\n    cd "%s"' "$SCRIPT_DIR"
    printf '\n    ibc run bots/py-starter bots/py-starter\n    ibc view\n\n'
    case "$(uname -s)" in
        MINGW* | MSYS* | CYGWIN*) say "to use ibc from PowerShell or cmd as well, run setup.cmd once" ;;
    esac
}

main() {
    UPDATE=0
    LANGS=
    for arg in "$@"; do
        case "$arg" in
            update) UPDATE=1 ;;
            python | rust | cpp) LANGS="$LANGS $arg" ;;
            -h | --help | help)
                usage
                exit 0
                ;;
            *)
                usage >&2
                die "unknown argument: $arg"
                ;;
        esac
    done
    # A plain setup prepares every language; an update installs compilers only when asked (a bot's first
    # build installs any that is missing anyway).
    [ -n "$LANGS" ] || [ "$UPDATE" = 1 ] || LANGS="python rust cpp"
    SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd) || die "cannot find the directory of $0"
    INSTALL_DIR=${IBC_INSTALL_DIR:-$HOME/.ibc/bin}
    INSTALL_DIR=${INSTALL_DIR%/}
    need uname cp mv mkdir mktemp curl tar awk
    find_sha256

    detect_target
    if [ "$UPDATE" = 1 ]; then
        update_workspace
    else
        download_ibc
    fi
    install_ibc
    add_to_path
    install_compilers
    summary
}

main "$@"; exit
