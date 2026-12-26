import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  analyzeRecording,
  getGetAnalysisQueryKey,
  getListRecordingsQueryKey,
  setSpeakers,
  useGetAnalysis,
  type Agreement,
  type Analysis,
  type AnalysisSegment,
  type CallReport,
  type Sentence,
  type SpeakerRole,
  type Supported,
  type User,
  type VoiceEmotion,
} from '@workspace/api-client-react';
import { CircleAlert, Download, Pause, Play, RotateCw, Search } from 'lucide-react';
import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { bi, Card, errorText, Meta, serverText, t, type Lang } from '@/components/shared';
import { categoryName, emotionName, formatDate, formatTime, noteText, progressText, TONE_BADGE, TONE_COLOR, toneOf } from '@/lib/analysis';

/** Labels typed with unions can't be spread into `bi`. */
const pick = (lang: Lang, [en, ar]: readonly [string, string]) => bi(lang, en, ar);

const roleName = (role: SpeakerRole, lang: Lang) =>
  role === 'customer' ? t('customer', lang) : role === 'employee' ? t('employee', lang) : bi(lang, 'Unknown', 'غير معروف');

const agreementText = (agreement: Agreement, lang: Lang) =>
  ({
    agrees: bi(lang, 'Voice agrees with the words', 'الصوت يتفق مع الكلمات'),
    conflicts: bi(lang, 'Voice and words disagree', 'الصوت والكلمات متعارضان'),
    no_voice_signal: bi(lang, 'No clear signal in the voice', 'لا توجد إشارة واضحة في الصوت'),
    voice_missing: bi(lang, 'Voice not analysed here', 'لم يتم تحليل الصوت هنا'),
  })[agreement];

const VOICE_AR: Record<string, string> = { happy: 'سعيد', sad: 'حزين', angry: 'غاضب', neutral: 'محايد', fearful: 'خائف', disgusted: 'مشمئز', surprised: 'متفاجئ', unknown: 'غير واضح' };
const CUES = { shouting: ['Shouting', 'صراخ'], crying: ['Crying', 'بكاء'], trembling: ['Trembling voice', 'ارتجاف الصوت'] } as const;
const CUE_STATUS = { possible: ['possible', 'محتمل'], not_detected: ['not detected', 'لم يرصد'], unclear: ['unclear', 'غير واضح'] } as const;

