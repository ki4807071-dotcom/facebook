use std::env;
use std::fs;
use std::path::{Path, PathBuf};

fn collect_files(dir: &Path, ext: &str, out: &mut String) {
    if !dir.exists() {
        return;
    }

    let mut entries: Vec<_> = fs::read_dir(dir)
        .expect("failed to read injection directory")
        .filter_map(|entry| entry.ok().map(|entry| entry.path()))
        .filter(|path| path.extension().and_then(|value| value.to_str()) == Some(ext))
        .collect();
    entries.sort();

    for path in entries {
        let content = fs::read_to_string(&path)
            .unwrap_or_else(|error| panic!("failed to read {}: {error}", path.display()));
        out.push_str(&format!(
            "\n/* === {} === */\n",
            path.file_name().unwrap().to_string_lossy()
        ));
        out.push_str(&content);
        out.push('\n');
    }
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut encoded = String::with_capacity(bytes.len().div_ceil(3) * 4);

    for chunk in bytes.chunks(3) {
        let first = chunk[0] as u32;
        let second = chunk.get(1).copied().unwrap_or_default() as u32;
        let third = chunk.get(2).copied().unwrap_or_default() as u32;
        let value = (first << 16) | (second << 8) | third;

        encoded.push(TABLE[((value >> 18) & 0x3f) as usize] as char);
        encoded.push(TABLE[((value >> 12) & 0x3f) as usize] as char);
        encoded.push(if chunk.len() > 1 {
            TABLE[((value >> 6) & 0x3f) as usize] as char
        } else {
            '='
        });
        encoded.push(if chunk.len() > 2 {
            TABLE[(value & 0x3f) as usize] as char
        } else {
            '='
        });
    }

    encoded
}

fn append_effect_assets(js_bundle: &mut String, assets_dir: &Path) {
    js_bundle.push_str(
        "if ([\"facebook.com\", \"www.facebook.com\", \"m.facebook.com\"].includes(window.location.hostname)) {\nwindow.__BimBamEffectAssets = {\n",
    );

    for (name, filename, mime_type) in [
        ("smiley", "smiley.png", "image/png"),
        ("car", "ferrari-cutout.png", "image/png"),
        ("sound", "meme-sound.mp4", "video/mp4"),
    ] {
        let path = assets_dir.join(filename);
        println!("cargo:rerun-if-changed={}", path.display());
        let bytes = fs::read(&path)
            .unwrap_or_else(|error| panic!("failed to read {}: {error}", path.display()));
        js_bundle.push_str(&format!(
            "  {name}: URL.createObjectURL(new Blob([Uint8Array.from(atob(\"{}\"), (character) => character.charCodeAt(0))], {{ type: \"{mime_type}\" }})),\n",
            base64_encode(&bytes),
        ));
    }

    js_bundle.push_str("};\n}\n");
}

fn main() {
    let manifest_dir =
        PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR is not set"));
    let injection_dir = manifest_dir.join("../src/inject");
    println!("cargo:rerun-if-changed={}", injection_dir.display());

    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR is not set"));
    let mut css_bundle = String::new();
    let mut js_bundle = String::new();

    collect_files(&injection_dir.join("css"), "css", &mut css_bundle);
    append_effect_assets(&mut js_bundle, &injection_dir.join("assets"));
    collect_files(&injection_dir.join("js"), "js", &mut js_bundle);

    fs::write(out_dir.join("bimbam_bundle.css"), css_bundle)
        .expect("failed to write CSS bundle");
    fs::write(out_dir.join("bimbam_bundle.js"), js_bundle)
        .expect("failed to write JavaScript bundle");

    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new().commands(&[
                "open_external_url",
                "get_latest_release",
                "unlock_app",
                "finish_unlock",
                "get_auto_open_feed",
                "set_auto_open_feed",
                "select_tenor_gif",
                "get_autostart_enabled",
                "set_autostart_enabled",
                "get_memory_trim_settings",
                "set_memory_trim_settings",
                "show_message_notification",
                "list_tabs",
                "create_tab",
                "switch_tab",
                "close_tab",
            ]),
        ),
    )
    .expect("failed to run tauri-build");
}
