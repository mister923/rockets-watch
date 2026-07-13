/**
 * ffmpeg.mjs — thin promise wrappers around ffmpeg/ffprobe.
 */
import { execFile } from 'node:child_process';

export function run(cmd, args, { quiet = true } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(`${cmd} ${args.join(' ')}\n${stderr?.slice(-2000)}`));
      } else {
        if (!quiet && stderr) console.error(stderr);
        resolve({ stdout, stderr });
      }
    });
  });
}

export const ffmpeg = (args, opts) => run('ffmpeg', ['-hide_banner', '-y', ...args], opts);

export async function probeDuration(file) {
  const { stdout } = await run('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    file,
  ]);
  const dur = parseFloat(stdout.trim());
  if (!Number.isFinite(dur)) throw new Error(`ffprobe: no duration for ${file}`);
  return dur;
}

export async function probeStream(file) {
  const { stdout } = await run('ffprobe', [
    '-v', 'error',
    '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels',
    '-of', 'json',
    file,
  ]);
  return JSON.parse(stdout).streams ?? [];
}
