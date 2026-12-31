//! Converts pictures and makes them smaller. The result is always a new file.
use crate::{heif, write_new};
use image::{
    codecs::{
        gif::{GifDecoder, GifEncoder, Repeat},
        ico::{IcoEncoder, IcoFrame},
        png::{CompressionType, FilterType as PngFilter, PngDecoder, PngEncoder},
        webp::WebPDecoder,
    },
    imageops::FilterType,
    metadata::Orientation,
    AnimationDecoder, DynamicImage, ExtendedColorType, Frame, ImageDecoder, ImageFormat, ImageReader, Rgba, Rgba32FImage, RgbaImage,
};
use jpeg_encoder::{ColorType as JpegColor, Encoder as JpegEncoder, SamplingFactor};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{self, Cursor},
    panic::{catch_unwind, AssertUnwindSafe},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Mutex,
    },
    thread,
};
use tiff::{
    encoder::{colortype, Compression, TiffEncoder},
    tags::Tag,
};

type Failure = &'static str;

const DAMAGED: Failure = "This picture could not be read. It may be damaged.";
const FAILED: Failure = "This picture could not be converted.";
const STOPPED: Failure = "Stopped.";
const TOO_SMALL: Failure = "This size is too small for this picture. Choose a larger one.";
const SEVERAL: Failure = "This file has several pages or moves, so it can only be converted to another format.";
const FIRST_ONLY: Failure = "Only the first picture of this file was kept.";
const OTHER_KIND: Failure = "HEIC and AVIF can only be opened, so the copy is a JPG or WebP.";

/// Stands for HEIC and AVIF here. They have a reader of their own.
const HEIF: ImageFormat = ImageFormat::Avif;

#[derive(Deserialize)]
pub struct Wanted {
    /// jpg, png, webp, tiff, bmp, gif or ico. Without one, every picture keeps its own.
    format: Option<String>,
    /// For JPG and WebP, 1 to 100.
    quality: u8,
    /// The longest side in pixels. Pictures are never made larger.
    side: Option<u32>,
    /// The most bytes a picture may have.
    limit: Option<u64>,
}

#[derive(Serialize)]
struct Remark {
    name: String,
    text: Failure,
}

#[derive(Default, Serialize)]
pub struct Summary {
    made: usize,
    /// Bytes of the converted pictures before and after.
    before: u64,
    after: u64,
    failed: Vec<Remark>,
    notes: Vec<Remark>,
    stopped: bool,
}

struct Made {
    before: u64,
    after: u64,
    note: Option<Failure>,
}

/// Converts the files, a few at the same time. `tell` hears how many are finished.
pub fn all(files: &[PathBuf], wanted: &Wanted, folder: &Path, stop: &AtomicBool, tell: impl Fn(usize) + Sync) -> Summary {
    let (next, finished) = (AtomicUsize::new(0), AtomicUsize::new(0));
    let results: Mutex<Vec<(usize, Result<Made, Failure>)>> = Mutex::default();
    let workers = thread::available_parallelism().map_or(1, |n| n.get()).min(4);
    thread::scope(|scope| {
        for _ in 0..workers {
            scope.spawn(|| loop {
                let n = next.fetch_add(1, Ordering::Relaxed);
                let Some(file) = files.get(n) else { break };
                if stop.load(Ordering::Relaxed) {
                    break;
                }
                // A damaged file must not take the app down with it.
                let result = catch_unwind(AssertUnwindSafe(|| one(file, wanted, folder, stop))).unwrap_or(Err(DAMAGED));
                results.lock().unwrap().push((n, result));
                tell(finished.fetch_add(1, Ordering::Relaxed) + 1);
            });
        }
    });
    let mut results = results.into_inner().unwrap();
    results.sort_by_key(|(n, _)| *n);
    let mut summary = Summary { stopped: stop.load(Ordering::Relaxed), ..Default::default() };
    for (n, result) in results {
        let remark = |text| Remark { name: files[n].file_name().unwrap_or_default().to_string_lossy().into_owned(), text };
        match result {
            Ok(made) => {
                summary.made += 1;
                summary.before += made.before;
                summary.after += made.after;
                summary.notes.extend(made.note.map(remark));
            }
            Err(STOPPED) => {}
            Err(text) => summary.failed.push(remark(text)),
        }
    }
    summary
}