export function CallAnalysis({ id, lang, user, notify }: { id: string; lang: Lang; user: User; notify: (s: string) => void }) {
  const queryClient = useQueryClient();
  const { data, error } = useGetAnalysis(id, {
    query: { refetchInterval: (q) => (q.state.data?.recording.status === 'Processing' ? 3000 : false) },
  });
  const [tab, setTab] = useState(() => (new URLSearchParams(window.location.search).get('tab') === 'report' ? 'report' : 'transcript'));
  const [search, setSearch] = useState('');
  const audio = useRef<HTMLAudioElement>(null);

  if (error) return <Card><p className="empty">{serverText(errorText(error, ''), lang) || bi(lang, 'This call could not be loaded.', 'تعذر تحميل هذه المكالمة.')}</p></Card>;
  if (!data) return null;
  const { recording } = data;
  const state = progressText(recording, lang);
  const note = noteText(recording, lang);
  const stopped = recording.status === 'Uploaded' || recording.status === 'Failed' || (recording.status === 'Processed' && !['done', 'speakers'].includes(recording.stage));

  const run = async (work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (err) {
      notify(serverText(errorText(err, bi(lang, 'That did not work. Please try again.', 'لم تنجح العملية. حاول مرة أخرى.')), lang));
    }
    await queryClient.invalidateQueries({ queryKey: getGetAnalysisQueryKey(id) });
    await queryClient.invalidateQueries({ queryKey: getListRecordingsQueryKey() });
  };
  const playFrom = (seconds: number) => {
    if (!audio.current) return;
    audio.current.currentTime = seconds;
    void audio.current.play().catch(() => {});
  };
  const saveJson = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `selah-analysis-${id.slice(0, 8)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const tabs = [['transcript', t('transcript', lang)], ['report', bi(lang, 'Final report', 'التقرير النهائي')], ['callInfo', t('callInfo', lang)]] as const;
  return (
    <>
      <div className="detail-head">
        <div>
          <h1 className="page-title"><bdi>{recording.fileName}</bdi></h1>
          <div className="detail-meta">
            <span>{formatDate(recording.createdAt, lang)}</span>
            {recording.durationSec !== null && <span>• {formatTime(recording.durationSec)}</span>}
            {data.employeeName && <span>• {data.employeeName}</span>}
            <span className={`badge ${state.color}`} data-testid="status-analysis">{state.text}</span>
          </div>
        </div>
        <div className="head-actions">
          {stopped && <button className="btn btn-primary" onClick={() => void run(() => analyzeRecording(id))} data-testid="button-analyze"><RotateCw />{recording.status === 'Uploaded' ? bi(lang, 'Start analysis', 'ابدأ التحليل') : bi(lang, 'Try again', 'حاول مرة أخرى')}</button>}
          <button className="btn" onClick={saveJson} data-testid="button-download-json"><Download />JSON</button>
        </div>
      </div>
      {note && <div className="sample-note" role="status" data-testid="note-analysis"><CircleAlert size={13} />{note}</div>}

      <div className="detail-layout analysis-layout">
        <Card className="transcript-card">
          <div className="tabs" role="tablist">
            {tabs.map(([key, label]) => <button role="tab" aria-selected={tab === key} className={`tab ${tab === key ? 'active' : ''}`} onClick={() => setTab(key)} key={key} data-testid={`tab-${key}`}>{label}</button>)}
          </div>
          {tab === 'transcript' && (
            <>
              <label className="transcript-search"><Search size={13} /><input placeholder={t('searchTranscript', lang)} value={search} onChange={(e) => setSearch(e.target.value)} data-testid="input-transcript-search" /></label>
              <div className="transcript-body tall" data-testid="list-transcript">
                {data.segments.length === 0 && <p className="empty">{bi(lang, 'The transcript appears here once the analysis has started.', 'سيظهر النص هنا بعد بدء التحليل.')}</p>}
                {data.segments.filter((s) => s.text.includes(search)).map((s) => <Segment key={s.id} segment={s} lang={lang} play={playFrom} />)}
              </div>
            </>
          )}
          {tab === 'report' && <ReportTab data={data} lang={lang} play={playFrom} />}
          {tab === 'callInfo' && <InfoTab data={data} lang={lang} />}
        </Card>
        <div className="side-column">
          <Player source={`/api/recordings/${id}/audio`} lang={lang} audio={audio} />
          <EmotionOverview data={data} lang={lang} />
          <SpeakerCard key={data.speakers.map((s) => s.role).join()} data={data} lang={lang} canEdit={recording.status === 'Processed'} save={(roles) => run(() => setSpeakers(id, { roles }))} user={user} />
        </div>
      </div>
    </>
  );
}

function Player({ source, lang, audio }: { source: string; lang: Lang; audio: React.RefObject<HTMLAudioElement | null> }) {
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [speed, setSpeed] = useState(1);
  useEffect(() => { if (audio.current) audio.current.playbackRate = speed; }, [audio, speed]);
  const toggle = () => {
    if (!audio.current) return;
    if (audio.current.paused) void audio.current.play().catch(() => {});
    else audio.current.pause();
  };
  return (
    <Card title={t('callRecording', lang)}>
      <div className="player-card">
        <div className="player-top">
          <button className="play-button" aria-label={playing ? t('pause', lang) : t('play', lang)} onClick={toggle} data-testid="button-audio-play">{playing ? <Pause /> : <Play />}</button>
          <span className="track-time" dir="ltr">{formatTime(time)} / {formatTime(length)}</span>
          <button className="speed" onClick={() => setSpeed(speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1)}>{speed}×</button>
        </div>
        <input aria-label={bi(lang, 'Position in the recording', 'الموضع في التسجيل')} dir="ltr" className="range" type="range" min="0" max={length || 1} step="0.1" value={time} onChange={(e) => { if (audio.current) audio.current.currentTime = Number(e.target.value); }} />
        <audio ref={audio} src={source} preload="metadata" onLoadedMetadata={(e) => setLength(e.currentTarget.duration)} onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} hidden />
      </div>
    </Card>
  );
}

function Segment({ segment, lang, play }: { segment: AnalysisSegment; lang: Lang; play: (seconds: number) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const chosen = segment.sentences.find((s) => s.id === open);
  return (
    <div className={`msg ${segment.role === 'employee' ? 'agent' : ''}`} data-testid={`segment-${segment.id}`}>
      <div className="msg-avatar">{segment.role === 'unknown' ? '?' : roleName(segment.role, lang)[0] === 'ا' ? roleName(segment.role, lang)[2] : roleName(segment.role, lang)[0]}</div>
      <div>
        <div className="msg-top">
          <strong>{roleName(segment.role, lang)}{segment.role === 'unknown' && segment.speaker !== null && ` (${segment.speaker + 1})`}{segment.overlap && <span className="badge orange overlap">{bi(lang, 'Both talking', 'حديث متداخل')}</span>}</strong>
          <button className="time-link" onClick={() => play(segment.startSec)} dir="ltr">{formatTime(segment.startSec)}</button>
        </div>
        {segment.sentences.length === 0 ? (
          <div className="bubble">{segment.text}</div>
        ) : (
          segment.sentences.map((s) => (
            <button key={s.id} className={`bubble sentence ${open === s.id ? 'open' : ''}`} style={{ borderInlineStartColor: TONE_COLOR[toneOf(s.combined.primary)] }} aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)} data-testid={`sentence-${segment.id}-${s.id}`}>
              <Marked sentence={s} />
              <span className="sentence-tags" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
                <span className={`badge ${TONE_BADGE[toneOf(s.combined.primary)]}`}>{emotionName(s.combined.primary, lang)}</span>
                {s.combined.secondary && <span className="badge gray">{emotionName(s.combined.secondary, lang)}</span>}
                <small>{bi(lang, 'Intensity', 'الشدة')} {s.combined.intensity}</small>
                <small>{bi(lang, 'Confidence', 'الثقة')} {s.combined.confidence}</small>
                {s.combined.needsReview && <small className="review">{bi(lang, 'Please check', 'يحتاج مراجعة')}</small>}
              </span>
            </button>
          ))
        )}
        {chosen && <SentenceDetails sentence={chosen} voice={segment.voice} lang={lang} />}
      </div>
    </div>
  );
}

/** The sentence with the words that carry emotion highlighted. */
function Marked({ sentence }: { sentence: Sentence }) {
  const plain = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '');
  const marked = new Set(sentence.textEmotion.indicators.flatMap((phrase) => phrase.split(/\s+/)).map(plain));
  return <>{sentence.text.split(/(\s+)/).map((word, i) => (plain(word) && marked.has(plain(word)) ? <mark key={i}>{word}</mark> : word))}</>;
}

function SentenceDetails({ sentence, voice, lang }: { sentence: Sentence; voice: VoiceEmotion | null; lang: Lang }) {
  const { textEmotion: text, combined } = sentence;
  const signed = (value: number, digits = 0) => `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;
  return (
    <div className="sentence-details" data-testid="sentence-details">
      <div>
        <h4>{bi(lang, 'From the words (Qwen3)', 'من الكلمات (Qwen3)')}</h4>
        <p><b>{emotionName(text.primary, lang)}</b>{text.secondary && ` + ${emotionName(text.secondary, lang)}`} · {bi(lang, 'intensity', 'الشدة')} {text.intensity} · {bi(lang, 'confidence', 'الثقة')} {text.confidence}</p>
        <p dir="ltr">{text.evidence}</p>
        {text.sarcasm && <p>{bi(lang, 'Read as sarcasm.', 'فهمت الجملة على أنها سخرية.')}</p>}
        {text.negation && <p>{bi(lang, 'Contains a denied feeling or event.', 'تحتوي على نفي لشعور أو حدث.')}</p>}
      </div>
      <div>
        <h4>{bi(lang, 'From the voice, this part of the call', 'من الصوت، في هذا الجزء من المكالمة')}</h4>
        {voice ? (
          <>
            <p><b>{bi(lang, voice.model.label === 'unknown' ? 'No clear emotion' : voice.model.label, VOICE_AR[voice.model.label] ?? voice.model.label)}</b> · {bi(lang, 'model score', 'درجة النموذج')} {Math.round(voice.model.confidence * 100)}</p>
            {voice.relative && (
              <p>
                {bi(lang, 'Compared with this customer’s usual voice', 'مقارنة بصوت العميل المعتاد')}: <span dir="ltr">{signed(voice.relative.levelDb)} dB</span>
                {voice.relative.pitchSemitones !== null && <>, {bi(lang, 'pitch', 'النغمة')} <span dir="ltr">{signed(voice.relative.pitchSemitones, 1)}</span></>}
                {voice.relative.rateRatio !== null && <>, {bi(lang, 'speed', 'السرعة')} {Math.round(voice.relative.rateRatio * 100)}%</>}
                , {bi(lang, 'pauses', 'الوقفات')} {Math.round(voice.prosody.pauseShare * 100)}%
              </p>
            )}
            <p>{(Object.keys(CUES) as (keyof typeof CUES)[]).map((cue) => `${pick(lang, CUES[cue])}: ${pick(lang, CUE_STATUS[voice.cues[cue].status])}`).join(' · ')}</p>
          </>
        ) : (
          <p>{bi(lang, 'Not measured: too short, or the other person was talking too.', 'لم يتم القياس: المقطع قصير أو كان الطرف الآخر يتحدث أيضا.')}</p>
        )}
      </div>
      <div>
        <h4>{bi(lang, 'Together', 'معا')}</h4>
        <p>{agreementText(combined.agreement, lang)}. {bi(lang, `Confidence ${text.confidence} → ${combined.confidence}.`, `الثقة: كانت ${text.confidence} وأصبحت ${combined.confidence}.`)}</p>
      </div>
    </div>
  );
}

