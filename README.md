# Metawipe

A client-side metadata inspector and lossless scrubber for JPEG, PNG, WebP, and PDF files.

Metawipe parses and filters file binaries directly in the browser without re-encoding pixels or uploading files to a server. Every cleaned file is re-scanned immediately after stripping so you can verify zero tracking tags remain.

## Features

- **Lossless binary stripping** — Removes metadata segments directly from file buffers rather than redrawing images onto a `<canvas>`.
- **Deep inspection** — Inspects EXIF, GPS coordinates (with map lookup), XMP, IPTC, JPEG comments, PNG text chunks, PDF Info dictionaries, and embedded XMP streams.
- **Technical & structural breakdown** — Displays dimensions, encoding mode, chroma subsampling, bit depth, color profiles, magic bytes, SHA-256 checksums, and raw binary segment offsets.
- **Before & after verification** — Re-scans the scrubbed output automatically and lets you toggle between original and cleaned states.
- **Batch workflow** — Supports drag-and-drop, `Ctrl+V` clipboard paste, multi-file cleaning, JSON report export, and single-click `.zip` downloads.
- **Orientation preservation** — Retains a minimal orientation tag on rotated JPEGs so portrait photos stay upright without pixel re-encoding.
- **Zero network transfers** — Runs entirely in your browser tab; verifiable via DevTools Network tab or offline mode.

## Format Behavior

| Format | Stripped | Preserved |
| :--- | :--- | :--- |
| **JPEG** | `APP1` (EXIF/XMP), `APP13` (IPTC), `COM`, vendor `APP` blocks | Compressed image scan, `APP0` (JFIF), `APP2` (ICC profile), orientation |
| **PNG** | `eXIf`, `tEXt`, `zTXt`, `iTXt`, `tIME` | `IHDR`, `IDAT`, `IEND`, `tRNS`, color & gamma chunks |
| **WebP** | RIFF `EXIF` and `XMP ` chunks (updates `VP8X` flags) | `VP8` / `VP8L` image frames, alpha channel, ICC profile |
| **PDF** | `/Info` dictionary fields and catalog `/Metadata` XMP stream | Pages, fonts, vector graphics, and layout |

## Stack

- **UI:** React, TypeScript, Vite, Lucide Icons
- **Inspection & Processing:** Custom binary parsers (`DataView` / `Uint8Array`), `exifr`, `pdf-lib`, `jszip`