fn one(file: &Path, wanted: &Wanted, folder: &Path, stop: &AtomicBool) -> Result<Made, Failure> {
    let original = fs::read(file).map_err(|e| match e.kind() {
        io::ErrorKind::NotFound => "The file was deleted or moved.",
        _ => "PMBasic may not read this file.",
    })?;
    // By what is inside, because some files have the wrong ending.
    let from = format_of(&original).ok_or(DAMAGED)?;
    let mut to = match wanted.format.as_deref() {
        None => from,
        Some(name) => ImageFormat::from_extension(name).ok_or(FAILED)?,
    };
    let about = if from == HEIF { Some(heif::info(&original).ok_or(DAMAGED)?) } else { None };
    let (width, height) = match &about {
        Some(about) => (about.width, about.height),
        None => ImageReader::with_format(Cursor::new(&original), from).into_dimensions().map_err(|_| DAMAGED)?,
    };
    let shrinks = wanted.side.is_some_and(|side| width.max(height) > side);
    let small_enough = wanted.limit.is_none_or(|limit| original.len() as u64 <= limit);
    // The file as it is would already do.
    let may_stay = to == from && !shrinks && small_enough;
    let several = about.as_ref().map_or_else(|| has_several(&original, from), |about| about.several);
    let mut note = (several && to != from).then_some(FIRST_ONLY);
    if to == HEIF && !may_stay {
        // AVIF may be see-through, which JPG cannot be.
        to = if about.is_some_and(|about| about.avif) { ImageFormat::WebP } else { ImageFormat::Jpeg };
        note = Some(OTHER_KIND);
    }

    let made = if to == HEIF {
        None
    } else if to == from && several && from != ImageFormat::Gif {
        if !may_stay {
            return Err(SEVERAL);
        }
        None
    } else if to == from && several {
        Some(fit(wanted, false, stop, |scale, _| {
            let side = f64::from(wanted.side.filter(|_| shrinks).unwrap_or(width.max(height)));
            animation(&original, side / f64::from(width.max(height)) * scale)
        })?)
    } else {
        let (picture, about) = read(&original, from)?;
        let picture = match wanted.side {
            Some(side) if shrinks => resize(&picture, f64::from(side) / f64::from(width.max(height))),
            _ => picture,
        };
        let lossy = matches!(to, ImageFormat::Jpeg | ImageFormat::WebP);
        Some(fit(wanted, lossy, stop, |scale, quality| {
            if scale < 1.0 {
                write(&resize(&picture, scale), &about, to, quality)
            } else {
                write(&picture, &about, to, quality)
            }
        })?)
    };
    // Converting never makes a file larger when the original would do.
    let bytes = match made {
        Some(made) if !may_stay || made.len() < original.len() => made,
        _ => original.clone(),
    };
    if stop.load(Ordering::Relaxed) {
        return Err(STOPPED);
    }

    let own = file.extension().and_then(|e| e.to_str()).filter(|e| (to == HEIF && heif::is_ending(e)) || ImageFormat::from_extension(e) == Some(to) || (to == ImageFormat::Jpeg && e.eq_ignore_ascii_case("jfif")));
    let end = own.unwrap_or(match to {
        ImageFormat::Jpeg => "jpg",
        ImageFormat::Tiff => "tif",
        HEIF => "heic",
        other => other.extensions_str()[0],
    });
    write_new(folder, &file.file_stem().unwrap_or_default().to_string_lossy(), end, &bytes).map_err(|e| match e.kind() {
        io::ErrorKind::StorageFull => "The disk is full.",
        io::ErrorKind::PermissionDenied => "PMBasic may not save in this folder.",
        _ => "The picture could not be saved.",
    })?;
    Ok(Made { before: original.len() as u64, after: bytes.len() as u64, note })
}

/// An empty white PNG.
pub fn empty(width: u32, height: u32) -> Result<Vec<u8>, Failure> {
    let white = image::RgbImage::from_pixel(width, height, image::Rgb([255; 3]));
    let mut out = Vec::new();
    // As colors, because a gray PNG could not be told from a photo without colors.
    white.write_with_encoder(PngEncoder::new(&mut out)).map_err(|_| FAILED)?;
    Ok(out)
}

pub fn can_write(end: &str) -> bool {
    matches!(end, "jpg" | "jpeg" | "png" | "webp" | "bmp" | "gif" | "tif" | "tiff")
}

/// Makes the kinds of file that the page cannot, from its PNG. Nothing when it is right already.
pub fn from_page(bytes: &[u8], end: &str) -> Result<Option<Vec<u8>>, Failure> {
    let to = ImageFormat::from_extension(end).filter(|_| can_write(end)).ok_or(FAILED)?;
    let from = format_of(bytes).ok_or(DAMAGED)?;
    if from == to {
        return Ok(None);
    }
    let (picture, about) = read(bytes, from)?;
    write(&picture, &about, to, 92).map(Some)
}

/// Makes the picture with the wanted quality, and when that is above the limit, first with a lower quality
/// and then smaller.
fn fit(wanted: &Wanted, lossy: bool, stop: &AtomicBool, make: impl Fn(f64, u8) -> Result<Vec<u8>, Failure>) -> Result<Vec<u8>, Failure> {
    const LOWEST: u8 = 40;
    let quality = wanted.quality.clamp(1, 100);
    let mut made = make(1.0, quality)?;
    let Some(limit) = wanted.limit else { return Ok(made) };
    let fits = |made: &[u8]| made.len() as u64 <= limit;
    if fits(&made) {
        return Ok(made);
    }
    let ask = |scale, quality| if stop.load(Ordering::Relaxed) { Err(STOPPED) } else { make(scale, quality) };
    if lossy && quality > LOWEST {
        made = ask(1.0, LOWEST)?;
        if fits(&made) {
            // The best quality that still fits.
            let (mut good, mut bad) = (LOWEST, quality);
            while bad - good > 3 {
                let middle = good + (bad - good) / 2;
                let tried = ask(1.0, middle)?;
                if fits(&tried) {
                    (good, made) = (middle, tried);
                } else {
                    bad = middle;
                }
            }
            return Ok(made);
        }
    }
    let mut scale = 1.0;
    while !fits(&made) {
        scale *= ((limit as f64 / made.len() as f64).sqrt() * 0.97).min(0.95);
        if scale < 0.01 {
            return Err(TOO_SMALL);
        }
        made = ask(scale, quality.min(60))?;
    }
    Ok(made)
}

