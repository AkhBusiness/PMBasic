//! HEIC, the photos of iPhones, and AVIF. Windows reads HEIC only with an extension that costs money,
//! so the app has its own reader. It has no unsafe code. These formats can only be opened, not written.
use heifer::{Options, PreviewOptions};
use image::{DynamicImage, RgbaImage};
use std::panic::catch_unwind;

const ENDINGS: [&str; 4] = ["heic", "heif", "hif", "avif"];

pub fn is_ending(ending: &str) -> bool {
    ENDINGS.contains(&ending.to_ascii_lowercase().as_str())
}

/// By what is inside.
pub fn is_heif(bytes: &[u8]) -> bool {
    bytes.get(4..8) == Some(b"ftyp")
}

pub struct Info {
    pub width: u32,
    pub height: u32,
    /// Also has moving pictures, of which only the main one is read.
    pub several: bool,
    pub avif: bool,
}

/// The size as shown, without reading the whole picture.
pub fn info(bytes: &[u8]) -> Option<Info> {
    let about = heifer::read_info(bytes).ok()?;
    Some(Info { width: about.width, height: about.height, several: about.has_sequence, avif: about.kind == heifer::FileKind::Avif })
}

/// The picture, standing right, in the colors every screen and program knows. iPhones use wider ones.
pub fn read(bytes: &[u8]) -> Option<DynamicImage> {
    let options = Options::new().with_fallback_to_coded_color(true);
    let made = heifer::decode_srgb_rgba8(bytes, &options).ok()?;
    RgbaImage::from_raw(made.width, made.height, made.data).map(Into::into)
}

/// Camera, date and place.
pub fn exif(bytes: &[u8]) -> Option<Vec<u8>> {
    heifer::read_metadata(bytes).ok()?.exif
}

/// A small one for the folder view, at most `side` wide and high.
pub fn preview(bytes: &[u8], side: u32) -> Option<RgbaImage> {
    // Four are made at the same time, so each takes only a part of the processor.
    let options = PreviewOptions::new(side, side).with_decode_options(Options::new().with_max_threads(2).with_fallback_to_coded_color(true));
    let made = catch_unwind(|| heifer::decode_preview_rgba8(bytes, &options).ok()).ok()??;
    RgbaImage::from_raw(made.width, made.height, made.data)
}
