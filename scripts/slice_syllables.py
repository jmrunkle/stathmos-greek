# /// script
# requires-python = ">=3.10"
# dependencies = [
#   "pydub>=0.25.1",
#   "audioop-lts>=0.2.1; python_version >= '3.13'",
# ]
# ///
"""
Stathmos — Local Greek Syllable Audio Slicer & Normalizer

Slices a raw syllable reading session MP3 into normalized mono 44.1 kHz
AAC (.m4a) clips using section timestamps in scripts/syllable_windows.json,
routes short noise spikes, long narration, and alternate takes into
assets/audio/blends/_review/, and generates scripts/review_blends.html.

Usage:
  uv run scripts/slice_syllables.py
  python scripts/slice_syllables.py --input "C:\\path\\to\\raw.mp3"
"""

from __future__ import annotations

import argparse
import html
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

DEFAULT_INPUT = r"C:\Users\jmrun\Downloads\greek_syllables_raw.mp3"
DEFAULT_OUTPUT = "./assets/audio/blends"
DEFAULT_WINDOWS = "./scripts/syllable_windows.json"
DEFAULT_REVIEW_HTML = "./scripts/review_blends.html"

MIN_CLIP_MS = 180
MAX_CLIP_MS = 2200
KEEP_SILENCE_MS = 120


def ensure_ffmpeg() -> str:
    ffmpeg_path = shutil.which("ffmpeg")
    if not ffmpeg_path:
        print(
            "ERROR: ffmpeg was not found on PATH.\n"
            "Install it on Windows with:\n"
            "  winget install Gyan.FFmpeg\n"
            "or download from https://www.gyan.dev/ffmpeg/builds/ and add bin/ to PATH.",
            file=sys.stderr,
        )
        sys.exit(1)
    return ffmpeg_path


def import_pydub():
    try:
        from pydub import AudioSegment
        from pydub.silence import split_on_silence
    except ModuleNotFoundError as exc:
        print(
            f"ERROR: Missing Python audio dependency ({exc}).\n"
            "Run with uv (recommended on Python 3.13+):\n"
            "  uv run scripts/slice_syllables.py\n"
            "Or install manually:\n"
            "  pip install pydub audioop-lts",
            file=sys.stderr,
        )
        sys.exit(1)
    return AudioSegment, split_on_silence


def parse_timestamp_ms(ts: str) -> int:
    parts = [float(p) for p in ts.strip().split(":")]
    if len(parts) == 3:
        h, m, s = parts
        return int(round((h * 3600 + m * 60 + s) * 1000))
    if len(parts) == 2:
        m, s = parts
        return int(round((m * 60 + s) * 1000))
    return int(round(parts[0] * 1000))


def expected_targets(section: dict, vowels: list[str], vowel_glyphs: dict[str, str]) -> list[tuple[str, str]]:
    sid = section["id"]
    kind = section["kind"]
    glyph = section.get("glyph", "")
    targets: list[tuple[str, str]] = []
    for v in vowels:
        vg = vowel_glyphs.get(v, v)
        if kind == "vowel":
            targets.append((f"{v}.m4a", vg))
        elif kind == "vc_final":
            targets.append((f"{v}_sigma_final.m4a", f"{vg}ς"))
        else:
            targets.append((f"{sid}_{v}.m4a", f"{glyph}{vg}"))
    return targets


def export_normalized_m4a(segment, dest_path: Path, ffmpeg_path: str) -> None:
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp_wav = Path(tmp.name)
    try:
        segment.export(str(tmp_wav), format="wav")
        cmd = [
            ffmpeg_path,
            "-y",
            "-loglevel", "error",
            "-i", str(tmp_wav),
            "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
            "-ac", "1",
            "-ar", "44100",
            "-c:a", "aac",
            "-b:a", "64k",
            "-movflags", "+faststart",
            str(dest_path),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"ffmpeg failed on {dest_path.name}: {res.stderr.strip()}")
    finally:
        if tmp_wav.exists():
            tmp_wav.unlink(missing_ok=True)


