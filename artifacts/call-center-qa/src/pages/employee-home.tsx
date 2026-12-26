import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { analyzeRecording, deleteRecording, getListRecordingsQueryKey, type Recording } from '@workspace/api-client-react';
import { FileAudio, Play, RotateCw, Trash2 } from 'lucide-react';
import { Link } from 'wouter';
import { bi, Card, errorText, PageHead, serverText, t, type Lang } from '@/components/shared';
import { UploadZone } from '@/components/upload-zone';
import { formatDate, formatTime, noteText, progressText } from '@/lib/analysis';

export function EmployeeHome({ lang, recordings, notify }: { lang: Lang; recordings: Recording[]; notify: (s: string) => void }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState('');

  const act = async (id: string, work: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await work();
    } catch (err) {
      notify(serverText(errorText(err, bi(lang, 'That did not work. Please try again.', 'لم تنجح العملية. حاول مرة أخرى.')), lang));
    }
    await queryClient.invalidateQueries({ queryKey: getListRecordingsQueryKey() });
    setBusy('');
  };

  return (
    <div className="employee-home">
      <PageHead
        title={t('myCalls', lang)}
        subtitle={bi(lang, 'Upload a recording, start the analysis, then open the result.', 'ارفع التسجيل، ابدأ التحليل، ثم افتح النتيجة.')}
      />
      <UploadZone lang={lang} notify={notify} added={bi(lang, 'Uploaded. Press Start analysis when you are ready.', 'تم الرفع. اضغط ابدأ التحليل عندما تكون جاهزا.')} />
      <Card title={bi(lang, 'My recordings', 'تسجيلاتي')}>
        {recordings.length === 0 && <p className="empty">{bi(lang, 'No recordings yet.', 'لا توجد تسجيلات بعد.')}</p>}
        {recordings.map((r) => {
          const state = progressText(r, lang);
          const note = noteText(r, lang);
          const readable = r.status === 'Processed';
          const startable = r.status === 'Uploaded' || r.status === 'Failed' || (readable && !['done', 'speakers'].includes(r.stage));
          return (
            <div className="call-row" key={r.id} data-testid={`row-my-recording-${r.id}`}>
              <FileAudio size={18} color="#1672e8" />
              <div className="call-row-text">
                <strong><bdi>{r.fileName}</bdi></strong>
                <small>
                  {formatDate(r.createdAt, lang)}
                  {r.durationSec !== null && ` · ${formatTime(r.durationSec)}`}
                </small>
                {note && <small className="call-note">{note}</small>}
              </div>
              <span className={`badge ${state.color}`}>{state.text}</span>
              {startable && (
                <button className="btn btn-primary" disabled={busy === r.id} onClick={() => void act(r.id, () => analyzeRecording(r.id))} data-testid={`button-start-${r.id}`}>
                  {r.status === 'Uploaded' ? <><Play />{bi(lang, 'Start analysis', 'ابدأ التحليل')}</> : <><RotateCw />{bi(lang, 'Try again', 'حاول مرة أخرى')}</>}
                </button>
              )}
              {readable && (
                <Link className={`btn ${startable ? '' : 'btn-primary'}`} href={`/calls/${r.id}`} data-testid={`link-open-${r.id}`}>
                  {r.stage === 'speakers' ? bi(lang, 'Choose the customer', 'حدد العميل') : bi(lang, 'Open', 'فتح')}
                </Link>
              )}
              {r.status === 'Uploaded' && (
                <button className="icon-btn" title={t('remove', lang)} aria-label={t('remove', lang)} onClick={() => void act(r.id, () => deleteRecording(r.id))} data-testid={`button-remove-${r.id}`}>
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          );
        })}
      </Card>
    </div>
  );
}