// ---- Reading ----

/// What a picture file says besides the picture: its colors, and the camera, date and place.
#[derive(Default)]
struct About {
    icc: Option<Vec<u8>>,
    exif: Option<Vec<u8>>,
}

fn format_of(bytes: &[u8]) -> Option<ImageFormat> {
    if heif::is_heif(bytes) { Some(HEIF) } else { image::guess_format(bytes).ok() }
}

fn read(bytes: &[u8], format: ImageFormat) -> Result<(DynamicImage, About), Failure> {
    if format == HEIF {
        let mut exif = heif::exif(bytes);
        if let Some(exif) = &mut exif {
            let _ = Orientation::remove_from_exif_chunk(exif);
        }
        return Ok((heif::read(bytes).ok_or(DAMAGED)?, About { icc: None, exif }));
    }
    let mut decoder = ImageReader::with_format(Cursor::new(bytes), format).into_decoder().map_err(|_| DAMAGED)?;
    let icc = if format == ImageFormat::Tiff {
        // The decoder above misses it, because of its own limits.
        tiff::decoder::Decoder::new(Cursor::new(bytes)).and_then(|mut d| d.get_tag_u8_vec(Tag::IccProfile)).ok()
    } else {
        decoder.icc_profile().ok().flatten()
    };
    let mut exif = decoder.exif_metadata().ok().flatten();
    let turn = decoder.orientation().unwrap_or(Orientation::NoTransforms);
    let mut picture = DynamicImage::from_decoder(decoder).map_err(|_| DAMAGED)?;
    // The picture itself is turned, so it must not be turned again when shown.
    picture.apply_orientation(turn);
    if let Some(exif) = &mut exif {
        let _ = Orientation::remove_from_exif_chunk(exif);
    }
    Ok((picture, About { icc, exif }))
}

/// A picture as a BMP, for formats that the page cannot show.
pub fn for_page(file: &Path) -> Option<Vec<u8>> {
    let bytes = fs::read(file).ok()?;
    let (picture, _) = catch_unwind(|| read(&bytes, format_of(&bytes)?).ok()).ok()??;
    Some(crate::preview::bmp_of(picture.into_rgba8()))
}

/// A picture as a JPG for printing, with no more dots than can be seen on paper.
pub fn for_paper(file: &Path) -> Option<Vec<u8>> {
    // The long side of A4 with 300 dots per inch.
    const LONGEST: f64 = 3508.0;
    let bytes = fs::read(file).ok()?;
    catch_unwind(|| {
        let (picture, about) = read(&bytes, format_of(&bytes)?).ok()?;
        let scale = LONGEST / f64::from(picture.width().max(picture.height()));
        // For one only a little larger, making it smaller takes longer than it saves.
        let picture = if scale < 0.7 { resize(&picture, scale) } else { picture };
        write(&picture, &About { exif: None, ..about }, ImageFormat::Jpeg, 92).ok()
    })
    .ok()?
}

/// More than one page, or moving.
fn has_several(bytes: &[u8], format: ImageFormat) -> bool {
    let data = Cursor::new(bytes);
    match format {
        ImageFormat::Gif => GifDecoder::new(data).is_ok_and(|d| d.into_frames().take(2).count() > 1),
        ImageFormat::WebP => WebPDecoder::new(data).is_ok_and(|d| d.has_animation()),
        ImageFormat::Png => PngDecoder::new(data).is_ok_and(|d| d.is_apng().unwrap_or(false)),
        ImageFormat::Tiff => tiff::decoder::Decoder::new(data).is_ok_and(|d| d.more_images()),
        _ => false,
    }
}

// ---- Changing ----

fn is_clear(picture: &DynamicImage) -> bool {
    picture.color().has_alpha() && picture.to_rgba8().pixels().any(|p| p[3] < 255)
}

fn resize(picture: &DynamicImage, scale: f64) -> DynamicImage {
    let to = |n: u32| ((f64::from(n) * scale).round() as u32).max(1);
    let (width, height) = (to(picture.width()), to(picture.height()));
    if !is_clear(picture) {
        return picture.resize_exact(width, height, FilterType::Lanczos3);
    }
    // The colors of see-through dots must not leak into their neighbors, so they count by their alpha.
    let mut dots: Rgba32FImage = picture.to_rgba32f();
    dots.pixels_mut().for_each(|Rgba([r, g, b, a])| [r, g, b].into_iter().for_each(|c| *c *= *a));
    let mut small = image::imageops::resize(&dots, width, height, FilterType::Lanczos3);
    small.pixels_mut().for_each(|Rgba([r, g, b, a])| {
        let by = a.clamp(0.0, 1.0);
        [r, g, b].into_iter().for_each(|c| *c = if by > 0.0 { (*c / by).clamp(0.0, 1.0) } else { 0.0 });
        *a = by;
    });
    let small = DynamicImage::ImageRgba32F(small);
    if picture.color().bytes_per_pixel() / picture.color().channel_count() > 1 {
        small.to_rgba16().into()
    } else {
        small.to_rgba8().into()
    }
}

