set -eu
rustc --target wasm32-unknown-unknown --crate-type cdylib -C opt-level=s -C panic=abort -C strip=symbols clean.rs -o public/clean.wasm
