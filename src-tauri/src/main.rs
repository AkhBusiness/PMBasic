#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod preview;

use percent_encoding::percent_decode_str;
use pmm_common::settings::Settings;
use preview::Previews;
use serde::Serialize;
use std::{
    fs, io,
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
};
use tauri::{http::Response, AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

struct Shared {
    settings: Settings,
    previews: Previews,
}

#[derive(Serialize)]
struct Entry {
    name: String,
    path: PathBuf,
}

#[derive(Serialize)]
struct Listing {
    path: PathBuf,
    parent: Option<PathBuf>,
    folders: Vec<Entry>,
    pictures: Vec<Entry>,
}

const KNOWN: [&str; 7] = ["jpg", "jpeg", "jfif", "png", "webp", "gif", "bmp"];

fn is_picture(file: &Path) -> bool {
    file.extension().and_then(|e| e.to_str()).is_some_and(|e| KNOWN.contains(&e.to_ascii_lowercase().as_str()))
}

fn list(folder: &Path) -> io::Result<Listing> {
    const HIDDEN_OR_SYSTEM: u32 = 0x2 | 0x4;
    let (mut folders, mut pictures) = (Vec::new(), Vec::new());
    for entry in fs::read_dir(folder)?.flatten() {
        let path = entry.path();
        let Ok(about) = entry.metadata() else { continue };
        if about.file_attributes() & HIDDEN_OR_SYSTEM != 0 {
            continue;
        }
        // A link counts as what it leads to.
        let is_dir = if about.is_symlink() { path.is_dir() } else { about.is_dir() };
        let item = Entry { name: entry.file_name().to_string_lossy().into_owned(), path };
        if is_dir {
            folders.push(item);
        } else if is_picture(&item.path) {
            pictures.push(item);
        }
    }
    Ok(Listing { path: folder.into(), parent: folder.parent().map(Into::into), folders, pictures })
}

/// Lists a folder, or without one, the folder of last time.
#[tauri::command(async)]
fn open(folder: Option<PathBuf>, app: AppHandle, shared: State<Shared>) -> Result<Listing, &'static str> {
    let folder = folder
        .or_else(|| shared.settings.get("folder").map(PathBuf::from).filter(|f| f.is_dir()))
        .or_else(|| app.path().picture_dir().ok())
        .unwrap_or_default();
    let listing = list(&folder).map_err(|e| match e.kind() {
        io::ErrorKind::PermissionDenied => "PMBasic may not open this folder.",
        io::ErrorKind::NotFound => "The folder was deleted or moved.",
        _ => "This folder could not be opened.",
    })?;
    // Lets the page show the pictures of this folder.
    app.asset_protocol_scope().allow_directory(&folder, false).map_err(|_| "This folder could not be opened.")?;
    // If this fails, the app only opens in another folder next time.
    let _ = shared.settings.set("folder", &folder.to_string_lossy());
    Ok(listing)
}

#[tauri::command(async)]
fn choose_folder(now: Option<PathBuf>, window: tauri::WebviewWindow) -> Option<PathBuf> {
    let mut dialog = window.app_handle().dialog().file().set_parent(&window);
    if let Some(now) = now {
        dialog = dialog.set_directory(now);
    }
    dialog.blocking_pick_folder()?.into_path().ok()
}

#[tauri::command]
fn language(shared: State<Shared>) -> Option<String> {
    shared.settings.get("language")
}

#[tauri::command]
fn set_language(value: String, shared: State<Shared>) -> Result<(), &'static str> {
    shared.settings.set("language", &value).map_err(|_| "Could not save the setting.")
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Shared { settings: Settings::new("PMBasic"), previews: Previews::new() })
        .register_asynchronous_uri_scheme_protocol("preview", |context, request, responder| {
            let file = percent_decode_str(request.uri().path().trim_start_matches('/')).decode_utf8_lossy().into_owned();
            let file = PathBuf::from(file);
            let app = context.app_handle();
            let allowed = is_picture(&file) && app.asset_protocol_scope().is_allowed(&file);
            let answer = move |made: Option<Vec<u8>>| {
                let status = if made.is_some() { 200 } else { 404 };
                let response = Response::builder().status(status).header("Content-Type", "image/bmp").header("Cache-Control", "no-store");
                if let Ok(response) = response.body(made.unwrap_or_default()) {
                    responder.respond(response);
                }
            };
            if allowed {
                app.state::<Shared>().previews.ask(file, Box::new(answer));
            } else {
                answer(None);
            }
        })
        .invoke_handler(tauri::generate_handler![open, choose_folder, language, set_language])
        .run(tauri::generate_context!())
        .expect("PMBasic could not start");
}