/// A moving GIF, every picture of it made smaller.
fn animation(bytes: &[u8], scale: f64) -> Result<Vec<u8>, Failure> {
    let mut out = Vec::new();
    let mut encoder = GifEncoder::new_with_speed(&mut out, 10);
    encoder.set_repeat(Repeat::Infinite).map_err(|_| FAILED)?;
    for frame in GifDecoder::new(Cursor::new(bytes)).map_err(|_| DAMAGED)?.into_frames() {
        let frame = frame.map_err(|_| DAMAGED)?;
        let delay = frame.delay();
        let picture = DynamicImage::from(frame.into_buffer());
        let picture = if scale < 1.0 { resize(&picture, scale) } else { picture };
        encoder.encode_frame(Frame::from_parts(picture.into_rgba8(), 0, 0, delay)).map_err(|_| FAILED)?;
    }
    drop(encoder);
    Ok(out)
}

/// JPG and BMP have no transparency, so white goes behind the picture.
fn on_white(picture: &DynamicImage) -> DynamicImage {
    let mut dots = picture.to_rgba8();
    for Rgba([r, g, b, a]) in dots.pixels_mut() {
        for c in [r, g, b] {
            *c = ((u32::from(*c) * u32::from(*a) + 255 * (255 - u32::from(*a)) + 127) / 255) as u8;
        }
        *a = 255;
    }
    DynamicImage::from(dots).to_rgb8().into()
}

// ---- Writing ----

fn write(picture: &DynamicImage, about: &About, format: ImageFormat, quality: u8) -> Result<Vec<u8>, Failure> {
    let clear = is_clear(picture);
    let gray = !picture.color().has_color();
    let (width, height) = (picture.width(), picture.height());
    // A color profile fits only pictures of its own kind.
    let kind: &[u8] = if gray && !clear && format != ImageFormat::WebP { b"GRAY" } else { b"RGB " };
    let icc = about.icc.as_deref().filter(|icc| icc.get(16..20) == Some(kind));
    let exif = about.exif.as_deref();
    let mut out = Vec::new();
    match format {
        ImageFormat::Jpeg => {
            let (Ok(w), Ok(h)) = (u16::try_from(width), u16::try_from(height)) else {
                return Err("This picture is too large for this format.");
            };
            let mut encoder = JpegEncoder::new(&mut out, quality);
            // Colors at full detail only for the best quality. It is hard to see and costs much.
            encoder.set_sampling_factor(if quality >= 90 { SamplingFactor::F_1_1 } else { SamplingFactor::F_2_2 });
            encoder.set_optimized_huffman_tables(true);
            // The picture matters more than what is said about it, which may be too long for a JPG.
            if let Some(icc) = icc {
                let _ = encoder.add_icc_profile(icc);
            }
            if let Some(exif) = exif {
                let _ = encoder.add_exif_metadata(exif);
            }
            if clear {
                encoder.encode(on_white(picture).as_bytes(), w, h, JpegColor::Rgb)
            } else if gray {
                encoder.encode(&picture.to_luma8(), w, h, JpegColor::Luma)
            } else {
                encoder.encode(&picture.to_rgb8(), w, h, JpegColor::Rgb)
            }
            .map_err(|_| FAILED)?;
        }
        ImageFormat::WebP => {
            if width.max(height) > 16383 {
                return Err("This picture is too large for this format.");
            }
            let made = if clear {
                webp::Encoder::from_rgba(&picture.to_rgba8(), width, height).encode_simple(false, f32::from(quality))
            } else {
                webp::Encoder::from_rgb(&picture.to_rgb8(), width, height).encode_simple(false, f32::from(quality))
            };
            out = webp_with(&made.map_err(|_| FAILED)?, width, height, icc, exif);
        }
        ImageFormat::Png => {
            let mut encoder = PngEncoder::new_with_quality(&mut out, CompressionType::Default, PngFilter::Adaptive);
            use image::ImageEncoder;
            if let Some(icc) = icc {
                let _ = encoder.set_icc_profile(icc.into());
            }
            if let Some(exif) = exif {
                let _ = encoder.set_exif_metadata(exif.into());
            }
            let deep = picture.color().bytes_per_pixel() / picture.color().channel_count() > 1;
            let simple: DynamicImage = match (deep, clear, gray) {
                (false, true, _) => picture.to_rgba8().into(),
                (false, false, true) => picture.to_luma8().into(),
                (false, false, false) => picture.to_rgb8().into(),
                (true, true, _) => picture.to_rgba16().into(),
                (true, false, true) => picture.to_luma16().into(),
                (true, false, false) => picture.to_rgb16().into(),
            };
            simple.write_with_encoder(encoder).map_err(|_| FAILED)?;
        }
        ImageFormat::Tiff => {
            let mut encoder = TiffEncoder::new(Cursor::new(&mut out)).map_err(|_| FAILED)?.with_compression(Compression::Lzw);
            macro_rules! page {
                ($color:ty, $data:expr) => {{
                    let mut page = encoder.new_image::<$color>(width, height).map_err(|_| FAILED)?;
                    if let Some(icc) = icc {
                        page.encoder().write_tag(Tag::IccProfile, icc).map_err(|_| FAILED)?;
                    }
                    page.write_data($data).map_err(|_| FAILED)?;
                }};
            }
            if clear {
                page!(colortype::RGBA8, &picture.to_rgba8())
            } else if gray {
                page!(colortype::Gray8, &picture.to_luma8())
            } else {
                page!(colortype::RGB8, &picture.to_rgb8())
            }
        }
        ImageFormat::Bmp => on_white(picture).write_to(&mut Cursor::new(&mut out), ImageFormat::Bmp).map_err(|_| FAILED)?,
        ImageFormat::Gif => {
            if width.max(height) > 65535 {
                return Err("This picture is too large for this format.");
            }
            GifEncoder::new_with_speed(&mut out, 10).encode_frame(Frame::new(picture.to_rgba8())).map_err(|_| FAILED)?
        }
        ImageFormat::Ico => {
            let frames = icon(picture).into_iter().map(|p| IcoFrame::as_png(&p, p.width(), p.height(), ExtendedColorType::Rgba8)).collect::<Result<Vec<_>, _>>();
            IcoEncoder::new(&mut out).encode_images(&frames.map_err(|_| FAILED)?).map_err(|_| FAILED)?;
        }
        _ => return Err(FAILED),
    }
    Ok(out)
}

