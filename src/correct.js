// Light, color and red eyes: the work on the dots themselves. Nothing here knows about the page.
const lightness = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b
const table = (make) => Uint8ClampedArray.from({ length: 256 }, (_, v) => make(v / 255) * 255)

// What the sliders mean, each from -100 to 100. Brightness bends the middle, so that black and white stay.
function lightTables({ brightness, contrast, warmth }) {
  const bend = 2 ** (-brightness / 100)
  const spread = contrast < 0 ? 1 + contrast / 125 : 1 + contrast / 80
  const make = (gain) => table((v) => 0.5 + (Math.min(1, v * gain) ** bend - 0.5) * spread)
  return [make(1 + warmth / 500), make(1), make(1 - warmth / 500)]
}

// Changes the dots in place: three tables, and how strong the colors are (1 is as they were, 0 is gray).
function recolor(dots, [red, green, blue], strength) {
  for (let i = 0; i < dots.length; i += 4) {
    const r = red[dots[i]], g = green[dots[i + 1]], b = blue[dots[i + 2]]
    if (strength === 1) {
      dots[i] = r
      dots[i + 1] = g
      dots[i + 2] = b
    } else {
      const gray = lightness(r, g, b)
      dots[i] = gray + (r - gray) * strength
      dots[i + 1] = gray + (g - gray) * strength
      dots[i + 2] = gray + (b - gray) * strength
    }
  }
}

// Finds what a dull or tinted picture needs. Gives its tables, or null when it is fine already.
function autoTables(dots) {
  const counts = [0, 1, 2, 3].map(() => new Uint32Array(256)) // Red, green, blue, lightness.
  let all = 0
  for (let i = 0; i < dots.length; i += 4) {
    if (dots[i + 3] < 128) continue
    counts[0][dots[i]]++
    counts[1][dots[i + 1]]++
    counts[2][dots[i + 2]]++
    counts[3][Math.round(lightness(dots[i], dots[i + 1], dots[i + 2]))]++
    all++
  }
  // The darkest and the lightest, without the few dots at the very ends.
  const ends = counts.map((count) => {
    const few = all * 0.005
    let low = 0, high = 255
    for (let sum = count[0]; sum <= few && low < 255; sum += count[++low]);
    for (let sum = count[255]; sum <= few && high > 0; sum += count[--high]);
    return [low, high]
  })
  const [darkest, lightest] = ends[3]
  if (!all || lightest - darkest < 10) return null // One plain color.
  const lows = ends.slice(0, 3).map(([low]) => low), highs = ends.slice(0, 3).map(([, high]) => high)
  const all3 = [Math.min(...lows), Math.max(...highs)]
  // A small difference between the colors is a tint, and each color gets its own range. A large one is
  // how the picture is meant to be, such as a sunset, and all three share one range.
  const apart = Math.max(Math.max(...lows) - all3[0], all3[1] - Math.min(...highs))
  const tint = 0.85 * Math.min(1, Math.max(0, (100 - apart) / 50))
  const range = ends.slice(0, 3).map(([low, high]) => {
    const from = low * tint + all3[0] * (1 - tint), to = high * tint + all3[1] * (1 - tint)
    // Not more than three times the contrast, or noise becomes visible.
    const middle = (from + to) / 2, half = Math.max((to - from) / 2, 255 / 6)
    return [Math.max(0, middle - half) / 255, Math.min(255, middle + half) / 255]
  })
  const stretch = (v, [from, to]) => Math.min(1, Math.max(0, (v - from) / (to - from)))
  const own = [0, 1, 2].reduce(([from, to], n) => [from + range[n][0] / 3, to + range[n][1] / 3], [0, 0])
  let sum = 0
  counts[3].forEach((n, v) => { sum += n * stretch(v / 255, own) })
  // Dark pictures get lighter in the middle, and pale ones darker, but only a little.
  const mean = Math.min(0.95, Math.max(0.05, sum / all))
  // Strong colors would turn pale, so there it does less.
  const most = 0.1 + 0.15 * tint
  const bend = Math.min(1 + most, Math.max(1 - most, Math.log(0.47) / Math.log(mean)))
  const tables = range.map((r) => table((v) => stretch(v, r) ** bend))
  const change = Math.max(...tables.map((t, n) => t.reduce((most, to, v) => (counts[n][v] ? Math.max(most, Math.abs(to - v)) : most), 0)))
  return change > 4 ? tables : null
}

// Looks for a red eye around the middle of a square of dots, not farther than `near` from it.
// Takes the red out of the dots in place, and gives whether there was one.
function fixRedEye(dots, side, near) {
  // From 0 for skin to 1 for a clearly red dot.
  const redness = (i) => {
    const other = Math.max(1, (dots[i + 1] + dots[i + 2]) / 2)
    return dots[i] < 60 || dots[i] < dots[i + 1] * 1.4 ? 0 : Math.min(1, Math.max(0, (dots[i] / other - 1.5) / 0.4))
  }
  const middle = (side - 1) / 2
  let start = -1, closest = near + 1
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const far = Math.hypot(x - middle, y - middle)
      if (far < closest && redness((y * side + x) * 4) >= 0.8) {
        closest = far
        start = y * side + x
      }
    }
  }
  if (start < 0) return false
  // Everything red that hangs together with it.
  const found = new Uint8Array(side * side)
  const list = [start]
  found[start] = 1
  for (let n = 0; n < list.length; n++) {
    const x = list[n] % side, y = Math.floor(list[n] / side)
    // It goes on past the square, so it is something larger than an eye, such as a red shirt.
    if (!x || !y || x === side - 1 || y === side - 1) return false
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const to = (y + dy) * side + x + dx
        if (!found[to] && redness(to * 4) > 0.1) {
          found[to] = 1
          list.push(to)
        }
      }
    }
  }
  if (list.length < 4) return false
  // An eye is about as wide as it is high. Lips are not.
  const size = (places) => places.reduce((most, v) => Math.max(most, v), 0) - places.reduce((least, v) => Math.min(least, v), side) + 1
  const wide = size(list.map((n) => n % side)), high = size(list.map((n) => Math.floor(n / side)))
  if (Math.max(wide, high) > 2.2 * Math.min(wide, high)) return false
  for (const n of list) {
    const i = n * 4
    dots[i] += ((dots[i + 1] + dots[i + 2]) / 2 - dots[i]) * redness(i)
  }
  return true
}