def rel_href(from_file: Path, to_file: Path) -> str:
    return Path(os.path.relpath(to_file.resolve(), from_file.resolve().parent)).as_posix()


def build_review_html(review_path: Path, results: list[dict], args: argparse.Namespace) -> None:
    total_expected = sum(r["expected"] for r in results)
    total_valid = sum(r["valid_count"] for r in results)
    total_exported = sum(len(r["primary_clips"]) for r in results)
    total_review = sum(len(r["review_clips"]) for r in results)

    sections_html: list[str] = []
    for r in results:
        status_cls = "ok" if r["status"] == "OK" else ("doubled" if r["status"] == "DOUBLED" else "warn")
        rows = []
        for c in r["primary_clips"]:
            src = rel_href(review_path, Path(c["path"]))
            rows.append(
                f'<div class="clip-card">'
                f'  <div class="clip-top"><span class="greek">{html.escape(c["greek"])}</span>'
                f'  <span class="dur">{c["duration_ms"]} ms</span></div>'
                f'  <div class="fname">{html.escape(c["filename"])}</div>'
                f'  <audio controls preload="none" src="{html.escape(src)}"></audio>'
                f'</div>'
            )

        review_block = ""
        if r["review_clips"]:
            r_items = []
            for rc in r["review_clips"]:
                src = rel_href(review_path, Path(rc["path"]))
                r_items.append(
                    f'<div class="clip-card clip-review">'
                    f'  <div class="clip-top"><span class="tag">{html.escape(rc["reason"])}</span>'
                    f'  <span class="dur">{rc["duration_ms"]} ms</span></div>'
                    f'  <div class="fname">{html.escape(rc["filename"])}</div>'
                    f'  <audio controls preload="none" src="{html.escape(src)}"></audio>'
                    f'</div>'
                )
            review_block = (
                f'<details class="review-details">'
                f'<summary>_review/ clips ({len(r["review_clips"])} discarded or alternate takes)</summary>'
                f'<div class="clip-grid">{"".join(r_items)}</div>'
                f'</details>'
            )

        note_html = f'<p class="note">{html.escape(r["note"])}</p>' if r["note"] else ""
        sections_html.append(
            f'<section class="sec">'
            f'  <div class="sec-head">'
            f'    <h2>{html.escape(r["label"])} <small>{html.escape(r["start"])} – {html.escape(r["end"])}</small></h2>'
            f'    <div class="badges">'
            f'      <span class="badge">Valid: {r["valid_count"]} / Expected: {r["expected"]}</span>'
            f'      <span class="badge badge-{status_cls}">{html.escape(r["status"])}</span>'
            f'    </div>'
            f'  </div>'
            f'  {note_html}'
            f'  <div class="clip-grid">{"".join(rows)}</div>'
            f'  {review_block}'
            f'</section>'
        )

    doc = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Stathmos — Syllable Audio Review Sheet</title>