/// The sizes that Windows uses for icons, up to the size of the picture. Icons are square, so the rest is see-through.
fn icon(picture: &DynamicImage) -> Vec<RgbaImage> {
    let longest = |p: &DynamicImage| p.width().max(p.height());
    let small = if longest(picture) > 256 { resize(picture, 256.0 / f64::from(longest(picture))) } else { picture.clone() };
    let sizes = [256, 128, 64, 48, 32, 24, 16].into_iter().filter(|side| *side == 16 || *side <= longest(&small));
    sizes
        .map(|side| {
            let part = resize(&small, (f64::from(side) / f64::from(longest(&small))).min(1.0)).into_rgba8();
            let mut whole = RgbaImage::new(side, side);
            image::imageops::replace(&mut whole, &part, i64::from(side - part.width()) / 2, i64::from(side - part.height()) / 2);
            whole
        })
        .collect()
}

/// Adds the color profile and the photo's details to a WebP file.
fn webp_with(made: &[u8], width: u32, height: u32, icc: Option<&[u8]>, exif: Option<&[u8]>) -> Vec<u8> {
    if icc.is_none() && exif.is_none() {
        return made.to_vec();
    }
    // A simple file has only the picture after its 12 bytes. One with alpha starts with a header of 18 bytes.
    let extended = made.get(12..16) == Some(b"VP8X");
    let picture = &made[if extended { 30 } else { 12 }..];
    let flags = if extended { made[20] } else { 0 } | if icc.is_some() { 0x20 } else { 0 } | if exif.is_some() { 0x08 } else { 0 };
    let mut out = b"RIFF\0\0\0\0WEBP".to_vec();
    let mut chunk = |name: &[u8; 4], data: &[u8]| {
        out.extend(name);
        out.extend((data.len() as u32).to_le_bytes());
        out.extend(data);
        out.resize(out.len() + data.len() % 2, 0);
    };
    let (w, h) = ((width - 1).to_le_bytes(), (height - 1).to_le_bytes());
    chunk(b"VP8X", &[flags, 0, 0, 0, w[0], w[1], w[2], h[0], h[1], h[2]]);
    if let Some(icc) = icc {
        chunk(b"ICCP", icc);
    }
    out.extend(picture);
    if let Some(exif) = exif {
        out.extend(b"EXIF");
        out.extend((exif.len() as u32).to_le_bytes());
        out.extend(exif);
        out.resize(out.len() + exif.len() % 2, 0);
    }
    let size = (out.len() - 8) as u32;
    out[4..8].copy_from_slice(&size.to_le_bytes());
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Delay, RgbImage};

    struct Place(PathBuf);
    impl Place {
        fn new(name: &str) -> Self {
            let folder = std::env::temp_dir().join(format!("pmbasic-{name}-{}", std::process::id()));
            fs::create_dir_all(folder.join("out")).unwrap();
            Self(folder)
        }
        fn put(&self, name: &str, bytes: &[u8]) -> PathBuf {
            fs::write(self.0.join(name), bytes).unwrap();
            self.0.join(name)
        }
        fn run(&self, file: &Path, wanted: &Wanted) -> Result<(Made, PathBuf), Failure> {
            let out = self.0.join("out");
            fs::remove_dir_all(&out).unwrap();
            fs::create_dir(&out).unwrap();
            let made = one(file, wanted, &out, &AtomicBool::new(false))?;
            Ok((made, fs::read_dir(&out).unwrap().next().unwrap().unwrap().path()))
        }
    }
    impl Drop for Place {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn wanted(format: Option<&str>) -> Wanted {
        Wanted { format: format.map(Into::into), quality: 80, side: None, limit: None }
    }
    /// Red on the left, blue on the right, with some noise so that it takes room.
    fn photo(w: u32, h: u32) -> DynamicImage {
        let mut seed = 7u32;
        RgbImage::from_fn(w, h, |x, _| {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            let noise = (seed >> 27) as u8;
            image::Rgb(if x < w / 2 { [220 + noise, 20, 20] } else { [20, 20, 220 + noise] })
        })
        .into()
    }
    /// The smallest details a camera writes: turned by 90 degrees.
    fn turned_exif() -> Vec<u8> {
        let mut exif = b"II*\0\x08\0\0\0\x01\0".to_vec();
        exif.extend(b"\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0");
        exif
    }
    fn profile() -> Vec<u8> {
        let mut icc = vec![0; 200];
        icc[16..20].copy_from_slice(b"RGB ");
        icc
    }

    #[test]
    fn every_format_to_every_format() {
        let place = Place::new("all");
        let about = About::default();
        for from in ["jpg", "png", "webp", "tiff", "bmp", "gif"] {
            let kind = ImageFormat::from_extension(from).unwrap();
            let file = place.put(&format!("a.{from}"), &write(&photo(64, 40), &about, kind, 90).unwrap());
            for to in ["jpg", "png", "webp", "tiff", "bmp", "gif"] {
                let (_, made) = place.run(&file, &wanted(Some(to))).unwrap_or_else(|e| panic!("{from} to {to}: {e}"));
                let bytes = fs::read(&made).unwrap();
                assert_eq!(image::guess_format(&bytes).unwrap(), ImageFormat::from_extension(to).unwrap(), "{from} to {to}");
                let picture = image::load_from_memory(&bytes).unwrap().to_rgb8();
                assert_eq!(picture.dimensions(), (64, 40));
                assert!(picture[(5, 20)][0] > 170 && picture[(5, 20)][2] < 90, "{from} to {to}: left is {:?}", picture[(5, 20)]);
                assert!(picture[(58, 20)][2] > 170 && picture[(58, 20)][0] < 90, "{from} to {to}: right is {:?}", picture[(58, 20)]);
            }
        }
    }

    #[test]
    fn a_turned_photo_stands_right_and_keeps_its_details() {
        let place = Place::new("turned");
        let about = About { icc: Some(profile()), exif: Some(turned_exif()) };
        let file = place.put("a.jpg", &write(&photo(64, 40), &about, ImageFormat::Jpeg, 95).unwrap());
        for to in ["jpg", "png", "webp", "tiff"] {
            let (_, made) = place.run(&file, &Wanted { side: Some(32), ..wanted(Some(to)) }).unwrap();
            let bytes = fs::read(made).unwrap();
            let mut decoder = ImageReader::new(Cursor::new(&bytes)).with_guessed_format().unwrap().into_decoder().unwrap();
            assert_eq!(decoder.dimensions(), (20, 32), "{to}");
            assert_eq!(decoder.orientation().unwrap(), Orientation::NoTransforms, "{to}");
            assert_eq!(read(&bytes, image::guess_format(&bytes).unwrap()).unwrap().1.icc, Some(profile()), "{to}");
            if to != "tiff" {
                assert_eq!(decoder.exif_metadata().unwrap().map(|e| e.len()), Some(turned_exif().len()), "{to}");
            }
            let picture = DynamicImage::from_decoder(decoder).unwrap().to_rgb8();
            assert!(picture[(10, 3)][0] > 150 && picture[(10, 29)][2] > 150, "{to}: red must be on top");
        }
    }

    #[test]
    fn transparent_pictures() {
        let place = Place::new("clear");
        let picture = RgbaImage::from_fn(40, 40, |x, _| if x < 20 { Rgba([0, 0, 0, 0]) } else { Rgba([255, 200, 0, 255]) });
        let file = place.put("a.png", &write(&picture.into(), &About::default(), ImageFormat::Png, 80).unwrap());
        for to in ["jpg", "bmp"] {
            let made = image::open(place.run(&file, &wanted(Some(to))).unwrap().1).unwrap().to_rgb8();
            assert!(made[(3, 20)].0.iter().all(|c| *c > 245), "{to}");
        }
        for to in ["png", "webp", "tiff", "gif"] {
            let made = image::open(place.run(&file, &Wanted { side: Some(20), ..wanted(Some(to)) }).unwrap().1).unwrap().to_rgba8();
            assert_eq!((made.width(), made[(2, 10)][3], made[(17, 10)][3]), (20, 0, 255), "{to}");
            // No black edge from the see-through side.
            assert!(made.pixels().filter(|p| p[3] > 100).all(|p| p[0] > 200), "{to}");
        }
    }

    #[test]
    fn stays_under_the_limit() {
        let place = Place::new("limit");
        let file = place.put("a.png", &write(&photo(600, 400), &About::default(), ImageFormat::Png, 80).unwrap());
        for (to, limit) in [("jpg", 30_000), ("jpg", 4_000), ("webp", 2_000), ("png", 40_000), ("gif", 40_000), ("tiff", 90_000)] {
            let (made, path) = place.run(&file, &Wanted { limit: Some(limit), ..wanted(Some(to)) }).unwrap();
            assert!(made.after <= limit && made.after > limit / 4, "{to}: {} of {limit}", made.after);
            image::open(path).unwrap();
        }
        assert_eq!(place.run(&file, &Wanted { limit: Some(50), ..wanted(Some("jpg")) }).err(), Some(TOO_SMALL));
    }

    #[test]
    fn never_larger_than_the_original_and_never_enlarged() {
        let place = Place::new("larger");
        let bytes = write(&photo(100, 60), &About::default(), ImageFormat::Jpeg, 30).unwrap();
        let file = place.put("a.jfif", &bytes);
        let (_, made) = place.run(&file, &Wanted { quality: 95, side: Some(5000), ..wanted(None) }).unwrap();
        assert_eq!(made.file_name().unwrap(), "a.jfif");
        assert_eq!(fs::read(made).unwrap(), bytes);
    }

    #[test]
    fn moving_pictures_and_pages() {
        let place = Place::new("moving");
        let mut gif = Vec::new();
        let mut encoder = GifEncoder::new(&mut gif);
        for color in [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255]] {
            let frame = Frame::from_parts(RgbaImage::from_pixel(80, 40, Rgba(color)), 0, 0, Delay::from_numer_denom_ms(200, 1));
            encoder.encode_frame(frame).unwrap();
        }
        drop(encoder);
        let file = place.put("a.gif", &gif);
        let (made, path) = place.run(&file, &Wanted { side: Some(40), ..wanted(None) }).unwrap();
        let frames = GifDecoder::new(Cursor::new(fs::read(path).unwrap())).unwrap().into_frames().collect_frames().unwrap();
        assert_eq!((frames.len(), frames[2].buffer().dimensions(), made.note), (3, (40, 20), None));
        assert_eq!(frames[1].delay().numer_denom_ms(), (200, 1));
        assert_eq!(place.run(&file, &wanted(Some("png"))).unwrap().0.note, Some(FIRST_ONLY));

        let mut pages = Vec::new();
        let mut encoder = TiffEncoder::new(Cursor::new(&mut pages)).unwrap();
        for _ in 0..2 {
            encoder.write_image::<colortype::Gray8>(8, 8, &[99; 64]).unwrap();
        }
        let file = place.put("b.tif", &pages);
        assert_eq!(place.run(&file, &Wanted { side: Some(4), ..wanted(None) }).err(), Some(SEVERAL));
        assert_eq!(place.run(&file, &wanted(None)).unwrap().0.after, pages.len() as u64);
        assert_eq!(place.run(&file, &wanted(Some("jpg"))).unwrap().0.note, Some(FIRST_ONLY));
    }

    #[test]
    fn for_printing() {
        let place = Place::new("paper");
        let about = About { icc: Some(profile()), exif: Some(turned_exif()) };
        let made = for_paper(&place.put("a.jpg", &write(&photo(6000, 1500), &about, ImageFormat::Jpeg, 80).unwrap())).unwrap();
        let mut decoder = ImageReader::with_format(Cursor::new(&made), ImageFormat::Jpeg).into_decoder().unwrap();
        assert_eq!((decoder.dimensions(), decoder.icc_profile().unwrap()), ((877, 3508), Some(profile())));
        let clear = RgbaImage::from_pixel(30, 20, Rgba([0, 0, 0, 0]));
        let made = for_paper(&place.put("b.png", &write(&clear.into(), &About::default(), ImageFormat::Png, 80).unwrap())).unwrap();
        let made = image::load_from_memory(&made).unwrap().to_rgb8();
        assert!(made.dimensions() == (30, 20) && made[(9, 9)].0.iter().all(|c| *c > 250));
        assert!(for_paper(&place.put("c.heic", &HEIC[..300])).is_none());
    }

    #[test]
    fn icons() {
        let place = Place::new("icon");
        let file = place.put("a.png", &write(&photo(300, 150), &About::default(), ImageFormat::Png, 80).unwrap());
        let (_, path) = place.run(&file, &wanted(Some("ico"))).unwrap();
        let bytes = fs::read(&path).unwrap();
        assert_eq!((path.extension().unwrap().to_str(), bytes[4]), (Some("ico"), 7));
        let made = image::load_from_memory(&bytes).unwrap().to_rgba8();
        assert_eq!((made.dimensions(), made[(5, 5)][3]), ((256, 256), 0));
        assert!(made[(20, 128)][0] > 170 && made[(230, 128)][2] > 170);
        let file = place.put("b.ico", &bytes);
        let made = image::open(place.run(&file, &wanted(Some("jpg"))).unwrap().1).unwrap().to_rgb8();
        assert!(made.dimensions() == (256, 256) && made[(5, 5)].0.iter().all(|c| *c > 245));
        assert_eq!(fs::read(place.run(&file, &wanted(None)).unwrap().1).unwrap(), bytes);
        // A small and thin one is not made larger.
        assert_eq!(icon(&photo(10, 1)).iter().map(|p| p.width()).collect::<Vec<_>>(), [16]);
    }

    /// A HEIC of 4 tiles, made with x265 and turned by its file: red on top, blue at the bottom.
    const HEIC: &[u8] = include_bytes!("../test/turned.heic");
    const AVIF: &[u8] = include_bytes!("../test/half-clear.avif");

    #[test]
    fn photos_of_phones() {
        let place = Place::new("heic");
        let file = place.put("IMG_1.HEIC", HEIC);
        for to in ["jpg", "png", "webp", "tiff", "bmp", "gif", "ico"] {
            let (made, path) = place.run(&file, &wanted(Some(to))).unwrap_or_else(|e| panic!("{to}: {e}"));
            let bytes = fs::read(path).unwrap();
            let kind = image::guess_format(&bytes).unwrap();
            let picture = read(&bytes, kind).unwrap().0.to_rgb8();
            assert_eq!(made.note, None);
            if to == "ico" {
                continue;
            }
            assert_eq!(picture.dimensions(), (400, 600), "{to}");
            assert!(picture[(200, 20)][0] > 200 && picture[(200, 20)][2] < 60 && picture[(200, 580)][2] > 200, "{to}: {:?}", picture[(200, 20)]);
            if ["jpg", "png", "webp"].contains(&to) {
                let mut decoder = ImageReader::with_format(Cursor::new(&bytes), kind).into_decoder().unwrap();
                assert_eq!(decoder.orientation().unwrap(), Orientation::NoTransforms, "{to}");
                assert!(decoder.exif_metadata().unwrap().unwrap().windows(5).any(|w| w == b"Apple"), "{to}");
            }
        }
        // The same format: as it is when that will do, and otherwise a JPG.
        let (made, path) = place.run(&file, &wanted(None)).unwrap();
        assert_eq!((made.note, path.file_name().unwrap().to_str(), fs::read(&path).unwrap() == HEIC), (None, Some("IMG_1.HEIC"), true));
        let (made, path) = place.run(&file, &Wanted { side: Some(300), ..wanted(None) }).unwrap();
        assert_eq!((made.note, path.file_name().unwrap().to_str(), image::image_dimensions(&path).unwrap()), (Some(OTHER_KIND), Some("IMG_1.jpg"), (200, 300)));
        // Some phones name a JPG like this.
        let file = place.put("b.heic", &write(&photo(20, 20), &About::default(), ImageFormat::Jpeg, 80).unwrap());
        assert_eq!(place.run(&file, &wanted(None)).unwrap().1.file_name().unwrap(), "b.jpg");
    }

    #[test]
    fn avif() {
        let place = Place::new("avif");
        let file = place.put("a.avif", AVIF);
        let made = image::open(place.run(&file, &wanted(Some("png"))).unwrap().1).unwrap().to_rgba8();
        assert_eq!((made.dimensions(), made[(10, 50)][3]), ((200, 100), 0));
        assert!(made[(180, 50)][1] > 200 && made[(180, 50)][3] == 255);
        let (made, path) = place.run(&file, &Wanted { side: Some(100), ..wanted(None) }).unwrap();
        assert_eq!((made.note, path.file_name().unwrap().to_str()), (Some(OTHER_KIND), Some("a.webp")));
        assert_eq!(image::open(path).unwrap().to_rgba8()[(5, 25)][3], 0);
    }

    #[test]
    fn damaged_phone_photos_only_fail() {
        let place = Place::new("broken");
        let mut seed = 5usize;
        for (name, good) in [("a.heic", HEIC), ("a.avif", AVIF)] {
            for cut in [10, 40, 300, good.len() / 2, good.len() - 9] {
                let _ = place.run(&place.put(name, &good[..cut]), &wanted(Some("jpg")));
            }
            for _ in 0..150 {
                let mut bad = good.to_vec();
                for _ in 0..6 {
                    seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                    let at = (seed >> 24) % if seed & 1024 == 0 { 1500.min(bad.len()) } else { bad.len() };
                    bad[at] = (seed >> 16) as u8;
                }
                let file = place.put(name, &bad);
                // It may work, or say so. It may not close the app.
                let _ = all(&[file], &wanted(Some("jpg")), &place.0.join("out"), &AtomicBool::new(false), |_| {});
                let _ = heif::preview(&bad, 320);
            }
        }
        assert_eq!(place.run(&place.put("b.heic", &HEIC[..300]), &wanted(Some("jpg"))).err(), Some(DAMAGED));
    }

    #[test]
    fn many_at_once_with_a_damaged_one() {
        let place = Place::new("many");
        let good = write(&photo(50, 50), &About::default(), ImageFormat::Png, 80).unwrap();
        let mut files: Vec<_> = (0..20).map(|n| place.put(&format!("{n}.png"), &good)).collect();
        files[7] = place.put("7.png", &good[..good.len() / 2]);
        files[9] = place.0.join("gone.png");
        // Two that would get the same name.
        files.push(place.put("0.bmp", &write(&photo(9, 9), &About::default(), ImageFormat::Bmp, 80).unwrap()));
        let told = Mutex::new(Vec::new());
        let done = all(&files, &wanted(Some("jpg")), &place.0.join("out"), &AtomicBool::new(false), |n| told.lock().unwrap().push(n));
        assert_eq!((done.made, done.failed.len(), done.stopped), (19, 2, false));
        assert_eq!((done.failed[0].name.as_str(), done.failed[0].text), ("7.png", DAMAGED));
        assert_eq!(fs::read_dir(place.0.join("out")).unwrap().count(), 19);
        assert!(place.0.join("out/0 2.jpg").exists());
        assert_eq!(told.into_inner().unwrap().len(), 21);
        let none = all(&files, &wanted(Some("jpg")), &place.0.join("out"), &AtomicBool::new(true), |_| {});
        assert_eq!((none.made, none.stopped), (0, true));
    }

    #[test]
    fn makes_what_the_page_cannot() {
        let white = empty(30, 20).unwrap();
        assert!(from_page(&white, "png").unwrap().is_none() && from_page(&white, "exe").is_err());
        for end in ["bmp", "gif", "tif", "tiff"] {
            let made = from_page(&white, end).unwrap().unwrap();
            let (picture, _) = read(&made, ImageFormat::from_extension(end).unwrap()).unwrap();
            assert_eq!((picture.width(), picture.height(), picture.to_rgb8()[(3, 3)]), (30, 20, image::Rgb([255; 3])), "{end}");
        }
    }
}
