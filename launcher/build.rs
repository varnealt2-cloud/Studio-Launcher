fn main() {
    println!("cargo:rerun-if-changed=assets/launcher.ico");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut r = winresource::WindowsResource::new();
        r.set_icon("assets/launcher.ico");
        r.set("FileDescription", "Studio Launcher");
        r.set("ProductName", "Studio Launcher");
        r.compile().expect("could not embed the icon");
    }
}
