// Encodes the recorded frames + narration into the final MP4, frame-accurately.
// Usage: node encode-video.js <workDir> <narrationDir> <out.mp4>
//   <workDir>/frames.txt and cues.json come from frontend/e2e/deliverables/record-demo.ts
//   <narrationDir>/<id>.wav come from tools/tts
// Frames are snapped to an exact 25 fps timeline first: ffmpeg's image concat stretches frames shorter than 1/25 s,
// which would otherwise make the video longer than real time and drift the narration out of sync.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const [work, narrationDir, out] = process.argv.slice(2);
const FPS = 25, STEP = 1 / FPS;

// 1. rebuild frame times from frames.txt (file + duration pairs)
const lines = fs.readFileSync(path.join(work, 'frames.txt'), 'utf8').split('\n');
const frames = [];
let t = 0;
for (let i = 0; i < lines.length; i++) {
  const m = lines[i].match(/^file '(.+)'$/);
  if (!m) continue;
  const d = (lines[i + 1] || '').match(/^duration ([\d.]+)$/);
  frames.push({ file: m[1], t });
  if (d) t += Number(d[1]);
}
const total = t + 1.0;
// 2. snap to the 25 fps grid (keep the latest frame per slot)
const slots = new Map();
for (const f of frames) slots.set(Math.round(f.t / STEP), f.file);
const order = [...slots.keys()].sort((a, b) => a - b);
const lastSlot = Math.round(total / STEP);
const list = [];
order.forEach((slot, i) => {
  const next = i + 1 < order.length ? order[i + 1] : lastSlot;
  list.push(`file '${slots.get(slot)}'`, `duration ${((next - slot) * STEP).toFixed(4)}`);
});
list.push(`file '${slots.get(order[order.length - 1])}'`);
fs.writeFileSync(path.join(work, 'frames25.txt'), list.join('\n'));

// 3. narration: each line delayed to its cue
const cues = JSON.parse(fs.readFileSync(path.join(work, 'cues.json'), 'utf8'));
for (let i = 1; i < cues.length; i++) {
  if (cues[i].offset < cues[i - 1].offset + cues[i - 1].duration) throw new Error(`narration overlap: ${cues[i - 1].id} -> ${cues[i].id}`);
}
const args = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(work, 'frames25.txt')];
cues.forEach((c) => args.push('-i', path.join(narrationDir, `${c.id}.wav`)));
const parts = cues.map((c, i) => `[${i + 1}:a]aresample=48000,aformat=channel_layouts=mono,adelay=${Math.round(c.offset * 1000)}:all=1[a${i}]`);
const mix = cues.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${cues.length}:normalize=0:dropout_transition=0,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[aout]`;
args.push(
  '-filter_complex', [...parts, mix].join(';'),
  '-map', '0:v', '-map', '[aout]',
  '-vf', `fps=${FPS},scale=1920:1080:force_original_aspect_ratio=decrease:flags=lanczos:in_range=pc:out_range=tv,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x1e1b4b,format=yuv420p`,
  '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-profile:v', 'high', '-level', '4.1',
  '-c:a', 'aac', '-b:a', '192k', '-ac', '2',
  '-t', total.toFixed(3), '-movflags', '+faststart',
  '-metadata', 'title=Insight Reports - AI-Powered Insurance Reporting Dashboard (narrated demo)',
  out,
);
const r = spawnSync('ffmpeg', args, { stdio: 'inherit' });
if (r.status !== 0) process.exit(r.status || 1);
console.log(`encoded ${out}: ${total.toFixed(1)}s, ${order.length} distinct frames on a ${FPS} fps grid, ${cues.length} narration lines`);