<style>
  body {{ font-family: Inter, -apple-system, sans-serif; background: #F8F5EE; color: #1D2530; margin: 0; padding: 24px; }}
  h1 {{ font-family: Georgia, serif; color: #14365D; margin: 0 0 6px; }}
  .summary {{ color: #566373; font-size: 0.92rem; margin-bottom: 24px; }}
  .sec {{ background: #FFFDF8; border: 1px solid #DDD6C8; border-radius: 14px; padding: 16px 18px; margin-bottom: 16px; }}
  .sec-head {{ display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px; }}
  .sec-head h2 {{ margin: 0; font-size: 1.15rem; color: #14365D; }}
  .sec-head small {{ color: #566373; font-weight: 400; margin-left: 8px; }}
  .badges {{ display: flex; gap: 6px; flex-wrap: wrap; }}
  .badge {{ font-size: 0.75rem; font-weight: 600; padding: 3px 10px; border-radius: 999px; background: #EFEAE0; color: #14365D; }}
  .badge-ok {{ background: #E2F3EF; color: #125C4E; }}
  .badge-doubled {{ background: #FDF5DF; color: #7A5406; }}
  .badge-warn {{ background: #F9EBE4; color: #A94522; }}
  .note {{ margin: 0 0 10px; font-size: 0.85rem; color: #7A5406; }}
  .clip-grid {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; }}
  .clip-card {{ background: #F8F5EE; border: 1px solid #DDD6C8; border-radius: 10px; padding: 10px; }}
  .clip-review {{ background: #FBF4E1; border-color: #E5CE8F; }}
  .clip-top {{ display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 2px; }}
  .greek {{ font-family: "Gentium Plus", Georgia, serif; font-size: 1.35rem; color: #14365D; font-weight: 700; }}
  .dur {{ font-size: 0.76rem; color: #566373; font-variant-numeric: tabular-nums; }}
  .fname {{ font-size: 0.72rem; color: #566373; font-family: ui-monospace, monospace; margin-bottom: 6px; word-break: break-all; }}
  .tag {{ font-size: 0.72rem; font-weight: 700; color: #7A5406; text-transform: uppercase; }}
  audio {{ width: 100%; height: 32px; }}
  .review-details {{ margin-top: 12px; border-top: 1px solid #DDD6C8; padding-top: 8px; }}
  summary {{ cursor: pointer; font-size: 0.84rem; font-weight: 600; color: #566373; margin-bottom: 8px; }}
</style>
</head>
<body>
  <h1>Stathmos — Syllable Audio Review Sheet</h1>
  <p class="summary">
    Input: <code>{html.escape(str(args.input))}</code> ·
    Settings: min silence {args.min_silence_ms} ms, threshold {args.silence_thresh_db} dBFS, keep_silence {KEEP_SILENCE_MS} ms ·
    Expected: <strong>{total_expected}</strong> · Valid detected: <strong>{total_valid}</strong> ·
    Exported primary: <strong>{total_exported}</strong> · In <code>_review/</code>: <strong>{total_review}</strong>
  </p>
  {"".join(sections_html)}
</body>
</html>
"""
    review_path.parent.mkdir(parents=True, exist_ok=True)
    review_path.write_text(doc, encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Slice raw Greek syllable recording into normalized .m4a clips.")
    parser.add_argument("--input", default=DEFAULT_INPUT, help="Path to raw MP3 recording.")
    parser.add_argument("--output", default=DEFAULT_OUTPUT, help="Output directory for .m4a clips.")
    parser.add_argument("--windows", default=DEFAULT_WINDOWS, help="Path to syllable_windows.json config.")
    parser.add_argument("--review-html", default=DEFAULT_REVIEW_HTML, help="Path to output HTML review sheet.")
    parser.add_argument("--min-silence-ms", type=int, default=450, help="Minimum silence length to split on (ms).")
    parser.add_argument("--silence-thresh-db", type=float, default=-35.0, help="Silence threshold in dBFS.")
    parser.add_argument("--keep-all-takes", action="store_true", help="Keep alternate takes in output dir with _takeN suffix.")
    args = parser.parse_args()

    ffmpeg_path = ensure_ffmpeg()
    AudioSegment, split_on_silence = import_pydub()

    input_path = Path(args.input)
    if not input_path.exists():
        print(f"ERROR: Input file not found: {input_path}", file=sys.stderr)
        return 1

    windows_path = Path(args.windows)
    if not windows_path.exists():
        print(f"ERROR: Windows config not found: {windows_path}", file=sys.stderr)
        return 1

    config = json.loads(windows_path.read_text(encoding="utf-8"))
    vowels = config["vowels"]
    vowel_glyphs = config.get("vowel_glyphs", {})
    sections = config["sections"]

    output_dir = Path(args.output)
    review_dir = output_dir / "_review"
    output_dir.mkdir(parents=True, exist_ok=True)
    if review_dir.exists():
        shutil.rmtree(review_dir)
    review_dir.mkdir(parents=True, exist_ok=True)

    print(f"Loading {input_path} ...")
    audio = AudioSegment.from_file(str(input_path))
    print(f"Loaded {len(audio) / 1000:.1f}s ({audio.channels}ch, {audio.frame_rate} Hz)\n")

    results: list[dict] = []

    for section in sections:
        sid = section["id"]
        label = section["label"]
        start_ms = parse_timestamp_ms(section["start"])
        end_ms = parse_timestamp_ms(section["end"])
        min_sil = int(section.get("min_silence_ms", args.min_silence_ms))
        thresh = float(section.get("silence_thresh_db", args.silence_thresh_db))
        targets = expected_targets(section, vowels, vowel_glyphs)
        expected = int(section.get("expected", len(targets)))

        subwindows = section.get("subwindows")
        if subwindows:
            valid_chunks = []
            review_clips = []
            primary_clips = []
            raw_count = 0
            for sw in subwindows:
                v_id = sw["vowel"]
                vg = vowel_glyphs.get(v_id, v_id)
                sw_audio = audio[parse_timestamp_ms(sw["start"]):parse_timestamp_ms(sw["end"])]
                sw_chunks = split_on_silence(
                    sw_audio,
                    min_silence_len=min_sil,
                    silence_thresh=thresh,
                    keep_silence=KEEP_SILENCE_MS,
                )
                raw_count += len(sw_chunks)
                good = [c for c in sw_chunks if MIN_CLIP_MS <= len(c) <= MAX_CLIP_MS]
                if not good:
                    continue
                # Pick last valid take as primary; send alternates to _review/
                chosen = good[-1]
                fname = f"{v_id}.m4a"
                dest = output_dir / fname
                export_normalized_m4a(chosen, dest, ffmpeg_path)
                primary_clips.append({"filename": fname, "greek": vg, "path": str(dest), "duration_ms": len(chosen)})
                valid_chunks.append(chosen)
                for idx, alt in enumerate(good[:-1], start=1):
                    alt_name = f"{v_id}_take{idx}_alt.m4a"
                    alt_dest = (output_dir if args.keep_all_takes else review_dir) / alt_name
                    export_normalized_m4a(alt, alt_dest, ffmpeg_path)
                    review_clips.append({"filename": alt_name, "path": str(alt_dest), "duration_ms": len(alt), "reason": f"take {idx} alt"})

            status = "OK" if len(primary_clips) == expected else "NEEDS REVIEW"
            note = "Extracted via per-vowel subwindows (alternates saved in _review/)." if review_clips else ""
            results.append({
                "id": sid,
                "label": label,
                "start": section["start"],
                "end": section["end"],
                "expected": expected,
                "valid_count": len(valid_chunks),
                "raw_count": raw_count,
                "status": status,
                "note": note,
                "primary_clips": primary_clips,
                "review_clips": review_clips,
            })
            print(f"  {label:<22} expected={expected}  valid={len(valid_chunks):<2}  raw={raw_count:<2}  _review={len(review_clips):<2}  [{status}]")
            continue

        sec_audio = audio[start_ms:end_ms]
        raw_chunks = split_on_silence(
            sec_audio,
            min_silence_len=min_sil,
            silence_thresh=thresh,
            keep_silence=KEEP_SILENCE_MS,
        )

        valid_chunks = []
        review_clips = []
        discard_idx = 0

        for chunk in raw_chunks:
            dur = len(chunk)
            if dur < MIN_CLIP_MS:
                discard_idx += 1
                fname = f"{sid}_short_{discard_idx:02d}_{dur}ms.m4a"
                dest = review_dir / fname
                export_normalized_m4a(chunk, dest, ffmpeg_path)
                review_clips.append({"filename": fname, "path": str(dest), "duration_ms": dur, "reason": "short noise"})
            elif dur > MAX_CLIP_MS:
                discard_idx += 1
                fname = f"{sid}_long_{discard_idx:02d}_{dur}ms.m4a"
                dest = review_dir / fname
                export_normalized_m4a(chunk, dest, ffmpeg_path)
                review_clips.append({"filename": fname, "path": str(dest), "duration_ms": dur, "reason": "long phrase"})
            else:
                valid_chunks.append(chunk)

        primary_clips = []
        note = ""
        status = "OK"

        if len(valid_chunks) == expected:
            for (fname, greek), chunk in zip(targets, valid_chunks):
                dest = output_dir / fname
                export_normalized_m4a(chunk, dest, ffmpeg_path)
                primary_clips.append({"filename": fname, "greek": greek, "path": str(dest), "duration_ms": len(chunk)})
            status = "OK"
        elif len(valid_chunks) == 2 * expected:
            status = "DOUBLED"
            note = f"Detected {len(valid_chunks)} takes (2x {expected}); paired consecutively and exported take 2 as primary."
            for i, (fname, greek) in enumerate(targets):
                take1 = valid_chunks[2 * i]
                take2 = valid_chunks[2 * i + 1]
                dest = output_dir / fname
                export_normalized_m4a(take2, dest, ffmpeg_path)
                primary_clips.append({"filename": fname, "greek": greek, "path": str(dest), "duration_ms": len(take2)})

                stem = Path(fname).stem
                if args.keep_all_takes:
                    alt_name = f"{stem}_take1.m4a"
                    alt_dest = output_dir / alt_name
                else:
                    alt_name = f"{stem}_take1_alt.m4a"
                    alt_dest = review_dir / alt_name
                export_normalized_m4a(take1, alt_dest, ffmpeg_path)
                review_clips.append({"filename": alt_name, "path": str(alt_dest), "duration_ms": len(take1), "reason": "take 1 alt"})
        else:
            status = "NEEDS REVIEW"
            if len(valid_chunks) < expected:
                note = f"Only {len(valid_chunks)} valid clips detected (expected {expected}). Check timestamps or lower threshold."
            else:
                note = f"{len(valid_chunks)} valid clips detected (expected {expected}); extras saved to _review/."
            for i, chunk in enumerate(valid_chunks):
                if i < len(targets):
                    fname, greek = targets[i]
                    dest = output_dir / fname
                    export_normalized_m4a(chunk, dest, ffmpeg_path)
                    primary_clips.append({"filename": fname, "greek": greek, "path": str(dest), "duration_ms": len(chunk)})
                else:
                    extra_name = f"{sid}_extra_{i + 1:02d}_{len(chunk)}ms.m4a"
                    extra_dest = review_dir / extra_name
                    export_normalized_m4a(chunk, extra_dest, ffmpeg_path)
                    review_clips.append({"filename": extra_name, "path": str(extra_dest), "duration_ms": len(chunk), "reason": "extra clip"})

        results.append({
            "id": sid,
            "label": label,
            "start": section["start"],
            "end": section["end"],
            "expected": expected,
            "valid_count": len(valid_chunks),
            "raw_count": len(raw_chunks),
            "status": status,
            "note": note,
            "primary_clips": primary_clips,
            "review_clips": review_clips,
        })
        print(f"  {label:<22} expected={expected}  valid={len(valid_chunks):<2}  raw={len(raw_chunks):<2}  _review={len(review_clips):<2}  [{status}]")

    review_path = Path(args.review_html)
    build_review_html(review_path, results, args)

    flagged = [r for r in results if r["status"] != "OK"]
    print("\n=== SUMMARY ===")
    print(f"{'Section':<22} {'Expected':>8} {'Detected':>8} {'Review':>7}  Status")
    print("-" * 64)
    for r in results:
        print(f"{r['label']:<22} {r['expected']:>8} {r['valid_count']:>8} {len(r['review_clips']):>7}  {r['status']}")
    print("-" * 64)
    total_exp = sum(r["expected"] for r in results)
    total_pri = sum(len(r["primary_clips"]) for r in results)
    print(f"{'TOTAL':<22} {total_exp:>8} {total_pri:>8} {sum(len(r['review_clips']) for r in results):>7}")
    print(f"\nReview sheet written to: {review_path}")
    if flagged:
        print(f"Sections flagged (doubled or mismatch): {', '.join(r['id'] for r in flagged)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
