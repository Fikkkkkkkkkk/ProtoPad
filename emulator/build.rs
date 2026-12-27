fn main() {
    // The emulator compiles busy parts of a program to WebAssembly, and adds them to this table.
    if std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("wasm32") {
        println!("cargo:rustc-link-arg=--export-table");
        println!("cargo:rustc-link-arg=--growable-table");
    }
}
