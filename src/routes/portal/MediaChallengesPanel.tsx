import { useState } from 'react';
import type { Team } from '../../eventData/types';
import { TeamSelfService, MediaService } from '../../eventData/services';
import { putFile } from '../../lib/fileStore';

/**
 * Optional media challenges (judged separately from the 1000-pt competition):
 * Team Video, Live Video and Best Photo. Team Video/Live Video capture a link
 * (team.videoSubmissionUrl / liveVideoUrl); Best Photo uploads an image.
 */
export function MediaChallengesPanel({ team }: { team: Team }) {
  const [video, setVideo] = useState(team.videoSubmissionUrl ?? '');
  const [live, setLive] = useState(team.liveVideoUrl ?? '');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const saveVideo = () => { TeamSelfService.updateProfile(team.id, { videoSubmissionUrl: video.trim() || undefined }); setMsg('Team Video link saved.'); };
  const saveLive = () => { TeamSelfService.updateProfile(team.id, { liveVideoUrl: live.trim() || undefined }); setMsg('Live Video link saved.'); };

  const onPhoto = async (file: File | null) => {
    if (!file) return;
    const err = MediaService.validate({ type: file.type, size: file.size });
    if (err) { window.alert(err); return; }
    setBusy(true);
    const stored = await putFile(file, file.name, 'image');
    if (stored) {
      MediaService.attach('team', team.id, 'other', stored.url, { fileName: file.name, mimeType: file.type, byteSize: file.size });
      setMsg('Best-photo entry uploaded.');
    }
    setBusy(false);
  };

  return (
    <>
      <section className="portal-card">
        <h2>Media challenges</h2>
        <p className="portal-help">Optional — judged separately from your 1000-pt competition score, with their own prizes. Enter any or all.</p>
      </section>

      <section className="portal-card">
        <h2>Team Video Challenge</h2>
        <p className="portal-help">A produced video telling your team's story. Paste an unlisted YouTube/Vimeo link.</p>
        <label className="portal-field"><span>Video link</span><input value={video} onChange={(e) => setVideo(e.target.value)} placeholder="https://youtu.be/…" /></label>
        <div className="portal-bar"><button className="portal-btn primary" onClick={saveVideo}>Save link</button>{team.videoSubmissionUrl && <span className="portal-pill ok">submitted</span>}</div>
      </section>

      <section className="portal-card">
        <h2>Live Video Challenge</h2>
        <p className="portal-help">Your live launch-day rocket video. Paste the link once uploaded.</p>
        <label className="portal-field"><span>Live video link</span><input value={live} onChange={(e) => setLive(e.target.value)} placeholder="https://…" /></label>
        <div className="portal-bar"><button className="portal-btn primary" onClick={saveLive}>Save link</button>{team.liveVideoUrl && <span className="portal-pill ok">submitted</span>}</div>
      </section>

      <section className="portal-card">
        <h2>Best Photo Challenge</h2>
        <p className="portal-help">Your best competition photo. Upload a high-resolution image (PNG/JPG).</p>
        <label className="portal-btn ghost" style={{ cursor: 'pointer', display: 'inline-block' }}>
          {busy ? 'Uploading…' : 'Upload photo'}
          <input type="file" accept="image/*" hidden onChange={(e) => void onPhoto(e.target.files?.[0] ?? null)} />
        </label>
      </section>

      {msg && <p className="portal-savemsg">{msg}</p>}
    </>
  );
}