function EmotionOverview({ data, lang }: { data: Analysis; lang: Lang }) {
  const { course } = data;
  const points = data.segments.flatMap((segment) =>
    segment.sentences.map(({ id, text, combined }) => {
      const tone = toneOf(combined.primary);
      return { key: `${segment.id}.${id}`, time: formatTime(segment.startSec), text, tone, name: emotionName(combined.primary, lang), intensity: combined.intensity, value: tone === 'negative' ? -combined.intensity : combined.intensity };
    }),
  );
  if (!points.length) return null;
  const parts = { start: ['Start', 'البداية'], middle: ['Middle', 'المنتصف'], end: ['End', 'النهاية'] } as const;
  return (
    <Card title={bi(lang, 'Customer emotion through the call', 'مشاعر العميل خلال المكالمة')} className="analysis-card">
      <div className="card-body">
        <div className="phases">
          {course.phases.map((phase) => (
            <div key={phase.part}><small>{pick(lang, parts[phase.part])}</small><strong style={{ color: TONE_COLOR[toneOf(phase.emotion)] }}>{emotionName(phase.emotion, lang)}</strong></div>
          ))}
        </div>
        <div className="course-chart" dir="ltr" role="img" aria-label={points.map((p) => `${p.time} ${p.name} ${p.intensity}`).join(', ')}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={points} margin={{ top: 4, right: 4, left: -22, bottom: 0 }}>
              <XAxis dataKey="time" tick={{ fontSize: 9, fill: '#7a8795' }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
              <YAxis domain={[-100, 100]} ticks={[-100, 0, 100]} tickFormatter={(v: number) => String(Math.abs(v))} tick={{ fontSize: 9, fill: '#7a8795' }} axisLine={false} tickLine={false} />
              <ReferenceLine y={0} stroke="#cfd8e2" />
              <Tooltip cursor={{ fill: '#f3f5f8' }} content={({ payload }) => { const p = payload?.[0]?.payload as (typeof points)[number] | undefined; return p ? <div className="chart-tip"><b>{p.name} {p.intensity}</b><span dir="rtl">{p.text}</span></div> : null; }} />
              <Bar dataKey="value" radius={2} maxBarSize={16} isAnimationActive={false}>{points.map((p) => <Cell key={p.key} fill={TONE_COLOR[p.tone]} />)}</Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="hint">{bi(lang, 'Up is a good or neutral tone, down is a bad one. Height is intensity.', 'الأعلى نبرة جيدة أو محايدة، والأسفل نبرة سلبية. الارتفاع يمثل الشدة.')}</p>
        {course.satisfaction !== null && <p className="hint"><b>{bi(lang, 'Satisfaction indicator', 'مؤشر الرضا')}: {course.satisfaction} / 100.</b> {bi(lang, '50 is neutral. Estimated from the last third of the customer’s sentences, not a survey.', '50 تعني محايد. تقدير من الثلث الأخير من جمل العميل وليس استبيانا.')}</p>}
      </div>
    </Card>
  );
}

function SpeakerCard({ data, lang, canEdit, save, user }: { data: Analysis; lang: Lang; canEdit: boolean; save: (roles: SpeakerRole[]) => Promise<void>; user: User }) {
  const [roles, setRoles] = useState(data.speakers.map((s) => s.role));
  if (!data.speakers.length) return null;
  const changed = roles.some((role, i) => role !== data.speakers[i]!.role);
  const analysed = data.recording.stage === 'done';
  return (
    <Card title={t('speakers', lang)} className="analysis-card">
      <div className="card-body">
        {data.speakers.map((speaker, i) => (
          <div className="speaker-row" key={speaker.id}>
            <div>
              <strong>{bi(lang, 'Speaker', 'المتحدث')} {speaker.id + 1}</strong>
              <small>{formatTime(speaker.speechSec)}{speaker.role !== 'unknown' && speaker.source === 'words' && ` · ${bi(lang, 'certainty', 'درجة التأكد')} ${Math.round(speaker.confidence * 100)}%`}</small>
              <small dir="rtl" className="quote">{data.segments.find((s) => s.speaker === speaker.id)?.text}</small>
              {speaker.evidence.length > 0 && lang === 'en' && <small>{speaker.evidence.slice(0, 3).join(', ')}</small>}
            </div>
            <select className="select" aria-label={`${bi(lang, 'Role of speaker', 'دور المتحدث')} ${speaker.id + 1}`} value={roles[i]} disabled={!canEdit} onChange={(e) => setRoles(roles.map((role, k) => (k === i ? (e.target.value as SpeakerRole) : role)))} data-testid={`select-role-${speaker.id}`}>
              {(['customer', 'employee', 'unknown'] as const).map((role) => <option key={role} value={role}>{roleName(role, lang)}</option>)}
            </select>
          </div>
        ))}
        {canEdit && changed && (
          <>
            {analysed && <p className="hint">{bi(lang, 'Saving replaces the current emotion analysis and report.', 'الحفظ يستبدل تحليل المشاعر والتقرير الحاليين.')}</p>}
            <button className="btn btn-primary" disabled={!roles.includes('customer')} onClick={() => void save(roles)} data-testid="button-save-speakers">{bi(lang, 'Save and analyse', 'حفظ وتحليل')}</button>
          </>
        )}
        {user.role === 'supervisor' && data.channelMode && <p className="hint">{data.channelMode === 'separate' ? bi(lang, 'Each person was recorded on their own channel.', 'كل متحدث مسجل في قناة مستقلة.') : bi(lang, 'Both people share one track, so they were told apart by voice.', 'المتحدثان في مسار واحد، وتم التمييز بينهما بالصوت.')}</p>}
      </div>
    </Card>
  );
}

function ReportTab({ data, lang, play }: { data: Analysis; lang: Lang; play: (seconds: number) => void }) {
  if (!data.report) {
    return (
      <p className="empty" data-testid="text-report-unavailable">
        {data.reportStatus === 'not_shared'
          ? bi(lang, 'The report is ready. Your supervisor has not shared it with you.', 'التقرير جاهز، لكن المشرف لم يشاركه معك.')
          : bi(lang, 'The report appears here when the analysis is finished.', 'سيظهر التقرير هنا بعد انتهاء التحليل.')}
      </p>
    );
  }
  return <Report data={data} report={data.report} lang={lang} play={play} />;
}

function Report({ data, report, lang, play }: { data: Analysis; report: CallReport; lang: Lang; play: (seconds: number) => void }) {
  const starts = new Map(data.segments.map((s) => [s.id, s.startSec]));
  const sentences = data.segments.flatMap((segment) => segment.sentences.map((s) => ({ ...s, startSec: segment.startSec, voice: segment.voice })));
  const strongest = sentences.filter((s) => s.combined.primary !== 'Neutrality').sort((a, b) => b.combined.intensity - a.combined.intensity).slice(0, 6).sort((a, b) => a.startSec - b.startSec);
  const cues = data.segments.flatMap((segment) => (segment.voice ? (Object.keys(CUES) as (keyof typeof CUES)[]).filter((cue) => segment.voice!.cues[cue].status === 'possible').map((cue) => ({ segment, cue })) : []));
  const time = (seconds: number) => <button className="time-link" dir="ltr" onClick={() => play(seconds)}>{formatTime(seconds)}</button>;
  const statement = (item: Supported, key: number) => (
    <li key={key}>{item[lang]} {item.segments.map((id) => <span key={id}>{time(starts.get(id) ?? 0)} </span>)}</li>
  );
  const list = (title: string, items: Supported[]) => (
    <div className="report-section"><h3>{title}</h3>{items.length ? <ul>{items.map(statement)}</ul> : <p>{bi(lang, 'None found.', 'لا يوجد.')}</p>}</div>
  );
  return (
    <div className="card-body report-body">
      <div className="report-links">{(['ar', 'en'] as const).map((code) => <a key={code} className="btn" href={`/api/recordings/${data.recording.id}/report.pdf?lang=${code}`} data-testid={`link-pdf-${code}`}><Download />{code === 'ar' ? 'PDF عربي' : 'PDF English'}</a>)}</div>

      <section className="report-block findings" data-testid="report-findings">
        <h2>{bi(lang, 'Findings', 'النتائج المرصودة')}</h2>
        <p className="hint">{bi(lang, 'Measured from the recording or quoted from the transcript. Emotion labels are model predictions about single sentences.', 'مقاسة من التسجيل أو منقولة من النص. تصنيفات المشاعر توقعات من النموذج لجمل مفردة.')}</p>
        <div className="report-section">
          <h3>{bi(lang, 'Strongest customer sentences', 'أقوى جمل العميل')}</h3>
          {strongest.length === 0 && <p>{bi(lang, 'No emotional sentences found.', 'لا توجد جمل تحمل مشاعر.')}</p>}
          {strongest.map((s) => (
            <div className="excerpt" key={`${s.startSec}.${s.id}`}>
              <div dir="rtl"><Marked sentence={s} /></div>
              <small>{time(s.startSec)} {emotionName(s.combined.primary, lang)}{s.combined.secondary && ` + ${emotionName(s.combined.secondary, lang)}`} · {bi(lang, 'intensity', 'الشدة')} {s.combined.intensity} · {bi(lang, 'confidence', 'الثقة')} {s.combined.confidence} · {agreementText(s.combined.agreement, lang)}</small>
            </div>
          ))}
        </div>
        <div className="report-section">
          <h3>{bi(lang, 'Emotional changes', 'التغيرات في المشاعر')}</h3>
          {data.course.turns.length ? <ul>{data.course.turns.map((turn) => <li key={`${turn.segment}.${turn.sentence}`}>{time(turn.startSec)} {bi(lang, `${turn.from} changed to ${turn.to}`, `من ${emotionName(turn.from, lang)} إلى ${emotionName(turn.to, lang)}`)}</li>)}</ul> : <p>{bi(lang, 'No change between a good and a bad tone.', 'لا يوجد تغير بين نبرة جيدة وسلبية.')}</p>}
        </div>
        <div className="report-section">
          <h3>{bi(lang, 'Signs in the voice', 'مؤشرات في الصوت')}</h3>
          {cues.length ? <ul>{cues.map(({ segment, cue }) => <li key={`${segment.id}${cue}`}>{time(segment.startSec)} {pick(lang, CUES[cue])} ({pick(lang, CUE_STATUS.possible)})</li>)}</ul> : <p>{bi(lang, 'No shouting, crying or trembling was detected.', 'لم يتم رصد صراخ أو بكاء أو ارتجاف.')}</p>}
        </div>
      </section>

      <section className="report-block interpretation" data-testid="report-interpretation">
        <h2>{bi(lang, 'AI interpretation', 'تفسير الذكاء الاصطناعي')}</h2>
        <p className="hint">{bi(lang, `Written by ${report.model}. Check it against the call before acting on it. Times open the supporting part.`, `كتبه ${report.model}. راجعه مع المكالمة قبل اتخاذ أي إجراء. الأوقات تفتح الموضع الداعم.`)}</p>
        <div className="report-section"><h3>{t('summary', lang)}</h3><p>{report.summary[lang]}</p></div>
        <div className="report-section"><h3>{bi(lang, 'Main issue', 'المشكلة الرئيسية')} <span className="badge blue">{categoryName(report.category, lang)}</span></h3><ul>{statement(report.mainIssue, 0)}</ul></div>
        {list(bi(lang, 'Complaints', 'الشكاوى'), report.complaints)}
        {list(bi(lang, 'Requests', 'الطلبات'), report.requests)}
        {list(bi(lang, 'Conclusions', 'الاستنتاجات'), report.conclusions)}
      </section>
    </div>
  );
}

function InfoTab({ data, lang }: { data: Analysis; lang: Lang }) {
  const { recording, timings } = data;
  const steps = { transcribing: ['Speakers and transcript', 'المتحدثون والنص'], voice: ['Voice', 'الصوت'], text: ['Words', 'الكلمات'], report: ['Report', 'التقرير'] } as const;
  const total = Object.values(timings).reduce((sum, value) => sum + value, 0);
  return (
    <div className="card-body">
      <div className="report-meta">
        <Meta label={t('dateTime', lang)} value={formatDate(recording.createdAt, lang)} />
        <Meta label={t('duration', lang)} value={formatTime(recording.durationSec)} />
        <Meta label={t('employee', lang)} value={data.employeeName ?? '–'} />
        <Meta label={bi(lang, 'Speech model', 'نموذج التفريغ')} value={recording.engine ?? '–'} />
        <Meta label={bi(lang, 'Total processing time', 'إجمالي وقت المعالجة')} value={formatTime(total)} />
        {(Object.keys(steps) as (keyof typeof steps)[]).filter((step) => timings[step] !== undefined).map((step) => <Meta key={step} label={pick(lang, steps[step])} value={formatTime(timings[step]!)} />)}
      </div>
    </div>
  );
}
